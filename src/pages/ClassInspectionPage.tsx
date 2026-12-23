import { useEffect, useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FileStack,
  Loader2,
  Lock,
  MessageSquareText,
  Search,
  Users,
} from 'lucide-react';
import { calculateStudentLessonScore } from '@/core';
import {
  lessonRepo,
  type ClassInspectionStatusResult,
  type LessonWorkspaceBundle,
} from '@/core/storage';
import { WorksheetBoard } from '@/canvas/WorksheetBoard';
import {
  exportClassGradedPdf,
  exportGradedPdf,
  type ClassPdfExportProgress,
} from '@/canvas/exportStudentPdf';
import { prewarmPdfPageImage } from '@/canvas/pdfPageCache';
import { VoiceAudioPlayer } from '@/components/VoiceAudioPlayer';
import {
  PageViewModeToggle,
  ScrollPagesStack,
  usePageViewMode,
} from '@/components/ScrollPagesStack';

export interface ClassInspectionPageProps {
  workCode: string;
  token: string;
}

/**
 * 全班一條連結唯讀查簿專頁（/inspect/:workCode/:token）：
 * - 供科主任／副主任查簿專用：只需一條網址即可免登入翻閱全班學生已批改卷面（100% 唯讀鎖死）
 * - 左側為全班學生名單＋得分概覽，點選即刻查看高清原卷、紅筆、貼紙與右側氣泡評語
 * - 支援下載單生高清 PDF 或一次下載全班合併 PDF 存檔
 */
export function ClassInspectionPage({ workCode, token }: ClassInspectionPageProps) {
  const [bundle, setBundle] = useState<LessonWorkspaceBundle | null>(null);
  const [allowDownload, setAllowDownload] = useState(false);
  const [statusInfo, setStatusInfo] = useState<ClassInspectionStatusResult | null>(null);
  const [passcodeInput, setPasscodeInput] = useState('');
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [unlocking, setUnlocking] = useState(false);
  const [loading, setLoading] = useState(true);
  const [activeStudentId, setActiveStudentId] = useState<string | null>(null);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pageViewMode, setPageViewMode] = usePageViewMode('alula_inspect_view_mode_v1');
  const [scrollToPageNonce, setScrollToPageNonce] = useState(0);

  const [showScores, setShowScores] = useState(true);
  const [showFeedback, setShowFeedback] = useState(true);
  const [showCorrection, setShowCorrection] = useState(true);
  const [showMaster, setShowMaster] = useState(true);
  const [showPinSidebar, setShowPinSidebar] = useState(true);

  const [singleExportProgress, setSingleExportProgress] = useState<{ done: number; total: number } | null>(null);
  const [classExportProgress, setClassExportProgress] = useState<ClassPdfExportProgress | null>(null);

  const hydrateLoadedBundle = (loaded: LessonWorkspaceBundle, canDownload: boolean) => {
    setBundle(loaded);
    setAllowDownload(canDownload);
    const sorted = loaded.students
      .slice()
      .sort((a, b) => a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }));
    setActiveStudentId(sorted[0]?.id ?? null);
    const firstDoc = loaded.documents[0] ?? null;
    setActiveDocId(firstDoc?.id ?? null);
    const firstPage = firstDoc
      ? loaded.pages
          .filter((p) => p.documentId === firstDoc.id)
          .sort((a, b) => a.sortOrder - b.sortOrder)[0] ?? null
      : null;
    setActivePageId(firstPage?.id ?? null);
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setBundle(null);
    setPasscodeError(null);
    setPasscodeInput('');

    void lessonRepo
      .getClassInspectionStatus(workCode, token)
      .then(async (st) => {
        if (!active) return;
        setStatusInfo(st);
        if (st.status === 'ok') {
          const res = await lessonRepo.getClassInspectionBundle(workCode, token);
          if (!active) return;
          if (res.bundle) {
            hydrateLoadedBundle(res.bundle, res.allowDownload);
          } else if (res.error === 'DISABLED') {
            setStatusInfo({ status: 'disabled', lessonTitle: st.lessonTitle, workCode: st.workCode });
          } else if (res.error === 'EXPIRED') {
            setStatusInfo({ status: 'expired', lessonTitle: st.lessonTitle, workCode: st.workCode });
          } else if (res.error === 'INVALID_PASSCODE') {
            setStatusInfo({ ...st, status: 'requires_passcode' });
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workCode, token]);

  const handleUnlockWithPasscode = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = passcodeInput.trim();
    if (!cleaned) {
      setPasscodeError('請輸入查簿密碼');
      return;
    }
    setUnlocking(true);
    setPasscodeError(null);
    try {
      const res = await lessonRepo.getClassInspectionBundle(workCode, token, cleaned);
      if (res.bundle) {
        hydrateLoadedBundle(res.bundle, res.allowDownload);
      } else if (res.error === 'INVALID_PASSCODE') {
        setPasscodeError('查簿密碼不正確，請向科任老師確認後重試。');
      } else if (res.error === 'EXPIRED') {
        setStatusInfo((prev) => ({ ...(prev ?? {}), status: 'expired' }));
      } else if (res.error === 'DISABLED') {
        setStatusInfo((prev) => ({ ...(prev ?? {}), status: 'disabled' }));
      } else {
        setPasscodeError('無法開啟查簿專頁，請確認連結是否正確。');
      }
    } finally {
      setUnlocking(false);
    }
  };

  const sortedStudents = useMemo(() => {
    if (!bundle) return [];
    return bundle.students
      .slice()
      .sort((a, b) => a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }));
  }, [bundle]);

  const studentSummaryMap = useMemo(() => {
    const map = new Map<
      string,
      {
        totalScore: number | null;
        maxScore: number;
        zoneScoreMap: Map<string, number | null>;
      }
    >();
    if (!bundle) return map;
    for (const stu of sortedStudents) {
      const sum = calculateStudentLessonScore({
        student: stu,
        documents: bundle.documents,
        pages: bundle.pages,
        zones: bundle.zones,
        pageDataList: bundle.studentPageData.filter((pd) => pd.studentDocId === stu.id),
        scoreRecords: bundle.scoreRecords.filter((r) => r.studentDocId === stu.id),
      });
      const zMap = new Map<string, number | null>();
      for (const ds of sum.documentSummaries) {
        for (const zs of ds.zoneScores) zMap.set(zs.zone.id, zs.score);
      }
      map.set(stu.id, {
        totalScore: sum.totalScore,
        maxScore: sum.maxScore,
        zoneScoreMap: zMap,
      });
    }
    return map;
  }, [bundle, sortedStudents]);

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sortedStudents;
    return sortedStudents.filter((s) =>
      `${s.studentNo ?? ''} ${s.displayName} ${s.studentKey}`.toLowerCase().includes(q),
    );
  }, [sortedStudents, search]);

  const activeStudent = useMemo(
    () => sortedStudents.find((s) => s.id === activeStudentId) ?? sortedStudents[0] ?? null,
    [sortedStudents, activeStudentId],
  );
  const activeStudentIdx = activeStudent
    ? sortedStudents.findIndex((s) => s.id === activeStudent.id)
    : -1;

  const visibleDocuments = useMemo(() => {
    if (!bundle) return [];
    return bundle.documents;
  }, [bundle]);

  const activeDoc = useMemo(
    () => visibleDocuments.find((d) => d.id === activeDocId) ?? visibleDocuments[0] ?? null,
    [visibleDocuments, activeDocId],
  );

  const docPages = useMemo(() => {
    if (!bundle || !activeDoc) return [];
    return bundle.pages
      .filter((p) => p.documentId === activeDoc.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [bundle, activeDoc]);

  const activePageIndex = Math.max(0, docPages.findIndex((p) => p.id === activePageId));
  const activePage = docPages[activePageIndex] ?? null;

  const activePageData = useMemo(() => {
    if (!bundle || !activeStudent || !activePage) return null;
    return (
      bundle.studentPageData.find(
        (pd) => pd.studentDocId === activeStudent.id && pd.pageId === activePage.id,
      ) ?? null
    );
  }, [bundle, activeStudent, activePage]);

  const activeStudentSummary = activeStudent ? studentSummaryMap.get(activeStudent.id) : undefined;

  const pageZones = useMemo(() => {
    if (!bundle || !activePage) return [];
    return bundle.zones
      .filter((z) => z.pageId === activePage.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [bundle, activePage]);

  const pagePins = useMemo(() => {
    if (!activePageData) return [];
    return activePageData.stickers.filter(
      (s) => s.category === 'pin' && (s.label.trim() !== '' || Boolean(s.audioUrl)),
    );
  }, [activePageData]);

  // 背景預載下一頁與下一位學生
  useEffect(() => {
    if (!bundle || !activeStudent || !activePage) return;
    const timer = window.setTimeout(() => {
      const nextPage = docPages[activePageIndex + 1];
      if (nextPage) {
        const pd = bundle.studentPageData.find(
          (p) => p.studentDocId === activeStudent.id && p.pageId === nextPage.id,
        );
        prewarmPdfPageImage(pd?.customBaseImageUrl || nextPage.baseImageUrl, 1400);
      }
      const nextStu = activeStudentIdx >= 0 ? sortedStudents[activeStudentIdx + 1] : null;
      if (nextStu) {
        const pd = bundle.studentPageData.find(
          (p) => p.studentDocId === nextStu.id && p.pageId === activePage.id,
        );
        prewarmPdfPageImage(pd?.customBaseImageUrl || activePage.baseImageUrl, 1400);
      }
    }, 150);
    return () => window.clearTimeout(timer);
  }, [bundle, activeStudent, activeStudentIdx, activePage, activePageIndex, docPages, sortedStudents]);

  // 鍵盤快速翻閱：←/→ 換頁；PageUp/PageDown 換學生
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft' && activePageIndex > 0) {
        e.preventDefault();
        setActivePageId(docPages[activePageIndex - 1].id);
      } else if (e.key === 'ArrowRight' && activePageIndex < docPages.length - 1) {
        e.preventDefault();
        setActivePageId(docPages[activePageIndex + 1].id);
      } else if (e.key === 'PageUp' && activeStudentIdx > 0) {
        e.preventDefault();
        setActiveStudentId(sortedStudents[activeStudentIdx - 1].id);
      } else if (e.key === 'PageDown' && activeStudentIdx < sortedStudents.length - 1) {
        e.preventDefault();
        setActiveStudentId(sortedStudents[activeStudentIdx + 1].id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activePageIndex, docPages, activeStudentIdx, sortedStudents]);

  const classStats = useMemo(() => {
    let graded = 0;
    let ratioSum = 0;
    let ratioCount = 0;
    studentSummaryMap.forEach((s) => {
      if (s.totalScore !== null) {
        graded += 1;
        if (s.maxScore > 0) {
          ratioSum += Math.min(1, s.totalScore / s.maxScore);
          ratioCount += 1;
        }
      }
    });
    return {
      total: sortedStudents.length,
      graded,
      avgPct: ratioCount > 0 ? Math.round((ratioSum / ratioCount) * 100) : null,
    };
  }, [studentSummaryMap, sortedStudents.length]);

  const handleDownloadCurrentStudentPdf = async () => {
    if (!bundle || !activeStudent || singleExportProgress) return;
    setSingleExportProgress({ done: 0, total: Math.max(1, bundle.pages.length) });
    try {
      await exportGradedPdf({
        lessonTitle: bundle.lesson.title,
        studentDisplayName: activeStudent.studentKey,
        documents: visibleDocuments,
        pages: bundle.pages,
        zones: bundle.zones,
        zoneScoreMap: activeStudentSummary?.zoneScoreMap ?? new Map(),
        totalEarned: activeStudentSummary?.totalScore ?? null,
        totalMax: activeStudentSummary?.maxScore ?? 0,
        studentPageData: bundle.studentPageData.filter((pd) => pd.studentDocId === activeStudent.id),
        options: {
          scope: 'all_docs',
          includeStudentLayer: true,
          includeFeedbackLayer: showFeedback,
          includeStickers: showFeedback,
          includeScoreBoxes: showScores,
          includeMasterLayer: showMaster,
          includeHeaderSummary: true,
          includeSidePanel: false,
          anonymousMode: false,
        },
        onProgress: (done, total) => setSingleExportProgress({ done, total }),
      });
    } finally {
      setSingleExportProgress(null);
    }
  };

  const handleDownloadWholeClassPdf = async () => {
    if (!bundle || sortedStudents.length === 0 || classExportProgress) return;
    setClassExportProgress({
      studentIndex: 1,
      studentTotal: sortedStudents.length,
      studentLabel: '準備中…',
      pageDone: 0,
      pageTotal: Math.max(1, bundle.pages.length),
      phase: 'rendering',
    });
    try {
      await exportClassGradedPdf({
        lessonTitle: bundle.lesson.title,
        documents: visibleDocuments,
        pages: bundle.pages,
        zones: bundle.zones,
        outputMode: 'merged',
        students: sortedStudents.map((stu) => {
          const sum = studentSummaryMap.get(stu.id);
          return {
            studentKey: stu.studentKey,
            displayName: stu.displayName || stu.studentKey,
            studentPageData: bundle.studentPageData.filter((pd) => pd.studentDocId === stu.id),
            zoneScoreMap: sum?.zoneScoreMap ?? new Map(),
            totalEarned: sum?.totalScore ?? null,
            totalMax: sum?.maxScore ?? 0,
          };
        }),
        options: {
          scope: 'all_docs',
          includeStudentLayer: true,
          includeFeedbackLayer: showFeedback,
          includeStickers: showFeedback,
          includeScoreBoxes: showScores,
          includeMasterLayer: showMaster,
          includeHeaderSummary: true,
          includeSidePanel: false,
          anonymousMode: false,
        },
        onProgress: (p) => setClassExportProgress(p),
      });
    } finally {
      setClassExportProgress(null);
    }
  };

  if (loading) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center bg-[#F6F2EA] text-[#57534E]">
        <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#1C1917]" />
        <p className="text-sm font-bold">正在載入全班查簿專頁…</p>
      </div>
    );
  }

  if (!bundle) {
    if (statusInfo?.status === 'requires_passcode') {
      return (
        <div className="flex h-dvh flex-col items-center justify-center bg-[#F6F2EA] px-6">
          <form
            onSubmit={(e) => void handleUnlockWithPasscode(e)}
            className="w-full max-w-sm rounded-3xl border border-[#E7DFD1] bg-white p-7 text-center shadow-sm"
          >
            <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EBF2F7] text-[#355570]">
              <Lock className="h-6 w-6" />
            </div>
            <h1 className="text-base font-extrabold text-[#1C1917]">全班唯讀查簿專頁</h1>
            {statusInfo.lessonTitle && (
              <p className="mt-1 text-xs font-bold text-[#537B9C]">《{statusInfo.lessonTitle}》</p>
            )}
            <p className="mt-2 text-xs leading-relaxed text-[#6E6259]">
              此查簿連結已啟用密碼保護，請輸入科任老師提供的查簿密碼以檢視全班卷面。
            </p>
            <input
              type="password"
              autoFocus
              value={passcodeInput}
              onChange={(e) => {
                setPasscodeInput(e.target.value);
                setPasscodeError(null);
              }}
              placeholder="輸入查簿密碼…"
              className="mt-4 w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2.5 text-center text-sm font-bold tracking-widest text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
            />
            {passcodeError && (
              <p className="mt-2 text-xs font-semibold text-[#B55647]">{passcodeError}</p>
            )}
            <button
              type="submit"
              disabled={unlocking}
              className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#537B9C] py-2.5 text-xs font-extrabold text-white transition hover:bg-[#456987] disabled:opacity-50"
            >
              {unlocking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {unlocking ? '正在驗證密碼…' : '驗證並進入查簿'}
            </button>
            {statusInfo.expiresAt && (
              <p className="mt-3 text-[11px] text-[#8C7A6B]">
                此連結有效至 {new Date(statusInfo.expiresAt).toLocaleDateString('zh-HK')}
              </p>
            )}
          </form>
        </div>
      );
    }

    const title =
      statusInfo?.status === 'disabled'
        ? '此查簿連結尚未開放或已關閉'
        : statusInfo?.status === 'expired'
          ? '此查簿連結已過期失效'
          : '找不到查簿專頁或安全碼不符';

    const desc =
      statusInfo?.status === 'disabled'
        ? '為保護學生私隱，查簿連結預設為關閉狀態。請聯絡科任老師於 9¾ 月台「查簿權限」開啟此功課的查簿存取。'
        : statusInfo?.status === 'expired'
          ? '此查簿連結已超過設定的開放期限並自動上鎖，如需繼續查閱請聯絡科任老師重新開放。'
          : '請確認連結是否完整（包含 Work Code 與 8 碼查簿安全存取碼），或請科任老師重新複製「全班查簿連結」。';

    return (
      <div className="flex h-dvh flex-col items-center justify-center bg-[#F6F2EA] px-6 text-center">
        <div className="max-w-md rounded-3xl border border-[#E7DFD1] bg-white p-8 shadow-sm">
          <Lock className="mx-auto mb-3 h-8 w-8 text-[#CE8461]" />
          <h1 className="text-base font-extrabold text-[#1C1917]">{title}</h1>
          {statusInfo?.lessonTitle && (
            <p className="mt-1 text-xs font-bold text-[#537B9C]">《{statusInfo.lessonTitle}》</p>
          )}
          <p className="mt-2 text-xs leading-relaxed text-[#6E6259]">{desc}</p>
        </div>
      </div>
    );
  }

  const displayPage = activePage
    ? {
        ...activePage,
        masterStrokes: showMaster ? activePage.masterStrokes : [],
        masterTexts: showMaster ? activePage.masterTexts : [],
      }
    : null;

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-[#F6F2EA]">
      {/* 頂部查簿專頁導覽列 */}
      <header className="safe-top shrink-0 border-b border-[#E7DFD1] bg-[#FAF6EE]/95 px-3 py-2.5 backdrop-blur-md sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/alula-logo.jpg"
              alt="Alula"
              className="h-8 w-8 shrink-0 rounded-xl border border-[#E7DFD1] bg-white object-cover"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-extrabold text-[#1C1917]">
                  {bundle.lesson.title}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-[#6C7278]/10 px-2 py-0.5 text-[10px] font-extrabold text-[#383B38]">
                  <Lock className="h-2.5 w-2.5" />
                  全班唯讀查簿專頁
                </span>
              </div>
              <p className="text-[11px] font-semibold text-[#8C7A6B]">
                共 {classStats.total} 位學生 · 已評分 {classStats.graded} 位
                {classStats.avgPct !== null ? ` · 全班平均 ${classStats.avgPct}%` : ''}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {/* 顯示圖層切換 */}
            <div className="hidden items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white p-0.5 text-[11px] font-bold md:flex">
              <span className="inline-flex items-center gap-1 px-1.5 text-[#8C7A6B]">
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
            </div>

            {pagePins.length > 0 && (
              <button
                type="button"
                onClick={() => setShowPinSidebar((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                  showPinSidebar
                    ? 'bg-[#B55647] text-white'
                    : 'border border-rose-200 bg-rose-50 text-[#B55647]'
                }`}
              >
                <MessageSquareText className="h-3.5 w-3.5" />
                評語 ({pagePins.length})
              </button>
            )}

            {allowDownload ? (
              <>
                <button
                  type="button"
                  disabled={!activeStudent || Boolean(singleExportProgress)}
                  onClick={() => void handleDownloadCurrentStudentPdf()}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-1.5 text-xs font-bold text-[#1C1917] transition hover:bg-[#EFE8DB] disabled:opacity-50"
                >
                  {singleExportProgress ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>{singleExportProgress.done}/{singleExportProgress.total}</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">下載此生 PDF</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={sortedStudents.length === 0 || Boolean(classExportProgress)}
                  onClick={() => void handleDownloadWholeClassPdf()}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#6C7278] px-3 py-1.5 text-xs font-extrabold text-white shadow-2xs transition hover:bg-[#5B6167] disabled:opacity-50"
                >
                  {classExportProgress ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>
                        {classExportProgress.studentIndex}/{classExportProgress.studentTotal} 人
                      </span>
                    </>
                  ) : (
                    <>
                      <FileStack className="h-3.5 w-3.5" />
                      <span>下載全班 PDF</span>
                    </>
                  )}
                </button>
              </>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#6E6259]">
                <Lock className="h-3 w-3 text-[#B55647]" />
                僅供網上翻閱（不開放下載）
              </span>
            )}
          </div>
        </div>
      </header>

      {/* 主體：左側學生名單 + 中央高清卷面 + 右側氣泡評語 */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {/* 左側全班名單欄 */}
        <aside className="flex shrink-0 flex-col border-b border-[#E7DFD1] bg-[#FAF6EE] lg:w-64 lg:border-r lg:border-b-0">
          <div className="flex items-center gap-2 border-b border-[#EFE8DB] px-3 py-2.5">
            <Users className="h-4 w-4 shrink-0 text-[#CE8461]" />
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8C7A6B]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜尋學號或姓名…"
                className="w-full rounded-xl border border-[#E7DFD1] bg-white py-1.5 pr-2.5 pl-8 text-xs font-medium text-[#1C1917] outline-none focus:border-[#CE8461]"
              />
            </div>
          </div>

          <div className="flex gap-1.5 overflow-x-auto p-2 lg:flex-1 lg:flex-col lg:overflow-y-auto">
            {filteredStudents.map((stu) => {
              const active = stu.id === activeStudent?.id;
              const sum = studentSummaryMap.get(stu.id);
              const scoreText =
                sum && sum.totalScore !== null
                  ? sum.maxScore > 0
                    ? `${sum.totalScore}/${sum.maxScore}`
                    : `${sum.totalScore}分`
                  : '未評分';
              return (
                <button
                  key={stu.id}
                  type="button"
                  onClick={() => setActiveStudentId(stu.id)}
                  className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-bold transition lg:w-full ${
                    active
                      ? 'bg-[#6C7278] text-white shadow-2xs'
                      : 'bg-white text-[#44403C] ring-1 ring-[#EFE8DB] hover:bg-[#EFE8DB]/60'
                  }`}
                >
                  <span className="truncate">
                    {stu.studentNo ? `${stu.studentNo} ` : ''}
                    {stu.displayName}
                  </span>
                  <span
                    className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : sum && sum.totalScore !== null
                          ? 'bg-[#EDF3EF] text-[#4A6B57]'
                          : 'bg-stone-100 text-stone-500'
                    }`}
                  >
                    {scoreText}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* 中央卷面瀏覽區 */}
        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {/* 快速換人＋換頁膠囊列 */}
          {activeStudent && (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E7DFD1] bg-white/90 px-4 py-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={activeStudentIdx <= 0}
                  onClick={() => setActiveStudentId(sortedStudents[activeStudentIdx - 1].id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] bg-[#FAF6EE] px-2.5 py-1 text-xs font-bold text-[#1C1917] hover:bg-[#EFE8DB] disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  上一位
                </button>
                <span className="text-xs font-extrabold text-[#1C1917]">
                  {activeStudent.studentNo ? `${activeStudent.studentNo} ` : ''}
                  {activeStudent.displayName}
                </span>
                {activeStudentSummary && activeStudentSummary.totalScore !== null && (
                  <span className="rounded-lg bg-[#EDF3EF] px-2 py-0.5 text-xs font-extrabold text-[#4A6B57] ring-1 ring-[#CFDCD4] tabular-nums">
                    總分 {activeStudentSummary.totalScore}
                    {activeStudentSummary.maxScore > 0 ? ` / ${activeStudentSummary.maxScore}` : ' 分'}
                  </span>
                )}
                <button
                  type="button"
                  disabled={activeStudentIdx >= sortedStudents.length - 1}
                  onClick={() => setActiveStudentId(sortedStudents[activeStudentIdx + 1].id)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] bg-[#FAF6EE] px-2.5 py-1 text-xs font-bold text-[#1C1917] hover:bg-[#EFE8DB] disabled:opacity-35"
                >
                  下一位
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                {visibleDocuments.length > 1 &&
                  visibleDocuments.map((doc) => (
                    <button
                      key={doc.id}
                      type="button"
                      onClick={() => {
                        setActiveDocId(doc.id);
                        const firstP = bundle.pages
                          .filter((p) => p.documentId === doc.id)
                          .sort((a, b) => a.sortOrder - b.sortOrder)[0];
                        if (firstP) setActivePageId(firstP.id);
                      }}
                      className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                        doc.id === activeDoc?.id
                          ? 'bg-[#6C7278] text-white'
                          : 'bg-[#FAF6EE] text-[#57534E] hover:bg-[#EFE8DB]'
                      }`}
                    >
                      {doc.title}
                    </button>
                  ))}

                {docPages.length > 1 && (
                  <PageViewModeToggle mode={pageViewMode} onChange={setPageViewMode} compact />
                )}

                {docPages.length > 0 && (
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={activePageIndex <= 0}
                      onClick={() => {
                        setActivePageId(docPages[activePageIndex - 1].id);
                        setScrollToPageNonce((n) => n + 1);
                      }}
                      className="rounded-lg bg-[#FAF6EE] p-1 text-[#1C1917] hover:bg-[#EFE8DB] disabled:opacity-35"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <span className="px-1 text-xs font-bold tabular-nums text-[#57534E]">
                      第 {activePageIndex + 1} / {docPages.length} 頁
                    </span>
                    <button
                      type="button"
                      disabled={activePageIndex >= docPages.length - 1}
                      onClick={() => {
                        setActivePageId(docPages[activePageIndex + 1].id);
                        setScrollToPageNonce((n) => n + 1);
                      }}
                      className="rounded-lg bg-[#FAF6EE] p-1 text-[#1C1917] hover:bg-[#EFE8DB] disabled:opacity-35"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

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
                  const pd = activeStudent
                    ? bundle.studentPageData.find(
                        (item) => item.studentDocId === activeStudent.id && item.pageId === p.id,
                      ) ?? null
                    : null;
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
                      zoneScoreMap={activeStudentSummary?.zoneScoreMap ?? new Map()}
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
                baseImageUrlOverride={activePageData?.customBaseImageUrl}
                pageOffsetX={activePageData?.pageOffsetX ?? 0}
                pageOffsetY={activePageData?.pageOffsetY ?? 0}
                editableLayer="student"
                activeTool="hand"
                color="#1C1917"
                penWidthRatio={0.0034}
                highlighterWidthRatio={0.02}
                activeStampId=""
                applePencilOnly={false}
                doubleTapSwitchEnabled={false}
                studentStrokes={activePageData?.studentStrokes ?? []}
                studentTexts={activePageData?.studentTexts ?? []}
                feedbackStrokes={showFeedback ? (activePageData?.feedbackStrokes ?? []) : []}
                feedbackTexts={showFeedback ? (activePageData?.feedbackTexts ?? []) : []}
                correctionStrokes={showCorrection ? (activePageData?.correctionStrokes ?? []) : []}
                correctionTexts={showCorrection ? (activePageData?.correctionTexts ?? []) : []}
                stickers={showFeedback ? (activePageData?.stickers ?? []) : []}
                zones={pageZones}
                zoneScoreMap={activeStudentSummary?.zoneScoreMap ?? new Map()}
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
              <div className="flex flex-1 items-center justify-center text-sm text-[#8C7A6B]">
                此功課暫無可顯示之工作紙頁面。
              </div>
            )}

            {showPinSidebar && pagePins.length > 0 && (
              <aside className="hidden w-72 shrink-0 flex-col border-l border-[#E7DFD1] bg-[#FAF8F4] md:flex">
                <div className="border-b border-[#EFE8DB] px-4 py-3 text-xs font-extrabold text-[#1C1917]">
                  本頁老師氣泡評語（{pagePins.length}）
                </div>
                <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
                  {pagePins.map((pin, idx) => (
                    <div
                      key={pin.id}
                      className="rounded-xl border border-[#F5B5A9] border-l-4 border-l-[#B55647] bg-white p-3 shadow-2xs"
                    >
                      <div className="mb-1 text-[11px] font-extrabold text-[#B55647]">
                        評語 #{idx + 1}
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
      </div>
    </div>
  );
}
