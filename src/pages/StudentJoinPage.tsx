import { useEffect, useState } from 'react';
import { ArrowRight, ChevronDown, Hash, Loader2, LogOut, User } from 'lucide-react';
import { normalizeWorkCode } from '@/core';
import {
  checkCloudEmailAccess,
  getSupabaseClient,
  isSupabaseConfigured,
  lessonRepo,
  signInWithGoogleOAuth,
  studentRepo,
  type PublicLessonInfo,
} from '@/core/storage';

const LAST_STUDENT_PREFIX = 'markingboard_last_student_';

interface SavedStudentHint {
  studentKey: string;
  studentNo?: string;
  displayName: string;
}

function loadLastStudentHint(workCode: string): SavedStudentHint | null {
  try {
    const raw = window.localStorage.getItem(`${LAST_STUDENT_PREFIX}${workCode}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedStudentHint>;
    if (typeof parsed.studentKey === 'string' && typeof parsed.displayName === 'string') {
      return {
        studentKey: parsed.studentKey,
        studentNo: typeof parsed.studentNo === 'string' ? parsed.studentNo : undefined,
        displayName: parsed.displayName,
      };
    }
  } catch {
    // 忽略隱私模式讀寫限制
  }
  return null;
}

function saveLastStudentHint(workCode: string, hint: SavedStudentHint): void {
  try {
    window.localStorage.setItem(`${LAST_STUDENT_PREFIX}${workCode}`, JSON.stringify(hint));
  } catch {
    // 忽略
  }
}

export interface StudentJoinPageProps {
  workCode: string;
  onEnterWorkspace: (workCode: string, studentKey: string) => void;
  onChangeWorkCode: (nextWorkCode: string) => void;
}

/**
 * 學生入座頁（/l/:workCode）：
 * 掃描 QR Code 或開啟功課連結後，輸入班號與姓名即可取得個人專屬連結（/l/:workCode/:studentKey）開始作答。
 */
export function StudentJoinPage({
  workCode,
  onEnterWorkspace,
  onChangeWorkCode,
}: StudentJoinPageProps) {
  const [lessonInfo, setLessonInfo] = useState<PublicLessonInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [studentNo, setStudentNo] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState(workCode);
  const [savedHint, setSavedHint] = useState<SavedStudentHint | null>(null);
  const [googleStudent, setGoogleStudent] = useState<{ name: string; email: string } | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [showManualFallback, setShowManualFallback] = useState(false);
  const cloudEnabled = isSupabaseConfigured();

  // 檢查學生是否已透過學校 Google 帳號登入（自動帶入真實姓名＋電郵，並支援共用 iPad 登出換人）
  useEffect(() => {
    if (!cloudEnabled) return;
    const sb = getSupabaseClient();
    if (!sb) return;
    void sb.auth.getUser().then(async ({ data }) => {
      const u = data.user;
      if (u && !u.is_anonymous && u.email) {
        const allowed = await checkCloudEmailAccess('student', u.email);
        if (!allowed) {
          await sb.auth.signOut();
          setErrorMsg(`此帳號（${u.email}）不在允許的學生白名單內，請使用學校 Google 帳號登入。`);
          return;
        }
        const metaName =
          (u.user_metadata?.full_name as string | undefined) ||
          (u.user_metadata?.name as string | undefined) ||
          u.email.split('@')[0];
        setGoogleStudent({ name: metaName.trim(), email: u.email });
        setDisplayName((prev) => (prev.trim() ? prev : metaName.trim()));
      }
    });
  }, [cloudEnabled]);

  const handleGoogleStudentSignIn = async () => {
    setGoogleBusy(true);
    setErrorMsg(null);
    try {
      await signInWithGoogleOAuth(window.location.href);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google 登入失敗，可改用手動輸入姓名入座。');
      setGoogleBusy(false);
    }
  };

  const handleSignOutGoogleStudent = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setGoogleStudent(null);
    setDisplayName('');
  };

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setManualCode(workCode);

    void lessonRepo
      .getLessonPublicInfoByCode(workCode)
      .then((res) => {
        if (!active) return;
        setLessonInfo(res);
        if (res) {
          const hint = loadLastStudentHint(res.workCode);
          setSavedHint(hint);
          if (hint) {
            setStudentNo(hint.studentNo ?? '');
            setDisplayName(hint.displayName);
          }
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [workCode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonInfo) return;
    const cleanNo = studentNo.trim();
    if (!/^\d{4}$/.test(cleanNo)) {
      setErrorMsg('請輸入 4 位數字學號（例如：5219）。');
      return;
    }
    const cleanName = displayName.trim();
    if (!/[\u4e00-\u9fff]{2,}/.test(cleanName)) {
      setErrorMsg('請輸入完整的中文姓名（至少 2 個中文字，例如：陳憫華）。');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const joined = await studentRepo.joinLessonByCode({
        workCode: lessonInfo.workCode,
        studentNo: cleanNo || undefined,
        displayName: cleanName,
      });
      saveLastStudentHint(joined.workCode, {
        studentKey: joined.studentKey,
        studentNo: cleanNo || undefined,
        displayName: cleanName,
      });
      onEnterWorkspace(joined.workCode, joined.studentKey);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '未能進入工作紙，請重試。');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTryCode = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeWorkCode(manualCode);
    if (!normalized) return;
    onChangeWorkCode(normalized);
  };

  return (
    <div className="alula-paper-bg font-wenkai flex min-h-screen flex-col items-center justify-start px-4 pb-14">
      {/* 書籤吊繩 */}
      <div className="h-9 w-[1.5px] shrink-0 bg-[#BFC2BC] sm:h-12" aria-hidden="true" />

      <div className="relative w-full max-w-[400px]">
        <div className="alula-bookmark-shadow relative z-20 overflow-hidden rounded-t-[12px] border border-b-0 border-[#E6E5DF] bg-white">
          {/* 頂部 Alula 書籤頁首 */}
          <div className="flex flex-col items-center border-b border-dashed border-[#E6E5DF] px-7 pt-5 pb-5 text-center">
            <div
              className="mb-3.5 h-3.5 w-3.5 rounded-full border border-[#D5D4CD] bg-[#F3F2EE] shadow-inner"
              aria-hidden="true"
            />
            <img
              src="/alula-logo-full.png"
              alt="Alula"
              className="h-24 w-auto object-contain"
            />
            <h1 className="mt-2.5 text-xs font-bold tracking-wider text-[#5C605C]">
              學生入座開始作答
            </h1>
          </div>

        <div className="px-6 py-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-10 text-slate-500">
              <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#383B38]" />
              <p className="text-sm font-medium">正在載入工作紙…</p>
            </div>
          ) : !lessonInfo ? (
            <div className="space-y-4">
              <div className="rounded-2xl border border-amber-200 bg-amber-50/80 px-4 py-3.5 text-sm text-amber-900">
                <p className="font-bold">找不到功課代碼「{workCode}」</p>
                <p className="mt-1 text-xs leading-relaxed text-amber-800/90">
                  請確認代碼是否輸入正確，或重新向老師索取工作紙連結。
                </p>
              </div>

              <form onSubmit={handleTryCode} className="space-y-3">
                <label className="block text-xs font-bold text-slate-600">
                  重新輸入功課代碼（Work Code）
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                    placeholder="例如 CHI-842"
                    className="flex-1 rounded-2xl border border-slate-200 bg-[#F2F2F7]/60 px-4 py-2.5 font-mono text-sm font-bold text-[#383B38] outline-none transition focus:border-[#383B38] focus:bg-white"
                  />
                  <button
                    type="submit"
                    className="rounded-2xl bg-[#6C7278] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#5B6167]"
                  >
                    前往
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-5">
              {/* 功課資訊卡片 */}
              <div className="rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE] px-4 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-lg bg-[#F2F3F0] px-2.5 py-0.5 font-mono text-xs font-black tracking-wider text-[#383B38]">
                    {lessonInfo.workCode}
                  </span>
                  <span className="text-[11px] font-semibold text-slate-500">
                    共 {lessonInfo.documentCount} 份文件 · {lessonInfo.pageCount} 頁
                  </span>
                </div>
                <p className="mt-2 text-base font-extrabold text-[#1C2430]">
                  {lessonInfo.lessonTitle}
                </p>
              </div>

              {/* 同機記憶快捷入口 */}
              {savedHint && (
                <button
                  type="button"
                  onClick={() => onEnterWorkspace(lessonInfo.workCode, savedHint.studentKey)}
                  className="flex w-full items-center justify-between rounded-2xl border border-[#CFDCD4] bg-[#EDF3EF] px-4 py-3 text-left transition hover:bg-[#E2ECE6]"
                >
                  <div>
                    <p className="text-[11px] font-bold text-[#4A6B57]">上次使用紀錄</p>
                    <p className="text-sm font-extrabold text-[#365141]">
                      繼續以「{savedHint.studentKey}」作答
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-[#4A6B57]" />
                </button>
              )}

              {/* 學校 Google 帳號一鍵入座（支援共用 iPad 登出換人，亦可直接手動填名作答） */}
              {cloudEnabled &&
                (googleStudent ? (
                  <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#CFDCD4] bg-[#EDF3EF] px-3.5 py-2.5 text-xs">
                    <div className="min-w-0">
                      <p className="font-bold text-[#365141]">已登入 Google 帳號</p>
                      <p className="truncate font-semibold text-[#365141]">
                        {googleStudent.name}（{googleStudent.email}）
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSignOutGoogleStudent()}
                      title="登出 Google 帳號（共用 iPad 換人適用）"
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#C5D6CC] bg-white px-2.5 py-1 text-[11px] font-bold text-[#365141] hover:bg-[#E2ECE6]"
                    >
                      <LogOut className="h-3 w-3" />
                      換帳號
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={googleBusy || submitting}
                      onClick={() => void handleGoogleStudentSignIn()}
                      className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[#DDD3C3] bg-white px-4 py-2.5 text-xs font-bold text-[#1C1917] shadow-2xs transition hover:bg-[#FAF6EE] disabled:opacity-50"
                    >
                      {googleBusy ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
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
                      <span>使用學校 Google 帳號一鍵入座</span>
                    </button>
                    <div className="pt-1 text-center">
                      <button
                        type="button"
                        onClick={() => setShowManualFallback((v) => !v)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8C7A6B] transition hover:text-[#1C1917]"
                      >
                        <span>學校 Google 帳號有故障？按此改用手動輸入學號與姓名</span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${showManualFallback ? 'rotate-180' : ''}`}
                        />
                      </button>
                    </div>
                  </div>
                ))}

              {(!cloudEnabled || googleStudent || showManualFallback) && (
              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="student-no-input"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600"
                  >
                    <Hash className="h-3.5 w-3.5 text-slate-400" />
                    {googleStudent
                      ? '4 位數班號／學號（必填）'
                      : '4 位數班號／學號（選填，如 5219）'}
                  </label>
                  <input
                    id="student-no-input"
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    pattern="\d{4}"
                    required={Boolean(googleStudent)}
                    autoFocus={Boolean(googleStudent)}
                    value={studentNo}
                    onChange={(e) => setStudentNo(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="請輸入 4 位數字，例如：5219"
                    className="w-full rounded-2xl border border-slate-200 bg-[#F2F2F7]/50 px-4 py-3 font-mono text-sm font-bold tracking-widest text-[#1C2430] outline-none transition focus:border-[#383B38] focus:bg-white"
                  />
                </div>

                <div>
                  <label
                    htmlFor="student-name-input"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600"
                  >
                    <User className="h-3.5 w-3.5 text-slate-400" />
                    姓名（必填）
                  </label>
                  <input
                    id="student-name-input"
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="請輸入中文姓名，例如：陳大文"
                    className="w-full rounded-2xl border border-slate-200 bg-[#F2F2F7]/50 px-4 py-3 text-sm font-semibold text-[#1C2430] outline-none transition focus:border-[#383B38] focus:bg-white"
                  />
                </div>

                {errorMsg && (
                  <p className="rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || !displayName.trim()}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#6C7278] px-5 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#5B6167] disabled:opacity-45"
                >
                  {submitting ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <>
                      <span>進入工作紙開始作答</span>
                      <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
              )}

              <div className="flex flex-col items-center gap-1.5 text-center text-[11px] leading-relaxed text-slate-400">
                <p>進入後系統會自動為你建立個人作答連結，作答筆跡會自動儲存。</p>
                <a
                  href="/student"
                  onClick={(e) => {
                    e.preventDefault();
                    window.history.pushState(null, '', '/student');
                    window.dispatchEvent(new Event('alula:routechange'));
                  }}
                  className="font-bold text-[#537B9C] hover:underline"
                >
                  ← 前往我的課業一覽表
                </a>
              </div>
            </div>
          )}
        </div>
        </div>

        {/* 書籤燕尾缺口 */}
        <svg
          viewBox="0 0 400 28"
          className="-mt-[1px] block h-7 w-full pointer-events-none drop-shadow-2xs"
          aria-hidden="true"
        >
          <path d="M0,0 L400,0 L400,26 L200,8 L0,26 Z" fill="#FFFFFF" />
          <path d="M0,0 L0,26 L200,8 L400,26 L400,0" fill="none" stroke="#E6E5DF" strokeWidth="1.2" />
        </svg>
      </div>
    </div>
  );
}
