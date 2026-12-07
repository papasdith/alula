import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Plus, Search } from 'lucide-react';
import type { LessonSummary } from '@/core';
import {
  copyStudentJoinLink,
  createNewLesson,
  deleteExistingLesson,
  duplicateExistingLesson,
  openLessonWorkspace,
  refreshDashboardSummaries,
  updateLessonMeta,
} from '@/features/dashboardFlow';
import { useTeacherStore } from '@/store/useTeacherStore';
import { LessonCard } from './LessonCard';
import { LessonFormModal } from './LessonFormModal';

export function TeacherDashboard() {
  const summaries = useTeacherStore((s) => s.lessonSummaries);
  const isLoading = useTeacherStore((s) => s.isLoading);
  const showToast = useTeacherStore((s) => s.showToast);

  const [search, setSearch] = useState('');
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editingSummary, setEditingSummary] = useState<LessonSummary | null>(null);

  useEffect(() => {
    void refreshDashboardSummaries();
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return summaries;
    return summaries.filter(
      (s) =>
        s.lesson.title.toLowerCase().includes(q) ||
        s.lesson.workCode.toLowerCase().includes(q),
    );
  }, [summaries, search]);

  const handleDelete = (summary: LessonSummary) => {
    const confirmed = window.confirm(
      `確定要刪除功課「${summary.lesson.title}」（${summary.lesson.workCode}）及其所有文件與頁面嗎？此操作無法還原。`,
    );
    if (confirmed) {
      void deleteExistingLesson(summary.lesson.id);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-20 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-sm">
              <BookOpen className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold tracking-tight text-slate-900">
                中文科互動工作紙 · 老師總管理後台
              </h1>
              <p className="text-xs text-slate-500">
                Phase 2 備課模式（本機自動儲存 · 共 {summaries.length} 份功課）
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setIsCreateOpen(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700"
          >
            <Plus className="h-4 w-4" />
            建立新功課
          </button>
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
              className="w-full rounded-2xl border border-slate-200 bg-white py-2.5 pr-4 pl-10 text-sm text-slate-900 shadow-2xs outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
            />
          </div>
          <p className="text-xs text-slate-500">
            提示：點擊任何功課即可進入「母版解題＋框選答題區＋評分準則」同頁備課區
          </p>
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
              className="inline-flex items-center gap-1.5 rounded-2xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700"
            >
              <Plus className="h-4 w-4" />
              立即建立第一份功課
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((summary) => (
              <LessonCard
                key={summary.lesson.id}
                summary={summary}
                onOpen={(id) => void openLessonWorkspace(id)}
                onEdit={setEditingSummary}
                onDuplicate={(id) => void duplicateExistingLesson(id)}
                onDelete={handleDelete}
                onCopyLink={(code) => void copyStudentJoinLink(code)}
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
          onClose={() => setIsCreateOpen(false)}
          onSubmit={(values) =>
            createNewLesson({ ...values, openImmediately: true })
          }
        />
      )}

      {editingSummary && (
        <LessonFormModal
          mode="edit"
          initialTitle={editingSummary.lesson.title}
          initialWorkCode={editingSummary.lesson.workCode}
          onClose={() => setEditingSummary(null)}
          onSubmit={(values) => updateLessonMeta(editingSummary.lesson.id, values)}
        />
      )}
    </div>
  );
}
