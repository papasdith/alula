import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Check, Copy, Download, ExternalLink, QrCode, X } from 'lucide-react';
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

  // iOS 相機對無網域後綴的 localhost 連結往往毫無反應，故於本機 localhost 開啟時預設改用正式網址產生 QR
  const [useProdOrigin, setUseProdOrigin] = useState(isLocalhost);

  const joinUrl = useMemo(() => {
    const origin =
      useProdOrigin
        ? PROD_ORIGIN
        : typeof window !== 'undefined'
          ? window.location.origin
          : PROD_ORIGIN;
    return `${origin}/l/${encodeURIComponent(workCode)}`;
  }, [workCode, useProdOrigin]);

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

          {qrDataUrl ? (
            <div className="mb-4 rounded-3xl border-2 border-[#E8EEF5] bg-white p-3 shadow-inner">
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

          <p className="mb-3 w-full truncate rounded-xl border border-[#E7DFD1] bg-[#FAF6EE] px-3 py-2 font-mono text-[11px] text-[#57534E]">
            {joinUrl}
          </p>

          {isLocalhost && (
            <div className="mb-3.5 flex w-full flex-col gap-2 rounded-2xl border border-amber-200 bg-amber-50/90 px-3 py-2.5 text-left text-[11px] text-amber-900">
              <div className="flex items-start gap-1.5 font-bold">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                <span>
                  {useProdOrigin
                    ? '已切換為 Vercel 正式網址，手機／iPad 掃碼會直接連上正式版！'
                    : '目前開喺本機 localhost，手機／iPad 掃碼係連唔到電腦嘅。'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setUseProdOrigin((v) => !v)}
                className="self-start rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
              >
                {useProdOrigin ? '切回本機網址' : '一鍵改用正式網址 (alula-hk.vercel.app)'}
              </button>
            </div>
          )}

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
              disabled={!qrDataUrl}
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
