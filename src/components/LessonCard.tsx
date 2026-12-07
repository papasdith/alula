import {
  Clock,
  Copy,
  FileSpreadsheet,
  FileText,
  Hand,
  Link2,
  Pencil,
  PenTool,
  QrCode,
  SlidersHorizontal,
  Trash2,
  Users,
} from 'lucide-react';
import type { LessonSummary } from '@/core';

export interface LessonCardProps {
  summary: LessonSummary;
  onOpenPrep: (lessonId: string) => void;
  onOpenGrading: (lessonId: string) => void;
  onEdit: (summary: LessonSummary) => void;
  onDuplicate: (lessonId: string) => void;
  onDelete: (summary: LessonSummary) => void;
  onCopyLink: (workCode: string) => void;
  onShowQrCode: (summary: LessonSummary) => void;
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
  onOpenPrep,
  onOpenGrading,
  onEdit,
  onDuplicate,
  onDelete,
  onCopyLink,
  onShowQrCode,
  onExportExcelPlaceholder,
}: LessonCardProps) {
  const { lesson, documentCount, pageCount, studentCount, needHelpCount, lastUpdatedAt } = summary;

  return (
    <article className="group flex flex-col justify-between rounded-3xl border border-slate-200/90 bg-white p-5 shadow-xs transition hover:border-[#1E3A5F]/45 hover:shadow-md">
      <div>
        <div className="mb-3 flex items-start justify-between gap-3">
          <span className="inline-flex items-center rounded-xl bg-[#E8EEF5] px-3 py-1 font-mono text-xs font-extrabold tracking-wider text-[#1E3A5F] ring-1 ring-[#1E3A5F]/15">
            {lesson.workCode}
          </span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onEdit(summary)}
              title="修改功課名稱或 Code"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-[#1E3A5F]"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDuplicate(lesson.id)}
              title="複製功課"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-[#1E3A5F]"
            >
              <Copy className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(summary)}
              title="刪除功課"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-[#FDECE9] hover:text-[#D9381E]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <h3 className="mb-4 line-clamp-2 text-base font-bold text-[#1C2430]">
          {lesson.title}
        </h3>

        <div className="mb-5 grid grid-cols-3 gap-2 rounded-2xl bg-[#F2F2F7] p-3 text-xs">
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-slate-500">
              <FileText className="h-3.5 w-3.5" /> 文件／頁
            </span>
            <span className="font-bold text-[#1C2430]">
              {documentCount} 份 · {pageCount} 頁
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-slate-500">
              <Users className="h-3.5 w-3.5" /> 學生人數
            </span>
            <span className="flex items-center gap-1.5 font-bold text-[#1C2430]">
              {studentCount} 人
              {needHelpCount > 0 && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FEF6E7] px-1.5 py-0.5 text-[10px] font-bold text-[#9A5B13]">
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

      <div className="space-y-2">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onOpenGrading(lesson.id)}
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#D9381E] px-3 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#B82D16]"
          >
            <PenTool className="h-3.5 w-3.5" />
            進入批改工作台
          </button>
          <button
            type="button"
            onClick={() => onOpenPrep(lesson.id)}
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl bg-[#1E3A5F] px-3 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#162C49]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            備課與框題
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onShowQrCode(summary)}
            title="開啟學生掃碼入座 QR Code（支援投屏與下載 PNG）"
            className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-[#1E3A5F]/25 bg-[#E8EEF5] px-3 py-2 text-xs font-bold text-[#1E3A5F] transition hover:bg-[#DCE6F2]"
          >
            <QrCode className="h-3.5 w-3.5" />
            QR 入座
          </button>
          <button
            type="button"
            onClick={() => onCopyLink(lesson.workCode)}
            title="一鍵複製學生入座連結"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#1E3A5F] transition hover:bg-[#F2F2F7]"
          >
            <Link2 className="h-3.5 w-3.5" />
            複製連結
          </button>
          <button
            type="button"
            onClick={() => onExportExcelPlaceholder(lesson.title)}
            title="匯出全班分數 Excel（Phase 6 開放）"
            className="inline-flex items-center gap-1 rounded-2xl border border-[#95D5B2] bg-[#E8F5EE] px-3 py-2 text-xs font-bold text-[#2D6A4F] transition hover:bg-[#D8EFE2]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Excel
          </button>
        </div>
      </div>
    </article>
  );
}
