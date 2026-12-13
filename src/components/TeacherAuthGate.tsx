import { useState } from 'react';
import { BookOpen, Cloud, Loader2, Lock, Mail } from 'lucide-react';
import { requireSupabase } from '@/core/storage/supabaseClient';

export interface TeacherAuthGateProps {
  onSignedIn: () => void;
}

/**
 * 老師雲端登入／註冊門檻（僅在已設定 Supabase 環境變數時顯示）：
 * 支援 Email + 密碼登入與新老師註冊，確保每位老師只管理與批改自己所屬的功課。
 */
export function TeacherAuthGate({ onSignedIn }: TeacherAuthGateProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) return;

    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const sb = requireSupabase();
      if (mode === 'login') {
        const { error } = await sb.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        onSignedIn();
      } else {
        const { data, error } = await sb.auth.signUp({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        if (data.session) {
          onSignedIn();
        } else {
          setInfoMsg('已建立老師帳號！請檢查電郵完成驗證後即可登入。');
          setMode('login');
        }
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : '登入失敗，請稍後重試。';
      if (raw.includes('Invalid login credentials')) {
        setErrorMsg('電郵或密碼不正確，請重新檢查。');
      } else if (raw.includes('Password should be at least')) {
        setErrorMsg('密碼長度須至少 6 個字元。');
      } else {
        setErrorMsg(raw);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F2F2F7] px-4 py-10 pt-[calc(2.5rem+env(safe-area-inset-top))]">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_14px_40px_rgba(30,58,95,0.10)]">
        <div className="border-b border-slate-100 bg-[#FCF9F1] px-6 py-5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#1E3A5F] text-white shadow-xs">
                <BookOpen className="h-5 w-5" />
              </div>
              <div>
                <p className="text-[11px] font-bold tracking-wider text-slate-500">
                  Alula 老師工作台
                </p>
                <h1 className="text-base font-extrabold text-[#1E3A5F]">
                  {mode === 'login' ? '登入老師帳號' : '建立新老師帳號'}
                </h1>
              </div>
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200">
              <Cloud className="h-3 w-3" />
              雲端同步
            </span>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 px-6 py-6">
          <div>
            <label
              htmlFor="teacher-email"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600"
            >
              <Mail className="h-3.5 w-3.5 text-slate-400" />
              老師電郵
            </label>
            <input
              id="teacher-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="teacher@school.edu.hk"
              className="w-full rounded-2xl border border-slate-200 bg-[#F2F2F7]/50 px-4 py-3 text-sm font-semibold text-[#1C2430] outline-none transition focus:border-[#1E3A5F] focus:bg-white"
            />
          </div>

          <div>
            <label
              htmlFor="teacher-password"
              className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600"
            >
              <Lock className="h-3.5 w-3.5 text-slate-400" />
              密碼
            </label>
            <input
              id="teacher-password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="至少 6 位密碼"
              className="w-full rounded-2xl border border-slate-200 bg-[#F2F2F7]/50 px-4 py-3 text-sm font-semibold text-[#1C2430] outline-none transition focus:border-[#1E3A5F] focus:bg-white"
            />
          </div>

          {errorMsg && (
            <p className="rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
              {errorMsg}
            </p>
          )}
          {infoMsg && (
            <p className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs font-bold text-emerald-700">
              {infoMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={loading}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1E3A5F] px-5 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#162C49] disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : mode === 'login' ? (
              '登入並進入功課總覽'
            ) : (
              '註冊老師帳號'
            )}
          </button>

          <div className="pt-1 text-center">
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'login' ? 'signup' : 'login');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className="text-xs font-bold text-[#1E3A5F] underline-offset-4 hover:underline"
            >
              {mode === 'login' ? '未有帳號？建立新老師帳號' : '已有帳號？返回登入'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
