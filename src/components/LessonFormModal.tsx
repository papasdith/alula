import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { normalizeWorkCode } from '@/core';

export interface LessonFormModalProps {
  mode: 'create' | 'edit';
  initialTitle?: string;
  initialWorkCode?: string;
  onRequestCode: () => Promise<string>;
  onClose: () => void;
  onSubmit: (values: { title: string; workCode: string }) => Promise<boolean>;
}

export function LessonFormModal({
  mode,
  initialTitle = '',
  initialWorkCode = '',
  onRequestCode,
  onClose,
  onSubmit,
}: LessonFormModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [workCode, setWorkCode] = useState(initialWorkCode);
  const [submitting, setSubmitting] = useState(false);

  const hasRequestedInitialCodeRef = useRef(false);

  useEffect(() => {
    if (mode === 'create' && !initialWorkCode && !hasRequestedInitialCodeRef.current) {
      hasRequestedInitialCodeRef.current = true;
      void onRequestCode().then((code) => {
        setWorkCode((prev) => (prev.trim() ? prev : code));
      });
    }
  }, [mode, initialWorkCode, onRequestCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const ok = await onSubmit({
        title: title.trim(),
        workCode: normalizeWorkCode(workCode),
      });
      if (ok) onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#1C2430]/40 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#1E3A5F]">
            {mode === 'create' ? '建立新功課' : '修改功課名稱與 Work Code'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">
              功課名稱
            </label>
            <input
              type="text"
              required
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：中三級《背影》閱讀理解工作紙"
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-[#1C2430] outline-none transition focus:border-[#1E3A5F]"
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">
              Classwork Code（學生入座代碼，可自訂）
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                required
                value={workCode}
                onChange={(e) => setWorkCode(e.target.value.toUpperCase())}
                placeholder="例如：CHI-842"
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm font-bold tracking-wider text-[#1E3A5F] uppercase outline-none transition focus:border-[#1E3A5F]"
              />
              <button
                type="button"
                onClick={() => void onRequestCode().then(setWorkCode)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-[#F2F2F7] px-3 py-2 text-xs font-semibold text-[#1E3A5F] transition hover:bg-slate-200/70"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                換一個
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-100"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-xl bg-[#1E3A5F] px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-[#162C49] disabled:opacity-50"
            >
              {submitting ? '處理中...' : mode === 'create' ? '建立並進入備課' : '儲存變更'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
