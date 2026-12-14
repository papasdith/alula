import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FilePlus,
  FolderOpen,
  Pencil,
  QrCode,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  encodeQrDataUrl,
  normalizeWorkCode,
  type Lesson,
  type LessonDocument,
  type Page,
  type StudentDoc,
  type StudentPageData,
} from '@/core';
import type { PdfLoadProgress } from '@/core/storage';
import { StudentJoinQrModal } from './StudentJoinQrModal';

const PROD_ORIGIN = 'https://alula-hk.vercel.app';

export interface LessonFilesModalProps {
  lesson: Lesson;
  documents: LessonDocument[];
  pages: Page[];
  students?: StudentDoc[];
  studentPageData?: StudentPageData[];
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
  onDeleteStudent?: (studentDocId: string, label: string) => Promise<void>;
  onAppendBatchStudents?: (
    files: FileList,
    onProgress: (done: number, total: number, label: string) => void,
  ) => Promise<void>;
  onClose: () => void;
}

export function LessonFilesModal({
  lesson,
  documents,
  pages,
  students = [],
  studentPageData = [],
  onSaveLessonMeta,
  onUploadNewDocument,
  onAppendFiles,
  onRenameDocument,
  onDeleteDocument,
  onDeleteStudent,
  onAppendBatchStudents,
  onClose,
}: LessonFilesModalProps) {
  const [lessonTitle, setLessonTitle] = useState(lesson.title);
  const [workCode, setWorkCode] = useState(lesson.workCode);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [progress, setProgress] = useState<PdfLoadProgress | null>(null);
  const [batchAddProgress, setBatchAddProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editingDocTitle, setEditingDocTitle] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);
  const [showBigQr, setShowBigQr] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const isLocalhost = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1';
  }, []);
  const [useProdOrigin, setUseProdOrigin] = useState(isLocalhost);

  const activeWorkCode = normalizeWorkCode(workCode) || lesson.workCode;
  const joinUrl = useMemo(() => {
    const origin = useProdOrigin
      ? PROD_ORIGIN
      : typeof window !== 'undefined'
        ? window.location.origin
        : PROD_ORIGIN;
    return `${origin}/l/${encodeURIComponent(activeWorkCode)}`;
  }, [activeWorkCode, useProdOrigin]);

  useEffect(() => {
    let active = true;
    void encodeQrDataUrl(joinUrl, 512)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [joinUrl]);

  const handleCopyJoinUrl = async () => {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(joinUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = joinUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // 忽略
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `Alula入座QR_${activeWorkCode}.png`;
    a.click();
  };

  const newDocFileInputRef = useRef<HTMLInputElement>(null);
  const batchAddInputRef = useRef<HTMLInputElement>(null);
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
      await onAppendFiles(targetId, files, setProgress);
    } finally {
      setProgress(null);
      appendTargetDocIdRef.current = null;
      e.target.value = '';
    }
  };

  const handleBatchAddStudents = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !onAppendBatchStudents) return;
    setBatchAddProgress({ done: 0, total: files.length, label: '準備補加學生答卷…' });
    try {
      await onAppendBatchStudents(files, (done, total, label) => {
        setBatchAddProgress({ done, total, label });
      });
    } finally {
      setBatchAddProgress(null);
      e.target.value = '';
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#1C1917]/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#E7DFD1] bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#EFE8DB] bg-[#FAF6EE] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FolderOpen className="h-5 w-5 text-[#CE8461]" />
            <div>
              <h2 className="text-base font-extrabold text-[#1C1917]">文件與功課設定管理</h2>
              <p className="text-xs text-[#8C7A6B]">
                多頁 PDF 將自動逐頁拆開成獨立頁面（Page 1, Page 2...），支援改名、追加、刪除與即場派發 QR Code
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#8C7A6B] transition hover:bg-[#EFE8DB] hover:text-[#1C1917]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          <form onSubmit={handleSaveMeta} className="rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/80 p-4">
            <h3 className="mb-3 text-xs font-extrabold text-[#1C1917]">功課基本資料</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-6">
                <label className="mb-1 block text-[11px] font-semibold text-[#6E6259]">功課名稱</label>
                <input
                  type="text"
                  value={lessonTitle}
                  onChange={(e) => setLessonTitle(e.target.value)}
                  className="w-full rounded-xl border border-[#DDD3C3] bg-white px-3 py-2 text-sm outline-none focus:border-[#1C1917]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] font-semibold text-[#6E6259]">Work Code</label>
                <input
                  type="text"
                  value={workCode}
                  onChange={(e) => setWorkCode(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-[#DDD3C3] bg-white px-3 py-2 font-mono text-sm font-bold text-[#1C1917] uppercase outline-none focus:border-[#1C1917]"
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#1C1917] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#292524]"
                >
                  儲存
                </button>
              </div>
            </div>
          </form>

          {/* 學生入座連結與 QR Code（直接於設定管理內取用，免退回總覽頁） */}
          <div className="flex flex-col items-center gap-4 rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/55 p-4 sm:flex-row">
            {qrDataUrl && (
              <button
                type="button"
                onClick={() => setShowBigQr(true)}
                title="點擊放大顯示特大 QR Code 與 Work Code（適合課堂投屏）"
                className="group relative shrink-0 rounded-2xl border border-[#E7DFD1] bg-white p-2 shadow-2xs transition hover:scale-105 hover:border-[#CE8461] hover:shadow-md"
              >
                <img
                  src={qrDataUrl}
                  alt={`功課 ${activeWorkCode} 學生入座 QR Code`}
                  className="h-28 w-28"
                  style={{ imageRendering: 'pixelated' }}
                />
                <span className="mt-1 block text-center text-[10px] font-bold text-[#8C7A6B] group-hover:text-[#CE8461]">
                  點擊放大投屏
                </span>
              </button>
            )}
            <div className="min-w-0 flex-1 space-y-2.5 text-center sm:text-left">
              <div className="flex items-center justify-center gap-1.5 sm:justify-start">
                <QrCode className="h-4 w-4 text-[#CE8461]" />
                <h3 className="text-xs font-extrabold text-[#1C1917]">學生入座連結與 QR Code</h3>
              </div>
              <p className="truncate rounded-xl border border-[#E7DFD1] bg-white px-3 py-1.5 font-mono text-[11px] text-[#57534E]">
                {joinUrl}
              </p>
              {isLocalhost && (
                <div className="flex flex-wrap items-center justify-center gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-2.5 py-1.5 text-[11px] text-amber-900 sm:justify-start">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span className="font-semibold">
                    {useProdOrigin
                      ? '已改用正式網址，手機／iPad 可即掃'
                      : 'localhost 手機掃唔到，建議切正式網址'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setUseProdOrigin((v) => !v)}
                    className="rounded-lg bg-amber-900 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-amber-800"
                  >
                    {useProdOrigin ? '切回本機' : '改用正式網址'}
                  </button>
                </div>
              )}
              <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                <button
                  type="button"
                  onClick={() => void handleCopyJoinUrl()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C1917] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#292524]"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedLink ? '已複製連結' : '複製入座連結'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  disabled={!qrDataUrl}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7DFD1] bg-white px-3 py-1.5 text-xs font-bold text-[#1C1917] transition hover:bg-[#FAF6EE] disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  下載 QR PNG
                </button>
                <a
                  href={joinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7DFD1] bg-white px-3 py-1.5 text-xs font-bold text-[#9A5B3E] transition hover:bg-[#FAF6EE]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  開啟學生頁
                </a>
              </div>
            </div>
          </div>

          {/* 模式 B（批次掃描卷）專屬：補加學生答卷（不會誤加去基準範本頁） */}
          {lesson.mode === 'batch' ? (
            <div className="space-y-4">
              {onAppendBatchStudents && (
                <div className="rounded-2xl border border-[#1E3A5F]/20 bg-[#EEF3F9]/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-extrabold text-[#1E3A5F]">
                        補加更多學生答卷（PDF / 圖片）
                      </h3>
                      <p className="mt-0.5 text-[11px] text-[#57534E]">
                        多選學生掃描檔會直接新增為學生名單，唔會改動原本基準卷頁數
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={batchAddProgress !== null}
                      onClick={() => batchAddInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A5F] px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#162C49] disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      選擇學生答卷補加
                    </button>
                    <input
                      ref={batchAddInputRef}
                      type="file"
                      multiple
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      onChange={handleBatchAddStudents}
                      className="hidden"
                    />
                  </div>
                  {batchAddProgress && (
                    <div className="mt-3 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-[#1E3A5F] shadow-2xs">
                      已補加 {batchAddProgress.done} / {batchAddProgress.total} 位學生（{batchAddProgress.label}）…
                    </div>
                  )}
                </div>
              )}

              {/* 若意外出現多於 1 份範本文件，提供一鍵全部清理 */}
              {documents.length > 1 && (
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-3.5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs font-extrabold text-amber-900">
                      偵測到 {documents.length - 1} 份多餘基準範本（建議一鍵清理，只保留主 Control 卷）
                    </p>
                    <button
                      type="button"
                      onClick={async () => {
                        if (
                          !window.confirm(
                            `確定一次清理全部 ${documents.length - 1} 份多餘範本，只保留主 Control 卷嗎？`,
                          )
                        ) {
                          return;
                        }
                        for (let i = 1; i < documents.length; i++) {
                          await onDeleteDocument(documents[i].id);
                        }
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-rose-700"
                    >
                      <Trash2 className="h-3 w-3" />
                      一鍵清理全部多餘範本
                    </button>
                  </div>
                  <div className="space-y-1.5">
                    {documents.map((doc, idx) => {
                      const pageCount = pages.filter((p) => p.documentId === doc.id).length;
                      return (
                        <div
                          key={doc.id}
                          className="flex items-center justify-between rounded-xl border border-amber-200/70 bg-white px-3 py-1.5 text-xs"
                        >
                          <span className="truncate font-bold text-[#1C1917]">
                            {doc.title}（共 {pageCount} 頁）{idx === 0 ? ' · 主基準範本' : ''}
                          </span>
                          {idx > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`確定刪除多餘範本「${doc.title}」嗎？`)) {
                                  void onDeleteDocument(doc.id);
                                }
                              }}
                              className="inline-flex items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3 w-3" />
                              刪除多餘範本
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
          <div className="rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/40 p-4">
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
            </>
          )}

          {/* 若為模式 B 批次匯入（或已有學生入座），清楚列出已匯入學生人數與每人頁數 */}
          {(lesson.mode === 'batch' || students.length > 0) && (
            <div className="rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/55 p-4">
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-extrabold text-[#1C1917]">
                  {lesson.mode === 'batch'
                    ? `已匯入學生答卷名單（共 ${students.length} 位學生）`
                    : `已入座學生名單（共 ${students.length} 位學生）`}
                </h3>
                {lesson.mode === 'batch' && (
                  <span className="rounded-full bg-[#1E3A5F]/10 px-2 py-0.5 text-[10px] font-extrabold text-[#1E3A5F]">
                    批次掃描卷模式
                  </span>
                )}
              </div>
              {students.length === 0 ? (
                <p className="text-xs text-[#8C7A6B]">目前未有學生答卷。</p>
              ) : (
                <div className="grid max-h-40 grid-cols-2 gap-1.5 overflow-y-auto sm:grid-cols-3">
                  {students
                    .slice()
                    .sort((a, b) =>
                      a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }),
                    )
                    .map((stu) => {
                      const uploadedPages = studentPageData.filter(
                        (pd) => pd.studentDocId === stu.id && Boolean(pd.customBaseImageUrl),
                      ).length;
                      const label = `${stu.studentNo ? `${stu.studentNo} ` : ''}${stu.displayName}`.trim();
                      return (
                        <div
                          key={stu.id}
                          className="group flex items-center justify-between gap-1.5 rounded-xl border border-[#EFE8DB] bg-white px-2.5 py-1.5 text-xs"
                        >
                          <span className="truncate font-bold text-[#1C1917]" title={label}>
                            {label}
                          </span>
                          <div className="flex shrink-0 items-center gap-1">
                            {lesson.mode === 'batch' && (
                              <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700 tabular-nums">
                                {uploadedPages} 頁
                              </span>
                            )}
                            {onDeleteStudent && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `確定刪除學生「${label}」的整份答卷、批改與分數紀錄嗎？此操作無法還原。`,
                                    )
                                  ) {
                                    void onDeleteStudent(stu.id, label);
                                  }
                                }}
                                title={`刪除 ${label} 的答卷`}
                                className="rounded-md p-0.5 text-[#8C7A6B] transition hover:bg-rose-50 hover:text-[#D9381E]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 底部確認列：上載／追加／刪除完文件後，由老師主動點擊「確定並進入工作紙」 */}
        <div className="flex items-center justify-between border-t border-[#EFE8DB] bg-[#FAF6EE]/80 px-6 py-3.5">
          <p className="text-xs font-semibold text-[#6E6259]">
            {lesson.mode === 'batch' ? (
              <>
                已匯入 <span className="font-extrabold text-[#1E3A5F]">{students.length}</span> 位學生 · 基準範本{' '}
                <span className="font-extrabold text-[#1C1917]">{pages.length}</span> 頁
              </>
            ) : (
              <>
                已上載 <span className="font-extrabold text-[#1C1917]">{documents.length}</span> 份文件 · 共{' '}
                <span className="font-extrabold text-[#1C1917]">{pages.length}</span> 頁
                {progress ? '（正在上載解析中…）' : '（可繼續上載或刪改）'}
              </>
            )}
          </p>
          <button
            type="button"
            disabled={progress !== null}
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1C1917] px-5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#292524] disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            確定並進入工作紙
          </button>
        </div>
      </div>

      {showBigQr && (
        <StudentJoinQrModal
          lessonTitle={lessonTitle.trim() || lesson.title}
          workCode={activeWorkCode}
          onClose={() => setShowBigQr(false)}
        />
      )}
    </div>
  );
}
