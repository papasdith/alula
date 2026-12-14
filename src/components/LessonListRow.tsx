import {
  Copy,
  FileSpreadsheet,
  Hand,
  Link2,
  Pencil,
  PenTool,
  QrCode,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import type { LessonSummary } from '@/core';

export interface LessonListRowProps {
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

function formatUpdated(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '剛剛';
  return date.toLocaleString('zh-HK', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function LessonListRow({
  summary,
  onOpenPrep,
  onOpenGrading,
  onEdit,
  onDuplicate,
  onDelete,
  onCopyLink,
  onShowQrCode,
  onExportExcelPlaceholder,
}: LessonListRowProps) {
  const { lesson, documentCount, pageCount, studentCount, needHelpCount, lastUpdatedAt } = summary;

  return (
    <tr className="border-b border-slate-100 bg-white transition last:border-b-0 hover:bg-[#F8F9FB]">
      <td className="px-4 py-3.5 align-middle">
        <span className="inline-flex rounded-lg bg-[#F2F3F0] px-2.5 py-1 font-mono text-xs font-extrabold text-[#383B38]">
          {lesson.workCode}
        </span>
      </td>
      <td className="px-4 py-3.5 align-middle">
        <p className="font-bold text-[#1C2430]">{lesson.title}</p>
        <p className="text-[11px] text-slate-400">最後更新：{formatUpdated(lastUpdatedAt)}</p>
      </td>
      <td className="px-3 py-3.5 align-middle text-xs font-semibold text-slate-700 whitespace-nowrap">
        {documentCount} 份 · {pageCount} 頁
      </td>
      <td className="px-3 py-3.5 align-middle text-xs font-semibold text-slate-700 whitespace-nowrap">
        <span className="inline-flex items-center gap-1.5">
          {studentCount} 人
          {needHelpCount > 0 && (
            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#FEF6E7] px-1.5 py-0.5 text-[10px] font-bold text-[#9A5B13]">
              <Hand className="h-2.5 w-2.5" />
              {needHelpCount}
            </span>
          )}
        </span>
      </td>
      <td className="px-4 py-3.5 text-right align-middle whitespace-nowrap">
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onOpenGrading(lesson.id)}
            className="inline-flex items-center gap-1 rounded-xl bg-[#B55647] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#9E473A]"
          >
            <PenTool className="h-3.5 w-3.5" />
            批改
          </button>
          <button
            type="button"
            onClick={() => onOpenPrep(lesson.id)}
            className="inline-flex items-center gap-1 rounded-xl bg-[#666B70] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#555A5F]"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            備課
          </button>
          <button
            type="button"
            onClick={() => onShowQrCode(summary)}
            title="顯示學生入座 QR Code"
            className="rounded-lg border border-[#383B38]/25 bg-[#F2F3F0] p-1.5 text-[#383B38] hover:bg-[#E8EAE5]"
          >
            <QrCode className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onCopyLink(lesson.workCode)}
            title="複製學生入座連結"
            className="rounded-lg border border-slate-200 p-1.5 text-[#383B38] hover:bg-[#F2F2F7]"
          >
            <Link2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onExportExcelPlaceholder(lesson.title)}
            title="匯出 Excel（Phase 6）"
            className="rounded-lg border border-[#95D5B2] bg-[#E8F5EE] p-1.5 text-[#2D6A4F] hover:bg-[#D8EFE2]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onEdit(summary)}
            title="修改名稱或 Code"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#383B38]"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDuplicate(lesson.id)}
            title="複製功課"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#383B38]"
          >
            <Copy className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onDelete(summary)}
            title="刪除功課"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-[#FDECE9] hover:text-[#B55647]"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      </td>
    </tr>
  );
}
