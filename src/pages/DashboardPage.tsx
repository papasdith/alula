import { useCallback, useEffect, useMemo, useState } from 'react';
import { Cloud, LayoutGrid, List, LogOut, Plus, Search } from 'lucide-react';
import type { LessonSummary } from '@/core';
import { getSupabaseClient, isSupabaseConfigured, lessonRepo } from '@/core/storage';
import { LessonCard } from '@/components/LessonCard';
import { LessonFormModal } from '@/components/LessonFormModal';
import { LessonListRow } from '@/components/LessonListRow';
import { StudentJoinQrModal } from '@/components/StudentJoinQrModal';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

export function DashboardPage() {
  const summaries = useWorkspaceStore((s) => s.lessonSummaries);
  const isLoading = useWorkspaceStore((s) => s.isLoading);
  const setLoading = useWorkspaceStore((s) => s.setLoading);
  const setLessonSummaries = useWorkspaceStore((s) => s.setLessonSummaries);
  const openWorkspaceBundle = useWorkspaceStore((s) => s.openWorkspaceBundle);
  const showToast = useWorkspaceStore((s) => s.showToast);

  const [search, setSearch] = useState('');
  const [layoutMode, setLayoutMode] = useState<'grid' | 'list'>('grid');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingSummary, setEditingSummary] = useState<LessonSummary | null>(null);
  const [qrSummary, setQrSummary] = useState<LessonSummary | null>(null);
  const [teacherEmail, setTeacherEmail] = useState<string | null>(null);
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

  // 切換回分頁時自動重新整理學生人數與舉手數
  useEffect(() => {
    const onFocus = () => void refreshSummaries();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshSummaries]);

  const openLesson = async (lessonId: string, target: 'prep' | 'grading') => {
    setLoading(true);
    try {
      const bundle = await lessonRepo.getLessonWorkspace(lessonId);
      if (!bundle) {
        showToast('找不到該功課，請重新整理。', 'error');
        return;
      }
      openWorkspaceBundle(bundle, target);
    } finally {
      setLoading(false);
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
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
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

  return (
    <div className="min-h-screen bg-[#F6F2EA]">
      <header className="safe-top sticky top-0 z-20 border-b border-[#E7DFD1] bg-[#FAF6EE]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <img
              src="/alula-logo.jpg"
              alt="Alula"
              className="h-12 w-12 rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE] object-cover shadow-2xs"
            />
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-[#1C1917]">
                Alula · 老師總管理後台
              </h1>
              <p className="text-xs text-[#6E6259]">
                紙張與墨水工作區 · {cloudEnabled ? '雲端即時同步中' : '本機離線試用模式'}（共 {summaries.length} 份功課）
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {cloudEnabled && teacherEmail && (
              <div className="hidden items-center gap-2 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs font-bold text-emerald-800 sm:inline-flex">
                <Cloud className="h-3.5 w-3.5 text-emerald-600" />
                <span className="max-w-44 truncate">{teacherEmail}</span>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  title="登出老師帳號"
                  className="ml-1 rounded-lg p-1 text-emerald-700 transition hover:bg-emerald-200/60"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#1E3A5F] px-4 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#162C49]"
            >
              <Plus className="h-4 w-4" />
              建立新功課
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-5 py-7">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜尋功課名稱或 Work Code（如 CHI-842）..."
              className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pr-4 pl-10 text-sm text-[#1C2430] shadow-2xs outline-none transition focus:border-[#1E3A5F]"
            />
          </div>
          <div className="flex items-center gap-3">
            <p className="hidden text-xs text-slate-500 lg:block">
              示範功課 CHI-842 已內建 6 位學生卷面、模擬批改與 DSE 評分準則
            </p>
            <div className="inline-flex items-center rounded-xl border border-slate-200 bg-white p-1 shadow-2xs">
              <button
                type="button"
                onClick={() => setLayoutMode('grid')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  layoutMode === 'grid'
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-slate-600 hover:text-[#1E3A5F]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                卡片
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('list')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                  layoutMode === 'list'
                    ? 'bg-[#1E3A5F] text-white'
                    : 'text-slate-600 hover:text-[#1E3A5F]'
                }`}
              >
                <List className="h-3.5 w-3.5" />
                清單
              </button>
            </div>
          </div>
        </div>

        {isLoading && summaries.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center text-sm text-slate-500">
            正在載入功課清單...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center">
            <p className="mb-3 text-sm font-semibold text-slate-700">
              {search ? '找不到符合條件的功課' : '尚未建立任何功課'}
            </p>
            <button
              type="button"
              onClick={() => setIsCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-2xl bg-[#1E3A5F] px-4 py-2 text-sm font-semibold text-white hover:bg-[#162C49]"
            >
              <Plus className="h-4 w-4" />
              建立第一份功課
            </button>
          </div>
        ) : layoutMode === 'list' ? (
          <div className="overflow-x-auto rounded-3xl border border-slate-200/90 bg-white shadow-xs">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-[#F8F9FB] text-xs font-bold text-slate-500">
                  <th className="px-4 py-3">Work Code</th>
                  <th className="px-4 py-3">功課名稱</th>
                  <th className="px-3 py-3">文件／頁</th>
                  <th className="px-3 py-3">學生人數</th>
                  <th className="px-4 py-3 text-right">快捷操作</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((summary) => (
                  <LessonListRow
                    key={summary.lesson.id}
                    summary={summary}
                    onOpenPrep={(id) => void openLesson(id, 'prep')}
                    onOpenGrading={(id) => void openLesson(id, 'grading')}
                    onEdit={setEditingSummary}
                    onDuplicate={(id) => void handleDuplicate(id)}
                    onDelete={(s) => void handleDelete(s)}
                    onCopyLink={(code) => void handleCopyLink(code)}
                    onShowQrCode={setQrSummary}
                    onExportExcelPlaceholder={(title) =>
                      showToast(`「${title}」全班多工作表 Excel 匯出將於 Phase 6 開放。`, 'info')
                    }
                  />
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((summary) => (
              <LessonCard
                key={summary.lesson.id}
                summary={summary}
                onOpenPrep={(id) => void openLesson(id, 'prep')}
                onOpenGrading={(id) => void openLesson(id, 'grading')}
                onEdit={setEditingSummary}
                onDuplicate={(id) => void handleDuplicate(id)}
                onDelete={(s) => void handleDelete(s)}
                onCopyLink={(code) => void handleCopyLink(code)}
                onShowQrCode={setQrSummary}
                onExportExcelPlaceholder={(title) =>
                  showToast(`「${title}」全班多工作表 Excel 匯出將於 Phase 6 開放。`, 'info')
                }
              />
            ))}
          </div>
        )}
      </main>

      {isCreateOpen && (
        <LessonFormModal
          mode="create"
          onRequestCode={() => lessonRepo.suggestUniqueWorkCode('CHI')}
          onClose={() => setIsCreateOpen(false)}
          onSubmit={handleCreate}
        />
      )}

      {editingSummary && (
        <LessonFormModal
          mode="edit"
          initialTitle={editingSummary.lesson.title}
          initialWorkCode={editingSummary.lesson.workCode}
          onRequestCode={() => lessonRepo.suggestUniqueWorkCode('CHI')}
          onClose={() => setEditingSummary(null)}
          onSubmit={(values) => handleEdit(editingSummary.lesson.id, values)}
        />
      )}

      {qrSummary && (
        <StudentJoinQrModal
          lessonTitle={qrSummary.lesson.title}
          workCode={qrSummary.lesson.workCode}
          onCopySuccess={(code) => showToast(`已複製學生入座連結：${code}`, 'success')}
          onClose={() => setQrSummary(null)}
        />
      )}
    </div>
  );
}
