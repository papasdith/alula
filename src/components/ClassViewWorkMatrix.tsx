import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Columns2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Hand,
  Link2,
  Plus,
  Search,
  Settings2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  calculateStudentLessonScore,
  filterVisibleStudentPages,
  formatCleanStudentLabel,
  getStickerDefinition,
  type AnswerZone,
  type LessonDocument,
  type Page,
  type ScoreRecord,
  type StudentDoc,
  type StudentPageData,
} from '@/core';
import { LivePageThumbnail } from '@/canvas/LivePageThumbnail';
import { CompareStudentsModal } from './CompareStudentsModal';
import { MarkdownRenderer } from './MarkdownRenderer';

export type ClassGradingViewMode = 'matrix' | 'by_page' | 'by_question';

interface QuickMatrixStamp {
  id: string;
  label: string;
  tone: 'blue' | 'brick' | 'sage';
}

const QUICK_STAMPS_STORAGE_KEY = 'alula_quick_matrix_stamps_v1';
const SHOW_QUICK_STAMPS_STORAGE_KEY = 'alula_show_quick_stamps_v1';
const OVERVIEW_ZOOM_STORAGE_KEY = 'alula_overview_zoom_v1';

function loadShowQuickStamps(): boolean {
  try {
    return window.localStorage.getItem(SHOW_QUICK_STAMPS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}
const OVERVIEW_ZOOM_LEVELS = [0.75, 1, 1.35, 1.75] as const;

function loadOverviewZoomIndex(): number {
  try {
    const raw = window.localStorage.getItem(OVERVIEW_ZOOM_STORAGE_KEY);
    if (raw !== null) {
      const idx = Number(raw);
      if (Number.isInteger(idx) && idx >= 0 && idx < OVERVIEW_ZOOM_LEVELS.length) {
        return idx;
      }
    }
  } catch {
    // 忽略
  }
  return 1; // 預設 100%
}

const DEFAULT_QUICK_MATRIX_STAMPS: QuickMatrixStamp[] = [
  { id: 'qs_right', label: '👍 方向啱', tone: 'blue' },
  { id: 'qs_off', label: '⚠️ 方向偏離', tone: 'brick' },
];

function loadQuickMatrixStamps(): QuickMatrixStamp[] {
  try {
    const raw = window.localStorage.getItem(QUICK_STAMPS_STORAGE_KEY);
    if (!raw) return DEFAULT_QUICK_MATRIX_STAMPS;
    const parsed = JSON.parse(raw) as QuickMatrixStamp[];
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
  } catch {
    // 忽略
  }
  return DEFAULT_QUICK_MATRIX_STAMPS;
}

function saveQuickMatrixStamps(list: QuickMatrixStamp[]): void {
  try {
    window.localStorage.setItem(QUICK_STAMPS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // 忽略
  }
}
type StudentFilterKind = 'all' | 'need_help' | 'ungraded' | 'graded' | 'bookmarked';
type StudentSortKind = 'key' | 'score_desc' | 'updated_desc';

export interface ClassViewWorkMatrixProps {
  initialSubView?: ClassGradingViewMode;
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  orderedZones: AnswerZone[];
  students: StudentDoc[];
  studentPageData: StudentPageData[];
  scoreRecords: ScoreRecord[];
  activePageId: string | null;
  activeZoneId: string | null;
  anonymousMode: boolean;
  onSelectPageId: (pageId: string) => void;
  onSelectZoneId: (zoneId: string) => void;
  onJumpToStudentPage: (studentId: string, pageId: string, zoneId?: string | null) => void;
  onZoneScoreChangeForStudent: (
    studentId: string,
    zoneId: string,
    score: number | null,
  ) => void;
  onClearHandForStudent: (studentId: string) => void;
  onExportStudentPdf: (studentId: string) => void;
  onOpenExportHub?: () => void;
  onOpenClassExportPdf?: () => void;
  onExportOfflineArchive?: () => void;
  onExportLessonExcel?: () => void;
  onExportInspectionPdf?: () => void;
  onExportInspectionDocx?: () => void;
  onCopyClassInspectLink?: () => void;
  onCopyStudentPreviewLink: (student: StudentDoc) => void;
  onCopyStudentWorkLink?: (student: StudentDoc) => void;
  /** 實時觀課：每位學生最近一次動筆時間戳（ms），供顯示剛落筆／逾 3 分鐘未動筆卡關提示 */
  studentLiveActiveMap?: Record<string, number>;
  /** 矩陣／按頁／按題縮圖一鍵送出快捷回饋印章（不需進入單人批改頁） */
  onQuickSendStamp?: (
    studentDocId: string,
    pageId: string,
    label: string,
    color: string,
    targetZone?: AnswerZone | null,
  ) => void;
  /** 點擊縮圖上的快捷印章時即時移除該印章 */
  onRemoveStickerForStudent?: (studentDocId: string, pageId: string, stickerId: string) => void;
}

/**
 * Classkick 風格全班批改總覽（`VIEW WORK` 矩陣 ＋ 全班逐頁 ＋ 全班逐題）：
 * - 全部縮圖直接從即時作答資料渲染，學生 iPad 一落筆，全班格仔即時同步
 * - 支援篩選（全部／舉手／未批改／已批改／有書籤）、搜尋、每行直接匯出 PDF 與複製連結
 */
export function ClassViewWorkMatrix({
  initialSubView = 'matrix',
  documents,
  pages,
  zones,
  orderedZones,
  students,
  studentPageData,
  scoreRecords,
  activePageId,
  activeZoneId,
  anonymousMode,
  onSelectPageId,
  onSelectZoneId,
  onJumpToStudentPage,
  onZoneScoreChangeForStudent,
  onClearHandForStudent,
  onExportStudentPdf,
  onOpenExportHub,
  onOpenClassExportPdf,
  onExportOfflineArchive,
  onExportLessonExcel,
  onExportInspectionPdf,
  onExportInspectionDocx,
  onCopyClassInspectLink,
  onCopyStudentPreviewLink,
  onCopyStudentWorkLink,
  studentLiveActiveMap,
  onQuickSendStamp,
  onRemoveStickerForStudent,
}: ClassViewWorkMatrixProps) {
  const [subView, setSubView] = useState<ClassGradingViewMode>(initialSubView);
  const mode = subView;
  const [filter, setFilter] = useState<StudentFilterKind>('all');
  const [sortBy, setSortBy] = useState<StudentSortKind>('key');
  const [query, setQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showSchemeInQuestionMode, setShowSchemeInQuestionMode] = useState(false);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [isCompareOpen, setIsCompareOpen] = useState(false);
  const [quickStamps, setQuickStamps] = useState<QuickMatrixStamp[]>(loadQuickMatrixStamps);
  const [showQuickStampsOnThumbs, setShowQuickStampsOnThumbs] =
    useState<boolean>(loadShowQuickStamps);
  const [isStampEditorOpen, setIsStampEditorOpen] = useState(false);

  const toggleShowQuickStampsOnThumbs = (checked: boolean) => {
    setShowQuickStampsOnThumbs(checked);
    try {
      window.localStorage.setItem(SHOW_QUICK_STAMPS_STORAGE_KEY, checked ? '1' : '0');
    } catch {
      // 忽略
    }
  };
  const [isExportMenuOpen, setIsExportMenuOpen] = useState(false);
  const [newStampLabel, setNewStampLabel] = useState('');
  const [newStampTone, setNewStampTone] = useState<'blue' | 'brick' | 'sage'>('blue');
  const [zoomIndex, setZoomIndex] = useState<number>(loadOverviewZoomIndex);
  const [bookmarkPeekKey, setBookmarkPeekKey] = useState<string | null>(null);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const stampMenuRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const suppressClickKeyRef = useRef<string | null>(null);
  const overviewSwipeRef = useRef<{ x: number; y: number; t: number } | null>(null);

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearLongPressTimer();
  }, []);

  useEffect(() => {
    if (!bookmarkPeekKey) return;
    const closeOnEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBookmarkPeekKey(null);
    };
    window.addEventListener('keydown', closeOnEsc);
    return () => window.removeEventListener('keydown', closeOnEsc);
  }, [bookmarkPeekKey]);

  const startThumbLongPress = (cellKey: string) => {
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      suppressClickKeyRef.current = cellKey;
      setBookmarkPeekKey(cellKey);
    }, 360);
  };

  const handleThumbClick = (cellKey: string, onJump: () => void) => {
    if (suppressClickKeyRef.current === cellKey) {
      suppressClickKeyRef.current = null;
      return;
    }
    if (bookmarkPeekKey) {
      setBookmarkPeekKey(null);
      return;
    }
    onJump();
  };

  const overviewZoom = OVERVIEW_ZOOM_LEVELS[zoomIndex] ?? 1;
  const isHighResOverview = overviewZoom >= 1.35;
  const matrixThumbWidthPx = Math.round(160 * overviewZoom); // 120 / 160 / 216 / 280
  const matrixCellWidthPx = matrixThumbWidthPx + 24;
  const byPageCardMinPx = Math.round(270 * overviewZoom); // 203 / 270 / 365 / 473
  const byQuestionCardMinPx = Math.round(330 * overviewZoom); // 248 / 330 / 446 / 578

  const updateZoomIndex = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(OVERVIEW_ZOOM_LEVELS.length - 1, nextIdx));
    setZoomIndex(clamped);
    try {
      window.localStorage.setItem(OVERVIEW_ZOOM_STORAGE_KEY, String(clamped));
    } catch {
      // 忽略
    }
  };

  useEffect(() => {
    if (!isExportMenuOpen && !isStampEditorOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (isExportMenuOpen && exportMenuRef.current && target && !exportMenuRef.current.contains(target)) {
        setIsExportMenuOpen(false);
      }
      if (isStampEditorOpen && stampMenuRef.current && target && !stampMenuRef.current.contains(target)) {
        setIsStampEditorOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [isExportMenuOpen, isStampEditorOpen]);

  const handleAddQuickStamp = () => {
    const label = newStampLabel.trim();
    if (!label) return;
    const next: QuickMatrixStamp[] = [
      ...quickStamps,
      { id: `qs_${Date.now()}`, label, tone: newStampTone },
    ];
    setQuickStamps(next);
    saveQuickMatrixStamps(next);
    setNewStampLabel('');
  };

  const handleRemoveQuickStamp = (id: string) => {
    const next = quickStamps.filter((s) => s.id !== id);
    setQuickStamps(next);
    saveQuickMatrixStamps(next);
  };

  const toggleCompareStudent = (stuId: string) => {
    setCompareIds((prev) => {
      if (prev.includes(stuId)) return prev.filter((id) => id !== stuId);
      // 最多同時勾選 6 位同學並排講評（2–6 格自動排版）
      if (prev.length >= 6) return [...prev.slice(1), stuId];
      return [...prev, stuId];
    });
  };

  const compareStudentList = useMemo(() => {
    if (compareIds.length < 2) return [];
    return compareIds
      .map((id) => students.find((s) => s.id === id))
      .filter((s): s is StudentDoc => Boolean(s));
  }, [compareIds, students]);

  /** 計算學生實時作答活躍度：'active'（90秒內動筆）| 'idle'（已動筆但逾3分鐘停筆）| 'none' */
  const getStudentActivityState = (stu: StudentDoc): 'active' | 'idle' | 'none' => {
    const stuPages = studentPageData.filter((pd) => pd.studentDocId === stu.id);
    const hasAnyWork = stuPages.some(
      (pd) =>
        pd.studentStrokes.length > 0 ||
        pd.studentTexts.length > 0 ||
        (pd.correctionStrokes?.length ?? 0) > 0 ||
        (pd.correctionTexts?.length ?? 0) > 0,
    );
    if (!hasAnyWork) return 'none';
    const liveTs = studentLiveActiveMap?.[stu.id] ?? 0;
    const dbTs = stuPages.reduce((max, pd) => {
      const t = pd.updatedAt ? Date.parse(pd.updatedAt) : 0;
      return Number.isFinite(t) && t > max ? t : max;
    }, 0);
    const lastTs = Math.max(liveTs, dbTs);
    if (!lastTs) return 'none';
    const diff = Date.now() - lastTs;
    if (diff <= 90_000) return 'active';
    if (diff >= 180_000) return 'idle';
    return 'none';
  };

  // 依文件次序排列文件清單；若功課包含多份文件，總覽分開逐份檢視
  const sortedDocs = useMemo(
    () => documents.slice().sort((a, b) => a.sortOrder - b.sortOrder),
    [documents],
  );
  const [selectedDocId, setSelectedDocId] = useState<string | null>(() => sortedDocs[0]?.id ?? null);

  useEffect(() => {
    if (sortedDocs.length === 0) {
      setSelectedDocId(null);
      return;
    }
    if (!selectedDocId || !sortedDocs.some((d) => d.id === selectedDocId)) {
      setSelectedDocId(sortedDocs[0].id);
    }
  }, [sortedDocs, selectedDocId]);

  const activeDocIdInOverview =
    selectedDocId && sortedDocs.some((d) => d.id === selectedDocId)
      ? selectedDocId
      : (sortedDocs[0]?.id ?? null);

  // 僅顯示目前所選文件的頁面（兩份以上文件獨立分開，不混在一起）
  const orderedPages = useMemo(() => {
    const filteredPages = activeDocIdInOverview
      ? pages.filter((p) => p.documentId === activeDocIdInOverview)
      : pages;
    const sorted = filteredPages.slice().sort((a, b) => a.sortOrder - b.sortOrder);
    return sorted.map((p, idx) => ({
      page: p,
      label: `第 ${idx + 1} 頁`,
      shortLabel: `P${idx + 1}`,
    }));
  }, [pages, activeDocIdInOverview]);

  // 僅顯示目前所選文件的題目（按題總覽同樣按文件分開）
  const visibleOrderedZones = useMemo(() => {
    if (!activeDocIdInOverview) return orderedZones;
    const docPageIds = new Set(orderedPages.map((entry) => entry.page.id));
    return orderedZones.filter((z) => docPageIds.has(z.pageId));
  }, [orderedZones, orderedPages, activeDocIdInOverview]);

  // 快速索引：studentDocId:pageId -> StudentPageData
  const pageDataMap = useMemo(() => {
    const map = new Map<string, StudentPageData>();
    for (const pd of studentPageData) {
      map.set(`${pd.studentDocId}:${pd.pageId}`, pd);
    }
    return map;
  }, [studentPageData]);

  // 每位學生的總分、各題分數與書籤狀態
  const studentMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        totalScore: number | null;
        maxScore: number;
        zoneScoreMap: Map<string, number | null>;
        hasBookmark: boolean;
        bookmarkLabels: string[];
        hasGradedAny: boolean;
      }
    >();

    for (const stu of students) {
      const stuPageData = studentPageData.filter((pd) => pd.studentDocId === stu.id);
      const stuScores = scoreRecords.filter((r) => r.studentDocId === stu.id);
      const summary = calculateStudentLessonScore({
        student: stu,
        documents,
        pages,
        zones,
        pageDataList: stuPageData,
        scoreRecords: stuScores,
      });
      const zMap = new Map<string, number | null>();
      let hasGradedAny = summary.totalScore !== null;
      for (const ds of summary.documentSummaries) {
        for (const zs of ds.zoneScores) {
          zMap.set(zs.zone.id, zs.score);
          if (zs.score !== null) hasGradedAny = true;
        }
      }
      const bookmarkLabels = Array.from(
        new Set(
          stuPageData.flatMap((pd) =>
            pd.stickers.filter((st) => st.category === 'tag').map((st) => st.label),
          ),
        ),
      );
      const hasBookmark = bookmarkLabels.length > 0;
      if (!hasGradedAny) {
        hasGradedAny = stuPageData.some(
          (pd) =>
            pd.feedbackStrokes.length > 0 ||
            pd.feedbackTexts.length > 0 ||
            pd.stickers.length > 0,
        );
      }
      map.set(stu.id, {
        totalScore: summary.totalScore,
        maxScore: summary.maxScore,
        zoneScoreMap: zMap,
        hasBookmark,
        bookmarkLabels,
        hasGradedAny,
      });
    }
    return map;
  }, [students, documents, pages, zones, studentPageData, scoreRecords]);

  const matrixScrollRef = useRef<HTMLDivElement | null>(null);

  const scrollMatrixHorizontally = (deltaPx: number) => {
    matrixScrollRef.current?.scrollBy({ left: deltaPx, behavior: 'smooth' });
  };

  // 每位學生在目前顯示頁集合中真正可見的頁碼（自動隱藏無批註的空白擴充頁）
  const visiblePageIdsByStudent = useMemo(() => {
    const rawPages = orderedPages.map((item) => item.page);
    const map = new Map<string, Set<string>>();
    for (const stu of students) {
      const stuPd = studentPageData.filter((pd) => pd.studentDocId === stu.id);
      const visible = filterVisibleStudentPages(rawPages, stuPd);
      map.set(stu.id, new Set(visible.map((p) => p.id)));
    }
    return map;
  }, [orderedPages, students, studentPageData]);

  // 篩選與排序後的學生列表
  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = students.filter((stu) => {
      if (q) {
        const hay = `${stu.studentNo ?? ''} ${stu.displayName} ${stu.studentKey}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const meta = studentMetaMap.get(stu.id);
      if (filter === 'need_help') return stu.needHelp;
      if (filter === 'graded') return Boolean(meta?.hasGradedAny);
      if (filter === 'ungraded') return !meta?.hasGradedAny;
      if (filter === 'bookmarked') return Boolean(meta?.hasBookmark);
      return true;
    });

    return list.slice().sort((a, b) => {
      if (sortBy === 'score_desc') {
        const sa = studentMetaMap.get(a.id)?.totalScore ?? -1;
        const sb = studentMetaMap.get(b.id)?.totalScore ?? -1;
        if (sa !== sb) return sb - sa;
      } else if (sortBy === 'updated_desc') {
        if (a.updatedAt !== b.updatedAt) return b.updatedAt.localeCompare(a.updatedAt);
      }
      return a.studentKey.localeCompare(b.studentKey, 'zh-Hant');
    });
  }, [students, query, filter, sortBy, studentMetaMap]);

  // 每頁的全班作答率／平均得分率（顯示於矩陣表頭色條）
  const pageStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { workedCount: number; avgRatio: number | null; pageMax: number }
    >();
    const totalStudents = Math.max(1, students.length);
    for (const { page } of orderedPages) {
      const pZones = zones.filter((z) => z.pageId === page.id);
      const pageMax = pZones.reduce((acc, z) => acc + z.maxScore, 0);
      let workedCount = 0;
      let ratioSum = 0;
      let ratioCount = 0;

      for (const stu of students) {
        const pd = pageDataMap.get(`${stu.id}:${page.id}`);
        if (
          pd &&
          (pd.studentStrokes.length > 0 ||
            pd.studentTexts.length > 0 ||
            (pd.correctionStrokes?.length ?? 0) > 0 ||
            (pd.correctionTexts?.length ?? 0) > 0)
        ) {
          workedCount += 1;
        }
        if (pageMax > 0) {
          const meta = studentMetaMap.get(stu.id);
          let earned = 0;
          let scoredAny = false;
          for (const z of pZones) {
            const sc = meta?.zoneScoreMap.get(z.id) ?? null;
            if (sc !== null) {
              earned += sc;
              scoredAny = true;
            }
          }
          if (scoredAny) {
            ratioSum += Math.min(1, earned / pageMax);
            ratioCount += 1;
          }
        }
      }

      map.set(page.id, {
        workedCount,
        avgRatio: ratioCount > 0 ? ratioSum / ratioCount : workedCount / totalStudents,
        pageMax,
      });
    }
    return map;
  }, [orderedPages, zones, students, pageDataMap, studentMetaMap]);

  const needHelpCount = useMemo(
    () => students.filter((s) => s.needHelp).length,
    [students],
  );

  const selectedPageEntry =
    orderedPages.find((item) => item.page.id === activePageId) ?? orderedPages[0] ?? null;

  const selectedZone =
    visibleOrderedZones.find((z) => z.id === activeZoneId) ?? visibleOrderedZones[0] ?? null;
  const selectedZonePage = selectedZone
    ? pages.find((p) => p.id === selectedZone.pageId) ?? null
    : null;

  const stepOverviewPage = (delta: -1 | 1) => {
    if (orderedPages.length === 0) return;
    const currIdx = orderedPages.findIndex((item) => item.page.id === selectedPageEntry?.page.id);
    const baseIdx = currIdx < 0 ? 0 : currIdx;
    const nextIdx = Math.max(0, Math.min(orderedPages.length - 1, baseIdx + delta));
    if (nextIdx !== currIdx && orderedPages[nextIdx]) {
      onSelectPageId(orderedPages[nextIdx].page.id);
    }
  };

  const stepOverviewZone = (delta: -1 | 1) => {
    if (visibleOrderedZones.length === 0) return;
    const currIdx = visibleOrderedZones.findIndex((z) => z.id === selectedZone?.id);
    const baseIdx = currIdx < 0 ? 0 : currIdx;
    const nextIdx = Math.max(0, Math.min(visibleOrderedZones.length - 1, baseIdx + delta));
    if (nextIdx !== currIdx && visibleOrderedZones[nextIdx]) {
      onSelectZoneId(visibleOrderedZones[nextIdx].id);
    }
  };

  // 按頁總覽／按題總覽鍵盤 ← / → 切換頁面或題目
  useEffect(() => {
    if (mode !== 'by_page' && mode !== 'by_question') return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isCompareOpen || isStampEditorOpen || isExportMenuOpen) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (mode === 'by_page') stepOverviewPage(-1);
        else stepOverviewZone(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (mode === 'by_page') stepOverviewPage(1);
        else stepOverviewZone(1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    mode,
    orderedPages,
    visibleOrderedZones,
    selectedPageEntry?.page.id,
    selectedZone?.id,
    isCompareOpen,
    isStampEditorOpen,
    isExportMenuOpen,
  ]);

  const handleCopy = (stu: StudentDoc, kind: 'preview' | 'work') => {
    if (kind === 'work') onCopyStudentWorkLink?.(stu);
    else onCopyStudentPreviewLink(stu);
    const key = `${stu.id}:${kind}`;
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1500);
  };

  const formatName = (stu: StudentDoc, idx: number) =>
    anonymousMode ? `匿名學生 #${idx + 1}` : formatCleanStudentLabel(stu);

  const quickScoreOptions = useMemo(() => {
    if (!selectedZone) return [];
    const max = selectedZone.maxScore;
    if (max <= 0 || max > 12 || !Number.isInteger(max)) return [];
    const arr: number[] = [];
    for (let i = 0; i <= max; i++) arr.push(i);
    return arr;
  }, [selectedZone]);

  const renderBookmarkPeek = (studentId: string, pageId: string) => {
    const cellKey = `${studentId}:${pageId}`;
    if (bookmarkPeekKey !== cellKey) return null;
    const pd = pageDataMap.get(cellKey);
    const pageTags = (pd?.stickers ?? []).filter((st) => st.category === 'tag');
    const otherPageTags = orderedPages.flatMap((entry) => {
      if (entry.page.id === pageId) return [];
      const opd = pageDataMap.get(`${studentId}:${entry.page.id}`);
      const tags = (opd?.stickers ?? []).filter((st) => st.category === 'tag');
      return tags.map((st) => ({ pageLabel: entry.shortLabel, sticker: st }));
    });
    return (
      <div
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        className="absolute top-1.5 right-1.5 left-1.5 z-30 rounded-xl border border-[#DCDCD5] bg-white/95 p-2 shadow-lg backdrop-blur-xs"
      >
        <div className="mb-1.5 flex items-center justify-between gap-1 text-[10px] font-extrabold text-[#4A4D4A]">
          <span className="inline-flex items-center gap-1">
            <Bookmark className="h-3 w-3 text-[#537B9C]" />
            此頁書籤
          </span>
          <button
            type="button"
            onClick={() => setBookmarkPeekKey(null)}
            title="關閉書籤預覽"
            className="rounded p-0.5 text-[#6E6259] hover:bg-[#F4F3EF]"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
        {pageTags.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {pageTags.map((st) => {
              const def = getStickerDefinition(st.presetId);
              return (
                <span
                  key={st.id}
                  style={{
                    color: def?.color ?? '#355570',
                    backgroundColor: def?.bg ?? '#EEF3F7',
                    borderColor: def?.border ?? '#CAD8E4',
                  }}
                  className="inline-flex items-center gap-1 rounded-[6px] border px-1.5 py-0.5 text-[11px] font-extrabold"
                >
                  {st.label}
                  {onRemoveStickerForStudent && (
                    <button
                      type="button"
                      onClick={() => onRemoveStickerForStudent(studentId, pageId, st.id)}
                      title="移除此書籤"
                      className="opacity-70 hover:opacity-100"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  )}
                </span>
              );
            })}
          </div>
        ) : (
          <div className="text-[11px] font-semibold text-[#8C7A6B]">本頁暫無書籤</div>
        )}
        {otherPageTags.length > 0 && (
          <div className="mt-1.5 border-t border-[#E6E5DF] pt-1 text-[10px] text-[#6E6259]">
            <span className="font-bold">其他頁：</span>
            {otherPageTags.map((item, i) => (
              <span key={`${item.sticker.id}-${i}`} className="mr-1.5 inline-block font-semibold">
                {item.pageLabel} {item.sticker.label}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F3F2EE]">
      {/* 頂部篩選、搜尋與子模式切換列 */}
      <div className="shrink-0 border-b border-[#E6E5DF] bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* 左：總覽視角切換（學生×頁矩陣／按頁總覽／按題總覽）＋ 篩選膠囊 */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-[#E6E5DF] bg-[#F3F2EE] p-0.5 text-xs font-extrabold">
              {(
                [
                  { id: 'matrix', label: '學生×頁矩陣' },
                  { id: 'by_page', label: '按頁總覽' },
                  { id: 'by_question', label: '按題總覽' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubView(tab.id)}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    subView === tab.id
                      ? 'bg-white text-[#1C1917] shadow-2xs'
                      : 'text-[#6E6259] hover:text-[#1C1917]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `全班 (${students.length})` },
                { id: 'need_help', label: `✋ 求助 (${needHelpCount})` },
                { id: 'ungraded', label: '未批改' },
                { id: 'graded', label: '已批改' },
                { id: 'bookmarked', label: '有書籤' },
              ] as const
            ).map((chip) => {
              const active = filter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
                    active
                      ? chip.id === 'need_help'
                        ? 'bg-amber-500 text-white shadow-2xs'
                        : 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                      : 'border border-[#E7DFD1] bg-white text-[#57534E] hover:bg-[#F1E8D8]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
            </div>
          </div>

          {/* 右：搜尋、排序、總覽縮放、快捷印章與匯出／查簿選單 */}
          <div className="flex flex-wrap items-center gap-1.5">
            {!anonymousMode && (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8C7A6B]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜尋學號／姓名…"
                  className="w-36 rounded-xl border border-[#E7DFD1] bg-white py-1 pr-2.5 pl-8 text-xs font-medium text-[#1C1917] outline-none focus:border-[#537B9C] sm:w-44"
                />
              </div>
            )}
            <select
              aria-label="學生排序"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as StudentSortKind)}
              className="rounded-xl border border-[#E7DFD1] bg-white px-2 py-1 text-xs font-bold text-[#44403C] outline-none"
            >
              <option value="key">學號順序</option>
              <option value="score_desc">總分由高至低</option>
              <option value="updated_desc">最近作答</option>
            </select>

            {/* 三種總覽共用：縮圖放大／縮細控制 */}
            {mode === 'matrix' && orderedPages.length > 3 && (
              <div
                className="inline-flex items-center overflow-hidden rounded-[8px] border border-[#DCDCD5] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
                title="左右捲動檢視更多頁數"
              >
                <button
                  type="button"
                  onClick={() => scrollMatrixHorizontally(-Math.max(360, matrixCellWidthPx * 2))}
                  title="向左捲動頁數"
                  className="inline-flex h-7 items-center gap-0.5 px-2 text-[11px] font-bold text-[#4A4D4A] transition hover:bg-[#F4F3EF]"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">前頁</span>
                </button>
                <button
                  type="button"
                  onClick={() => scrollMatrixHorizontally(Math.max(360, matrixCellWidthPx * 2))}
                  title="向右捲動檢視後面頁數"
                  className="inline-flex h-7 items-center gap-0.5 border-l border-[#E6E5DF] px-2 text-[11px] font-bold text-[#4A4D4A] transition hover:bg-[#F4F3EF]"
                >
                  <span className="hidden sm:inline">後頁</span>
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div
              className="inline-flex items-center overflow-hidden rounded-[8px] border border-[#DCDCD5] bg-white shadow-[0_1px_2px_rgba(0,0,0,0.04)]"
              title="調整三種總覽模式的卷面縮圖大小"
            >
              <button
                type="button"
                disabled={zoomIndex <= 0}
                onClick={() => updateZoomIndex(zoomIndex - 1)}
                title="縮小總覽縮圖"
                className="inline-flex h-7 w-7 items-center justify-center text-[#4A4D4A] transition hover:bg-[#F4F3EF] disabled:opacity-35"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => updateZoomIndex(1)}
                title="重設為標準大小 (100%)"
                className="border-x border-[#E6E5DF] px-1.5 text-[11px] font-extrabold tabular-nums text-[#2F3330] transition hover:bg-[#F4F3EF]"
              >
                {Math.round(overviewZoom * 100)}%
              </button>
              <button
                type="button"
                disabled={zoomIndex >= OVERVIEW_ZOOM_LEVELS.length - 1}
                onClick={() => updateZoomIndex(zoomIndex + 1)}
                title="放大總覽縮圖（放大後自動切換高解析度顯示）"
                className="inline-flex h-7 w-7 items-center justify-center text-[#4A4D4A] transition hover:bg-[#F4F3EF] disabled:opacity-35"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>

            {onQuickSendStamp && (
              <div ref={stampMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsExportMenuOpen(false);
                    setIsStampEditorOpen((v) => !v);
                  }}
                  title="開關與自訂快捷回饋印章（勾選顯示才會於總覽縮圖呈現印章）"
                  className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition ${
                    showQuickStampsOnThumbs
                      ? 'border-[#537B9C] bg-[#EEF3F7] text-[#355570]'
                      : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:border-[#BDBDB4] hover:bg-[#F7F7F4]'
                  }`}
                >
                  <Settings2 className="h-3.5 w-3.5 text-[#537B9C]" />
                  <span>快捷印章</span>
                </button>
                {isStampEditorOpen && (
                  <div className="absolute top-full right-0 z-50 mt-1.5 w-64 rounded-xl border border-[#E6E5DF] bg-white p-3 shadow-xl">
                    <div className="mb-2 flex items-center justify-between text-xs font-bold text-[#272A27]">
                      <span>快捷回饋印章</span>
                      <button
                        type="button"
                        onClick={() => setIsStampEditorOpen(false)}
                        className="rounded p-0.5 text-[#4A4D4A] hover:bg-[#F4F3EF]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <label className="mb-2.5 flex cursor-pointer items-center gap-2 rounded-lg border border-[#E6E5DF] bg-[#F8F9F7] px-2.5 py-1.5 text-xs font-bold text-[#2F3330]">
                      <input
                        type="checkbox"
                        checked={showQuickStampsOnThumbs}
                        onChange={(e) => toggleShowQuickStampsOnThumbs(e.target.checked)}
                        className="h-3.5 w-3.5 cursor-pointer rounded accent-[#537B9C]"
                      />
                      <span>於總覽縮圖顯示印章與快捷掣</span>
                    </label>
                    <div className="mb-2.5 flex flex-wrap gap-1.5">
                      {quickStamps.map((st) => (
                        <span
                          key={st.id}
                          className={`inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11px] font-bold ${
                            st.tone === 'brick'
                              ? 'border-[#E6C5BE] bg-[#FCF6F5] text-[#B55647]'
                              : st.tone === 'sage'
                                ? 'border-[#CFDCD4] bg-[#EDF3EF] text-[#4A6B57]'
                                : 'border-[#CAD8E4] bg-[#EEF3F7] text-[#355570]'
                          }`}
                        >
                          {st.label}
                          <button
                            type="button"
                            onClick={() => handleRemoveQuickStamp(st.id)}
                            title="刪除此印章"
                            className="opacity-65 hover:opacity-100"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={newStampLabel}
                        onChange={(e) => setNewStampLabel(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleAddQuickStamp();
                          }
                        }}
                        placeholder="新增印章（如：欠例子）"
                        className="min-w-0 flex-1 rounded-[6px] border border-[#DCDCD5] px-2 py-1 text-xs outline-none focus:border-[#537B9C]"
                      />
                      <select
                        aria-label="印章色系"
                        value={newStampTone}
                        onChange={(e) =>
                          setNewStampTone(e.target.value as 'blue' | 'brick' | 'sage')
                        }
                        className="rounded-[6px] border border-[#DCDCD5] bg-white px-1 py-1 text-[11px] font-bold outline-none"
                      >
                        <option value="blue">藍</option>
                        <option value="brick">紅</option>
                        <option value="sage">綠</option>
                      </select>
                      <button
                        type="button"
                        onClick={handleAddQuickStamp}
                        className="rounded-[6px] bg-[#537B9C] p-1.5 text-white hover:bg-[#456987]"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {compareIds.length > 0 && (
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  disabled={compareIds.length < 2}
                  onClick={() => setIsCompareOpen(true)}
                  title="勾選 2–6 位學生即可開啟課堂匿名並排對比講評（AirPlay 適用）"
                  className="inline-flex items-center gap-1 rounded-[8px] border border-[#C2D4E3] bg-[#EBF2F7] px-2.5 py-1 text-xs font-bold text-[#355570] shadow-2xs transition hover:border-[#A9C2D6] hover:bg-[#DFEAF2] disabled:opacity-50"
                >
                  <Columns2 className="h-3.5 w-3.5" />
                  <span>
                    {compareIds.length >= 2
                      ? `匿名並排講評 (${compareIds.length}/6)`
                      : `再選 1 位並排 (1/6)`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCompareIds([])}
                  title="清除已勾選學生"
                  className="rounded-[7px] border border-[#DCDCD5] bg-white p-1 text-[#4A4D4A] hover:bg-[#F4F3EF]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* 匯出／查簿統一彈窗按鈕（點擊開啟與首頁一致的匯出與離線封存彈窗） */}
            {(onOpenExportHub ||
              onOpenClassExportPdf ||
              onExportOfflineArchive ||
              onExportLessonExcel ||
              onCopyClassInspectLink ||
              onExportInspectionPdf ||
              onExportInspectionDocx) && (
              <div ref={exportMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => {
                    setIsStampEditorOpen(false);
                    if (onOpenExportHub) {
                      onOpenExportHub();
                    } else {
                      setIsExportMenuOpen((v) => !v);
                    }
                  }}
                  aria-expanded={onOpenExportHub ? undefined : isExportMenuOpen}
                  className="inline-flex items-center gap-1 rounded-[8px] bg-[#537B9C] px-2.5 py-1 text-xs font-bold text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition hover:bg-[#456987]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>匯出／查簿</span>
                </button>
                {isExportMenuOpen && (
                  <div className="absolute top-full right-0 z-50 mt-1.5 w-60 overflow-hidden rounded-xl border border-[#E6E5DF] bg-white p-1.5 shadow-xl">
                    {onOpenClassExportPdf && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsExportMenuOpen(false);
                          onOpenClassExportPdf();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#EEF3F7]"
                      >
                        <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#6C7278]" />
                        <div>
                          <div className="text-xs font-extrabold text-[#272A27]">匯出全班批改 PDF</div>
                          <div className="text-[10px] text-[#6E6259]">合併單檔或 ZIP 每人獨立一份</div>
                        </div>
                      </button>
                    )}
                    {onExportOfflineArchive && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsExportMenuOpen(false);
                          onExportOfflineArchive();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#EDF3EF]"
                      >
                        <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#4A6B57]" />
                        <div>
                          <div className="text-xs font-extrabold text-[#272A27]">下載離線封存包（ZIP）</div>
                          <div className="text-[10px] text-[#6E6259]">
                            含全班 PDF＋語音檔＋免上網總覽頁
                          </div>
                        </div>
                      </button>
                    )}
                    {onExportLessonExcel && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsExportMenuOpen(false);
                          onExportLessonExcel();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#EEF3F7]"
                      >
                        <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-[#537B9C]" />
                        <div>
                          <div className="text-xs font-extrabold text-[#272A27]">匯出 Excel 成績表</div>
                          <div className="text-[10px] text-[#6E6259]">含每題分數、總分與唯讀連結</div>
                        </div>
                      </button>
                    )}
                    {onCopyClassInspectLink && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsExportMenuOpen(false);
                          onCopyClassInspectLink();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#F4F3EF]"
                      >
                        <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-[#537B9C]" />
                        <div>
                          <div className="text-xs font-extrabold text-[#272A27]">複製全班查簿連結</div>
                          <div className="text-[10px] text-[#6E6259]">科主任免登入一條連結翻閱全班</div>
                        </div>
                      </button>
                    )}
                    {onExportInspectionPdf && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsExportMenuOpen(false);
                          onExportInspectionPdf();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#F4F3EF]"
                      >
                        <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#B55647]" />
                        <div>
                          <div className="text-xs font-extrabold text-[#272A27]">下載查簿 PDF 清單</div>
                          <div className="text-[10px] text-[#6E6259]">含全班可點擊唯讀超連結</div>
                        </div>
                      </button>
                    )}
                    {onExportInspectionDocx && (
                      <button
                        type="button"
                        onClick={() => {
                          setIsExportMenuOpen(false);
                          onExportInspectionDocx();
                        }}
                        className="flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left transition hover:bg-[#F4F3EF]"
                      >
                        <Download className="mt-0.5 h-4 w-4 shrink-0 text-[#537B9C]" />
                        <div>
                          <div className="text-xs font-extrabold text-[#272A27]">下載查簿 Word 清單</div>
                          <div className="text-[10px] text-[#6E6259]">Word (.docx) 可點擊超連結</div>
                        </div>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* 多份文件獨立分頁（兩份以上課業分開總覽，不混在一起） */}
        {sortedDocs.length > 1 && (
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto border-t border-[#F0EFEA] pt-2">
            <span className="shrink-0 text-[11px] font-bold text-[#8C7A6B]">切換文件：</span>
            {sortedDocs.map((doc) => {
              const active = doc.id === activeDocIdInOverview;
              const docPageCount = pages.filter((p) => p.documentId === doc.id).length;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => {
                    setSelectedDocId(doc.id);
                    const firstPage = pages
                      .filter((p) => p.documentId === doc.id)
                      .sort((a, b) => a.sortOrder - b.sortOrder)[0];
                    if (firstPage) onSelectPageId(firstPage.id);
                  }}
                  className={`shrink-0 rounded-xl px-3 py-1 text-xs font-extrabold transition ${
                    active
                      ? 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                      : 'border border-[#E7DFD1] bg-white text-[#44403C] hover:bg-[#EFE7DA]'
                  }`}
                >
                  {doc.title}（{docPageCount} 頁）
                </button>
              );
            })}
          </div>
        )}

        {/* 全班逐頁：頁碼選擇列 */}
        {mode === 'by_page' && orderedPages.length > 0 && (
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pt-1">
            <span className="shrink-0 text-[11px] font-bold text-[#8C7A6B]">選擇頁面（← / →）：</span>
            <button
              type="button"
              onClick={() => stepOverviewPage(-1)}
              disabled={orderedPages.findIndex((i) => i.page.id === selectedPageEntry?.page.id) <= 0}
              title="上一頁（鍵盤 ←）"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#DCDCD5] bg-white text-[#4A4D4A] transition hover:bg-[#F4F3EF] disabled:opacity-35"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => stepOverviewPage(1)}
              disabled={
                orderedPages.findIndex((i) => i.page.id === selectedPageEntry?.page.id) >=
                orderedPages.length - 1
              }
              title="下一頁（鍵盤 →）"
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#DCDCD5] bg-white text-[#4A4D4A] transition hover:bg-[#F4F3EF] disabled:opacity-35"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            {orderedPages.map((entry) => {
              const active = selectedPageEntry?.page.id === entry.page.id;
              return (
                <button
                  key={entry.page.id}
                  type="button"
                  onClick={() => onSelectPageId(entry.page.id)}
                  className={`shrink-0 rounded-xl px-3 py-1 text-xs font-extrabold transition ${
                    active
                      ? 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                      : 'border border-[#E7DFD1] bg-white text-[#44403C] hover:bg-[#EFE7DA]'
                  }`}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>
        )}

        {/* 全班逐題：題目選擇列 ＋ 評分標準展開掣 */}
        {mode === 'by_question' && visibleOrderedZones.length > 0 && (
          <div className="mt-2 space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-[#8C7A6B]">選擇題目（← / →）：</span>
                <button
                  type="button"
                  onClick={() => stepOverviewZone(-1)}
                  disabled={visibleOrderedZones.findIndex((z) => z.id === selectedZone?.id) <= 0}
                  title="上一題（鍵盤 ←）"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#DCDCD5] bg-white text-[#4A4D4A] transition hover:bg-[#F4F3EF] disabled:opacity-35"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => stepOverviewZone(1)}
                  disabled={
                    visibleOrderedZones.findIndex((z) => z.id === selectedZone?.id) >=
                    visibleOrderedZones.length - 1
                  }
                  title="下一題（鍵盤 →）"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-[#DCDCD5] bg-white text-[#4A4D4A] transition hover:bg-[#F4F3EF] disabled:opacity-35"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                {visibleOrderedZones.map((z) => {
                  const active = selectedZone?.id === z.id;
                  return (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => onSelectZoneId(z.id)}
                      className={`rounded-xl px-3 py-1 text-xs font-extrabold transition ${
                        active
                          ? 'border border-[#E3C1BA] bg-[#FAF0EE] text-[#9E493B]'
                          : 'border border-[#E7DFD1] bg-white text-[#44403C] hover:bg-[#EFE7DA]'
                      }`}
                    >
                      {z.label}（{z.maxScore}分）
                    </button>
                  );
                })}
              </div>
              {selectedZone?.markingScheme?.text?.trim() && (
                <button
                  type="button"
                  onClick={() => setShowSchemeInQuestionMode((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold transition ${
                    showSchemeInQuestionMode
                      ? 'bg-[#9A5B13] text-white'
                      : 'border border-[#F3D299] bg-[#FEF6E7] text-[#9A5B13] hover:bg-[#FCECC8]'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  {showSchemeInQuestionMode ? '收起評分標準' : '對照評分標準'}
                </button>
              )}
            </div>
            {showSchemeInQuestionMode && selectedZone?.markingScheme?.text?.trim() && (
              <div className="max-h-44 overflow-y-auto rounded-2xl border border-[#F3D299] bg-white p-3 text-xs shadow-2xs">
                <MarkdownRenderer content={selectedZone.markingScheme.text} />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 主內容區（按頁總覽／按題總覽支援 iPad 單指左右撥動切頁／切題；矩陣模式單一捲動容器讓橫向拉巴常駐視窗底部） */}
      <div
        ref={matrixScrollRef}
        onTouchStart={(e) => {
          if ((mode !== 'by_page' && mode !== 'by_question') || e.touches.length !== 1) {
            overviewSwipeRef.current = null;
            return;
          }
          const t = e.touches[0];
          overviewSwipeRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
        }}
        onTouchMove={(e) => {
          if (e.touches.length > 1) overviewSwipeRef.current = null;
        }}
        onTouchEnd={(e) => {
          const start = overviewSwipeRef.current;
          overviewSwipeRef.current = null;
          if (!start || e.changedTouches.length !== 1) return;
          if (Date.now() - start.t > 500) return;
          const end = e.changedTouches[0];
          const dx = end.clientX - start.x;
          const dy = end.clientY - start.y;
          if (Math.abs(dx) >= 72 && Math.abs(dx) > Math.abs(dy) * 1.75) {
            const delta: -1 | 1 = dx < 0 ? 1 : -1;
            if (mode === 'by_page') stepOverviewPage(delta);
            else if (mode === 'by_question') stepOverviewZone(delta);
          }
        }}
        onTouchCancel={() => {
          overviewSwipeRef.current = null;
        }}
        className={`min-h-0 flex-1 p-4 ${
          mode === 'matrix' ? 'overflow-x-scroll overflow-y-auto' : 'overflow-auto'
        }`}
      >
        {filteredStudents.length === 0 ? (
          <div className="mx-auto mt-12 max-w-md rounded-3xl border border-dashed border-[#D6CBB8] bg-white/80 p-8 text-center">
            <p className="text-sm font-bold text-[#1C1917]">未有符合篩選條件的學生</p>
            <p className="mt-1 text-xs text-[#8C7A6B]">可嘗試切換「全班」檢視或清除搜尋關鍵字。</p>
          </div>
        ) : mode === 'matrix' ? (
          /* ===================== 模式 A：Classkick VIEW WORK 矩陣 ===================== */
          <div className="w-max min-w-full rounded-2xl border border-[#E6E5DF] bg-white shadow-xs">
            <table className="w-max min-w-full table-fixed border-collapse text-left">
              <thead className="sticky top-0 z-20">
                <tr className="border-b border-[#E6E5DF] bg-[#F8F9F7]">
                  <th className="sticky top-0 left-0 z-30 w-56 min-w-52 max-w-60 border-r border-[#E6E5DF] bg-[#F8F9F7] px-4 py-3 text-xs font-extrabold text-[#383B38]">
                    學生名單（共 {filteredStudents.length} 位）
                  </th>
                  {orderedPages.map(({ page, shortLabel }) => {
                    const stat = pageStatsMap.get(page.id);
                    const pct = Math.round((stat?.avgRatio ?? 0) * 100);
                    const barColor =
                      pct >= 70 ? 'bg-[#6E8F7B]' : pct >= 35 ? 'bg-amber-500' : 'bg-stone-300';
                    return (
                      <th
                        key={page.id}
                        style={{ width: matrixCellWidthPx, minWidth: matrixCellWidthPx }}
                        className="border-r border-[#F0E9DC] px-3 py-2.5 text-center align-bottom"
                      >
                        <div className="text-xs font-extrabold text-[#1C1917]">{shortLabel}</div>
                        <div className="mt-1 text-[10px] font-semibold text-[#8C7A6B]">
                          已作答 {stat?.workedCount ?? 0}/{students.length}
                          {stat && stat.pageMax > 0 ? ` · ${pct}%` : ''}
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E6E5DF]">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </th>
                    );
                  })}
                  {/* 當頁數較少時補上空白彈性欄，防止學生名單欄與第一頁被撐到全螢幕闊 */}
                  <th className="w-auto bg-[#F8F9F7]" aria-hidden="true" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E9DC]">
                {filteredStudents.map((stu, idx) => {
                  const meta = studentMetaMap.get(stu.id);
                  return (
                    <tr
                      key={stu.id}
                      className={`transition hover:bg-[#FCF9F2] ${
                        stu.needHelp ? 'bg-amber-50/40' : ''
                      }`}
                    >
                      {/* 左側固定欄：學生姓名、舉手、總分與單生快捷鍵 */}
                      <td className="sticky left-0 z-10 w-56 min-w-52 max-w-60 border-r border-[#E7DFD1] bg-white px-4 py-3 align-middle">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <input
                                type="checkbox"
                                aria-label={`勾選 ${formatName(stu, idx)} 作並排講評`}
                                title="勾選 2 位同學作課堂匿名並排對比講評"
                                checked={compareIds.includes(stu.id)}
                                onChange={() => toggleCompareStudent(stu.id)}
                                className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded accent-[#537B9C]"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const firstP = orderedPages[0]?.page.id;
                                  if (firstP) onJumpToStudentPage(stu.id, firstP);
                                }}
                                className="truncate text-left text-xs font-extrabold text-[#1C1917] hover:text-[#537B9C]"
                              >
                                {formatName(stu, idx)}
                              </button>
                            </div>
                            <div className="flex shrink-0 items-center gap-1">
                              {(() => {
                                const act = getStudentActivityState(stu);
                                if (act === 'active') {
                                  return (
                                    <span
                                      title="剛落筆作答中（90 秒內活躍）"
                                      className="inline-block h-2 w-2 rounded-full bg-[#6E8F7B]"
                                    />
                                  );
                                }
                                if (act === 'idle') {
                                  return (
                                    <span
                                      title="已動筆但逾 3 分鐘未再更新（可能卡關，可適時關心）"
                                      className="inline-block h-2 w-2 rounded-full bg-amber-400"
                                    />
                                  );
                                }
                                return null;
                              })()}
                              {meta?.hasBookmark && (
                                <span
                                  title={`書籤：${meta.bookmarkLabels.join('、')}（長按縮圖可查看各頁書籤）`}
                                  className="inline-flex items-center"
                                >
                                  <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#537B9C]" />
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                                meta && meta.totalScore !== null
                                  ? 'bg-[#EDF3EF] text-[#4A6B57] ring-1 ring-[#CFDCD4]'
                                  : 'bg-stone-100 text-stone-500'
                              }`}
                            >
                              {meta && meta.totalScore !== null
                                ? `${meta.totalScore}${meta.maxScore > 0 ? ` / ${meta.maxScore}` : ' 分'}`
                                : '未評分'}
                            </span>

                            {stu.needHelp && (
                              <button
                                type="button"
                                onClick={() => onClearHandForStudent(stu.id)}
                                title="點擊消除舉手"
                                className="inline-flex items-center gap-0.5 rounded-lg bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white hover:bg-amber-600"
                              >
                                <Hand className="h-3 w-3" />
                                求助
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={() => onExportStudentPdf(stu.id)}
                              title="匯出此學生已批改 PDF"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] bg-[#FAF6EE] px-2 py-0.5 text-[10px] font-bold text-[#44403C] transition hover:bg-[#EFE7DA]"
                            >
                              <Download className="h-3 w-3" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(stu, 'preview')}
                              title="複製純預覽唯讀查簿連結（/v/…，鎖死防誤改）"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] bg-[#FAF6EE] px-2 py-0.5 text-[10px] font-bold text-[#383B38] transition hover:bg-[#F2F3F0]"
                            >
                              {copiedKey === `${stu.id}:preview` ? (
                                <>
                                  <Check className="h-3 w-3 text-[#587865]" />
                                  已複製
                                </>
                              ) : (
                                <>
                                  <Link2 className="h-3 w-3" />
                                  唯讀
                                </>
                              )}
                            </button>
                            {onCopyStudentWorkLink && (
                              <button
                                type="button"
                                onClick={() => handleCopy(stu, 'work')}
                                title="老師後備救援：複製此學生可書寫作答連結（/l/…），萬一學生登入不到可直接發給他續寫"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] bg-white px-2 py-0.5 text-[10px] font-bold text-[#9A5B13] transition hover:bg-[#FEF6E7]"
                              >
                                {copiedKey === `${stu.id}:work` ? (
                                  <>
                                    <Check className="h-3 w-3 text-[#587865]" />
                                    已複製
                                  </>
                                ) : (
                                  <>
                                    <Link2 className="h-3 w-3" />
                                    書寫連結
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 每頁即時縮圖格仔 */}
                      {orderedPages.map(({ page }) => {
                        const stuVisiblePages = visiblePageIdsByStudent.get(stu.id);
                        if (stuVisiblePages && !stuVisiblePages.has(page.id)) {
                          return (
                            <td
                              key={page.id}
                              style={{ width: matrixCellWidthPx, minWidth: matrixCellWidthPx }}
                              className="border-r border-[#F0E9DC] bg-[#FAF8F4]/40 p-2.5 text-center align-middle"
                            >
                              <span
                                className="inline-block select-none text-sm font-semibold text-[#C9C1B6]"
                                title="此學生沒有此頁"
                              >
                                —
                              </span>
                            </td>
                          );
                        }
                        const pd = pageDataMap.get(`${stu.id}:${page.id}`);
                        const hasStudentWork = Boolean(
                          pd && (pd.studentStrokes.length > 0 || pd.studentTexts.length > 0),
                        );
                        const hasCorrection = Boolean(
                          pd &&
                            ((pd.correctionStrokes?.length ?? 0) > 0 ||
                              (pd.correctionTexts?.length ?? 0) > 0),
                        );
                        const hasFeedback = Boolean(
                          pd &&
                            (pd.feedbackStrokes.length > 0 ||
                              pd.feedbackTexts.length > 0 ||
                              pd.stickers.length > 0),
                        );
                        return (
                          <td
                            key={page.id}
                            style={{ width: matrixCellWidthPx, minWidth: matrixCellWidthPx }}
                            className="border-r border-[#F0E9DC] p-2.5 align-top"
                          >
                            <div className="relative" style={{ width: matrixThumbWidthPx }}>
                              {renderBookmarkPeek(stu.id, page.id)}
                              <button
                                type="button"
                                onPointerDown={() => startThumbLongPress(`${stu.id}:${page.id}`)}
                                onPointerUp={clearLongPressTimer}
                                onPointerLeave={clearLongPressTimer}
                                onPointerCancel={clearLongPressTimer}
                                onContextMenu={(e) => {
                                  if (bookmarkPeekKey === `${stu.id}:${page.id}`) e.preventDefault();
                                }}
                                onClick={() =>
                                  handleThumbClick(`${stu.id}:${page.id}`, () =>
                                    onJumpToStudentPage(stu.id, page.id),
                                  )
                                }
                                title="點擊進入紅筆批改；長按查看此頁書籤"
                                style={{ width: matrixThumbWidthPx }}
                                className={`group block rounded-xl p-1 text-left transition hover:-translate-y-0.5 hover:shadow-md ${
                                  hasCorrection
                                    ? 'bg-[#EAF6EE] ring-1 ring-[#95CCA9]'
                                    : hasFeedback
                                      ? 'bg-[#EDF3EF] ring-1 ring-[#CFDCD4]'
                                      : hasStudentWork
                                        ? 'bg-[#FAF6EE] ring-1 ring-[#E7DFD1]'
                                        : 'bg-stone-50/70 ring-1 ring-stone-200/70 opacity-75 hover:opacity-100'
                                }`}
                              >
                                <LivePageThumbnail
                                  page={page}
                                  baseImageUrlOverride={pd?.customBaseImageUrl}
                                  studentStrokes={pd?.studentStrokes}
                                  feedbackStrokes={pd?.feedbackStrokes}
                                  correctionStrokes={pd?.correctionStrokes}
                                  stickers={showQuickStampsOnThumbs ? pd?.stickers : undefined}
                                  highRes={isHighResOverview}
                                  onRemoveSticker={
                                    onRemoveStickerForStudent
                                      ? (sid) => onRemoveStickerForStudent(stu.id, page.id, sid)
                                      : undefined
                                  }
                                />
                                <div className="mt-1 flex items-center justify-between px-1 text-[10px] font-bold">
                                  <span
                                    className={
                                      hasCorrection
                                        ? 'text-[#15803D]'
                                        : hasFeedback
                                          ? 'text-[#4A6B57]'
                                          : hasStudentWork
                                            ? 'text-[#CE8461]'
                                            : 'text-stone-400'
                                    }
                                  >
                                    {hasCorrection && hasFeedback
                                      ? '✓ 已批改 · ✎ 已改正'
                                      : hasCorrection
                                        ? '✎ 已改正'
                                        : hasFeedback
                                          ? '✓ 已批改'
                                          : hasStudentWork
                                            ? '● 作答中'
                                            : '尚未動筆'}
                                  </span>
                                  <ExternalLink className="h-3 w-3 text-stone-400 opacity-0 transition group-hover:opacity-100" />
                                </div>
                              </button>
                            </div>
                            {showQuickStampsOnThumbs && onQuickSendStamp && quickStamps.length > 0 && (
                              <div
                                style={{ width: matrixThumbWidthPx }}
                                className="mt-1 flex flex-wrap items-center gap-1 opacity-90 transition hover:opacity-100"
                              >
                                {quickStamps.map((st) => {
                                  const color =
                                    st.tone === 'brick'
                                      ? '#B55647'
                                      : st.tone === 'sage'
                                        ? '#4A6B57'
                                        : '#355570';
                                  const cls =
                                    st.tone === 'brick'
                                      ? 'border-[#E6C5BE] bg-[#FCF6F5] text-[#B55647] hover:bg-[#F7E8E5]'
                                      : st.tone === 'sage'
                                        ? 'border-[#CFDCD4] bg-[#EDF3EF] text-[#4A6B57] hover:bg-[#E2ECE6]'
                                        : 'border-[#CAD8E4] bg-[#EEF3F7] text-[#355570] hover:bg-[#E1EBF3]';
                                  return (
                                    <button
                                      key={st.id}
                                      type="button"
                                      onClick={() =>
                                        onQuickSendStamp(stu.id, page.id, st.label, color, null)
                                      }
                                      title={`免點入頁面，直接送出「${st.label}」到此頁`}
                                      className={`inline-flex flex-1 items-center justify-center truncate rounded-[6px] border px-1.5 py-0.5 text-[10px] font-bold transition ${cls}`}
                                    >
                                      {st.label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td className="w-auto" aria-hidden="true" />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : mode === 'by_page' && selectedPageEntry ? (
          /* ===================== 模式 B：全班逐頁 ===================== */
          <div
            className="grid gap-4"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${byPageCardMinPx}px), 1fr))`,
            }}
          >
            {filteredStudents.map((stu, idx) => {
              const pd = pageDataMap.get(`${stu.id}:${selectedPageEntry.page.id}`);
              const meta = studentMetaMap.get(stu.id);
              return (
                <div
                  key={stu.id}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-white p-3 shadow-2xs transition hover:shadow-md ${
                    stu.needHelp ? 'border-amber-400 ring-2 ring-amber-200' : 'border-[#E7DFD1]'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <input
                        type="checkbox"
                        aria-label={`勾選 ${formatName(stu, idx)} 作並排講評`}
                        title="勾選 2 位同學作課堂匿名並排對比講評"
                        checked={compareIds.includes(stu.id)}
                        onChange={() => toggleCompareStudent(stu.id)}
                        className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded accent-[#537B9C]"
                      />
                      <span className="truncate text-xs font-extrabold text-[#1C1917]">
                        {formatName(stu, idx)}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {stu.needHelp && (
                        <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          ✋
                        </span>
                      )}
                      <span className="rounded-md bg-[#FAF6EE] px-2 py-0.5 text-[11px] font-extrabold text-[#4A6B57] ring-1 ring-[#E7DFD1]">
                        {meta && meta.totalScore !== null
                          ? `${meta.totalScore}/${meta.maxScore}`
                          : '--'}
                      </span>
                    </div>
                  </div>
                  <div className="relative">
                    {renderBookmarkPeek(stu.id, selectedPageEntry.page.id)}
                    <button
                      type="button"
                      onPointerDown={() =>
                        startThumbLongPress(`${stu.id}:${selectedPageEntry.page.id}`)
                      }
                      onPointerUp={clearLongPressTimer}
                      onPointerLeave={clearLongPressTimer}
                      onPointerCancel={clearLongPressTimer}
                      onContextMenu={(e) => {
                        if (bookmarkPeekKey === `${stu.id}:${selectedPageEntry.page.id}`) {
                          e.preventDefault();
                        }
                      }}
                      onClick={() =>
                        handleThumbClick(`${stu.id}:${selectedPageEntry.page.id}`, () =>
                          onJumpToStudentPage(stu.id, selectedPageEntry.page.id),
                        )
                      }
                      title="點擊進入紅筆批改；長按查看此頁書籤"
                      className="block w-full text-left"
                    >
                      <LivePageThumbnail
                        page={selectedPageEntry.page}
                        baseImageUrlOverride={pd?.customBaseImageUrl}
                        studentStrokes={pd?.studentStrokes}
                        feedbackStrokes={pd?.feedbackStrokes}
                        correctionStrokes={pd?.correctionStrokes}
                        stickers={showQuickStampsOnThumbs ? pd?.stickers : undefined}
                        highRes={isHighResOverview}
                        onRemoveSticker={
                          onRemoveStickerForStudent
                            ? (sid) =>
                                onRemoveStickerForStudent(stu.id, selectedPageEntry.page.id, sid)
                            : undefined
                        }
                      />
                    </button>
                  </div>
                  {showQuickStampsOnThumbs && onQuickSendStamp && quickStamps.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {quickStamps.map((st) => {
                        const color =
                          st.tone === 'brick'
                            ? '#B55647'
                            : st.tone === 'sage'
                              ? '#4A6B57'
                              : '#355570';
                        const cls =
                          st.tone === 'brick'
                            ? 'border-[#E6C5BE] bg-[#FCF6F5] text-[#B55647] hover:bg-[#F7E8E5]'
                            : st.tone === 'sage'
                              ? 'border-[#CFDCD4] bg-[#EDF3EF] text-[#4A6B57] hover:bg-[#E2ECE6]'
                              : 'border-[#CAD8E4] bg-[#EEF3F7] text-[#355570] hover:bg-[#E1EBF3]';
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() =>
                              onQuickSendStamp(
                                stu.id,
                                selectedPageEntry.page.id,
                                st.label,
                                color,
                                null,
                              )
                            }
                            className={`inline-flex items-center justify-center rounded-[6px] border px-2 py-0.5 text-[10px] font-bold transition ${cls}`}
                          >
                            {st.label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#8C7A6B]">
                      {pd && ((pd.correctionStrokes?.length ?? 0) > 0 || (pd.correctionTexts?.length ?? 0) > 0)
                        ? `改正 ${pd.correctionStrokes?.length ?? 0} 筆${pd.studentStrokes.length > 0 ? ` · 作答 ${pd.studentStrokes.length} 筆` : ''}`
                        : pd && (pd.studentStrokes.length > 0 || pd.studentTexts.length > 0)
                          ? `筆跡 ${pd.studentStrokes.length} 筆`
                          : '尚未作答'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onJumpToStudentPage(stu.id, selectedPageEntry.page.id)}
                      className="rounded-lg border border-[#C2D4E3] bg-[#EBF2F7] px-2.5 py-1 text-[11px] font-bold text-[#355570] hover:bg-[#DFEAF2]"
                    >
                      紅筆批改 →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : mode === 'by_question' && selectedZone && selectedZonePage ? (
          /* ===================== 模式 C：全班逐題速改 ===================== */
          <div
            className="grid gap-4"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${byQuestionCardMinPx}px), 1fr))`,
            }}
          >
            {filteredStudents.map((stu, idx) => {
              const pd = pageDataMap.get(`${stu.id}:${selectedZonePage.id}`);
              const meta = studentMetaMap.get(stu.id);
              const score = meta?.zoneScoreMap.get(selectedZone.id) ?? null;
              return (
                <div
                  key={stu.id}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-white p-3.5 shadow-2xs transition hover:shadow-md ${
                    stu.needHelp ? 'border-amber-400 ring-2 ring-amber-200' : 'border-[#E7DFD1]'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <input
                        type="checkbox"
                        aria-label={`勾選 ${formatName(stu, idx)} 作並排講評`}
                        title="勾選 2 位同學作課堂匿名並排對比講評"
                        checked={compareIds.includes(stu.id)}
                        onChange={() => toggleCompareStudent(stu.id)}
                        className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded accent-[#537B9C]"
                      />
                      <span className="truncate text-sm font-extrabold text-[#1C1917]">
                        {formatName(stu, idx)}
                      </span>
                      {stu.needHelp && (
                        <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          ✋求助
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={selectedZone.maxScore > 0 ? selectedZone.maxScore * 2 : 100}
                        step={0.5}
                        value={score ?? ''}
                        placeholder="--"
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          if (raw === '') {
                            onZoneScoreChangeForStudent(stu.id, selectedZone.id, null);
                          } else {
                            const n = Number(raw);
                            if (Number.isFinite(n) && n >= 0) {
                              onZoneScoreChangeForStudent(stu.id, selectedZone.id, n);
                            }
                          }
                        }}
                        className="w-14 rounded-lg border border-[#CFDCD4] bg-[#EDF3EF] px-2 py-0.5 text-center text-xs font-extrabold text-[#4A6B57] outline-none focus:border-[#383B38]"
                      />
                      <span className="text-xs font-bold text-[#8C7A6B]">
                        / {selectedZone.maxScore}
                      </span>
                    </div>
                  </div>

                  <div className="relative">
                    {renderBookmarkPeek(stu.id, selectedZonePage.id)}
                    <button
                      type="button"
                      onPointerDown={() =>
                        startThumbLongPress(`${stu.id}:${selectedZonePage.id}`)
                      }
                      onPointerUp={clearLongPressTimer}
                      onPointerLeave={clearLongPressTimer}
                      onPointerCancel={clearLongPressTimer}
                      onContextMenu={(e) => {
                        if (bookmarkPeekKey === `${stu.id}:${selectedZonePage.id}`) {
                          e.preventDefault();
                        }
                      }}
                      onClick={() =>
                        handleThumbClick(`${stu.id}:${selectedZonePage.id}`, () =>
                          onJumpToStudentPage(stu.id, selectedZonePage.id, selectedZone.id),
                        )
                      }
                      className="block w-full text-left"
                      title="點擊進入全頁紅筆批改；長按查看此頁書籤"
                    >
                      <LivePageThumbnail
                        page={selectedZonePage}
                        baseImageUrlOverride={pd?.customBaseImageUrl}
                        studentStrokes={pd?.studentStrokes}
                        feedbackStrokes={pd?.feedbackStrokes}
                        correctionStrokes={pd?.correctionStrokes}
                        stickers={showQuickStampsOnThumbs ? pd?.stickers : undefined}
                        cropZone={selectedZone}
                        highRes={isHighResOverview}
                        onRemoveSticker={
                          onRemoveStickerForStudent
                            ? (sid) =>
                                onRemoveStickerForStudent(stu.id, selectedZonePage.id, sid)
                            : undefined
                        }
                      />
                    </button>
                  </div>
                  {showQuickStampsOnThumbs && onQuickSendStamp && quickStamps.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {quickStamps.map((st) => {
                        const color =
                          st.tone === 'brick'
                            ? '#B55647'
                            : st.tone === 'sage'
                              ? '#4A6B57'
                              : '#355570';
                        const cls =
                          st.tone === 'brick'
                            ? 'border-[#E6C5BE] bg-[#FCF6F5] text-[#B55647] hover:bg-[#F7E8E5]'
                            : st.tone === 'sage'
                              ? 'border-[#CFDCD4] bg-[#EDF3EF] text-[#4A6B57] hover:bg-[#E2ECE6]'
                              : 'border-[#CAD8E4] bg-[#EEF3F7] text-[#355570] hover:bg-[#E1EBF3]';
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() =>
                              onQuickSendStamp(
                                stu.id,
                                selectedZonePage.id,
                                st.label,
                                color,
                                selectedZone,
                              )
                            }
                            className={`inline-flex items-center justify-center rounded-[6px] border px-2 py-0.5 text-[10px] font-bold transition ${cls}`}
                          >
                            {st.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* 卡片底部一鍵給分按鈕 + 進入紅筆批改 */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {quickScoreOptions.map((val) => {
                        const active = score === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              onZoneScoreChangeForStudent(stu.id, selectedZone.id, val)
                            }
                            className={`min-w-7 rounded-lg px-2 py-0.5 text-xs font-extrabold tabular-nums transition ${
                              active
                                ? 'bg-[#6E8F7B] text-white shadow-2xs'
                                : 'border border-[#E7DFD1] bg-[#FAF6EE] text-[#44403C] hover:border-[#383B38] hover:text-[#383B38]'
                            }`}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToStudentPage(stu.id, selectedZonePage.id, selectedZone.id)
                      }
                      className="rounded-lg border border-[#C2D4E3] bg-[#EBF2F7] px-2.5 py-1 text-[11px] font-bold text-[#355570] hover:bg-[#DFEAF2]"
                    >
                      紅筆批改 →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mx-auto mt-12 max-w-md rounded-3xl border border-dashed border-[#D6CBB8] bg-white/80 p-8 text-center">
            <p className="text-sm font-bold text-[#1C1917]">此功課尚未框選答題區</p>
            <p className="mt-1 text-xs text-[#8C7A6B]">
              請先到「備課頁」框選題目，即可啟用「全班逐題速改」視角。
            </p>
          </div>
        )}
      </div>

      {isCompareOpen && compareStudentList.length >= 2 && (
        <CompareStudentsModal
          students={compareStudentList}
          orderedPages={orderedPages.map((item) => ({
            page: item.page,
            shortLabel: item.shortLabel,
          }))}
          orderedZones={orderedZones}
          studentPageData={studentPageData}
          initialPageId={
            mode === 'by_question' && selectedZonePage
              ? selectedZonePage.id
              : mode === 'by_page' && selectedPageEntry
                ? selectedPageEntry.page.id
                : activePageId
          }
          initialCropZone={mode === 'by_question' ? selectedZone : null}
          defaultAnonymous={true}
          onClose={() => setIsCompareOpen(false)}
        />
      )}
    </div>
  );
}
