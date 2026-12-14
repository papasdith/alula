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
  const isBatch = lesson.mode === 'batch';

  return (
    <article className="alula-card alula-card-hover flex flex-col justify-between rounded-[12px] p-5">
      <div>
        <div className="mb-3 flex items-start justify-between gap-3">
          <span className="inline-flex items-center rounded-[6px] border border-[#E4E3DD] bg-[#F4F3EF] px-2.5 py-0.5 font-mono text-xs font-bold tracking-wider text-[#383B38]">
            {lesson.workCode}
          </span>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onEdit(summary)}
              title="修改功課名稱或 Code"
              className="rounded-[6px] p-1.5 text-[#525552] transition hover:bg-[#F4F3EF] hover:text-[#272A27]"
            >
              <Pencil className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDuplicate(lesson.id)}
              title="複製功課"
              className="rounded-[6px] p-1.5 text-[#525552] transition hover:bg-[#F4F3EF] hover:text-[#272A27]"
            >
              <Copy className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(summary)}
              title="刪除功課"
              className="rounded-[6px] p-1.5 text-[#525552] transition hover:bg-[#FCF6F5] hover:text-[#B55647]"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>

        <h3 className="mb-4 line-clamp-2 text-base font-bold text-[#272A27]">
          {lesson.title}
        </h3>

        <div className="mb-4 grid grid-cols-3 gap-2 rounded-[8px] border border-[#ECECE7] bg-[#F8F9F7] p-3 text-xs">
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-[#525552]">
              <FileText className="h-3.5 w-3.5" /> 文件／頁
            </span>
            <span className="font-bold text-[#272A27]">
              {documentCount} 份 · {pageCount} 頁
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-[#525552]">
              <Users className="h-3.5 w-3.5" /> 學生人數
            </span>
            <span className="flex items-center gap-1.5 font-bold text-[#272A27]">
              {studentCount} 人
              {needHelpCount > 0 && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FDF5EC] px-1.5 py-0.5 text-[10px] font-bold text-[#8A5432]">
                  <Hand className="h-2.5 w-2.5" />
                  {needHelpCount}
                </span>
              )}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="flex items-center gap-1 text-[#525552]">
              <Clock className="h-3.5 w-3.5" /> 最後更新
            </span>
            <span className="font-bold text-[#272A27]">
              {formatUpdatedAt(lastUpdatedAt)}
            </span>
          </div>
        </div>
      </div>

      <div className="space-y-2 border-t border-dashed border-[#E6E5DF] pt-4">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => onOpenGrading(lesson.id)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-[8px] px-3 py-2 text-xs font-bold text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition active:scale-[0.99] ${
              isBatch
                ? 'bg-[#6C7278] hover:bg-[#5B6167]'
                : 'bg-[#537B9C] hover:bg-[#456987]'
            }`}
          >
            <PenTool className="h-3.5 w-3.5" />
            全班總覽與批改
          </button>
          <button
            type="button"
            onClick={() => onOpenPrep(lesson.id)}
            className="inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-[#DCDCD5] bg-white px-3 py-2 text-xs font-bold text-[#272A27] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-[#537B9C]" />
            備課與框題
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onShowQrCode(summary)}
            title="開啟學生掃碼入座 QR Code（支援投屏與下載 PNG）"
            className="inline-flex items-center justify-center gap-1 rounded-[7px] border border-[#E4E3DD] bg-[#F8F9F7] px-2 py-1.5 text-xs font-medium text-[#383B38] transition hover:border-[#BDBDB4] hover:bg-white"
          >
            <QrCode className="h-3.5 w-3.5 text-[#525552]" />
            QR 入座
          </button>
          <button
            type="button"
            onClick={() => onCopyLink(lesson.workCode)}
            title="一鍵複製學生入座連結"
            className="inline-flex items-center justify-center gap-1 rounded-[7px] border border-[#E4E3DD] bg-[#F8F9F7] px-2 py-1.5 text-xs font-medium text-[#383B38] transition hover:border-[#BDBDB4] hover:bg-white"
          >
            <Link2 className="h-3.5 w-3.5 text-[#525552]" />
            複製連結
          </button>
          <button
            type="button"
            onClick={() => onExportExcelPlaceholder(lesson.title)}
            title="匯出此功課 Excel 成績表"
            className="inline-flex items-center justify-center gap-1 rounded-[7px] border border-[#E4E3DD] bg-[#F8F9F7] px-2 py-1.5 text-xs font-medium text-[#383B38] transition hover:border-[#BDBDB4] hover:bg-white"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 text-[#537B9C]" />
            Excel
          </button>
        </div>
      </div>
    </article>
  );
}
