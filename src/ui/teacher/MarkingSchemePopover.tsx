import { ClipboardList, Pencil, X } from 'lucide-react';
import type { AnswerZone } from '@/core';

interface MarkingSchemePopoverProps {
  zone: AnswerZone;
  onEdit: () => void;
  onClose: () => void;
}

/**
 * 側邊浮動評分準則視窗（點擊題號旁「📋 評分準則」即彈出，再點即收起，不阻擋書寫）。
 * Phase 2 供母版講解頁使用；Phase 4 將於單人批改頁與按題批改頁共用同一元件。
 */
export function MarkingSchemePopover({
  zone,
  onEdit,
  onClose,
}: MarkingSchemePopoverProps) {
  const schemeText = zone.markingScheme?.text?.trim() ?? '';
  const refImg = zone.markingScheme?.referenceImageUrl?.trim() ?? '';

  return (
    <aside className="fixed top-20 right-4 z-30 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-3xl border border-amber-200 bg-white/95 shadow-2xl backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-amber-100 bg-amber-50/90 px-4 py-3">
        <div className="flex items-center gap-2">
          <ClipboardList className="h-4 w-4 text-amber-700" />
          <span className="text-sm font-extrabold text-amber-950">
            {zone.label} 評分準則
          </span>
          <span className="rounded-lg bg-amber-200/70 px-1.5 py-0.5 text-[11px] font-bold text-amber-900">
            滿分 {zone.maxScore} 分
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="收起評分準則"
          className="rounded-lg p-1 text-amber-800/70 transition hover:bg-amber-200/50 hover:text-amber-950"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-80 space-y-3 overflow-y-auto p-4">
        {schemeText ? (
          <p className="whitespace-pre-wrap text-sm leading-relaxed text-slate-800">
            {schemeText}
          </p>
        ) : (
          <p className="text-xs italic text-slate-400">
            此題尚未填寫 Marking Scheme，點擊下方按鈕即可輸入或貼上評分要點。
          </p>
        )}

        {refImg && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <img
              src={refImg}
              alt={`${zone.label} 評分參考圖`}
              className="max-h-48 w-full object-contain"
            />
          </div>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-4 py-2.5">
        <button
          type="button"
          onClick={onEdit}
          className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
        >
          <Pencil className="h-3.5 w-3.5" />
          編輯此題準則
        </button>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-200/60"
        >
          收起
        </button>
      </div>
    </aside>
  );
}
