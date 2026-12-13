import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Hand,
  Link2,
  Loader2,
} from 'lucide-react';
import {
  createCommand,
  type Stroke,
  type StudentDoc,
  type StudentPageData,
  type TextBox,
  type ToolType,
} from '@/core';
import {
  studentRepo,
  subscribeLessonRealtime,
  type LessonWorkspaceBundle,
} from '@/core/storage';
import { WorksheetBoard } from '@/canvas/WorksheetBoard';
import { exportStudentPdf } from '@/canvas/exportStudentPdf';
import {
  STUDENT_HIGHLIGHTER_COLORS,
  STUDENT_INK_COLORS,
  StudentToolDock,
} from '@/components/StudentToolDock';
import { useToolStore } from '@/store/useToolStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import {
  runScopedRedo,
  runScopedUndo,
  syncHistoryUi,
  useCanvasKeyboardShortcuts,
  workspaceHistory,
} from './useHistoryActions';

export interface StudentWorkPageProps {
  workCode: string;
  studentKey: string;
  onRedirectToJoin: (workCode: string) => void;
}

/**
 * 學生個人專屬作答工作台（/l/:workCode/:studentKey）：
 * - 純作答介面（零批改字眼），精簡保留書寫筆、橡皮擦、復原、重做、捲動瀏覽與防誤觸
 * - 支援多份文件切換、頁碼切換、舉手求助、複製個人連結與自行匯出個人 PDF（供繳交至 Google Classroom）
 */
export function StudentWorkPage({
  workCode,
  studentKey,
  onRedirectToJoin,
}: StudentWorkPageProps) {
  const [bundle, setBundle] = useState<LessonWorkspaceBundle | null>(null);
  const [student, setStudent] = useState<StudentDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);

  // 學生端獨立工具狀態（避免染紅老師端預設硃砂紅）
  const [activeTool, setActiveTool] = useState<ToolType>('pen');
  const [inkColor, setInkColor] = useState<string>(STUDENT_INK_COLORS[0].hex);
  const [highlighterColor, setHighlighterColor] = useState<string>(STUDENT_HIGHLIGHTER_COLORS[0].hex);
  const [penWidthRatio, setPenWidthRatio] = useState(0.0034);
  const [highlighterWidthRatio, setHighlighterWidthRatio] = useState(0.02);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [copiedLink, setCopiedLink] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);

  const applePencilOnly = useToolStore((s) => s.applePencilOnly);
  const doubleTapSwitchEnabled = useToolStore((s) => s.doubleTapSwitchEnabled);
  const canUndo = useToolStore((s) => s.canUndo);
  const canRedo = useToolStore((s) => s.canRedo);
  const toggleApplePencilOnly = useToolStore((s) => s.toggleApplePencilOnly);
  const showToast = useWorkspaceStore((s) => s.showToast);

  useEffect(() => {
    let active = true;
    setLoading(true);

    void (async () => {
      const result = await studentRepo.loadStudentWorkspace(workCode, studentKey);
      if (!active) return;
      if (!result) {
        onRedirectToJoin(workCode);
        return;
      }

      const { bundle: loaded, student: foundStudent } = result;
      setBundle(loaded);
      setStudent(foundStudent);

      // 優先定位至首份含頁面的文件
      const firstDoc = loaded.documents[0] ?? null;
      const firstPage = firstDoc
        ? loaded.pages
            .filter((p) => p.documentId === firstDoc.id)
            .sort((a, b) => a.sortOrder - b.sortOrder)[0] ?? null
        : loaded.pages[0] ?? null;

      setActiveDocId(firstDoc?.id ?? null);
      setActivePageId(firstPage?.id ?? null);
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [workCode, studentKey, onRedirectToJoin]);

  // Supabase Realtime：免 F5 即時接收老師母版解題與老師紅筆批改／貼紙
  useEffect(() => {
    const lessonId = bundle?.lesson.id;
    const studentId = student?.id;
    if (!lessonId || !studentId) return;

    return subscribeLessonRealtime(lessonId, {
      onPageChange: (updatedPage) => {
        setBundle((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            pages: prev.pages.map((p) => (p.id === updatedPage.id ? updatedPage : p)),
          };
        });
      },
      onStudentPageDataChange: (updatedPd) => {
        if (updatedPd.studentDocId !== studentId) return;
        setBundle((prev) => {
          if (!prev) return prev;
          const idx = prev.studentPageData.findIndex(
            (pd) => pd.studentDocId === updatedPd.studentDocId && pd.pageId === updatedPd.pageId,
          );
          if (idx >= 0) {
            return {
              ...prev,
              studentPageData: prev.studentPageData.map((pd, i) =>
                i === idx
                  ? {
                      ...pd,
                      feedbackStrokes: updatedPd.feedbackStrokes,
                      feedbackTexts: updatedPd.feedbackTexts,
                      stickers: updatedPd.stickers,
                      customBaseImageUrl: updatedPd.customBaseImageUrl,
                    }
                  : pd,
              ),
            };
          }
          return { ...prev, studentPageData: [...prev.studentPageData, updatedPd] };
        });
      },
    });
  }, [bundle?.lesson.id, student?.id]);

  const docPages = useMemo(() => {
    if (!bundle || !activeDocId) return [];
    return bundle.pages
      .filter((p) => p.documentId === activeDocId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [bundle, activeDocId]);

  const activePage = useMemo(() => {
    if (!bundle || !activePageId) return null;
    return bundle.pages.find((p) => p.id === activePageId) ?? null;
  }, [bundle, activePageId]);

  const activePageIndex = useMemo(
    () => docPages.findIndex((p) => p.id === activePageId),
    [docPages, activePageId],
  );

  const activeStudentPageData = useMemo(() => {
    if (!bundle || !student || !activePage) return null;
    return (
      bundle.studentPageData.find(
        (pd) => pd.studentDocId === student.id && pd.pageId === activePage.id,
      ) ?? null
    );
  }, [bundle, student, activePage]);

  const historyScopeKey =
    student && activePage ? `student:${student.id}:${activePage.id}` : 'student:none';

  useCanvasKeyboardShortcuts(historyScopeKey);

  const applyStudentPagePatch = useCallback(
    (pageId: string, nextStrokes: Stroke[], nextTexts: TextBox[]) => {
      if (!student) return;
      const now = new Date().toISOString();

      setBundle((prev) => {
        if (!prev) return prev;
        const idx = prev.studentPageData.findIndex(
          (pd) => pd.studentDocId === student.id && pd.pageId === pageId,
        );
        let nextList: StudentPageData[];
        if (idx >= 0) {
          nextList = prev.studentPageData.map((pd, i) =>
            i === idx
              ? { ...pd, studentStrokes: nextStrokes, studentTexts: nextTexts, updatedAt: now }
              : pd,
          );
        } else {
          nextList = [
            ...prev.studentPageData,
            {
              id: `temp_${student.id}_${pageId}`,
              studentDocId: student.id,
              pageId,
              studentStrokes: nextStrokes,
              studentTexts: nextTexts,
              feedbackStrokes: [],
              feedbackTexts: [],
              stickers: [],
              pageThumbUrl: null,
              updatedAt: now,
            },
          ];
        }
        return { ...prev, studentPageData: nextList };
      });

      setSaveState('saving');
      void studentRepo
        .saveStudentLayer({
          studentDocId: student.id,
          pageId,
          studentStrokes: nextStrokes,
          studentTexts: nextTexts,
        })
        .then(() => {
          setSaveState('saved');
        })
        .catch(() => {
          showToast('儲存作答時發生問題，請稍後重試。', 'error');
        });
    },
    [student, showToast],
  );

  const handleCommitStrokes = useCallback(
    (
      prev: Stroke[],
      next: Stroke[],
      kind: 'stroke:add' | 'stroke:erase',
      label: string,
    ) => {
      if (!activePage) return;
      const pageId = activePage.id;
      const currentTexts = activeStudentPageData?.studentTexts ?? [];
      const prevSnap = [...prev];
      const nextSnap = [...next];

      const cmd = createCommand({
        kind,
        label,
        scopeKey: historyScopeKey,
        execute: () => applyStudentPagePatch(pageId, nextSnap, currentTexts),
        undo: () => applyStudentPagePatch(pageId, prevSnap, currentTexts),
      });
      workspaceHistory.getStack(historyScopeKey).push(cmd);
      syncHistoryUi(historyScopeKey);
    },
    [activePage, activeStudentPageData, historyScopeKey, applyStudentPagePatch],
  );

  const handleCommitTexts = useCallback(
    (
      prev: TextBox[],
      next: TextBox[],
      kind: 'text:add' | 'text:move' | 'text:resize' | 'text:update' | 'text:delete',
      label: string,
    ) => {
      if (!activePage) return;
      const pageId = activePage.id;
      const currentStrokes = activeStudentPageData?.studentStrokes ?? [];
      const prevSnap = [...prev];
      const nextSnap = [...next];

      const cmd = createCommand({
        kind,
        label,
        scopeKey: historyScopeKey,
        execute: () => applyStudentPagePatch(pageId, currentStrokes, nextSnap),
        undo: () => applyStudentPagePatch(pageId, currentStrokes, prevSnap),
      });
      workspaceHistory.getStack(historyScopeKey).push(cmd);
      syncHistoryUi(historyScopeKey);
    },
    [activePage, activeStudentPageData, historyScopeKey, applyStudentPagePatch],
  );

  const handleSelectTool = (tool: ToolType) => {
    setActiveTool((curr) => (curr === tool && tool !== 'hand' ? 'hand' : tool));
  };

  const handleQuickSwitchPenEraser = useCallback(() => {
    setActiveTool((curr) => (curr === 'pen' || curr === 'highlighter' ? 'eraser' : 'pen'));
  }, []);

  const handleSwitchDoc = (docId: string) => {
    if (!bundle) return;
    setActiveDocId(docId);
    const first = bundle.pages
      .filter((p) => p.documentId === docId)
      .sort((a, b) => a.sortOrder - b.sortOrder)[0];
    setActivePageId(first?.id ?? null);
  };

  const handleStepPage = (delta: number) => {
    const nextIdx = activePageIndex + delta;
    if (nextIdx >= 0 && nextIdx < docPages.length) {
      setActivePageId(docPages[nextIdx].id);
    }
  };

  const handleToggleNeedHelp = async () => {
    if (!student) return;
    const nextHelp = !student.needHelp;
    setStudent({ ...student, needHelp: nextHelp });
    await studentRepo.toggleStudentNeedHelp(student.id, nextHelp);
    showToast(nextHelp ? '已舉手向老師求助' : '已取消舉手', 'info');
  };

  const handleCopyPersonalLink = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(window.location.href);
      }
      setCopiedLink(true);
      showToast('已複製個人作答連結，可儲存方便下次繼續', 'success');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      showToast('未能自動複製，請直接複製瀏覽器網址列連結', 'info');
    }
  };

  const handleExportPdf = async () => {
    if (!bundle || !student || exportProgress) return;
    const myPageData = bundle.studentPageData.filter((pd) => pd.studentDocId === student.id);
    setExportProgress({ done: 0, total: bundle.pages.length });
    try {
      await exportStudentPdf({
        lessonTitle: bundle.lesson.title,
        studentDisplayName: student.studentKey,
        documents: bundle.documents,
        pages: bundle.pages,
        studentPageData: myPageData,
        onProgress: (done, total) => setExportProgress({ done, total }),
      });
      showToast('已匯出個人工作紙 PDF，可直接交上 Google Classroom', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出 PDF 失敗，請重試', 'error');
    } finally {
      setExportProgress(null);
    }
  };

  if (loading || !bundle || !student) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F2F2F7] text-slate-500">
        <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#1E3A5F]" />
        <p className="text-sm font-semibold">正在開啟個人工作紙…</p>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#F2F2F7]">
      {/* 學生端頂部導覽列（零批改字眼，保留安全區邊距） */}
      <header className="z-20 shrink-0 border-b border-slate-200/80 bg-white/95 pt-[env(safe-area-inset-top)] shadow-xs backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          {/* 左側：功課名稱與學生身份 */}
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex shrink-0 items-center rounded-xl bg-[#1E3A5F] px-2.5 py-1 text-xs font-extrabold text-white">
              {student.studentKey}
            </span>
            <h1 className="truncate text-sm font-extrabold text-[#1C2430]">
              {bundle.lesson.title}
            </h1>
            {saveState === 'saving' && (
              <span className="hidden text-[11px] font-semibold text-slate-400 sm:inline">
                儲存中…
              </span>
            )}
            {saveState === 'saved' && (
              <span className="hidden text-[11px] font-semibold text-emerald-600 sm:inline">
                已自動儲存
              </span>
            )}
          </div>

          {/* 右側：頁碼、舉手、個人連結、匯出 PDF */}
          <div className="flex items-center gap-1.5">
            {docPages.length > 1 && (
              <div className="flex items-center rounded-xl border border-slate-200 bg-[#F2F2F7]/70 p-0.5 text-xs font-bold text-[#1E3A5F]">
                <button
                  type="button"
                  onClick={() => handleStepPage(-1)}
                  disabled={activePageIndex <= 0}
                  title="上一頁"
                  className="rounded-lg p-1 transition hover:bg-white disabled:opacity-30"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <span className="min-w-12 px-1.5 text-center tabular-nums">
                  {activePageIndex + 1} / {docPages.length}
                </span>
                <button
                  type="button"
                  onClick={() => handleStepPage(1)}
                  disabled={activePageIndex < 0 || activePageIndex >= docPages.length - 1}
                  title="下一頁"
                  className="rounded-lg p-1 transition hover:bg-white disabled:opacity-30"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleToggleNeedHelp()}
              title={student.needHelp ? '點擊取消舉手' : '舉手向老師求助'}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                student.needHelp
                  ? 'bg-amber-500 text-white shadow-xs hover:bg-amber-600'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-amber-50 hover:text-amber-700'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {student.needHelp ? '已舉手求助' : '舉手'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPersonalLink()}
              title="複製個人作答連結"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Link2 className="h-3.5 w-3.5 text-[#1E3A5F]" />
              )}
              <span className="hidden md:inline">{copiedLink ? '已複製' : '個人連結'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={Boolean(exportProgress)}
              title="匯出個人工作紙 PDF（供上載至 Google Classroom）"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A5F] px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#162C49] disabled:opacity-60"
            >
              {exportProgress ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    匯出 {exportProgress.done}/{exportProgress.total}
                  </span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span>匯出 PDF</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 多份文件切換列（如《閱讀材料》、《答題紙》） */}
        {bundle.documents.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 bg-[#FCF9F1]/70 px-3 py-1.5 sm:px-4">
            {bundle.documents.map((doc) => {
              const isCurrent = doc.id === activeDocId;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => handleSwitchDoc(doc.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-bold transition ${
                    isCurrent
                      ? 'bg-[#1E3A5F] text-white shadow-xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-[#E8EEF5] hover:text-[#1E3A5F]'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  {doc.title}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* 主紙張作答畫布 */}
      {activePage ? (
        <WorksheetBoard
          page={activePage}
          baseImageUrlOverride={activeStudentPageData?.customBaseImageUrl}
          editableLayer="student"
          activeTool={activeTool}
          color={activeTool === 'highlighter' ? highlighterColor : inkColor}
          penWidthRatio={penWidthRatio}
          highlighterWidthRatio={highlighterWidthRatio}
          activeStampId=""
          applePencilOnly={applePencilOnly}
          doubleTapSwitchEnabled={doubleTapSwitchEnabled}
          studentStrokes={activeStudentPageData?.studentStrokes ?? []}
          studentTexts={activeStudentPageData?.studentTexts ?? []}
          feedbackStrokes={activeStudentPageData?.feedbackStrokes ?? []}
          feedbackTexts={activeStudentPageData?.feedbackTexts ?? []}
          stickers={activeStudentPageData?.stickers ?? []}
          zones={[]}
          selectedZoneId={null}
          viewingSchemeZoneId={null}
          zoom={zoom}
          onZoomChange={setZoom}
          onSelectZone={() => {}}
          onToggleScheme={() => {}}
          onCommitStrokes={handleCommitStrokes}
          onCommitTexts={handleCommitTexts}
          onGestureUndo={() => runScopedUndo(historyScopeKey)}
          onGestureRedo={() => runScopedRedo(historyScopeKey)}
          onQuickSwitchPenEraser={handleQuickSwitchPenEraser}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm font-semibold text-slate-500">
          此功課尚未加入工作紙頁面。
        </div>
      )}

      {/* 學生端精簡懸浮工具列 */}
      <StudentToolDock
        activeTool={activeTool}
        color={inkColor}
        highlighterColor={highlighterColor}
        penWidthRatio={penWidthRatio}
        highlighterWidthRatio={highlighterWidthRatio}
        applePencilOnly={applePencilOnly}
        canUndo={canUndo}
        canRedo={canRedo}
        onSelectTool={handleSelectTool}
        onChangeColor={setInkColor}
        onChangeHighlighterColor={setHighlighterColor}
        onChangePenWidth={setPenWidthRatio}
        onChangeHighlighterWidth={setHighlighterWidthRatio}
        onToggleApplePencilOnly={toggleApplePencilOnly}
        onUndo={() => runScopedUndo(historyScopeKey)}
        onRedo={() => runScopedRedo(historyScopeKey)}
      />
    </div>
  );
}
