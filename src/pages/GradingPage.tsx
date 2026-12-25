import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildBackupFileName,
  buildClassInspectPath,
  buildStudentPreviewPath,
  buildStudentWorkPath,
  buildTemplateFileName,
  calculateStudentLessonScore,
  clamp01,
  createCommand,
  createExtensionSlotImage,
  createNotePaperImage,
  evaluateScoringFormula,
  evaluateSectionWeightedScore,
  extractStudentRubricBreakdown,
  filterVisibleStudentPages,
  findReusableExtensionSlotForStudent,
  formatCleanStudentLabel,
  prepareCanvasImageUpload,
  resolveLessonScoringConfig,
  saveLessonScoringConfig,
  serializeLessonBackup,
  serializeLessonTemplateBackup,
  upsertStudentRubricBreakdownInStickers,
  type AnswerZone,
  type CustomCommentSticker,
  type LessonScoringConfig,
  type StickerItem,
  type Stroke,
  type StudentDoc,
  type StudentNotePaperStyle,
  type StudentRubricBreakdown,
  type TextBox,
  type ZoneScoreResult,
} from '@/core';
import { exportLessonExcelReport } from '@/core/exportExcel';
import {
  exportInspectionListDocx,
  exportInspectionListPdf,
} from '@/core/exportInspectionList';
import {
  broadcastLessonEvent,
  documentRepo,
  enqueueLatestWrite,
  flushAllPendingWrites,
  getSyncClientId,
  isLocalWriteFresh,
  isRemoteBroadcastFresh,
  lessonRepo,
  markRemoteBroadcastReceived,
  studentRepo,
  subscribeLessonRealtime,
  uploadVoiceNoteToStorage,
  type ClassroomControlState,
  type RealtimeConnectionState,
} from '@/core/storage';
import { invalidateLessonWorkspaceCache } from '@/core/storage/supabaseRepos';
import { WorksheetBoard } from '@/canvas/WorksheetBoard';
import { exportClassGradedPdf, exportGradedPdf } from '@/canvas/exportStudentPdf';
import { exportLessonOfflineArchiveZip, type OfflineArchiveOptions } from '@/canvas/exportOfflineArchive';
import { prewarmPdfPageImage } from '@/canvas/pdfPageCache';
import { ClassExportPdfModal } from '@/components/ClassExportPdfModal';
import { ClassroomControlPopover } from '@/components/ClassroomControlPopover';
import { ClassViewWorkMatrix } from '@/components/ClassViewWorkMatrix';
import { FloatingToolDock } from '@/components/FloatingToolDock';
import { LessonExportArchiveModal } from '@/components/LessonExportArchiveModal';
import { QuickJumpQuestionModal } from '@/components/QuickJumpQuestionModal';
import { QuickJumpStudentModal } from '@/components/QuickJumpStudentModal';
import { RubricGradingPanel } from '@/components/RubricGradingPanel';
import { StudentJoinQrModal } from '@/components/StudentJoinQrModal';
import { MarkingSchemeCard } from '@/components/MarkingSchemeCard';
import { MarkingSchemeFullscreenModal } from '@/components/MarkingSchemeFullscreenModal';
import { ScrollPagesStack, usePageViewMode } from '@/components/ScrollPagesStack';
import { PageGridModal } from '@/components/PageGridModal';
import { ScoringFormulaModal } from '@/components/ScoringFormulaModal';
import { TeacherExportPdfModal } from '@/components/TeacherExportPdfModal';
import {
  StudentSwitcherBar,
  WorksheetPaneOverlays,
  type GradingViewMode,
} from '@/components/StudentSwitcherBar';
import { useToolStore } from '@/store/useToolStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import {
  runScopedRedo,
  runScopedUndo,
  syncHistoryUi,
  useCanvasKeyboardShortcuts,
  workspaceHistory,
} from './useHistoryActions';
import { useRealFullscreen } from './useRealFullscreen';

/**
 * Phase 3 單人批改工作台（GradingPage）：
 * - 結合雛形極佳的單人批改體驗（Sticky 分數欄、匿名投屏、左右顯示姓名浮動換人掣）
 * - 加入真佈局縮放（50%–300%）、iPad 雙指捏合／防誤觸、真全螢幕與點擊答題區一鍵給分
 */
export function GradingPage() {
  const lesson = useWorkspaceStore((s) => s.activeLesson);
  const documents = useWorkspaceStore((s) => s.documents);
  const pages = useWorkspaceStore((s) => s.pages);
  const zones = useWorkspaceStore((s) => s.zones);
  const students = useWorkspaceStore((s) => s.students);
  const studentPageData = useWorkspaceStore((s) => s.studentPageData);
  const scoreRecords = useWorkspaceStore((s) => s.scoreRecords);

  const activeDocId = useWorkspaceStore((s) => s.activeDocId);
  const activePageId = useWorkspaceStore((s) => s.activePageId);
  const activeStudentId = useWorkspaceStore((s) => s.activeStudentId);
  const viewingSchemeZoneId = useWorkspaceStore((s) => s.viewingSchemeZoneId);
  const zoom = useWorkspaceStore((s) => s.zoom);
  const isPageGridOpen = useWorkspaceStore((s) => s.isPageGridOpen);

  const [anonymousMode, setAnonymousMode] = useState(false);
  const [isQuickJumpOpen, setIsQuickJumpOpen] = useState(false);
  const [isQuickJumpStudentOpen, setIsQuickJumpStudentOpen] = useState(false);
  const [isEmptyQrOpen, setIsEmptyQrOpen] = useState(false);
  const gradingViewMode = useWorkspaceStore((s) => s.gradingViewMode);
  const setStoreGradingViewMode = useWorkspaceStore((s) => s.setGradingViewMode);
  const setGradingViewMode = useCallback(
    (next: GradingViewMode, opts?: { skipHistory?: boolean }) => {
      const prev = useWorkspaceStore.getState().gradingViewMode;
      if (!opts?.skipHistory && prev !== next && typeof window !== 'undefined') {
        try {
          window.history.pushState(
            { ...(window.history.state ?? {}), alulaGradingMode: next },
            '',
            window.location.pathname + window.location.search,
          );
        } catch {
          // 忽略
        }
      }
      setStoreGradingViewMode(next);
    },
    [setStoreGradingViewMode],
  );

  useEffect(() => {
    const onPopState = (ev: PopStateEvent) => {
      const mode = ev.state?.alulaGradingMode as GradingViewMode | undefined;
      if (mode === 'matrix' || mode === 'single' || mode === 'by_page' || mode === 'by_question') {
        setStoreGradingViewMode(mode);
      } else if (window.location.pathname.endsWith('/grading')) {
        setStoreGradingViewMode('matrix');
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [setStoreGradingViewMode]);
  const [batchZoneId, setBatchZoneId] = useState<string | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isClassExportModalOpen, setIsClassExportModalOpen] = useState(false);
  const [isExportHubOpen, setIsExportHubOpen] = useState(false);
  const [offlineArchiveProgress, setOfflineArchiveProgress] = useState<string | null>(null);
  const [isScoringFormulaOpen, setIsScoringFormulaOpen] = useState(false);
  const [isRubricPanelOpen, setIsRubricPanelOpen] = useState(false);
  const [rubricPanelLayout, setRubricPanelLayout] = useState<'floating' | 'docked'>('docked');
  // 雙文件並排多工批改（例如左邊開學生作文、右邊同步圈評分量表，學生端與匯出 PDF 兩份皆完整顯示）
  const [isSplitDocOpen, setIsSplitDocOpen] = useState(false);
  const [secondaryDocId, setSecondaryDocId] = useState<string | null>(null);
  const [secondaryPageId, setSecondaryPageId] = useState<string | null>(null);
  const [secondaryZoom, setSecondaryZoom] = useState(1);
  const splitDocContainerRef = useRef<HTMLDivElement | null>(null);
  const [splitDocLeftPercent, setSplitDocLeftPercent] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('alula_split_doc_left_pct_v1'));
      if (Number.isFinite(saved) && saved >= 25 && saved <= 75) return saved;
    } catch {
      // 忽略
    }
    return 50;
  });
  const [pageViewMode, setPageViewMode] = usePageViewMode('alula_grading_view_mode_v1');
  const [showCorrectionLayer, setShowCorrectionLayer] = useState(true);
  const [scrollToPageNonce, setScrollToPageNonce] = useState(0);
  const [activeUndoScopeKey, setActiveUndoScopeKey] = useState<string | null>(null);
  const [classroomControl, setClassroomControl] = useState<ClassroomControlState>({
    frozen: false,
    freezeMessage: '老師暫停作答中，請抬頭聆聽講解。',
    timerEndsAt: null,
  });
  const classroomControlRef = useRef<ClassroomControlState>(classroomControl);
  classroomControlRef.current = classroomControl;
  const [studentLiveActiveMap, setStudentLiveActiveMap] = useState<Record<string, number>>({});
  /** 追蹤尚未確認成功寫入雲端的批改頁 key，杜絕任何背景同步或暫時斷網洗走未存筆跡 */
  const dirtyFeedbackKeysRef = useRef<Set<string>>(new Set());

  // 切換學生、切換頁數、切換文件、切換檢視模式或離開批改頁時，立即沖刷所有排隊中的批改寫入
  useEffect(() => {
    flushAllPendingWrites();
  }, [activeStudentId, activePageId, activeDocId, gradingViewMode]);

  useEffect(() => {
    return () => {
      flushAllPendingWrites();
    };
  }, []);

  const handleChangeClassroomControl = useCallback(
    (next: ClassroomControlState) => {
      setClassroomControl(next);
      classroomControlRef.current = next;
      if (lesson?.id) {
        broadcastLessonEvent(lesson.id, {
          type: 'classroom_control',
          senderId: getSyncClientId(),
          sentAt: Date.now(),
          state: next,
        });
      }
      if (next.frozen !== classroomControl.frozen) {
        useWorkspaceStore
          .getState()
          .showToast(
            next.frozen ? '⏸ 已鎖定全班學生畫布（暫停作答）' : '▶ 已解鎖全班畫布，學生可繼續作答',
            next.frozen ? 'info' : 'success',
          );
      } else if (next.timerEndsAt && next.timerEndsAt !== classroomControl.timerEndsAt) {
        const mins = Math.round(((next.timerDurationSec ?? 60) / 60) * 10) / 10;
        useWorkspaceStore
          .getState()
          .showToast(`⏱ 已啟動全班同步倒數計時（${mins} 分鐘）`, 'success');
      }
    },
    [lesson?.id, classroomControl.frozen, classroomControl.timerEndsAt],
  );
  const [scoringConfig, setScoringConfig] = useState<LessonScoringConfig>(() =>
    resolveLessonScoringConfig(lesson),
  );

  useEffect(() => {
    if (lesson?.id) {
      setScoringConfig(resolveLessonScoringConfig(lesson));
    }
  }, [lesson?.id, lesson?.scoringConfig]);
  const [airplaySchemeZoneId, setAirplaySchemeZoneId] = useState<string | null>(null);
  const [schemeDockSide, setSchemeDockSide] = useState<'right' | 'left'>('right');
  const [schemeLayoutMode, setSchemeLayoutMode] = useState<'floating' | 'split'>('floating');
  const [schemeMinimized, setSchemeMinimized] = useState(false);
  const [splitWidthPx, setSplitWidthPx] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('markingboard_split_width'));
      if (Number.isFinite(saved) && saved >= 260 && saved <= 640) return saved;
    } catch {
      // 忽略
    }
    return 370;
  });
  const [focusZoneState, setFocusZoneState] = useState<{ zoneId: string; nonce: number } | null>(null);
  const [realtimeState, setRealtimeState] = useState<RealtimeConnectionState>('connecting');
  const [addingNotePage, setAddingNotePage] = useState(false);
  const { isFullscreen, toggleFullscreen } = useRealFullscreen();

  const store = useWorkspaceStore();
  const tool = useToolStore();

  const activeStudent = useMemo(
    () => students.find((s) => s.id === activeStudentId) ?? students[0] ?? null,
    [students, activeStudentId],
  );

  const activeDoc = useMemo(() => {
    return documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null;
  }, [documents, activeDocId]);

  const rawDocPages = useMemo(
    () =>
      activeDoc
        ? pages.filter((p) => p.documentId === activeDoc.id).sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [pages, activeDoc],
  );

  // 單人批改時自動隱藏對目前學生而言空白無批註的擴充頁，避免誤寫；其他模式顯示完整頁面
  const docPages = useMemo(() => {
    if (!activeStudent) return rawDocPages;
    const stuPageData = studentPageData.filter((pd) => pd.studentDocId === activeStudent.id);
    return filterVisibleStudentPages(rawDocPages, stuPageData, { lessonMode: lesson?.mode });
  }, [rawDocPages, activeStudent, studentPageData, lesson?.mode]);
  const activePageIndex = Math.max(0, docPages.findIndex((p) => p.id === activePageId));
  const activePage = docPages[activePageIndex] ?? null;

  const handleAddStudentNotePage = useCallback(
    async (style: StudentNotePaperStyle) => {
      if (!lesson || !activeDoc || !activeStudent || addingNotePage) return;
      setAddingNotePage(true);
      const stuId = activeStudent.id;
      const stuLabel = formatCleanStudentLabel(activeStudent);
      const styleName =
        style === 'lined' ? '橫線單行紙' : style === 'grid' ? '中文原稿格' : '純白筆記頁';
      try {
        const stuPageData = studentPageData.filter((pd) => pd.studentDocId === stuId);
        const reusable = findReusableExtensionSlotForStudent(rawDocPages, stuPageData, {
          lessonMode: lesson.mode,
        });

        const paper = createNotePaperImage(style);
        let targetPageId = reusable?.id ?? '';

        if (!targetPageId) {
          const created = await documentRepo.appendPages(activeDoc.id, [
            createExtensionSlotImage(rawDocPages.length),
          ]);
          const createdPage = created[0];
          if (!createdPage) throw new Error('建立筆記頁槽位失敗');
          targetPageId = createdPage.id;
          // 即時把新頁槽位加入本地 Store（無須整份功課重載）
          useWorkspaceStore.setState((s) => ({
            pages: s.pages.some((p) => p.id === createdPage.id)
              ? s.pages
              : [...s.pages, createdPage],
          }));
        }

        // 樂觀即時套用個人筆記紙底圖並跳至該頁（零等待即可開始寫字）
        const nowIso = new Date().toISOString();
        useWorkspaceStore.setState((s) => {
          const idx = s.studentPageData.findIndex(
            (pd) => pd.studentDocId === stuId && pd.pageId === targetPageId,
          );
          if (idx >= 0) {
            return {
              studentPageData: s.studentPageData.map((pd, i) =>
                i === idx ? { ...pd, customBaseImageUrl: paper.dataUrl, updatedAt: nowIso } : pd,
              ),
            };
          }
          return {
            studentPageData: [
              ...s.studentPageData,
              {
                id: `note_${stuId}_${targetPageId}`,
                studentDocId: stuId,
                pageId: targetPageId,
                customBaseImageUrl: paper.dataUrl,
                studentStrokes: [],
                studentTexts: [],
                feedbackStrokes: [],
                feedbackTexts: [],
                stickers: [],
                pageThumbUrl: null,
                updatedAt: nowIso,
              },
            ],
          };
        });

        store.setActivePageId(targetPageId);
        setScrollToPageNonce((n) => n + 1);
        store.showToast(`已為 ${stuLabel} 新增「${styleName}」（僅此學生可見）`, 'success');

        // 背景非同步上傳 R2 並寫入 Supabase（不阻塞老師即時落筆）
        invalidateLessonWorkspaceCache(lesson.id);
        void studentRepo
          .saveStudentPagesBatchBaseImages({
            lessonId: lesson.id,
            studentDocId: stuId,
            entries: [{ pageId: targetPageId, dataUrl: paper.dataUrl }],
          })
          .catch((err) => {
            store.showToast(
              err instanceof Error ? `筆記頁雲端同步失敗：${err.message}` : '筆記頁雲端同步失敗',
              'error',
            );
          });
      } catch (err) {
        store.showToast(
          err instanceof Error ? `新增筆記頁失敗：${err.message}` : '新增筆記頁失敗',
          'error',
        );
      } finally {
        setAddingNotePage(false);
      }
    },
    [lesson, activeDoc, activeStudent, addingNotePage, studentPageData, rawDocPages, store],
  );

  const handleRemoveStudentNotePage = useCallback(
    async (pageId: string) => {
      if (!lesson || !activeStudent) return;
      const ok = window.confirm(
        `確定從「${formatCleanStudentLabel(activeStudent)}」移除此頁嗎？（只會從此學生移除，不會影響其他同學）`,
      );
      if (!ok) return;

      const stuId = activeStudent.id;
      const nowIso = new Date().toISOString();
      // 樂觀即時清除，頁碼總覽與畫布即刻隱藏該頁
      useWorkspaceStore.setState((s) => ({
        studentPageData: s.studentPageData.map((pd) =>
          pd.studentDocId === stuId && pd.pageId === pageId
            ? {
                ...pd,
                customBaseImageUrl: null,
                studentStrokes: [],
                studentTexts: [],
                feedbackStrokes: [],
                feedbackTexts: [],
                correctionStrokes: [],
                correctionTexts: [],
                stickers: [],
                updatedAt: nowIso,
              }
            : pd,
        ),
      }));

      if (activePageId === pageId) {
        const remaining = docPages.filter((p) => p.id !== pageId);
        if (remaining[0]) {
          store.setActivePageId(remaining[0].id);
        }
      }

      store.showToast('已移除此頁', 'success');
      invalidateLessonWorkspaceCache(lesson.id);
      void studentRepo.clearStudentNotePage(stuId, pageId).catch((err) => {
        store.showToast(
          err instanceof Error ? `移除頁面雲端同步失敗：${err.message}` : '移除頁面雲端同步失敗',
          'error',
        );
      });
    },
    [lesson, activeStudent, activePageId, docPages, store],
  );

  const pageGridVisiblePages = useMemo(() => {
    if (!activeStudent) return pages;
    const stuPd = studentPageData.filter((pd) => pd.studentDocId === activeStudent.id);
    return filterVisibleStudentPages(pages, stuPd, { lessonMode: lesson?.mode });
  }, [pages, activeStudent, studentPageData, lesson?.mode]);

  const pageGridImageOverrideMap = useMemo(() => {
    const map = new Map<string, string>();
    if (!activeStudent) return map;
    for (const pd of studentPageData) {
      if (pd.studentDocId === activeStudent.id && pd.customBaseImageUrl) {
        map.set(pd.pageId, pd.customBaseImageUrl);
      }
    }
    return map;
  }, [activeStudent, studentPageData]);

  const pageGridRemovableIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeStudent) return set;
    for (const p of pageGridVisiblePages) {
      const hasCustom = pageGridImageOverrideMap.has(p.id);
      if (hasCustom) {
        set.add(p.id);
      }
    }
    return set;
  }, [activeStudent, pageGridVisiblePages, pageGridImageOverrideMap]);

  const pageZones = useMemo(
    () =>
      activePage
        ? zones.filter((z) => z.pageId === activePage.id).sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [zones, activePage],
  );

  // 全功課所有答題區排列：
  // - 若老師曾手動全域拖曳排序（所有 zone 具唯一 sortOrder），優先尊重手動次序
  // - 否則（跨頁各頁 sortOrder 重覆為 0,1,2…），依「文件次序 → 頁碼次序 → 頁內次序／排版座標」順序排列
  const orderedZones = useMemo(() => {
    const docOrder = new Map<string, number>();
    documents
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((d, idx) => docOrder.set(d.id, idx));

    const pageOrder = new Map<string, { docIdx: number; pageSort: number }>();
    pages.forEach((p) => {
      pageOrder.set(p.id, {
        docIdx: docOrder.get(p.documentId) ?? 999,
        pageSort: p.sortOrder,
      });
    });

    const hasUniqueGlobalSort =
      zones.length > 1 && new Set(zones.map((z) => z.sortOrder)).size === zones.length;

    return zones.slice().sort((a, b) => {
      if (hasUniqueGlobalSort) {
        return a.sortOrder - b.sortOrder;
      }
      const pa = pageOrder.get(a.pageId) ?? { docIdx: 999, pageSort: 999 };
      const pb = pageOrder.get(b.pageId) ?? { docIdx: 999, pageSort: 999 };
      if (pa.docIdx !== pb.docIdx) return pa.docIdx - pb.docIdx;
      if (pa.pageSort !== pb.pageSort) return pa.pageSort - pb.pageSort;
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      if (Math.abs(a.y - b.y) > 0.03) return a.y - b.y;
      return a.x - b.x;
    });
  }, [documents, pages, zones]);

  const activeDocZones = useMemo(() => {
    const pageIdSet = new Set(docPages.map((p) => p.id));
    return orderedZones.filter((z) => pageIdSet.has(z.pageId));
  }, [orderedZones, docPages]);

  const secondaryDoc = useMemo(() => {
    if (documents.length < 2) return null;
    if (secondaryDocId) {
      const found = documents.find((d) => d.id === secondaryDocId);
      if (found) return found;
    }
    return documents.find((d) => d.id !== activeDoc?.id) ?? documents[1] ?? null;
  }, [documents, secondaryDocId, activeDoc?.id]);

  const secondaryDocPages = useMemo(() => {
    if (!secondaryDoc) return [];
    return pages
      .filter((p) => p.documentId === secondaryDoc.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [pages, secondaryDoc]);

  const secondaryPage = useMemo(() => {
    if (secondaryDocPages.length === 0) return null;
    if (secondaryPageId) {
      const found = secondaryDocPages.find((p) => p.id === secondaryPageId);
      if (found) return found;
    }
    return secondaryDocPages[0] ?? null;
  }, [secondaryDocPages, secondaryPageId]);

  const secondaryPageIndex = useMemo(
    () => (secondaryPage ? secondaryDocPages.findIndex((p) => p.id === secondaryPage.id) : 0),
    [secondaryDocPages, secondaryPage],
  );

  const secondaryPageData = useMemo(() => {
    if (!activeStudent || !secondaryPage) return null;
    return (
      studentPageData.find(
        (pd) => pd.studentDocId === activeStudent.id && pd.pageId === secondaryPage.id,
      ) ?? null
    );
  }, [studentPageData, activeStudent, secondaryPage]);

  const currentPageData = useMemo(() => {
    if (!activeStudent || !activePage) return null;
    return (
      studentPageData.find(
        (pd) => pd.studentDocId === activeStudent.id && pd.pageId === activePage.id,
      ) ?? null
    );
  }, [studentPageData, activeStudent, activePage]);

  const studentScoreSummary = useMemo(() => {
    if (!activeStudent) return null;
    return calculateStudentLessonScore({
      student: activeStudent,
      documents,
      pages,
      zones,
      scoreRecords,
      pageDataList: studentPageData,
    });
  }, [activeStudent, documents, pages, zones, scoreRecords, studentPageData]);

  const zoneResultMap = useMemo(() => {
    const map = new Map<string, ZoneScoreResult>();
    if (!studentScoreSummary) return map;
    for (const docSum of studentScoreSummary.documentSummaries) {
      for (const zs of docSum.zoneScores) {
        map.set(zs.zone.id, zs);
      }
    }
    return map;
  }, [studentScoreSummary]);

  const zoneScoreMap = useMemo(() => {
    const map = new Map<string, number | null>();
    zoneResultMap.forEach((zs, id) => map.set(id, zs.score));
    return map;
  }, [zoneResultMap]);

  const isRubricMode = scoringConfig.mode === 'rubric';

  useEffect(() => {
    if (!isRubricMode && isRubricPanelOpen) {
      setIsRubricPanelOpen(false);
    }
  }, [isRubricMode, isRubricPanelOpen]);

  const effectiveScoreDisplay = useMemo(() => {
    const rawEarned = studentScoreSummary?.totalScore ?? null;
    const rawMax = studentScoreSummary?.maxScore ?? 0;
    if (scoringConfig.mode === 'standard') {
      // 有框選題目（rawMax > 0）一律預設直接加總各題滿分；無框選題目時才沿用自訂滿分
      const appliedMax =
        rawMax > 0
          ? rawMax
          : scoringConfig.customMaxScore !== null && scoringConfig.customMaxScore > 0
            ? scoringConfig.customMaxScore
            : 0;
      return { earned: rawEarned, max: appliedMax };
    }
    if (scoringConfig.mode === 'rubric') {
      const displayMax = scoringConfig.customMaxScore ?? (scoringConfig.rubricTargetMax || 100);
      if (activeStudent?.manualTotalScore !== null && activeStudent?.manualTotalScore !== undefined) {
        return { earned: activeStudent.manualTotalScore, max: displayMax };
      }
      return { earned: rawEarned, max: displayMax };
    }
    const displayMax = scoringConfig.customMaxScore ?? (rawMax > 0 ? rawMax : 100);
    // 若老師手動輸入總分，直接沿用手動總分
    if (activeStudent?.manualTotalScore !== null && activeStudent?.manualTotalScore !== undefined) {
      return { earned: activeStudent.manualTotalScore, max: displayMax };
    }
    if (scoringConfig.mode === 'sections') {
      const sec = evaluateSectionWeightedScore({
        sections: scoringConfig.sections,
        zones,
        zoneScoreMap,
        targetMaxScore: displayMax,
        rounding: scoringConfig.rounding,
      });
      return { earned: sec.total, max: displayMax };
    }
    if (rawEarned === null) {
      return { earned: null, max: displayMax };
    }
    const evaluated = evaluateScoringFormula(
      scoringConfig.formula,
      { raw: rawEarned, max: rawMax },
      scoringConfig.rounding,
    );
    return {
      earned: evaluated.ok ? evaluated.value : rawEarned,
      max: displayMax,
    };
  }, [studentScoreSummary, scoringConfig, activeStudent?.manualTotalScore, zones, zoneScoreMap]);

  const viewingSchemeZone = useMemo(
    () => zones.find((z) => z.id === viewingSchemeZoneId) ?? null,
    [zones, viewingSchemeZoneId],
  );

  const scopeKey = `${lesson?.id ?? 'none'}:${activeStudent?.id ?? 'none'}:${activePage?.id ?? 'none'}:grading`;
  useCanvasKeyboardShortcuts(activeUndoScopeKey ?? scopeKey);

  useEffect(() => {
    setActiveUndoScopeKey(null);
  }, [scopeKey, isSplitDocOpen]);

  // 批改頁低優先級背景預載（同時支援互動模式圖片與批次模式 PDF）：預先解碼「上下頁」與「前後 2 位學生」，換頁換人 0ms 秒出
  useEffect(() => {
    if (!activeStudent || !activePage) return;
    const timer = window.setTimeout(() => {
      const stuId = activeStudent.id;
      const resolveUrl = (targetStuId: string, targetPage: typeof activePage) => {
        const pd = studentPageData.find(
          (p) => p.studentDocId === targetStuId && p.pageId === targetPage.id,
        );
        return pd?.customBaseImageUrl || targetPage.baseImageUrl;
      };

      const adjPages = [
        docPages[activePageIndex + 1],
        docPages[activePageIndex + 2],
        docPages[activePageIndex - 1],
      ];
      for (const p of adjPages) {
        if (p) prewarmPdfPageImage(resolveUrl(stuId, p), 1400);
      }

      const stuIdx = students.findIndex((s) => s.id === stuId);
      const adjStudents = [
        stuIdx >= 0 ? students[stuIdx + 1] : null,
        stuIdx >= 0 ? students[stuIdx + 2] : null,
        stuIdx > 0 ? students[stuIdx - 1] : null,
      ];
      for (const s of adjStudents) {
        if (s) prewarmPdfPageImage(resolveUrl(s.id, activePage), 1400);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activeStudent?.id, activePage?.id, activePageIndex, docPages, students]);

  // 讓鍵盤快捷鍵安全呼叫最新評分函式（避開宣告順序與過時閉包）
  const zoneScoreChangeRef = useRef<
    ((zoneId: string, targetScore: number | null) => Promise<void>) | null
  >(null);

  // 電腦鍵盤快捷鍵（依批改模式自動切換 — 左右鍵永遠係該模式最高頻動作）：
  // - 單人批改（single）：←/→ 切題目（無框切頁）；PageUp/PageDown 換學生
  // - 全班逐題（by_question）：←/→ 換學生（鎖定同一題穿梭全班）；PageUp/PageDown 換題目
  // - 全班逐頁（by_page）：←/→ 換頁；PageUp/PageDown 換學生（鎖定同一頁）
  // - 單鍵工具快切：P 紅筆 / H 螢光筆 / E 擦膠 / T 文字 / B 或 C 氣泡評語 / V 選取
  // - 極速打分：選中題目框時 0–9 填分、F 滿分；Space/Enter 下一題
  // - 縮放與投屏：+/- 縮放、⌘/Ctrl+0（或無選題時 0）還原 100%、A 開關匿名
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (
        airplaySchemeZoneId ||
        isExportModalOpen ||
        isClassExportModalOpen ||
        isPageGridOpen ||
        isQuickJumpOpen ||
        isQuickJumpStudentOpen
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'AUDIO' ||
        tag === 'VIDEO' ||
        target?.isContentEditable
      ) {
        return;
      }

      // ⌘/Ctrl + 0：隨時還原 100% 畫布縮放
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key === '0') {
        if (gradingViewMode !== 'matrix') {
          e.preventDefault();
          store.setZoom(1);
          store.showToast('畫布縮放已還原 100%', 'info');
        }
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const isPinEditorOpen = Boolean(document.querySelector('[data-pin-editor-open="true"]'));
      const lowerKey = e.key.toLowerCase();

      // A：一鍵開關匿名模式（全班總覽與批改頁皆適用，課堂投屏防露名）
      if (!isPinEditorOpen && !e.shiftKey && lowerKey === 'a') {
        e.preventDefault();
        setAnonymousMode((prev) => {
          const next = !prev;
          store.showToast(next ? '已開啟匿名模式（已遮蓋學生姓名）' : '已關閉匿名模式', 'info');
          return next;
        });
        return;
      }

      // Shift + Q：快速跳題選單（↑ / ↓ 選擇題目，Enter 跳至該題所在頁）
      if (!isPinEditorOpen && e.shiftKey && lowerKey === 'q') {
        e.preventDefault();
        if (orderedZones.length === 0) {
          store.showToast('此份功課尚未設定任何題目框', 'info');
          return;
        }
        setIsQuickJumpOpen(true);
        return;
      }

      // Shift + S：快速切換學生選單（↑ / ↓ 選擇學生，Enter 切換至該生卷面）
      if (!isPinEditorOpen && e.shiftKey && lowerKey === 's') {
        e.preventDefault();
        if (students.length === 0) {
          store.showToast('目前尚未有學生加入此功課', 'info');
          return;
        }
        setIsQuickJumpStudentOpen(true);
        return;
      }

      // 批改模式單鍵快切（總覽與批改頁皆適用）：M 總覽 / S 按人 / Q 按題 / G 按頁
      if (!isPinEditorOpen && !e.shiftKey) {
        if (lowerKey === 'm') {
          e.preventDefault();
          setGradingViewMode('matrix');
          return;
        }
        if (lowerKey === 's') {
          e.preventDefault();
          setGradingViewMode('single');
          return;
        }
        if (lowerKey === 'q') {
          e.preventDefault();
          setGradingViewMode('by_question');
          return;
        }
        if (lowerKey === 'g') {
          e.preventDefault();
          setGradingViewMode('by_page');
          return;
        }
      }

      if (gradingViewMode === 'matrix') return;
      if (isPinEditorOpen) return;

      // 畫布縮放：+ / = 放大、- / _ 縮小
      if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        const nextZoom = Math.min(2.5, Math.round((store.zoom + 0.15) * 100) / 100);
        store.setZoom(nextZoom);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        e.preventDefault();
        const nextZoom = Math.max(0.5, Math.round((store.zoom - 0.15) * 100) / 100);
        store.setZoom(nextZoom);
        return;
      }

      // 單鍵工具快切（批改頁）
      if (!e.shiftKey) {
        if (lowerKey === 'p') {
          e.preventDefault();
          tool.setTool('pen');
          return;
        }
        if (lowerKey === 'h') {
          e.preventDefault();
          tool.setTool('highlighter');
          return;
        }
        if (lowerKey === 'e') {
          e.preventDefault();
          tool.setTool('eraser');
          return;
        }
        if (lowerKey === 't') {
          e.preventDefault();
          tool.setTool('text');
          return;
        }
        if (lowerKey === 'b') {
          e.preventDefault();
          tool.setTool('pin');
          return;
        }
        if (lowerKey === 'v') {
          e.preventDefault();
          tool.setTool('select');
          return;
        }
      }

      // 選中題目框時的一鍵極速打分：0–9 填分、F 滿分（若未選中題目框，單按 0 則還原 100% 縮放）
      const activeFocusedZoneId =
        viewingSchemeZoneId ??
        focusZoneState?.zoneId ??
        (gradingViewMode === 'by_question' ? batchZoneId : null);
      const activeFocusedZone = activeFocusedZoneId
        ? orderedZones.find((z) => z.id === activeFocusedZoneId) ?? null
        : null;

      if (!e.shiftKey && lowerKey === 'f' && activeFocusedZone) {
        e.preventDefault();
        void zoneScoreChangeRef.current?.(activeFocusedZone.id, activeFocusedZone.maxScore);
        store.showToast(
          `${activeFocusedZone.label}：已給滿分（${activeFocusedZone.maxScore}/${activeFocusedZone.maxScore}）`,
          'success',
        );
        return;
      }

      if (!e.shiftKey && /^[0-9]$/.test(e.key)) {
        if (activeFocusedZone) {
          e.preventDefault();
          const rawScore = Number(e.key);
          const clamped =
            activeFocusedZone.maxScore > 0
              ? Math.min(activeFocusedZone.maxScore, rawScore)
              : rawScore;
          void zoneScoreChangeRef.current?.(activeFocusedZone.id, clamped);
          store.showToast(
            `${activeFocusedZone.label}：${clamped}/${activeFocusedZone.maxScore} 分`,
            'info',
          );
          return;
        }
        if (e.key === '0') {
          e.preventDefault();
          store.setZoom(1);
          store.showToast('畫布縮放已還原 100%', 'info');
          return;
        }
      }

      const isSpaceKey = e.code === 'Space' || e.key === ' ';
      const isEnterKey = e.key === 'Enter';
      const isPageUpDown = e.key === 'PageUp' || e.key === 'PageDown';
      const isArrowKey = e.key === 'ArrowLeft' || e.key === 'ArrowRight';
      if (!isPageUpDown && !isArrowKey && !isSpaceKey && !isEnterKey) return;

      // 若老師目前正選取文字工具（text），不以 Enter 跳題，避免干擾文字操作
      if (isEnterKey && tool.activeTool === 'text') {
        return;
      }

      const doStepStudent = (delta: -1 | 1) => {
        if (students.length <= 1 || !activeStudent) return false;
        const idx = students.findIndex((s) => s.id === activeStudent.id);
        const nextIdx = (idx + delta + students.length) % students.length;
        store.setActiveStudentId(students[nextIdx].id);
        if (gradingViewMode === 'by_question') {
          const lockedZoneId =
            viewingSchemeZoneId ?? batchZoneId ?? focusZoneState?.zoneId ?? orderedZones[0]?.id;
          if (lockedZoneId) {
            setFocusZoneState({ zoneId: lockedZoneId, nonce: Date.now() });
          }
        }
        return true;
      };

      const doStepPage = (delta: -1 | 1) => {
        if (docPages.length <= 1) return false;
        const nextIdx = (activePageIndex + delta + docPages.length) % docPages.length;
        setFocusZoneState(null);
        store.setActivePageId(docPages[nextIdx].id);
        return true;
      };

      const doStepQuestion = (delta: -1 | 1) => {
        // 嚴格鎖定於「目前作用中的文件」內切題，絕不無故跳去另一份文件（如閱讀材料／評分量表）
        const scopedZones = activeDocZones.length > 0 ? activeDocZones : orderedZones;
        if (scopedZones.length <= 1) return false;
        const currentId =
          gradingViewMode === 'by_question'
            ? (viewingSchemeZoneId ??
              batchZoneId ??
              focusZoneState?.zoneId ??
              pageZones[0]?.id ??
              scopedZones[0].id)
            : (viewingSchemeZoneId ??
              focusZoneState?.zoneId ??
              pageZones[0]?.id ??
              scopedZones[0].id);
        const idx = scopedZones.findIndex((z) => z.id === currentId);
        const nextIdx = idx < 0 ? 0 : (idx + delta + scopedZones.length) % scopedZones.length;
        const nextZone = scopedZones[nextIdx];
        if (nextZone.pageId !== activePage?.id) {
          store.setActivePageId(nextZone.pageId);
        }
        if (viewingSchemeZoneId !== null) {
          store.setViewingSchemeZoneId(nextZone.id);
        }
        setFocusZoneState({ zoneId: nextZone.id, nonce: Date.now() });
        if (gradingViewMode === 'by_question') {
          setBatchZoneId(nextZone.id);
        }
        return true;
      };

      e.preventDefault();
      if (isSpaceKey || isEnterKey) {
        // Space / Enter 完全跟隨目前批改模式（Shift 為反向），並嚴格鎖定於目前文件內：
        // - 按頁批改（by_page）：下一頁／上一頁
        // - 按題批改（by_question）：下一題／上一題
        // - 單人批改（single）：本文件有題目框則切題，否則切頁
        const stepDelta: -1 | 1 = e.shiftKey ? -1 : 1;
        if (gradingViewMode === 'by_page') {
          doStepPage(stepDelta);
        } else if (gradingViewMode === 'by_question') {
          doStepQuestion(stepDelta);
        } else if (activeDocZones.length > 1) {
          doStepQuestion(stepDelta);
        } else if (docPages.length > 1) {
          doStepPage(stepDelta);
        }
        return;
      }

      const delta: -1 | 1 = isArrowKey
        ? e.key === 'ArrowRight'
          ? 1
          : -1
        : e.key === 'PageDown'
          ? 1
          : -1;

      if (gradingViewMode === 'by_question') {
        if (isArrowKey) {
          doStepStudent(delta);
        } else {
          doStepQuestion(delta);
        }
        return;
      }

      if (gradingViewMode === 'by_page') {
        if (isArrowKey) {
          doStepPage(delta);
        } else {
          doStepStudent(delta);
        }
        return;
      }

      // 單人批改（single）：左右切題（只限目前文件；無框切頁），PageUp/PageDown 換學生
      if (isPageUpDown) {
        doStepStudent(delta);
      } else if (activeDocZones.length > 1) {
        doStepQuestion(delta);
      } else if (docPages.length > 1) {
        doStepPage(delta);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    gradingViewMode,
    batchZoneId,
    airplaySchemeZoneId,
    isExportModalOpen,
    isClassExportModalOpen,
    isPageGridOpen,
    isQuickJumpOpen,
    isQuickJumpStudentOpen,
    students,
    activeStudent,
    docPages,
    activePageIndex,
    orderedZones,
    activeDocZones,
    viewingSchemeZoneId,
    focusZoneState?.zoneId,
    pageZones,
    activePage?.id,
    pages,
    activeDoc?.id,
    tool,
    store,
  ]);

  // 進入批改頁、切回分頁、斷線重連或保底輪詢時，向雲端拉取最新資料（同時保護本機剛畫的批改層不被舊快照覆蓋）
  const syncLatestWorkspace = useCallback(async () => {
    const lessonId = lesson?.id;
    if (!lessonId) return;
    const fresh = await lessonRepo.getLessonWorkspace(lessonId);
    if (!fresh) return;

    const current = useWorkspaceStore.getState();
    const localPdMap = new Map(
      current.studentPageData.map((pd) => [`${pd.studentDocId}:${pd.pageId}`, pd]),
    );
    const mergedPageData = fresh.studentPageData.map((remotePd) => {
      const localPd = localPdMap.get(`${remotePd.studentDocId}:${remotePd.pageId}`);
      if (!localPd) return remotePd;
      const feedbackKey = `feedback-layer:${remotePd.studentDocId}:${remotePd.pageId}`;
      const keepFeedback =
        dirtyFeedbackKeysRef.current.has(feedbackKey) ||
        isLocalWriteFresh(feedbackKey) ||
        isRemoteBroadcastFresh(feedbackKey);
      const keepStudent = isRemoteBroadcastFresh(
        `student-layer:${remotePd.studentDocId}:${remotePd.pageId}`,
      );
      if (!keepFeedback && !keepStudent) return remotePd;
      return {
        ...remotePd,
        ...(keepFeedback
          ? {
              feedbackStrokes: localPd.feedbackStrokes,
              feedbackTexts: localPd.feedbackTexts,
              stickers: localPd.stickers,
            }
          : {}),
        ...(keepStudent
          ? {
              studentStrokes: localPd.studentStrokes,
              studentTexts: localPd.studentTexts,
            }
          : {}),
      };
    });
    for (const localPd of current.studentPageData) {
      if (
        !mergedPageData.some(
          (pd) => pd.studentDocId === localPd.studentDocId && pd.pageId === localPd.pageId,
        ) &&
        (dirtyFeedbackKeysRef.current.has(`feedback-layer:${localPd.studentDocId}:${localPd.pageId}`) ||
          isLocalWriteFresh(`feedback-layer:${localPd.studentDocId}:${localPd.pageId}`) ||
          isRemoteBroadcastFresh(`feedback-layer:${localPd.studentDocId}:${localPd.pageId}`) ||
          isRemoteBroadcastFresh(`student-layer:${localPd.studentDocId}:${localPd.pageId}`))
      ) {
        mergedPageData.push(localPd);
      }
    }

    const localScoreMap = new Map(
      current.scoreRecords.map((r) => [`${r.studentDocId}:${r.zoneId}`, r]),
    );
    const mergedScores = fresh.scoreRecords.map((remoteScore) => {
      const key = `score:${remoteScore.studentDocId}:${remoteScore.zoneId}`;
      const localScore = localScoreMap.get(`${remoteScore.studentDocId}:${remoteScore.zoneId}`);
      return localScore && isLocalWriteFresh(key) ? localScore : remoteScore;
    });
    for (const localScore of current.scoreRecords) {
      if (
        !mergedScores.some(
          (r) => r.studentDocId === localScore.studentDocId && r.zoneId === localScore.zoneId,
        ) &&
        isLocalWriteFresh(`score:${localScore.studentDocId}:${localScore.zoneId}`)
      ) {
        mergedScores.push(localScore);
      }
    }

    const localStudentMap = new Map(current.students.map((s) => [s.id, s]));
    const mergedStudents = fresh.students.map((remoteStu) => {
      const localStu = localStudentMap.get(remoteStu.id);
      if (localStu && isLocalWriteFresh(`student-doc:${remoteStu.id}`)) {
        return {
          ...remoteStu,
          needHelp: localStu.needHelp,
          manualTotalScore: localStu.manualTotalScore,
        };
      }
      return remoteStu;
    });

    current.refreshWorkspaceBundle({
      ...fresh,
      students: mergedStudents,
      studentPageData: mergedPageData,
      scoreRecords: mergedScores,
    });
  }, [lesson?.id]);

  useEffect(() => {
    void syncLatestWorkspace();
  }, [syncLatestWorkspace]);

  useEffect(() => {
    let lastFocusSyncAt = Date.now();
    const syncIfStale = () => {
      const now = Date.now();
      if (now - lastFocusSyncAt < 12000) return;
      lastFocusSyncAt = now;
      void syncLatestWorkspace();
    };
    const onOnline = () => {
      lastFocusSyncAt = Date.now();
      void syncLatestWorkspace();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') syncIfStale();
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [syncLatestWorkspace]);

  // 僅於尚未有學生或 Realtime 斷線重連時啟動 15 秒保底輪詢（大幅降低 Supabase Disk IO；連線穩定時完全交由雙軌 Realtime）
  useEffect(() => {
    if (!lesson?.id) return;
    if (students.length > 0 && realtimeState === 'connected') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncLatestWorkspace();
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [lesson?.id, students.length, realtimeState, syncLatestWorkspace]);

  // Supabase 雙軌 Realtime（Broadcast 毫秒級直送 + Postgres Changes 雙保險）
  useEffect(() => {
    const lessonId = lesson?.id;
    if (!lessonId) return;

    return subscribeLessonRealtime(lessonId, {
      onConnectionStateChange: setRealtimeState,
      onNeedResync: () => {
        void syncLatestWorkspace();
      },
      onClassroomStateRequestBroadcast: () => {
        // 學生剛入座或刷新頁面時，自動回傳目前鎖筆／倒數計時狀態
        const cur = classroomControlRef.current;
        if (cur.frozen || (cur.timerEndsAt && cur.timerEndsAt > Date.now())) {
          broadcastLessonEvent(lessonId, {
            type: 'classroom_control',
            senderId: getSyncClientId(),
            sentAt: Date.now(),
            state: cur,
          });
        }
      },
      onPageChange: (updatedPage) => {
        if (isRemoteBroadcastFresh(`master-layer:${updatedPage.id}`)) return;
        useWorkspaceStore.setState((s) => ({
          pages: s.pages.map((p) => (p.id === updatedPage.id ? updatedPage : p)),
        }));
      },
      onMasterLayerBroadcast: ({ pageId, masterStrokes, masterTexts }) => {
        markRemoteBroadcastReceived(`master-layer:${pageId}`);
        useWorkspaceStore.setState((s) => ({
          pages: s.pages.map((p) =>
            p.id === pageId ? { ...p, masterStrokes, masterTexts } : p,
          ),
        }));
      },
      onStudentDocChange: (updatedStu) => {
        const isLocalDirty =
          isLocalWriteFresh(`student-doc:${updatedStu.id}`) ||
          isRemoteBroadcastFresh(`student-doc:${updatedStu.id}`);
        useWorkspaceStore.setState((s) => {
          const exists = s.students.some((stu) => stu.id === updatedStu.id);
          const nextStudents = exists
            ? s.students.map((stu) =>
                stu.id === updatedStu.id
                  ? isLocalDirty
                    ? {
                        ...updatedStu,
                        needHelp: stu.needHelp,
                        manualTotalScore: stu.manualTotalScore,
                      }
                    : updatedStu
                  : stu,
              )
            : [...s.students, updatedStu].sort((a, b) =>
                a.studentKey.localeCompare(b.studentKey, 'zh-Hant'),
              );
          return {
            students: nextStudents,
            activeStudentId: s.activeStudentId ?? updatedStu.id,
          };
        });
      },
      onStudentDocPatchBroadcast: ({ studentDocId, patch }) => {
        markRemoteBroadcastReceived(`student-doc:${studentDocId}`);
        useWorkspaceStore.setState((s) => ({
          students: s.students.map((stu) =>
            stu.id === studentDocId ? { ...stu, ...patch } : stu,
          ),
        }));
      },
      onStudentLayerBroadcast: ({ studentDocId, pageId, studentStrokes, studentTexts }) => {
        markRemoteBroadcastReceived(`student-layer:${studentDocId}:${pageId}`);
        setStudentLiveActiveMap((prev) => ({ ...prev, [studentDocId]: Date.now() }));
        useWorkspaceStore.setState((s) => {
          const idx = s.studentPageData.findIndex(
            (pd) => pd.studentDocId === studentDocId && pd.pageId === pageId,
          );
          if (idx >= 0) {
            return {
              studentPageData: s.studentPageData.map((pd, i) =>
                i === idx ? { ...pd, studentStrokes, studentTexts } : pd,
              ),
            };
          }
          return {
            studentPageData: [
              ...s.studentPageData,
              {
                id: `live_${studentDocId}_${pageId}`,
                studentDocId,
                pageId,
                studentStrokes,
                studentTexts,
                feedbackStrokes: [],
                feedbackTexts: [],
                stickers: [],
                pageThumbUrl: null,
                updatedAt: new Date().toISOString(),
              },
            ],
          };
        });
      },
      onFeedbackLayerBroadcast: ({
        studentDocId,
        pageId,
        feedbackStrokes: remoteStrokes,
        feedbackTexts: remoteTexts,
        stickers: remoteStickers,
      }) => {
        if (isLocalWriteFresh(`feedback-layer:${studentDocId}:${pageId}`)) return;
        markRemoteBroadcastReceived(`feedback-layer:${studentDocId}:${pageId}`);
        useWorkspaceStore.setState((s) => {
          const idx = s.studentPageData.findIndex(
            (pd) => pd.studentDocId === studentDocId && pd.pageId === pageId,
          );
          if (idx >= 0) {
            return {
              studentPageData: s.studentPageData.map((pd, i) =>
                i === idx
                  ? {
                      ...pd,
                      feedbackStrokes: remoteStrokes,
                      feedbackTexts: remoteTexts,
                      stickers: remoteStickers,
                    }
                  : pd,
              ),
            };
          }
          return {
            studentPageData: [
              ...s.studentPageData,
              {
                id: `live_${studentDocId}_${pageId}`,
                studentDocId,
                pageId,
                studentStrokes: [],
                studentTexts: [],
                feedbackStrokes: remoteStrokes,
                feedbackTexts: remoteTexts,
                stickers: remoteStickers,
                pageThumbUrl: null,
                updatedAt: new Date().toISOString(),
              },
            ],
          };
        });
      },
      onStudentPageDataChange: (updatedPd) => {
        const feedbackKey = `feedback-layer:${updatedPd.studentDocId}:${updatedPd.pageId}`;
        const studentKey = `student-layer:${updatedPd.studentDocId}:${updatedPd.pageId}`;
        const keepFeedback =
          dirtyFeedbackKeysRef.current.has(feedbackKey) ||
          isLocalWriteFresh(feedbackKey) ||
          isRemoteBroadcastFresh(feedbackKey);
        const keepStudent = isRemoteBroadcastFresh(studentKey);
        if (keepFeedback && keepStudent) return;
        useWorkspaceStore.setState((s) => {
          const idx = s.studentPageData.findIndex(
            (pd) => pd.studentDocId === updatedPd.studentDocId && pd.pageId === updatedPd.pageId,
          );
          if (idx >= 0) {
            return {
              studentPageData: s.studentPageData.map((pd, i) =>
                i === idx
                  ? {
                      ...pd,
                      ...(keepStudent
                        ? {}
                        : {
                            studentStrokes: updatedPd.studentStrokes,
                            studentTexts: updatedPd.studentTexts,
                          }),
                      ...(keepFeedback
                        ? {}
                        : {
                            feedbackStrokes: updatedPd.feedbackStrokes,
                            feedbackTexts: updatedPd.feedbackTexts,
                            stickers: updatedPd.stickers,
                          }),
                      pageThumbUrl: updatedPd.pageThumbUrl,
                      customBaseImageUrl: updatedPd.customBaseImageUrl,
                    }
                  : pd,
              ),
            };
          }
          return { studentPageData: [...s.studentPageData, updatedPd] };
        });
      },
      onScoreRecordChange: (updatedScore) => {
        if (isLocalWriteFresh(`score:${updatedScore.studentDocId}:${updatedScore.zoneId}`)) return;
        useWorkspaceStore.setState((s) => {
          const idx = s.scoreRecords.findIndex(
            (r) => r.studentDocId === updatedScore.studentDocId && r.zoneId === updatedScore.zoneId,
          );
          if (idx >= 0) {
            return {
              scoreRecords: s.scoreRecords.map((r, i) => (i === idx ? updatedScore : r)),
            };
          }
          return { scoreRecords: [...s.scoreRecords, updatedScore] };
        });
      },
    });
  }, [lesson?.id, syncLatestWorkspace]);

  if (!lesson) return null;

  if (!activeStudent) {
    return (
      <div className="flex h-dvh flex-col items-center justify-center bg-[#F6F2EA] px-6 text-center">
        <div className="max-w-md rounded-3xl border border-[#E6E5DF] bg-white p-8 shadow-sm">
          <div className="mx-auto mb-3 inline-flex items-center gap-1.5 rounded-full border border-[#F3D299] bg-[#FEF6E7] px-3 py-1 text-[11px] font-bold text-[#9A5B13]">
            提示：目前尚未有學生加入此課堂
          </div>
          <h2 className="text-base font-extrabold text-[#2F3330]">尚未有學生入座作答</h2>
          <p className="mt-2 text-xs leading-relaxed text-[#6E6259]">
            你可以先前往備課頁準備工作紙、題目框與評分準則，或即時向全班派發功課代碼（
            <span className="font-mono font-bold text-[#355570]">{lesson.workCode}</span>
            ）與 QR Code。學生掃碼入座後，此處會即時自動出現學生卷面。
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button
              type="button"
              onClick={() => setIsEmptyQrOpen(true)}
              className="rounded-xl bg-[#537B9C] px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-[#446785]"
            >
              顯示入座 QR Code／連結
            </button>
            <button
              type="button"
              onClick={() => store.setView('prep')}
              className="rounded-xl bg-[#6E8F7B] px-4 py-2 text-xs font-bold text-white shadow-2xs hover:bg-[#5B7A67]"
            >
              前往備課頁
            </button>
            <button
              type="button"
              onClick={() => void syncLatestWorkspace()}
              className="rounded-xl border border-[#DCDCD5] bg-white px-3.5 py-2 text-xs font-bold text-[#383B38] hover:bg-[#F7F7F4]"
            >
              重新整理名單
            </button>
            <button
              type="button"
              onClick={() => store.backToDashboard()}
              className="rounded-xl border border-[#DCDCD5] bg-white px-3.5 py-2 text-xs font-bold text-[#6E6259] hover:bg-[#F7F7F4]"
            >
              返回總覽
            </button>
          </div>
        </div>
        {isEmptyQrOpen && (
          <StudentJoinQrModal
            lessonTitle={lesson.title}
            workCode={lesson.workCode}
            onClose={() => setIsEmptyQrOpen(false)}
          />
        )}
      </div>
    );
  }

  const feedbackStrokes = currentPageData?.feedbackStrokes ?? [];
  const feedbackTexts = currentPageData?.feedbackTexts ?? [];
  const stickers = currentPageData?.stickers ?? [];

  const applyFeedbackLocally = (
    studentDocId: string,
    pageId: string,
    nextStrokes: Stroke[],
    nextTexts: TextBox[],
    nextStickers: StickerItem[],
  ) => {
    useWorkspaceStore.setState((s) => {
      const idx = s.studentPageData.findIndex(
        (pd) => pd.studentDocId === studentDocId && pd.pageId === pageId,
      );
      if (idx >= 0) {
        const updated = [...s.studentPageData];
        updated[idx] = {
          ...updated[idx],
          feedbackStrokes: nextStrokes,
          feedbackTexts: nextTexts,
          stickers: nextStickers,
          updatedAt: new Date().toISOString(),
        };
        return { studentPageData: updated };
      }
      return {
        studentPageData: [
          ...s.studentPageData,
          {
            id: `spd_${studentDocId}_${pageId}`,
            studentDocId,
            pageId,
            studentStrokes: [],
            studentTexts: [],
            feedbackStrokes: nextStrokes,
            feedbackTexts: nextTexts,
            stickers: nextStickers,
            pageThumbUrl: null,
            updatedAt: new Date().toISOString(),
          },
        ],
      };
    });

    // 1. 毫秒級廣播批改紅筆與貼紙至學生裝置與其他老師裝置
    broadcastLessonEvent(lesson.id, {
      type: 'feedback_layer',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      studentDocId,
      pageId,
      feedbackStrokes: nextStrokes,
      feedbackTexts: nextTexts,
      stickers: nextStickers,
    });

    // 2. 經由防抖（600ms）Latest-Wins 序列化佇列寫入雲端資料庫（含 3 次自動重試；切人／切頁／鎖屏立即沖刷，未確認落盤前絕不被背景同步覆蓋）
    const feedbackKey = `feedback-layer:${studentDocId}:${pageId}`;
    dirtyFeedbackKeysRef.current.add(feedbackKey);
    void enqueueLatestWrite(
      feedbackKey,
      async () => {
        let lastErr: unknown = null;
        const retryDelays = [0, 800, 2000, 4000];
        for (let attempt = 0; attempt < retryDelays.length; attempt++) {
          if (retryDelays[attempt] > 0) {
            await new Promise((r) => window.setTimeout(r, retryDelays[attempt]));
          }
          try {
            await studentRepo.saveFeedbackLayer({
              studentDocId,
              pageId,
              feedbackStrokes: nextStrokes,
              feedbackTexts: nextTexts,
              stickers: nextStickers,
            });
            dirtyFeedbackKeysRef.current.delete(feedbackKey);
            return;
          } catch (err) {
            lastErr = err;
          }
        }
        throw lastErr;
      },
      { debounceMs: 600 },
    ).catch((err) => {
      console.error('[Alula] saveFeedbackLayer failed after retries:', err);
      store.showToast('儲存批改層時發生錯誤（已保留本機筆跡，請檢查網路連線）', 'error');
    });
  };

  const handleCommitStrokes = (
    prev: Stroke[],
    next: Stroke[],
    kind: 'stroke:add' | 'stroke:erase',
    label: string,
  ) => {
    if (!activePage) return;
    const stuId = activeStudent.id;
    const pageId = activePage.id;
    const textsSnap = feedbackTexts;
    const stickersSnap = stickers;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind,
        label,
        scopeKey,
        execute: () => applyFeedbackLocally(stuId, pageId, next, textsSnap, stickersSnap),
        undo: () => applyFeedbackLocally(stuId, pageId, prev, textsSnap, stickersSnap),
      }),
    );
    setActiveUndoScopeKey(null);
    syncHistoryUi(scopeKey);
  };

  const handleCommitTexts = (
    prev: TextBox[],
    next: TextBox[],
    kind: 'text:add' | 'text:move' | 'text:resize' | 'text:update' | 'text:delete',
    label: string,
  ) => {
    if (!activePage) return;
    const stuId = activeStudent.id;
    const pageId = activePage.id;
    const strokesSnap = feedbackStrokes;
    const stickersSnap = stickers;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind,
        label,
        scopeKey,
        execute: () => applyFeedbackLocally(stuId, pageId, strokesSnap, next, stickersSnap),
        undo: () => applyFeedbackLocally(stuId, pageId, strokesSnap, prev, stickersSnap),
      }),
    );
    setActiveUndoScopeKey(null);
    syncHistoryUi(scopeKey);
  };

  const clearManualTotalIfNeeded = () => {
    if (activeStudent.manualTotalScore !== null && activeStudent.manualTotalScore !== undefined) {
      void studentRepo.saveManualTotalScore(activeStudent.id, null);
      useWorkspaceStore.setState((s) => ({
        students: s.students.map((stu) =>
          stu.id === activeStudent.id ? { ...stu, manualTotalScore: null } : stu,
        ),
      }));
    }
  };

  const handleCommitStickers = (
    prev: StickerItem[],
    next: StickerItem[],
    kind: 'sticker:add' | 'sticker:move' | 'sticker:delete',
    label: string,
  ) => {
    if (!activePage) return;
    const scoreSig = (list: StickerItem[]) =>
      list
        .filter((s) => s.category === 'score')
        .map((s) => `${s.id}:${s.points ?? 0}:${s.x.toFixed(3)}:${s.y.toFixed(3)}`)
        .join('|');
    if (scoreSig(prev) !== scoreSig(next)) {
      clearManualTotalIfNeeded();
    }

    const stuId = activeStudent.id;
    const pageId = activePage.id;
    const strokesSnap = feedbackStrokes;
    const textsSnap = feedbackTexts;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind,
        label,
        scopeKey,
        execute: () => applyFeedbackLocally(stuId, pageId, strokesSnap, textsSnap, next),
        undo: () => applyFeedbackLocally(stuId, pageId, strokesSnap, textsSnap, prev),
      }),
    );
    setActiveUndoScopeKey(null);
    syncHistoryUi(scopeKey);
  };

  /** 選取模式框選多物件時，一次批次刪除（單步 Undo 可全數還原） */
  const handleBatchDeleteItems = (payload: {
    strokeIds: string[];
    textIds: string[];
    stickerIds: string[];
  }) => {
    if (!activePage) return;
    const strokeSet = new Set(payload.strokeIds);
    const textSet = new Set(payload.textIds);
    const stickerSet = new Set(payload.stickerIds);
    const nextStrokes = feedbackStrokes.filter((s) => !strokeSet.has(s.id));
    const nextTexts = feedbackTexts.filter((t) => !textSet.has(t.id));
    const nextStickers = stickers.filter((st) => !stickerSet.has(st.id));
    const total = payload.strokeIds.length + payload.textIds.length + payload.stickerIds.length;
    if (total === 0) return;

    if (stickers.some((st) => stickerSet.has(st.id) && st.category === 'score')) {
      clearManualTotalIfNeeded();
    }

    const stuId = activeStudent.id;
    const pageId = activePage.id;
    const prevStrokes = feedbackStrokes;
    const prevTexts = feedbackTexts;
    const prevStickers = stickers;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind: 'batch',
        label: `批次刪除 ${total} 個物件`,
        scopeKey,
        execute: () => applyFeedbackLocally(stuId, pageId, nextStrokes, nextTexts, nextStickers),
        undo: () => applyFeedbackLocally(stuId, pageId, prevStrokes, prevTexts, prevStickers),
      }),
    );
    setActiveUndoScopeKey(null);
    syncHistoryUi(scopeKey);
    store.showToast(`已刪除 ${total} 個選取物件（可按復原還原）`, 'info');
  };

  /** 一鍵清空目前頁面全部批改筆跡、文字與貼紙（可按復原一鍵救回） */
  const handleClearPage = () => {
    if (!activePage) return;
    if (feedbackStrokes.length === 0 && feedbackTexts.length === 0 && stickers.length === 0) return;
    if (stickers.some((st) => st.category === 'score')) {
      clearManualTotalIfNeeded();
    }

    const stuId = activeStudent.id;
    const pageId = activePage.id;
    const prevStrokes = feedbackStrokes;
    const prevTexts = feedbackTexts;
    const prevStickers = stickers;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind: 'batch',
        label: '清空本頁批改',
        scopeKey,
        execute: () => applyFeedbackLocally(stuId, pageId, [], [], []),
        undo: () => applyFeedbackLocally(stuId, pageId, prevStrokes, prevTexts, prevStickers),
      }),
    );
    setActiveUndoScopeKey(null);
    syncHistoryUi(scopeKey);
    store.showToast('已清空本頁所有批改（可按復原還原）', 'info');
  };

  const handleZoneScoreChangeForStudent = async (
    stuId: string,
    zoneId: string,
    targetScore: number | null,
  ) => {
    if (stuId === activeStudent.id) {
      clearManualTotalIfNeeded();
    }
    // 永遠只儲存非負數分數（>= 0），避免先貼貼紙再清頁引發負分異常
    const numericScore =
      targetScore === null ? null : Math.max(0, Math.round(targetScore * 100) / 100);
    const optimisticRecord = {
      id: `score_${stuId}_${zoneId}`,
      studentDocId: stuId,
      zoneId,
      numericScore,
      zoneThumbUrl: null,
      status: 'confirmed' as const,
      updatedAt: new Date().toISOString(),
    };

    // 1. 樂觀更新本機畫面 + 立即廣播至學生端與其他裝置
    useWorkspaceStore.setState((s) => {
      const exists = s.scoreRecords.some(
        (r) => r.studentDocId === stuId && r.zoneId === zoneId,
      );
      return {
        scoreRecords: exists
          ? s.scoreRecords.map((r) =>
              r.studentDocId === stuId && r.zoneId === zoneId ? optimisticRecord : r,
            )
          : [...s.scoreRecords, optimisticRecord],
      };
    });

    broadcastLessonEvent(lesson.id, {
      type: 'score_record',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      record: optimisticRecord,
    });

    // 2. 序列化寫入資料庫
    await enqueueLatestWrite(`score:${stuId}:${zoneId}`, async () => {
      const saved = await studentRepo.saveZoneNumericScore({
        studentDocId: stuId,
        zoneId,
        numericScore,
      });
      useWorkspaceStore.setState((s) => ({
        scoreRecords: s.scoreRecords.map((r) =>
          r.studentDocId === saved.studentDocId && r.zoneId === saved.zoneId ? saved : r,
        ),
      }));
    });
  };

  const handleZoneScoreChange = async (zoneId: string, targetScore: number | null) => {
    if (focusZoneState?.zoneId !== zoneId) {
      setFocusZoneState({ zoneId, nonce: Date.now() });
    }
    setBatchZoneId(zoneId);
    await handleZoneScoreChangeForStudent(activeStudent.id, zoneId, targetScore);
  };
  zoneScoreChangeRef.current = handleZoneScoreChange;

  const handleClearHandForStudent = (stuId: string) => {
    const target = students.find((s) => s.id === stuId);
    useWorkspaceStore.setState((s) => ({
      students: s.students.map((stu) =>
        stu.id === stuId ? { ...stu, needHelp: false } : stu,
      ),
    }));
    broadcastLessonEvent(lesson.id, {
      type: 'student_doc',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      studentDocId: stuId,
      patch: { needHelp: false },
    });
    void enqueueLatestWrite(`student-doc:${stuId}`, async () => {
      await studentRepo.toggleStudentNeedHelp(stuId, false);
    });
    if (target) {
      store.showToast(
        `已消除 ${anonymousMode ? '匿名學生' : target.displayName} 的舉手狀態`,
        'success',
      );
    }
  };

  const handleJumpToStudentPage = (
    studentId: string,
    pageId: string,
    zoneId?: string | null,
  ) => {
    store.setActiveStudentId(studentId);
    const targetPage = pages.find((p) => p.id === pageId);
    if (targetPage && targetPage.documentId !== activeDoc?.id) {
      store.setActiveDocId(targetPage.documentId);
    }
    store.setActivePageId(pageId);
    setScrollToPageNonce((n) => n + 1);
    if (zoneId) {
      setFocusZoneState({ zoneId, nonce: Date.now() });
    }
    setGradingViewMode('single');
  };

  const copyUrlToClipboard = async (url: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
        return true;
      }
    } catch {
      // 退回至 textarea 複製（支援區域網路 HTTP iPad 測試）
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  };

  const handleRemoveStickerForStudent = (stuId: string, pageId: string, stickerId: string) => {
    const existing = studentPageData.find(
      (pd) => pd.studentDocId === stuId && pd.pageId === pageId,
    );
    if (!existing) return;
    const removed = existing.stickers.find((s) => s.id === stickerId);
    const nextStickers = existing.stickers.filter((s) => s.id !== stickerId);
    applyFeedbackLocally(
      stuId,
      pageId,
      existing.feedbackStrokes,
      existing.feedbackTexts,
      nextStickers,
    );
    if (removed) {
      store.showToast(`已移除「${removed.label}」印章`, 'info');
    }
  };

  const handleQuickSendStamp = (
    stuId: string,
    pageId: string,
    label: string,
    _color: string,
    targetZone?: AnswerZone | null,
  ) => {
    const existing = studentPageData.find(
      (pd) => pd.studentDocId === stuId && pd.pageId === pageId,
    );
    const prevStrokes = existing?.feedbackStrokes ?? [];
    const prevTexts = existing?.feedbackTexts ?? [];
    const prevStickers = existing?.stickers ?? [];

    // 若該頁（或該題）已有同名快捷印章，再點一次即自動移除（Toggle）
    const duplicate = prevStickers.find((s) => s.id.startsWith('stk_q_') && s.label === label);
    if (duplicate) {
      handleRemoveStickerForStudent(stuId, pageId, duplicate.id);
      return;
    }

    const existingQuickCount = prevStickers.filter((s) => s.id.startsWith('stk_q_')).length;
    const now = Date.now();
    // 若於「按題總覽」送出，精準貼於該題答題框右上角內側；否則貼於頁面右上安全區
    const posX = targetZone
      ? Math.max(0.06, Math.min(0.92, targetZone.x + targetZone.w - 0.08))
      : 0.78;
    const posY = targetZone
      ? Math.max(
          0.04,
          Math.min(0.92, targetZone.y + 0.03 + (existingQuickCount % 3) * 0.045),
        )
      : Math.min(0.86, 0.08 + existingQuickCount * 0.06);

    const newSticker: StickerItem = {
      id: `stk_q_${now}_${Math.random().toString(36).slice(2, 5)}`,
      presetId: label.includes('偏離') ? 'comment_warn' : 'comment_quick',
      category: 'comment',
      label,
      bgStyle: 'solid',
      x: posX,
      y: posY,
      scale: 1.35,
      createdAt: now,
    };
    const nextStickers = [...prevStickers, newSticker];
    applyFeedbackLocally(stuId, pageId, prevStrokes, prevTexts, nextStickers);
    const stu = students.find((s) => s.id === stuId);
    const stuLabel = anonymousMode
      ? '匿名學生'
      : stu
        ? formatCleanStudentLabel(stu)
        : '學生';
    store.showToast(`已即時送出「${label}」予 ${stuLabel}`, 'success');
  };

  const handleCopyStudentPreviewLink = (stu: StudentDoc) => {
    const path = buildStudentPreviewPath(lesson.workCode, stu.studentKey);
    const url = `${window.location.origin}${path}`;
    void copyUrlToClipboard(url).then((ok) => {
      store.showToast(
        ok
          ? `已複製 ${anonymousMode ? '匿名學生' : stu.displayName} 的純預覽唯讀查簿連結（/v/…）`
          : `唯讀連結：${url}`,
        ok ? 'success' : 'info',
      );
    });
  };

  const handleCopyStudentWorkLink = (stu: StudentDoc) => {
    const path = buildStudentWorkPath(lesson.workCode, stu.studentKey);
    const url = `${window.location.origin}${path}`;
    void copyUrlToClipboard(url).then((ok) => {
      store.showToast(
        ok
          ? `已複製 ${anonymousMode ? '匿名學生' : stu.displayName} 的學生書寫連結（/l/…，供直接發給學生續寫）`
          : `學生書寫連結：${url}`,
        ok ? 'success' : 'info',
      );
    });
  };

  const handleCopyClassInspectLink = () => {
    const path = buildClassInspectPath(lesson.workCode, lesson.id);
    const url = `${window.location.origin}${path}`;
    void copyUrlToClipboard(url).then((ok) => {
      store.showToast(
        ok
          ? `已複製「${lesson.title}」全班唯讀查簿專頁連結（一條連結即可翻閱全班卷面）`
          : `全班查簿連結：${url}`,
        ok ? 'success' : 'info',
      );
    });
  };

  const handleExportCurrentLessonExcel = async () => {
    try {
      await exportLessonExcelReport(
        {
          lesson,
          documents,
          pages,
          zones,
          students,
          studentPageData,
          scoreRecords,
        },
        window.location.origin,
      );
      store.showToast(`已匯出「${lesson.title}」Excel 成績分析表（含唯讀查簿連結）`, 'success');
    } catch (err) {
      store.showToast(err instanceof Error ? err.message : '匯出 Excel 失敗', 'error');
    }
  };

  const handleExportCurrentLessonInspection = async (format: 'pdf' | 'docx') => {
    const bundle = {
      lesson,
      documents,
      pages,
      zones,
      students,
      studentPageData,
      scoreRecords,
    };
    try {
      if (format === 'pdf') {
        await exportInspectionListPdf([bundle], window.location.origin);
        store.showToast(`已匯出「${lesson.title}」查簿清單 PDF（含可點擊唯讀連結）`, 'success');
      } else {
        await exportInspectionListDocx([bundle], window.location.origin);
        store.showToast(`已匯出「${lesson.title}」查簿清單 Word（.docx，含可點擊唯讀連結）`, 'success');
      }
    } catch (err) {
      store.showToast(err instanceof Error ? err.message : '匯出查簿清單失敗', 'error');
    }
  };

  const handleManualTotalScoreChange = (score: number | null) => {
    const stuId = activeStudent.id;
    useWorkspaceStore.setState((s) => ({
      students: s.students.map((stu) =>
        stu.id === stuId ? { ...stu, manualTotalScore: score } : stu,
      ),
    }));
    broadcastLessonEvent(lesson.id, {
      type: 'student_doc',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      studentDocId: stuId,
      patch: { manualTotalScore: score },
    });
    void enqueueLatestWrite(`student-doc:${stuId}`, async () => {
      await studentRepo.saveManualTotalScore(stuId, score);
    });
  };

  const handleClearHand = () => {
    const stuId = activeStudent.id;
    useWorkspaceStore.setState((s) => ({
      students: s.students.map((stu) =>
        stu.id === stuId ? { ...stu, needHelp: false } : stu,
      ),
    }));
    broadcastLessonEvent(lesson.id, {
      type: 'student_doc',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      studentDocId: stuId,
      patch: { needHelp: false },
    });
    void enqueueLatestWrite(`student-doc:${stuId}`, async () => {
      await studentRepo.toggleStudentNeedHelp(stuId, false);
    });
    store.showToast(
      `已消除 ${anonymousMode ? '匿名學生' : activeStudent.displayName} 的舉手狀態`,
      'success',
    );
  };

  const customComments = lesson.customComments ?? [];
  const customScoreStamps = lesson.customScoreStamps ?? [];
  const customBookmarkTags = lesson.customBookmarkTags ?? [];

  const handleAddCustomComment = async (text: string) => {
    const nextComments = await lessonRepo.addCustomComment(lesson.id, text);
    useWorkspaceStore.setState((s) => ({
      activeLesson: s.activeLesson ? { ...s.activeLesson, customComments: nextComments } : null,
    }));
    store.showToast(`已新增全班共用評語／貼紙「${text.trim()}」`, 'success');
  };

  const handleRemoveCustomComment = async (commentId: string) => {
    const nextComments = await lessonRepo.removeCustomComment(lesson.id, commentId);
    useWorkspaceStore.setState((s) => ({
      activeLesson: s.activeLesson ? { ...s.activeLesson, customComments: nextComments } : null,
    }));
    store.showToast('已從全班常用評語庫移除', 'info');
  };

  const handleAddCustomScoreStamp = async (label: string, points: number) => {
    const next = await lessonRepo.addCustomScoreStamp(lesson.id, label, points);
    useWorkspaceStore.setState((s) => ({
      activeLesson: s.activeLesson ? { ...s.activeLesson, customScoreStamps: next } : null,
    }));
    const created = next.find((item) => item.label === label.trim());
    if (created) tool.selectStamp(created.id);
    store.showToast(`已新增自訂分數貼紙「${label}」`, 'success');
  };

  const handleRemoveCustomScoreStamp = async (stampId: string) => {
    const next = await lessonRepo.removeCustomScoreStamp(lesson.id, stampId);
    useWorkspaceStore.setState((s) => ({
      activeLesson: s.activeLesson ? { ...s.activeLesson, customScoreStamps: next } : null,
    }));
  };

  const handleAddCustomBookmarkTag = async (label: string) => {
    const next = await lessonRepo.addCustomBookmarkTag(lesson.id, label);
    useWorkspaceStore.setState((s) => ({
      activeLesson: s.activeLesson ? { ...s.activeLesson, customBookmarkTags: next } : null,
    }));
    const created = next.find((item) => item.label === label.trim());
    if (created) tool.selectStamp(created.id);
    store.showToast(`已新增自訂書籤「${label}」`, 'success');
  };

  const handleRemoveCustomBookmarkTag = async (tagId: string) => {
    const next = await lessonRepo.removeCustomBookmarkTag(lesson.id, tagId);
    useWorkspaceStore.setState((s) => ({
      activeLesson: s.activeLesson ? { ...s.activeLesson, customBookmarkTags: next } : null,
    }));
  };

  /** 穩定將評語精準貼齊於指定答題區（zone.pageId）右下角，依文字行數動態向上堆疊不重疊 */
  const insertCommentAtZoneBottomRight = (text: string, zone: AnswerZone, presetId: string) => {
    const cleaned = text.trim();
    if (!cleaned) return;

    if (activePage?.id !== zone.pageId) {
      const targetPage = pages.find((p) => p.id === zone.pageId);
      if (targetPage && targetPage.documentId !== activeDoc?.id) {
        store.setActiveDocId(targetPage.documentId);
      }
      store.setActivePageId(zone.pageId);
    }

    const stuId = activeStudent.id;
    const pageId = zone.pageId;
    const targetPageData =
      studentPageData.find((pd) => pd.studentDocId === stuId && pd.pageId === pageId) ?? null;
    const prevStrokes = targetPageData?.feedbackStrokes ?? [];
    const prevTexts = targetPageData?.feedbackTexts ?? [];
    const prevStickers = targetPageData?.stickers ?? [];

    const existingInZone = prevStickers.filter(
      (s) =>
        s.category === 'comment' &&
        s.x >= zone.x &&
        s.x <= zone.x + zone.w + 0.02 &&
        s.y >= zone.y &&
        s.y <= zone.y + zone.h + 0.12,
    );

    // 方案 A：貼於答題框「下框線正下方（外側）」打橫由右向左排，完全不遮擋框內學生作答；若貼近頁底則自動退回內側
    const estimateWidth = (label: string) => {
      const charCount = Math.min(16, Math.max(2, label.length));
      return Math.min(0.28, Math.max(0.065, charCount * 0.0155 + 0.032));
    };
    const estimateHeight = (label: string) => {
      const lines = label.length > 16 ? Math.ceil(label.length / 16) : 1;
      return lines * 0.022 + 0.016;
    };

    const marginRight = 0.008;
    const minLeftX = zone.x + 0.008;
    const gapX = 0.01;
    const gapY = 0.008;
    const baseRightX = clamp01(zone.x + zone.w - marginRight);
    const belowBottomY = zone.y + zone.h + 0.04;
    const useOutsideBelow = belowBottomY <= 0.985;
    const baseBottomY = useOutsideBelow ? belowBottomY : clamp01(zone.y + zone.h - 0.012);

    let cursorX = baseRightX;
    let cursorY = baseBottomY;
    let rowMaxH = 0;

    for (const prev of existingInZone) {
      const prevW = estimateWidth(prev.label);
      const prevH = estimateHeight(prev.label);
      if (cursorX - prevW < minLeftX && cursorX < baseRightX) {
        cursorX = baseRightX;
        cursorY = useOutsideBelow
          ? clamp01(cursorY + Math.max(0.034, rowMaxH) + gapY)
          : Math.max(zone.y + 0.065, cursorY - Math.max(0.034, rowMaxH) - gapY);
        rowMaxH = 0;
      }
      cursorX -= prevW + gapX;
      if (prevH > rowMaxH) rowMaxH = prevH;
    }

    const thisW = estimateWidth(cleaned);
    if (cursorX - thisW < minLeftX && cursorX < baseRightX) {
      cursorX = baseRightX;
      cursorY = useOutsideBelow
        ? clamp01(cursorY + Math.max(0.034, rowMaxH) + gapY)
        : Math.max(zone.y + 0.065, cursorY - Math.max(0.034, rowMaxH) - gapY);
    }

    const x = clamp01(Math.max(minLeftX + thisW, cursorX));
    const y = clamp01(cursorY);

    const item: StickerItem = {
      id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      presetId,
      category: 'comment',
      label: cleaned,
      x,
      y,
      anchor: 'bottom-right',
      bgStyle: tool.stickerBgStyle,
      createdAt: Date.now(),
    };
    const nextStickers = [...prevStickers, item];
    const targetScopeKey = `${lesson.id}:${stuId}:${pageId}:grading`;
    workspaceHistory.getStack(targetScopeKey).push(
      createCommand({
        kind: 'sticker:add',
        label: `於 ${zone.label} 右下角貼上評語「${cleaned}」`,
        scopeKey: targetScopeKey,
        execute: () => applyFeedbackLocally(stuId, pageId, prevStrokes, prevTexts, nextStickers),
        undo: () => applyFeedbackLocally(stuId, pageId, prevStrokes, prevTexts, prevStickers),
      }),
    );
    syncHistoryUi(targetScopeKey);
    store.showToast(`已於 ${zone.label} 右下角貼上「${cleaned}」`, 'success');
  };

  /** 方式 A 專屬：在評分卡點擊共用評語／文字貼紙 -> 穩定貼於該題右下角 */
  const handleInsertCommentAtZone = (comment: CustomCommentSticker, zone: AnswerZone) => {
    insertCommentAtZoneBottomRight(comment.text, zone, comment.id);
  };

  /** 評分卡輸入新評語 -> 存入全班共用庫（同步至底部貼紙庫）並即時貼於該題右下角 */
  const handleAddAndInsertCommentAtZone = async (text: string, zone: AnswerZone) => {
    const cleaned = text.trim();
    if (!cleaned) return;
    const nextComments = await lessonRepo.addCustomComment(lesson.id, cleaned);
    useWorkspaceStore.setState((s) => ({
      activeLesson: s.activeLesson ? { ...s.activeLesson, customComments: nextComments } : null,
    }));
    const created = nextComments.find((c) => c.text === cleaned);
    insertCommentAtZoneBottomRight(cleaned, zone, created?.id ?? `cmt_${Date.now()}`);
  };

  /** 專屬評語 TextBox -> 只貼於目前學生該題右下角，不存入全班共用庫 */
  const handleInsertOneOffCommentAtZone = (text: string, zone: AnswerZone) => {
    insertCommentAtZoneBottomRight(text, zone, 'oneoff_comment');
  };

  const stepStudent = (delta: -1 | 1) => {
    if (students.length <= 1) return;
    const idx = students.findIndex((s) => s.id === activeStudent.id);
    const nextIdx = (idx + delta + students.length) % students.length;
    store.setActiveStudentId(students[nextIdx].id);
    if (gradingViewMode === 'by_question') {
      const lockedZoneId =
        viewingSchemeZoneId ?? batchZoneId ?? focusZoneState?.zoneId ?? orderedZones[0]?.id;
      if (lockedZoneId) {
        setFocusZoneState({ zoneId: lockedZoneId, nonce: Date.now() });
      }
    }
  };

  const stepPage = (delta: -1 | 1) => {
    if (docPages.length <= 1) return;
    const nextIdx = (activePageIndex + delta + docPages.length) % docPages.length;
    setFocusZoneState(null);
    store.setActivePageId(docPages[nextIdx].id);
  };

  /** 僅跳至並鎖定該題（點「題號」時使用，不主動彈出評分卡；若評分卡本來已開著則同步切換至該題） */
  const handleFocusZoneOnly = (zoneId: string) => {
    const targetZone = zones.find((z) => z.id === zoneId);
    if (targetZone && targetZone.pageId !== activePage?.id) {
      const targetPage = pages.find((p) => p.id === targetZone.pageId);
      if (targetPage && targetPage.documentId !== activeDoc?.id) {
        store.setActiveDocId(targetPage.documentId);
      }
      store.setActivePageId(targetZone.pageId);
      setScrollToPageNonce((n) => n + 1);
    }
    setBatchZoneId(zoneId);
    setFocusZoneState({ zoneId, nonce: Date.now() });
    if (viewingSchemeZoneId !== null) {
      store.setViewingSchemeZoneId(zoneId);
    }
  };

  const handleSelectZoneForScheme = (
    zoneId: string,
    toggleIfSame = false,
    shouldScrollToZone = true,
  ) => {
    // 無論是否收起浮動評分卡，都鎖定該題為目前焦點題目，令之後按 → / Space / Enter 必然跳去「該題之後一題」
    setBatchZoneId(zoneId);
    if (shouldScrollToZone) {
      setFocusZoneState({ zoneId, nonce: Date.now() });
    }
    if (toggleIfSame && schemeLayoutMode === 'floating' && viewingSchemeZoneId === zoneId && !schemeMinimized) {
      store.setViewingSchemeZoneId(null);
      return;
    }
    const targetZone = zones.find((z) => z.id === zoneId);
    if (targetZone && targetZone.pageId !== activePage?.id) {
      const targetPage = pages.find((p) => p.id === targetZone.pageId);
      if (targetPage && targetPage.documentId !== activeDoc?.id) {
        store.setActiveDocId(targetPage.documentId);
      }
      store.setActivePageId(targetZone.pageId);
      setScrollToPageNonce((n) => n + 1);
    }
    store.setViewingSchemeZoneId(zoneId);
    setSchemeMinimized(false);
  };

  const stepQuestion = (delta: -1 | 1, openSchemeIfClosed = true) => {
    const scopedZones = activeDocZones.length > 0 ? activeDocZones : orderedZones;
    if (scopedZones.length === 0) return;
    const currentId =
      viewingSchemeZoneId ??
      focusZoneState?.zoneId ??
      pageZones[0]?.id ??
      scopedZones[0].id;
    const idx = scopedZones.findIndex((z) => z.id === currentId);
    const nextIdx =
      idx < 0
        ? 0
        : (idx + delta + scopedZones.length) % scopedZones.length;
    const nextZone = scopedZones[nextIdx];

    if (nextZone.pageId !== activePage?.id) {
      const nextPage = pages.find((p) => p.id === nextZone.pageId);
      if (nextPage && nextPage.documentId !== activeDoc?.id) {
        store.setActiveDocId(nextPage.documentId);
      }
      store.setActivePageId(nextZone.pageId);
      setScrollToPageNonce((n) => n + 1);
    }

    if (openSchemeIfClosed || viewingSchemeZoneId !== null) {
      store.setViewingSchemeZoneId(nextZone.id);
      if (openSchemeIfClosed) setSchemeMinimized(false);
    }

    setFocusZoneState({ zoneId: nextZone.id, nonce: Date.now() });
    if (gradingViewMode === 'by_question') {
      setBatchZoneId(nextZone.id);
    }

    if (delta === 1 && idx >= 0 && nextIdx === 0 && scopedZones.length > 1) {
      store.showToast(`已循環回到本文件第一題 ${nextZone.label}`, 'info');
    } else if (delta === -1 && idx === 0 && scopedZones.length > 1) {
      store.showToast(`已循環回到本文件最後一題 ${nextZone.label}`, 'info');
    }
  };

  // 題目導覽只顯示「目前作用中文件」嘅題目框（若本文件無任何框題，例如閱讀材料，則自動以頁數 1/N 導覽，唔會誤顯示另一份文件嘅題數）
  const navZones =
    gradingViewMode === 'by_question'
      ? activeDocZones.length > 0
        ? activeDocZones
        : orderedZones
      : activeDocZones;
  const activeQuestionId =
    (viewingSchemeZoneId && navZones.some((z) => z.id === viewingSchemeZoneId)
      ? viewingSchemeZoneId
      : null) ??
    (focusZoneState?.zoneId && navZones.some((z) => z.id === focusZoneState.zoneId)
      ? focusZoneState.zoneId
      : null) ??
    pageZones[0]?.id ??
    navZones[0]?.id ??
    null;
  const activeQuestionIndex = Math.max(
    0,
    navZones.findIndex((z) => z.id === activeQuestionId),
  );
  const activeQuestionZone = navZones[activeQuestionIndex] ?? null;

  const handleQuickSwitchPenEraser = () => {
    const nextTool = tool.quickSwitchPenEraser();
    store.showToast(nextTool === 'eraser' ? '已切換為橡皮擦' : '已切換為批改筆', 'info');
  };

  const handleToggleSplitMarking = () => {
    if (schemeLayoutMode === 'split' && viewingSchemeZone && !schemeMinimized) {
      setSchemeLayoutMode('floating');
      return;
    }
    setSchemeLayoutMode('split');
    setSchemeMinimized(false);
    if (!viewingSchemeZone) {
      const defaultZone = pageZones[0] ?? zones[0];
      if (defaultZone) {
        store.setViewingSchemeZoneId(defaultZone.id);
      } else {
        store.showToast('此功課尚未框選答題區，請先到「備課頁」框選題目。', 'info');
      }
    }
  };

  const isSplitDocked = Boolean(viewingSchemeZone && schemeLayoutMode === 'split' && !schemeMinimized);

  const startResizeSplit = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = splitWidthPx;
    const maxAllowed = Math.min(680, Math.round(window.innerWidth * 0.65));

    const onMove = (ev: PointerEvent) => {
      const delta = schemeDockSide === 'right' ? startX - ev.clientX : ev.clientX - startX;
      const next = Math.max(260, Math.min(maxAllowed, Math.round(startW + delta)));
      setSplitWidthPx(next);
    };
    const onUp = (ev: PointerEvent) => {
      const delta = schemeDockSide === 'right' ? startX - ev.clientX : ev.clientX - startX;
      const next = Math.max(260, Math.min(maxAllowed, Math.round(startW + delta)));
      try {
        window.localStorage.setItem('markingboard_split_width', String(next));
      } catch {
        // 忽略
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const startResizeSplitDoc = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const container = splitDocContainerRef.current;
    const rect = container?.getBoundingClientRect();
    const leftEdge = rect?.left ?? 0;
    const totalW = Math.max(320, rect?.width ?? window.innerWidth);

    const calcPct = (clientX: number) =>
      Math.max(25, Math.min(75, Math.round(((clientX - leftEdge) / totalW) * 100)));

    const onMove = (ev: PointerEvent) => {
      setSplitDocLeftPercent(calcPct(ev.clientX));
    };
    const onUp = (ev: PointerEvent) => {
      const next = calcPct(ev.clientX);
      setSplitDocLeftPercent(next);
      try {
        window.localStorage.setItem('alula_split_doc_left_pct_v1', String(next));
      } catch {
        // 忽略
      }
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  const splitDocResizeHandle = (
    <div
      role="separator"
      aria-orientation="vertical"
      title="左右拖曳自由調整雙文件比例（雙擊還原 50:50）"
      onPointerDown={startResizeSplitDoc}
      onDoubleClick={() => {
        setSplitDocLeftPercent(50);
        try {
          window.localStorage.setItem('alula_split_doc_left_pct_v1', '50');
        } catch {
          // 忽略
        }
      }}
      className="no-touch-select group z-30 hidden w-3 shrink-0 cursor-col-resize items-center justify-center bg-slate-200/70 transition hover:bg-[#537B9C]/25 active:bg-[#537B9C]/35 md:flex"
    >
      <div className="h-12 w-1 rounded-full bg-slate-400/80 transition group-hover:bg-[#537B9C]" />
    </div>
  );

  const splitResizeHandle = (
    <div
      role="separator"
      aria-orientation="vertical"
      title="左右拖曳調整評分欄與工作紙闊度"
      onPointerDown={startResizeSplit}
      className="no-touch-select group z-30 flex w-3 shrink-0 cursor-col-resize items-center justify-center bg-slate-200/60 transition hover:bg-[#6C7278]/20 active:bg-[#6C7278]/30"
    >
      <div className="h-12 w-1 rounded-full bg-slate-400/70 transition group-hover:bg-[#6C7278]" />
    </div>
  );

  const schemePanelNode = viewingSchemeZone ? (
    <MarkingSchemeCard
      zone={viewingSchemeZone}
      allZones={orderedZones}
      onSelectZone={(id) => handleSelectZoneForScheme(id, false, true)}
      gradingMode
      gradingScope={gradingViewMode === 'by_question' ? 'batch' : 'single'}
      layoutMode={schemeLayoutMode}
      splitWidthPx={splitWidthPx}
      onToggleLayoutMode={() =>
        setSchemeLayoutMode((m) => (m === 'split' ? 'floating' : 'split'))
      }
      minimized={schemeMinimized}
      onToggleMinimized={() => setSchemeMinimized((v) => !v)}
      dockSide={schemeDockSide}
      onToggleDockSide={() => setSchemeDockSide((s) => (s === 'right' ? 'left' : 'right'))}
      activeStudentLabel={
        anonymousMode ? '匿名學生' : formatCleanStudentLabel(activeStudent)
      }
      currentScore={zoneScoreMap.get(viewingSchemeZone.id) ?? null}
      zoneStickerSum={zoneResultMap.get(viewingSchemeZone.id)?.stickerSum ?? 0}
      customComments={customComments}
      onScoreChange={(score) => void handleZoneScoreChange(viewingSchemeZone.id, score)}
      onStepPrevQuestion={() => stepQuestion(-1, true)}
      onStepNextQuestion={() => stepQuestion(1, true)}
      onStepNextStudent={() => stepStudent(1)}
      onAddCustomComment={handleAddCustomComment}
      onAddAndInsertCommentAtZone={handleAddAndInsertCommentAtZone}
      onRemoveCustomComment={handleRemoveCustomComment}
      onInsertCommentAtZone={handleInsertCommentAtZone}
      onInsertOneOffCommentAtZone={handleInsertOneOffCommentAtZone}
      onOpenAirplayFullscreen={() => {
        // 保留 viewingSchemeZoneId 與 schemeLayoutMode（左右欄／浮動），退出全螢幕後自動還原原狀
        setAirplaySchemeZoneId(viewingSchemeZone.id);
      }}
      onEditScheme={() => {
        const targetZone = viewingSchemeZone;
        const targetPage = pages.find((p) => p.id === targetZone.pageId);
        if (targetPage && targetPage.documentId !== activeDoc?.id) {
          store.setActiveDocId(targetPage.documentId);
        }
        if (targetZone.pageId !== activePage?.id) {
          store.setActivePageId(targetZone.pageId);
        }
        store.setSelectedZoneId(targetZone.id);
        store.setViewingSchemeZoneId(null);
        store.setView('prep');
      }}
      onClose={() => {
        setSchemeMinimized(false);
        setSchemeLayoutMode('floating');
        store.setViewingSchemeZoneId(null);
      }}
    />
  ) : null;

  return (
    <div
      className={`alula-desk-bg flex flex-col overflow-hidden ${
        isFullscreen ? 'fixed inset-0 z-40 h-[100dvh] w-screen' : 'h-[100dvh]'
      }`}
    >
      <StudentSwitcherBar
        gradingViewMode={gradingViewMode}
        onChangeGradingViewMode={(nextMode) => {
          setGradingViewMode(nextMode);
          if (nextMode === 'by_page') {
            setFocusZoneState(null);
          } else if (nextMode === 'by_question') {
            const targetZoneId =
              viewingSchemeZoneId ??
              batchZoneId ??
              focusZoneState?.zoneId ??
              pageZones[0]?.id ??
              orderedZones[0]?.id ??
              null;
            if (targetZoneId) {
              setBatchZoneId(targetZoneId);
              const tz = zones.find((z) => z.id === targetZoneId);
              if (tz && tz.pageId !== activePage?.id) {
                const tp = pages.find((p) => p.id === tz.pageId);
                if (tp && tp.documentId !== activeDoc?.id) store.setActiveDocId(tp.documentId);
                store.setActivePageId(tz.pageId);
              }
              setFocusZoneState({ zoneId: targetZoneId, nonce: Date.now() });
            } else {
              store.showToast('此功課尚未框選答題區，可先到備課頁框題再使用全班逐題批改。', 'info');
            }
          }
        }}
        students={students}
        activeStudent={activeStudent}
        earnedScore={effectiveScoreDisplay.earned}
        maxScore={effectiveScoreDisplay.max}
        anonymousMode={anonymousMode}
        documents={documents}
        activeDocId={activeDoc?.id ?? null}
        activePageIndex={activePageIndex}
        pageCount={docPages.length}
        isFullscreen={isFullscreen}
        isSplitMarkingOpen={isSplitDocked}
        onToggleSplitMarking={handleToggleSplitMarking}
        isSplitDocOpen={isSplitDocOpen}
        onToggleSplitDoc={() => {
          setIsSplitDocOpen((prev) => {
            const next = !prev;
            if (next && !secondaryDocId) {
              const other = documents.find((d) => d.id !== activeDoc?.id) ?? documents[1] ?? null;
              if (other) {
                setSecondaryDocId(other.id);
                const firstP = pages
                  .filter((p) => p.documentId === other.id)
                  .sort((a, b) => a.sortOrder - b.sortOrder)[0];
                setSecondaryPageId(firstP?.id ?? null);
              }
            }
            return next;
          });
        }}
        onBack={store.backToDashboard}
        onSwitchToPrep={() => store.setView('prep')}
        onSelectStudent={store.setActiveStudentId}
        onManualTotalScoreChange={handleManualTotalScoreChange}
        onToggleAnonymous={() => setAnonymousMode((v) => !v)}
        onClearHand={handleClearHand}
        onSelectDoc={store.setActiveDocId}
        onStepPage={stepPage}
        onOpenPageGrid={() => store.setPageGridOpen(true)}
        onAddStudentNotePage={(style) => void handleAddStudentNotePage(style)}
        addingNotePage={addingNotePage}
        onOpenScoringFormula={
          gradingViewMode !== 'matrix' && isRubricMode
            ? () => setIsRubricPanelOpen((v) => !v)
            : undefined
        }
        hasCustomScoringFormula={isRubricMode}
        classroomControlNode={
          lesson.mode !== 'batch' ? (
            <ClassroomControlPopover
              state={classroomControl}
              onChangeState={handleChangeClassroomControl}
            />
          ) : undefined
        }
        onOpenExportPdf={() => {
          if (gradingViewMode === 'matrix') {
            setIsClassExportModalOpen(true);
          } else {
            setIsExportModalOpen(true);
          }
        }}
        pageViewMode={pageViewMode}
        onChangePageViewMode={setPageViewMode}
        onToggleFullscreen={() => void toggleFullscreen()}
      />

      {gradingViewMode === 'matrix' ? (
        <ClassViewWorkMatrix
          initialSubView="matrix"
          documents={documents}
          pages={pages}
          zones={zones}
          orderedZones={orderedZones}
          students={students}
          studentPageData={studentPageData}
          scoreRecords={scoreRecords}
          activePageId={activePage?.id ?? null}
          activeZoneId={batchZoneId ?? orderedZones[0]?.id ?? null}
          anonymousMode={anonymousMode}
          onSelectPageId={(pid) => {
            const p = pages.find((item) => item.id === pid);
            if (p && p.documentId !== activeDoc?.id) store.setActiveDocId(p.documentId);
            store.setActivePageId(pid);
          }}
          onSelectZoneId={(zid) => setBatchZoneId(zid)}
          onJumpToStudentPage={handleJumpToStudentPage}
          onZoneScoreChangeForStudent={(stuId, zid, score) =>
            void handleZoneScoreChangeForStudent(stuId, zid, score)
          }
          onClearHandForStudent={handleClearHandForStudent}
          onExportStudentPdf={(stuId) => {
            store.setActiveStudentId(stuId);
            setIsExportModalOpen(true);
          }}
          onOpenExportHub={() => setIsExportHubOpen(true)}
          onOpenClassExportPdf={() => setIsClassExportModalOpen(true)}
          onExportOfflineArchive={() => {
            if (offlineArchiveProgress) return;
            setOfflineArchiveProgress('正在準備離線封存包…');
            void exportLessonOfflineArchiveZip({
              lesson,
              documents,
              pages,
              zones,
              students,
              studentPageData,
              scoreRecords,
              onProgress: (p) => setOfflineArchiveProgress(p.currentLabel),
            })
              .then(() => {
                store.showToast('離線封存包（ZIP）已下載！解壓雙擊 index.html 即可離線翻閱與播放語音', 'success');
              })
              .catch((err) => {
                store.showToast(
                  err instanceof Error ? err.message : '打包離線封存包時發生錯誤',
                  'error',
                );
              })
              .finally(() => {
                setOfflineArchiveProgress(null);
              });
          }}
          onExportLessonExcel={() => void handleExportCurrentLessonExcel()}
          onExportInspectionPdf={() => void handleExportCurrentLessonInspection('pdf')}
          onExportInspectionDocx={() => void handleExportCurrentLessonInspection('docx')}
          onCopyClassInspectLink={handleCopyClassInspectLink}
          onCopyStudentPreviewLink={handleCopyStudentPreviewLink}
          onCopyStudentWorkLink={handleCopyStudentWorkLink}
          studentLiveActiveMap={studentLiveActiveMap}
          onQuickSendStamp={handleQuickSendStamp}
          onRemoveStickerForStudent={handleRemoveStickerForStudent}
        />
      ) : (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {!isFullscreen && (gradingViewMode === 'by_question' || gradingViewMode === 'by_page') && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E6E5DF] bg-[#F8F9F7] px-4 py-1 text-[11px] font-bold text-[#383B38]">
            <span>
              {gradingViewMode === 'by_question'
                ? `🎯 全班逐題批改中：鎖定 ${activeQuestionZone?.label ?? '題目'} · 鍵盤 ← / → 切換全班學生 · PageUp / PageDown 切換上／下一題`
                : `📄 全班逐頁批改中：鎖定第 ${activePageIndex + 1} 頁 · 鍵盤 ← / → 切換上／下一頁 · PageUp / PageDown 切換全班學生`}
            </span>
          </div>
        )}
        {!isFullscreen && lesson.mode === 'batch' && activePage && (
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E6E5DF] bg-[#F8F9F7] px-4 py-1 text-[11px] font-bold text-[#383B38]">
            <span>
              📑 批次掃描卷模式 · 本頁對齊微調（X: {Math.round((currentPageData?.pageOffsetX ?? 0) * 100)}%, Y: {Math.round((currentPageData?.pageOffsetY ?? 0) * 100)}%）
            </span>
            <div className="flex items-center gap-1">
              {(
                [
                  { label: '←', dx: -0.01, dy: 0 },
                  { label: '→', dx: 0.01, dy: 0 },
                  { label: '↑', dx: 0, dy: -0.01 },
                  { label: '↓', dx: 0, dy: 0.01 },
                ] as const
              ).map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={() => {
                    const nextX = Math.max(-0.2, Math.min(0.2, (currentPageData?.pageOffsetX ?? 0) + btn.dx));
                    const nextY = Math.max(-0.2, Math.min(0.2, (currentPageData?.pageOffsetY ?? 0) + btn.dy));
                    const stuId = activeStudent.id;
                    const pid = activePage.id;
                    useWorkspaceStore.setState((s) => ({
                      studentPageData: s.studentPageData.map((pd) =>
                        pd.studentDocId === stuId && pd.pageId === pid
                          ? { ...pd, pageOffsetX: nextX, pageOffsetY: nextY }
                          : pd,
                      ),
                    }));
                    void studentRepo.saveStudentPageBaseAndOffset({
                      lessonId: lesson.id,
                      studentDocId: stuId,
                      pageId: pid,
                      pageOffsetX: nextX,
                      pageOffsetY: nextY,
                    });
                  }}
                  className="rounded-lg border border-[#DDD3C3] bg-white px-2 py-0.5 text-[11px] font-extrabold text-[#1C1917] hover:bg-[#EFE8DB]"
                >
                  {btn.label}
                </button>
              ))}
              {((currentPageData?.pageOffsetX ?? 0) !== 0 || (currentPageData?.pageOffsetY ?? 0) !== 0) && (
                <button
                  type="button"
                  onClick={() => {
                    const stuId = activeStudent.id;
                    const pid = activePage.id;
                    useWorkspaceStore.setState((s) => ({
                      studentPageData: s.studentPageData.map((pd) =>
                        pd.studentDocId === stuId && pd.pageId === pid
                          ? { ...pd, pageOffsetX: 0, pageOffsetY: 0 }
                          : pd,
                      ),
                    }));
                    void studentRepo.saveStudentPageBaseAndOffset({
                      lessonId: lesson.id,
                      studentDocId: stuId,
                      pageId: pid,
                      pageOffsetX: 0,
                      pageOffsetY: 0,
                    });
                  }}
                  className="ml-1 rounded-lg border border-[#DDD3C3] bg-white px-2 py-0.5 text-[10px] font-bold text-[#8C7A6B] hover:text-[#1C1917]"
                >
                  重設
                </button>
              )}
            </div>
          </div>
        )}
      <div ref={splitDocContainerRef} className="relative flex min-h-0 flex-1 overflow-hidden">
        {isSplitDocked && schemeDockSide === 'left' && (
          <>
            {schemePanelNode}
            {splitResizeHandle}
          </>
        )}

        {/* 工作紙主欄（relative）：並排模式下支援左右拖曳自由調整比例 */}
        <div
          style={
            isSplitDocOpen && secondaryDoc && secondaryPage
              ? { width: `${splitDocLeftPercent}%` }
              : undefined
          }
          className={`relative flex min-h-0 min-w-0 flex-col ${
            isSplitDocOpen && secondaryDoc && secondaryPage ? 'shrink-0' : 'flex-1'
          }`}
        >
          {isSplitDocOpen && activeDoc && secondaryDoc && (
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E6E5DF] bg-white px-3 py-1.5 text-xs">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 rounded bg-[#EEF0F2] px-1.5 py-0.5 text-[10px] font-bold text-[#3E4347]">
                  左
                </span>
                <select
                  aria-label="選擇左側主文件"
                  value={activeDoc.id}
                  onChange={(e) => store.setActiveDocId(e.target.value)}
                  className="max-w-48 truncate rounded-lg border border-[#DCDCD5] bg-[#FAF9F6] px-2 py-0.5 text-xs font-bold text-[#2F3330] outline-none focus:border-[#537B9C]"
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                title="左右文件互換"
                onClick={() => {
                  const prevLeftDocId = activeDoc.id;
                  const prevLeftPageId = activePage?.id ?? null;
                  const prevRightDocId = secondaryDoc.id;
                  const prevRightPageId = secondaryPage?.id ?? null;
                  store.setActiveDocId(prevRightDocId);
                  if (prevRightPageId) store.setActivePageId(prevRightPageId);
                  setSecondaryDocId(prevLeftDocId);
                  setSecondaryPageId(prevLeftPageId);
                }}
                className="shrink-0 rounded-lg border border-[#DCDCD5] bg-white px-2 py-0.5 text-[11px] font-bold text-[#355570] transition hover:border-[#537B9C] hover:bg-[#EBF2F7]"
              >
                ⇄ 互換
              </button>
            </div>
          )}
          <div className="relative flex min-h-0 flex-1 flex-col">
          <WorksheetPaneOverlays
            students={students}
            activeStudent={activeStudent}
            earnedScore={effectiveScoreDisplay.earned}
            maxScore={effectiveScoreDisplay.max}
            anonymousMode={anonymousMode}
            documents={documents}
            activeDocId={activeDoc?.id ?? null}
            onSelectDoc={store.setActiveDocId}
            activePageIndex={activePageIndex}
            pageCount={docPages.length}
            activeQuestionLabel={gradingViewMode === 'by_page' ? null : (activeQuestionZone?.label ?? null)}
            activeQuestionIndex={activeQuestionIndex}
            questionCount={gradingViewMode === 'by_page' ? 0 : navZones.length}
            allQuestions={navZones.map((z) => ({
              id: z.id,
              label: z.label,
              maxScore: z.maxScore,
              earnedScore: zoneScoreMap.get(z.id) ?? null,
            }))}
            onSelectQuestion={(zoneId) => {
              const targetZone = zones.find((z) => z.id === zoneId);
              if (targetZone && targetZone.pageId !== activePage?.id) {
                const targetPage = pages.find((p) => p.id === targetZone.pageId);
                if (targetPage && targetPage.documentId !== activeDoc?.id) {
                  store.setActiveDocId(targetPage.documentId);
                }
                store.setActivePageId(targetZone.pageId);
              }
              if (viewingSchemeZoneId !== null) {
                store.setViewingSchemeZoneId(zoneId);
              }
              setBatchZoneId(zoneId);
              setFocusZoneState({ zoneId, nonce: Date.now() });
            }}
            onSelectPageIndex={(idx) => {
              const target = docPages[idx];
              if (target) {
                setFocusZoneState(null);
                store.setActivePageId(target.id);
                setScrollToPageNonce((n) => n + 1);
              }
            }}
            onStepQuestion={
              gradingViewMode === 'by_page' || navZones.length === 0
                ? undefined
                : (delta) => stepQuestion(delta, false)
            }
            isFullscreen={isFullscreen}
            onSelectStudent={store.setActiveStudentId}
            onStepStudent={stepStudent}
            onStepPage={(delta) => {
              stepPage(delta);
              setScrollToPageNonce((n) => n + 1);
            }}
            onToggleFullscreen={() => void toggleFullscreen()}
          />

          {/* 老師檢視改正層快速開關（該生有改正筆跡時顯示，可一鍵隱藏／顯示避免畫面雜亂） */}
          {studentPageData.some(
            (pd) =>
              pd.studentDocId === activeStudent.id &&
              ((pd.correctionStrokes?.length ?? 0) > 0 || (pd.correctionTexts?.length ?? 0) > 0),
          ) && (
            <button
              type="button"
              onClick={() => setShowCorrectionLayer((v) => !v)}
              title="顯示或隱藏學生的綠色改正層"
              className={`absolute top-11 right-2.5 z-25 inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-extrabold shadow-xs backdrop-blur-xs transition xl:top-2.5 xl:right-3 ${
                showCorrectionLayer
                  ? 'border-emerald-300 bg-emerald-50/95 text-emerald-800'
                  : 'border-[#DCDCD5] bg-white/90 text-[#6E6259]'
              }`}
            >
              <span>{showCorrectionLayer ? '🟢 顯示改正層' : '⚪ 已隱藏改正層'}</span>
            </button>
          )}

          {docPages.length > 0 && pageViewMode === 'scroll' ? (
            <ScrollPagesStack
              pages={docPages}
              activePageId={activePage?.id ?? null}
              zoom={zoom}
              onZoomChange={store.setZoom}
              zoomPillSide="left"
              isFullscreen={isFullscreen}
              scrollToActiveNonce={scrollToPageNonce}
              onVisiblePageChange={(pid) => {
                if (pid !== activePage?.id) {
                  store.setActivePageId(pid);
                }
              }}
              renderPage={(p) => {
                const pd =
                  studentPageData.find(
                    (item) => item.studentDocId === activeStudent.id && item.pageId === p.id,
                  ) ?? null;
                const pZones = zones
                  .filter((z) => z.pageId === p.id)
                  .sort((a, b) => a.sortOrder - b.sortOrder);
                const pScopeKey = `${lesson.id}:${activeStudent.id}:${p.id}:grading`;
                const pStrokes = pd?.feedbackStrokes ?? [];
                const pTexts = pd?.feedbackTexts ?? [];
                const pStickers = pd?.stickers ?? [];
                return (
                  <WorksheetBoard
                    page={p}
                    embeddedInScrollStack
                    baseImageUrlOverride={pd?.customBaseImageUrl}
                    pageOffsetX={pd?.pageOffsetX ?? 0}
                    pageOffsetY={pd?.pageOffsetY ?? 0}
                    editableLayer="feedback"
                    activeTool={tool.activeTool === 'zone' ? 'pen' : tool.activeTool}
                    color={tool.activeTool === 'highlighter' ? tool.highlighterColor : tool.color}
                    penWidthRatio={tool.penWidthRatio}
                    highlighterWidthRatio={tool.highlighterWidthRatio}
                    activeStampId={tool.activeStampId}
                    stickerBgStyle={tool.stickerBgStyle}
                    customComments={customComments}
                    customScoreStamps={customScoreStamps}
                    customBookmarkTags={customBookmarkTags}
                    applePencilOnly={tool.applePencilOnly}
                    doubleTapSwitchEnabled={tool.doubleTapSwitchEnabled}
                    studentStrokes={pd?.studentStrokes ?? []}
                    studentTexts={pd?.studentTexts ?? []}
                    feedbackStrokes={pStrokes}
                    feedbackTexts={pTexts}
                    correctionStrokes={showCorrectionLayer ? (pd?.correctionStrokes ?? []) : []}
                    correctionTexts={showCorrectionLayer ? (pd?.correctionTexts ?? []) : []}
                    stickers={pStickers}
                    zones={pZones}
                    zoneScoreMap={zoneScoreMap}
                    onZoneScoreChange={(zoneId, score) => void handleZoneScoreChange(zoneId, score)}
                    selectedZoneId={viewingSchemeZoneId}
                    viewingSchemeZoneId={viewingSchemeZoneId}
                    focusZoneId={focusZoneState?.zoneId ?? null}
                    focusZoneNonce={focusZoneState?.nonce ?? 0}
                    zoom={zoom}
                    zoomPillSide="left"
                    isFullscreen={isFullscreen}
                    onZoomChange={store.setZoom}
                    onToggleFullscreen={() => void toggleFullscreen()}
                    onSelectZone={(id) => handleFocusZoneOnly(id)}
                    onToggleScheme={(id) => handleSelectZoneForScheme(id, true, true)}
                    onCommitStrokes={(prev, next, kind, label) => {
                      const stuId = activeStudent.id;
                      const pid = p.id;
                      const curTexts = pd?.feedbackTexts ?? [];
                      const curStickers = pd?.stickers ?? [];
                      workspaceHistory.getStack(pScopeKey).push(
                        createCommand({
                          kind,
                          label,
                          scopeKey: pScopeKey,
                          execute: () => applyFeedbackLocally(stuId, pid, [...next], curTexts, curStickers),
                          undo: () => applyFeedbackLocally(stuId, pid, [...prev], curTexts, curStickers),
                        }),
                      );
                      setActiveUndoScopeKey(pScopeKey);
                      syncHistoryUi(pScopeKey);
                    }}
                    onCommitTexts={(prev, next, kind, label) => {
                      const stuId = activeStudent.id;
                      const pid = p.id;
                      const curStrokes = pd?.feedbackStrokes ?? [];
                      const curStickers = pd?.stickers ?? [];
                      workspaceHistory.getStack(pScopeKey).push(
                        createCommand({
                          kind,
                          label,
                          scopeKey: pScopeKey,
                          execute: () => applyFeedbackLocally(stuId, pid, curStrokes, [...next], curStickers),
                          undo: () => applyFeedbackLocally(stuId, pid, curStrokes, [...prev], curStickers),
                        }),
                      );
                      setActiveUndoScopeKey(pScopeKey);
                      syncHistoryUi(pScopeKey);
                    }}
                    onCommitStickers={(prev, next, kind, label) => {
                      const stuId = activeStudent.id;
                      const pid = p.id;
                      const curStrokes = pd?.feedbackStrokes ?? [];
                      const curTexts = pd?.feedbackTexts ?? [];
                      workspaceHistory.getStack(pScopeKey).push(
                        createCommand({
                          kind,
                          label,
                          scopeKey: pScopeKey,
                          execute: () => applyFeedbackLocally(stuId, pid, curStrokes, curTexts, [...next]),
                          undo: () => applyFeedbackLocally(stuId, pid, curStrokes, curTexts, [...prev]),
                        }),
                      );
                      setActiveUndoScopeKey(pScopeKey);
                      syncHistoryUi(pScopeKey);
                    }}
                    onUploadVoiceNote={(blob, ext) =>
                      uploadVoiceNoteToStorage(lesson.id, `${activeStudent.id}_${Date.now()}`, blob, ext)
                    }
                    onBatchDeleteItems={({ strokeIds, textIds, stickerIds }) => {
                      const stuId = activeStudent.id;
                      const pid = p.id;
                      const prevS = [...pStrokes];
                      const prevT = [...pTexts];
                      const prevSt = [...pStickers];
                      const sSet = new Set(strokeIds);
                      const tSet = new Set(textIds);
                      const stSet = new Set(stickerIds);
                      const nextS = prevS.filter((x) => !sSet.has(x.id));
                      const nextT = prevT.filter((x) => !tSet.has(x.id));
                      const nextSt = prevSt.filter((x) => !stSet.has(x.id));
                      workspaceHistory.getStack(pScopeKey).push(
                        createCommand({
                          kind: 'stroke:erase',
                          label: '框選刪除物件',
                          scopeKey: pScopeKey,
                          execute: () => applyFeedbackLocally(stuId, pid, nextS, nextT, nextSt),
                          undo: () => applyFeedbackLocally(stuId, pid, prevS, prevT, prevSt),
                        }),
                      );
                      setActiveUndoScopeKey(pScopeKey);
                      syncHistoryUi(pScopeKey);
                    }}
                    onGestureUndo={() => runScopedUndo(pScopeKey)}
                    onGestureRedo={() => runScopedRedo(pScopeKey)}
                    onQuickSwitchPenEraser={handleQuickSwitchPenEraser}
                  />
                );
              }}
            />
          ) : activePage ? (
            <WorksheetBoard
              page={activePage}
              baseImageUrlOverride={currentPageData?.customBaseImageUrl}
              pageOffsetX={currentPageData?.pageOffsetX ?? 0}
              pageOffsetY={currentPageData?.pageOffsetY ?? 0}
              editableLayer="feedback"
              activeTool={tool.activeTool === 'zone' ? 'pen' : tool.activeTool}
              color={tool.activeTool === 'highlighter' ? tool.highlighterColor : tool.color}
              penWidthRatio={tool.penWidthRatio}
              highlighterWidthRatio={tool.highlighterWidthRatio}
              activeStampId={tool.activeStampId}
              stickerBgStyle={tool.stickerBgStyle}
              customComments={customComments}
              customScoreStamps={customScoreStamps}
              customBookmarkTags={customBookmarkTags}
              applePencilOnly={tool.applePencilOnly}
              doubleTapSwitchEnabled={tool.doubleTapSwitchEnabled}
              studentStrokes={currentPageData?.studentStrokes ?? []}
              studentTexts={currentPageData?.studentTexts ?? []}
              feedbackStrokes={feedbackStrokes}
              feedbackTexts={feedbackTexts}
              correctionStrokes={showCorrectionLayer ? (currentPageData?.correctionStrokes ?? []) : []}
              correctionTexts={showCorrectionLayer ? (currentPageData?.correctionTexts ?? []) : []}
              stickers={stickers}
              zones={pageZones}
              zoneScoreMap={zoneScoreMap}
              onZoneScoreChange={(zoneId, score) => void handleZoneScoreChange(zoneId, score)}
              selectedZoneId={viewingSchemeZoneId}
              viewingSchemeZoneId={viewingSchemeZoneId}
              focusZoneId={focusZoneState?.zoneId ?? null}
              focusZoneNonce={focusZoneState?.nonce ?? 0}
              zoom={zoom}
              zoomPillSide="left"
              isFullscreen={isFullscreen}
              onZoomChange={store.setZoom}
              onToggleFullscreen={() => void toggleFullscreen()}
              onSelectZone={(id) => handleFocusZoneOnly(id)}
              onToggleScheme={(id) => handleSelectZoneForScheme(id, true, true)}
              onCommitStrokes={handleCommitStrokes}
              onCommitTexts={handleCommitTexts}
              onCommitStickers={handleCommitStickers}
              onUploadVoiceNote={(blob, ext) =>
                uploadVoiceNoteToStorage(lesson.id, `${activeStudent.id}_${Date.now()}`, blob, ext)
              }
              onBatchDeleteItems={handleBatchDeleteItems}
              onGestureUndo={() => runScopedUndo(scopeKey)}
              onGestureRedo={() => runScopedRedo(scopeKey)}
              onQuickSwitchPenEraser={handleQuickSwitchPenEraser}
              onSwipeHorizontal={(delta) => {
                if (gradingViewMode === 'by_question') {
                  stepStudent(delta);
                } else if (gradingViewMode === 'by_page') {
                  stepPage(delta);
                } else if (orderedZones.length > 0) {
                  stepQuestion(delta, false);
                } else {
                  stepPage(delta);
                }
              }}
            />
          ) : (
            <div className="flex flex-1 items-center justify-center p-8 text-sm text-slate-500">
              此功課尚未上載任何工作紙頁面，請先切換至「備課頁」上載 PDF／圖片。
            </div>
          )}
          </div>
        </div>

        {isSplitDocOpen && secondaryDoc && secondaryPage && activeStudent && (() => {
          const secondaryScopeKey = `${lesson.id}:${activeStudent.id}:${secondaryPage.id}:grading`;
          const commitSecondaryStrokes = (
            prev: Stroke[],
            next: Stroke[],
            kind: 'stroke:add' | 'stroke:erase',
            label: string,
          ) => {
            const stuId = activeStudent.id;
            const pid = secondaryPage.id;
            const curTexts = secondaryPageData?.feedbackTexts ?? [];
            const curStickers = secondaryPageData?.stickers ?? [];
            workspaceHistory.getStack(secondaryScopeKey).push(
              createCommand({
                kind,
                label,
                scopeKey: secondaryScopeKey,
                execute: () => applyFeedbackLocally(stuId, pid, next, curTexts, curStickers),
                undo: () => applyFeedbackLocally(stuId, pid, prev, curTexts, curStickers),
              }),
            );
            setActiveUndoScopeKey(secondaryScopeKey);
            syncHistoryUi(secondaryScopeKey);
          };
          const commitSecondaryTexts = (
            prev: TextBox[],
            next: TextBox[],
            kind: 'text:add' | 'text:move' | 'text:resize' | 'text:update' | 'text:delete',
            label: string,
          ) => {
            const stuId = activeStudent.id;
            const pid = secondaryPage.id;
            const curStrokes = secondaryPageData?.feedbackStrokes ?? [];
            const curStickers = secondaryPageData?.stickers ?? [];
            workspaceHistory.getStack(secondaryScopeKey).push(
              createCommand({
                kind,
                label,
                scopeKey: secondaryScopeKey,
                execute: () => applyFeedbackLocally(stuId, pid, curStrokes, next, curStickers),
                undo: () => applyFeedbackLocally(stuId, pid, curStrokes, prev, curStickers),
              }),
            );
            setActiveUndoScopeKey(secondaryScopeKey);
            syncHistoryUi(secondaryScopeKey);
          };
          const commitSecondaryStickers = (
            prev: StickerItem[],
            next: StickerItem[],
            kind: 'sticker:add' | 'sticker:move' | 'sticker:delete',
            label: string,
          ) => {
            const stuId = activeStudent.id;
            const pid = secondaryPage.id;
            const curStrokes = secondaryPageData?.feedbackStrokes ?? [];
            const curTexts = secondaryPageData?.feedbackTexts ?? [];
            workspaceHistory.getStack(secondaryScopeKey).push(
              createCommand({
                kind,
                label,
                scopeKey: secondaryScopeKey,
                execute: () => applyFeedbackLocally(stuId, pid, curStrokes, curTexts, next),
                undo: () => applyFeedbackLocally(stuId, pid, curStrokes, curTexts, prev),
              }),
            );
            setActiveUndoScopeKey(secondaryScopeKey);
            syncHistoryUi(secondaryScopeKey);
          };

          return (
          <>
          {splitDocResizeHandle}
          <div className="flex h-full min-w-0 flex-1 flex-col border-l border-[#DCDCD5] bg-[#F4F3EF] md:border-l-0">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#E6E5DF] bg-white px-3 py-1.5 text-xs">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="shrink-0 rounded bg-[#EBF2F7] px-1.5 py-0.5 text-[10px] font-bold text-[#355570]">
                  右
                </span>
                <select
                  aria-label="選擇右側並排文件"
                  value={secondaryDoc.id}
                  onChange={(e) => {
                    const nextDocId = e.target.value;
                    setSecondaryDocId(nextDocId);
                    const firstP = pages
                      .filter((p) => p.documentId === nextDocId)
                      .sort((a, b) => a.sortOrder - b.sortOrder)[0];
                    setSecondaryPageId(firstP?.id ?? null);
                  }}
                  className="max-w-48 truncate rounded-lg border border-[#DCDCD5] bg-[#FAF9F6] px-2 py-0.5 text-xs font-bold text-[#2F3330] outline-none focus:border-[#537B9C]"
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {doc.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setSplitDocLeftPercent(50);
                    try {
                      window.localStorage.setItem('alula_split_doc_left_pct_v1', '50');
                    } catch {
                      // 忽略
                    }
                  }}
                  title="拖曳中間分隔線自由調整比例；點擊此掣還原 50:50"
                  className="rounded-lg border border-[#DCDCD5] bg-white px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#4A4D4A] hover:bg-[#F3F2EE]"
                >
                  {splitDocLeftPercent}:{100 - splitDocLeftPercent}
                </button>
                <button
                  type="button"
                  onClick={() => setIsSplitDocOpen(false)}
                  className="rounded-lg px-2 py-0.5 text-[11px] font-semibold text-[#6B7278] hover:bg-[#F3F2EE] hover:text-[#2F3330]"
                >
                  關閉
                </button>
              </div>
            </div>
            <div className="relative flex min-h-0 flex-1 flex-col">
              <WorksheetBoard
                page={secondaryPage}
                baseImageUrlOverride={secondaryPageData?.customBaseImageUrl}
                editableLayer="feedback"
                activeTool={tool.activeTool === 'zone' ? 'pen' : tool.activeTool}
                color={tool.activeTool === 'highlighter' ? tool.highlighterColor : tool.color}
                penWidthRatio={tool.penWidthRatio}
                highlighterWidthRatio={tool.highlighterWidthRatio}
                activeStampId={tool.activeStampId}
                stickerBgStyle={tool.stickerBgStyle}
                customComments={customComments}
                customScoreStamps={customScoreStamps}
                customBookmarkTags={customBookmarkTags}
                applePencilOnly={tool.applePencilOnly}
                doubleTapSwitchEnabled={tool.doubleTapSwitchEnabled}
                studentStrokes={secondaryPageData?.studentStrokes ?? []}
                studentTexts={secondaryPageData?.studentTexts ?? []}
                feedbackStrokes={secondaryPageData?.feedbackStrokes ?? []}
                feedbackTexts={secondaryPageData?.feedbackTexts ?? []}
                stickers={secondaryPageData?.stickers ?? []}
                zones={zones.filter((z) => z.pageId === secondaryPage.id)}
                zoneScoreMap={zoneScoreMap}
                onZoneScoreChange={(zoneId, score) => void handleZoneScoreChange(zoneId, score)}
                selectedZoneId={viewingSchemeZoneId}
                viewingSchemeZoneId={viewingSchemeZoneId}
                zoom={secondaryZoom}
                zoomPillSide="left"
                onZoomChange={setSecondaryZoom}
                onSelectZone={(id) => handleFocusZoneOnly(id)}
                onToggleScheme={(id) => handleSelectZoneForScheme(id, true, true)}
                onCommitStrokes={commitSecondaryStrokes}
                onCommitTexts={commitSecondaryTexts}
                onCommitStickers={commitSecondaryStickers}
                onBatchDeleteItems={(payload) => {
                  const stuId = activeStudent.id;
                  const pid = secondaryPage.id;
                  const prevStrokes = secondaryPageData?.feedbackStrokes ?? [];
                  const prevTexts = secondaryPageData?.feedbackTexts ?? [];
                  const prevStickers = secondaryPageData?.stickers ?? [];
                  const sSet = new Set(payload.strokeIds);
                  const tSet = new Set(payload.textIds);
                  const stSet = new Set(payload.stickerIds);
                  const nextStrokes = prevStrokes.filter((s) => !sSet.has(s.id));
                  const nextTexts = prevTexts.filter((t) => !tSet.has(t.id));
                  const nextStickers = prevStickers.filter((st) => !stSet.has(st.id));
                  workspaceHistory.getStack(secondaryScopeKey).push(
                    createCommand({
                      kind: 'stroke:erase',
                      label: '批次刪除副文件批改',
                      scopeKey: secondaryScopeKey,
                      execute: () => applyFeedbackLocally(stuId, pid, nextStrokes, nextTexts, nextStickers),
                      undo: () => applyFeedbackLocally(stuId, pid, prevStrokes, prevTexts, prevStickers),
                    }),
                  );
                  setActiveUndoScopeKey(secondaryScopeKey);
                  syncHistoryUi(secondaryScopeKey);
                }}
                onGestureUndo={() => runScopedUndo(secondaryScopeKey)}
                onGestureRedo={() => runScopedRedo(secondaryScopeKey)}
                onQuickSwitchPenEraser={handleQuickSwitchPenEraser}
                onUploadVoiceNote={(blob, ext) =>
                  uploadVoiceNoteToStorage(lesson.id, `${activeStudent.id}_${Date.now()}`, blob, ext)
                }
                onSwipeHorizontal={(delta) => {
                  if (secondaryDocPages.length <= 1) return;
                  const nextIdx =
                    (secondaryPageIndex + delta + secondaryDocPages.length) %
                    secondaryDocPages.length;
                  const target = secondaryDocPages[nextIdx];
                  if (target) setSecondaryPageId(target.id);
                }}
              />
              {/* 右側副文件專屬獨立貼底翻頁膠囊（與左側完全同款，左右獨立互不連動，循環翻頁） */}
              {secondaryDocPages.length > 1 && (
                <div className="no-touch-select absolute right-2.5 bottom-2.5 z-35 flex items-center gap-0.5 rounded-full border border-[#E6E5DF] bg-white/88 px-1 py-0.5 text-[11px] font-bold text-[#2F3330] shadow-md backdrop-blur-md">
                  <button
                    type="button"
                    disabled={secondaryDocPages.length <= 1}
                    onClick={() => {
                      const prevIdx =
                        (secondaryPageIndex - 1 + secondaryDocPages.length) %
                        secondaryDocPages.length;
                      const prevP = secondaryDocPages[prevIdx];
                      if (prevP) setSecondaryPageId(prevP.id);
                    }}
                    title="副文件上一頁（循環，不影響左邊文件）"
                    aria-label="副文件上一頁"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-[#EFE8DB] active:scale-95 disabled:opacity-30"
                  >
                    ‹
                  </button>
                  <span className="px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums">
                    {secondaryPageIndex + 1}/{secondaryDocPages.length}
                  </span>
                  <button
                    type="button"
                    disabled={secondaryDocPages.length <= 1}
                    onClick={() => {
                      const nextIdx = (secondaryPageIndex + 1) % secondaryDocPages.length;
                      const nextP = secondaryDocPages[nextIdx];
                      if (nextP) setSecondaryPageId(nextP.id);
                    }}
                    title="副文件下一頁（循環，不影響左邊文件）"
                    aria-label="副文件下一頁"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-full transition hover:bg-[#EFE8DB] active:scale-95 disabled:opacity-30"
                  >
                    ›
                  </button>
                </div>
              )}
            </div>
          </div>
          </>
          );
        })()}

        {/* 共用浮動工具箱移至全寬容器外層：並排模式下絕不被困在左半邊，可自由貼靠最左／最右／置中或收埋成 360° 小圓點 */}
        {activePage && (
          <FloatingToolDock
            mode="grading"
            contained
            activeTool={tool.activeTool === 'zone' ? 'pen' : tool.activeTool}
            color={tool.color}
            highlighterColor={tool.highlighterColor}
            penWidthRatio={tool.penWidthRatio}
            highlighterWidthRatio={tool.highlighterWidthRatio}
            activeStampId={tool.activeStampId}
            stickerBgStyle={tool.stickerBgStyle}
            onChangeStickerBgStyle={tool.setStickerBgStyle}
            customComments={customComments}
            customScoreStamps={customScoreStamps}
            customBookmarkTags={customBookmarkTags}
            applePencilOnly={tool.applePencilOnly}
            doubleTapSwitchEnabled={tool.doubleTapSwitchEnabled}
            dockPosition={tool.dockPosition}
            openPopover={tool.openPopover}
            canUndo={tool.canUndo}
            canRedo={tool.canRedo}
            nextUndoLabel={tool.nextUndoLabel}
            nextRedoLabel={tool.nextRedoLabel}
            canClearPage={
              feedbackStrokes.length > 0 || feedbackTexts.length > 0 || stickers.length > 0
            }
            onSelectTool={tool.setTool}
            onSelectColor={tool.setColor}
            onSelectHighlighterColor={tool.setHighlighterColor}
            onSelectPenWidth={tool.setPenWidthRatio}
            onSelectHighlighterWidth={tool.setHighlighterWidthRatio}
            onSelectStamp={tool.selectStamp}
            onAddCustomComment={handleAddCustomComment}
            onRemoveCustomComment={handleRemoveCustomComment}
            onAddCustomScoreStamp={handleAddCustomScoreStamp}
            onRemoveCustomScoreStamp={handleRemoveCustomScoreStamp}
            onAddCustomBookmarkTag={handleAddCustomBookmarkTag}
            onRemoveCustomBookmarkTag={handleRemoveCustomBookmarkTag}
            onInsertCanvasImage={async (file) => {
              if (!activePage || !activeStudent) return;
              try {
                const prepared = await prepareCanvasImageUpload(file, { maxDimPx: 1100 });
                const now = Date.now();
                const imgBox: TextBox = {
                  id: `img_${now}_${Math.random().toString(36).slice(2, 6)}`,
                  x: 0.3,
                  y: 0.28,
                  w: 0.36,
                  text: '',
                  fontSizeRatio: 0.02,
                  color: '#D9381E',
                  imageUrl: prepared.dataUrl,
                  aspectRatio: prepared.aspectRatio,
                  createdAt: now,
                  updatedAt: now,
                };
                handleCommitTexts(feedbackTexts, [...feedbackTexts, imgBox], 'text:add', '貼上批改圖片');
                tool.forceTool('select');
                tool.setOpenPopover(null);
                store.showToast('已貼上圖片（可拖曳移位或拉右下角放大縮細）', 'success');
              } catch (err) {
                store.showToast(err instanceof Error ? err.message : '上載圖片失敗', 'error');
              }
            }}
            onToggleApplePencilOnly={tool.toggleApplePencilOnly}
            onToggleDoubleTapSwitch={tool.toggleDoubleTapSwitch}
            onChangeDockPosition={tool.setDockPosition}
            onTogglePopover={tool.setOpenPopover}
            onClearPage={handleClearPage}
            onUndo={() => runScopedUndo(activeUndoScopeKey ?? scopeKey)}
            onRedo={() => runScopedRedo(activeUndoScopeKey ?? scopeKey)}
          />
        )}

        {isSplitDocked && schemeDockSide === 'right' && (
          <>
            {splitResizeHandle}
            {schemePanelNode}
          </>
        )}

        {isRubricMode && isRubricPanelOpen && rubricPanelLayout === 'docked' && activeStudent && (
          <RubricGradingPanel
            layoutMode="docked"
            studentId={activeStudent.id}
            studentLabel={
              anonymousMode ? '匿名學生' : formatCleanStudentLabel(activeStudent)
            }
            scoringConfig={scoringConfig}
            existingBreakdown={extractStudentRubricBreakdown(studentPageData, activeStudent.id)}
            manualTotalScore={activeStudent.manualTotalScore ?? null}
            onToggleLayoutMode={() => setRubricPanelLayout('floating')}
            onOpenSchemaSettings={() => setIsScoringFormulaOpen(true)}
            onManualTotalChange={(score) => handleManualTotalScoreChange(score)}
            onApplyBreakdown={(breakdown: StudentRubricBreakdown) => {
              handleManualTotalScoreChange(breakdown.total);
              const firstPage = pages[0];
              if (firstPage) {
                const firstPd = studentPageData.find(
                  (pd) => pd.studentDocId === activeStudent.id && pd.pageId === firstPage.id,
                );
                const nextStickers = upsertStudentRubricBreakdownInStickers(
                  firstPd?.stickers ?? [],
                  breakdown,
                );
                applyFeedbackLocally(
                  activeStudent.id,
                  firstPage.id,
                  firstPd?.feedbackStrokes ?? [],
                  firstPd?.feedbackTexts ?? [],
                  nextStickers,
                );
              }
              if (scoringConfig.customMaxScore !== breakdown.maxScore) {
                const updated = saveLessonScoringConfig(lesson.id, {
                  ...scoringConfig,
                  customMaxScore: breakdown.maxScore,
                });
                setScoringConfig(updated);
                void lessonRepo.saveScoringConfig(lesson.id, updated);
              }
              store.showToast(
                `已儲存分項與總分（${breakdown.total} / ${breakdown.maxScore}）`,
                'success',
              );
            }}
            onClose={() => setIsRubricPanelOpen(false)}
          />
        )}
      </div>
      </div>
      )}

      {gradingViewMode !== 'matrix' && !isSplitDocked && schemePanelNode}

      {gradingViewMode !== 'matrix' &&
        isRubricMode &&
        isRubricPanelOpen &&
        rubricPanelLayout === 'floating' &&
        activeStudent && (
          <RubricGradingPanel
            layoutMode="floating"
            studentId={activeStudent.id}
            studentLabel={
              anonymousMode ? '匿名學生' : formatCleanStudentLabel(activeStudent)
            }
            scoringConfig={scoringConfig}
            existingBreakdown={extractStudentRubricBreakdown(studentPageData, activeStudent.id)}
            manualTotalScore={activeStudent.manualTotalScore ?? null}
            onToggleLayoutMode={() => setRubricPanelLayout('docked')}
            onOpenSchemaSettings={() => setIsScoringFormulaOpen(true)}
            onManualTotalChange={(score) => handleManualTotalScoreChange(score)}
            onApplyBreakdown={(breakdown: StudentRubricBreakdown) => {
              handleManualTotalScoreChange(breakdown.total);
              const firstPage = pages[0];
              if (firstPage) {
                const firstPd = studentPageData.find(
                  (pd) => pd.studentDocId === activeStudent.id && pd.pageId === firstPage.id,
                );
                const nextStickers = upsertStudentRubricBreakdownInStickers(
                  firstPd?.stickers ?? [],
                  breakdown,
                );
                applyFeedbackLocally(
                  activeStudent.id,
                  firstPage.id,
                  firstPd?.feedbackStrokes ?? [],
                  firstPd?.feedbackTexts ?? [],
                  nextStickers,
                );
              }
              if (scoringConfig.customMaxScore !== breakdown.maxScore) {
                const updated = saveLessonScoringConfig(lesson.id, {
                  ...scoringConfig,
                  customMaxScore: breakdown.maxScore,
                });
                setScoringConfig(updated);
                void lessonRepo.saveScoringConfig(lesson.id, updated);
              }
              store.showToast(
                `已儲存分項與總分（${breakdown.total} / ${breakdown.maxScore}）`,
                'success',
              );
            }}
            onClose={() => setIsRubricPanelOpen(false)}
          />
        )}

      {airplaySchemeZoneId && (
        <MarkingSchemeFullscreenModal
          zones={orderedZones}
          initialZoneId={airplaySchemeZoneId}
          onClose={(lastZoneId) => {
            setAirplaySchemeZoneId(null);
            if (lastZoneId) {
              store.setViewingSchemeZoneId(lastZoneId);
            }
          }}
        />
      )}

      {isExportModalOpen && activeStudent && (
        <TeacherExportPdfModal
          studentLabel={activeStudent.studentKey}
          currentDocTitle={activeDoc?.title ?? '目前文件'}
          currentPageNumber={Math.max(1, activePageIndex + 1)}
          totalPageCount={pages.length}
          defaultAnonymous={anonymousMode}
          defaultIncludeTypoWall={Boolean(scoringConfig.includeTypoReport)}
          onConfirmExport={async (options, onProgress) => {
            try {
              await exportGradedPdf({
                lessonTitle: lesson.title,
                studentDisplayName: activeStudent.studentKey,
                documents,
                pages,
                zones,
                zoneScoreMap,
                totalEarned: effectiveScoreDisplay.earned,
                totalMax: effectiveScoreDisplay.max,
                studentPageData: studentPageData.filter(
                  (pd) => pd.studentDocId === activeStudent.id,
                ),
                activeDocId: activeDoc?.id ?? null,
                activePageId: activePage?.id ?? null,
                options,
                onProgress,
              });
              store.showToast('已匯出個人高清已批改 PDF', 'success');
            } catch (err) {
              store.showToast(err instanceof Error ? err.message : '匯出 PDF 失敗', 'error');
              throw err;
            }
          }}
          onClose={() => setIsExportModalOpen(false)}
        />
      )}

      {isClassExportModalOpen && (
        <ClassExportPdfModal
          lessonTitle={lesson.title}
          totalPageCount={pages.length}
          students={students.map((stu) => {
            const sum = calculateStudentLessonScore({
              student: stu,
              documents,
              pages,
              zones,
              scoreRecords,
              pageDataList: studentPageData,
            });
            const scoreLabel =
              sum.totalScore !== null
                ? sum.maxScore > 0
                  ? `${sum.totalScore}/${sum.maxScore}`
                  : `${sum.totalScore}分`
                : '';
            return {
              studentKey: stu.studentKey,
              label: stu.displayName || stu.studentKey,
              scoreLabel,
            };
          })}
          defaultAnonymous={anonymousMode}
          defaultIncludeTypoWall={Boolean(scoringConfig.includeTypoReport)}
          onConfirmExport={async (selectedKeys, outputMode, options, onProgress) => {
            const selectedSet = new Set(selectedKeys);
            const entries = students
              .filter((stu) => selectedSet.has(stu.studentKey))
              .map((stu) => {
                const sum = calculateStudentLessonScore({
                  student: stu,
                  documents,
                  pages,
                  zones,
                  scoreRecords,
                  pageDataList: studentPageData,
                });
                const stuZoneMap = new Map<string, number | null>();
                for (const docSum of sum.documentSummaries) {
                  for (const zs of docSum.zoneScores) {
                    stuZoneMap.set(zs.zone.id, zs.score);
                  }
                }
                let effectiveEarned: number | null = sum.totalScore;
                let effectiveMax =
                  sum.maxScore > 0
                    ? sum.maxScore
                    : scoringConfig.customMaxScore !== null && scoringConfig.customMaxScore > 0
                      ? scoringConfig.customMaxScore
                      : 0;
                if (scoringConfig.mode === 'rubric') {
                  effectiveMax =
                    scoringConfig.customMaxScore ?? (scoringConfig.rubricTargetMax || 100);
                  if (stu.manualTotalScore !== null && stu.manualTotalScore !== undefined) {
                    effectiveEarned = stu.manualTotalScore;
                  }
                } else if (scoringConfig.mode !== 'standard') {
                  effectiveMax =
                    scoringConfig.customMaxScore ?? (sum.maxScore > 0 ? sum.maxScore : 100);
                  if (stu.manualTotalScore !== null && stu.manualTotalScore !== undefined) {
                    effectiveEarned = stu.manualTotalScore;
                  } else if (scoringConfig.mode === 'sections') {
                    effectiveEarned = evaluateSectionWeightedScore({
                      sections: scoringConfig.sections,
                      zones,
                      zoneScoreMap: stuZoneMap,
                      targetMaxScore: effectiveMax,
                      rounding: scoringConfig.rounding,
                    }).total;
                  } else if (sum.totalScore !== null) {
                    const ev = evaluateScoringFormula(
                      scoringConfig.formula,
                      { raw: sum.totalScore, max: sum.maxScore },
                      scoringConfig.rounding,
                    );
                    effectiveEarned = ev.ok ? ev.value : sum.totalScore;
                  }
                }
                return {
                  studentKey: stu.studentKey,
                  displayName: stu.displayName || stu.studentKey,
                  studentPageData: studentPageData.filter((pd) => pd.studentDocId === stu.id),
                  zoneScoreMap: stuZoneMap,
                  totalEarned: effectiveEarned,
                  totalMax: effectiveMax,
                };
              });

            try {
              await exportClassGradedPdf({
                lessonTitle: lesson.title,
                documents,
                pages,
                zones,
                students: entries,
                outputMode,
                options,
                onProgress,
              });
              store.showToast(
                outputMode === 'merged'
                  ? `已匯出全班合併 PDF（共 ${entries.length} 位學生）`
                  : `已匯出全班 ZIP 壓縮檔（共 ${entries.length} 份獨立 PDF）`,
                'success',
              );
            } catch (err) {
              store.showToast(err instanceof Error ? err.message : '匯出全班 PDF 失敗', 'error');
              throw err;
            }
          }}
          onClose={() => setIsClassExportModalOpen(false)}
        />
      )}

      {isExportHubOpen && (
        <LessonExportArchiveModal
          lessonTitle={lesson.title}
          workCode={lesson.workCode}
          busyMessage={offlineArchiveProgress}
          onClose={() => setIsExportHubOpen(false)}
          onOpenClassPdfModal={() => setIsClassExportModalOpen(true)}
          onExportExcel={() => void handleExportCurrentLessonExcel()}
          onCopyClassInspectLink={() => void handleCopyClassInspectLink()}
          onExportInspectionPdf={() => void handleExportCurrentLessonInspection('pdf')}
          onExportInspectionDocx={() => void handleExportCurrentLessonInspection('docx')}
          onDownloadJsonOnly={() => {
            const json = serializeLessonBackup({
              lesson,
              documents,
              pages,
              zones,
              students,
              studentPageData,
              scoreRecords,
            });
            const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = buildBackupFileName(lesson.title, lesson.workCode);
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.setTimeout(() => URL.revokeObjectURL(url), 4000);
            store.showToast('已下載完整 JSON 備份檔', 'success');
            setIsExportHubOpen(false);
          }}
          onDownloadTemplate={() => {
            const json = serializeLessonTemplateBackup({
              lesson,
              documents,
              pages,
              zones,
            });
            const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = buildTemplateFileName(lesson.title);
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.setTimeout(() => URL.revokeObjectURL(url), 4000);
            store.showToast('已匯出空白母版（.json）！日後可於首頁 ⚙️ 匯入重用', 'success');
            setIsExportHubOpen(false);
          }}
          onDownloadZip={(opts: OfflineArchiveOptions) => {
            if (offlineArchiveProgress) return;
            setOfflineArchiveProgress('正在準備離線封存包…');
            void exportLessonOfflineArchiveZip({
              lesson,
              documents,
              pages,
              zones,
              students,
              studentPageData,
              scoreRecords,
              options: opts,
              onProgress: (p) => setOfflineArchiveProgress(p.currentLabel),
            })
              .then(() => {
                store.showToast('離線封存包（ZIP）已下載完成！解壓即可離線查卷與播語音', 'success');
                setIsExportHubOpen(false);
              })
              .catch((err) => {
                store.showToast(
                  err instanceof Error ? err.message : '打包離線封存包時發生錯誤',
                  'error',
                );
              })
              .finally(() => {
                setOfflineArchiveProgress(null);
              });
          }}
        />
      )}

      {offlineArchiveProgress && !isExportHubOpen && (
        <div className="fixed right-5 bottom-5 z-50 flex items-center gap-2.5 rounded-2xl border border-[#C2D6CA] bg-white px-4 py-3 text-xs font-bold text-[#3F5F4B] shadow-xl">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#6E8F7B]" />
          <span>{offlineArchiveProgress}</span>
        </div>
      )}

      <QuickJumpQuestionModal
        open={isQuickJumpOpen}
        zones={orderedZones}
        pages={pages}
        currentZoneId={
          viewingSchemeZoneId ??
          focusZoneState?.zoneId ??
          (gradingViewMode === 'by_question' ? batchZoneId : null)
        }
        scoreByZoneId={
          new Map(
            orderedZones.map((z) => {
              const rec = activeStudent
                ? scoreRecords.find(
                    (r) => r.studentDocId === activeStudent.id && r.zoneId === z.id,
                  )
                : undefined;
              return [z.id, rec ? rec.numericScore : null] as const;
            }),
          )
        }
        onSelectZone={(zoneId) => {
          if (gradingViewMode === 'matrix') {
            setGradingViewMode('single');
          }
          handleFocusZoneOnly(zoneId);
        }}
        onClose={() => setIsQuickJumpOpen(false)}
      />

      <QuickJumpStudentModal
        open={isQuickJumpStudentOpen}
        students={students}
        currentStudentId={activeStudent?.id ?? null}
        anonymousMode={anonymousMode}
        totalMaxScore={orderedZones.reduce((acc, z) => acc + (z.maxScore || 0), 0)}
        scoreSumByStudentId={
          new Map(
            students.map((stu) => {
              const recs = scoreRecords.filter(
                (r) => r.studentDocId === stu.id && r.numericScore !== null,
              );
              if (recs.length === 0) return [stu.id, null] as const;
              const sum = recs.reduce((acc, r) => acc + (r.numericScore ?? 0), 0);
              return [stu.id, Math.round(sum * 100) / 100] as const;
            }),
          )
        }
        onSelectStudent={(stuId) => {
          store.setActiveStudentId(stuId);
          if (gradingViewMode === 'matrix') {
            setGradingViewMode('single');
          }
        }}
        onClose={() => setIsQuickJumpStudentOpen(false)}
      />

      {isScoringFormulaOpen && (
        <ScoringFormulaModal
          contextMode="prep"
          defaultTab="rubric"
          lessonTitle={lesson.title}
          studentLabel={
            activeStudent
              ? anonymousMode
                ? '匿名學生'
                : formatCleanStudentLabel(activeStudent)
              : ''
          }
          zones={orderedZones}
          zoneScoreMap={zoneScoreMap}
          rawEarned={studentScoreSummary?.totalScore ?? null}
          rawMax={studentScoreSummary?.maxScore ?? 0}
          initialConfig={scoringConfig}
          onSaveConfig={(next) => {
            const saved = saveLessonScoringConfig(lesson.id, next);
            setScoringConfig(saved);
            void lessonRepo.saveScoringConfig(lesson.id, saved);
            store.showToast(
              next.mode === 'sections'
                ? '已套用「分部比重折算」至本功課'
                : next.mode === 'rubric'
                  ? `已啟用靈活分項給分（滿分 ${next.customMaxScore ?? next.rubricTargetMax} 分）`
                  : next.mode === 'formula'
                    ? `已套用計分公式「${next.formula}」至本功課`
                    : '已切回標準題框純加總（關閉分項給分面板）',
              'success',
            );
          }}
          onApplyRubricScore={
            gradingViewMode === 'matrix' || !activeStudent
              ? undefined
              : (totalScore, targetMax, breakdownText, updatedConfig) => {
                  handleManualTotalScoreChange(totalScore);
                  const savedCfg = saveLessonScoringConfig(lesson.id, {
                    ...updatedConfig,
                    mode: 'rubric',
                    enabled: true,
                    customMaxScore: targetMax,
                  });
                  setScoringConfig(savedCfg);
                  void lessonRepo.saveScoringConfig(lesson.id, savedCfg);
                  store.showToast(`已套用分項總分至目前學生：${breakdownText}`, 'success');
                }
          }
          onClose={() => setIsScoringFormulaOpen(false)}
        />
      )}

      {isPageGridOpen && (
        <PageGridModal
          documents={documents}
          pages={pageGridVisiblePages}
          activeDocId={activeDoc?.id ?? null}
          activePageId={activePage?.id ?? null}
          pageImageOverrideMap={pageGridImageOverrideMap}
          removableStudentPageIds={pageGridRemovableIds}
          onRemoveStudentPage={(pid) => void handleRemoveStudentNotePage(pid)}
          onSelectPage={(docId, pageId) => {
            store.setActiveDocId(docId);
            store.setActivePageId(pageId);
            setScrollToPageNonce((n) => n + 1);
          }}
          onClose={() => store.setPageGridOpen(false)}
        />
      )}
    </div>
  );
}
