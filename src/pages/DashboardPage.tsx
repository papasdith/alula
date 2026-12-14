import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Cloud,
  Copy,
  Eye,
  FileSpreadsheet,
  FileStack,
  FolderOpen,
  GraduationCap,
  Hand,
  LayoutGrid,
  List,
  Loader2,
  LogOut,
  Pencil,
  Plus,
  QrCode,
  Search,
  Sparkles,
  TableProperties,
  Trash2,
} from 'lucide-react';
import {
  addRosterFolder,
  assignLessonRoster,
  formatRosterLabel,
  loadRosterRegistry,
  pullRosterRegistryFromCloud,
  removeRosterFolder,
  renameRosterFolder,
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
  clearCrossYearDummyData,
  getCachedLessonWorkspace,
  getSupabaseClient,
  invalidateLessonWorkspaceCache,
  isSupabaseConfigured,
  lessonRepo,
  seedCrossYearDummyData,
  type LessonWorkspaceBundle,
} from '@/core/storage';
import { BatchImportModal } from '@/components/BatchImportModal';
import { CourseworkGradebookView } from '@/components/CourseworkGradebookView';
import { LessonCard } from '@/components/LessonCard';
import { LessonFormModal, type LessonFormSubmitValues } from '@/components/LessonFormModal';
import { StudentJoinQrModal } from '@/components/StudentJoinQrModal';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

type DashboardTab = 'assignments' | 'batch' | 'gradebook';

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
  const lastRefreshAtRef = useRef<number>(0);
  const prefetchedIdsRef = useRef<Set<string>>(new Set());

  const [activeTab, setActiveTab] = useState<DashboardTab>('assignments');
  const [search, setSearch] = useState('');
  const [layoutMode, setLayoutMode] = useState<'table' | 'grid'>('table');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [isBatchImportOpen, setIsBatchImportOpen] = useState(false);
  const [editingSummary, setEditingSummary] = useState<LessonSummary | null>(null);
  const [qrSummary, setQrSummary] = useState<LessonSummary | null>(null);
  const [teacherEmail, setTeacherEmail] = useState<string | null>(null);

  const [gradebookBundles, setGradebookBundles] = useState<LessonWorkspaceBundle[]>([]);
  const [gradebookLoading, setGradebookLoading] = useState(false);
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);

  const [rosterRegistry, setRosterRegistry] = useState<RosterRegistry>(() => loadRosterRegistry());
  const [activeRosterId, setActiveRosterId] = useState<string>('all');
  const [showArchivedRosters, setShowArchivedRosters] = useState(false);
  const [isAddingRoster, setIsAddingRoster] = useState(false);
  const [newRosterYear, setNewRosterYear] = useState('26-27');
  const [newRosterClass, setNewRosterClass] = useState('');
  const [editingRosterId, setEditingRosterId] = useState<string | null>(null);
  const [editRosterYear, setEditRosterYear] = useState('');
  const [editRosterClass, setEditRosterClass] = useState('');
  const [dummyBusyLabel, setDummyBusyLabel] = useState<string | null>(null);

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
        const list = await lessonRepo.listLessonSummaries();
        setLessonSummaries(list);
        lastRefreshAtRef.current = Date.now();
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [setLoading, setLessonSummaries],
  );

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

  const handleSeedDummyData = async () => {
    if (dummyBusyLabel) return;
    setDummyBusyLabel('正在建立模擬跨學年資料…');
    try {
      const { registry, createdLessonCount } = await seedCrossYearDummyData((msg) =>
        setDummyBusyLabel(msg),
      );
      setRosterRegistry(registry);
      await refreshSummaries();
      setShowArchivedRosters(true);
      showToast(
        `已載入 ${createdLessonCount} 份跨學年模擬功課（25-26 4A 已封存 ＋ 26-27 5B 本學年，含 5 位假 Google 帳號學生）`,
        'success',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '建立模擬資料失敗', 'error');
    } finally {
      setDummyBusyLabel(null);
    }
  };

  const handleClearDummyData = async () => {
    if (dummyBusyLabel) return;
    const ok = window.confirm('確定要一鍵清除所有【模擬】跨學年功課與模擬班別資料夾嗎？（不會影響你自己的真實功課）');
    if (!ok) return;
    setDummyBusyLabel('正在清除模擬資料…');
    try {
      const { registry, deletedCount } = await clearCrossYearDummyData();
      setRosterRegistry(registry);
      setActiveRosterId('all');
      await refreshSummaries();
      showToast(`已清除 ${deletedCount} 份模擬功課與模擬班別資料夾`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '清除模擬資料失敗', 'error');
    } finally {
      setDummyBusyLabel(null);
    }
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
    if (!q) return rosterFilteredSummaries;
    return rosterFilteredSummaries.filter(
      (s) =>
        s.lesson.title.toLowerCase().includes(q) ||
        s.lesson.workCode.toLowerCase().includes(q),
    );
  }, [rosterFilteredSummaries, search]);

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

  return (
    <div className="flex min-h-screen flex-col bg-[#F6F2EA] lg:flex-row">
      {/* 左側常駐導覽側欄（Classkick 風格 + Alula 溫潤宣紙風） */}
      <aside className="safe-top shrink-0 border-b border-[#E7DFD1] bg-[#FAF6EE] lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-64 lg:flex-col lg:border-r lg:border-b-0">
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 lg:border-b lg:border-[#EFE8DB] lg:px-5 lg:py-4">
          <div className="flex items-center gap-2.5">
            <img
              src="/alula-logo.jpg"
              alt="Alula"
              className="h-10 w-10 rounded-xl border border-[#E7DFD1] bg-white object-cover shadow-2xs"
            />
            <div className="min-w-0">
              <div className="text-base font-black tracking-tight text-[#1C1917]">Alula</div>
              <div className="truncate text-[11px] font-semibold text-[#8C7A6B]">
                {cloudEnabled ? '雲端同步工作中' : '本機試用模式'}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() =>
              activeTab === 'batch' ? setIsBatchImportOpen(true) : setIsCreateOpen(true)
            }
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C1917] px-3 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#292524] lg:hidden"
          >
            <Plus className="h-3.5 w-3.5" />
            {activeTab === 'batch' ? '批次匯入' : '新增功課'}
          </button>
        </div>

        {/* 導覽選單 */}
        <nav className="flex gap-1.5 overflow-x-auto px-3 pb-2.5 lg:flex-1 lg:flex-col lg:gap-1 lg:px-3 lg:py-4">
          <button
            type="button"
            onClick={() => {
              setActiveTab('assignments');
              setSelectedLessonIds([]);
            }}
            className={`inline-flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition lg:w-full ${
              activeTab === 'assignments'
                ? 'bg-[#1C1917] text-white shadow-2xs'
                : 'text-[#57534E] hover:bg-[#EFE8DB] hover:text-[#1C1917]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <FolderOpen className="h-4 w-4" />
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
            className={`inline-flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition lg:w-full ${
              activeTab === 'batch'
                ? 'bg-[#1E3A5F] text-white shadow-2xs'
                : 'text-[#57534E] hover:bg-[#EFE8DB] hover:text-[#1C1917]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <FileStack className="h-4 w-4" />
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
            className={`inline-flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition lg:w-full ${
              activeTab === 'gradebook'
                ? 'bg-[#1C1917] text-white shadow-2xs'
                : 'text-[#57534E] hover:bg-[#EFE8DB] hover:text-[#1C1917]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <TableProperties className="h-4 w-4" />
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
                    className="w-20 rounded-lg border border-[#DDD3C3] px-2 py-1 text-[11px] font-bold outline-none focus:border-[#1C1917]"
                  />
                  <input
                    type="text"
                    autoFocus
                    value={newRosterClass}
                    onChange={(e) => setNewRosterClass(e.target.value)}
                    placeholder="班別 如 5B"
                    className="min-w-0 flex-1 rounded-lg border border-[#DDD3C3] px-2 py-1 text-[11px] font-bold outline-none focus:border-[#1C1917]"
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
                    className="rounded-lg bg-[#1C1917] px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-[#292524]"
                  >
                    新增
                  </button>
                </div>
              </form>
            )}

            <div className="space-y-0.5">
              <button
                type="button"
                onClick={() => setActiveRosterId('all')}
                className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-xs font-bold transition ${
                  activeRosterId === 'all'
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
                const count = summaries.filter(
                  (s) => rosterRegistry.lessonRosterMap[s.lesson.id] === roster.id,
                ).length;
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
                          className="w-16 rounded-lg border border-[#DDD3C3] px-1.5 py-0.5 text-[11px] font-bold outline-none focus:border-[#1C1917]"
                        />
                        <input
                          type="text"
                          autoFocus
                          value={editRosterClass}
                          onChange={(e) => setEditRosterClass(e.target.value)}
                          placeholder="班別"
                          className="min-w-0 flex-1 rounded-lg border border-[#DDD3C3] px-1.5 py-0.5 text-[11px] font-bold outline-none focus:border-[#1C1917]"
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
                          className="rounded bg-[#1C1917] px-2 py-0.5 text-[10px] font-bold text-white"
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
                      onClick={() => setActiveRosterId(roster.id)}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#CE8461]" />
                      <span className="truncate">{formatRosterLabel(roster)}</span>
                    </button>
                    <div className="flex items-center gap-0.5">
                      <span className="mr-0.5 text-[10px] tabular-nums text-[#8C7A6B]">{count}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingRosterId(roster.id);
                          setEditRosterYear(roster.academicYear);
                          setEditRosterClass(roster.className);
                        }}
                        title="編輯學年／班別名稱"
                        className="hidden rounded p-0.5 text-[#8C7A6B] hover:bg-white hover:text-[#1C1917] group-hover:inline-flex"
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
                        className="hidden rounded p-0.5 text-[#8C7A6B] hover:bg-white hover:text-[#1C1917] group-hover:inline-flex"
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
                        className="hidden rounded p-0.5 text-[#8C7A6B] hover:bg-rose-50 hover:text-[#D9381E] group-hover:inline-flex"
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
                                title="還原至活躍班別"
                                className="hidden rounded p-0.5 hover:bg-white hover:text-[#1C1917] group-hover:inline-flex"
                              >
                                <ArchiveRestore className="h-3 w-3" />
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
                                className="hidden rounded p-0.5 hover:bg-rose-50 hover:text-[#D9381E] group-hover:inline-flex"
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

        {/* 左側底部：跨學年模擬資料試用掣 ＋ 老師帳號資訊 */}
        <div className="hidden border-t border-[#EFE8DB] p-3 lg:block">
          <div className="mb-2">
            {rosterRegistry.dummyLessonIds.length === 0 ? (
              <button
                type="button"
                disabled={Boolean(dummyBusyLabel)}
                onClick={() => void handleSeedDummyData()}
                title="一鍵產生 25-26 4A（已封存）與 26-27 5B 跨學年模擬功課及 5 位假 Google 帳號學生，方便測試"
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#CE8461]/60 bg-[#FAF6EE] px-2.5 py-2 text-[11px] font-bold text-[#9A5B3E] transition hover:bg-[#FEF6E7] disabled:opacity-50"
              >
                {dummyBusyLabel ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="truncate">{dummyBusyLabel}</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>載入跨學年模擬資料</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                disabled={Boolean(dummyBusyLabel)}
                onClick={() => void handleClearDummyData()}
                className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-[11px] font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-50"
              >
                {dummyBusyLabel ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Trash2 className="h-3.5 w-3.5" />
                )}
                <span>清除模擬資料（{rosterRegistry.dummyLessonIds.length} 份）</span>
              </button>
            )}
          </div>

          {cloudEnabled && teacherEmail && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E7DFD1] bg-white px-3 py-2 text-xs">
              <div className="flex min-w-0 items-center gap-1.5 font-bold text-[#44403C]">
                <Cloud className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span className="truncate">{teacherEmail}</span>
              </div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                title="登出老師帳號"
                className="rounded-lg p-1 text-[#8C7A6B] transition hover:bg-rose-50 hover:text-[#D9381E]"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* 右側主工作區 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 頂部精簡工具列 */}
        <header className="sticky top-0 z-15 border-b border-[#E7DFD1] bg-[#FAF6EE]/92 px-5 py-3.5 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="flex flex-wrap items-center gap-2 text-lg font-black tracking-tight text-[#1C1917]">
                <span>
                  {activeTab === 'assignments'
                    ? '互動課堂功課（Live）'
                    : activeTab === 'batch'
                      ? '已做卷批次批改（Batch）'
                      : '跨功課全學期成績總表'}
                </span>
                {activeRosterObj && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#CE8461]/15 px-2.5 py-0.5 text-xs font-extrabold text-[#9A5B3E]">
                    {formatRosterLabel(activeRosterObj)}
                    {activeRosterObj.archived && '（已封存）'}
                  </span>
                )}
              </h1>
              <p className="text-xs text-[#8C7A6B]">
                {activeTab === 'assignments'
                  ? `共 ${rosterFilteredSummaries.length} 份互動功課 · 派發 QR 讓學生即時作答並同步批改`
                  : activeTab === 'batch'
                    ? `共 ${rosterFilteredSummaries.length} 項批次批改任務 · 一次上載多份已掃描學生 PDF，基準卷套框批改，學生掃碼唯獨查卷`
                    : `目前顯示 ${rosterFilteredSummaries.length} 份功課 · 選擇左側學年／班別可獨立查看該班跨功課成績`}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {(activeTab === 'assignments' || activeTab === 'batch') && (
                <>
                  <div className="relative hidden sm:block">
                    <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8C7A6B]" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="搜尋功課名稱或 Code…"
                      className="w-52 rounded-xl border border-[#E7DFD1] bg-white py-2 pr-3 pl-8 text-xs font-medium text-[#1C1917] outline-none focus:border-[#CE8461]"
                    />
                  </div>
                  <div className="inline-flex items-center rounded-xl border border-[#E7DFD1] bg-white p-0.5">
                    <button
                      type="button"
                      onClick={() => setLayoutMode('table')}
                      title="Classkick 列表檢視"
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-bold transition ${
                        layoutMode === 'table'
                          ? 'bg-[#1C1917] text-white'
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
                          ? 'bg-[#1C1917] text-white'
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
                  className="hidden items-center gap-1.5 rounded-xl bg-[#1E3A5F] px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#162C49] lg:inline-flex"
                >
                  <FileStack className="h-4 w-4" />
                  批次匯入已做答卷
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setIsCreateOpen(true)}
                  className="hidden items-center gap-1.5 rounded-xl bg-[#2D6A4F] px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#23543E] lg:inline-flex"
                >
                  <Plus className="h-4 w-4" />
                  建立新功課
                </button>
              )}
            </div>
          </div>
        </header>

        {/* 主內容 */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6">
          {activeTab === 'gradebook' ? (
            <CourseworkGradebookView
              bundles={filteredGradebookBundles}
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
                className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white ${
                  activeTab === 'batch'
                    ? 'bg-[#1E3A5F] hover:bg-[#162C49]'
                    : 'bg-[#1C1917] hover:bg-[#292524]'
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
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => void handleBatchExportSelectedExcel('merged')}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#2D6A4F] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#23543E] disabled:opacity-50"
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      {selectedLessonIds.length > 1 ? '合併單一 Excel' : '匯出 Excel'}
                    </button>
                    {selectedLessonIds.length > 1 && (
                      <button
                        type="button"
                        disabled={batchBusy}
                        onClick={() => void handleBatchExportSelectedExcel('zip')}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#2D6A4F]/40 bg-white px-3 py-1.5 text-xs font-bold text-[#2D6A4F] shadow-2xs transition hover:bg-emerald-50 disabled:opacity-50"
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                        打包 ZIP（每份獨立）
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={batchBusy}
                      onClick={() => void handleBatchDeleteSelected()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#D9381E] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#B82D16] disabled:opacity-50"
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

            <div className="overflow-x-auto rounded-2xl border border-[#E7DFD1] bg-white shadow-2xs">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#E7DFD1] bg-[#FAF6EE] text-[11px] font-extrabold text-[#8C7A6B]">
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
                    <th className="px-3 py-3">功課名稱</th>
                    <th className="px-3 py-3">Work Code</th>
                    <th className="px-3 py-3 text-center">頁數 / 學生</th>
                    <th className="hidden px-3 py-3 md:table-cell">最後更新</th>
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
                            onClick={() => void openLesson(summary.lesson.id, 'grading', 'matrix')}
                            className="flex items-center gap-2 text-left text-sm font-extrabold text-[#1C1917] hover:text-[#CE8461]"
                          >
                            <BookOpen className="h-4 w-4 shrink-0 text-[#CE8461]" />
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
                                className="rounded-md border border-[#E7DFD1] bg-[#FAF6EE] px-1.5 py-0.5 text-[10px] font-bold text-[#6E6259] outline-none hover:border-[#CE8461]"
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
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => void handleCopyLink(summary.lesson.workCode)}
                          title="點擊複製學生入座連結"
                          className="rounded-lg bg-[#FAF6EE] px-2 py-1 font-mono text-xs font-extrabold text-[#1C1917] ring-1 ring-[#E7DFD1] transition hover:bg-[#EFE7DA]"
                        >
                          {summary.lesson.workCode}
                        </button>
                      </td>
                      <td className="px-3 py-3 text-center text-xs font-bold text-[#57534E] tabular-nums">
                        {summary.pageCount} 頁 · {summary.studentCount} 位
                      </td>
                      <td className="hidden px-3 py-3 text-xs font-medium text-[#8C7A6B] tabular-nums md:table-cell">
                        {formatShortDate(summary.lastUpdatedAt)}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(openingKey)}
                            onClick={() =>
                              void openLesson(summary.lesson.id, 'grading', 'matrix')
                            }
                            title="開啟 Classkick 風格全班總覽矩陣（VIEW WORK）"
                            className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#162C49] disabled:opacity-60"
                          >
                            {isOpeningMatrix ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Eye className="h-3.5 w-3.5" />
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
                            className="inline-flex items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-1.5 text-xs font-bold text-[#44403C] transition hover:bg-[#FAF6EE] disabled:opacity-60"
                          >
                            {isOpeningPrep ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Pencil className="h-3.5 w-3.5" />
                            )}
                            <span className="hidden sm:inline">
                              {isOpeningPrep ? '載入中…' : '備課'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setQrSummary(summary)}
                            title="派發學生連結與 QR Code（ASSIGN）"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#57534E] transition hover:bg-[#FAF6EE] hover:text-[#1C1917]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleExportSingleLessonExcel(summary.lesson.id)}
                            title="匯出此功課多工作表 Excel 成績表（含唯讀查簿連結）"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#2D6A4F] transition hover:bg-emerald-50"
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5" />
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
                            onClick={() => void handleDuplicate(summary.lesson.id)}
                            title="複製功課"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#8C7A6B] transition hover:bg-[#FAF6EE] hover:text-[#1C1917]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(summary)}
                            title="刪除功課"
                            className="rounded-xl border border-[#E7DFD1] bg-white p-1.5 text-[#8C7A6B] transition hover:bg-rose-50 hover:text-[#D9381E]"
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
        </main>
      </div>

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
    </div>
  );
}
