import {
  ArrowRight,
  Clock,
  Copy,
  FileSpreadsheet,
  FileText,
  Hand,
  Link2,
  Pencil,
  Trash2,
  Users,
} from 'lucide-react';
import type { LessonSummary } from '@/core';

interface LessonCardProps {
  summary: LessonSummary;
  onOpen: (lessonId: string) => void;
  onEdit: (summary: LessonSummary) => void;
  onDuplicate: (lessonId: string) => void;
  onDelete: (summary: LessonSummary) => void;
  onCopyLink: (workCode: string) => void;
  onExportExcelPlaceholder: (title: string) => void;
}

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '剛剛';
  return date.toLocaleString('zh-HK', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LessonCard({
  summary,
  onOpen,
  onEdit,
  onDuplicate,
  onDelete,
  onCopyLink,
  onExportExcelPlaceholder,
}: LessonCardProps) {
  const { lesson, documentCount, pageCount, studentCount, needHelpCount, lastUpdatedAt } = summary;

  return (
    <article className="group flex flex-col justify-between rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:border-indigo-300 hover:shadow-md">
      <div>
        <div className="mb-3 flex items-start justify-between gap-3">
          <span className="inline-flex items-center rounded-xl bg-indigo-50 px-3 py-1 font-mono text-xs font-extrabold tracking-wider text-indigo-700 ring-1 ring-indigo-200/70">
            {lesson.workCode}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onEdit(summary)}
              title="修改功課名稱或 Code"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDuplicate(lesson.id)}
              title="複製功課"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <Copy className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(summary)}
              title="刪除功課"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <h3 className="mb-4 line-clamp-2 text-base font-bold text-slate-900">
          {lesson.title}
        </h3>

        <div className="mb-5 grid grid-cols-3 gap-2 rounded-2xl bg-slate-50 p-3 text-xs">
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-slate-500">
              <FileText className="h-3.5 w-3.5" /> 文件／頁
            </span>
            <span className="font-bold text-slate-800">
              {documentCount} 份 · {pageCount} 頁
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-slate-500">
              <Users className="h-3.5 w-3.5" /> 學生人數
            </span>
            <span className="flex items-center gap-1.5 font-bold text-slate-800">
              {studentCount} 人
              {needHelpCount > 0 && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                  <Hand className="h-2.5 w-2.5" />
                  {needHelpCount}
                </span>
              )}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-slate-500">
              <Clock className="h-3.5 w-3.5" /> 最後更新
            </span>
            <span className="font-semibold text-slate-700">
              {formatUpdatedAt(lastUpdatedAt)}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => onOpen(lesson.id)}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
        >
          進入備課／解題
          <ArrowRight className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onCopyLink(lesson.workCode)}
          title="一鍵複製學生入座連結"
          className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <Link2 className="h-3.5 w-3.5 text-indigo-600" />
          學生連結
        </button>
        <button
          type="button"
          onClick={() => onExportExcelPlaceholder(lesson.title)}
          title="匯出全班分數 Excel（Phase 6 開放）"
          className="inline-flex items-center gap-1 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-3 py-2.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
        >
          <FileSpreadsheet className="h-3.5 w-3.5" />
          Excel
        </button>
      </div>
    </article>
  );
}
