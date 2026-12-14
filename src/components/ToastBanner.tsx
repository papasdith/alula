import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

export interface ToastBannerProps {
  message: string;
  tone: 'info' | 'success' | 'error';
  onClose: () => void;
}

export function ToastBanner({ message, tone, onClose }: ToastBannerProps) {
  const toneStyle =
    tone === 'success'
      ? 'bg-[#6C7278]/95 text-white border-[#335780]'
      : tone === 'error'
        ? 'bg-[#B55647]/95 text-white border-[#F5B5A9]/40'
        : 'bg-[#1C2430]/92 text-white border-slate-700';

  const Icon =
    tone === 'success' ? CheckCircle2 : tone === 'error' ? AlertCircle : Info;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
      <div
        className={`pointer-events-auto flex items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-sm font-medium shadow-xl backdrop-blur-md ${toneStyle}`}
      >
        <Icon className="h-4 w-4 shrink-0" />
        <span>{message}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="關閉提示"
          className="ml-1 rounded-lg p-0.5 opacity-75 transition hover:bg-white/15 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
