import { ChevronLeft, ChevronRight, FilePlus2, Trash2 } from 'lucide-react';
import type { Page } from '@/core';

export interface PageOrganizerViewProps {
  documentTitle: string;
  pages: Page[];
  activePageId: string | null;
  onJumpToPage: (pageId: string) => void;
  onMovePage: (pageId: string, delta: -1 | 1) => void;
  onDeletePage: (pageId: string) => void;
  onAddBlankPage: (style: 'lined' | 'plain') => void;
}

/**
 * 📑 頁面整理全頁視圖（還原雛形設計：上載多頁 PDF 後一眼看清每頁分頁、前移／後移排序、刪頁與加空白頁）
 */
export function PageOrganizerView({
  documentTitle,
  pages,
  activePageId,
  onJumpToPage,
  onMovePage,
  onDeletePage,
  onAddBlankPage,
}: PageOrganizerViewProps) {
  return (
    <div className="flex-1 overflow-y-auto bg-[#F2F2F7] p-4 sm:p-6">
      <div className="mx-auto max-w-6xl space-y-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-[#383B38]">
              📑 頁面整理 — {documentTitle}（共 {pages.length} 頁）
            </h2>
            <p className="text-xs text-slate-500">
              點擊任意頁面縮圖即跳入解題；可直接前移／後移頁碼次序或刪除空白多餘頁
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onAddBlankPage('lined')}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#F2F3F0] px-3 py-1.5 text-xs font-bold text-[#383B38] hover:bg-[#E8EAE5]"
            >
              <FilePlus2 className="h-3.5 w-3.5" />
              + 橫線空白頁
            </button>
            <button
              type="button"
              onClick={() => onAddBlankPage('plain')}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              + 純白頁
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
          {pages.map((p, idx) => {
            const isActive = p.id === activePageId;
            return (
              <div
                key={p.id}
                className={`flex flex-col gap-2 rounded-2xl border-2 bg-[#F8F9FB] p-2.5 transition ${
                  isActive ? 'border-[#383B38]' : 'border-slate-200 hover:border-[#383B38]/45'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onJumpToPage(p.id)}
                  className="relative aspect-[1/1.4] w-full overflow-hidden rounded-xl border border-slate-200 bg-white"
                >
                  <img
                    src={p.baseImageUrl}
                    alt={`第 ${idx + 1} 頁`}
                    loading="lazy"
                    className="h-full w-full object-contain"
                  />
                  <span className="absolute top-1.5 left-1.5 rounded-md bg-[#6C7278]/90 px-2 py-0.5 text-[11px] font-bold text-white">
                    P.{idx + 1}
                  </span>
                </button>
                <div className="flex items-center justify-between gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMovePage(p.id, -1)}
                    className="inline-flex flex-1 items-center justify-center gap-0.5 rounded-lg border border-slate-200 bg-white py-1 text-xs font-bold text-slate-700 hover:bg-[#F2F3F0] disabled:opacity-35"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    前移
                  </button>
                  <button
                    type="button"
                    disabled={idx === pages.length - 1}
                    onClick={() => onMovePage(p.id, 1)}
                    className="inline-flex flex-1 items-center justify-center gap-0.5 rounded-lg border border-slate-200 bg-white py-1 text-xs font-bold text-slate-700 hover:bg-[#F2F3F0] disabled:opacity-35"
                  >
                    後移
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (window.confirm(`確定刪除第 ${idx + 1} 頁及其答題區嗎？`)) {
                        onDeletePage(p.id);
                      }
                    }}
                    title="刪除此頁"
                    className="rounded-lg bg-[#FDECE9] p-1.5 text-[#B55647] hover:bg-[#FADBD5]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
