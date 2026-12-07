import { useRef, useState } from 'react';
import { Check, FilePlus, FolderOpen, Pencil, Trash2, Upload, X } from 'lucide-react';
import { normalizeWorkCode, type Lesson, type LessonDocument, type Page } from '@/core';
import type { PdfLoadProgress } from '@/core/storage';

export interface LessonFilesModalProps {
  lesson: Lesson;
  documents: LessonDocument[];
  pages: Page[];
  onSaveLessonMeta: (patch: { title: string; workCode: string }) => Promise<void>;
  onUploadNewDocument: (
    files: FileList,
    title: string,
    onProgress: (p: PdfLoadProgress) => void,
  ) => Promise<boolean>;
  onAppendFiles: (
    documentId: string,
    files: FileList,
    onProgress: (p: PdfLoadProgress) => void,
  ) => Promise<boolean>;
  onRenameDocument: (documentId: string, newTitle: string) => Promise<void>;
  onDeleteDocument: (documentId: string) => Promise<void>;
  onClose: () => void;
}

export function LessonFilesModal({
  lesson,
  documents,
  pages,
  onSaveLessonMeta,
  onUploadNewDocument,
  onAppendFiles,
  onRenameDocument,
  onDeleteDocument,
  onClose,
}: LessonFilesModalProps) {
  const [lessonTitle, setLessonTitle] = useState(lesson.title);
  const [workCode, setWorkCode] = useState(lesson.workCode);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [progress, setProgress] = useState<PdfLoadProgress | null>(null);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editingDocTitle, setEditingDocTitle] = useState('');

  const newDocFileInputRef = useRef<HTMLInputElement>(null);
  const appendFileInputRef = useRef<HTMLInputElement>(null);
  const appendTargetDocIdRef = useRef<string | null>(null);

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveLessonMeta({
      title: lessonTitle.trim(),
      workCode: normalizeWorkCode(workCode),
    });
  };

  const handleNewDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const ok = await onUploadNewDocument(files, newDocTitle, setProgress);
      if (ok) {
        setNewDocTitle('');
        onClose();
      }
    } finally {
      setProgress(null);
      e.target.value = '';
    }
  };

  const handleAppendUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    const targetId = appendTargetDocIdRef.current;
    if (!files || files.length === 0 || !targetId) return;
    try {
      const ok = await onAppendFiles(targetId, files, setProgress);
      if (ok) onClose();
    } finally {
      setProgress(null);
      appendTargetDocIdRef.current = null;
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#1C2430]/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="h-5 w-5 text-[#1E3A5F]" />
            <div>
              <h2 className="text-base font-bold text-[#1E3A5F]">文件與功課設定管理</h2>
              <p className="text-xs text-slate-500">
                多頁 PDF 將自動逐頁拆開成獨立頁面（Page 1, Page 2...），支援改名、追加與刪除
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto p-6">
          <form onSubmit={handleSaveMeta} className="rounded-2xl border border-slate-200 bg-[#F2F2F7]/70 p-4">
            <h3 className="mb-3 text-xs font-bold text-[#1E3A5F]">功課基本資料</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">功課名稱</label>
                <input
                  type="text"
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#1E3A5F]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">Work Code</label>
                <input
                  type="text"
                  value={workCode}
                  onChange={(e) => setWorkCode(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-[#1E3A5F] uppercase outline-none focus:border-[#1E3A5F]"
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#1E3A5F] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#162C49]"
                >
                  儲存
                </button>
              </div>
            </div>
          </form>

          <div className="rounded-2xl border border-[#1E3A5F]/20 bg-[#E8EEF5]/60 p-4">
            <h3 className="mb-3 text-xs font-bold text-[#1E3A5F]">上載新文件（PDF / JPG / PNG）</h3>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={newDocTitle}
                onChange={(e) => setNewDocTitle(e.target.value)}
                placeholder="文件名稱（留空則自動用檔名，例如：答題紙）"
                className="flex-1 rounded-xl border border-[#1E3A5F]/25 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#1E3A5F]"
              />
              <button
                type="button"
                disabled={progress !== null}
                onClick={() => newDocFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1E3A5F] px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[#162C49] disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                選擇檔案上載
              </button>
              <input
                ref={newDocFileInputRef}
                type="file"
                multiple
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={handleNewDocUpload}
                className="hidden"
              />
            </div>

            {progress && (
              <div className="mt-3 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-[#1E3A5F] shadow-2xs">
                正在獨立分頁解析「{progress.fileName}」：第 {progress.current} / {progress.total} 頁...
              </div>
            )}
          </div>

          <div>
            <h3 className="mb-3 text-xs font-bold text-slate-600">
              目前功課轄下文件（共 {documents.length} 份）
            </h3>
            <input
              ref={appendFileInputRef}
              type="file"
              multiple
              accept=".pdf,image/jpeg,image/png,image/webp"
              onChange={handleAppendUpload}
              className="hidden"
            />
            {documents.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                尚未上載任何文件，請於上方選擇 PDF 或圖片。
              </div>
            ) : (
              <div className="space-y-2.5">
                {documents.map((doc) => {
                  const pageCount = pages.filter((p) => p.documentId === doc.id).length;
                  const isEditing = editingDocId === doc.id;
                  return (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3"
                    >
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              autoFocus
                              value={editingDocTitle}
                              onChange={(e) => setEditingDocTitle(e.target.value)}
                              className="flex-1 rounded-lg border border-[#1E3A5F] px-2.5 py-1 text-sm outline-none"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await onRenameDocument(doc.id, editingDocTitle);
                                setEditingDocId(null);
                              }}
                              className="rounded-lg bg-[#1E3A5F] p-1.5 text-white hover:bg-[#162C49]"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div>
                            <p className="truncate text-sm font-bold text-[#1C2430]">{doc.title}</p>
                            <p className="text-xs text-slate-500">共 {pageCount} 頁</p>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            appendTargetDocIdRef.current = doc.id;
                            appendFileInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#1E3A5F] transition hover:bg-[#F2F2F7]"
                        >
                          <FilePlus className="h-3.5 w-3.5" />
                          追加頁
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDocId(doc.id);
                            setEditingDocTitle(doc.title);
                          }}
                          title="修改文件名稱"
                          className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-[#1E3A5F]"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`確定刪除整份文件「${doc.title}」（含 ${pageCount} 頁與答題區）嗎？`)) {
                              void onDeleteDocument(doc.id);
                            }
                          }}
                          title="刪除整份文件"
                          className="rounded-xl p-1.5 text-slate-400 transition hover:bg-[#FDECE9] hover:text-[#D9381E]"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
