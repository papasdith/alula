import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronDown,
  Download,
  Eye,
  Hash,
  Loader2,
  Lock,
  LogOut,
  PenLine,
  Plus,
  User,
} from 'lucide-react';
import {
  buildStudentCorrectionPath,
  buildStudentJoinPath,
  buildStudentPreviewPath,
  buildStudentWorkPath,
  calculateStudentLessonScore,
  normalizeWorkCode,
  resolveLessonScoringConfig,
} from '@/core';
import {
  checkCloudEmailAccess,
  getSupabaseClient,
  isSupabaseConfigured,
  signInWithGoogleOAuth,
  studentRepo,
  type StudentPortalLessonItem,
} from '@/core/storage';
import { exportStudentPdf } from '@/canvas/exportStudentPdf';

const PORTAL_IDENTITY_STORAGE_KEY = 'alula_student_portal_identity_v1';

interface SavedStudentIdentity {
  studentNo: string;
  displayName: string;
}

function loadSavedIdentity(): SavedStudentIdentity {
  try {
    const raw = window.localStorage.getItem(PORTAL_IDENTITY_STORAGE_KEY);
    if (!raw) return { studentNo: '', displayName: '' };
    const p = JSON.parse(raw) as Partial<SavedStudentIdentity>;
    return {
      studentNo: typeof p.studentNo === 'string' ? p.studentNo : '',
      displayName: typeof p.displayName === 'string' ? p.displayName : '',
    };
  } catch {
    return { studentNo: '', displayName: '' };
  }
}

function GoogleIcon() {
  return (
    <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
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
  );
}

/**
 * 學生專屬功課一覽表（/student）：
 * - 未登入時呈現與 Class Code 入座頁一致的置中溫潤卡片，主推「使用學校 Google 帳號登入」
 * - 手動「學號＋姓名」入口收合於「學校 Google 帳號有故障？」摺疊連結內（兼顧帳號異常學生與老師扮 Dummy 測試）
 * - 登入後可一頁查看所有課業（做功課／做改正／睇批改＋下載 PDF），並可直接輸入新課堂 Code 加入課業
 */
export function StudentPortalPage() {
  const cloudEnabled = isSupabaseConfigured();
  const [googleUser, setGoogleUser] = useState<{ name: string; email: string } | null>(null);
  const [authLoading, setAuthLoading] = useState(cloudEnabled);
  const [googleBusy, setGoogleBusy] = useState(false);

  const saved = loadSavedIdentity();
  const [studentNoInput, setStudentNoInput] = useState(saved.studentNo);
  const [displayNameInput, setDisplayNameInput] = useState(saved.displayName);
  const [showManualFallback, setShowManualFallback] = useState(false);

  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [lessons, setLessons] = useState<StudentPortalLessonItem[]>([]);
  const [enteredDashboard, setEnteredDashboard] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadingLessonId, setDownloadingLessonId] = useState<string | null>(null);
  const lastQueryRef = useRef<{
    email?: string | null;
    studentNo?: string;
    displayName?: string;
  } | null>(null);
  const fetchInFlightRef = useRef(false);

  const fetchLessons = useCallback(
    async (
      params: { email?: string | null; studentNo?: string; displayName?: string },
      opts?: { silent?: boolean },
    ) => {
      if (opts?.silent && fetchInFlightRef.current) return;
      fetchInFlightRef.current = true;
      lastQueryRef.current = params;
      if (!opts?.silent) {
        setLoadingList(true);
        setErrorMsg(null);
      }
      try {
        const list = await studentRepo.listStudentPortalLessons({
          email: params.email ?? null,
          studentNo: params.studentNo ?? null,
          displayName: params.displayName ?? null,
        });
        setLessons(list);
        setEnteredDashboard(true);
      } catch (err) {
        if (!opts?.silent) {
          setErrorMsg(err instanceof Error ? err.message : '載入功課清單失敗');
          setLessons([]);
        }
      } finally {
        fetchInFlightRef.current = false;
        if (!opts?.silent) setLoadingList(false);
      }
    },
    [],
  );

  // 進入學生一覽表後：切回分頁／視窗聚焦即時靜默更新，並於畫面可見時每 12 秒自動同步老師最新狀態（唔使手動 Refresh，亦唔額外佔用 Realtime 連線）
  useEffect(() => {
    if (!enteredDashboard) return;
    const triggerSilentRefresh = () => {
      if (document.visibilityState !== 'visible') return;
      const q = lastQueryRef.current;
      if (!q) return;
      void fetchLessons(q, { silent: true });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') triggerSilentRefresh();
    };
    window.addEventListener('focus', triggerSilentRefresh);
    document.addEventListener('visibilitychange', onVisibility);
    const timer = window.setInterval(triggerSilentRefresh, 12_000);
    return () => {
      window.removeEventListener('focus', triggerSilentRefresh);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(timer);
    };
  }, [enteredDashboard, fetchLessons]);

  // 學生進入一覽表後於背景閒置時預載書寫頁與閱覽頁分包，iPad 點擊功課秒開
  useEffect(() => {
    if (!enteredDashboard) return;
    const preload = () => {
      void import('@/pages/StudentWorkPage').catch(() => {});
      void import('@/pages/StudentReadOnlyPreviewPage').catch(() => {});
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(preload, { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(preload, 1000);
    return () => window.clearTimeout(timer);
  }, [enteredDashboard]);

  // 檢查是否已登入學校 Google 帳號
  useEffect(() => {
    if (!cloudEnabled) {
      if (saved.studentNo || saved.displayName) {
        void fetchLessons({ studentNo: saved.studentNo, displayName: saved.displayName });
      }
      return;
    }
    const sb = getSupabaseClient();
    if (!sb) {
      setAuthLoading(false);
      return;
    }
    let active = true;
    void sb.auth.getUser().then(async ({ data }) => {
      if (!active) return;
      const u = data.user;
      if (u && !u.is_anonymous && u.email) {
        const allowed = await checkCloudEmailAccess('student', u.email);
        if (!active) return;
        if (!allowed) {
          await sb.auth.signOut();
          setAuthLoading(false);
          setErrorMsg(`此帳號（${u.email}）不在允許的學生白名單內，請使用學校 Google 帳號登入。`);
          return;
        }
        const metaName =
          (u.user_metadata?.full_name as string | undefined) ||
          (u.user_metadata?.name as string | undefined) ||
          u.email.split('@')[0];
        setGoogleUser({ name: metaName.trim(), email: u.email });
        setAuthLoading(false);
        void fetchLessons({
          email: u.email,
          studentNo: saved.studentNo,
          displayName: saved.displayName || metaName.trim(),
        });
      } else {
        setAuthLoading(false);
        if (saved.studentNo && saved.displayName) {
          void fetchLessons({ studentNo: saved.studentNo, displayName: saved.displayName });
        }
      }
    });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cloudEnabled]);

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNo = studentNoInput.trim();
    const cleanName = displayNameInput.trim();
    if (!/^\d{4}$/.test(cleanNo)) {
      setErrorMsg('請輸入 4 位數字學號（例如 5201）。');
      return;
    }
    if (cleanName.length < 2) {
      setErrorMsg('請輸入完整姓名（建議填中文全名，例如 陳一心；如無中文名請填英文全名）。');
      return;
    }
    try {
      window.localStorage.setItem(
        PORTAL_IDENTITY_STORAGE_KEY,
        JSON.stringify({ studentNo: cleanNo, displayName: cleanName }),
      );
    } catch {
      // 忽略
    }
    void fetchLessons({
      email: googleUser?.email ?? null,
      studentNo: cleanNo,
      displayName: cleanName,
    });
  };

  const handleGoogleSignIn = async () => {
    setGoogleBusy(true);
    setErrorMsg(null);
    try {
      await signInWithGoogleOAuth(`${window.location.origin}/student`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google 登入失敗');
      setGoogleBusy(false);
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setGoogleUser(null);
    setLessons([]);
    setEnteredDashboard(false);
    setShowManualFallback(false);
    setErrorMsg(null);
    try {
      window.localStorage.removeItem(PORTAL_IDENTITY_STORAGE_KEY);
    } catch {
      // 忽略
    }
    setStudentNoInput('');
    setDisplayNameInput('');
  };

  const openPath = (path: string) => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new Event('alula:routechange'));
  };

  const handleJoinClassCode = (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeWorkCode(joinCodeInput);
    if (!code) return;
    openPath(buildStudentJoinPath(code));
  };

  const handleDownloadLessonPdf = async (item: StudentPortalLessonItem) => {
    if (downloadingLessonId) return;
    setDownloadingLessonId(item.lessonId);
    try {
      const loaded = await studentRepo.loadStudentWorkspace(item.workCode, item.studentKey);
      if (!loaded) {
        setErrorMsg('無法讀取該份功課資料以匯出 PDF。');
        return;
      }
      const { bundle, student } = loaded;
      const summary = calculateStudentLessonScore({
        student,
        documents: bundle.documents,
        pages: bundle.pages,
        zones: bundle.zones,
        pageDataList: bundle.studentPageData.filter((pd) => pd.studentDocId === student.id),
        scoreRecords: bundle.scoreRecords.filter((sr) => sr.studentDocId === student.id),
      });
      const zoneScoreMap = new Map<string, number | null>();
      for (const ds of summary.documentSummaries) {
        for (const zs of ds.zoneScores) zoneScoreMap.set(zs.zone.id, zs.score);
      }
      const lessonScoringCfg = resolveLessonScoringConfig(bundle.lesson);
      await exportStudentPdf({
        lessonTitle: bundle.lesson.title,
        studentDisplayName: student.studentKey,
        documents: bundle.documents,
        pages: bundle.pages,
        zones: bundle.zones,
        zoneScoreMap,
        totalEarned: summary.totalScore,
        totalMax: summary.maxScore,
        studentPageData: bundle.studentPageData.filter((pd) => pd.studentDocId === student.id),
        includeTypoWallAppendix: Boolean(lessonScoringCfg.includeTypoReport),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '下載 PDF 失敗');
    } finally {
      setDownloadingLessonId(null);
    }
  };

  // ── 未登入狀態：與 Class Code 入座頁一致的書籤卡片 ──
  if (!enteredDashboard) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#F6F2EA] px-4 py-8">
        <div className="w-full max-w-md">
          <div className="overflow-hidden rounded-t-3xl border border-b-0 border-[#E6E5DF] bg-white shadow-xl">
            <div className="flex flex-col items-center border-b border-[#EFE8DB] bg-gradient-to-b from-[#FAF6EE] to-white px-6 pt-7 pb-5 text-center">
              <img
                src="/alula-logo.jpg"
                alt="Alula"
                className="h-24 w-auto object-contain"
              />
              <h1 className="mt-2.5 text-xs font-bold tracking-wider text-[#5C605C]">
                學生功課一覽表
              </h1>
            </div>

            <div className="space-y-5 px-6 py-6">
              {authLoading ? (
                <div className="flex flex-col items-center justify-center py-8 text-[#6E6259]">
                  <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#383B38]" />
                  <p className="text-sm font-medium">正在檢查登入狀態…</p>
                </div>
              ) : (
                <>
                  <p className="text-center text-xs leading-relaxed text-[#6E6259]">
                    登入後即可查看你的所有課業、做功課、做改正、睇老師批改，並直接輸入課堂代碼加入新課業。
                  </p>

                  {cloudEnabled && (
                    <button
                      type="button"
                      disabled={googleBusy || loadingList}
                      onClick={() => void handleGoogleSignIn()}
                      className="flex w-full items-center justify-center gap-2.5 rounded-2xl border border-[#DDD3C3] bg-white px-4 py-3 text-sm font-extrabold text-[#1C1917] shadow-xs transition hover:bg-[#FAF6EE] active:scale-[0.99] disabled:opacity-50"
                    >
                      {googleBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <GoogleIcon />}
                      <span>使用學校 Google 帳號登入</span>
                    </button>
                  )}

                  {errorMsg && (
                    <p className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-center text-xs font-bold text-[#B55647]">
                      {errorMsg}
                    </p>
                  )}

                  {/* 隱藏式後備入口：只在 Google 帳號有故障或測試時點擊展開 */}
                  <div className="border-t border-[#F0ECE4] pt-4 text-center">
                    <button
                      type="button"
                      onClick={() => setShowManualFallback((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#8C7A6B] transition hover:text-[#1C1917]"
                    >
                      <span>學校 Google 帳號有故障？按此改用學號與姓名進入</span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${showManualFallback ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {showManualFallback && (
                      <form
                        onSubmit={handleManualSubmit}
                        className="mt-3.5 space-y-3 rounded-2xl border border-[#EFE8DB] bg-[#FAF8F4] p-4 text-left"
                      >
                        <div>
                          <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-[#57534E]">
                            <Hash className="h-3 w-3" />
                            <span>4 位數字學號（必填）</span>
                          </label>
                          <input
                            type="text"
                            inputMode="numeric"
                            maxLength={4}
                            value={studentNoInput}
                            onChange={(e) => setStudentNoInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                            placeholder="例如 5201"
                            className="w-full rounded-xl border border-[#DCDCD5] bg-white px-3 py-2 font-mono text-sm font-bold text-[#1C1917] outline-none focus:border-[#537B9C]"
                          />
                        </div>
                        <div>
                          <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-[#57534E]">
                            <User className="h-3 w-3" />
                            <span>中文全名（必填，無中文名可填英文全名）</span>
                          </label>
                          <input
                            type="text"
                            value={displayNameInput}
                            onChange={(e) => setDisplayNameInput(e.target.value)}
                            placeholder="例如 陳一心"
                            className="w-full rounded-xl border border-[#DCDCD5] bg-white px-3 py-2 text-sm font-semibold text-[#1C1917] outline-none focus:border-[#537B9C]"
                          />
                        </div>
                        <button
                          type="submit"
                          disabled={loadingList}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#3F5F4B] py-2.5 text-xs font-extrabold text-white transition hover:bg-[#324D3C] disabled:opacity-50"
                        >
                          {loadingList ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <ArrowRight className="h-3.5 w-3.5" />
                          )}
                          <span>進入我的課業一覽表</span>
                        </button>
                      </form>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>

          {/* 與 Class Code 入座頁一致的書籤燕尾缺口 */}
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

  // ── 已登入狀態：簡潔學生一覽表 ＋ 註冊新課堂 Code ──
  const identityLabel = googleUser
    ? `${googleUser.name}（${googleUser.email}）`
    : [studentNoInput, displayNameInput].filter(Boolean).join(' ') || '學生';

  return (
    <div className="min-h-dvh bg-[#F6F2EA] text-[#1C1917]">
      <header className="border-b border-[#E7DFD1] bg-white/95 px-4 py-3 backdrop-blur-md sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src="/alula-logo.jpg"
              alt="Alula"
              className="h-9 w-9 shrink-0 rounded-xl border border-[#E7DFD1] object-cover"
            />
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold text-[#1C1917] sm:text-base">
                我的中文科課業
              </h1>
              <p className="truncate text-[11px] font-medium text-[#8C7A6B]">{identityLabel}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white px-3 py-1.5 text-xs font-bold text-[#6E6259] hover:bg-[#F3EDE2] hover:text-[#1C1917]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>登出 / 換人</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 py-5 sm:px-6">
        {/* 加入新課堂（輸入課堂 Code） */}
        <form
          onSubmit={handleJoinClassCode}
          className="flex flex-col gap-2.5 rounded-2xl border border-[#E7DFD1] bg-white p-3.5 shadow-2xs sm:flex-row sm:items-center"
        >
          <div className="flex items-center gap-2 text-xs font-extrabold text-[#355570]">
            <Plus className="h-4 w-4 shrink-0" />
            <span>加入新課堂</span>
          </div>
          <input
            type="text"
            value={joinCodeInput}
            onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
            placeholder="輸入老師提供的課堂代碼（例如 CHI-842）…"
            className="flex-1 rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 font-mono text-xs font-bold text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
          />
          <button
            type="submit"
            disabled={!joinCodeInput.trim()}
            className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#537B9C] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#456987] disabled:opacity-40"
          >
            <span>前往課業</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </form>

        {errorMsg && (
          <p className="rounded-2xl bg-rose-50 px-4 py-2.5 text-xs font-bold text-[#B55647]">
            {errorMsg}
          </p>
        )}

        {/* 課業一覽表 */}
        <section className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-[#1C1917]">
              <BookOpen className="h-4 w-4 text-[#537B9C]" />
              <span>我的課業（共 {lessons.length} 份）</span>
            </h2>
          </div>

          {loadingList ? (
            <div className="flex items-center justify-center rounded-3xl border border-[#E7DFD1] bg-white py-12 text-xs font-bold text-[#8C7A6B]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在載入課業…
            </div>
          ) : lessons.length === 0 ? (
            <div className="rounded-3xl border border-dashed border-[#DCDCD5] bg-white px-6 py-10 text-center">
              <p className="text-sm font-bold text-[#57534E]">暫時未搵到對應的課業紀錄</p>
              <p className="mt-1 text-xs text-[#8C7A6B]">
                你可以在上方輸入課堂代碼加入課業；若老師是按「學號／姓名」匯入答卷，可點下方核對學號。
              </p>
              <button
                type="button"
                onClick={() => setShowManualFallback((v) => !v)}
                className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[#537B9C] hover:underline"
              >
                <span>按學號與姓名補查我的課業</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${showManualFallback ? 'rotate-180' : ''}`}
                />
              </button>
              {showManualFallback && (
                <form
                  onSubmit={handleManualSubmit}
                  className="mx-auto mt-3 flex max-w-md flex-col gap-2 sm:flex-row"
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={4}
                    value={studentNoInput}
                    onChange={(e) => setStudentNoInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                    placeholder="4 位學號（必填，如 5201）"
                    className="flex-1 rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-1.5 font-mono text-xs font-bold outline-none focus:border-[#537B9C]"
                  />
                  <input
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    placeholder="中文全名（必填，如 陳一心）"
                    className="flex-1 rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-1.5 text-xs font-semibold outline-none focus:border-[#537B9C]"
                  />
                  <button
                    type="submit"
                    className="rounded-xl bg-[#3F5F4B] px-4 py-1.5 text-xs font-extrabold text-white"
                  >
                    查詢
                  </button>
                </form>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              {lessons.map((item) => {
                const stage: 'open' | 'locked' | 'graded' | 'correction' = !item.submissionLocked
                  ? 'open'
                  : item.correctionEnabled
                    ? 'correction'
                    : item.gradingPublished
                      ? 'graded'
                      : 'locked';

                const isPublished = stage === 'graded' || stage === 'correction';
                const hasPositiveScore =
                  isPublished &&
                  item.manualTotalScore !== null &&
                  Number(item.manualTotalScore) > 0;

                const isDownloading = downloadingLessonId === item.lessonId;

                return (
                  <div
                    key={`${item.lessonId}:${item.studentDocId}`}
                    className="flex flex-col justify-between gap-3 rounded-2xl border border-[#E7DFD1] bg-white p-4 shadow-2xs transition hover:border-[#C2D4E3] sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="truncate text-sm font-extrabold text-[#1C1917]">
                          {item.title}
                        </h3>
                        {stage === 'open' ? (
                          <span className="rounded-full bg-[#EBF2F7] px-2 py-0.5 text-[10px] font-extrabold text-[#355570]">
                            開放作答中
                          </span>
                        ) : stage === 'locked' ? (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#F4F3EF] px-2 py-0.5 text-[10px] font-extrabold text-[#6E6259]">
                            <Lock className="h-2.5 w-2.5" />
                            已截止・老師批改中
                          </span>
                        ) : stage === 'graded' ? (
                          <span className="rounded-full bg-[#EDF3EF] px-2 py-0.5 text-[10px] font-extrabold text-[#2F4A39]">
                            已批改
                          </span>
                        ) : (
                          <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-extrabold text-[#166534]">
                            開放改正中
                          </span>
                        )}
                      </div>

                      {/* 老師標記「已批改」或「做改正」後才顯示代碼、學號、得分（0 分隱藏）與更新日期 */}
                      {isPublished && (
                        <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[11px] font-medium text-[#8C7A6B]">
                          <span className="font-mono">{item.workCode}</span>
                          <span>{item.studentKey}</span>
                          {hasPositiveScore && (
                            <span className="font-extrabold text-[#3F5F4B]">
                              得分：{item.manualTotalScore}
                            </span>
                          )}
                          <span>更新：{new Date(item.updatedAt).toLocaleDateString('zh-HK')}</span>
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {stage === 'open' ? (
                        <button
                          type="button"
                          onClick={() => openPath(buildStudentWorkPath(item.workCode, item.studentKey))}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#355570] px-4 py-2 text-xs font-extrabold text-white shadow-2xs transition hover:bg-[#294359]"
                        >
                          <PenLine className="h-3.5 w-3.5" />
                          <span>做功課</span>
                        </button>
                      ) : stage === 'locked' ? (
                        <span className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7DFD1] bg-[#F4F3EF] px-4 py-2 text-xs font-extrabold text-[#8C7A6B]">
                          <Lock className="h-3.5 w-3.5" />
                          <span>已截止</span>
                        </span>
                      ) : stage === 'graded' ? (
                        <button
                          type="button"
                          onClick={() => openPath(buildStudentPreviewPath(item.workCode, item.studentKey))}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#3F5F4B] px-4 py-2 text-xs font-extrabold text-white shadow-2xs transition hover:bg-[#324D3C]"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>睇批改</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            openPath(buildStudentCorrectionPath(item.workCode, item.studentKey))
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[#15803D] px-4 py-2 text-xs font-extrabold text-white shadow-2xs transition hover:bg-[#166534]"
                        >
                          <PenLine className="h-3.5 w-3.5" />
                          <span>做改正</span>
                        </button>
                      )}

                      {isPublished && (
                        <button
                          type="button"
                          disabled={Boolean(downloadingLessonId)}
                          onClick={() => void handleDownloadLessonPdf(item)}
                          className="inline-flex items-center gap-1 rounded-xl border border-[#DCDCD5] bg-white px-3 py-2 text-xs font-bold text-[#44403C] transition hover:bg-[#F3EDE2] disabled:opacity-50"
                        >
                          {isDownloading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Download className="h-3.5 w-3.5" />
                          )}
                          <span>PDF</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
