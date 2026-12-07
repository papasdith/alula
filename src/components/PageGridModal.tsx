import { ChevronLeft, ChevronRight, FilePlus2, Trash2, X } from 'lucide-react';
import type { LessonDocument, Page } from '@/core';

export interface PageGridModalProps {
  documents: LessonDocument[];
  pages: Page[];
  activeDocId: string | null;
  activePageId: string | null;
  editable?: boolean;
  onSelectPage: (docId: string, pageId: string) => void;
  onMovePage?: (pageId: string, delta: -1 | 1) => void;
  onDeletePage?: (pageId: string) => void;
  onAddBlankPage?: (style: 'lined' | 'plain') => void;
  onClose: () => void;
}

/**
 * 全功課頁面總覽（還原雛形按文件分組設計，支援 40+ 頁跨文件一鍵跳頁）
 */
export function PageGridModal({
  documents,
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
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C2430]/45 p-3 sm:p-5 backdrop-blur-xs"
    >
      <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <div>
            <h2 className="text-base font-bold text-[#1E3A5F]">田 頁面總覽（快速跳頁）</h2>
            <p className="text-xs text-slate-500">
              共 {documents.length} 份文件 · {pages.length} 頁（點擊任何縮圖即時跳轉）
            </p>
          </div>
          <div className="flex items-center gap-2">
            {editable && onAddBlankPage && (
              <>
                <button
                  type="button"
                  onClick={() => onAddBlankPage('lined')}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#E8EEF5] px-3 py-1.5 text-xs font-bold text-[#1E3A5F] hover:bg-[#DCE6F2]"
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
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto bg-[#F2F2F7] p-5">
          {documents.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
              尚未上載任何文件。
            </div>
          ) : (
            documents.map((doc) => {
              const docPages = pages
                .filter((p) => p.documentId === doc.id)
                .sort((a, b) => a.sortOrder - b.sortOrder);

              return (
                <section key={doc.id}>
                  <h3 className="mb-2.5 text-xs font-extrabold tracking-wide text-[#1E3A5F]">
                    {doc.title}（{docPages.length} 頁）
                  </h3>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                    {docPages.map((page, index) => {
                      const isActive = page.id === activePageId;
                      return (
                        <div
                          key={page.id}
                          className={`flex flex-col overflow-hidden rounded-2xl border-2 bg-white transition ${
                            isActive
                              ? 'border-[#1E3A5F] ring-2 ring-[#1E3A5F]/20'
                              : 'border-slate-200 hover:border-[#1E3A5F]/45'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onSelectPage(doc.id, page.id);
                              onClose();
                            }}
                            className="relative aspect-[1/1.36] w-full overflow-hidden bg-slate-50"
                          >
                            <img
                              src={page.baseImageUrl}
                              alt={`${doc.title} 第 ${index + 1} 頁`}
                              loading="lazy"
                              className="h-full w-full object-contain"
                            />
                            <span
                              className={`absolute top-1.5 left-1.5 rounded-md px-2 py-0.5 text-[11px] font-bold ${
                                isActive ? 'bg-[#1E3A5F] text-white' : 'bg-[#1C2430]/75 text-white'
                              }`}
                            >
                              第 {index + 1} 頁
                            </span>
                          </button>

                          {editable && (
                            <div className="flex items-center justify-between border-t border-slate-100 px-2 py-1">
                              <div className="flex items-center gap-0.5">
                                <button
                                  type="button"
                                  disabled={index === 0}
                                  onClick={() => onMovePage?.(page.id, -1)}
                                  title="前移"
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                >
                                  <ChevronLeft className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={index === docPages.length - 1}
                                  onClick={() => onMovePage?.(page.id, 1)}
                                  title="後移"
                                  className="rounded p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-30"
                                >
                                  <ChevronRight className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (window.confirm(`確定要刪除第 ${index + 1} 頁嗎？`)) {
                                    onDeletePage?.(page.id);
                                  }
                                }}
                                title="刪頁"
                                className="rounded p-1 text-slate-400 hover:bg-[#FDECE9] hover:text-[#D9381E]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
