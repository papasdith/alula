import { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Archive,
  Copy,
  Download,
  FileJson,
  FileSpreadsheet,
  FileText,
  Link2,
  Loader2,
  X,
} from 'lucide-react';
import {
  DEFAULT_OFFLINE_ARCHIVE_OPTIONS,
  type OfflineArchiveOptions,
} from '@/canvas/exportOfflineArchive';

export interface LessonExportArchiveModalProps {
  lessonTitle: string;
  workCode: string;
  busyMessage: string | null;
  onClose: () => void;
  onDownloadZip: (options: OfflineArchiveOptions) => void;
  onOpenClassPdfModal?: () => void;
  onExportExcel?: () => void;
  onCopyClassInspectLink?: () => void;
  onExportInspectionPdf?: () => void;
  onExportInspectionDocx?: () => void;
  onDownloadJsonOnly?: () => void;
  onDownloadTemplate?: () => void;
}

/**
 * 全站統一「匯出、查簿與離線封存」彈窗（首頁 ↓ 掣 ＋ 批改總覽「匯出／查簿」掣共用）：
 * - 上半：可自選勾選打包成離線封存包（ZIP：全班 PDF、每生獨立唯讀 HTML＋語音、全班總覽頁、JSON 備份）
 * - 下半：所有常用匯出與查簿動作（Excel 成績表、全班自訂選項 PDF、查簿 PDF／Word 清單、全班查簿連結、純 JSON 備份）
 */
export function LessonExportArchiveModal({
  lessonTitle,
  workCode,
  busyMessage,
  onClose,
  onDownloadZip,
  onOpenClassPdfModal,
  onExportExcel,
  onCopyClassInspectLink,
  onExportInspectionPdf,
  onExportInspectionDocx,
  onDownloadJsonOnly,
  onDownloadTemplate,
}: LessonExportArchiveModalProps) {
  const [opts, setOpts] = useState<OfflineArchiveOptions>(DEFAULT_OFFLINE_ARCHIVE_OPTIONS);

  const anySelected =
    opts.includePdfs || opts.includeStudentHtml || opts.includeIndexHtml || opts.includeBackupJson;

  const toggle = (key: keyof OfflineArchiveOptions) => {
    setOpts((prev) => {
      const nextVal = !prev[key];
      const next = { ...prev, [key]: nextVal };
      // 獨立唯讀查卷頁（students/*.html）必須附帶對應 PDF 卷面，防止產生空白左欄的無效配搭
      if (key === 'includeStudentHtml' && nextVal) {
        next.includePdfs = true;
      } else if (key === 'includePdfs' && !nextVal) {
        next.includeStudentHtml = false;
      }
      return next;
    });
  };

  const hasQuickExports = Boolean(
    onExportExcel ||
      onOpenClassPdfModal ||
      onCopyClassInspectLink ||
      onExportInspectionPdf ||
      onExportInspectionDocx ||
      onDownloadJsonOnly ||
      onDownloadTemplate,
  );

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-[#1C1917]/40 p-4 backdrop-blur-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (!busyMessage) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E6E5DF] bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#EFEFEA] px-5 py-4">
          <div className="min-w-0">
            <h3 className="flex items-center gap-2 text-base font-medium text-[#1C1917]">
              <Archive className="h-4 w-4 text-[#537B9C]" />
              <span>匯出、查簿與離線封存</span>
            </h3>
            <p className="mt-0.5 truncate text-xs text-[#6E6259]">
              {lessonTitle}（{workCode}）
            </p>
          </div>
          <button
            type="button"
            disabled={Boolean(busyMessage)}
            onClick={onClose}
            className="rounded-lg p-1 text-[#6E6259] hover:bg-[#F4F3EF] disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 區塊 1：常用匯出與查簿快捷入口 */}
          {hasQuickExports && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-[#5C605C]">常用匯出與科主任查簿</div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {onExportExcel && (
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={() => {
                      onClose();
                      onExportExcel();
                    }}
                    className="flex items-center gap-2.5 rounded-xl border border-[#E6E5DF] bg-[#FAF9F6] px-3 py-2.5 text-left transition hover:border-[#C2D4E3] hover:bg-[#F4F8FB] disabled:opacity-50"
                  >
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#4A6B57]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#1C1917]">匯出 Excel 成績表</div>
                      <div className="text-[10px] text-[#6E6259]">每題分數、總分與唯讀連結</div>
                    </div>
                  </button>
                )}

                {onOpenClassPdfModal && (
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={() => {
                      onClose();
                      onOpenClassPdfModal();
                    }}
                    className="flex items-center gap-2.5 rounded-xl border border-[#E6E5DF] bg-[#FAF9F6] px-3 py-2.5 text-left transition hover:border-[#C2D4E3] hover:bg-[#F4F8FB] disabled:opacity-50"
                  >
                    <Download className="h-4 w-4 shrink-0 text-[#537B9C]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#1C1917]">自訂匯出全班 PDF</div>
                      <div className="text-[10px] text-[#6E6259]">自選學生、圖層、合併或 ZIP</div>
                    </div>
                  </button>
                )}

                {onCopyClassInspectLink && (
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={() => {
                      onClose();
                      onCopyClassInspectLink();
                    }}
                    className="flex items-center gap-2.5 rounded-xl border border-[#E6E5DF] bg-[#FAF9F6] px-3 py-2.5 text-left transition hover:border-[#C2D4E3] hover:bg-[#F4F8FB] disabled:opacity-50"
                  >
                    <Link2 className="h-4 w-4 shrink-0 text-[#537B9C]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#1C1917]">複製全班查簿連結</div>
                      <div className="text-[10px] text-[#6E6259]">免登入一條連結翻閱全班</div>
                    </div>
                  </button>
                )}

                {onExportInspectionPdf && (
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={() => {
                      onClose();
                      onExportInspectionPdf();
                    }}
                    className="flex items-center gap-2.5 rounded-xl border border-[#E6E5DF] bg-[#FAF9F6] px-3 py-2.5 text-left transition hover:border-[#C2D4E3] hover:bg-[#F4F8FB] disabled:opacity-50"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-[#B55647]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#1C1917]">查簿連結清單（PDF）</div>
                      <div className="text-[10px] text-[#6E6259]">附可點擊唯讀超連結</div>
                    </div>
                  </button>
                )}

                {onExportInspectionDocx && (
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={() => {
                      onClose();
                      onExportInspectionDocx();
                    }}
                    className="flex items-center gap-2.5 rounded-xl border border-[#E6E5DF] bg-[#FAF9F6] px-3 py-2.5 text-left transition hover:border-[#C2D4E3] hover:bg-[#F4F8FB] disabled:opacity-50"
                  >
                    <FileText className="h-4 w-4 shrink-0 text-[#537B9C]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#1C1917]">查簿連結清單（Word）</div>
                      <div className="text-[10px] text-[#6E6259]">Word (.docx) 可點擊超連結</div>
                    </div>
                  </button>
                )}

                {onDownloadJsonOnly && (
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={onDownloadJsonOnly}
                    className="flex items-center gap-2.5 rounded-xl border border-[#E6E5DF] bg-[#FAF9F6] px-3 py-2.5 text-left transition hover:border-[#C2D4E3] hover:bg-[#F4F8FB] disabled:opacity-50"
                  >
                    <FileJson className="h-4 w-4 shrink-0 text-[#6C7278]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#1C1917]">只下載 .json 備份</div>
                      <div className="text-[10px] text-[#6E6259]">含學生作答之完整還原檔</div>
                    </div>
                  </button>
                )}

                {onDownloadTemplate && (
                  <button
                    type="button"
                    disabled={Boolean(busyMessage)}
                    onClick={onDownloadTemplate}
                    className="flex items-center gap-2.5 rounded-xl border border-[#C2D6CA] bg-[#F4F8F5] px-3 py-2.5 text-left transition hover:border-[#6E8F7B] hover:bg-[#EAF2EC] disabled:opacity-50"
                  >
                    <Copy className="h-4 w-4 shrink-0 text-[#4A6B57]" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#2F4A39]">匯出空白母版（.json）</div>
                      <div className="text-[10px] text-[#5B7264]">保留工作紙、題框與準則供下班重用</div>
                    </div>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 區塊 2：打包成離線封存包（ZIP，永久免上網保存） */}
          <div className="space-y-2 border-t border-[#EFEFEA] pt-4">
            <div className="text-xs font-medium text-[#5C605C]">
              自選打包成離線封存包（<code className="rounded bg-[#F4F3EF] px-1 py-0.5">.zip</code>，刪走雲端仍可永久開啟）
            </div>

            {(
              [
                {
                  key: 'includePdfs',
                  title: '全班高清已批改 PDF（pdfs/）',
                  desc: '每位學生獨立一份 PDF，含紅筆、貼紙與得分徽章',
                },
                {
                  key: 'includeStudentHtml',
                  title: '每位學生獨立唯讀查卷頁（students/*.html ＋ 語音）',
                  desc: '自動附帶 PDF 卷面，開出嚟似唯讀網頁版，左側睇卷、右側即播老師錄音',
                },
                {
                  key: 'includeIndexHtml',
                  title: '全班離線總覽頁（index.html）',
                  desc: '雙擊即開全班名單、搜尋學生、直連每生 PDF 及播放語音',
                },
                {
                  key: 'includeBackupJson',
                  title: '完整還原備份檔（backup.json）',
                  desc: '保留全部筆跡與分數資料，日後可隨時重新匯入 Alula 還原',
                },
              ] as const
            ).map((item) => {
              const checked = opts[item.key];
              return (
                <label
                  key={item.key}
                  className={`flex cursor-pointer items-start gap-2.5 rounded-xl border p-2.5 transition ${
                    checked
                      ? 'border-[#C2D4E3] bg-[#F5F9FC]'
                      : 'border-[#E6E5DF] bg-white hover:bg-[#FAF9F6]'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={Boolean(busyMessage)}
                    onChange={() => toggle(item.key)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-[#537B9C]"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#1C1917]">{item.title}</div>
                    <div className="mt-0.5 text-[11px] text-[#6E6259]">{item.desc}</div>
                  </div>
                </label>
              );
            })}

            {busyMessage && (
              <div className="flex items-center gap-2 rounded-xl border border-[#C2D6CA] bg-[#EDF3EF] px-3 py-2 text-xs font-medium text-[#3F5F4B]">
                <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span className="truncate">{busyMessage}</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[#EFEFEA] bg-[#FAF9F6] px-5 py-3.5">
          <button
            type="button"
            disabled={Boolean(busyMessage)}
            onClick={onClose}
            className="rounded-[8px] border border-[#DCDCD5] bg-white px-3.5 py-1.5 text-xs font-medium text-[#4A4D4A] transition hover:bg-[#F4F3EF] disabled:opacity-50"
          >
            關閉
          </button>
          <button
            type="button"
            disabled={!anySelected || Boolean(busyMessage)}
            onClick={() => onDownloadZip(opts)}
            className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#537B9C] px-4 py-1.5 text-xs font-medium text-white shadow-2xs transition hover:bg-[#456987] disabled:opacity-50"
          >
            {busyMessage ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            <span>打包下載離線封存 ZIP</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
