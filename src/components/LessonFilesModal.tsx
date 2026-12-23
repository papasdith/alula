import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Copy,
  Download,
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
import {
  extractReportFilesFromUpload,
  matchReportFilesToStudents,
  type MatchedStudentReportItem,
  type PdfLoadProgress,
} from '@/core/storage';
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
  onReorderDocuments?: (orderedDocIds: string[]) => Promise<void>;
  onDeleteStudent?: (studentDocId: string, label: string) => Promise<void>;
  onAppendBatchStudents?: (
    files: FileList,
    onProgress: (done: number, total: number, label: string) => void,
  ) => Promise<void>;
  onAttachPersonalReports?: (params: {
    documentTitle: string;
    assignments: Array<{ studentDocId: string; file: File; label: string }>;
    onProgress: (done: number, total: number, label: string) => void;
  }) => Promise<void>;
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
  onReorderDocuments,
  onDeleteStudent,
  onAppendBatchStudents,
  onAttachPersonalReports,
  onClose,
}: LessonFilesModalProps) {
  const sortedDocs = useMemo(
    () => [...documents].sort((a, b) => a.sortOrder - b.sortOrder),
    [documents],
  );

  const customBasePageIds = useMemo(
    () => new Set(studentPageData.filter((pd) => Boolean(pd.customBaseImageUrl)).map((pd) => pd.pageId)),
    [studentPageData],
  );

  const moveDocumentOrder = async (docId: string, delta: -1 | 1) => {
    if (!onReorderDocuments) return;
    const idx = sortedDocs.findIndex((d) => d.id === docId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= sortedDocs.length) return;
    const next = [...sortedDocs];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    await onReorderDocuments(next.map((d) => d.id));
  };

  const [lessonTitle, setLessonTitle] = useState(lesson.title);
  const [workCode, setWorkCode] = useState(lesson.workCode);
  const [newDocTitle, setNewDocTitle] = useState('');
  const [progress, setProgress] = useState<PdfLoadProgress | null>(null);
  const [batchAddProgress, setBatchAddProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [personalReportTitle, setPersonalReportTitle] = useState('呼吸片語報告');
  const [matchedReports, setMatchedReports] = useState<MatchedStudentReportItem[]>([]);
  const [extractingReports, setExtractingReports] = useState(false);
  const [reportUploadProgress, setReportUploadProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const personalReportInputRef = useRef<HTMLInputElement>(null);

  const sortedStudents = useMemo(
    () =>
      [...students].sort((a, b) =>
        a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }),
      ),
    [students],
  );

  const handleSelectPersonalReports = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setExtractingReports(true);
    try {
      const extracted = await extractReportFilesFromUpload(files);
      const matched = matchReportFilesToStudents(extracted, sortedStudents);
      setMatchedReports(matched);
    } finally {
      setExtractingReports(false);
      e.target.value = '';
    }
  };

  const handleConfirmAttachPersonalReports = async () => {
    if (!onAttachPersonalReports || reportUploadProgress) return;
    const ready = matchedReports
      .filter((r) => Boolean(r.matchedStudentId))
      .map((r) => {
        const stu = sortedStudents.find((s) => s.id === r.matchedStudentId);
        return {
          studentDocId: r.matchedStudentId as string,
          file: r.file,
          label: stu?.studentKey || r.fileName,
        };
      });
    if (ready.length === 0) return;
    setReportUploadProgress({ done: 0, total: ready.length, label: '準備上載…' });
    try {
      await onAttachPersonalReports({
        documentTitle: personalReportTitle.trim() || '呼吸片語報告',
        assignments: ready,
        onProgress: (done, total, label) => setReportUploadProgress({ done, total, label }),
      });
      setMatchedReports([]);
    } finally {
      setReportUploadProgress(null);
    }
  };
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
  const activeWorkCode = normalizeWorkCode(workCode) || lesson.workCode;
  const joinUrl = useMemo(() => {
    const origin = isLocalhost
      ? PROD_ORIGIN
      : typeof window !== 'undefined'
        ? window.location.origin
        : PROD_ORIGIN;
    return `${origin}/l/${encodeURIComponent(activeWorkCode)}`;
  }, [activeWorkCode, isLocalhost]);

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
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#6C7278]/45 p-4 backdrop-blur-xs">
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
                  className="w-full rounded-xl border border-[#DDD3C3] bg-white px-3 py-2 text-sm outline-none focus:border-[#6C7278]"
                />
              </div>
              <div className="sm:col-span-4">
                <label className="mb-1 block text-[11px] font-semibold text-[#6E6259]">Work Code</label>
                <input
                  type="text"
                  value={workCode}
                  onChange={(e) => setWorkCode(e.target.value.toUpperCase())}
                  className="w-full rounded-xl border border-[#DDD3C3] bg-white px-3 py-2 font-mono text-sm font-bold text-[#1C1917] uppercase outline-none focus:border-[#6C7278]"
                />
              </div>
              <div className="flex items-end sm:col-span-2">
                <button
                  type="submit"
                  className="w-full rounded-xl bg-[#6C7278] px-3 py-2 text-xs font-bold text-white transition hover:bg-[#5B6167]"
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
              <p className="truncate rounded-xl border border-[#E6E5DF] bg-white px-3 py-1.5 font-mono text-[11px] text-[#4A4D4A]">
                {joinUrl}
              </p>
              <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                <button
                  type="button"
                  onClick={() => void handleCopyJoinUrl()}
                  className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#537B9C] px-3 py-1.5 text-xs font-bold text-white transition hover:bg-[#456987]"
                >
                  {copiedLink ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedLink ? '已複製連結' : '複製入座連結'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  disabled={!qrDataUrl}
                  className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#DCDCD5] bg-white px-3 py-1.5 text-xs font-bold text-[#272A27] transition hover:bg-[#F7F7F4] disabled:opacity-40"
                >
                  <Download className="h-3.5 w-3.5" />
                  下載 QR PNG
                </button>
              </div>
            </div>
          </div>

          {/* 模式 B（批次掃描卷）專屬：補加學生答卷（不會誤加去基準範本頁） */}
          {lesson.mode === 'batch' ? (
            <div className="space-y-4">
              {onAppendBatchStudents && (
                <div className="rounded-2xl border border-[#383B38]/20 bg-[#F2F3F0]/60 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-extrabold text-[#383B38]">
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
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-50"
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
                    <div className="mt-3 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-[#383B38] shadow-2xs">
                      已補加 {batchAddProgress.done} / {batchAddProgress.total} 位學生（{batchAddProgress.label}）…
                    </div>
                  )}
                </div>
              )}

              {/* 卡 B：上載「全班共用範本／評分紙」（上載 1 次，每人自動擁有一份可獨立圈改，並支援並排批改與合併匯出 PDF） */}
              <div className="rounded-2xl border border-[#C2D4E3] bg-[#EBF2F7]/50 p-4">
                <h3 className="text-xs font-extrabold text-[#355570]">
                  新增「全班共用範本／評分紙」（上載 1 次，每人各有一份）
                </h3>
                <p className="mt-0.5 mb-3 text-[11px] text-[#57534E]">
                  適合上載「甲部評分紙」、「乙部評分紙」、「評分量表」等：老師只需上載一次，每位學生都會獨立保存自己的圈改與分數，支援「雙文件並排」一邊睇作文一邊圈評分紙。
                </p>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <input
                    type="text"
                    value={newDocTitle}
                    onChange={(e) => setNewDocTitle(e.target.value)}
                    placeholder="名稱（留空則用檔名，例如：甲部評分紙、乙部評分紙）"
                    className="flex-1 rounded-xl border border-[#C2D4E3] bg-white px-3.5 py-2 text-sm outline-none focus:border-[#355570]"
                  />
                  <button
                    type="button"
                    disabled={progress !== null}
                    onClick={() => newDocFileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#355570] px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#294359] disabled:opacity-50"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    上載共用範本／評分紙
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
                  <div className="mt-3 rounded-xl bg-white px-3.5 py-2 text-xs font-semibold text-[#355570] shadow-2xs">
                    正在解析「{progress.fileName}」：第 {progress.current} / {progress.total} 頁…
                  </div>
                )}
              </div>

              {/* 卡 C：批量附加「每生專屬個人報告」（支援直接拖入呼吸片語 PDF ZIP，自動按 4 位學號／姓名／班號配對） */}
              {onAttachPersonalReports && sortedStudents.length > 0 && (
                <div className="rounded-2xl border border-[#C6DACB] bg-[#EDF3EF]/60 p-4">
                  <h3 className="text-xs font-extrabold text-[#2F4A39]">
                    批量附加「每生專屬個人報告」（如呼吸片語評估報告 ZIP / 多份 PDF）
                  </h3>
                  <p className="mt-0.5 mb-3 text-[11px] text-[#4E5E54]">
                    直接選擇呼吸片語匯出的 PDF ZIP（免解壓）或多份個人 PDF，系統自動按「4 位學號／中文姓名／2 位班號」配對給每位學生；批改並排、查簿與匯出 PDF 皆會自動合併顯示。
                  </p>
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="text"
                      value={personalReportTitle}
                      onChange={(e) => setPersonalReportTitle(e.target.value)}
                      placeholder="分頁名稱（例如：呼吸片語報告、作文診斷報告）"
                      className="flex-1 rounded-xl border border-[#C6DACB] bg-white px-3.5 py-2 text-sm outline-none focus:border-[#3F5F4B]"
                    />
                    <button
                      type="button"
                      disabled={extractingReports || reportUploadProgress !== null}
                      onClick={() => personalReportInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#3F5F4B] px-4 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#324D3C] disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {extractingReports ? '正在解壓配對…' : '選擇 ZIP / 多份報告 PDF'}
                    </button>
                    <input
                      ref={personalReportInputRef}
                      type="file"
                      multiple
                      accept=".zip,.pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleSelectPersonalReports(e)}
                      className="hidden"
                    />
                  </div>

                  {matchedReports.length > 0 && (
                    <div className="mt-3 rounded-xl border border-[#C6DACB] bg-white p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#1C1917]">
                          配對預覽：共 {matchedReports.length} 份報告 · 已配對{' '}
                          <span className="text-[#3F5F4B]">
                            {matchedReports.filter((r) => Boolean(r.matchedStudentId)).length}
                          </span>{' '}
                          位學生
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={reportUploadProgress !== null}
                            onClick={() => setMatchedReports([])}
                            className="rounded-lg border border-[#DCDCD5] px-2.5 py-1 text-[11px] font-bold text-[#6E6259] hover:bg-[#F4F3EF]"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={
                              reportUploadProgress !== null ||
                              matchedReports.every((r) => !r.matchedStudentId)
                            }
                            onClick={() => void handleConfirmAttachPersonalReports()}
                            className="rounded-lg bg-[#3F5F4B] px-3 py-1 text-[11px] font-extrabold text-white hover:bg-[#324D3C] disabled:opacity-40"
                          >
                            確認匯入（{matchedReports.filter((r) => Boolean(r.matchedStudentId)).length} 份）
                          </button>
                        </div>
                      </div>

                      <div className="max-h-56 divide-y divide-[#F0EFEA] overflow-y-auto rounded-lg border border-[#EFEFEA]">
                        {matchedReports.map((item) => (
                          <div
                            key={item.id}
                            className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate font-semibold text-[#1C1917]">
                                {item.fileName}
                              </div>
                              <span
                                className={`inline-block rounded px-1.5 py-0.2 text-[10px] font-bold ${
                                  item.matchedStudentId
                                    ? 'bg-[#EDF3EF] text-[#3F5F4B]'
                                    : 'bg-amber-50 text-amber-700'
                                }`}
                              >
                                {item.matchedStudentId ? item.matchReason : '未自動配對（請手動選擇）'}
                              </span>
                            </div>
                            <select
                              value={item.matchedStudentId ?? ''}
                              onChange={(e) => {
                                const val = e.target.value || null;
                                setMatchedReports((prev) =>
                                  prev.map((r) =>
                                    r.id === item.id
                                      ? {
                                          ...r,
                                          matchedStudentId: val,
                                          matchReason: val ? '姓名配對' : '未配對',
                                        }
                                      : r,
                                  ),
                                );
                              }}
                              className="max-w-48 rounded-lg border border-[#DCDCD5] bg-[#FAF9F6] px-2 py-1 text-xs font-bold text-[#1C1917] outline-none focus:border-[#3F5F4B]"
                            >
                              <option value="">— 略過不匯入 —</option>
                              {sortedStudents.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.studentKey}
                                </option>
                              ))}
                            </select>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {reportUploadProgress && (
                    <div className="mt-3 rounded-xl bg-white px-3.5 py-2 text-xs font-bold text-[#3F5F4B] shadow-2xs">
                      正在上載並配對個人報告：{reportUploadProgress.done} / {reportUploadProgress.total}（
                      {reportUploadProgress.label}）…
                    </div>
                  )}
                </div>
              )}

              {/* 批次功課文件清單（區分「學生答卷」與「全班共用範本／評分紙」，並可上下調整匯出 PDF 次序） */}
              <div className="rounded-2xl border border-[#E6E5DF] bg-white p-3.5">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#383B38]">
                    本功課文件與匯出 PDF 次序（共 {sortedDocs.length} 份）
                  </p>
                  {sortedDocs.length > 1 && onReorderDocuments && (
                    <span className="text-[11px] font-semibold text-[#6F6A62]">
                      按 ↑ / ↓ 可調整匯出 PDF、學生查簿與批改頁分頁順序
                    </span>
                  )}
                </div>
                <div className="space-y-1.5">
                  {sortedDocs.map((doc, idx) => {
                    const docPagesList = pages.filter((p) => p.documentId === doc.id);
                    const pageCount = docPagesList.length;
                    const isScannedStudentDoc =
                      docPagesList.some((p) => customBasePageIds.has(p.id)) ||
                      (customBasePageIds.size === 0 && idx === 0);
                    return (
                      <div
                        key={doc.id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[#ECEBE5] bg-[#FAF9F6] px-3 py-2 text-xs"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#E6E5DF] text-[10px] font-extrabold text-[#383B38]">
                            {idx + 1}
                          </span>
                          <span className="truncate font-bold text-[#1C1917]">
                            {doc.title}（{pageCount} 頁）
                          </span>
                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isScannedStudentDoc
                                ? 'bg-[#F2F3F0] text-[#57534E]'
                                : 'bg-[#EBF2F7] text-[#355570]'
                            }`}
                          >
                            {isScannedStudentDoc ? '每人獨立掃描答卷' : '全班共用範本／評分紙'}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {sortedDocs.length > 1 && onReorderDocuments && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => void moveDocumentOrder(doc.id, -1)}
                                title="上移（匯出 PDF 排前一點）"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-[#DCDCD5] bg-white text-[#383B38] hover:bg-[#F2F3F0] disabled:opacity-30"
                              >
                                <ArrowUp className="h-3 w-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === sortedDocs.length - 1}
                                onClick={() => void moveDocumentOrder(doc.id, 1)}
                                title="下移（匯出 PDF 排後一點）"
                                className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-[#DCDCD5] bg-white text-[#383B38] hover:bg-[#F2F3F0] disabled:opacity-30"
                              >
                                <ArrowDown className="h-3 w-3" />
                              </button>
                            </>
                          )}
                          {!isScannedStudentDoc && sortedDocs.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                if (window.confirm(`確定刪除範本／評分紙「${doc.title}」嗎？`)) {
                                  void onDeleteDocument(doc.id);
                                }
                              }}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-rose-50 px-2 py-1 text-[11px] font-bold text-rose-700 hover:bg-rose-100"
                            >
                              <Trash2 className="h-3 w-3" />
                              刪除
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <>
          <div className="rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/40 p-4">
            <h3 className="mb-3 text-xs font-bold text-[#383B38]">上載新文件（PDF / JPG / PNG）</h3>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                type="text"
                value={newDocTitle}
                onChange={(e) => setNewDocTitle(e.target.value)}
                placeholder="文件名稱（留空則自動用檔名，例如：答題紙）"
                className="flex-1 rounded-xl border border-[#383B38]/25 bg-white px-3.5 py-2 text-sm outline-none focus:border-[#383B38]"
              />
              <button
                type="button"
                disabled={progress !== null}
                onClick={() => newDocFileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#6C7278] px-4 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-50"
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
              <div className="mt-3 rounded-xl bg-white px-3.5 py-2.5 text-xs font-semibold text-[#383B38] shadow-2xs">
                正在獨立分頁解析「{progress.fileName}」：第 {progress.current} / {progress.total} 頁...
              </div>
            )}
          </div>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold text-slate-600">
                目前功課轄下文件與匯出 PDF 次序（共 {sortedDocs.length} 份）
              </h3>
              {sortedDocs.length > 1 && onReorderDocuments && (
                <span className="text-[11px] font-semibold text-[#6F6A62]">
                  按 ↑ / ↓ 可調整匯出 PDF 與分頁順序
                </span>
              )}
            </div>
            <input
              ref={appendFileInputRef}
              type="file"
              multiple
              accept=".pdf,image/jpeg,image/png,image/webp"
              onChange={handleAppendUpload}
              className="hidden"
            />
            {sortedDocs.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-sm text-slate-500">
                尚未上載任何文件，請於上方選擇 PDF 或圖片。
              </div>
            ) : (
              <div className="space-y-2.5">
                {sortedDocs.map((doc, idx) => {
                  const pageCount = pages.filter((p) => p.documentId === doc.id).length;
                  const isEditing = editingDocId === doc.id;
                  return (
                    <div
                      key={doc.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3"
                    >
                      {sortedDocs.length > 1 && onReorderDocuments && (
                        <div className="flex shrink-0 flex-col gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => void moveDocumentOrder(doc.id, -1)}
                            title="上移（匯出 PDF 排前一點）"
                            className="inline-flex h-5 w-6 items-center justify-center rounded border border-[#DCDCD5] bg-[#FAF9F6] text-[#383B38] hover:bg-[#EFE8DB] disabled:opacity-30"
                          >
                            <ArrowUp className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === sortedDocs.length - 1}
                            onClick={() => void moveDocumentOrder(doc.id, 1)}
                            title="下移（匯出 PDF 排後一點）"
                            className="inline-flex h-5 w-6 items-center justify-center rounded border border-[#DCDCD5] bg-[#FAF9F6] text-[#383B38] hover:bg-[#EFE8DB] disabled:opacity-30"
                          >
                            <ArrowDown className="h-3 w-3" />
                          </button>
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        {isEditing ? (
                          <div className="flex items-center gap-2">
                            <input
                              type="text"
                              autoFocus
                              value={editingDocTitle}
                              onChange={(e) => setEditingDocTitle(e.target.value)}
                              className="flex-1 rounded-lg border border-[#383B38] px-2.5 py-1 text-sm outline-none"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                await onRenameDocument(doc.id, editingDocTitle);
                                setEditingDocId(null);
                              }}
                              className="rounded-lg bg-[#6C7278] p-1.5 text-white hover:bg-[#5B6167]"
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
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-[#383B38] transition hover:bg-[#F2F2F7]"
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
                          className="rounded-xl p-1.5 text-slate-500 transition hover:bg-slate-100 hover:text-[#383B38]"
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
                          className="rounded-xl p-1.5 text-slate-400 transition hover:bg-[#FDECE9] hover:text-[#B55647]"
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
                  <span className="rounded-full bg-[#6C7278]/10 px-2 py-0.5 text-[10px] font-extrabold text-[#383B38]">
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
                              <span className="rounded-md bg-[#EDF3EF] px-1.5 py-0.5 text-[10px] font-extrabold text-[#4A6B57] tabular-nums">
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
                                className="rounded-md p-0.5 text-[#8C7A6B] transition hover:bg-rose-50 hover:text-[#B55647]"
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
                已匯入 <span className="font-extrabold text-[#383B38]">{students.length}</span> 位學生 · 基準範本{' '}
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
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-50"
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
