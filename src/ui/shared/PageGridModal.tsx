import { ChevronLeft, ChevronRight, FilePlus2, Trash2, X } from 'lucide-react';
import type { Page } from '@/core';

interface PageGridModalProps {
  documentTitle: string;
  pages: Page[];
  activePageId: string | null;
  editable?: boolean;
  onSelectPage: (pageId: string) => void;
  onMovePage?: (pageId: string, delta: -1 | 1) => void;
  onDeletePage?: (pageId: string) => void;
  onAddBlankPage?: (style: 'lined' | 'plain') => void;
  onClose: () => void;
}

export function PageGridModal({
  documentTitle,
  pages,
  activePageId,
  editable = false,
  onSelectPage,
  onMovePage,
  onDeletePage,
  onAddBlankPage,
  onClose,
}: PageGridModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              頁面總覽 · {documentTitle}
            </h2>
            <p className="text-xs text-slate-500">
              共 {pages.length} 頁{editable ? '（可快速跳頁、前移／後移排序、刪頁或加空白頁）' : '（點擊任意頁面即可快速跳頁）'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {editable && onAddBlankPage && (
              <>
                <button
                  type="button"
                  onClick={() => onAddBlankPage('lined')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                >
                  <FilePlus2 className="h-3.5 w-3.5" />
                  + 橫線空白頁
                </button>
                <button
                  type="button"
                  onClick={() => onAddBlankPage('plain')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  + 純白頁
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-50 p-5">
          {pages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              此文件目前沒有頁面，請先新增空白頁或從「文件管理」上載 PDF／圖片。
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
              {pages.map((page, index) => {
                const isActive = page.id === activePageId;
                return (
                  <div
                    key={page.id}
                    className={`flex flex-col overflow-hidden rounded-2xl border bg-white transition ${
                      isActive
                        ? 'border-indigo-500 ring-2 ring-indigo-200'
                        : 'border-slate-200 hover:border-indigo-300'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectPage(page.id);
                        onClose();
                      }}
                      className="relative aspect-[1/1.38] w-full overflow-hidden bg-slate-100"
                    >
                      <img
                        src={page.baseImageUrl}
                        alt={`第 ${index + 1} 頁`}
                        loading="lazy"
                        className="h-full w-full object-contain"
                      />
                      <span
                        className={`absolute top-2 left-2 rounded-lg px-2 py-0.5 text-[11px] font-bold shadow-xs ${
                          isActive
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-900/75 text-white'
                        }`}
                      >
                        P.{index + 1}
                      </span>
                    </button>

                    {editable && (
                      <div className="flex items-center justify-between border-t border-slate-100 px-2 py-1.5">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => onMovePage?.(page.id, -1)}
                            title="前移一頁"
                            className="rounded-lg p-1 text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
                          >
                            <ChevronLeft className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={index === pages.length - 1}
                            onClick={() => onMovePage?.(page.id, 1)}
                            title="後移一頁"
                            className="rounded-lg p-1 text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
                          >
                            <ChevronRight className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`確定要刪除第 ${index + 1} 頁及其答題區嗎？`)) {
                              onDeletePage?.(page.id);
                            }
                          }}
                          title="刪除此頁"
                          className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
