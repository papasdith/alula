import { CheckCircle2, Info, X, AlertCircle } from 'lucide-react';
import { useTeacherStore } from '@/store/useTeacherStore';

export function ToastBanner() {
  const toast = useTeacherStore((s) => s.toast);
  const clearToast = useTeacherStore((s) => s.clearToast);

  if (!toast) return null;

  const toneStyle =
    toast.tone === 'success'
      ? 'bg-emerald-900/95 text-white border-emerald-700'
      : toast.tone === 'error'
        ? 'bg-rose-900/95 text-white border-rose-700'
        : 'bg-slate-900/95 text-white border-slate-700';

  const Icon =
    toast.tone === 'success'
      ? CheckCircle2
      : toast.tone === 'error'
        ? AlertCircle
        : Info;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-50 flex justify-center px-4">
      <div
        className={`pointer-events-auto flex items-center gap-2.5 rounded-2xl border px-4 py-2.5 text-sm font-medium shadow-xl backdrop-blur-md ${toneStyle}`}
      >
        <Icon className="h-4 w-4 shrink-0" />
        <span>{toast.message}</span>
        <button
          type="button"
          onClick={clearToast}
          aria-label="關閉提示"
          className="ml-1 rounded-lg p-0.5 opacity-75 transition hover:bg-white/15 hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
