import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Cloud,
  Copy,
  Eye,
  FileSpreadsheet,
  FolderOpen,
  Hand,
  LayoutGrid,
  List,
  LogOut,
  Pencil,
  Plus,
  QrCode,
  Search,
  TableProperties,
  Trash2,
} from 'lucide-react';
import type { LessonSummary } from '@/core';
import {
  exportCrossLessonGradebookExcel,
  exportLessonExcelReport,
  exportLessonsExcelZip,
} from '@/core/exportExcel';
import {
  getSupabaseClient,
  isSupabaseConfigured,
  lessonRepo,
  type LessonWorkspaceBundle,
} from '@/core/storage';
import { CourseworkGradebookView } from '@/components/CourseworkGradebookView';
import { LessonCard } from '@/components/LessonCard';
import { LessonFormModal } from '@/components/LessonFormModal';
import { StudentJoinQrModal } from '@/components/StudentJoinQrModal';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

type DashboardTab = 'assignments' | 'gradebook';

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
  const showToast = useWorkspaceStore((s) => s.showToast);

  const [activeTab, setActiveTab] = useState<DashboardTab>('assignments');
  const [search, setSearch] = useState('');
  const [layoutMode, setLayoutMode] = useState<'table' | 'grid'>('table');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingSummary, setEditingSummary] = useState<LessonSummary | null>(null);
  const [qrSummary, setQrSummary] = useState<LessonSummary | null>(null);
  const [teacherEmail, setTeacherEmail] = useState<string | null>(null);

  const [gradebookBundles, setGradebookBundles] = useState<LessonWorkspaceBundle[]>([]);
  const [gradebookLoading, setGradebookLoading] = useState(false);
  const [selectedLessonIds, setSelectedLessonIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);

  const cloudEnabled = isSupabaseConfigured();

  useEffect(() => {
    if (!cloudEnabled) return;
    const sb = getSupabaseClient();
    if (!sb) return;
    void sb.auth.getUser().then(({ data }) => {
      setTeacherEmail(data.user?.email ?? null);
    });
  }, [cloudEnabled]);

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (!sb) return;
    await sb.auth.signOut();
    showToast('已登出老師帳號', 'info');
  };

  const refreshSummaries = useCallback(async () => {
    setLoading(true);
    try {
      const list = await lessonRepo.listLessonSummaries();
      setLessonSummaries(list);
    } finally {
      setLoading(false);
    }
  }, [setLoading, setLessonSummaries]);

  useEffect(() => {
    void refreshSummaries();
  }, [refreshSummaries]);

  useEffect(() => {
    const onFocus = () => void refreshSummaries();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshSummaries]);

  const loadAllGradebookBundles = useCallback(async () => {
    if (summaries.length === 0) {
      setGradebookBundles([]);
      return;
    }
    setGradebookLoading(true);
    try {
      const results = await Promise.all(
        summaries.map((s) => lessonRepo.getLessonWorkspace(s.lesson.id)),
      );
      setGradebookBundles(results.filter((b): b is LessonWorkspaceBundle => b !== null));
    } finally {
      setGradebookLoading(false);
    }
  }, [summaries]);

  useEffect(() => {
    if (activeTab === 'gradebook') {
      void loadAllGradebookBundles();
    }
  }, [activeTab, loadAllGradebookBundles]);

  const openLesson = async (
    lessonId: string,
    target: 'prep' | 'grading',
    initialGradingMode?: 'matrix' | 'single',
  ) => {
    setLoading(true);
    try {
      const bundle = await lessonRepo.getLessonWorkspace(lessonId);
      if (!bundle) {
        showToast('找不到該功課，請重新整理。', 'error');
        return;
      }
      openWorkspaceBundle(bundle, target, {
        ...(initialGradingMode ? { gradingViewMode: initialGradingMode } : {}),
      });
    } finally {
      setLoading(false);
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

  const handleExportFullGradebookExcel = async () => {
    try {
      await exportCrossLessonGradebookExcel(gradebookBundles, window.location.origin);
      showToast('已匯出全學期跨功課 Excel 查簿總表', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出 Excel 失敗', 'error');
    }
  };

  const handleCreate = async (values: { title: string; workCode: string }) => {
    try {
      const lesson = await lessonRepo.createLesson(values);
      await refreshSummaries();
      showToast(`已建立功課「${lesson.title}」（${lesson.workCode}）`, 'success');
      await openLesson(lesson.id, 'prep');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : '建立功課失敗', 'error');
      return false;
    }
  };

  const handleEdit = async (lessonId: string, values: { title: string; workCode: string }) => {
    try {
      await lessonRepo.updateLesson(lessonId, values);
      await refreshSummaries();
      showToast('已更新功課資料', 'success');
      return true;
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新失敗', 'error');
      return false;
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return summaries;
    return summaries.filter(
      (s) =>
        s.lesson.title.toLowerCase().includes(q) ||
        s.lesson.workCode.toLowerCase().includes(q),
    );
  }, [summaries, search]);

  const totalNeedHelp = useMemo(
    () => summaries.reduce((acc, s) => acc + s.needHelpCount, 0),
    [summaries],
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
            onClick={() => setIsCreateOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C1917] px-3 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#292524] lg:hidden"
          >
            <Plus className="h-3.5 w-3.5" />
            新增功課
          </button>
        </div>

        {/* 導覽選單 */}
        <nav className="flex gap-1.5 overflow-x-auto px-3 pb-2.5 lg:flex-1 lg:flex-col lg:gap-1 lg:px-3 lg:py-4">
          <button
            type="button"
            onClick={() => setActiveTab('assignments')}
            className={`inline-flex shrink-0 items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs font-extrabold transition lg:w-full ${
              activeTab === 'assignments'
                ? 'bg-[#1C1917] text-white shadow-2xs'
                : 'text-[#57534E] hover:bg-[#EFE8DB] hover:text-[#1C1917]'
            }`}
          >
            <span className="inline-flex items-center gap-2">
              <FolderOpen className="h-4 w-4" />
              所有功課（Coursework）
            </span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-black tabular-nums ${
                activeTab === 'assignments'
                  ? 'bg-white/20 text-white'
                  : 'bg-[#EFE8DB] text-[#6E6259]'
              }`}
            >
              {summaries.length}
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
        </nav>

        {/* 左側底部：老師帳號資訊與登出 */}
        {cloudEnabled && teacherEmail && (
          <div className="hidden border-t border-[#EFE8DB] p-3 lg:block">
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
          </div>
        )}
      </aside>

      {/* 右側主工作區 */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* 頂部精簡工具列 */}
        <header className="sticky top-0 z-15 border-b border-[#E7DFD1] bg-[#FAF6EE]/92 px-5 py-3.5 backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-lg font-black tracking-tight text-[#1C1917]">
                {activeTab === 'assignments' ? '所有功課（Coursework）' : '跨功課全學期成績總表'}
              </h1>
              <p className="text-xs text-[#8C7A6B]">
                {activeTab === 'assignments'
                  ? `共 ${summaries.length} 份功課 · 點擊「全班總覽」即時檢視全班縮圖與進度`
                  : '一眼查看每位學生跨功課作答與得分，點擊任意格仔即跳入紅筆批改'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              {activeTab === 'assignments' && (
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

              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="hidden items-center gap-1.5 rounded-xl bg-[#2D6A4F] px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#23543E] lg:inline-flex"
              >
                <Plus className="h-4 w-4" />
                建立新功課
              </button>
            </div>
          </div>
        </header>

        {/* 主內容 */}
        <main className="mx-auto w-full max-w-6xl flex-1 px-5 py-6">
          {activeTab === 'gradebook' ? (
            <CourseworkGradebookView
              bundles={gradebookBundles}
              loading={gradebookLoading}
              onRefresh={() => void loadAllGradebookBundles()}
              onExportExcel={() => void handleExportFullGradebookExcel()}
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
                {search ? '找不到符合條件的功課' : '尚未建立任何功課'}
              </p>
              <button
                type="button"
                onClick={() => setIsCreateOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C1917] px-4 py-2 text-xs font-bold text-white hover:bg-[#292524]"
              >
                <Plus className="h-4 w-4" />
                建立第一份功課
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
                    return (
                    <tr
                      key={summary.lesson.id}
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
                            onClick={() =>
                              void openLesson(summary.lesson.id, 'grading', 'matrix')
                            }
                            title="開啟 Classkick 風格全班總覽矩陣（VIEW WORK）"
                            className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A5F] px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#162C49]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">全班總覽</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void openLesson(summary.lesson.id, 'prep')}
                            title="備課與框選答題區（EDIT）"
                            className="inline-flex items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-1.5 text-xs font-bold text-[#44403C] transition hover:bg-[#FAF6EE]"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span className="hidden sm:inline">備課</span>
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
          onRequestCode={() => lessonRepo.suggestUniqueWorkCode('CHI')}
          onSubmit={(vals) => handleEdit(editingSummary.lesson.id, vals)}
          onClose={() => setEditingSummary(null)}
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
