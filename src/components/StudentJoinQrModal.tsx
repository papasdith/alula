import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, QrCode, X } from 'lucide-react';
import { encodeQrDataUrl } from '@/core';

const PROD_ORIGIN = 'https://alula-hk.vercel.app';

export interface StudentJoinQrModalProps {
  lessonTitle: string;
  workCode: string;
  onClose: () => void;
  onCopySuccess?: (workCode: string) => void;
}

/**
 * 學生入座 QR Code 投屏彈窗（純離線即時產生標準高對比 PNG QR Code）：
 * - 放大顯示 Work Code 與標準 Quiet-Zone QR Code，適合課堂 AirPlay / 投影機讓全班即時掃描入座
 * - 若偵測到目前於本機 localhost 開啟，會清楚提示並提供一鍵切換至正式網址（alula-hk.vercel.app）
 * - 支援一鍵複製連結與下載高清 PNG 圖檔（方便貼入簡報或工作紙頁首）
 */
export function StudentJoinQrModal({
  lessonTitle,
  workCode,
  onClose,
  onCopySuccess,
}: StudentJoinQrModalProps) {
  const [copied, setCopied] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const isLocalhost = useMemo(() => {
    if (typeof window === 'undefined') return false;
    const h = window.location.hostname;
    return h === 'localhost' || h === '127.0.0.1';
  }, []);

  // iOS 相機對無網域後綴的 localhost 連結無反應，於本機開啟時自動以正式網址產生 QR
  const joinUrl = useMemo(() => {
    const origin =
      isLocalhost
        ? PROD_ORIGIN
        : typeof window !== 'undefined'
          ? window.location.origin
          : PROD_ORIGIN;
    return `${origin}/l/${encodeURIComponent(workCode)}`;
  }, [workCode, isLocalhost]);

  useEffect(() => {
    let active = true;
    void encodeQrDataUrl(joinUrl, 640)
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

  const handleCopy = async () => {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(joinUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = joinUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      onCopySuccess?.(workCode);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onCopySuccess?.(workCode);
    }
  };

  const handleDownloadPng = () => {
    if (!qrDataUrl) return;
    const a = document.createElement('a');
    a.href = qrDataUrl;
    a.download = `入座QR_${workCode}.png`;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#6C7278]/55 p-4 backdrop-blur-sm"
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
          <div className="mb-4 inline-flex items-center gap-2 rounded-2xl bg-[#F2F3F0] px-4 py-1.5 font-mono text-xl font-black tracking-widest text-[#383B38]">
            {workCode}
          </div>

          {qrDataUrl ? (
            <div className="mb-4 rounded-3xl border-2 border-[#F2F3F0] bg-white p-3 shadow-inner">
              <img
                src={qrDataUrl}
                alt={`功課 ${workCode} 學生入座 QR Code`}
                className="h-56 w-56 sm:h-64 sm:w-64"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>
          ) : (
            <p className="mb-4 text-xs text-rose-600">未能產生 QR Code，請直接使用下方連結。</p>
          )}

          <p className="mb-4 w-full truncate rounded-xl border border-[#E6E5DF] bg-[#F8F9F7] px-3 py-2 font-mono text-[11px] text-[#4A4D4A]">
            {joinUrl}
          </p>

          <div className="flex w-full gap-2">
            <button
              type="button"
              onClick={() => void handleCopy()}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-[8px] bg-[#537B9C] px-4 py-2.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#456987]"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
              {copied ? '已複製連結' : '複製入座連結'}
            </button>
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={!qrDataUrl}
              className="inline-flex items-center justify-center gap-1.5 rounded-[8px] border border-[#DCDCD5] bg-white px-4 py-2.5 text-xs font-bold text-[#272A27] transition hover:bg-[#F7F7F4] disabled:opacity-40"
            >
              <Download className="h-4 w-4" />
              下載 PNG
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
