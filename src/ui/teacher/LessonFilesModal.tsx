import { useRef, useState } from 'react';
import { FilePlus, FolderOpen, Pencil, Trash2, Upload, X, Check } from 'lucide-react';
import { normalizeWorkCode, type Lesson, type LessonDocument, type Page } from '@/core';
import { updateLessonMeta } from '@/features/dashboardFlow';
import {
  appendFilesToDocument,
  deleteWorkspaceDocument,
  renameWorkspaceDocument,
  uploadNewDocument,
  type PdfLoadProgress,
} from '@/features/masterWorkspaceFlow';

interface LessonFilesModalProps {
  lesson: Lesson;
  documents: LessonDocument[];
  pages: Page[];
  onClose: () => void;
}

export function LessonFilesModal({
  lesson,
  documents,
  pages,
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

  const handleSaveLessonMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateLessonMeta(lesson.id, {
      title: lessonTitle.trim(),
      workCode: normalizeWorkCode(workCode),
    });
  };

  const handleNewDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const ok = await uploadNewDocument(files, newDocTitle, setProgress);
      if (ok) setNewDocTitle('');
    } finally {
      setProgress(null);
      e.target.value = '';
    }
  };

  const handleAppendUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    const targetDocId = appendTargetDocIdRef.current;
    if (!files || files.length === 0 || !targetDocId) return;
    try {
      await appendFilesToDocument(targetDocId, files, setProgress);
    } finally {
      setProgress(null);
      appendTargetDocIdRef.current = null;
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="h-5 w-5 text-indigo-600" />
            <div>
              <h2 className="text-base font-bold text-slate-900">文件與功課設定管理</h2>
              <p className="text-xs text-slate-500">
                支援批次上載 PDF / JPG / PNG、改文件名稱、刪整份文件及修改 Work Code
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
          {/* 區塊 1：修改功課名稱與 Work Code */}
          <form
            onSubmit={handleSaveLessonMeta}
            className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4"
          >
            <h3 className="mb-3 text-xs font-bold tracking-wide text-slate-600">
              功課基本資料
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  功課名稱
                </label>
                <input
                  type="text"
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                  Work Code
                </label>
                <input
                  type="text"
                  value={workCode}
                  onChange={(e) => setWorkCode(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-sm font-bold text-indigo-700 uppercase outline-none focus:border-indigo-500"
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <button
                  type="submit"
                  className="w-full rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-slate-800"
                >
                  儲存
                </button>
              </div>
            </div>
          </form>

          {/* 區塊 2：新增／上載整份文件 */}
          <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4">
            <h3 className="mb-3 text-xs font-bold tracking-wide text-indigo-900">
              上載新文件（PDF / JPG / PNG）
            </h3>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={newDocTitle}
                onChange={(e) => setNewDocTitle(e.target.value)}
                placeholder="文件名稱（留空則自動用檔名，例如：答題紙）"
                className="flex-1 rounded-xl border border-indigo-200 bg-white px-3.5 py-2 text-sm outline-none focus:border-indigo-500"
              />
              <button
                type="button"
                disabled={progress !== null}
                onClick={() => newDocFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-50"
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
              <div className="mt-3 rounded-xl bg-white px-3.5 py-2.5 text-xs font-medium text-indigo-700 shadow-2xs">
                正在解析「{progress.fileName}」：第 {progress.current} / {progress.total} 頁...
              </div>
            )}
          </div>

          {/* 區塊 3：現有文件列表 */}
          <div>
            <h3 className="mb-3 text-xs font-bold tracking-wide text-slate-600">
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
                此功課尚未上載任何文件，請於上方選擇 PDF 或圖片檔案。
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
                              className="flex-1 rounded-lg border border-indigo-400 px-2.5 py-1 text-sm outline-none"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await renameWorkspaceDocument(doc.id, editingDocTitle);
                                setEditingDocId(null);
                              }}
                              className="rounded-lg bg-indigo-600 p-1.5 text-white hover:bg-indigo-700"
                            >
                              <Check className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div>
                            <p className="truncate text-sm font-bold text-slate-900">{doc.title}</p>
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
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                        >
                          <FilePlus className="h-3.5 w-3.5 text-indigo-600" />
                          追加頁
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDocId(doc.id);
                            setEditingDocTitle(doc.title);
                          }}
                          title="修改文件名稱"
                          className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                `確定刪除整份文件「${doc.title}」（含 ${pageCount} 頁與答題區）嗎？`,
                              )
                            ) {
                              void deleteWorkspaceDocument(doc.id);
                            }
                          }}
                          title="刪除整份文件"
                          className="rounded-xl p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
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
