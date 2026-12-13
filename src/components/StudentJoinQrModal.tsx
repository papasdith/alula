import { useMemo, useState } from 'react';
import { Check, Copy, Download, ExternalLink, QrCode, X } from 'lucide-react';
import { encodeQrMatrix } from '@/core';

export interface StudentJoinQrModalProps {
  lessonTitle: string;
  workCode: string;
  onClose: () => void;
  onCopySuccess?: (workCode: string) => void;
}

/**
 * 學生入座 QR Code 投屏彈窗（純離線即時產生標準 QR Code）：
 * - 放大顯示 Work Code 與高對比度 QR Code，適合課堂 AirPlay / 投影機讓全班即時掃描入座
 * - 支援一鍵複製連結與下載高清 PNG 圖檔（方便貼入簡報或工作紙頁首）
 */
export function StudentJoinQrModal({
  lessonTitle,
  workCode,
  onClose,
  onCopySuccess,
}: StudentJoinQrModalProps) {
  const [copied, setCopied] = useState(false);

  const joinUrl = useMemo(() => {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    return `${origin}/l/${encodeURIComponent(workCode)}`;
  }, [workCode]);

  const qr = useMemo(() => {
    try {
      return encodeQrMatrix(joinUrl);
    } catch {
      return null;
    }
  }, [joinUrl]);

  const quietZone = 4;
  const totalDim = qr ? qr.size + quietZone * 2 : 0;

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(joinUrl);
      }
      setCopied(true);
      onCopySuccess?.(workCode);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onCopySuccess?.(workCode);
    }
  };

  const handleDownloadPng = () => {
    if (!qr) return;
    const scale = 14;
    const canvas = document.createElement('canvas');
    canvas.width = totalDim * scale;
    canvas.height = totalDim * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#1E3A5F';
    for (let r = 0; r < qr.size; r++) {
      for (let c = 0; c < qr.size; c++) {
        if (qr.modules[r][c]) {
          ctx.fillRect((c + quietZone) * scale, (r + quietZone) * scale, scale, scale);
        }
      }
    }
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `入座QR_${workCode}.png`;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/55 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border border-[#E7DFD1] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#EFE8DB] bg-[#FAF6EE] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <QrCode className="h-5 w-5 text-[#CE8461]" />
            <h2 className="text-sm font-extrabold text-[#1C1917]">學生掃碼入座 QR Code</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col items-center px-6 py-6 text-center">
          <p className="mb-1 text-sm font-bold text-[#1C2430]">{lessonTitle}</p>
          <div className="mb-4 inline-flex items-center gap-2 rounded-2xl bg-[#E8EEF5] px-4 py-1.5 font-mono text-xl font-black tracking-widest text-[#1E3A5F]">
            {workCode}
          </div>

          {qr ? (
            <div className="mb-4 rounded-3xl border-2 border-[#E8EEF5] bg-white p-3 shadow-inner">
              <svg
                viewBox={`0 0 ${totalDim} ${totalDim}`}
                className="h-56 w-56 sm:h-64 sm:w-64"
                role="img"
                aria-label={`功課 ${workCode} 學生入座 QR Code`}
              >
                <rect width={totalDim} height={totalDim} fill="#FFFFFF" />
                {qr.modules.map((row, r) =>
                  row.map((dark, c) =>
                    dark ? (
                      <rect
                        key={`${r}_${c}`}
                        x={c + quietZone}
                        y={r + quietZone}
                        width={1.02}
                        height={1.02}
                        fill="#1E3A5F"
                      />
                    ) : null,
                  ),
                )}
              </svg>
            </div>
          ) : (
            <p className="mb-4 text-xs text-rose-600">未能產生 QR Code，請直接使用下方連結。</p>
          )}

          <p className="mb-4 w-full truncate rounded-xl border border-[#E7DFD1] bg-[#FAF6EE] px-3 py-2 font-mono text-[11px] text-[#57534E]">
            {joinUrl}
          </p>

          <div className="flex w-full gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-2xl bg-[#1C1917] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#292524]"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? '已複製連結' : '複製入座連結'}
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qr}
              className="inline-flex items-center justify-center gap-1.5 rounded-2xl border border-[#E7DFD1] bg-white px-4 py-2.5 text-xs font-bold text-[#1C1917] transition hover:bg-[#FAF6EE] disabled:opacity-40"
            >
              <Download className="h-4 w-4" />
              下載 PNG
            </button>
          </div>
          <a
            href={joinUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE] px-4 py-2 text-xs font-bold text-[#9A5B3E] transition hover:bg-[#EFE8DB]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            新分頁開啟學生作答頁（本機試用）
          </a>
        </div>
      </div>
    </div>
  );
}
