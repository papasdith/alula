import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Download,
  FileArchive,
  FileStack,
  Loader2,
  Square,
  Users,
  X,
} from 'lucide-react';
import type {
  ClassPdfExportProgress,
  ClassPdfOutputMode,
  ExportGradedPdfOptions,
} from '@/canvas/exportStudentPdf';

export interface ClassExportStudentOption {
  studentKey: string;
  label: string;
  scoreLabel: string;
}

export interface ClassExportPdfModalProps {
  lessonTitle: string;
  totalPageCount: number;
  students: readonly ClassExportStudentOption[];
  defaultAnonymous?: boolean;
  defaultIncludeTypoWall?: boolean;
  onConfirmExport: (
    selectedStudentKeys: string[],
    outputMode: ClassPdfOutputMode,
    options: ExportGradedPdfOptions,
    onProgress: (progress: ClassPdfExportProgress) => void,
  ) => Promise<void>;
  onClose: () => void;
}

/**
 * 全班總覽「批次匯出全班 PDF」彈窗：
 * - 支援「合併成單一全班 PDF」或「打包成 ZIP（每人獨立一份）」
 * - 支援自由勾選全部或指定學生
 * - 支援圖層、得分框、頁首總分摘要、右側評分邊欄與匿名範文模式
 * - 匯出期間即時顯示「第 X / Y 位學生 · 第 a / b 頁」進度條
 */
export function ClassExportPdfModal({
  lessonTitle,
  totalPageCount,
  students,
  defaultAnonymous = false,
  defaultIncludeTypoWall = false,
  onConfirmExport,
  onClose,
}: ClassExportPdfModalProps) {
  const [outputMode, setOutputMode] = useState<ClassPdfOutputMode>('merged');
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(
    () => new Set(students.map((s) => s.studentKey)),
  );
  const [includeStudentLayer, setIncludeStudentLayer] = useState(true);
  const [includeFeedbackLayer, setIncludeFeedbackLayer] = useState(true);
  const [includeStickers, setIncludeStickers] = useState(true);
  const [includeScoreBoxes, setIncludeScoreBoxes] = useState(true);
  const [includeMasterLayer, setIncludeMasterLayer] = useState(false);
  const [includeHeaderSummary, setIncludeHeaderSummary] = useState(true);
  const [includeSidePanel, setIncludeSidePanel] = useState(false);
  const [anonymousMode, setAnonymousMode] = useState(defaultAnonymous);
  const [includeTypoWallAppendix, setIncludeTypoWallAppendix] = useState(defaultIncludeTypoWall);
  const [progress, setProgress] = useState<ClassPdfExportProgress | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedCount = selectedKeys.size;
  const allSelected = students.length > 0 && selectedCount === students.length;

  const progressPercent = useMemo(() => {
    if (!progress) return 0;
    if (progress.phase === 'packaging') return 98;
    const totalSteps = Math.max(1, progress.studentTotal * Math.max(1, progress.pageTotal));
    const completedSteps =
      (progress.studentIndex - 1) * Math.max(1, progress.pageTotal) + progress.pageDone;
    return Math.min(96, Math.round((completedSteps / totalSteps) * 100));
  }, [progress]);

  const toggleStudent = (key: string) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleAll = () => {
    if (allSelected) {
      setSelectedKeys(new Set());
    } else {
      setSelectedKeys(new Set(students.map((s) => s.studentKey)));
    }
  };

  const handleExport = async () => {
    const orderedSelectedKeys = students
      .filter((s) => selectedKeys.has(s.studentKey))
      .map((s) => s.studentKey);
    if (orderedSelectedKeys.length === 0) return;

    setErrorMsg(null);
    setProgress({
      studentIndex: 1,
      studentTotal: orderedSelectedKeys.length,
      studentLabel: '準備中…',
      pageDone: 0,
      pageTotal: Math.max(1, totalPageCount),
      phase: 'rendering',
    });

    try {
      await onConfirmExport(
        orderedSelectedKeys,
        outputMode,
        {
          scope: 'all_docs',
          includeStudentLayer,
          includeFeedbackLayer,
          includeStickers,
          includeScoreBoxes,
          includeMasterLayer,
          includeHeaderSummary,
          includeSidePanel,
          anonymousMode,
          includeTypoWallAppendix,
        },
        (p) => setProgress(p),
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '匯出全班 PDF 時發生錯誤，請稍後再試。');
    } finally {
      setProgress(null);
    }
  };

  const isBusy = Boolean(progress);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-[#6C7278]/45 p-4 backdrop-blur-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (!isBusy) onClose();
      }}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#E7DFD1] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 頂部標題 */}
        <div className="flex items-center justify-between border-b border-[#EFE8DB] bg-[#FAF6EE] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Users className="h-5 w-5 text-[#CE8461]" />
            <div>
              <h2 className="text-sm font-extrabold text-[#1C1917]">全班批次匯出高清 PDF</h2>
              <p className="text-[11px] font-semibold text-[#8C7A6B]">
                {lessonTitle} · 每份共 {totalPageCount} 頁
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#8C7A6B] hover:bg-[#EFE8DB] hover:text-[#1C1917] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 內容區（可捲動） */}
        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
          {/* 1. 輸出格式 */}
          <div>
            <p className="mb-2 text-xs font-extrabold text-[#1C1917]">1. 選擇匯出格式</p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => setOutputMode('merged')}
                className={`flex items-start gap-2.5 rounded-2xl border p-3 text-left transition ${
                  outputMode === 'merged'
                    ? 'border-[#6C7278] bg-[#FAF6EE] text-[#1C1917] ring-1 ring-[#1C1917]'
                    : 'border-[#E7DFD1] bg-white text-[#57534E] hover:bg-[#FAF6EE]/60'
                }`}
              >
                <FileStack className="mt-0.5 h-4 w-4 shrink-0 text-[#CE8461]" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold">合併成單一 PDF</p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-[#8C7A6B]">
                    全班順序合成一份，適合查簿或一次過列印
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={isBusy}
                onClick={() => setOutputMode('zip')}
                className={`flex items-start gap-2.5 rounded-2xl border p-3 text-left transition ${
                  outputMode === 'zip'
                    ? 'border-[#6C7278] bg-[#FAF6EE] text-[#1C1917] ring-1 ring-[#1C1917]'
                    : 'border-[#E7DFD1] bg-white text-[#57534E] hover:bg-[#FAF6EE]/60'
                }`}
              >
                <FileArchive className="mt-0.5 h-4 w-4 shrink-0 text-[#CE8461]" />
                <div className="min-w-0">
                  <p className="text-xs font-extrabold">打包成 ZIP 壓縮檔</p>
                  <p className="mt-0.5 text-[10px] leading-relaxed text-[#8C7A6B]">
                    每位學生獨立一份 PDF，方便逐位發回／存檔
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* 2. 選擇學生 */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-xs font-extrabold text-[#1C1917]">
                2. 選擇匯出學生
                <span className="ml-1.5 font-bold text-[#8C7A6B]">
                  （已選 {selectedCount} / {students.length} 位 · 共 {selectedCount * totalPageCount} 頁）
                </span>
              </p>
              <button
                type="button"
                disabled={isBusy || students.length === 0}
                onClick={toggleAll}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold text-[#57534E] hover:bg-[#FAF6EE] hover:text-[#1C1917] disabled:opacity-40"
              >
                {allSelected ? (
                  <>
                    <CheckSquare className="h-3.5 w-3.5 text-[#1C1917]" />
                    取消全選
                  </>
                ) : (
                  <>
                    <Square className="h-3.5 w-3.5" />
                    全選
                  </>
                )}
              </button>
            </div>

            {students.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E7DFD1] bg-[#FAF6EE]/40 px-4 py-5 text-center text-xs font-semibold text-[#8C7A6B]">
                目前未有學生加入此功課
              </div>
            ) : (
              <div className="grid max-h-36 grid-cols-2 gap-1.5 overflow-y-auto rounded-2xl border border-[#EFE8DB] bg-[#FAF6EE]/35 p-2 sm:grid-cols-3">
                {students.map((stu, idx) => {
                  const checked = selectedKeys.has(stu.studentKey);
                  const display = anonymousMode
                    ? `匿名 #${String(idx + 1).padStart(2, '0')}`
                    : stu.label;
                  return (
                    <label
                      key={stu.studentKey}
                      className={`flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs transition ${
                        checked
                          ? 'border-[#6C7278]/30 bg-white font-bold text-[#1C1917] shadow-2xs'
                          : 'border-transparent bg-transparent font-medium text-[#78716C] hover:bg-white/70'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={isBusy}
                        checked={checked}
                        onChange={() => toggleStudent(stu.studentKey)}
                        className="h-3.5 w-3.5 shrink-0 accent-[#1C1917]"
                      />
                      <span className="truncate">{display}</span>
                      {stu.scoreLabel && (
                        <span className="ml-auto shrink-0 text-[10px] font-semibold text-[#8C7A6B]">
                          {stu.scoreLabel}
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {/* 3. 包含內容與圖層 */}
          <div>
            <p className="mb-2 text-xs font-extrabold text-[#1C1917]">3. 包含內容與圖層</p>
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold text-[#44403C]">
              {[
                { label: '學生作答筆跡與文字', checked: includeStudentLayer, set: setIncludeStudentLayer },
                { label: '老師紅筆批改與評語', checked: includeFeedbackLayer, set: setIncludeFeedbackLayer },
                { label: '符號／分數／氣泡貼紙', checked: includeStickers, set: setIncludeStickers },
                { label: '每題分色得分框', checked: includeScoreBoxes, set: setIncludeScoreBoxes },
                { label: '老師母版解題層', checked: includeMasterLayer, set: setIncludeMasterLayer },
              ].map((opt) => (
                <label
                  key={opt.label}
                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EFE8DB] bg-[#FAF6EE]/50 px-3 py-2 transition hover:bg-[#FAF6EE]"
                >
                  <input
                    type="checkbox"
                    disabled={isBusy}
                    checked={opt.checked}
                    onChange={(e) => opt.set(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1C1917]"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* 4. 版面與查簿設定 */}
          <div>
            <p className="mb-2 text-xs font-extrabold text-[#1C1917]">4. 版面與查簿選項</p>
            <div className="space-y-2 text-xs font-semibold text-[#44403C]">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EFE8DB] bg-[#FAF6EE]/50 px-3 py-2">
                <input
                  type="checkbox"
                  disabled={isBusy}
                  checked={includeHeaderSummary}
                  onChange={(e) => setIncludeHeaderSummary(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1C1917]"
                />
                <span>頁首印上「總分 ＋ 學生姓名 ＋ 本頁得分」</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EFE8DB] bg-[#FAF6EE]/50 px-3 py-2">
                <input
                  type="checkbox"
                  disabled={isBusy}
                  checked={includeSidePanel}
                  onChange={(e) => setIncludeSidePanel(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1C1917]"
                />
                <span>右側附上「每題得分邊欄」（虛線對應題框，不遮原卷）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EFE8DB] bg-[#FAF6EE]/50 px-3 py-2">
                <input
                  type="checkbox"
                  disabled={isBusy}
                  checked={anonymousMode}
                  onChange={(e) => setAnonymousMode(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#CE8461]"
                />
                <span>匿名模式（改印「匿名同學 #01…」，方便跨班分享或教研交流）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E8C5BE] bg-[#FCF8F7] px-3 py-2 text-[#7F291D]">
                <input
                  type="checkbox"
                  disabled={isBusy}
                  checked={includeTypoWallAppendix}
                  onChange={(e) => setIncludeTypoWallAppendix(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#B55647]"
                />
                <span>□ 每位學生尾頁嵌入「手寫錯別字改正頁」（有 □ 錯字框時自動附加）</span>
              </label>
            </div>
          </div>

          {/* 進度條 */}
          {progress && (
            <div className="rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE] p-3.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#1C1917]">
                <span className="truncate">
                  {progress.phase === 'packaging'
                    ? progress.studentLabel
                    : `正在處理第 ${progress.studentIndex} / ${progress.studentTotal} 位（${progress.studentLabel}）· 第 ${progress.pageDone}/${progress.pageTotal} 頁`}
                </span>
                <span className="ml-2 shrink-0 tabular-nums text-[#CE8461]">{progressPercent}%</span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E7DFD1]">
                <div
                  className="h-full rounded-full bg-[#6C7278] transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">
              {errorMsg}
            </div>
          )}
        </div>

        {/* 底部按鈕 */}
        <div className="flex items-center justify-end gap-2 border-t border-[#EFE8DB] bg-[#FAF6EE]/60 px-5 py-3.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            disabled={isBusy}
            className="rounded-xl border border-[#E7DFD1] bg-white px-4 py-2 text-xs font-bold text-[#57534E] hover:bg-[#FAF6EE] disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={isBusy || selectedCount === 0}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-50"
          >
            {isBusy ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>匯出中…</span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                <span>
                  {outputMode === 'merged'
                    ? `匯出全班合併 PDF（${selectedCount} 人）`
                    : `匯出全班 ZIP（${selectedCount} 人）`}
                </span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
