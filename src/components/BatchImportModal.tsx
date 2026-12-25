import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  FileStack,
  Loader2,
  RefreshCw,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { formatRosterLabel, normalizeWorkCode, type RosterFolder } from '@/core';
import {
  createStudentSelfUploadBatchLesson,
  executeBatchStudentImport,
  parseStudentIdentityFromFileName,
  type BatchImportProgress,
  type BatchStudentFileItem,
} from '@/core/storage';

const CREATE_NEW_ROSTER_SENTINEL = '__create_new__';

export interface BatchImportModalProps {
  rosters: readonly RosterFolder[];
  initialRosterId: string | null;
  onRequestCode: () => Promise<string>;
  onSuccess: (result: {
    lessonId: string;
    studentCount: number;
    maxPages: number;
    rosterId: string | null;
    newRoster?: { academicYear: string; className: string };
  }) => Promise<void>;
  onClose: () => void;
}

/**
 * 模式 B：已做完答卷批次匯入彈窗（一次上載 30 份學生 PDF／圖片）：
 * - 自動從檔名辨識學號與姓名，支援即時修改、補加或刪除檔案
 * - 可指定其中一份為「基準卷（框題範本）」，建立後於備課頁拉框即按比例套用全班
 * - 逐份分批解析並顯示即時進度條，避免瀏覽器一次過解析過多 PDF 爆 RAM
 */
export function BatchImportModal({
  rosters,
  initialRosterId,
  onRequestCode,
  onSuccess,
  onClose,
}: BatchImportModalProps) {
  const [batchKind, setBatchKind] = useState<'teacher_batch' | 'student_self_pdf'>('teacher_batch');
  const [title, setTitle] = useState('');
  const [workCode, setWorkCode] = useState('');
  const [selectedRoster, setSelectedRoster] = useState<string>(initialRosterId ?? '');
  const [newYear, setNewYear] = useState('26-27');
  const [newClass, setNewClass] = useState('');
  const [items, setItems] = useState<BatchStudentFileItem[]>([]);
  const [baselineId, setBaselineId] = useState<string>('');
  const [progress, setProgress] = useState<BatchImportProgress | null>(null);
  const [creatingSelfUpload, setCreatingSelfUpload] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const hasRequestedCodeRef = useRef(false);

  useEffect(() => {
    if (!hasRequestedCodeRef.current) {
      hasRequestedCodeRef.current = true;
      void onRequestCode().then((code) => {
        setWorkCode((prev) => (prev.trim() ? prev : code));
      });
    }
  }, [onRequestCode]);

  const handleAddFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: BatchStudentFileItem[] = Array.from(fileList).map((file, idx) => {
      const parsed = parseStudentIdentityFromFileName(file.name);
      return {
        id: `bf_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
        file,
        studentNo: parsed.studentNo,
        displayName: parsed.displayName,
        needsReview: parsed.needsReview,
      };
    });

    setItems((prev) => {
      const next = [...prev, ...added].sort((a, b) => {
        const ka = `${a.studentNo || '999'} ${a.displayName}`;
        const kb = `${b.studentNo || '999'} ${b.displayName}`;
        return ka.localeCompare(kb, 'zh-Hant', { numeric: true });
      });
      if (!baselineId && next.length > 0) {
        setBaselineId(next[0].id);
      }
      return next;
    });
  };

  const handleUpdateItem = (id: string, patch: Partial<Pick<BatchStudentFileItem, 'studentNo' | 'displayName'>>) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === id ? { ...it, ...patch, needsReview: false } : it,
      ),
    );
  };

  const handleRemoveItem = (id: string) => {
    setItems((prev) => {
      const next = prev.filter((it) => it.id !== id);
      if (baselineId === id) {
        setBaselineId(next[0]?.id ?? '');
      }
      return next;
    });
  };

  const handleStartImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (progress || creatingSelfUpload) return;
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setErrorMsg('請輸入批次批改任務名稱。');
      return;
    }

    const isCreatingRoster =
      selectedRoster === CREATE_NEW_ROSTER_SENTINEL &&
      (newYear.trim().length > 0 || newClass.trim().length > 0);
    const rosterPayload = {
      rosterId:
        selectedRoster && selectedRoster !== CREATE_NEW_ROSTER_SENTINEL
          ? selectedRoster
          : null,
      ...(isCreatingRoster
        ? {
            newRoster: {
              academicYear: newYear.trim() || '26-27',
              className: newClass.trim() || '新班別',
            },
          }
        : {}),
    };

    // 模式 2：學生自助交卷（派 Class Code，只限學生上載 PDF）
    if (batchKind === 'student_self_pdf') {
      setErrorMsg(null);
      setCreatingSelfUpload(true);
      try {
        const created = await createStudentSelfUploadBatchLesson({
          title: cleanTitle,
          workCode: normalizeWorkCode(workCode),
        });
        await onSuccess({
          lessonId: created.lessonId,
          studentCount: 0,
          maxPages: 1,
          ...rosterPayload,
        });
        onClose();
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '建立學生交卷任務失敗，請重試。');
      } finally {
        setCreatingSelfUpload(false);
      }
      return;
    }

    if (items.length === 0) {
      setErrorMsg('請先選擇至少一份學生答卷（PDF 或圖片）。');
      return;
    }

    setErrorMsg(null);
    const initStatuses: Record<string, 'pending'> = {};
    for (const it of items) initStatuses[it.id] = 'pending';
    setProgress({
      completedCount: 0,
      failedCount: 0,
      totalFiles: items.length,
      activeLabels: [],
      detail: '準備並行加速上載…',
      itemStatuses: initStatuses,
    });

    try {
      const res = await executeBatchStudentImport({
        title: cleanTitle,
        workCode: normalizeWorkCode(workCode),
        items,
        baselineItemId: baselineId || items[0].id,
        onProgress: (p) => setProgress(p),
      });

      await onSuccess({
        ...res,
        ...rosterPayload,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '批次匯入失敗，請重試。');
    } finally {
      setProgress(null);
    }
  };

  const isBusy = Boolean(progress) || creatingSelfUpload;
  const progressPct =
    progress && progress.totalFiles > 0
      ? Math.min(100, Math.round(((progress.completedCount + progress.failedCount) / progress.totalFiles) * 100))
      : 0;
  const reviewCount = items.filter((it) => it.needsReview).length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#6C7278]/50 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#E7DFD1] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 頂部 */}
        <div className="flex items-center justify-between border-b border-[#EFE8DB] bg-[#FAF6EE] px-6 py-4">
          <div className="flex items-center gap-2.5">
            <FileStack className="h-5 w-5 text-[#383B38]" />
            <div>
              <h2 className="text-base font-extrabold text-[#1C1917]">
                批次匯入已做完答卷（模式 B）
              </h2>
              <p className="text-xs text-[#8C7A6B]">
                一次多選最多 30+ 份學生 PDF／圖片，自動認名並指定「基準卷」套框至全班
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#8C7A6B] hover:bg-[#EFE8DB] hover:text-[#1C1917] disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 內容 */}
        <form onSubmit={(e) => void handleStartImport(e)} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            {/* 雙入口切換：老師批次上載 vs 學生自助交卷（只限 PDF） */}
            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/80 p-1.5 sm:grid-cols-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setBatchKind('teacher_batch');
                  setErrorMsg(null);
                }}
                className={`rounded-xl px-3 py-2.5 text-left transition ${
                  batchKind === 'teacher_batch'
                    ? 'bg-white text-[#1C1917] shadow-xs ring-1 ring-[#D6CCBC]'
                    : 'text-[#6E6259] hover:bg-white/60'
                }`}
              >
                <div className="text-xs font-extrabold">老師批次上載全班 PDF</div>
                <div className="mt-0.5 text-[10px] font-medium text-[#8C7A6B]">
                  一次選 30+ 份學生掃描卷匯入批改
                </div>
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setBatchKind('student_self_pdf');
                  setErrorMsg(null);
                }}
                className={`rounded-xl px-3 py-2.5 text-left transition ${
                  batchKind === 'student_self_pdf'
                    ? 'bg-white text-[#22394D] shadow-xs ring-1 ring-[#537B9C]/40'
                    : 'text-[#6E6259] hover:bg-white/60'
                }`}
              >
                <div className="text-xs font-extrabold">📤 學生自助交卷（派 Class Code · 只限 PDF）</div>
                <div className="mt-0.5 text-[10px] font-medium text-[#5C666F]">
                  學生登入 Class Code 直接上載 PDF，自動綁 4 位學號
                </div>
              </button>
            </div>

            {/* 基本設定 */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
              <div className="sm:col-span-5">
                <label className="mb-1 block text-xs font-bold text-[#44403C]">任務名稱</label>
                <input
                  type="text"
                  required
                  disabled={isBusy}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="例如：中五上考卷一（已掃描卷）"
                  className="w-full rounded-xl border border-[#DDD3C3] bg-white px-3 py-2 text-xs font-medium outline-none focus:border-[#383B38]"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="mb-1 block text-xs font-bold text-[#44403C]">
                  查卷代碼（Work Code）
                </label>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    required
                    disabled={isBusy}
                    value={workCode}
                    onChange={(e) => setWorkCode(e.target.value.toUpperCase())}
                    className="min-w-0 flex-1 rounded-xl border border-[#DDD3C3] bg-white px-3 py-2 font-mono text-xs font-bold uppercase outline-none focus:border-[#383B38]"
                  />
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void onRequestCode().then(setWorkCode)}
                    title="換一個代碼"
                    className="rounded-xl border border-[#DDD3C3] bg-[#FAF6EE] px-2.5 text-[#57534E] hover:bg-[#EFE8DB]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-xs font-bold text-[#44403C]">學年／班別</label>
                <select
                  disabled={isBusy}
                  value={selectedRoster}
                  onChange={(e) => setSelectedRoster(e.target.value)}
                  className="w-full rounded-xl border border-[#DDD3C3] bg-white px-2.5 py-2 text-xs font-semibold outline-none focus:border-[#383B38]"
                >
                  <option value="">未分類</option>
                  {rosters.map((r) => (
                    <option key={r.id} value={r.id}>
                      {formatRosterLabel(r)}
                    </option>
                  ))}
                  <option value={CREATE_NEW_ROSTER_SENTINEL}>＋ 新增班別…</option>
                </select>
              </div>
            </div>

            {selectedRoster === CREATE_NEW_ROSTER_SENTINEL && (
              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/70 p-3">
                <input
                  type="text"
                  value={newYear}
                  onChange={(e) => setNewYear(e.target.value)}
                  placeholder="學年（如 26-27）"
                  className="rounded-xl border border-[#DDD3C3] bg-white px-3 py-1.5 text-xs font-bold outline-none"
                />
                <input
                  type="text"
                  value={newClass}
                  onChange={(e) => setNewClass(e.target.value)}
                  placeholder="班別（如 5B）"
                  className="rounded-xl border border-[#DDD3C3] bg-white px-3 py-1.5 text-xs font-bold outline-none"
                />
              </div>
            )}

            {/* 模式切換內容：學生自助交卷說明 vs 老師批次多選上載區 */}
            {batchKind === 'student_self_pdf' ? (
              <div className="rounded-2xl border border-[#C2D4E3] bg-[#F4F8FB] p-4 text-xs leading-relaxed text-[#355570]">
                <p className="font-extrabold text-[#22394D]">
                  📤 學生自助交卷模式（Strict PDF Only）
                </p>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] font-semibold">
                  <li>建立後即產生 Class Code 與 QR Code，毋須預先上載學生答卷。</li>
                  <li>學生入房後<strong>只見純 PDF 投遞箱（無畫筆與多餘按鈕）</strong>，嚴格只接受 <code className="rounded bg-white px-1">.pdf</code> 檔（上限 20 頁 / 25MB）。</li>
                  <li>上載後自動壓縮每頁並綁定學生的 <strong>4 位學號與中文姓名</strong>（完全免對名），即時出現於老師批改總覽！</li>
                  <li>老師喺總表按「已鎖定（截止）」後，學生即無法再上載或覆蓋。</li>
                </ul>
              </div>
            ) : (
            <>
            {/* 多選上載區 */}
            <div className="rounded-2xl border-2 border-dashed border-[#D6CCBC] bg-[#FAF6EE]/60 p-4 text-center">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  handleAddFiles(e.target.files);
                  e.target.value = '';
                }}
                className="hidden"
              />
              <button
                type="button"
                disabled={isBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-xl bg-[#6C7278] px-4 py-2.5 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                {items.length === 0
                  ? '一次多選學生答卷（PDF / JPG / PNG）'
                  : `補加更多學生答卷（目前已選 ${items.length} 份）`}
              </button>
              <p className="mt-2 text-[11px] text-[#8C7A6B]">
                建議命名如 <code className="rounded bg-white px-1">01_陳大文.pdf</code> 或{' '}
                <code className="rounded bg-white px-1">5B02_林小美.pdf</code>，系統會自動拆出學號與姓名；無名掃描檔亦可於下方即時改名。
              </p>
            </div>

            {/* 學生檔案核對清單 + 基準卷選擇 */}
            {items.length > 0 && (
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#1C1917]">
                    學生答卷清單（共 {items.length} 份）
                    <span className="ml-1.5 font-semibold text-[#8C7A6B]">
                      · 點擊 ★ 選擇「基準卷（框題範本）」
                    </span>
                  </p>
                  {reviewCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800">
                      <AlertCircle className="h-3 w-3" />
                      {reviewCount} 份建議核對姓名
                    </span>
                  )}
                </div>

                <div className="max-h-56 space-y-1.5 overflow-y-auto rounded-2xl border border-[#EFE8DB] bg-[#FAF6EE]/35 p-2">
                  {items.map((item) => {
                    const isBase = item.id === baselineId;
                    const itemStatus = progress?.itemStatuses[item.id];
                    return (
                      <div
                        key={item.id}
                        className={`flex flex-wrap items-center gap-2 rounded-xl border px-2.5 py-2 text-xs transition ${
                          itemStatus === 'done'
                            ? 'border-[#CFDCD4] bg-[#EDF3EF]'
                            : itemStatus === 'uploading'
                              ? 'border-[#383B38]/40 bg-sky-50/50'
                              : itemStatus === 'error'
                                ? 'border-rose-200 bg-rose-50/50'
                                : isBase
                                  ? 'border-[#CE8461] bg-[#FEF6E7]/70 shadow-2xs'
                                  : item.needsReview
                                    ? 'border-amber-200 bg-amber-50/40'
                                    : 'border-[#EFE8DB] bg-white'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setBaselineId(item.id)}
                          title={isBase ? '此份為基準卷（框題範本）' : '設為基準卷（框題範本）'}
                          className={`inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-extrabold transition ${
                            isBase
                              ? 'bg-[#CE8461] text-white'
                              : 'border border-[#E7DFD1] bg-white text-[#8C7A6B] hover:border-[#CE8461] hover:text-[#CE8461]'
                          }`}
                        >
                          <Star className={`h-3 w-3 ${isBase ? 'fill-white' : ''}`} />
                          {isBase ? '基準卷' : '設為基準'}
                        </button>

                        <input
                          type="text"
                          disabled={isBusy}
                          value={item.studentNo}
                          onChange={(e) => handleUpdateItem(item.id, { studentNo: e.target.value })}
                          placeholder="學號"
                          className="w-14 rounded-lg border border-[#DDD3C3] bg-white px-2 py-1 text-center font-mono text-xs font-bold outline-none focus:border-[#383B38]"
                        />

                        <input
                          type="text"
                          disabled={isBusy}
                          value={item.displayName}
                          onChange={(e) =>
                            handleUpdateItem(item.id, { displayName: e.target.value })
                          }
                          placeholder="學生姓名"
                          className="min-w-0 flex-1 rounded-lg border border-[#DDD3C3] bg-white px-2.5 py-1 text-xs font-bold text-[#1C1917] outline-none focus:border-[#383B38]"
                        />

                        <span className="hidden max-w-36 truncate text-[10px] text-[#8C7A6B] sm:inline">
                          {item.file.name}
                        </span>

                        {itemStatus === 'done' && (
                          <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-[#E2ECE6] px-2 py-0.5 text-[10px] font-extrabold text-[#4A6B57]">
                            <Check className="h-3 w-3" />
                            已上載
                          </span>
                        )}
                        {itemStatus === 'uploading' && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-extrabold text-[#383B38]">
                            <Loader2 className="h-3 w-3 animate-spin" />
                            上載中
                          </span>
                        )}
                        {itemStatus === 'error' && (
                          <span className="inline-flex shrink-0 items-center rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-extrabold text-rose-700">
                            失敗
                          </span>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleRemoveItem(item.id)}
                          title="移除此檔案"
                          className="rounded-lg p-1 text-[#8C7A6B] hover:bg-rose-50 hover:text-[#B55647] disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 進度條 */}
            {progress && (
              <div className="rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE] p-3.5">
                <div className="flex items-center justify-between text-xs font-bold text-[#1C1917]">
                  <span className="truncate">
                    已上載 <span className="text-[#4A6B57]">{progress.completedCount}</span> /{' '}
                    {progress.totalFiles} 位學生
                    {progress.failedCount > 0 ? `（失敗 ${progress.failedCount}）` : ''}
                    {progress.activeLabels.length > 0
                      ? ` · 正在處理：${progress.activeLabels.slice(0, 2).join('、')}${progress.activeLabels.length > 2 ? '…' : ''}`
                      : ` · ${progress.detail}`}
                  </span>
                  <span className="ml-2 shrink-0 tabular-nums text-[#383B38]">{progressPct}%</span>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E7DFD1]">
                  <div
                    className="h-full rounded-full bg-[#6C7278] transition-all duration-200"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                {errorMsg}
              </div>
            )}
            </>
            )}
            {batchKind === 'student_self_pdf' && errorMsg && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                {errorMsg}
              </div>
            )}
          </div>

          {/* 底部確認掣 */}
          <div className="flex items-center justify-between border-t border-[#EFE8DB] bg-[#FAF6EE]/70 px-6 py-3.5">
            <p className="text-[11px] font-semibold text-[#6E6259]">
              {batchKind === 'student_self_pdf'
                ? '建立後可即時複製 Class Code／QR Code 派發給學生上載 PDF。'
                : '匯入完成後會先進入「基準卷框題頁」，拉好題框即自動套用全班。'}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={onClose}
                className="rounded-xl border border-[#E7DFD1] bg-white px-4 py-2 text-xs font-bold text-[#57534E] hover:bg-[#FAF6EE] disabled:opacity-50"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={isBusy || (batchKind === 'teacher_batch' && items.length === 0)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-50"
              >
                {isBusy ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>{batchKind === 'student_self_pdf' ? '建立中…' : '分批解析匯入中…'}</span>
                  </>
                ) : batchKind === 'student_self_pdf' ? (
                  <>
                    <Upload className="h-3.5 w-3.5" />
                    <span>建立學生交卷任務（PDF Only）</span>
                  </>
                ) : (
                  <>
                    <FileStack className="h-3.5 w-3.5" />
                    <span>確認匯入（{items.length} 份答卷）</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
