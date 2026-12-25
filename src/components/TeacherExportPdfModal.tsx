import { useState } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileCheck2, Loader2, X } from 'lucide-react';
import type { ExportGradedPdfOptions, GradedPdfScope } from '@/canvas/exportStudentPdf';

export interface TeacherExportPdfModalProps {
  studentLabel: string;
  currentDocTitle: string;
  currentPageNumber: number;
  totalPageCount: number;
  defaultAnonymous?: boolean;
  defaultIncludeTypoWall?: boolean;
  onConfirmExport: (
    options: ExportGradedPdfOptions,
    onProgress: (done: number, total: number) => void,
  ) => Promise<void>;
  onClose: () => void;
}

/**
 * 老師批改頁「多選項高清 PDF 匯出」彈窗（Alula 宣紙風格）：
 * 支援選擇匯出範圍、包含圖層、每題分色得分框、右側得分邊欄、頁首總分摘要與匿名範文模式。
 */
export function TeacherExportPdfModal({
  studentLabel,
  currentDocTitle,
  currentPageNumber,
  totalPageCount,
  defaultAnonymous = false,
  defaultIncludeTypoWall = false,
  onConfirmExport,
  onClose,
}: TeacherExportPdfModalProps) {
  const [scope, setScope] = useState<GradedPdfScope>('all_docs');
  const [includeStudentLayer, setIncludeStudentLayer] = useState(true);
  const [includeFeedbackLayer, setIncludeFeedbackLayer] = useState(true);
  const [includeStickers, setIncludeStickers] = useState(true);
  const [includeScoreBoxes, setIncludeScoreBoxes] = useState(true);
  const [includeMasterLayer, setIncludeMasterLayer] = useState(false);
  const [includeHeaderSummary, setIncludeHeaderSummary] = useState(true);
  const [includeSidePanel, setIncludeSidePanel] = useState(false);
  const [anonymousMode, setAnonymousMode] = useState(defaultAnonymous);
  const [includeTypoWallAppendix, setIncludeTypoWallAppendix] = useState(defaultIncludeTypoWall);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const handleExport = async () => {
    setProgress({ done: 0, total: Math.max(1, totalPageCount) });
    try {
      await onConfirmExport(
        {
          scope,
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
        (done, total) => setProgress({ done, total }),
      );
      onClose();
    } finally {
      setProgress(null);
    }
  };

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[115] flex items-center justify-center bg-[#6C7278]/45 p-4 backdrop-blur-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (!progress) onClose();
      }}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-[#E7DFD1] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#EFE8DB] bg-[#FAF6EE] px-5 py-4">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-5 w-5 text-[#CE8461]" />
            <div>
              <h2 className="text-sm font-extrabold text-[#1C1917]">匯出個人高清已批改 PDF</h2>
              <p className="text-[11px] font-semibold text-[#8C7A6B]">
                學生：{anonymousMode ? '匿名範文' : studentLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#8C7A6B] hover:bg-[#EFE8DB] hover:text-[#1C1917]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 px-5 py-5">
          {/* 1. 匯出範圍 */}
          <div>
            <p className="mb-2 text-xs font-extrabold text-[#1C1917]">1. 匯出範圍</p>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'all_docs', label: '全份功課', sub: `共 ${totalPageCount} 頁` },
                  { id: 'current_doc', label: '僅目前文件', sub: currentDocTitle },
                  { id: 'current_page', label: '僅目前頁', sub: `第 ${currentPageNumber} 頁` },
                ] as const
              ).map((item) => {
                const active = scope === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setScope(item.id)}
                    className={`rounded-2xl border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-[#6C7278] bg-[#FAF6EE] text-[#1C1917] ring-1 ring-[#1C1917]'
                        : 'border-[#E7DFD1] bg-white text-[#57534E] hover:bg-[#FAF6EE]/60'
                    }`}
                  >
                    <p className="text-xs font-extrabold">{item.label}</p>
                    <p className="mt-0.5 truncate text-[10px] text-[#8C7A6B]">{item.sub}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. 包含圖層 */}
          <div>
            <p className="mb-2 text-xs font-extrabold text-[#1C1917]">2. 包含內容與圖層</p>
            <div className="grid grid-cols-2 gap-2 text-xs font-semibold text-[#44403C]">
              {[
                { label: '學生作答筆跡與文字', checked: includeStudentLayer, set: setIncludeStudentLayer },
                { label: '老師紅筆批改與評語', checked: includeFeedbackLayer, set: setIncludeFeedbackLayer },
                { label: '符號／分數／書籤貼紙', checked: includeStickers, set: setIncludeStickers },
                { label: '每題分色得分框', checked: includeScoreBoxes, set: setIncludeScoreBoxes },
                { label: '老師母版解題層', checked: includeMasterLayer, set: setIncludeMasterLayer },
              ].map((opt) => (
                <label
                  key={opt.label}
                  className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EFE8DB] bg-[#FAF6EE]/50 px-3 py-2 transition hover:bg-[#FAF6EE]"
                >
                  <input
                    type="checkbox"
                    checked={opt.checked}
                    onChange={(e) => opt.set(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1C1917]"
                  />
                  <span>{opt.label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* 3. 版面與查簿／範文設定 */}
          <div>
            <p className="mb-2 text-xs font-extrabold text-[#1C1917]">3. 版面與查簿選項</p>
            <div className="space-y-2 text-xs font-semibold text-[#44403C]">
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EFE8DB] bg-[#FAF6EE]/50 px-3 py-2">
                <input
                  type="checkbox"
                  checked={includeHeaderSummary}
                  onChange={(e) => setIncludeHeaderSummary(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1C1917]"
                />
                <span>頁首印上「總分 ＋ 學生姓名 ＋ 本頁得分」</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EFE8DB] bg-[#FAF6EE]/50 px-3 py-2">
                <input
                  type="checkbox"
                  checked={includeSidePanel}
                  onChange={(e) => setIncludeSidePanel(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1C1917]"
                />
                <span>右側附上「每題得分邊欄」（虛線對應題框，不遮原卷）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#EFE8DB] bg-[#FAF6EE]/50 px-3 py-2">
                <input
                  type="checkbox"
                  checked={anonymousMode}
                  onChange={(e) => setAnonymousMode(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#CE8461]"
                />
                <span>匿名範文模式（隱藏學生姓名，方便課堂佳作展示）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#E8C5BE] bg-[#FCF8F7] px-3 py-2 text-[#7F291D]">
                <input
                  type="checkbox"
                  checked={includeTypoWallAppendix}
                  onChange={(e) => setIncludeTypoWallAppendix(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#B55647]"
                />
                <span>□ 尾頁嵌入本功課「手寫錯別字改正頁」（有 □ 錯字框時自動附加）</span>
              </label>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#EFE8DB] bg-[#FAF6EE]/60 px-5 py-3.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onClose();
            }}
            disabled={Boolean(progress)}
            className="rounded-xl border border-[#E7DFD1] bg-white px-4 py-2 text-xs font-bold text-[#57534E] hover:bg-[#FAF6EE] disabled:opacity-50"
          >
            取消
          </button>
          <button
            type="button"
            disabled={Boolean(progress)}
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-5 py-2 text-xs font-extrabold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-60"
          >
            {progress ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>
                  正在匯出 {progress.done}/{progress.total} 頁…
                </span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                <span>開始匯出 PDF</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
