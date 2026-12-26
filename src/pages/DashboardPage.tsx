import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Download,
  Eye,
  FileSpreadsheet,
  FileStack,
  FolderOpen,
  GraduationCap,
  Hand,
  Home,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  QrCode,
  Search,
  TableProperties,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  addRosterFolder,
  assignLessonRoster,
  buildClassInspectPath,
  buildTemplateFileName,
  formatRosterLabel,
  loadRosterRegistry,
  parseLessonBackup,
  pullAdminStorageConfigFromCloud,
  pullRosterRegistryFromCloud,
  removeRosterFolder,
  renameRosterFolder,
  serializeLessonTemplateBackup,
  toggleRosterArchived,
  type LessonSummary,
  type RosterRegistry,
} from '@/core';
import {
  exportCrossLessonGradebookExcel,
  exportLessonExcelReport,
  exportLessonsExcelZip,
} from '@/core/exportExcel';
import {
  exportInspectionListDocx,
  exportInspectionListPdf,
} from '@/core/exportInspectionList';
import {
  downloadLessonBackupJson,
  getCachedLessonWorkspace,
  getSupabaseClient,
  invalidateLessonWorkspaceCache,
  isSupabaseConfigured,
  lessonRepo,
  restoreLessonFromBackup,
  type LessonWorkspaceBundle,
} from '@/core/storage';
import { AdminStorageModal } from '@/components/AdminStorageModal';
import { BatchImportModal } from '@/components/BatchImportModal';
import { CourseworkGradebookView } from '@/components/CourseworkGradebookView';
import { HomePortalView } from '@/components/HomePortalView';
import { LessonCard } from '@/components/LessonCard';
import { LessonExportArchiveModal } from '@/components/LessonExportArchiveModal';
import { LessonFormModal, type LessonFormSubmitValues } from '@/components/LessonFormModal';
import { StudentJoinQrModal } from '@/components/StudentJoinQrModal';
import { UiFontScalePicker } from '@/components/UiFontScalePicker';
import {
  exportLessonOfflineArchiveZip,
  type OfflineArchiveOptions,
} from '@/canvas/exportOfflineArchive';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

type DashboardTab = 'portal' | 'all' | 'assignments' | 'batch' | 'gradebook';
type LessonSortOption =
  | 'updated_desc'
  | 'updated_asc'
  | 'title_asc'
  | 'title_desc'
  | 'mode_group'
  | 'roster_asc'
  | 'students_desc'
  | 'code_asc';

const LESSON_SORT_STORAGE_KEY = 'alula_dashboard_sort_v1';

function loadSavedLessonSort(): LessonSortOption {
  try {
    const raw = window.localStorage.getItem(LESSON_SORT_STORAGE_KEY);
    if (
      raw === 'updated_desc' ||
      raw === 'updated_asc' ||
      raw === 'title_asc' ||
      raw === 'title_desc' ||
      raw === 'mode_group' ||
      raw === 'roster_asc' ||
      raw === 'students_desc' ||
      raw === 'code_asc'
    ) {
      return raw;
    }
  } catch {
    // 忽略
  }
  return 'updated_desc';
}

function loadSavedDashboardTab(): DashboardTab {
  try {
    const raw = window.sessionStorage.getItem('alula_dashboard_tab');
    if (
      raw === 'portal' ||
      raw === 'all' ||
      raw === 'assignments' ||
      raw === 'batch' ||
      raw === 'gradebook'
    ) {
      return raw;
    }
  } catch {
    // 忽略
  }
  return 'portal';
}

function loadSavedRosterId(): string {
  try {
    return window.sessionStorage.getItem('alula_active_roster_id') || 'all';
  } catch {
    return 'all';
  }
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

export function DashboardPage() {
  const summaries = useWorkspaceStore((s) => s.lessonSummaries);
  const isLoading = useWorkspaceStore((s) => s.isLoading);
  const setLoading = useWorkspaceStore((s) => s.setLoading);
  const setLessonSummaries = useWorkspaceStore((s) => s.setLessonSummaries);
  const openWorkspaceBundle = useWorkspaceStore((s) => s.openWorkspaceBundle);
  const refreshWorkspaceBundle = useWorkspaceStore((s) => s.refreshWorkspaceBundle);
  const setFilesModalOpen = useWorkspaceStore((s) => s.setFilesModalOpen);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [restoreProgressMsg, setRestoreProgressMsg] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const lastRefreshAtRef = useRef<number>(0);
  const prefetchedIdsRef = useRef<Set<string>>(new Set());

  const [activeTab, setActiveTabState] = useState<DashboardTab>(loadSavedDashboardTab);
  const setActiveTab = useCallback((next: DashboardTab, opts?: { skipHistory?: boolean }) => {
    setActiveTabState((prev) => {
      if (!opts?.skipHistory && prev !== next && typeof window !== 'undefined') {
        try {
          window.history.pushState(
            { ...(window.history.state ?? {}), alulaDashboardTab: next },
            '',
            window.location.pathname + window.location.search,
          );
        } catch {
          // 忽略
        }
      }
      return next;
    });
    try {
      window.sessionStorage.setItem('alula_dashboard_tab', next);
    } catch {
      // 忽略
    }
  }, []);

  useEffect(() => {
    const onPopState = (ev: PopStateEvent) => {
      const tab = ev.state?.alulaDashboardTab as DashboardTab | undefined;
      if (
        tab === 'portal' ||
        tab === 'all' ||
        tab === 'assignments' ||
        tab === 'batch' ||
        tab === 'gradebook'
      ) {
        setActiveTabState(tab);
        try {
          window.sessionStorage.setItem('alula_dashboard_tab', tab);
        } catch {
          // 忽略
        }
      } else if (window.location.pathname === '/' || window.location.pathname === '') {
        setActiveTabState('portal');
        try {
          window.sessionStorage.setItem('alula_dashboard_tab', 'portal');
        } catch {
          // 忽略
        }
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [search, setSearch] = useState('');
  const [sortBy, setSortByState] = useState<LessonSortOption>(loadSavedLessonSort);
  const setSortBy = useCallback((next: LessonSortOption) => {
    setSortByState(next);
    try {
      window.localStorage.setItem(LESSON_SORT_STORAGE_KEY, next);
    } catch {
      // 忽略
    }
  }, []);
  const [layoutMode, setLayoutMode] = useState<'table' | 'grid'>('table');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isBatchImportOpen, setIsBatchImportOpen] = useState(false);
  const [editingSummary, setEditingSummary] = useState<LessonSummary | null>(null);
  const [qrSummary, setQrSummary] = useState<LessonSummary | null>(null);
  const [archiveSummary, setArchiveSummary] = useState<LessonSummary | null>(null);
  const [archiveBusyMsg, setArchiveBusyMsg] = useState<string | null>(null);
  const [isAdminStorageOpen, setIsAdminStorageOpen] = useState(false);
  const secretLogoTapRef = useRef<{ count: number; lastMs: number }>({ count: 0, lastMs: 0 });

  const handleSecretLogoTap = () => {
    const now = Date.now();
    const prev = secretLogoTapRef.current;
    const nextCount = now - prev.lastMs <= 2000 ? prev.count + 1 : 1;
    secretLogoTapRef.current = { count: nextCount, lastMs: now };
    if (nextCount >= 5) {
      secretLogoTapRef.current = { count: 0, lastMs: 0 };
      setIsAdminStorageOpen(true);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key === '9') {
        e.preventDefault();
        setIsAdminStorageOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // 背景閒置時預先載入「批改頁」與「備課頁」程式分包，點擊功課時零等待秒開
  useEffect(() => {
    const preloadChunks = () => {
      void import('@/pages/GradingPage').catch(() => {});
      void import('@/pages/PrepPage').catch(() => {});
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(preloadChunks, { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(preloadChunks, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  const handleDownloadOfflineArchiveZip = async (
    lessonId: string,
    options: OfflineArchiveOptions,
  ) => {
    if (archiveBusyMsg) return;
    setArchiveBusyMsg('正在載入功課資料…');
    try {
      const bundle = await lessonRepo.getLessonWorkspace(lessonId);
      if (!bundle) {
        showToast('找不到此功課資料。', 'error');
        return;
      }
      await exportLessonOfflineArchiveZip({
        lesson: bundle.lesson,
        documents: bundle.documents,
        pages: bundle.pages,
        zones: bundle.zones,
        students: bundle.students,
        studentPageData: bundle.studentPageData,
        scoreRecords: bundle.scoreRecords,
        options,
        onProgress: (p) => setArchiveBusyMsg(p.currentLabel),
      });
      showToast('離線封存包（ZIP）已下載完成！解壓即可離線查卷與播語音', 'success');
      setArchiveSummary(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '打包離線封存包失敗', 'error');
    } finally {
      setArchiveBusyMsg(null);
    }
  };
  const [teacherEmail, setTeacherEmail] = useState<string | null>(null);

  const [gradebookBundles, setGradebookBundles] = useState<LessonWorkspaceBundle[]>([]);
  const [gradebookLoading, setGradebookLoading] = useState(false);
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);

  const [rosterRegistry, setRosterRegistry] = useState<RosterRegistry>(() => loadRosterRegistry());
  const [activeRosterId, setActiveRosterIdState] = useState<string>(loadSavedRosterId);
  const setActiveRosterId = useCallback((next: string) => {
    setActiveRosterIdState(next);
    try {
      window.sessionStorage.setItem('alula_active_roster_id', next);
    } catch {
      // 忽略
    }
  }, []);
  const [showArchivedRosters, setShowArchivedRosters] = useState(false);
  const [archivedSummaries, setArchivedSummaries] = useState<LessonSummary[]>([]);
  const [showArchivedLessons, setShowArchivedLessons] = useState(false);
  const [isAddingRoster, setIsAddingRoster] = useState(false);
  const [newRosterYear, setNewRosterYear] = useState('26-27');
  const [newRosterClass, setNewRosterClass] = useState('');
  const [editingRosterId, setEditingRosterId] = useState<string | null>(null);
  const [editRosterYear, setEditRosterYear] = useState('');
  const [editRosterClass, setEditRosterClass] = useState('');

  const cloudEnabled = isSupabaseConfigured();

  useEffect(() => {
    if (!cloudEnabled) return;
    const sb = getSupabaseClient();
    if (!sb) return;
    void sb.auth.getUser().then(({ data }) => {
      setTeacherEmail(data.user?.email ?? null);
    });
    void pullRosterRegistryFromCloud().then((merged) => {
      setRosterRegistry(merged);
    });
    void pullAdminStorageConfigFromCloud();
  }, [cloudEnabled]);

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    await sb.auth.signOut();
    showToast('已登出老師帳號', 'info');
  };

  const refreshSummaries = useCallback(
    async (opts?: { silent?: boolean }) => {
      const silent = opts?.silent ?? false;
      if (!silent) setLoading(true);
      try {
        const allList = await lessonRepo.listLessonSummaries({ includeArchived: true });
        setLessonSummaries(allList.filter((s) => !s.lesson.archived));
        setArchivedSummaries(allList.filter((s) => s.lesson.archived));
        lastRefreshAtRef.current = Date.now();
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [setLoading, setLessonSummaries],
  );

  const handleToggleArchiveLesson = async (summary: LessonSummary, nextArchived: boolean) => {
    try {
      await lessonRepo.setLessonArchived(summary.lesson.id, nextArchived);
      await refreshSummaries({ silent: true });
      showToast(
        nextArchived
          ? `已封存《${summary.lesson.title}》（已自動停用學生 Code 與查簿連結，可於下方「已封存功課」隨時解除封存）`
          : `已解除封存《${summary.lesson.title}》並還原至功課清單`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新封存狀態失敗', 'error');
    }
  };

  const handleUpdateLessonStages = async (
    lessonIds: string[],
    stage: 'open' | 'locked' | 'graded' | 'correction',
  ) => {
    if (lessonIds.length === 0) return;
    try {
      await lessonRepo.batchUpdateLessonStage(lessonIds, stage);
      await refreshSummaries({ silent: true });
      const label =
        stage === 'open'
          ? '做功課（開放作答）'
          : stage === 'locked'
            ? '已截止（鎖定交卷，老師批改中）'
            : stage === 'graded'
              ? '已批改（開放學生睇批改與得分）'
              : '做改正（原卷與老師紅筆已鎖定）';
      showToast(`已將 ${lessonIds.length} 份功課切換為「${label}」`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新功課階段失敗', 'error');
    }
  };

  useEffect(() => {
    void refreshSummaries({ silent: summaries.length > 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onFocus = () => {
      // 20 秒內剛刷新過就唔再重複打雲端，避免切分頁返嚟卡頓閃跳
      if (Date.now() - lastRefreshAtRef.current < 20_000) return;
      void refreshSummaries({ silent: true });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshSummaries]);

  /** 滑鼠移至功課列時靜默預載，點擊全班總覽／備課即可近乎 0ms 秒開 */
  const prefetchLesson = useCallback((lessonId: string) => {
    if (getCachedLessonWorkspace(lessonId)) return;
    if (prefetchedIdsRef.current.has(lessonId)) return;
    prefetchedIdsRef.current.add(lessonId);
    void lessonRepo.getLessonWorkspace(lessonId).catch(() => {
      prefetchedIdsRef.current.delete(lessonId);
    });
  }, []);

  const openLesson = async (
    lessonId: string,
    target: 'prep' | 'grading',
    initialGradingMode?: 'matrix' | 'single',
    openFilesModal = false,
  ) => {
    const key = `${lessonId}:${openFilesModal ? 'files' : target}`;
    if (openingKey === key) return;

    // 若記憶體已有 45 秒內快取，即刻 0ms 秒開，再於背景靜默拉最新資料
    const cached = getCachedLessonWorkspace(lessonId);
    if (cached) {
      openWorkspaceBundle(cached, target, {
        ...(initialGradingMode ? { gradingViewMode: initialGradingMode } : {}),
      });
      if (openFilesModal) {
        setFilesModalOpen(true);
      }
      void lessonRepo.getLessonWorkspace(lessonId).then((fresh) => {
        if (fresh) refreshWorkspaceBundle(fresh);
      });
      return;
    }

    setOpeningKey(key);
    try {
      const bundle = await lessonRepo.getLessonWorkspace(lessonId);
      if (!bundle) {
        showToast('找不到該功課，請重新整理。', 'error');
        return;
      }
      openWorkspaceBundle(bundle, target, {
        ...(initialGradingMode ? { gradingViewMode: initialGradingMode } : {}),
      });
      if (openFilesModal) {
        setFilesModalOpen(true);
      }
    } finally {
      setOpeningKey(null);
    }
  };

  const toggleSelectLesson = (lessonId: string) => {
    setSelectedLessonIds((prev) =>
      prev.includes(lessonId) ? prev.filter((id) => id !== lessonId) : [...prev, lessonId],
    );
  };

  const handleBatchDeleteSelected = async () => {
    if (selectedLessonIds.length === 0 || batchBusy) return;
    const ok = window.confirm(
      `確定要一次刪除已勾選的 ${selectedLessonIds.length} 份功課嗎？此操作無法還原。`,
    );
    if (!ok) return;
    setBatchBusy(true);
    try {
      for (const id of selectedLessonIds) {
        await lessonRepo.deleteLesson(id);
        invalidateLessonWorkspaceCache(id);
      }
      setSelectedLessonIds([]);
      await refreshSummaries();
      showToast(`已批次刪除 ${selectedLessonIds.length} 份功課`, 'info');
    } finally {
      setBatchBusy(false);
    }
  };

  const handleBatchExportSelectedExcel = async (format: 'merged' | 'zip') => {
    if (selectedLessonIds.length === 0 || batchBusy) return;
    setBatchBusy(true);
    try {
      const results = await Promise.all(
        selectedLessonIds.map((id) => lessonRepo.getLessonWorkspace(id)),
      );
      const valid = results.filter((b): b is LessonWorkspaceBundle => b !== null);
      if (valid.length === 0) {
        showToast('找不到可匯出的功課資料', 'error');
        return;
      }
      if (format === 'zip') {
        await exportLessonsExcelZip(valid, window.location.origin);
        showToast(`已打包下載 ${valid.length} 份功課獨立 Excel（ZIP）`, 'success');
      } else if (valid.length === 1) {
        await exportLessonExcelReport(valid[0], window.location.origin);
        showToast(`已匯出「${valid[0].lesson.title}」Excel 成績表`, 'success');
      } else {
        await exportCrossLessonGradebookExcel(valid, window.location.origin);
        showToast(`已匯出已選 ${valid.length} 份功課的合併 Excel 成績與查簿總表`, 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '批次匯出 Excel 失敗', 'error');
    } finally {
      setBatchBusy(false);
    }
  };

  const handleExportSingleLessonBackup = async (lessonId: string) => {
    try {
      const bundle = await lessonRepo.getLessonWorkspace(lessonId);
      if (!bundle) {
        showToast('找不到功課資料', 'error');
        return;
      }
      const filename = downloadLessonBackupJson(bundle);
      showToast(`已下載完整備份檔：${filename}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出備份失敗', 'error');
    }
  };

  const handleImportLessonBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setRestoreProgressMsg('正在讀取備份檔案…');
    try {
      const text = await file.text();
      const backup = parseLessonBackup(text);
      const restored = await restoreLessonFromBackup(backup, (msg) =>
        setRestoreProgressMsg(msg),
      );
      await refreshSummaries();
      showToast(
        `已成功還原「${restored.title}」（代碼 ${restored.workCode}，共 ${restored.studentCount} 位學生）`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '還原備份失敗', 'error');
    } finally {
      setRestoreProgressMsg(null);
    }
  };

  const handleExportSingleLessonExcel = async (lessonId: string) => {
    try {
      const bundle = await lessonRepo.getLessonWorkspace(lessonId);
      if (!bundle) {
        showToast('找不到功課資料', 'error');
        return;
      }
      await exportLessonExcelReport(bundle, window.location.origin);
      showToast(`已匯出「${bundle.lesson.title}」Excel 成績分析表（含唯讀查簿連結）`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出 Excel 失敗', 'error');
    }
  };

  const handleExportFullGradebookExcel = async (targetBundles?: LessonWorkspaceBundle[]) => {
    const list = targetBundles ?? filteredGradebookBundles;
    if (list.length === 0) {
      showToast('請先勾選至少一份功課再匯出', 'info');
      return;
    }
    try {
      await exportCrossLessonGradebookExcel(list, window.location.origin);
      showToast(`已匯出已選 ${list.length} 份功課之 Excel 查簿總表`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出 Excel 失敗', 'error');
    }
  };

  const handleExportGradebookInspection = async (
    format: 'pdf' | 'docx',
    targetBundles: LessonWorkspaceBundle[],
  ) => {
    if (targetBundles.length === 0) {
      showToast('請先勾選至少一份功課再匯出', 'info');
      return;
    }
    const rosterTitle = activeRosterObj ? `${formatRosterLabel(activeRosterObj)} ` : '';
    const customTitle = `${rosterTitle}跨功課查簿唯讀連結清單（共 ${targetBundles.length} 份）`;
    try {
      if (format === 'pdf') {
        await exportInspectionListPdf(targetBundles, window.location.origin, customTitle);
        showToast('已匯出查簿用連結清單（PDF，含可點擊唯讀連結）', 'success');
      } else {
        await exportInspectionListDocx(targetBundles, window.location.origin, customTitle);
        showToast('已匯出查簿用連結清單（Word .docx，含可點擊唯讀連結）', 'success');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出查簿清單失敗', 'error');
    }
  };

  const applyRosterChoice = (lessonId: string, values: LessonFormSubmitValues) => {
    setRosterRegistry((prev) => {
      if (values.newRoster) {
        const { registry, created } = addRosterFolder(
          prev,
          values.newRoster.academicYear,
          values.newRoster.className,
        );
        return assignLessonRoster(registry, lessonId, created.id);
      }
      return assignLessonRoster(prev, lessonId, values.rosterId);
    });
  };

  const handleCreate = async (values: LessonFormSubmitValues) => {
    try {
      const lesson = await lessonRepo.createLesson({
        title: values.title,
        workCode: values.workCode,
      });
      applyRosterChoice(lesson.id, values);
      await refreshSummaries();
      showToast(`已建立功課「${lesson.title}」（${lesson.workCode}）`, 'success');
      await openLesson(lesson.id, 'prep');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : '建立功課失敗', 'error');
      return false;
    }
  };

  const handleEdit = async (lessonId: string, values: LessonFormSubmitValues) => {
    try {
      await lessonRepo.updateLesson(lessonId, {
        title: values.title,
        workCode: values.workCode,
      });
      invalidateLessonWorkspaceCache(lessonId);
      applyRosterChoice(lessonId, values);
      await refreshSummaries();
      showToast('已更新功課資料', 'success');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新失敗', 'error');
      return false;
    }
  };

  const handleAddRoster = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRosterClass.trim()) return;
    const { registry, created } = addRosterFolder(
      rosterRegistry,
      newRosterYear.trim() || '26-27',
      newRosterClass.trim(),
    );
    setRosterRegistry(registry);
    setActiveRosterId(created.id);
    setNewRosterClass('');
    setIsAddingRoster(false);
    showToast(`已建立班別資料夾「${formatRosterLabel(created)}」`, 'success');
  };

  const handleDuplicate = async (lessonId: string) => {
    try {
      const copy = await lessonRepo.duplicateLesson(lessonId);
      await refreshSummaries();
      showToast(`已複製功課，新代碼：${copy.workCode}`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '複製失敗', 'error');
    }
  };

  const handleDelete = async (summary: LessonSummary) => {
    const ok = window.confirm(
      `確定要刪除功課「${summary.lesson.title}」（${summary.lesson.workCode}）嗎？此操作無法還原。`,
    );
    if (!ok) return;
    await lessonRepo.deleteLesson(summary.lesson.id);
    invalidateLessonWorkspaceCache(summary.lesson.id);
    await refreshSummaries();
    showToast('已刪除功課', 'info');
  };

  const handleCopyLink = async (workCode: string) => {
    const url = `${window.location.origin}/l/${encodeURIComponent(workCode)}`;
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
      } else {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(`已複製學生入座連結：${workCode}`, 'success');
    } catch {
      showToast(`入座連結：${url}`, 'info');
    }
  };

  const activeRosters = useMemo(
    () => rosterRegistry.rosters.filter((r) => !r.archived),
    [rosterRegistry.rosters],
  );
  const archivedRosters = useMemo(
    () => rosterRegistry.rosters.filter((r) => r.archived),
    [rosterRegistry.rosters],
  );
  const archivedRosterIdSet = useMemo(
    () => new Set(archivedRosters.map((r) => r.id)),
    [archivedRosters],
  );

  const liveSummaries = useMemo(
    () => summaries.filter((s) => s.lesson.mode !== 'batch'),
    [summaries],
  );
  const batchSummaries = useMemo(
    () => summaries.filter((s) => s.lesson.mode === 'batch'),
    [summaries],
  );

  const rosterFilteredSummaries = useMemo(() => {
    const modeScoped =
      activeTab === 'batch'
        ? batchSummaries
        : activeTab === 'assignments'
          ? liveSummaries
          : summaries;

    if (activeRosterId === 'all') {
      return modeScoped.filter((s) => {
        const rid = rosterRegistry.lessonRosterMap[s.lesson.id];
        return !rid || !archivedRosterIdSet.has(rid);
      });
    }
    if (activeRosterId === 'unassigned') {
      return modeScoped.filter((s) => !rosterRegistry.lessonRosterMap[s.lesson.id]);
    }
    return modeScoped.filter((s) => rosterRegistry.lessonRosterMap[s.lesson.id] === activeRosterId);
  }, [
    summaries,
    liveSummaries,
    batchSummaries,
    activeTab,
    activeRosterId,
    rosterRegistry.lessonRosterMap,
    archivedRosterIdSet,
  ]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const base = q
      ? rosterFilteredSummaries.filter(
          (s) =>
            s.lesson.title.toLowerCase().includes(q) ||
            s.lesson.workCode.toLowerCase().includes(q),
        )
      : rosterFilteredSummaries;

    const rosterNameOf = (lessonId: string) => {
      const rid = rosterRegistry.lessonRosterMap[lessonId];
      if (!rid) return 'zzz_未分類';
      const r = rosterRegistry.rosters.find((item) => item.id === rid);
      return r ? formatRosterLabel(r) : 'zzz_未分類';
    };

    return [...base].sort((a, b) => {
      switch (sortBy) {
        case 'updated_asc':
          return a.lastUpdatedAt.localeCompare(b.lastUpdatedAt);
        case 'title_asc':
          return a.lesson.title.localeCompare(b.lesson.title, 'zh-Hant');
        case 'title_desc':
          return b.lesson.title.localeCompare(a.lesson.title, 'zh-Hant');
        case 'mode_group': {
          const ma = a.lesson.mode === 'batch' ? 1 : 0;
          const mb = b.lesson.mode === 'batch' ? 1 : 0;
          if (ma !== mb) return ma - mb;
          return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt);
        }
        case 'roster_asc': {
          const cmp = rosterNameOf(a.lesson.id).localeCompare(
            rosterNameOf(b.lesson.id),
            'zh-Hant',
          );
          if (cmp !== 0) return cmp;
          return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt);
        }
        case 'students_desc':
          if (b.studentCount !== a.studentCount) return b.studentCount - a.studentCount;
          return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt);
        case 'code_asc':
          return a.lesson.workCode.localeCompare(b.lesson.workCode, undefined, { numeric: true });
        case 'updated_desc':
        default:
          return b.lastUpdatedAt.localeCompare(a.lastUpdatedAt);
      }
    });
  }, [rosterFilteredSummaries, search, sortBy, rosterRegistry]);

  const loadAllGradebookBundles = useCallback(
    async (forceRefresh = false) => {
      if (rosterFilteredSummaries.length === 0) {
        setGradebookBundles([]);
        return;
      }
      setGradebookLoading(true);
      try {
        // 僅載入目前選取學年／班別下的功課，優先重用 45 秒快取，避免重複拉取全帳號舊功課
        const results = await Promise.all(
          rosterFilteredSummaries.map((s) => {
            if (!forceRefresh) {
              const cached = getCachedLessonWorkspace(s.lesson.id);
              if (cached) return Promise.resolve(cached);
            }
            return lessonRepo.getLessonWorkspace(s.lesson.id);
          }),
        );
        setGradebookBundles(results.filter((b): b is LessonWorkspaceBundle => b !== null));
      } finally {
        setGradebookLoading(false);
      }
    },
    [rosterFilteredSummaries],
  );

  useEffect(() => {
    if (activeTab === 'gradebook') {
      void loadAllGradebookBundles(false);
    }
  }, [activeTab, loadAllGradebookBundles]);

  const filteredGradebookBundles = useMemo(() => {
    const allowedIds = new Set(rosterFilteredSummaries.map((s) => s.lesson.id));
    return gradebookBundles.filter((b) => allowedIds.has(b.lesson.id));
  }, [gradebookBundles, rosterFilteredSummaries]);

  const activeRosterObj = useMemo(
    () => rosterRegistry.rosters.find((r) => r.id === activeRosterId) ?? null,
    [rosterRegistry.rosters, activeRosterId],
  );

  const totalNeedHelp = useMemo(
    () => rosterFilteredSummaries.reduce((acc, s) => acc + s.needHelpCount, 0),
    [rosterFilteredSummaries],
  );

  // Portal 頁面數據（顯示所有現用未封存功課）
  const portalActiveAll = useMemo(
    () =>
      summaries.filter((s) => {
        const rid = rosterRegistry.lessonRosterMap[s.lesson.id];
        return !rid || !archivedRosterIdSet.has(rid);
      }),
    [summaries, rosterRegistry.lessonRosterMap, archivedRosterIdSet],
  );

  const portalLiveList = useMemo(
    () => portalActiveAll.filter((s) => s.lesson.mode !== 'batch'),
    [portalActiveAll],
  );
  const portalBatchList = useMemo(
    () => portalActiveAll.filter((s) => s.lesson.mode === 'batch'),
    [portalActiveAll],
  );

  const sharedModals = (
    <>
      {isCreateOpen && (
        <LessonFormModal
          mode="create"
          initialRosterId={
            activeRosterId !== 'all' && activeRosterId !== 'unassigned' ? activeRosterId : null
          }
          rosters={rosterRegistry.rosters}
          onRequestCode={() => lessonRepo.suggestUniqueWorkCode('CHI')}
          onSubmit={handleCreate}
          onClose={() => setIsCreateOpen(false)}
        />
      )}

      {editingSummary && (
        <LessonFormModal
          mode="edit"
          initialTitle={editingSummary.lesson.title}
          initialWorkCode={editingSummary.lesson.workCode}
          initialRosterId={rosterRegistry.lessonRosterMap[editingSummary.lesson.id] ?? null}
          rosters={rosterRegistry.rosters}
          onRequestCode={() => lessonRepo.suggestUniqueWorkCode('CHI')}
          onSubmit={(vals) => handleEdit(editingSummary.lesson.id, vals)}
          onClose={() => setEditingSummary(null)}
        />
      )}

      {isBatchImportOpen && (
        <BatchImportModal
          rosters={rosterRegistry.rosters}
          initialRosterId={
            activeRosterId !== 'all' && activeRosterId !== 'unassigned' ? activeRosterId : null
          }
          onRequestCode={() => lessonRepo.suggestUniqueWorkCode('BAT')}
          onSuccess={async (res) => {
            if (res.newRoster) {
              setRosterRegistry((prev) => {
                const { registry, created } = addRosterFolder(
                  prev,
                  res.newRoster!.academicYear,
                  res.newRoster!.className,
                );
                return assignLessonRoster(registry, res.lessonId, created.id);
              });
            } else if (res.rosterId) {
              setRosterRegistry((prev) => assignLessonRoster(prev, res.lessonId, res.rosterId));
            }
            await refreshSummaries();
            showToast(
              `已匯入 ${res.studentCount} 份已做答卷（每份最多 ${res.maxPages} 頁）！現在可於基準卷拉題框套用全班。`,
              'success',
            );
            await openLesson(res.lessonId, 'prep');
          }}
          onClose={() => setIsBatchImportOpen(false)}
        />
      )}

      {qrSummary && (
        <StudentJoinQrModal
          lessonTitle={qrSummary.lesson.title}
          workCode={qrSummary.lesson.workCode}
          onClose={() => setQrSummary(null)}
        />
      )}

      {archiveSummary && (
        <LessonExportArchiveModal
          lessonTitle={archiveSummary.lesson.title}
          workCode={archiveSummary.lesson.workCode}
          busyMessage={archiveBusyMsg}
          onClose={() => setArchiveSummary(null)}
          onDownloadZip={(opts) =>
            void handleDownloadOfflineArchiveZip(archiveSummary.lesson.id, opts)
          }
          onExportExcel={() => void handleExportSingleLessonExcel(archiveSummary.lesson.id)}
          onCopyClassInspectLink={() => {
            const url = `${window.location.origin}${buildClassInspectPath(
              archiveSummary.lesson.workCode,
              archiveSummary.lesson.id,
            )}`;
            void navigator.clipboard.writeText(url);
            showToast('已複製全班免登入唯讀查簿連結！', 'success');
          }}
          onExportInspectionPdf={() => {
            void (async () => {
              const bundle = await lessonRepo.getLessonWorkspace(archiveSummary.lesson.id);
              if (bundle) {
                await exportInspectionListPdf(
                  [bundle],
                  window.location.origin,
                  `${bundle.lesson.title} 查簿清單`,
                );
                showToast('已下載查簿連結清單（PDF）', 'success');
              }
            })();
          }}
          onExportInspectionDocx={() => {
            void (async () => {
              const bundle = await lessonRepo.getLessonWorkspace(archiveSummary.lesson.id);
              if (bundle) {
                await exportInspectionListDocx(
                  [bundle],
                  window.location.origin,
                  `${bundle.lesson.title} 查簿清單`,
                );
                showToast('已下載查簿連結清單（Word）', 'success');
              }
            })();
          }}
          onDownloadJsonOnly={() => {
            const id = archiveSummary.lesson.id;
            setArchiveSummary(null);
            void handleExportSingleLessonBackup(id);
          }}
          onDownloadTemplate={() => {
            const id = archiveSummary.lesson.id;
            setArchiveSummary(null);
            void (async () => {
              const bundle = await lessonRepo.getLessonWorkspace(id);
              if (!bundle) return;
              const json = serializeLessonTemplateBackup(bundle);
              const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
              const url = URL.createObjectURL(blob);
              const a = document.createElement('a');
              a.href = url;
              a.download = buildTemplateFileName(bundle.lesson.title);
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              window.setTimeout(() => URL.revokeObjectURL(url), 4000);
              showToast('已匯出空白母版（.json）！日後可於 ⚙️ 匯入重用', 'success');
            })();
          }}
        />
      )}

      {isAdminStorageOpen && (
        <AdminStorageModal
          summaries={summaries}
          rosterRegistry={rosterRegistry}
          onRefreshSummaries={() => refreshSummaries({ silent: true })}
          onClose={() => setIsAdminStorageOpen(false)}
        />
      )}
    </>
  );

  if (activeTab === 'portal') {
    return (
      <>
        <HomePortalView
          liveCount={portalLiveList.length}
          liveNeedHelpCount={portalLiveList.reduce((acc, s) => acc + s.needHelpCount, 0)}
          batchCount={portalBatchList.length}
          batchStudentTotal={portalBatchList.reduce((acc, s) => acc + s.studentCount, 0)}
          recentSummaries={portalActiveAll}
          openingKey={openingKey}
          cloudEnabled={cloudEnabled}
          teacherEmail={teacherEmail}
          onEnterLive={() => {
            setSelectedLessonIds([]);
            setActiveTab('assignments');
          }}
          onEnterBatch={() => {
            setSelectedLessonIds([]);
            setActiveTab('batch');
          }}
          onCreateLive={() => setIsCreateOpen(true)}
          onCreateBatch={() => setIsBatchImportOpen(true)}
          onOpenRecent={(summary) => {
            if (summary.lesson.mode !== 'batch' && summary.studentCount === 0) {
              showToast('尚未有學生加入此互動課堂，已先開啟備課頁', 'info');
              void openLesson(summary.lesson.id, 'prep');
            } else {
              void openLesson(summary.lesson.id, 'grading', 'matrix');
            }
          }}
          onPrefetchLesson={prefetchLesson}
          onSecretLogoTap={handleSecretLogoTap}
          onSignOut={() => void handleSignOut()}
        />
        {sharedModals}
      </>
    );
  }

  return (
    <div className="alula-paper-bg flex min-h-screen flex-col lg:flex-row">
      {/* 左側常駐純白導覽側欄（文青書卷字體；右側實幹表格／卡片保持清晰黑體） */}
      <aside className="safe-top font-wenkai shrink-0 border-b border-[#EAE4DA] bg-white lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:flex-col lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between gap-3 px-4 py-3 lg:border-b lg:border-[#F0ECE4] lg:px-5 lg:py-4">
          <button
            type="button"
            onClick={() => setActiveTab('portal')}
            title="返回雙工作區分流首頁"
            className="flex min-w-0 items-center gap-2.5 text-left transition hover:opacity-85"
          >
            <div className="flex items-center gap-2">
              <img
                src="/alula-mark.png"
                alt=""
                aria-hidden="true"
                className="h-10 w-auto shrink-0 object-contain"
              />
              <div className="min-w-0">
                <img
                  src="/alula-wordmark.png"
                  alt="Alula"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleSecretLogoTap();
                  }}
                  className="h-5 w-auto cursor-pointer object-contain"
                />
                <div className="mt-0.5 truncate text-[10px] text-[#7C7E79]">
                  中文科互動批改
                </div>
              </div>
            </div>
          </button>

          <div className="flex items-center gap-1.5 lg:hidden">
            {/* 手機／iPad 直屏：共用學年／班別 Roster 下拉選單，零堆疊 */}
            <select
              aria-label="切換學年與班別"
              value={activeRosterId}
              onChange={(e) => setActiveRosterId(e.target.value)}
              className="max-w-32 truncate rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-2 text-[11px] font-extrabold text-[#1C1917] shadow-2xs outline-none"
            >
              <option value="all">全部班別</option>
              {activeRosters.map((r) => (
                <option key={r.id} value={r.id}>
                  {formatRosterLabel(r)}
                </option>
              ))}
              <option value="unassigned">未分類</option>
              {archivedRosters.map((r) => (
                <option key={r.id} value={r.id}>
                  {formatRosterLabel(r)}（封存）
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                activeTab === 'batch' ? setIsBatchImportOpen(true) : setIsCreateOpen(true)
              }
              className={`inline-flex shrink-0 items-center gap-1 rounded-[8px] border px-3 py-2 text-xs font-bold shadow-2xs transition ${
                activeTab === 'batch'
                  ? 'border-[#CFD4D8] bg-[#EEF0F2] text-[#3E4347] hover:border-[#BCC3C8] hover:bg-[#E3E7EA]'
                  : 'border-[#C2D4E3] bg-[#EBF2F7] text-[#355570] hover:border-[#A9C2D6] hover:bg-[#DFEAF2]'
              }`}
            >
              <Plus className="h-3.5 w-3.5" />
              {activeTab === 'batch' ? '匯入' : '新增'}
            </button>
          </div>
        </div>

        {/* 導覽選單（iPad 統一按鈕高度與圓角，橫向整齊單排） */}
        <nav className="flex flex-nowrap items-center gap-1.5 overflow-x-auto px-3 pb-2.5 lg:flex-1 lg:flex-col lg:items-stretch lg:gap-1 lg:px-3 lg:py-4">
          <button
            type="button"
            onClick={() => {
              setSelectedLessonIds([]);
              setActiveTab('portal');
            }}
            className="inline-flex h-9 shrink-0 items-center gap-2 whitespace-nowrap rounded-lg px-3 text-xs font-bold text-[#6E6259] transition hover:bg-[#EFE8DB] hover:text-[#1C1917] lg:mb-1 lg:w-full"
          >
            <Home className="h-4 w-4 shrink-0 text-[#CE8461]" />
            分流首頁
          </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('assignments');
                setSelectedLessonIds([]);
              }}
              className={`inline-flex h-9 shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition lg:w-full ${
                activeTab === 'assignments'
                  ? 'bg-[#537B9C] text-white shadow-2xs'
                  : 'text-[#4E524E] hover:bg-[#F3F2EE] hover:text-[#383B38]'
              }`}
            >
            <span className="inline-flex items-center gap-2">
              <FolderOpen className="h-4 w-4 shrink-0" />
              互動課堂（Live）
            </span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                activeTab === 'assignments'
                  ? 'bg-white/20 text-white'
                  : 'bg-[#EFE8DB] text-[#6E6259]'
              }`}
            >
              {liveSummaries.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab('batch');
              setSelectedLessonIds([]);
            }}
            className={`inline-flex h-9 shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition lg:w-full ${
              activeTab === 'batch'
                ? 'bg-[#6C7278] text-white shadow-2xs'
                : 'text-[#4E524E] hover:bg-[#F3F2EE] hover:text-[#383B38]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <FileStack className="h-4 w-4 shrink-0" />
              已做卷批次批改（Batch）
            </span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                activeTab === 'batch'
                  ? 'bg-white/20 text-white'
                  : 'bg-[#EFE8DB] text-[#6E6259]'
              }`}
            >
              {batchSummaries.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('gradebook')}
            className={`inline-flex h-9 shrink-0 items-center justify-between gap-2 whitespace-nowrap rounded-lg px-3 text-xs font-bold transition lg:w-full ${
              activeTab === 'gradebook'
                ? 'bg-[#6C7278] text-white shadow-2xs'
                : 'text-[#57534E] hover:bg-[#EFE8DB] hover:text-[#1C1917]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <TableProperties className="h-4 w-4 shrink-0" />
              跨功課成績總表
            </span>
            {totalNeedHelp > 0 && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-black text-white">
                ✋ {totalNeedHelp}
              </span>
            )}
          </button>

          {/* 學年／班別資料夾（Rosters） */}
          <div className="mt-2 hidden border-t border-[#EFE8DB] pt-3 lg:block">
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-black tracking-wider text-[#8C7A6B] uppercase">
                <GraduationCap className="h-3.5 w-3.5 text-[#CE8461]" />
                學年／班別（Rosters）
              </span>
              <button
                type="button"
                onClick={() => setIsAddingRoster((v) => !v)}
                title="新增學年／班別資料夾"
                className="rounded-md p-0.5 text-[#8C7A6B] hover:bg-[#EFE8DB] hover:text-[#1C1917]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            {isAddingRoster && (
              <form
                onSubmit={handleAddRoster}
                className="mb-2 space-y-1.5 rounded-xl border border-[#E7DFD1] bg-white p-2 shadow-2xs"
              >
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={newRosterYear}
                    onChange={(e) => setNewRosterYear(e.target.value)}
                    placeholder="學年 26-27"
                    className="w-20 rounded-lg border border-[#DDD3C3] px-2 py-1 text-[11px] font-bold outline-none focus:border-[#6C7278]"
                  />
                  <input
                    type="text"
                    autoFocus
                    value={newRosterClass}
                    onChange={(e) => setNewRosterClass(e.target.value)}
                    placeholder="班別 如 5B"
                    className="min-w-0 flex-1 rounded-lg border border-[#DDD3C3] px-2 py-1 text-[11px] font-bold outline-none focus:border-[#6C7278]"
                  />
                </div>
                <div className="flex justify-end gap-1">
                  <button
                    type="button"
                    onClick={() => setIsAddingRoster(false)}
                    className="rounded-lg px-2 py-0.5 text-[10px] font-bold text-[#8C7A6B] hover:bg-[#FAF6EE]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[#6C7278] px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-[#5B6167]"
                  >
                    新增
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveRosterId('all');
                  if (activeTab !== 'gradebook') {
                    setActiveTab('all');
                  }
                }}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                  activeRosterId === 'all' && (activeTab === 'all' || activeTab === 'gradebook')
                    ? 'bg-[#EFE8DB] text-[#1C1917]'
                    : 'text-[#6E6259] hover:bg-[#F3EDE2] hover:text-[#1C1917]'
                }`}
              >
                <span className="truncate">全部活躍功課</span>
                <span className="text-[10px] tabular-nums text-[#8C7A6B]">
                  {
                    summaries.filter((s) => {
                      const rid = rosterRegistry.lessonRosterMap[s.lesson.id];
                      return !rid || !archivedRosterIdSet.has(rid);
                    }).length
                  }
                </span>
              </button>

              {activeRosters.map((roster) => {
                const rosterLessons = summaries.filter(
                  (s) => rosterRegistry.lessonRosterMap[s.lesson.id] === roster.id,
                );
                const rosterLiveCount = rosterLessons.filter((s) => s.lesson.mode !== 'batch').length;
                const rosterBatchCount = rosterLessons.filter((s) => s.lesson.mode === 'batch').length;
                const active = activeRosterId === roster.id;
                const isEditingThis = editingRosterId === roster.id;
                if (isEditingThis) {
                  return (
                    <form
                      key={roster.id}
                      onSubmit={(e) => {
                        e.preventDefault();
                        setRosterRegistry((prev) =>
                          renameRosterFolder(prev, roster.id, editRosterYear, editRosterClass),
                        );
                        setEditingRosterId(null);
                        showToast('已更新班別資料夾名稱', 'success');
                      }}
                      className="space-y-1.5 rounded-xl border border-[#CE8461] bg-white p-2 shadow-2xs"
                    >
                      <div className="flex gap-1">
                        <input
                          type="text"
                          value={editRosterYear}
                          onChange={(e) => setEditRosterYear(e.target.value)}
                          placeholder="學年"
                          className="w-16 rounded-lg border border-[#DDD3C3] px-1.5 py-0.5 text-[11px] font-bold outline-none focus:border-[#6C7278]"
                        />
                        <input
                          type="text"
                          autoFocus
                          value={editRosterClass}
                          onChange={(e) => setEditRosterClass(e.target.value)}
                          placeholder="班別"
                          className="min-w-0 flex-1 rounded-lg border border-[#DDD3C3] px-1.5 py-0.5 text-[11px] font-bold outline-none focus:border-[#6C7278]"
                        />
                      </div>
                      <div className="flex justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => setEditingRosterId(null)}
                          className="rounded px-1.5 py-0.5 text-[10px] font-bold text-[#8C7A6B] hover:bg-[#FAF6EE]"
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          className="rounded bg-[#6C7278] px-2 py-0.5 text-[10px] font-bold text-white"
                        >
                          儲存
                        </button>
                      </div>
                    </form>
                  );
                }
                return (
                  <div
                    key={roster.id}
                    className={`group flex items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-[#CE8461]/18 text-[#1C1917]'
                        : 'text-[#57534E] hover:bg-[#F3EDE2] hover:text-[#1C1917]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setActiveRosterId(roster.id);
                        if (activeTab !== 'gradebook') {
                          setActiveTab('all');
                        }
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#CE8461]" />
                      <span className="truncate">{formatRosterLabel(roster)}</span>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <div className="mr-0.5 flex items-center gap-1">
                        {rosterLiveCount > 0 && (
                          <span
                            title={`互動課堂（Live）${rosterLiveCount} 份`}
                            className="inline-flex items-center gap-0.5 rounded bg-[#EBF2F7] px-1 py-0.5 text-[10px] font-bold tabular-nums text-[#355570]"
                          >
                            <FolderOpen className="h-2.5 w-2.5" />
                            {rosterLiveCount}
                          </span>
                        )}
                        {rosterBatchCount > 0 && (
                          <span
                            title={`批次批改（Batch）${rosterBatchCount} 份`}
                            className="inline-flex items-center gap-0.5 rounded bg-[#EEF0F2] px-1 py-0.5 text-[10px] font-bold tabular-nums text-[#3E4347]"
                          >
                            <FileStack className="h-2.5 w-2.5" />
                            {rosterBatchCount}
                          </span>
                        )}
                        {rosterLiveCount === 0 && rosterBatchCount === 0 && (
                          <span className="text-[10px] tabular-nums text-[#8C7A6B]">0</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRosterId(roster.id);
                          setEditRosterYear(roster.academicYear);
                          setEditRosterClass(roster.className);
                        }}
                        title="編輯學年／班別名稱"
                        className={`rounded p-0.5 text-[#8C7A6B] hover:bg-white hover:text-[#1C1917] ${
                          active ? 'inline-flex' : 'hidden group-hover:inline-flex'
                        }`}
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRosterRegistry((prev) => toggleRosterArchived(prev, roster.id));
                          if (activeRosterId === roster.id) setActiveRosterId('all');
                          showToast(`已封存「${formatRosterLabel(roster)}」（可於下方已封存學年隨時翻查）`, 'info');
                        }}
                        title="封存此學年班別"
                        className="inline-flex rounded p-0.5 text-[#8C7A6B] opacity-65 hover:bg-white hover:text-[#1C1917] hover:opacity-100"
                      >
                        <Archive className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (
                            window.confirm(
                              `確定刪除班別資料夾「${formatRosterLabel(roster)}」？（內裏功課不會被刪，只會變回未分類）`,
                            )
                          ) {
                            setRosterRegistry((prev) => removeRosterFolder(prev, roster.id));
                            if (activeRosterId === roster.id) setActiveRosterId('all');
                            showToast(`已刪除班別資料夾「${formatRosterLabel(roster)}」`, 'info');
                          }
                        }}
                        title="刪除此班別資料夾"
                        className={`rounded p-0.5 text-[#8C7A6B] hover:bg-rose-50 hover:text-[#B55647] ${
                          active ? 'inline-flex' : 'hidden group-hover:inline-flex'
                        }`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {archivedRosters.length > 0 && (
                <div className="pt-1.5">
                  <button
                    type="button"
                    onClick={() => setShowArchivedRosters((v) => !v)}
                    className="flex w-full items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-[#8C7A6B] hover:bg-[#F3EDE2] hover:text-[#57534E]"
                  >
                    {showArchivedRosters ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                    <span>已封存學年（{archivedRosters.length}）</span>
                  </button>
                  {showArchivedRosters && (
                    <div className="mt-0.5 space-y-0.5 pl-2">
                      {archivedRosters.map((roster) => {
                        const count = summaries.filter(
                          (s) => rosterRegistry.lessonRosterMap[s.lesson.id] === roster.id,
                        ).length;
                        const active = activeRosterId === roster.id;
                        return (
                          <div
                            key={roster.id}
                            className={`group flex items-center justify-between rounded-xl px-2 py-1 text-[11px] font-semibold transition ${
                              active
                                ? 'bg-[#E7DFD1] text-[#1C1917]'
                                : 'text-[#8C7A6B] hover:bg-[#F3EDE2] hover:text-[#44403C]'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setActiveRosterId(roster.id)}
                              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                            >
                              <Archive className="h-3 w-3 shrink-0 opacity-60" />
                              <span className="truncate">{formatRosterLabel(roster)}</span>
                            </button>
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] tabular-nums">{count}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  setRosterRegistry((prev) => toggleRosterArchived(prev, roster.id));
                                  showToast(`已還原「${formatRosterLabel(roster)}」至活躍班別`, 'success');
                                }}
                                title="還原至活躍班別（解除封存）"
                                className="inline-flex rounded p-1 text-[#537B9C] hover:bg-white hover:text-[#1C1917]"
                              >
                                <ArchiveRestore className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm(`刪除班別資料夾「${formatRosterLabel(roster)}」？（內裏功課不會被刪，只會變回未分類）`)) {
                                    setRosterRegistry((prev) => removeRosterFolder(prev, roster.id));
                                    if (activeRosterId === roster.id) setActiveRosterId('all');
                                  }
                                }}
                                title="刪除班別資料夾"
                                className="hidden rounded p-0.5 hover:bg-rose-50 hover:text-[#B55647] group-hover:inline-flex"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </nav>

        {/* 左側底部：老師帳號資訊（匯入還原 .json 已收進右上角 ⚙️ 設定） */}
        <div className="hidden space-y-2 border-t border-[#F0ECE4] p-3 lg:block">
          <input
            ref={restoreInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportLessonBackupFile(e)}
            className="hidden"
          />
          {cloudEnabled && teacherEmail && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#EAE4DA] bg-[#FAF8F4] px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-1.5 font-bold text-[#44403C]">
                <Cloud className="h-3.5 w-3.5 shrink-0 text-[#587865]" />
                <span className="truncate">{teacherEmail}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title="登出老師帳號"
                className="rounded-lg p-1 text-[#78716C] transition hover:bg-rose-50 hover:text-[#B55647]"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* 右側主工作區 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 頂部純淨白精簡工具列 */}
        <header className="alula-glass sticky top-0 z-15 border-b border-[#EAE4DA] px-5 py-3.5">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <h1 className="font-editorial flex flex-wrap items-center gap-2 text-xl font-medium tracking-tight text-[#1C1917]">
                <span>
                  {activeTab === 'all'
                    ? '全部活躍功課（Live ＋ Batch）'
                    : activeTab === 'assignments'
                      ? '互動課堂功課（Live）'
                      : activeTab === 'batch'
                        ? '已做卷批次批改（Batch）'
                        : '跨功課全學期成績總表'}
                </span>
                {activeRosterObj && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#CE8461]/15 px-2.5 py-0.5 text-xs font-medium text-[#9A5B3E]">
                    {formatRosterLabel(activeRosterObj)}
                    {activeRosterObj.archived && '（已封存）'}
                  </span>
                )}
              </h1>
              <p className="truncate text-xs text-[#8C7A6B]">
                {activeTab === 'all'
                  ? `共 ${rosterFilteredSummaries.length} 份功課（同時顯示互動課堂與批次批改）· 可跨模式勾選批次分類班別、設定階段或批次刪除`
                  : activeTab === 'assignments'
                    ? `共 ${rosterFilteredSummaries.length} 份互動功課 · 派發 QR 讓學生即時作答並同步批改`
                    : activeTab === 'batch'
                      ? `共 ${rosterFilteredSummaries.length} 項批次任務 · 掃描卷套框批改，學生掃碼唯讀查卷`
                      : `目前顯示 ${rosterFilteredSummaries.length} 份功課 · 選擇左側班別查看跨功課成績`}
              </p>
            </div>

            <div className="ml-auto flex shrink-0 items-center gap-2">
              {(activeTab === 'all' || activeTab === 'assignments' || activeTab === 'batch') && (
                <>
                  <div className="relative hidden sm:block">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8C7A6B]" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="搜尋功課名稱或 Code…"
                      className="w-44 rounded-xl border border-[#E7DFD1] bg-white py-2 pr-3 pl-8 text-xs font-medium text-[#1C1917] outline-none focus:border-[#CE8461] lg:w-52"
                    />
                  </div>
                  <select
                    aria-label="排序功課列表"
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as LessonSortOption)}
                    title="選擇功課排序方式"
                    className="h-9 rounded-xl border border-[#E7DFD1] bg-white px-2.5 text-xs font-bold text-[#44403C] outline-none focus:border-[#CE8461]"
                  >
                    <option value="updated_desc">↕ 最近更新（新→舊）</option>
                    <option value="updated_asc">↕ 最後更新（舊→新）</option>
                    <option value="title_asc">↕ 功課名稱（A→Z）</option>
                    <option value="title_desc">↕ 功課名稱（Z→A）</option>
                    <option value="mode_group">↕ 模式分組（Live→Batch）</option>
                    <option value="roster_asc">↕ 學年班別分組</option>
                    <option value="students_desc">↕ 學生人數（多→少）</option>
                    <option value="code_asc">↕ Work Code</option>
                  </select>
                  <div className="inline-flex items-center rounded-xl border border-[#E7DFD1] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setLayoutMode('table')}
                      title="Classkick 列表檢視"
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition ${
                        layoutMode === 'table'
                          ? activeTab === 'batch'
                            ? 'bg-[#EEF0F2] text-[#3E4347]'
                            : 'bg-[#EBF2F7] text-[#355570]'
                          : 'text-[#6E6259] hover:text-[#1C1917]'
                      }`}
                    >
                      <List className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setLayoutMode('grid')}
                      title="卡片檢視"
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition ${
                        layoutMode === 'grid'
                          ? activeTab === 'batch'
                            ? 'bg-[#EEF0F2] text-[#3E4347]'
                            : 'bg-[#EBF2F7] text-[#355570]'
                          : 'text-[#6E6259] hover:text-[#1C1917]'
                      }`}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              )}

              {activeTab === 'batch' ? (
                <button
                  type="button"
                  onClick={() => setIsBatchImportOpen(true)}
                  className="hidden items-center gap-1.5 rounded-[8px] border border-[#CFD4D8] bg-[#EEF0F2] px-3.5 py-2 text-xs font-medium tracking-wider text-[#3E4347] shadow-2xs transition hover:border-[#BCC3C8] hover:bg-[#E3E7EA] lg:inline-flex"
                >
                  <FileStack className="h-4 w-4" />
                  批次匯入已做答卷
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="hidden items-center gap-1.5 rounded-[8px] border border-[#C2D4E3] bg-[#EBF2F7] px-3.5 py-2 text-xs font-medium tracking-wider text-[#355570] shadow-2xs transition hover:border-[#A9C2D6] hover:bg-[#DFEAF2] lg:inline-flex"
                >
                  <Plus className="h-4 w-4" />
                  建立新功課
                </button>
              )}
              <UiFontScalePicker
                variant="compact"
                extraMenuNode={
                  <button
                    type="button"
                    disabled={Boolean(restoreProgressMsg)}
                    onClick={() => restoreInputRef.current?.click()}
                    title="匯入之前下載的 Alula 功課備份檔（.json），自動還原成一份完整新功課"
                    className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#E6E5DF] bg-[#F8F9F7] px-2.5 py-1.5 text-xs font-medium text-[#2F3330] transition hover:border-[#537B9C] hover:bg-white disabled:opacity-55"
                  >
                    {restoreProgressMsg ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#537B9C]" />
                        <span className="truncate">{restoreProgressMsg}</span>
                      </>
                    ) : (
                      <>
                        <Upload className="h-3.5 w-3.5 text-[#537B9C]" />
                        <span>匯入還原備份（.json）</span>
                      </>
                    )}
                  </button>
                }
              />
            </div>
          </div>
        </header>

        {/* 主內容 */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6">
          {activeTab === 'gradebook' ? (
            <CourseworkGradebookView
              bundles={filteredGradebookBundles}
              rosterRegistry={rosterRegistry}
              loading={gradebookLoading}
              onRefresh={() => void loadAllGradebookBundles(true)}
              onExportExcel={(selected) => void handleExportFullGradebookExcel(selected)}
              onExportInspectionPdf={(selected) => void handleExportGradebookInspection('pdf', selected)}
              onExportInspectionDocx={(selected) => void handleExportGradebookInspection('docx', selected)}
              onOpenStudentInLesson={(bundle, studentId) => {
                try {
                  window.sessionStorage.setItem(
                    `alula_lesson_pos:${bundle.lesson.id}`,
                    JSON.stringify({ studentId }),
                  );
                } catch {
                  // 忽略
                }
                openWorkspaceBundle(bundle, 'grading', { gradingViewMode: 'single' });
              }}
              onOpenLessonMatrix={(bundle) => {
                openWorkspaceBundle(bundle, 'grading', { gradingViewMode: 'matrix' });
              }}
            />
          ) : isLoading && summaries.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#D6CBB8] bg-white p-12 text-center text-sm text-[#8C7A6B]">
              正在載入功課清單…
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#D6CBB8] bg-white p-12 text-center">
              <p className="mb-3 text-sm font-bold text-[#1C1917]">
                {search
                  ? '找不到符合條件的功課'
                  : activeTab === 'batch'
                    ? '尚未建立任何已做卷批次批改任務'
                    : '尚未建立任何互動功課'}
              </p>
              <button
                type="button"
                onClick={() =>
                  activeTab === 'batch' ? setIsBatchImportOpen(true) : setIsCreateOpen(true)
                }
                className={`inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-bold transition ${
                  activeTab === 'batch'
                    ? 'border-[#CFD4D8] bg-[#EEF0F2] text-[#3E4347] hover:border-[#BCC3C8] hover:bg-[#E3E7EA]'
                    : 'border-[#C2D4E3] bg-[#EBF2F7] text-[#355570] hover:border-[#A9C2D6] hover:bg-[#DFEAF2]'
                }`}
              >
                {activeTab === 'batch' ? (
                  <>
                    <FileStack className="h-4 w-4" />
                    批次匯入已做答卷（PDF / 圖片）
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    建立第一份功課
                  </>
                )}
              </button>
            </div>
          ) : layoutMode === 'table' ? (
            /* Classkick 風格極簡功課表（支援多選勾選批次刪除／批次匯出 Excel，一鍵進 VIEW WORK / 備課 / QR） */
            <div className="space-y-3">
              {selectedLessonIds.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#CE8461]/40 bg-[#FEF6E7] px-4 py-2.5 shadow-2xs">
                  <span className="text-xs font-extrabold text-[#9A5B13]">
                    已勾選 {selectedLessonIds.length} 份功課
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label="批次指派已勾選功課至學年／班別"
                      disabled={batchBusy}
                      value=""
                      onChange={(e) => {
                        const val = e.target.value;
                        if (!val) return;
                        const targetRosterId = val === '__unassign__' ? null : val;
                        setRosterRegistry((prev) => {
                          let next = prev;
                          for (const lid of selectedLessonIds) {
                            next = assignLessonRoster(next, lid, targetRosterId);
                          }
                          return next;
                        });
                        const targetRoster = rosterRegistry.rosters.find(
                          (r) => r.id === targetRosterId,
                        );
                        showToast(
                          targetRoster
                            ? `已將 ${selectedLessonIds.length} 份功課一次歸類至「${formatRosterLabel(targetRoster)}」`
                            : `已將 ${selectedLessonIds.length} 份功課移出班別（未分類）`,
                          'success',
                        );
                        setSelectedLessonIds([]);
                      }}
                      className="rounded-xl border border-[#CE8461]/50 bg-white px-2.5 py-1.5 text-xs font-bold text-[#1C1917] shadow-2xs outline-none hover:border-[#CE8461] disabled:opacity-50"
                    >
                      <option value="">📂 批次歸類至學年／班別…</option>
                      {rosterRegistry.rosters.map((r) => (
                        <option key={r.id} value={r.id}>
                          {formatRosterLabel(r)}
                          {r.archived ? '（已封存）' : ''}
                        </option>
                      ))}
                      <option value="__unassign__">移出班別（變回未分類）</option>
                    </select>
                    <select
                      aria-label="批次設定學生階段"
                      disabled={batchBusy}
                      defaultValue=""
                      onChange={(e) => {
                        const val = e.target.value as '' | 'open' | 'locked' | 'graded' | 'correction';
                        e.target.value = '';
                        if (!val) return;
                        void handleUpdateLessonStages(selectedLessonIds, val);
                      }}
                      className="rounded-xl border border-[#3F5F4B]/40 bg-white px-2.5 py-1.5 text-xs font-bold text-[#1C1917] shadow-2xs outline-none hover:border-[#3F5F4B] disabled:opacity-50"
                    >
                      <option value="">🔒 批次設定階段…</option>
                      <option value="open">🔓 做功課（開放作答）</option>
                      <option value="locked">🔒 已截止（鎖定・批改中）</option>
                      <option value="graded">✅ 已批改（學生可睇批改）</option>
                      <option value="correction">🟢 做改正（原卷已鎖）</option>
                    </select>
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => void handleBatchExportSelectedExcel('merged')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#6E8F7B] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#5B7A67] disabled:opacity-50"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {selectedLessonIds.length > 1 ? '合併單一 Excel' : '匯出 Excel'}
                    </button>
                    {selectedLessonIds.length > 1 && (
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => void handleBatchExportSelectedExcel('zip')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#6E8F7B]/40 bg-white px-3 py-1.5 text-xs font-bold text-[#4A6B57] shadow-2xs transition hover:bg-[#EDF3EF] disabled:opacity-50"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        打包 ZIP（每份獨立）
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => void handleBatchDeleteSelected()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#B55647] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#9E473A] disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      批次刪除
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedLessonIds([])}
                      className="rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-1.5 text-xs font-bold text-[#57534E] hover:bg-[#FAF6EE]"
                    >
                      取消勾選
                    </button>
                  </div>
                </div>
              )}

            <div className="overflow-x-auto rounded-2xl border border-[#E6E5DF] bg-white shadow-2xs">
              <table className="w-full min-w-[820px] border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#E6E5DF] bg-[#F8F9F7] text-[11px] font-extrabold whitespace-nowrap text-[#6B6F6B]">
                    <th className="w-10 px-3 py-3 text-center">
                      <input
                        type="checkbox"
                        aria-label="全選功課"
                        checked={
                          filtered.length > 0 &&
                          filtered.every((s) => selectedLessonIds.includes(s.lesson.id))
                        }
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedLessonIds(filtered.map((s) => s.lesson.id));
                          } else {
                            setSelectedLessonIds([]);
                          }
                        }}
                        className="h-4 w-4 rounded accent-[#1C1917]"
                      />
                    </th>
                    <th className="min-w-[180px] px-3 py-3">
                      <button
                        type="button"
                        onClick={() =>
                          setSortBy(sortBy === 'title_asc' ? 'title_desc' : 'title_asc')
                        }
                        className="inline-flex items-center gap-1 hover:text-[#1C1917]"
                      >
                        功課名稱
                        {sortBy === 'title_asc' ? ' ↑' : sortBy === 'title_desc' ? ' ↓' : ''}
                      </button>
                    </th>
                    <th className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => setSortBy('code_asc')}
                        className="inline-flex items-center gap-1 hover:text-[#1C1917]"
                      >
                        Work Code{sortBy === 'code_asc' ? ' ↑' : ''}
                      </button>
                    </th>
                    <th className="px-3 py-3 text-center">
                      <button
                        type="button"
                        onClick={() => setSortBy('students_desc')}
                        className="inline-flex items-center gap-1 hover:text-[#1C1917]"
                      >
                        頁數 / 學生{sortBy === 'students_desc' ? ' ↓' : ''}
                      </button>
                    </th>
                    <th className="hidden px-3 py-3 md:table-cell">
                      <button
                        type="button"
                        onClick={() =>
                          setSortBy(sortBy === 'updated_desc' ? 'updated_asc' : 'updated_desc')
                        }
                        className="inline-flex items-center gap-1 hover:text-[#1C1917]"
                      >
                        最後更新
                        {sortBy === 'updated_desc' ? ' ↓' : sortBy === 'updated_asc' ? ' ↑' : ''}
                      </button>
                    </th>
                    <th className="px-4 py-3 text-right">快捷操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0E9DC]">
                  {filtered.map((summary) => {
                    const isChecked = selectedLessonIds.includes(summary.lesson.id);
                    const isOpeningMatrix = openingKey === `${summary.lesson.id}:grading`;
                    const isOpeningPrep = openingKey === `${summary.lesson.id}:prep`;
                    const isOpeningFiles = openingKey === `${summary.lesson.id}:files`;
                    return (
                    <tr
                      key={summary.lesson.id}
                      onMouseEnter={() => prefetchLesson(summary.lesson.id)}
                      className={`group transition hover:bg-[#FCF9F2] ${
                        isChecked ? 'bg-[#FEF6E7]/50' : ''
                      }`}
                    >
                      <td className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`勾選 ${summary.lesson.title}`}
                          checked={isChecked}
                          onChange={() => toggleSelectLesson(summary.lesson.id)}
                          className="h-4 w-4 rounded accent-[#1C1917]"
                        />
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex flex-col gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (summary.lesson.mode !== 'batch' && summary.studentCount === 0) {
                                showToast('尚未有學生加入此互動課堂，已先開啟備課頁', 'info');
                                void openLesson(summary.lesson.id, 'prep');
                              } else {
                                void openLesson(summary.lesson.id, 'grading', 'matrix');
                              }
                            }}
                            className="flex items-center gap-2 text-left text-sm font-medium text-[#1C1917] hover:text-[#537B9C]"
                          >
                            <BookOpen className="h-4 w-4 shrink-0 text-[#CE8461]" />
                            {activeTab === 'all' && (
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black tracking-wide ${
                                  summary.lesson.mode === 'batch'
                                    ? 'bg-[#EEF0F2] text-[#3E4347]'
                                    : 'bg-[#EBF2F7] text-[#355570]'
                                }`}
                              >
                                {summary.lesson.mode === 'batch' ? 'BATCH' : 'LIVE'}
                              </span>
                            )}
                            <span className="truncate">{summary.lesson.title}</span>
                            {summary.needHelpCount > 0 && (
                              <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-extrabold text-white">
                                <Hand className="h-3 w-3" />
                                {summary.needHelpCount}
                              </span>
                            )}
                          </button>
                          {rosterRegistry.rosters.length > 0 && (
                            <div className="pl-6">
                              <select
                                aria-label="指派學年班別資料夾"
                                value={rosterRegistry.lessonRosterMap[summary.lesson.id] ?? ''}
                                onChange={(e) => {
                                  const nextRid = e.target.value || null;
                                  setRosterRegistry((prev) =>
                                    assignLessonRoster(prev, summary.lesson.id, nextRid),
                                  );
                                }}
                                className="rounded-md border border-[#E7DFD1] bg-[#FAF6EE] px-1.5 py-0.5 text-[10px] font-normal text-[#6E6259] outline-none hover:border-[#CE8461]"
                              >
                                <option value="">未分類班別</option>
                                {rosterRegistry.rosters.map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {formatRosterLabel(r)}
                                    {r.archived ? '（已封存）' : ''}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        <button
                          type="button"
                          onClick={() => void handleCopyLink(summary.lesson.workCode)}
                          title="點擊複製學生入座連結"
                          className="inline-block whitespace-nowrap rounded-lg bg-[#FAF6EE] px-2 py-1 font-mono text-xs font-medium text-[#1C1917] ring-1 ring-[#E7DFD1] transition hover:bg-[#EFE7DA]"
                        >
                          {summary.lesson.workCode}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-center text-xs font-normal text-[#57534E] tabular-nums">
                        {summary.pageCount} 頁 · {summary.studentCount} 位
                      </td>
                      <td className="hidden whitespace-nowrap px-3 py-3 text-xs font-normal text-[#8C7A6B] tabular-nums md:table-cell">
                        {formatShortDate(summary.lastUpdatedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-nowrap items-center justify-end gap-1.5 whitespace-nowrap">
                          <select
                            aria-label={`${summary.lesson.title} 學生階段`}
                            value={
                              !summary.lesson.submissionLocked
                                ? 'open'
                                : summary.lesson.correctionEnabled
                                  ? 'correction'
                                  : summary.lesson.gradingPublished
                                    ? 'graded'
                                    : 'locked'
                            }
                            onChange={(e) =>
                              void handleUpdateLessonStages(
                                [summary.lesson.id],
                                e.target.value as 'open' | 'locked' | 'graded' | 'correction',
                              )
                            }
                            title="設定此功課階段：做功課／已截止（批改中）／已批改（開放睇批改與分數）／做改正"
                            className={`h-8 shrink-0 rounded-lg border px-2 text-[11px] font-bold outline-none transition ${
                              !summary.lesson.submissionLocked
                                ? 'border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                                : summary.lesson.correctionEnabled
                                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
                                  : summary.lesson.gradingPublished
                                    ? 'border-[#C6DACB] bg-[#EDF3EF] text-[#2F4A39]'
                                    : 'border-[#DCDCD5] bg-[#F4F3EF] text-[#57534E]'
                            }`}
                          >
                            <option value="open">🔓 做功課</option>
                            <option value="locked">🔒 已截止</option>
                            <option value="graded">✅ 已批改</option>
                            <option value="correction">🟢 做改正</option>
                          </select>
                          <button
                            type="button"
                            disabled={Boolean(openingKey)}
                            onClick={() =>
                              void openLesson(summary.lesson.id, 'grading', 'matrix')
                            }
                            title="開啟全班總覽矩陣"
                            className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition active:scale-[0.99] disabled:opacity-60 ${
                              activeTab === 'batch'
                                ? 'border-[#CFD4D8] bg-[#EEF0F2] text-[#3E4347] hover:border-[#BCC3C8] hover:bg-[#E3E7EA]'
                                : 'border-[#C2D4E3] bg-[#EBF2F7] text-[#355570] hover:border-[#A9C2D6] hover:bg-[#DFEAF2]'
                            }`}
                          >
                            {isOpeningMatrix ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                            ) : (
                              <Eye className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span className="hidden sm:inline">
                              {isOpeningMatrix ? '載入中…' : '全班總覽'}
                            </span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(openingKey)}
                            onClick={() => void openLesson(summary.lesson.id, 'prep')}
                            title="備課與框選答題區（EDIT）"
                            className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-[#DCDCD5] bg-white px-2.5 text-xs font-medium text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99] disabled:opacity-60"
                          >
                            {isOpeningPrep ? (
                              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                            ) : (
                              <Pencil className="h-3.5 w-3.5 shrink-0" />
                            )}
                            <span className="hidden sm:inline">
                              {isOpeningPrep ? '載入中…' : '備課'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrSummary(summary)}
                            title="派發學生連結與 QR Code（ASSIGN）"
                            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#E7DFD1] bg-white text-[#57534E] transition hover:bg-[#FAF6EE] hover:text-[#1C1917]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(openingKey)}
                            onClick={() =>
                              void openLesson(summary.lesson.id, 'prep', undefined, true)
                            }
                            title="文件與功課設定管理（上載／刪改文件、管理學生答卷與 QR Code）"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#9A5B3E] transition hover:bg-[#FAF6EE] hover:text-[#1C1917] disabled:opacity-60"
                          >
                            {isOpeningFiles ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <FolderOpen className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setArchiveSummary(summary)}
                            title="匯出與離線封存（自選勾選 PDF、每生互動 HTML 查卷頁＋語音、JSON 備份）"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#537B9C] transition hover:bg-[#EEF3F7]"
                          >
                            <Download className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDuplicate(summary.lesson.id)}
                            title="複製功課"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#8C7A6B] transition hover:bg-[#FAF6EE] hover:text-[#1C1917]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleArchiveLesson(summary, true)}
                            title="封存功課（收起並自動停用學生 Code 與查簿連結，隨時可解除封存）"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#8C7A6B] transition hover:bg-[#FAF6EE] hover:text-[#1C1917]"
                          >
                            <Archive className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(summary)}
                            title="刪除功課"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#8C7A6B] transition hover:bg-rose-50 hover:text-[#B55647]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {filtered.map((summary) => (
                <LessonCard
                  key={summary.lesson.id}
                  summary={summary}
                  onOpenPrep={(id) => void openLesson(id, 'prep')}
                  onOpenGrading={(id) => void openLesson(id, 'grading', 'matrix')}
                  onEdit={(s) => setEditingSummary(s)}
                  onDuplicate={(id) => void handleDuplicate(id)}
                  onDelete={(s) => void handleDelete(s)}
                  onCopyLink={(code) => void handleCopyLink(code)}
                  onShowQrCode={(s) => setQrSummary(s)}
                  onExportExcelPlaceholder={() => void handleExportSingleLessonExcel(summary.lesson.id)}
                />
              ))}
            </div>
          )}

          {/* 已封存功課摺疊區：隨時查看並一鍵解除封存 */}
          {archivedSummaries.length > 0 && (
            <div className="mt-5 rounded-2xl border border-[#E7DFD1] bg-[#FAF7F2]">
              <button
                type="button"
                onClick={() => setShowArchivedLessons((v) => !v)}
                className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-extrabold text-[#6E6259] hover:text-[#1C1917]"
              >
                <span className="inline-flex items-center gap-2">
                  {showArchivedLessons ? (
                    <ChevronDown className="h-4 w-4" />
                  ) : (
                    <ChevronRight className="h-4 w-4" />
                  )}
                  <Archive className="h-3.5 w-3.5" />
                  <span>已封存功課（{archivedSummaries.length} 份 · 已自動停用學生 Code 與查簿連結）</span>
                </span>
                <span className="text-[11px] font-semibold text-[#8C7A6B]">
                  {showArchivedLessons ? '收起' : '展開查看／解除封存'}
                </span>
              </button>
              {showArchivedLessons && (
                <div className="divide-y divide-[#ECE6DC] border-t border-[#E7DFD1] px-4 py-1">
                  {archivedSummaries.map((s) => (
                    <div
                      key={s.lesson.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-bold text-[#44403C]">{s.lesson.title}</div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#8C7A6B]">
                          <span className="font-mono">{s.lesson.workCode}</span>
                          <span>{s.studentCount} 位學生</span>
                          <span>{s.pageCount} 頁</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleArchiveLesson(s, false)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#C2D4E3] bg-[#EBF2F7] px-2.5 py-1.5 text-xs font-bold text-[#355570] transition hover:bg-[#DFEAF2]"
                        >
                          <ArchiveRestore className="h-3.5 w-3.5" />
                          解除封存
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(s)}
                          title="永久刪除功課"
                          className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#8C7A6B] transition hover:bg-rose-50 hover:text-[#B55647]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </main>
      </div>

      {sharedModals}
    </div>
  );
}
