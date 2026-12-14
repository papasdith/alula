import { useEffect, useState } from 'react';
import { Loader2, Lock, LogOut, Mail } from 'lucide-react';
import {
  getSupabaseClient,
  isTeacherEmailAllowed,
  requireSupabase,
  signInWithGoogleOAuth,
} from '@/core/storage/supabaseClient';

export interface TeacherAuthGateProps {
  onSignedIn: () => void;
  /** 若使用者係點擊電郵重設密碼連結回來，直接進入設定新密碼畫面 */
  initialRecoveryMode?: boolean;
}

/**
 * 老師雲端登入／註冊／忘記密碼門檻（僅在已設定 Supabase 環境變數時顯示）：
 * 支援 Email + 密碼登入、新老師註冊、發送重設密碼電郵與設定新密碼。
 */
export function TeacherAuthGate({
  onSignedIn,
  initialRecoveryMode = false,
}: TeacherAuthGateProps) {
  const [mode, setMode] = useState<'login' | 'signup' | 'forgot' | 'reset'>(
    initialRecoveryMode ? 'reset' : 'login',
  );
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [blockedEmail, setBlockedEmail] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  // 若使用者剛以不在白名單內的 Google 帳號登入，清楚提示並容許一鍵登出切換
  useEffect(() => {
    const sb = getSupabaseClient();
    if (!sb) return;
    void sb.auth.getUser().then(({ data }) => {
      const u = data.user;
      if (u && !u.is_anonymous && u.email && !isTeacherEmailAllowed(u.email)) {
        setBlockedEmail(u.email);
      }
    });
  }, []);

  const handleGoogleSignIn = async () => {
    setGoogleLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await signInWithGoogleOAuth(window.location.origin);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google 登入失敗，請稍後重試。');
      setGoogleLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanEmail = email.trim();

    setLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);

    try {
      const sb = requireSupabase();
      if (mode === 'forgot') {
        if (!cleanEmail) {
          setErrorMsg('請先輸入你的老師電郵。');
          return;
        }
        const { error } = await sb.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: window.location.origin,
        });
        if (error) throw error;
        setInfoMsg('已發送重設密碼連結至你的電郵，請查收信箱（包括垃圾郵件夾）。');
        return;
      }

      if (mode === 'reset') {
        if (password.length < 6) {
          setErrorMsg('新密碼長度須至少 6 個字元。');
          return;
        }
        const { error } = await sb.auth.updateUser({ password });
        if (error) throw error;
        setInfoMsg('已成功更新密碼！正在進入工作台…');
        onSignedIn();
        return;
      }

      if (!cleanEmail || !password) return;

      // 嚴格白名單攔截：防止白撞人士註冊或登入老師後台（將來可直接對接付費老師名單）
      if (!isTeacherEmailAllowed(cleanEmail)) {
        setErrorMsg('此電郵尚未開通 Alula 老師權限（受邀／訂閱老師專享），請聯絡管理員開通。');
        return;
      }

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
    <div className="alula-paper-bg flex min-h-screen flex-col items-center justify-start px-4 pb-14">
      {/* 書籤吊繩 */}
      <div className="h-10 w-[1.5px] shrink-0 bg-[#BFC2BC] sm:h-14" aria-hidden="true" />

      <div className="relative w-full max-w-[390px]">
        <div className="alula-bookmark-shadow relative z-20 overflow-hidden rounded-t-[12px] border border-b-0 border-[#E6E5DF] bg-white">
          <div className="flex flex-col items-center border-b border-dashed border-[#E6E5DF] px-7 pt-5 pb-6 text-center">
            {/* 書籤打孔圓點 */}
            <div
              className="mb-4 h-3.5 w-3.5 rounded-full border border-[#D5D4CD] bg-[#F3F2EE] shadow-inner"
              aria-hidden="true"
            />
            <img
              src="/alula-logo.jpg"
              alt="Alula"
              className="h-24 w-24 rounded-2xl border border-[#E6E5DF] bg-white object-cover shadow-xs"
            />
            <h1 className="font-editorial mt-3 text-2xl font-bold tracking-[0.18em] text-[#383B38]">
              Alula
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-[#5C605C]">
              {mode === 'login'
                ? '願您於批改之間，保有紙筆的從容與溫度。'
                : mode === 'signup'
                  ? '建立您的 Alula 老師工作台帳號'
                  : mode === 'forgot'
                    ? '重設您的老師帳號密碼'
                    : '請為您的帳號設定新密碼'}
            </p>
          </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 px-6 py-6">
          {blockedEmail && (
            <div className="space-y-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
              <p className="font-bold">
                帳號「{blockedEmail}」不在老師白名單內，無法進入老師後台。
              </p>
              <button
                type="button"
                onClick={async () => {
                  const sb = getSupabaseClient();
                  if (sb) await sb.auth.signOut();
                  setBlockedEmail(null);
                }}
                className="inline-flex items-center gap-1 rounded-lg bg-amber-900 px-2.5 py-1 text-[11px] font-bold text-white hover:bg-amber-800"
              >
                <LogOut className="h-3 w-3" />
                登出並切換老師帳號
              </button>
            </div>
          )}

          {(mode === 'login' || mode === 'signup') && (
            <>
              <button
                type="button"
                disabled={googleLoading || loading}
                onClick={() => void handleGoogleSignIn()}
                className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-[#DDD3C3] bg-white px-4 py-3 text-sm font-bold text-[#1C1917] shadow-2xs transition hover:bg-[#FAF6EE] disabled:opacity-50"
              >
                {googleLoading ? (
                  <Loader2 className="h-4 w-4 animate-spin text-[#1C1917]" />
                ) : (
                  <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.1z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                    />
                  </svg>
                )}
                <span>使用 Google 帳號一鍵登入</span>
              </button>

              <div className="flex items-center gap-3 py-0.5 text-[11px] font-semibold text-[#8C7A6B]">
                <div className="h-px flex-1 bg-[#EFE8DB]" />
                <span>或使用一般電郵與密碼（非 Google 帳號適用）</span>
                <div className="h-px flex-1 bg-[#EFE8DB]" />
              </div>
            </>
          )}

          {mode !== 'reset' && (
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
          )}

          {mode !== 'forgot' && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label
                  htmlFor="teacher-password"
                  className="flex items-center gap-1.5 text-xs font-bold text-slate-600"
                >
                  <Lock className="h-3.5 w-3.5 text-slate-400" />
                  {mode === 'reset' ? '新密碼' : '密碼'}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="text-[11px] font-bold text-[#9A5B3E] hover:underline"
                  >
                    忘記密碼？
                  </button>
                )}
              </div>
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
          )}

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
            ) : mode === 'signup' ? (
              '註冊老師帳號'
            ) : mode === 'forgot' ? (
              '發送重設密碼電郵'
            ) : (
              '確認更新密碼'
            )}
          </button>

          {mode !== 'reset' && (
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
                {mode === 'login' ? '未有帳號？建立新老師帳號' : '返回老師登入'}
              </button>
            </div>
          )}
        </form>
        </div>

        {/* 書籤燕尾缺口 */}
        <svg
          viewBox="0 0 390 28"
          className="-mt-[1px] block h-7 w-full pointer-events-none drop-shadow-2xs"
          aria-hidden="true"
        >
          <path d="M0,0 L390,0 L390,26 L195,8 L0,26 Z" fill="#FFFFFF" />
          <path d="M0,0 L0,26 L195,8 L390,26 L390,0" fill="none" stroke="#E6E5DF" strokeWidth="1.2" />
        </svg>
      </div>
    </div>
  );
}
