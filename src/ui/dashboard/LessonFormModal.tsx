import { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { normalizeWorkCode } from '@/core';
import { suggestNewWorkCode } from '@/features/dashboardFlow';

interface LessonFormModalProps {
  mode: 'create' | 'edit';
  initialTitle?: string;
  initialWorkCode?: string;
  onClose: () => void;
  onSubmit: (values: { title: string; workCode: string }) => Promise<boolean>;
}

export function LessonFormModal({
  mode,
  initialTitle = '',
  initialWorkCode = '',
  onClose,
  onSubmit,
}: LessonFormModalProps) {
  const [title, setTitle] = useState(initialTitle);
  const [workCode, setWorkCode] = useState(initialWorkCode);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (mode === 'create' && !initialWorkCode) {
      void suggestNewWorkCode('CHI').then(setWorkCode);
    }
  }, [mode, initialWorkCode]);

  const handleRegenerateCode = async () => {
    const suggested = await suggestNewWorkCode('CHI');
    setWorkCode(suggested);
  };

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
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="mb-5 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">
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
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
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
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 font-mono text-sm font-bold tracking-wider text-indigo-700 uppercase outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
              <button
                type="button"
                onClick={handleRegenerateCode}
                title="隨機產生新代碼"
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                換一個
              </button>
            </div>
            <p className="mt-1.5 text-xs text-slate-500">
              學生將於課堂輸入此代碼與姓名／學號進入作答，不顯示全班名單。
            </p>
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
              className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? '處理中...' : mode === 'create' ? '建立並進入備課' : '儲存變更'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
