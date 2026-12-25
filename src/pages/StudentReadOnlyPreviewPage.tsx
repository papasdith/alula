import { useEffect, useMemo, useState } from 'react';
import {
  Award,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileText,
  Loader2,
  Lock,
  MessageSquareText,
} from 'lucide-react';
import {
  calculateStudentLessonScore,
  computeEffectiveLessonScore,
  extractStudentRubricBreakdown,
  filterVisibleStudentPages,
  resolveLessonScoringConfig,
  type Page,
  type StudentDoc,
} from '@/core';
import {
  studentRepo,
  type LessonWorkspaceBundle,
} from '@/core/storage';
import { WorksheetBoard } from '@/canvas/WorksheetBoard';
import { exportStudentPdf } from '@/canvas/exportStudentPdf';
import { VoiceAudioPlayer } from '@/components/VoiceAudioPlayer';
import {
  PageViewModeToggle,
  ScrollPagesStack,
  usePageViewMode,
} from '@/components/ScrollPagesStack';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

export interface StudentReadOnlyPreviewPageProps {
  workCode: string;
  studentKey: string;
}

/**
 * 純預覽唯讀查簿頁（/v/:workCode/:studentKey）：
 * - 徹底鎖死防誤改（零書寫／擦除／編輯工具），供老師查簿、科主任檢視及 Excel 成績表連結引用
 * - 支援多模式檢視開關（分色得分徽章／紅筆與貼紙／老師母版／右側氣泡評語欄）與一鍵下載高清 PDF
 */
export function StudentReadOnlyPreviewPage({
  workCode,
  studentKey,
}: StudentReadOnlyPreviewPageProps) {
  const [bundle, setBundle] = useState<LessonWorkspaceBundle | null>(null);
  const [student, setStudent] = useState<StudentDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);

  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pageViewMode, setPageViewMode] = usePageViewMode('alula_preview_view_mode_v1');
  const [scrollToPageNonce, setScrollToPageNonce] = useState(0);

  // 檢視圖層開關
  const [showScores, setShowScores] = useState(true);
  const [showFeedback, setShowFeedback] = useState(true);
  const [showCorrection, setShowCorrection] = useState(true);
  const [showMaster, setShowMaster] = useState(true);
  const [showPinSidebar, setShowPinSidebar] = useState(true);
  const [showScoreBreakdown, setShowScoreBreakdown] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);

  const showToast = useWorkspaceStore((s) => s.showToast);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setNotFound(false);

    void (async () => {
      const result = await studentRepo.loadStudentWorkspace(workCode, studentKey);
      if (!active) return;
      if (!result) {
        setNotFound(true);
        setLoading(false);
        return;
      }
      const { bundle: loaded, student: foundStudent } = result;
      setBundle(loaded);
      setStudent(foundStudent);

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
  }, [workCode, studentKey]);

  const docPages = useMemo(() => {
    if (!bundle || !activeDocId) return [];
    const raw = bundle.pages
      .filter((p) => p.documentId === activeDocId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    if (!student) return raw;
    const stuPageData = bundle.studentPageData.filter((pd) => pd.studentDocId === student.id);
    return filterVisibleStudentPages(raw, stuPageData, { lessonMode: bundle.lesson.mode });
  }, [bundle, activeDocId, student]);

  const activePage = useMemo(() => {
    if (!docPages.length) return null;
    return docPages.find((p) => p.id === activePageId) ?? docPages[0] ?? null;
  }, [docPages, activePageId]);

  const activePageIndex = useMemo(
    () => docPages.findIndex((p) => p.id === activePageId),
    [docPages, activePageId],
  );

  // 鍵盤 ← / → 快速翻頁
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const nextIdx = activePageIndex + (e.key === 'ArrowRight' ? 1 : -1);
      if (nextIdx >= 0 && nextIdx < docPages.length) {
        e.preventDefault();
        setActivePageId(docPages[nextIdx].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePageIndex, docPages]);

  const activeStudentPageData = useMemo(() => {
    if (!bundle || !student || !activePage) return null;
    return (
      bundle.studentPageData.find(
        (pd) => pd.studentDocId === student.id && pd.pageId === activePage.id,
      ) ?? null
    );
  }, [bundle, student, activePage]);

  const rawRubricBreakdown = useMemo(
    () =>
      bundle && student
        ? extractStudentRubricBreakdown(bundle.studentPageData, student.id)
        : null,
    [bundle, student],
  );

  const lessonScoringConfig = useMemo(
    () => resolveLessonScoringConfig(bundle?.lesson),
    [bundle?.lesson],
  );

  const pageZones = useMemo(() => {
    if (!bundle || !activePage) return [];
    return bundle.zones
      .filter((z) => z.pageId === activePage.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [bundle, activePage]);

  const studentScoreSummary = useMemo(() => {
    if (!bundle || !student) return null;
    return calculateStudentLessonScore({
      student,
      documents: bundle.documents,
      pages: bundle.pages,
      zones: bundle.zones,
      pageDataList: bundle.studentPageData.filter((pd) => pd.studentDocId === student.id),
      scoreRecords: bundle.scoreRecords.filter((r) => r.studentDocId === student.id),
    });
  }, [bundle, student]);

  const allStudentZoneScores = useMemo(() => {
    if (!studentScoreSummary) return [];
    return studentScoreSummary.documentSummaries.flatMap((ds) => ds.zoneScores);
  }, [studentScoreSummary]);

  const rawZoneScoreMap = useMemo(() => {
    const map = new Map<string, number | null>();
    allStudentZoneScores.forEach((zs) => map.set(zs.zone.id, zs.score));
    return map;
  }, [allStudentZoneScores]);

  const studentZoneScoreMap = useMemo(() => {
    if (!showScores) return new Map<string, number | null>();
    return rawZoneScoreMap;
  }, [rawZoneScoreMap, showScores]);

  const effectiveStudentScore = useMemo(
    () =>
      computeEffectiveLessonScore({
        config: lessonScoringConfig,
        rawEarned: studentScoreSummary?.totalScore ?? null,
        rawMax: studentScoreSummary?.maxScore ?? 0,
        manualTotalScore: student?.manualTotalScore ?? null,
        zones: bundle?.zones ?? [],
        zoneScoreMap: rawZoneScoreMap,
        rubricBreakdown: rawRubricBreakdown,
      }),
    [
      lessonScoringConfig,
      studentScoreSummary,
      student?.manualTotalScore,
      bundle?.zones,
      rawZoneScoreMap,
      rawRubricBreakdown,
    ],
  );

  const rubricBreakdown = effectiveStudentScore.showRubricBreakdown ? rawRubricBreakdown : null;

  const pagePins = useMemo(() => {
    if (!showFeedback || !activeStudentPageData) return [];
    return activeStudentPageData.stickers.filter(
      (s) => s.category === 'pin' && (s.label.trim() !== '' || Boolean(s.audioUrl)),
    );
  }, [activeStudentPageData, showFeedback]);

  // 依據「顯示老師母版」開關決定傳入畫布的 Page 物件
  const displayPage: Page | null = useMemo(() => {
    if (!activePage) return null;
    if (showMaster) return activePage;
    return { ...activePage, masterStrokes: [], masterTexts: [] };
  }, [activePage, showMaster]);

  const handleSwitchDoc = (docId: string) => {
    if (!bundle) return;
    setActiveDocId(docId);
    const first = bundle.pages
      .filter((p) => p.documentId === docId)
      .sort((a, b) => a.sortOrder - b.sortOrder)[0];
    setActivePageId(first?.id ?? null);
  };

  const handleExportPdf = async () => {
    if (!bundle || !student || exportProgress) return;
    const myPageData = bundle.studentPageData.filter((pd) => pd.studentDocId === student.id);
    const fullScoreMap = new Map<string, number | null>();
    allStudentZoneScores.forEach((zs) => fullScoreMap.set(zs.zone.id, zs.score));
    setExportProgress({ done: 0, total: bundle.pages.length });
    try {
      await exportStudentPdf({
        lessonTitle: bundle.lesson.title,
        studentDisplayName: student.studentKey,
        documents: bundle.documents,
        pages: bundle.pages,
        zones: bundle.zones,
        zoneScoreMap: fullScoreMap,
        totalEarned: effectiveStudentScore.earned,
        totalMax: effectiveStudentScore.max,
        studentPageData: myPageData,
        includeTypoWallAppendix: Boolean(lessonScoringConfig.includeTypoReport),
        onProgress: (done, total) => setExportProgress({ done, total }),
      });
      showToast('已匯出高清查簿 PDF', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出 PDF 失敗，請重試', 'error');
    } finally {
      setExportProgress(null);
    }
  };

  if (loading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F2EA] text-[#6E6259]">
        <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#1C1917]" />
        <p className="text-sm font-semibold">正在開啟唯讀查簿預覽…</p>
      </div>
    );
  }

  if (notFound || !bundle || !student) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F6F2EA] px-6 text-center">
        <div className="max-w-md rounded-3xl border border-[#E7DFD1] bg-white p-8 shadow-sm">
          <Lock className="mx-auto mb-3 h-8 w-8 text-[#8C7A6B]" />
          <h1 className="text-base font-extrabold text-[#1C1917]">找不到此唯讀卷面</h1>
          <p className="mt-2 text-xs leading-relaxed text-[#6E6259]">
            請確認功課代碼（<span className="font-mono font-bold">{workCode}</span>）與學生連結是否正確，或聯絡任課老師重新提供查簿連結。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#F6F2EA]">
      {/* 頂部唯讀查簿列 */}
      <header className="z-20 shrink-0 border-b border-[#E7DFD1] bg-[#FAF6EE]/95 pt-[env(safe-area-inset-top)] shadow-2xs backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5">
          {/* 左：唯讀鎖標誌、學生姓名、功課標題 */}
          <div className="flex min-w-0 items-center gap-2">
            <img
              src="/alula-logo.jpg"
              alt="Alula"
              className="hidden h-7 w-7 shrink-0 rounded-lg border border-[#E7DFD1] object-cover sm:block"
            />
            <span className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#EFE8DB] px-2.5 py-1 text-[11px] font-extrabold text-[#6E6259] ring-1 ring-[#E7DFD1]">
              <Lock className="h-3 w-3" />
              唯讀查簿
            </span>
            <span className="inline-flex shrink-0 items-center rounded-xl bg-[#6C7278] px-2.5 py-1 text-xs font-extrabold text-white">
              {student.studentKey}
            </span>
            <h1 className="truncate text-sm font-extrabold text-[#1C1917]">
              {bundle.lesson.title}
            </h1>
          </div>

          {/* 右：檢視開關、總分、翻頁、下載 PDF */}
          <div className="flex flex-wrap items-center gap-1.5">
            {/* 圖層檢視開關 */}
            <div className="flex items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white p-0.5 text-[11px] font-bold">
              <span className="hidden items-center gap-1 px-1.5 text-[#8C7A6B] md:inline-flex">
                <Eye className="h-3 w-3" />
                顯示：
              </span>
              {(
                [
                  { label: '得分', active: showScores, toggle: () => setShowScores((v) => !v) },
                  { label: '紅筆貼紙', active: showFeedback, toggle: () => setShowFeedback((v) => !v) },
                  { label: '改正', active: showCorrection, toggle: () => setShowCorrection((v) => !v) },
                  { label: '母版', active: showMaster, toggle: () => setShowMaster((v) => !v) },
                ] as const
              ).map((item) => (
                <button
                  key={item.label}
                  type="button"
                  onClick={item.toggle}
                  className={`rounded-lg px-2 py-1 transition ${
                    item.active
                      ? 'bg-[#6C7278] text-white'
                      : 'text-[#8C7A6B] hover:bg-[#F6F2EA] hover:text-[#1C1917]'
                  }`}
                >
                  {item.label}
                </button>
              ))}
              {pagePins.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowPinSidebar((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 transition ${
                    showPinSidebar
                      ? 'bg-[#B55647] text-white'
                      : 'text-[#B55647] hover:bg-rose-50'
                  }`}
                >
                  <MessageSquareText className="h-3 w-3" />
                  評語 ({pagePins.length})
                </button>
              )}
            </div>

            {effectiveStudentScore.earned !== null && effectiveStudentScore.earned > 0 && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowScoreBreakdown((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#CFDCD4] bg-[#EDF3EF] px-2.5 py-1.5 text-xs font-extrabold text-[#365141] transition hover:bg-[#E2ECE6]"
                >
                  <Award className="h-3.5 w-3.5 text-[#587865]" />
                  <span>
                    {`${effectiveStudentScore.earned}${
                      effectiveStudentScore.max > 0 ? ` / ${effectiveStudentScore.max}` : ' 分'
                    }`}
                  </span>
                </button>
                {showScoreBreakdown && (
                  <div className="absolute top-full right-0 z-40 mt-2 w-64 rounded-2xl border border-[#E7DFD1] bg-white p-3 shadow-xl">
                    <div className="mb-2 flex items-center justify-between border-b border-[#F2EBE0] pb-1.5">
                      <span className="text-xs font-extrabold text-[#1C1917]">分項與總分明細</span>
                      <span className="text-xs font-black text-[#4A6B57]">
                        {`${effectiveStudentScore.earned}${
                          effectiveStudentScore.max > 0 ? ` / ${effectiveStudentScore.max}` : ' 分'
                        }`}
                      </span>
                    </div>
                    <div className="max-h-64 space-y-1.5 overflow-y-auto">
                      {rubricBreakdown &&
                        rubricBreakdown.items.map((it) => (
                          <div key={it.id} className="flex items-center justify-between text-xs">
                            <span className="font-bold text-[#44403C]">{it.name}</span>
                            <span
                              className={`rounded-md px-2 py-0.5 font-extrabold ${
                                it.isDeduction
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-[#E2ECE6] text-[#365141]'
                              }`}
                            >
                              {it.isDeduction ? `−${it.score}` : `${it.score} / ${it.maxScore}`}
                            </span>
                          </div>
                        ))}
                      {allStudentZoneScores.map((zs) => (
                        <div key={zs.zone.id} className="flex items-center justify-between text-xs">
                          <span className="font-bold text-[#44403C]">{zs.zone.label}</span>
                          <span className="rounded-md bg-[#FAF6EE] px-2 py-0.5 font-extrabold text-[#1C1917]">
                            {zs.score === null ? '待批改' : `${zs.score} / ${zs.maxScore}`}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {docPages.length > 1 && (
              <>
                <PageViewModeToggle mode={pageViewMode} onChange={setPageViewMode} compact />
                <div className="flex items-center rounded-xl border border-[#E7DFD1] bg-white p-0.5 text-xs font-bold text-[#1C1917]">
                  <button
                    type="button"
                    onClick={() => {
                      if (activePageIndex > 0) {
                        setActivePageId(docPages[activePageIndex - 1].id);
                        setScrollToPageNonce((n) => n + 1);
                      }
                    }}
                    disabled={activePageIndex <= 0}
                    className="rounded-lg p-1 hover:bg-[#F6F2EA] disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-12 px-1.5 text-center tabular-nums">
                    {activePageIndex + 1} / {docPages.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (activePageIndex < docPages.length - 1) {
                        setActivePageId(docPages[activePageIndex + 1].id);
                        setScrollToPageNonce((n) => n + 1);
                      }
                    }}
                    disabled={activePageIndex < 0 || activePageIndex >= docPages.length - 1}
                    className="rounded-lg p-1 hover:bg-[#F6F2EA] disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={Boolean(exportProgress)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-60"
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
                  <span>下載 PDF</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 永遠可見的分項與總分條 */}
        {rubricBreakdown && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E6E5DF] bg-[#F4F8F5] px-3 py-1.5 text-[11px] sm:px-5">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#6E8F7B] px-2 py-0.5 font-bold text-white">
              總分 {rubricBreakdown.total} / {rubricBreakdown.maxScore}
            </span>
            {rubricBreakdown.items.map((it) => (
              <span
                key={it.id}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold tabular-nums ${
                  it.isDeduction
                    ? 'border-[#E8C5BE] bg-[#FCF6F5] text-[#B55647]'
                    : 'border-[#D4E2D9] bg-white text-[#2F4A39]'
                }`}
              >
                <span>{it.name}</span>
                <span className="font-bold">
                  {it.isDeduction ? `−${it.score}` : `${it.score}/${it.maxScore}`}
                </span>
              </span>
            ))}
          </div>
        )}

        {/* 多份文件切換列 */}
        {bundle.documents.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-t border-[#EFE8DB] bg-[#FCF9F1]/70 px-3 py-1.5 sm:px-5">
            {bundle.documents.map((doc) => {
              const isCurrent = doc.id === activeDocId;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => handleSwitchDoc(doc.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-bold transition ${
                    isCurrent
                      ? 'bg-[#6C7278] text-white shadow-xs'
                      : 'bg-white text-[#57534E] ring-1 ring-[#E7DFD1] hover:bg-[#F1E8D8]'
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

      {/* 主體：純唯讀紙張 + 可收合右側氣泡評語邊欄 */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        {docPages.length > 0 && pageViewMode === 'scroll' ? (
          <ScrollPagesStack
            pages={docPages}
            activePageId={activePage?.id ?? null}
            zoom={zoom}
            onZoomChange={setZoom}
            scrollToActiveNonce={scrollToPageNonce}
            onVisiblePageChange={(pid) => setActivePageId(pid)}
            renderPage={(p) => {
              const pd = bundle.studentPageData.find(
                (item) => item.studentDocId === student.id && item.pageId === p.id,
              ) ?? null;
              const pZones = showScores
                ? bundle.zones
                    .filter((z) => z.pageId === p.id)
                    .sort((a, b) => a.sortOrder - b.sortOrder)
                : [];
              const pDisplay = {
                ...p,
                masterStrokes: showMaster ? p.masterStrokes : [],
                masterTexts: showMaster ? p.masterTexts : [],
              };
              return (
                <WorksheetBoard
                  page={pDisplay}
                  embeddedInScrollStack
                  baseImageUrlOverride={pd?.customBaseImageUrl}
                  pageOffsetX={pd?.pageOffsetX ?? 0}
                  pageOffsetY={pd?.pageOffsetY ?? 0}
                  editableLayer="student"
                  activeTool="hand"
                  color="#1C1917"
                  penWidthRatio={0.0034}
                  highlighterWidthRatio={0.02}
                  activeStampId=""
                  applePencilOnly={false}
                  doubleTapSwitchEnabled={false}
                  studentStrokes={pd?.studentStrokes ?? []}
                  studentTexts={pd?.studentTexts ?? []}
                  feedbackStrokes={showFeedback ? (pd?.feedbackStrokes ?? []) : []}
                  feedbackTexts={showFeedback ? (pd?.feedbackTexts ?? []) : []}
                  correctionStrokes={showCorrection ? (pd?.correctionStrokes ?? []) : []}
                  correctionTexts={showCorrection ? (pd?.correctionTexts ?? []) : []}
                  stickers={showFeedback ? (pd?.stickers ?? []) : []}
                  zones={pZones}
                  zoneScoreMap={studentZoneScoreMap}
                  selectedZoneId={null}
                  viewingSchemeZoneId={null}
                  zoom={zoom}
                  onZoomChange={setZoom}
                  onSelectZone={() => {}}
                  onToggleScheme={() => {}}
                  onCommitStrokes={() => {}}
                  onCommitTexts={() => {}}
                />
              );
            }}
          />
        ) : displayPage ? (
          <WorksheetBoard
            page={displayPage}
            baseImageUrlOverride={activeStudentPageData?.customBaseImageUrl}
            pageOffsetX={activeStudentPageData?.pageOffsetX ?? 0}
            pageOffsetY={activeStudentPageData?.pageOffsetY ?? 0}
            editableLayer="student"
            activeTool="hand"
            color="#1C1917"
            penWidthRatio={0.0034}
            highlighterWidthRatio={0.02}
            activeStampId=""
            applePencilOnly={false}
            doubleTapSwitchEnabled={false}
            studentStrokes={activeStudentPageData?.studentStrokes ?? []}
            studentTexts={activeStudentPageData?.studentTexts ?? []}
            feedbackStrokes={showFeedback ? (activeStudentPageData?.feedbackStrokes ?? []) : []}
            feedbackTexts={showFeedback ? (activeStudentPageData?.feedbackTexts ?? []) : []}
            correctionStrokes={showCorrection ? (activeStudentPageData?.correctionStrokes ?? []) : []}
            correctionTexts={showCorrection ? (activeStudentPageData?.correctionTexts ?? []) : []}
            stickers={showFeedback ? (activeStudentPageData?.stickers ?? []) : []}
            zones={pageZones}
            zoneScoreMap={studentZoneScoreMap}
            selectedZoneId={null}
            viewingSchemeZoneId={null}
            zoom={zoom}
            onZoomChange={setZoom}
            onSelectZone={() => {}}
            onToggleScheme={() => {}}
            onCommitStrokes={() => {}}
            onCommitTexts={() => {}}
          />
        ) : (
          <div className="flex flex-1 items-center justify-center text-sm font-semibold text-[#8C7A6B]">
            此功課尚未加入工作紙頁面。
          </div>
        )}

        {/* 右側氣泡評語一覽欄（當本頁有氣泡註解或語音評語且開啟時顯示） */}
        {showPinSidebar && pagePins.length > 0 && (
          <aside className="hidden w-72 shrink-0 flex-col border-l border-[#E7DFD1] bg-[#FAF6EE] md:flex">
            <div className="border-b border-[#E7DFD1] px-4 py-3">
              <h2 className="flex items-center gap-1.5 text-xs font-extrabold text-[#1C1917]">
                <MessageSquareText className="h-4 w-4 text-[#B55647]" />
                本頁老師氣泡評語（{pagePins.length}）
              </h2>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5">
              {pagePins.map((pin, idx) => (
                <div
                  key={pin.id}
                  className="rounded-2xl border border-[#F5B5A9] bg-white p-3 shadow-2xs"
                >
                  <div className="mb-1 flex items-center gap-1.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#B55647] text-[10px] font-black text-white">
                      {idx + 1}
                    </span>
                    <span className="text-[11px] font-extrabold text-[#B55647]">
                      評語 #{idx + 1}
                    </span>
                  </div>
                  {pin.label.trim() && (
                    <p className="whitespace-pre-wrap text-xs leading-relaxed font-medium text-[#1C1917]">
                      {pin.label}
                    </p>
                  )}
                  {pin.audioUrl && (
                    <div className="mt-2 rounded-xl border border-[#E6E5DF] bg-[#F8F9F7] p-2">
                      <div className="mb-1 text-[10px] font-bold text-[#355570]">
                        🎙️ 老師語音評語
                        {pin.audioDurationSec
                          ? `（${String(Math.floor(pin.audioDurationSec / 60)).padStart(2, '0')}:${String(
                              Math.round(pin.audioDurationSec % 60),
                            ).padStart(2, '0')}）`
                          : ''}
                      </div>
                      <VoiceAudioPlayer src={pin.audioUrl} />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
