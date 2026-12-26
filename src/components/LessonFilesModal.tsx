import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eye,
  FilePlus,
  FileStack,
  FolderOpen,
  Loader2,
  Pencil,
  QrCode,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import {
  encodeQrDataUrl,
  filterVisibleStudentPages,
  normalizeWorkCode,
  resolveLessonScoringConfig,
  saveLessonScoringConfig,
  type Lesson,
  type LessonDocument,
  type Page,
  type StudentDoc,
  type StudentPageData,
} from '@/core';
import {
  extractReportFilesFromUpload,
  lessonRepo,
  matchReportFilesToStudents,
  type MatchedStudentReportItem,
  type PdfLoadProgress,
} from '@/core/storage';
import { resolveRenderablePageImageUrl } from '@/canvas/pdfPageCache';
import { StudentJoinQrModal } from './StudentJoinQrModal';

function PreviewPageImage({ url, alt }: { url: string; alt: string }) {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(
    url.includes('#page=') ? null : url,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    if (!url.includes('#page=')) {
      setResolvedUrl(url);
      return;
    }
    setResolvedUrl(null);
    void resolveRenderablePageImageUrl(url)
      .then((rendered) => {
        if (active) setResolvedUrl(rendered);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [url]);

  if (failed) {
    return (
      <div className="flex h-64 items-center justify-center text-xs font-bold text-[#8C7A6B]">
        無法載入預覽圖片
      </div>
    );
  }
  if (!resolvedUrl) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-xs font-bold text-[#8C7A6B]">
        <Loader2 className="h-4 w-4 animate-spin text-[#537B9C]" />
        正在渲染頁面預覽…
      </div>
    );
  }
  return (
    <img
      src={resolvedUrl}
      alt={alt}
      className="mx-auto max-h-[68vh] w-auto max-w-full rounded-xl border border-[#E7DFD1] bg-white object-contain shadow-sm"
    />
  );
}

const PROD_ORIGIN = 'https://alula-hk.vercel.app';

type ModalTab = 'documents' | 'students' | 'settings';
type UploadDrawerKind = 'none' | 'batch_students' | 'template' | 'personal_reports';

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
  onReplaceStudentDocFile?: (params: {
    documentId: string;
    studentDocId: string;
    file: File;
    studentLabel: string;
    docTitle: string;
  }) => Promise<void>;
  onClearStudentDocFile?: (params: {
    documentId: string;
    studentDocId: string;
    pageIds: string[];
    studentLabel: string;
    docTitle: string;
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
  onReplaceStudentDocFile,
  onClearStudentDocFile,
  onClose,
}: LessonFilesModalProps) {
  const [activeTab, setActiveTab] = useState<ModalTab>('documents');
  const [uploadDrawer, setUploadDrawer] = useState<UploadDrawerKind>('none');
  const [studentSearch, setStudentSearch] = useState('');
  const [previewTarget, setPreviewTarget] = useState<{
    documentId: string;
    studentDocId: string | null;
    pageIndex: number;
  } | null>(null);

  const sortedDocs = useMemo(
    () => [...documents].sort((a, b) => a.sortOrder - b.sortOrder),
    [documents],
  );

  const sortedStudents = useMemo(
    () =>
      [...students].sort((a, b) =>
        a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }),
      ),
    [students],
  );

  const filteredStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return sortedStudents;
    return sortedStudents.filter((s) =>
      `${s.studentNo ?? ''} ${s.displayName} ${s.studentKey}`.toLowerCase().includes(q),
    );
  }, [sortedStudents, studentSearch]);

  const docPagesMap = useMemo(() => {
    const m = new Map<string, Page[]>();
    for (const doc of sortedDocs) {
      m.set(
        doc.id,
        pages.filter((p) => p.documentId === doc.id).sort((a, b) => a.sortOrder - b.sortOrder),
      );
    }
    return m;
  }, [sortedDocs, pages]);

  const customBasePageIds = useMemo(
    () =>
      new Set(
        studentPageData.filter((pd) => Boolean(pd.customBaseImageUrl)).map((pd) => pd.pageId),
      ),
    [studentPageData],
  );

  // 快速查表：(studentDocId + ':' + docId) -> 該學生在該文件已上載的獨立頁數
  const studentDocCustomPageCountMap = useMemo(() => {
    const pageToDoc = new Map<string, string>();
    for (const p of pages) pageToDoc.set(p.id, p.documentId);
    const counts = new Map<string, number>();
    for (const pd of studentPageData) {
      if (!pd.customBaseImageUrl) continue;
      const did = pageToDoc.get(pd.pageId);
      if (!did) continue;
      const key = `${pd.studentDocId}:${did}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [pages, studentPageData]);

  // 判斷每份文件是否屬於「每人獨立文件（答卷／個人報告）」或「全班共用範本」
  const docKindMap = useMemo(() => {
    const m = new Map<string, 'per_student' | 'template'>();
    sortedDocs.forEach((doc, idx) => {
      const dp = docPagesMap.get(doc.id) ?? [];
      const hasCustom = dp.some((p) => customBasePageIds.has(p.id));
      const isPerStudent = hasCustom || (lesson.mode === 'batch' && idx === 0);
      m.set(doc.id, isPerStudent ? 'per_student' : 'template');
    });
    return m;
  }, [sortedDocs, docPagesMap, customBasePageIds, lesson.mode]);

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

  // ── 功課設定與 QR 狀態 ──
  const [includeTypoReport, setIncludeTypoReport] = useState<boolean>(() =>
    Boolean(resolveLessonScoringConfig(lesson).includeTypoReport),
  );
  const [typoToggleSaving, setTypoToggleSaving] = useState(false);

  const handleToggleTypoReport = async (checked: boolean) => {
    setIncludeTypoReport(checked);
    setTypoToggleSaving(true);
    try {
      const current = resolveLessonScoringConfig(lesson);
      const next = saveLessonScoringConfig(lesson.id, {
        ...current,
        includeTypoReport: checked,
      });
      await lessonRepo.saveScoringConfig(lesson.id, next);
    } finally {
      setTypoToggleSaving(false);
    }
  };
  const [lessonTitle, setLessonTitle] = useState(lesson.title);
  const [workCode, setWorkCode] = useState(lesson.workCode);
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
    const origin =
      typeof window !== 'undefined' && !isLocalhost ? window.location.origin : PROD_ORIGIN;
    return `${origin}/l/${encodeURIComponent(activeWorkCode)}`;
  }, [activeWorkCode, isLocalhost]);

  useEffect(() => {
    let active = true;
    void encodeQrDataUrl(joinUrl, 240).then((url) => {
      if (active) setQrDataUrl(url);
    });
    return () => {
      active = false;
    };
  }, [joinUrl]);

  // ── 文件上載與改名狀態 ──
  const [newDocTitle, setNewDocTitle] = useState('');
  const [progress, setProgress] = useState<PdfLoadProgress | null>(null);
  const [batchAddProgress, setBatchAddProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);
  const [editingDocId, setEditingDocId] = useState<string | null>(null);
  const [editingDocTitle, setEditingDocTitle] = useState('');

  // ── 批量個人報告（呼吸片語 ZIP）狀態 ──
  const [personalReportTitle, setPersonalReportTitle] = useState('呼吸片語報告');
  const [matchedReports, setMatchedReports] = useState<MatchedStudentReportItem[]>([]);
  const [extractingReports, setExtractingReports] = useState(false);
  const [reportUploadProgress, setReportUploadProgress] = useState<{
    done: number;
    total: number;
    label: string;
  } | null>(null);

  // ── 單生單文件重傳／補傳狀態 ──
  const [cellBusyKey, setCellBusyKey] = useState<string | null>(null);
  const cellReplaceTargetRef = useRef<{
    documentId: string;
    studentDocId: string;
    studentLabel: string;
    docTitle: string;
  } | null>(null);
  const cellFileInputRef = useRef<HTMLInputElement>(null);

  const newDocFileInputRef = useRef<HTMLInputElement>(null);
  const appendFileInputRef = useRef<HTMLInputElement>(null);
  const appendTargetDocIdRef = useRef<string | null>(null);
  const batchAddInputRef = useRef<HTMLInputElement>(null);
  const personalReportInputRef = useRef<HTMLInputElement>(null);

  const handleCopyJoinLink = async () => {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = joinUrl;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleDownloadQrPng = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `Alula-QR-${activeWorkCode}.png`;
    a.click();
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSaveLessonMeta({ title: lessonTitle, workCode });
  };

  const handleNewDocUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    try {
      const ok = await onUploadNewDocument(files, newDocTitle, (p) => setProgress(p));
      if (ok) {
        setNewDocTitle('');
        setUploadDrawer('none');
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
      await onAppendFiles(targetId, files, (p) => setProgress(p));
    } finally {
      setProgress(null);
      appendTargetDocIdRef.current = null;
      e.target.value = '';
    }
  };

  const handleBatchAddStudents = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || !onAppendBatchStudents) return;
    setBatchAddProgress({ done: 0, total: files.length, label: '準備補加…' });
    try {
      await onAppendBatchStudents(files, (done, total, label) => {
        setBatchAddProgress({ done, total, label });
      });
      setUploadDrawer('none');
    } finally {
      setBatchAddProgress(null);
      e.target.value = '';
    }
  };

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
      setUploadDrawer('none');
    } finally {
      setReportUploadProgress(null);
    }
  };

  const handleCellFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = cellReplaceTargetRef.current;
    e.target.value = '';
    cellReplaceTargetRef.current = null;
    if (!file || !target || !onReplaceStudentDocFile) return;

    const busyKey = `${target.studentDocId}:${target.documentId}`;
    setCellBusyKey(busyKey);
    try {
      await onReplaceStudentDocFile({ ...target, file });
    } finally {
      setCellBusyKey(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-3 backdrop-blur-xs sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl bg-[#FAF8F4] shadow-2xl ring-1 ring-[#E7DFD1]">
        {/* 頂部標題列 */}
        <div className="flex items-center justify-between border-b border-[#E7DFD1] bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#FAF0EE] text-[#9A5B3E]">
              <FolderOpen className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-extrabold text-[#1C1917]">
                文件與學生檔案管理 · {lesson.title}
              </h2>
              <p className="text-[11px] font-medium text-[#8C7A6B]">
                共 {sortedDocs.length} 份文件 · {sortedStudents.length} 位學生 · 支援單生補傳、重傳與刪除
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#8C7A6B] transition hover:bg-[#F3EDE2] hover:text-[#1C1917]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 3 分頁導覽列 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DFD1] bg-[#F5F1E8] px-5 py-2">
          <div className="inline-flex rounded-xl bg-[#E8E2D5] p-0.5 text-xs font-extrabold">
            <button
              type="button"
              onClick={() => setActiveTab('documents')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                activeTab === 'documents'
                  ? 'bg-white text-[#1C1917] shadow-2xs'
                  : 'text-[#6E6259] hover:text-[#1C1917]'
              }`}
            >
              <FileStack className="h-3.5 w-3.5 text-[#355570]" />
              <span>文件與次序</span>
              <span className="rounded-full bg-[#EFECE4] px-1.5 py-0.2 text-[10px] text-[#57534E]">
                {sortedDocs.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('students')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                activeTab === 'students'
                  ? 'bg-white text-[#1C1917] shadow-2xs'
                  : 'text-[#6E6259] hover:text-[#1C1917]'
              }`}
            >
              <Users className="h-3.5 w-3.5 text-[#3F5F4B]" />
              <span>學生文件對照表</span>
              <span className="rounded-full bg-[#EDF3EF] px-1.5 py-0.2 text-[10px] text-[#3F5F4B]">
                {sortedStudents.length} 人
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                activeTab === 'settings'
                  ? 'bg-white text-[#1C1917] shadow-2xs'
                  : 'text-[#6E6259] hover:text-[#1C1917]'
              }`}
            >
              <Settings className="h-3.5 w-3.5 text-[#8C7A6B]" />
              <span>功課設定與 QR</span>
            </button>
          </div>
        </div>

        {/* 隱藏共用檔案選擇器 */}
        <input
          ref={appendFileInputRef}
          type="file"
          multiple
          accept=".pdf,image/jpeg,image/png,image/webp"
          onChange={(e) => void handleAppendUpload(e)}
          className="hidden"
        />
        <input
          ref={cellFileInputRef}
          type="file"
          accept=".pdf,image/jpeg,image/png,image/webp"
          onChange={(e) => void handleCellFilePicked(e)}
          className="hidden"
        />

        {/* 主內容區 */}
        <div className="flex-1 overflow-y-auto p-5">
          {/* ══════════════════════════════════════════════════════════════════
              分頁 1：文件與次序（清單＋可收合新增文件區）
             ══════════════════════════════════════════════════════════════════ */}
          {activeTab === 'documents' && (
            <div className="space-y-4">
              {/* 精簡新增文件快捷按鈕列（點邊個先展開邊個，畫面永不凌亂） */}
              <div className="flex flex-wrap items-center gap-2">
                {lesson.mode === 'batch' && onAppendBatchStudents && (
                  <button
                    type="button"
                    onClick={() =>
                      setUploadDrawer((d) => (d === 'batch_students' ? 'none' : 'batch_students'))
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition ${
                      uploadDrawer === 'batch_students'
                        ? 'border-[#383B38] bg-[#383B38] text-white'
                        : 'border-[#DCDCD5] bg-white text-[#1C1917] hover:bg-[#F3EDE2]'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    + 補加學生答卷
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    setUploadDrawer((d) => (d === 'template' ? 'none' : 'template'))
                  }
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition ${
                    uploadDrawer === 'template'
                      ? 'border-[#355570] bg-[#355570] text-white'
                      : 'border-[#C2D4E3] bg-[#EBF2F7] text-[#355570] hover:bg-[#DFEAF2]'
                  }`}
                >
                  <FilePlus className="h-3.5 w-3.5" />
                  {lesson.mode === 'batch'
                    ? '+ 上載共用範本／評分紙'
                    : '+ 上載新工作紙（PDF / 圖片）'}
                </button>

                {onAttachPersonalReports && sortedStudents.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setUploadDrawer((d) =>
                        d === 'personal_reports' ? 'none' : 'personal_reports',
                      )
                    }
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition ${
                      uploadDrawer === 'personal_reports'
                        ? 'border-[#3F5F4B] bg-[#3F5F4B] text-white'
                        : 'border-[#C6DACB] bg-[#EDF3EF] text-[#2F4A39] hover:bg-[#E1ECE5]'
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5" />
                    + 批量附加個人報告（呼吸片語 ZIP / PDF）
                  </button>
                )}
              </div>

              {/* 展開抽屜 A：補加學生答卷 */}
              {uploadDrawer === 'batch_students' && onAppendBatchStudents && (
                <div className="rounded-2xl border border-[#383B38]/25 bg-white p-4 shadow-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h3 className="text-xs font-extrabold text-[#1C1917]">
                        補加更多學生答卷（PDF / 圖片）
                      </h3>
                      <p className="mt-0.5 text-[11px] text-[#6E6259]">
                        多選學生掃描檔會直接新增為學生名單，不會改動原本基準卷頁數
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={batchAddProgress !== null}
                      onClick={() => batchAddInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#383B38] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#272A27] disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      選擇學生答卷
                    </button>
                    <input
                      ref={batchAddInputRef}
                      type="file"
                      multiple
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleBatchAddStudents(e)}
                      className="hidden"
                    />
                  </div>
                  {batchAddProgress && (
                    <div className="mt-3 rounded-xl bg-[#F4F3EF] px-3.5 py-2 text-xs font-bold text-[#383B38]">
                      已補加 {batchAddProgress.done} / {batchAddProgress.total} 位學生（
                      {batchAddProgress.label}）…
                    </div>
                  )}
                </div>
              )}

              {/* 展開抽屜 B：上載共用範本／評分紙 或 新工作紙 */}
              {uploadDrawer === 'template' && (
                <div className="rounded-2xl border border-[#C2D4E3] bg-white p-4 shadow-xs">
                  <h3 className="text-xs font-extrabold text-[#355570]">
                    {lesson.mode === 'batch'
                      ? '上載「全班共用範本／評分紙」（上載 1 次，每人各有一份可獨立圈改）'
                      : '上載新工作紙文件（PDF / 圖片）'}
                  </h3>
                  <p className="mt-0.5 mb-3 text-[11px] text-[#6E6259]">
                    {lesson.mode === 'batch'
                      ? '適合「甲部評分紙」、「乙部評分紙」、「評分量表」等：支援並排批改與合併匯出 PDF。'
                      : '多頁 PDF 會自動逐頁拆開成獨立工作紙頁面。'}
                  </p>
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="text"
                      value={newDocTitle}
                      onChange={(e) => setNewDocTitle(e.target.value)}
                      placeholder="名稱（留空則用檔名，例如：乙部評分紙）"
                      className="flex-1 rounded-xl border border-[#C2D4E3] bg-[#FAF9F6] px-3.5 py-2 text-sm outline-none focus:border-[#355570] focus:bg-white"
                    />
                    <button
                      type="button"
                      disabled={progress !== null}
                      onClick={() => newDocFileInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#355570] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#294359] disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      選擇檔案上載
                    </button>
                    <input
                      ref={newDocFileInputRef}
                      type="file"
                      multiple
                      accept=".pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => void handleNewDocUpload(e)}
                      className="hidden"
                    />
                  </div>
                  {progress && (
                    <div className="mt-3 rounded-xl bg-[#EBF2F7] px-3.5 py-2 text-xs font-semibold text-[#355570]">
                      正在解析「{progress.fileName}」：第 {progress.current} / {progress.total} 頁…
                    </div>
                  )}
                </div>
              )}

              {/* 展開抽屜 C：批量附加個人報告（呼吸片語 ZIP / 多份 PDF） */}
              {uploadDrawer === 'personal_reports' && onAttachPersonalReports && (
                <div className="rounded-2xl border border-[#C6DACB] bg-white p-4 shadow-xs">
                  <h3 className="text-xs font-extrabold text-[#2F4A39]">
                    批量附加「每生專屬個人報告」（支援直接選取呼吸片語 PDF ZIP 或多份 PDF）
                  </h3>
                  <p className="mt-0.5 mb-3 text-[11px] text-[#4E5E54]">
                    免解壓！系統自動按「4 位學號／中文姓名／2 位班號」配對給每位學生，確認配對表後一鍵匯入。
                  </p>
                  <div className="flex flex-col gap-2.5 sm:flex-row">
                    <input
                      type="text"
                      value={personalReportTitle}
                      onChange={(e) => setPersonalReportTitle(e.target.value)}
                      placeholder="分頁名稱（例如：呼吸片語報告）"
                      className="flex-1 rounded-xl border border-[#C6DACB] bg-[#FAF9F6] px-3.5 py-2 text-sm outline-none focus:border-[#3F5F4B] focus:bg-white"
                    />
                    <button
                      type="button"
                      disabled={extractingReports || reportUploadProgress !== null}
                      onClick={() => personalReportInputRef.current?.click()}
                      className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#3F5F4B] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#324D3C] disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {extractingReports ? '正在解壓配對…' : '選擇 ZIP / 多份 PDF'}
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
                    <div className="mt-3 rounded-xl border border-[#C6DACB] bg-[#FAFDFB] p-3">
                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-extrabold text-[#1C1917]">
                          配對預覽：共 {matchedReports.length} 份 · 已配對{' '}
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
                            className="rounded-lg border border-[#DCDCD5] bg-white px-2.5 py-1 text-[11px] font-bold text-[#6E6259]"
                          >
                            清除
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
                            確認匯入（
                            {matchedReports.filter((r) => Boolean(r.matchedStudentId)).length} 份）
                          </button>
                        </div>
                      </div>
                      <div className="max-h-52 divide-y divide-[#ECEFEA] overflow-y-auto rounded-lg border border-[#E2EAE4] bg-white">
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
                                {item.matchedStudentId
                                  ? item.matchReason
                                  : '未自動配對（請手動選擇）'}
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
                              className="max-w-48 rounded-lg border border-[#DCDCD5] bg-[#FAF9F6] px-2 py-1 text-xs font-bold text-[#1C1917]"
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
                    <div className="mt-3 rounded-xl bg-[#EDF3EF] px-3.5 py-2 text-xs font-bold text-[#2F4A39]">
                      正在上載並配對個人報告：{reportUploadProgress.done} /{' '}
                      {reportUploadProgress.total}（{reportUploadProgress.label}）…
                    </div>
                  )}
                </div>
              )}

              {/* 文件清單（可改名、↑↓ 調匯出 PDF 次序、一鍵刪除整份文件） */}
              <div className="rounded-2xl border border-[#E7DFD1] bg-white p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-extrabold text-[#1C1917]">
                      本功課文件與匯出 PDF 次序（共 {sortedDocs.length} 份）
                    </h3>
                    <p className="text-[11px] text-[#8C7A6B]">
                      按 ↑ / ↓ 可調整批改分頁、查簿與合併匯出 PDF 的先後次序；需要對單一學生重傳或刪除報告請切去「學生文件對照表」。
                    </p>
                  </div>
                </div>

                {sortedDocs.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#DCDCD5] py-8 text-center text-xs text-[#8C7A6B]">
                    尚未上載任何文件，請點上方按鈕新增。
                  </div>
                ) : (
                  <div className="space-y-2">
                    {sortedDocs.map((doc, idx) => {
                      const dPages = docPagesMap.get(doc.id) ?? [];
                      const kind = docKindMap.get(doc.id) ?? 'template';
                      const uploadedStudentCount =
                        kind === 'per_student'
                          ? sortedStudents.filter(
                              (s) =>
                                (studentDocCustomPageCountMap.get(`${s.id}:${doc.id}`) ?? 0) > 0,
                            ).length
                          : sortedStudents.length;
                      const isEditing = editingDocId === doc.id;

                      return (
                        <div
                          key={doc.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#ECEAE3] bg-[#FAF9F6] px-3.5 py-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#E8E2D5] text-xs font-extrabold text-[#44403C]">
                              {idx + 1}
                            </span>

                            {isEditing ? (
                              <form
                                onSubmit={async (e) => {
                                  e.preventDefault();
                                  if (editingDocTitle.trim()) {
                                    await onRenameDocument(doc.id, editingDocTitle.trim());
                                  }
                                  setEditingDocId(null);
                                }}
                                className="flex min-w-0 flex-1 items-center gap-1.5"
                              >
                                <input
                                  type="text"
                                  autoFocus
                                  value={editingDocTitle}
                                  onChange={(e) => setEditingDocTitle(e.target.value)}
                                  className="min-w-0 flex-1 rounded-lg border border-[#537B9C] bg-white px-2 py-1 text-xs font-bold outline-none"
                                />
                                <button
                                  type="submit"
                                  className="rounded-lg bg-[#3F5F4B] px-2.5 py-1 text-[11px] font-bold text-white"
                                >
                                  儲存
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingDocId(null)}
                                  className="rounded-lg border border-[#DCDCD5] bg-white px-2 py-1 text-[11px] font-bold text-[#6E6259]"
                                >
                                  取消
                                </button>
                              </form>
                            ) : (
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="truncate text-sm font-extrabold text-[#1C1917]">
                                    {doc.title}
                                  </span>
                                  {kind === 'per_student' ? (
                                    <span className="rounded-full bg-[#EDF3EF] px-2 py-0.5 text-[10px] font-extrabold text-[#2F4A39]">
                                      每人獨立文件 · 已上載 {uploadedStudentCount}/
                                      {sortedStudents.length} 人
                                    </span>
                                  ) : (
                                    <span className="rounded-full bg-[#EBF2F7] px-2 py-0.5 text-[10px] font-extrabold text-[#355570]">
                                      全班共用範本 · {dPages.length} 頁
                                    </span>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>

                          {/* 操作按鈕：預覽、追加頁（Live/範本）、改名、↑↓ 排序、刪除整份文件 */}
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                const firstStu =
                                  kind === 'per_student'
                                    ? sortedStudents.find(
                                        (s) =>
                                          (studentDocCustomPageCountMap.get(`${s.id}:${doc.id}`) ??
                                            0) > 0,
                                      ) ?? sortedStudents[0] ?? null
                                    : null;
                                setPreviewTarget({
                                  documentId: doc.id,
                                  studentDocId: firstStu?.id ?? null,
                                  pageIndex: 0,
                                });
                              }}
                              title={`預覽《${doc.title}》`}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#C2D4E3] bg-[#F4F8FB] px-2 py-1 text-[11px] font-bold text-[#355570] transition hover:bg-[#EBF2F7]"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>預覽</span>
                            </button>

                            {kind === 'template' && (
                              <button
                                type="button"
                                onClick={() => {
                                  appendTargetDocIdRef.current = doc.id;
                                  appendFileInputRef.current?.click();
                                }}
                                title="追加頁面至此文件"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#DCDCD5] bg-white px-2 py-1 text-[11px] font-bold text-[#355570] hover:bg-[#EBF2F7]"
                              >
                                <FilePlus className="h-3 w-3" />
                                <span className="hidden sm:inline">追加頁</span>
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                setEditingDocId(doc.id);
                                setEditingDocTitle(doc.title);
                              }}
                              title="更改文件名稱"
                              className="rounded-lg border border-[#DCDCD5] bg-white p-1.5 text-[#6E6259] hover:bg-[#F3EDE2] hover:text-[#1C1917]"
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </button>

                            {onReorderDocuments && sortedDocs.length > 1 && (
                              <>
                                <button
                                  type="button"
                                  disabled={idx === 0}
                                  onClick={() => void moveDocumentOrder(doc.id, -1)}
                                  title="往前移"
                                  className="rounded-lg border border-[#DCDCD5] bg-white p-1.5 text-[#57534E] hover:bg-[#F3EDE2] disabled:opacity-30"
                                >
                                  <ArrowUp className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={idx === sortedDocs.length - 1}
                                  onClick={() => void moveDocumentOrder(doc.id, 1)}
                                  title="往後移"
                                  className="rounded-lg border border-[#DCDCD5] bg-white p-1.5 text-[#57534E] hover:bg-[#F3EDE2] disabled:opacity-30"
                                >
                                  <ArrowDown className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}

                            <button
                              type="button"
                              onClick={() => {
                                const msg =
                                  idx === 0 && lesson.mode === 'batch'
                                    ? `確定刪除基準文件《${doc.title}》？此操作會移除所有學生在此文件上的頁面與批改，且無法復原。`
                                    : `確定刪除整份《${doc.title}》？（所有學生於此文件上的頁面／報告會一併移除，不影響其他文件）`;
                                if (window.confirm(msg)) {
                                  void onDeleteDocument(doc.id);
                                }
                              }}
                              title="刪除整份文件"
                              className="rounded-lg border border-[#DCDCD5] bg-white p-1.5 text-[#8C7A6B] hover:border-rose-200 hover:bg-rose-50 hover:text-[#B55647]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              分頁 2：以學生為中心的文件對照表（每格可單獨補傳／重傳／清除）
             ══════════════════════════════════════════════════════════════════ */}
          {activeTab === 'students' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="relative w-full max-w-xs">
                  <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[#8C7A6B]" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="搜尋學號或學生姓名…"
                    className="w-full rounded-xl border border-[#DCDCD5] bg-white py-1.5 pr-3 pl-8 text-xs font-medium text-[#1C1917] outline-none focus:border-[#537B9C]"
                  />
                </div>
                <p className="text-[11px] font-medium text-[#6E6259]">
                  每一格對應一位學生的一份文件：可直接單獨「補傳／重傳 PDF」或「刪除此份報告」（不影響其他文件）。
                </p>
              </div>

              {filteredStudents.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#DCDCD5] bg-white py-10 text-center text-xs text-[#8C7A6B]">
                  {sortedStudents.length === 0
                    ? '此功課尚未有學生名單。'
                    : '找不到符合搜尋條件的學生。'}
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border border-[#E7DFD1] bg-white">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E7DFD1] bg-[#F5F1E8] text-[11px] font-extrabold text-[#57534E]">
                        <th className="sticky left-0 z-10 bg-[#F5F1E8] px-3.5 py-2.5">
                          學生（{filteredStudents.length}）
                        </th>
                        {sortedDocs.map((doc) => {
                          const kind = docKindMap.get(doc.id) ?? 'template';
                          return (
                            <th key={doc.id} className="min-w-40 px-3 py-2.5">
                              <div className="truncate text-[#1C1917]">{doc.title}</div>
                              <div className="text-[10px] font-semibold text-[#8C7A6B]">
                                {kind === 'per_student' ? '每人獨立文件' : '全班共用範本'}
                              </div>
                            </th>
                          );
                        })}
                        {onDeleteStudent && <th className="w-16 px-2 py-2.5 text-center">學生</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F0ECE4]">
                      {filteredStudents.map((stu) => (
                        <tr key={stu.id} className="hover:bg-[#FAF8F4]">
                          <td className="sticky left-0 z-10 bg-white px-3.5 py-2.5 font-extrabold text-[#1C1917] whitespace-nowrap">
                            {stu.studentKey}
                          </td>

                          {sortedDocs.map((doc) => {
                            const kind = docKindMap.get(doc.id) ?? 'template';
                            const dPages = docPagesMap.get(doc.id) ?? [];
                            const cellKey = `${stu.id}:${doc.id}`;
                            const uploadedCount = studentDocCustomPageCountMap.get(cellKey) ?? 0;
                            const isBusy = cellBusyKey === cellKey;

                            if (kind === 'template') {
                              return (
                                <td key={doc.id} className="px-3 py-2">
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EBF2F7] px-2.5 py-0.5 text-[11px] font-bold text-[#355570]">
                                    <Check className="h-3 w-3" />
                                    共用（{dPages.length} 頁）
                                  </span>
                                </td>
                              );
                            }

                            return (
                              <td key={doc.id} className="px-3 py-2">
                                {isBusy ? (
                                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#537B9C]">
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    處理中…
                                  </span>
                                ) : uploadedCount > 0 ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="inline-flex items-center gap-0.5 rounded-full bg-[#EDF3EF] px-2 py-0.5 text-[11px] font-extrabold text-[#2F4A39]">
                                      <Check className="h-3 w-3" />
                                      {uploadedCount} 頁
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPreviewTarget({
                                          documentId: doc.id,
                                          studentDocId: stu.id,
                                          pageIndex: 0,
                                        })
                                      }
                                      title={`預覽「${stu.studentKey}」的《${doc.title}》`}
                                      className="inline-flex items-center gap-0.5 rounded-lg border border-[#C2D4E3] bg-[#F4F8FB] px-1.5 py-0.5 text-[10px] font-bold text-[#355570] hover:bg-[#EBF2F7]"
                                    >
                                      <Eye className="h-2.5 w-2.5" />
                                      預覽
                                    </button>
                                    {onReplaceStudentDocFile && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          cellReplaceTargetRef.current = {
                                            documentId: doc.id,
                                            studentDocId: stu.id,
                                            studentLabel: stu.studentKey,
                                            docTitle: doc.title,
                                          };
                                          cellFileInputRef.current?.click();
                                        }}
                                        title={`重新上載「${stu.studentKey}」的《${doc.title}》`}
                                        className="inline-flex items-center gap-0.5 rounded-lg border border-[#DCDCD5] bg-white px-1.5 py-0.5 text-[10px] font-bold text-[#355570] hover:bg-[#EBF2F7]"
                                      >
                                        <RefreshCw className="h-2.5 w-2.5" />
                                        重傳
                                      </button>
                                    )}
                                    {onClearStudentDocFile && (
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          if (
                                            !window.confirm(
                                              `確定刪除「${stu.studentKey}」的《${doc.title}》？（不影響該學生其他文件）`,
                                            )
                                          ) {
                                            return;
                                          }
                                          setCellBusyKey(cellKey);
                                          try {
                                            await onClearStudentDocFile({
                                              documentId: doc.id,
                                              studentDocId: stu.id,
                                              pageIds: dPages.map((p) => p.id),
                                              studentLabel: stu.studentKey,
                                              docTitle: doc.title,
                                            });
                                          } finally {
                                            setCellBusyKey(null);
                                          }
                                        }}
                                        title={`刪除此學生的《${doc.title}》`}
                                        className="rounded-lg border border-[#DCDCD5] bg-white p-1 text-[#8C7A6B] hover:border-rose-200 hover:bg-rose-50 hover:text-[#B55647]"
                                      >
                                        <Trash2 className="h-2.5 w-2.5" />
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] font-semibold text-[#A8A095]">
                                      未上載
                                    </span>
                                    {onReplaceStudentDocFile && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          cellReplaceTargetRef.current = {
                                            documentId: doc.id,
                                            studentDocId: stu.id,
                                            studentLabel: stu.studentKey,
                                            docTitle: doc.title,
                                          };
                                          cellFileInputRef.current?.click();
                                        }}
                                        className="inline-flex items-center gap-0.5 rounded-lg border border-[#C6DACB] bg-[#EDF3EF] px-2 py-0.5 text-[10px] font-extrabold text-[#2F4A39] hover:bg-[#DFECE4]"
                                      >
                                        <Upload className="h-2.5 w-2.5" />
                                        補傳
                                      </button>
                                    )}
                                  </div>
                                )}
                              </td>
                            );
                          })}

                          {onDeleteStudent && (
                            <td className="px-2 py-2 text-center">
                              <button
                                type="button"
                                onClick={() => {
                                  if (
                                    window.confirm(
                                      `確定刪除學生「${stu.studentKey}」整筆紀錄（包括所有答卷、報告與評分）？`,
                                    )
                                  ) {
                                    void onDeleteStudent(stu.id, stu.studentKey);
                                  }
                                }}
                                title={`刪除學生「${stu.studentKey}」`}
                                className="rounded-lg p-1.5 text-[#8C7A6B] hover:bg-rose-50 hover:text-[#B55647]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              分頁 3：功課設定與學生 QR Code
             ══════════════════════════════════════════════════════════════════ */}
          {activeTab === 'settings' && (
            <div className="space-y-4">
              <form
                onSubmit={(e) => void handleSaveMeta(e)}
                className="rounded-2xl border border-[#E7DFD1] bg-white p-4"
              >
                <h3 className="mb-3 text-xs font-extrabold text-[#1C1917]">功課基本資料</h3>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] font-bold text-[#57534E]">
                      功課名稱
                    </label>
                    <input
                      type="text"
                      value={lessonTitle}
                      onChange={(e) => setLessonTitle(e.target.value)}
                      className="w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 text-sm font-semibold text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-[#57534E]">
                      課堂代碼（Work Code）
                    </label>
                    <input
                      type="text"
                      value={workCode}
                      onChange={(e) => setWorkCode(e.target.value.toUpperCase())}
                      className="w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 font-mono text-sm font-bold text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
                    />
                  </div>
                </div>
                <div className="mt-3 flex justify-end">
                  <button
                    type="submit"
                    className="rounded-xl bg-[#383B38] px-4 py-1.5 text-xs font-extrabold text-white hover:bg-[#272A27]"
                  >
                    儲存名稱與代碼
                  </button>
                </div>
              </form>

              {/* 本功課專屬「錯別字改正頁」嵌入開關（預設關閉，老師勾選後才於學生端及匯出 PDF 尾頁自動附上） */}
              <div className="rounded-2xl border border-[#E8C5BE] bg-[#FCF8F7] p-4">
                <label className="flex cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    disabled={typoToggleSaving}
                    checked={includeTypoReport}
                    onChange={(e) => void handleToggleTypoReport(e.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#B55647]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold text-[#7F291D]">
                      <span>□ 批改後於 PDF 尾頁自動嵌入「手寫錯別字改正頁」</span>
                      <span className="rounded-full bg-white px-2 py-0.5 text-[10px] font-bold text-[#9C5B52] ring-1 ring-[#E8C5BE]">
                        {includeTypoReport ? '已啟用' : '預設關閉'}
                      </span>
                    </div>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#6E6259]">
                      勾選後，凡老師於批改頁用「□ 錯別字框」標記過的錯字，學生下載個人 PDF 或老師匯出已批改 PDF 時，都會自動喺尾頁嵌入一張 5×6 錯字改正頁（附「正字：＿＿＿」橫線）。冇勾選就完全唔會出現。
                    </p>
                  </div>
                </label>
              </div>

              <div className="flex flex-col items-center gap-4 rounded-2xl border border-[#E7DFD1] bg-white p-4 sm:flex-row">
                {qrDataUrl && (
                  <img
                    src={qrDataUrl}
                    alt="學生入座 QR Code"
                    className="h-32 w-32 shrink-0 rounded-2xl border border-[#E7DFD1] bg-white p-1.5"
                  />
                )}
                <div className="min-w-0 flex-1 space-y-2 text-center sm:text-left">
                  <div className="text-xs font-extrabold text-[#1C1917]">
                    學生掃碼入座連結（Work Code：{activeWorkCode}）
                  </div>
                  <div className="truncate rounded-xl border border-[#EFECE4] bg-[#FAF9F6] px-3 py-1.5 font-mono text-xs text-[#57534E]">
                    {joinUrl}
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
                    <button
                      type="button"
                      onClick={() => void handleCopyJoinLink()}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCDCD5] bg-white px-3 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-[#F3EDE2]"
                    >
                      {copiedLink ? (
                        <Check className="h-3.5 w-3.5 text-[#3F5F4B]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedLink ? '已複製連結' : '複製學生連結'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowBigQr(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#537B9C] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#456987]"
                    >
                      <QrCode className="h-3.5 w-3.5" />
                      投屏大 QR Code
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadQrPng}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCDCD5] bg-white px-3 py-1.5 text-xs font-bold text-[#57534E] hover:bg-[#F3EDE2]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      下載 QR PNG
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 底部操作列 */}
        <div className="flex items-center justify-between border-t border-[#E7DFD1] bg-white px-5 py-3">
          <span className="text-xs font-semibold text-[#8C7A6B]">
            共 {sortedStudents.length} 位學生 · {sortedDocs.length} 份文件
          </span>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#575A5E] px-5 py-2 text-xs font-extrabold text-white transition hover:bg-[#45484C]"
          >
            <Check className="h-3.5 w-3.5" />
            完成並返回工作紙
          </button>
        </div>
      </div>

      {previewTarget && (() => {
        const previewDoc = sortedDocs.find((d) => d.id === previewTarget.documentId);
        if (!previewDoc) return null;
        const previewKind = docKindMap.get(previewDoc.id) ?? 'template';
        const rawDocPages = docPagesMap.get(previewDoc.id) ?? [];
        const previewStu =
          previewKind === 'per_student'
            ? sortedStudents.find((s) => s.id === previewTarget.studentDocId) ??
              sortedStudents[0] ??
              null
            : null;
        const stuPdList = previewStu
          ? studentPageData.filter((pd) => pd.studentDocId === previewStu.id)
          : [];
        const previewPages = previewStu
          ? filterVisibleStudentPages(rawDocPages, stuPdList, { lessonMode: lesson.mode })
          : rawDocPages;
        const safeIdx = Math.min(Math.max(0, previewTarget.pageIndex), Math.max(0, previewPages.length - 1));
        const currentPage = previewPages[safeIdx] ?? null;
        const currentPd =
          previewStu && currentPage
            ? stuPdList.find((pd) => pd.pageId === currentPage.id) ?? null
            : null;
        const currentUrl = currentPd?.customBaseImageUrl || currentPage?.baseImageUrl || '';

        return (
          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) setPreviewTarget(null);
            }}
            className="fixed inset-0 z-60 flex items-center justify-center bg-[#1C1917]/65 p-3 backdrop-blur-xs sm:p-5"
          >
            <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl bg-[#FAF8F4] shadow-2xl ring-1 ring-[#E7DFD1]">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E7DFD1] bg-white px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <Eye className="h-4 w-4 shrink-0 text-[#537B9C]" />
                  <span className="truncate text-sm font-extrabold text-[#1C1917]">
                    預覽：{previewDoc.title}
                  </span>
                  {previewKind === 'per_student' && sortedStudents.length > 0 && (
                    <select
                      aria-label="切換預覽學生"
                      value={previewStu?.id ?? ''}
                      onChange={(e) =>
                        setPreviewTarget({
                          documentId: previewDoc.id,
                          studentDocId: e.target.value,
                          pageIndex: 0,
                        })
                      }
                      className="max-w-48 rounded-lg border border-[#C2D4E3] bg-[#F4F8FB] px-2 py-1 text-xs font-bold text-[#355570] outline-none"
                    >
                      {sortedStudents.map((s) => {
                        const cnt = studentDocCustomPageCountMap.get(`${s.id}:${previewDoc.id}`) ?? 0;
                        return (
                          <option key={s.id} value={s.id}>
                            {s.studentKey}（{cnt > 0 ? `${cnt} 頁` : '未上載'}）
                          </option>
                        );
                      })}
                    </select>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {previewPages.length > 1 && (
                    <div className="flex items-center gap-1 rounded-xl border border-[#E7DFD1] bg-[#FAF8F4] px-1.5 py-0.5 text-xs font-bold text-[#1C1917]">
                      <button
                        type="button"
                        disabled={safeIdx <= 0}
                        onClick={() =>
                          setPreviewTarget((prev) =>
                            prev ? { ...prev, pageIndex: Math.max(0, safeIdx - 1) } : null,
                          )
                        }
                        className="rounded-lg p-1 hover:bg-[#EFECE4] disabled:opacity-30"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="px-1 tabular-nums">
                        第 {safeIdx + 1} / {previewPages.length} 頁
                      </span>
                      <button
                        type="button"
                        disabled={safeIdx >= previewPages.length - 1}
                        onClick={() =>
                          setPreviewTarget((prev) =>
                            prev
                              ? { ...prev, pageIndex: Math.min(previewPages.length - 1, safeIdx + 1) }
                              : null,
                          )
                        }
                        className="rounded-lg p-1 hover:bg-[#EFECE4] disabled:opacity-30"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewTarget(null)}
                    className="rounded-xl p-1.5 text-[#8C7A6B] hover:bg-[#F3EDE2] hover:text-[#1C1917]"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-auto bg-[#F2EFE8] p-4">
                {currentUrl ? (
                  <PreviewPageImage
                    url={currentUrl}
                    alt={`${previewDoc.title} 第 ${safeIdx + 1} 頁`}
                  />
                ) : (
                  <div className="flex h-64 items-center justify-center text-xs font-bold text-[#8C7A6B]">
                    此學生尚未上載此文件
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {showBigQr && (
        <StudentJoinQrModal
          lessonTitle={lessonTitle || lesson.title}
          workCode={activeWorkCode}
          onClose={() => setShowBigQr(false)}
        />
      )}
    </div>
  );
}
