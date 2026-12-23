import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Download,
  Eye,
  Loader2,
  Lock,
  LogOut,
  PenLine,
  Search,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import {
  buildStudentCorrectionPath,
  buildStudentPreviewPath,
  buildStudentWorkPath,
  calculateStudentLessonScore,
} from '@/core';
import {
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

/**
 * 學生專屬功課一覽表（/student）：
 * - 支援學校 Google 帳號一鍵登入（優先推薦，防偷睇同學）
 * - 亦支援「學號＋姓名」直接查詢（方便老師扮 Dummy 學生測試或無 Google 帳號的共用 iPad）
 * - 每份功課依老師設定階段自動顯示清晰主按鈕：「做功課」／「做改正」／「睇批改」＋「下載 PDF」
 */
export function StudentPortalPage() {
  const cloudEnabled = isSupabaseConfigured();
  const [googleEmail, setGoogleEmail] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(cloudEnabled);

  const saved = loadSavedIdentity();
  const [studentNoInput, setStudentNoInput] = useState(saved.studentNo);
  const [displayNameInput, setDisplayNameInput] = useState(saved.displayName);

  const [lessons, setLessons] = useState<StudentPortalLessonItem[]>([]);
  const [searched, setSearched] = useState(false);
  const [loadingList, setLoadingList] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [downloadingLessonId, setDownloadingLessonId] = useState<string | null>(null);

  const fetchLessons = useCallback(
    async (params: { email?: string | null; studentNo?: string; displayName?: string }) => {
      setLoadingList(true);
      setErrorMsg(null);
      try {
        const list = await studentRepo.listStudentPortalLessons({
          email: params.email ?? null,
          studentNo: params.studentNo ?? null,
          displayName: params.displayName ?? null,
        });
        setLessons(list);
        setSearched(true);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '載入功課清單失敗');
        setLessons([]);
      } finally {
        setLoadingList(false);
      }
    },
    [],
  );

  // 檢查是否已登入 Google 帳號；若已登入則自動以電郵＋已存學號查詢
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
    void sb.auth.getUser().then(({ data }) => {
      if (!active) return;
      const email = !data.user?.is_anonymous ? (data.user?.email ?? null) : null;
      setGoogleEmail(email);
      setAuthLoading(false);
      if (email || saved.studentNo || saved.displayName) {
        void fetchLessons({
          email,
          studentNo: saved.studentNo,
          displayName: saved.displayName,
        });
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
    if (!cleanNo && !cleanName && !googleEmail) {
      setErrorMsg('請輸入學號或姓名，或使用學校 Google 帳號登入。');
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
      email: googleEmail,
      studentNo: cleanNo,
      displayName: cleanName,
    });
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    try {
      await signInWithGoogleOAuth(`${window.location.origin}/student`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Google 登入失敗');
    }
  };

  const handleSignOut = async () => {
    const sb = getSupabaseClient();
    if (sb) await sb.auth.signOut();
    setGoogleEmail(null);
    setLessons([]);
    setSearched(false);
    try {
      window.localStorage.removeItem(PORTAL_IDENTITY_STORAGE_KEY);
    } catch {
      // 忽略
    }
    setStudentNoInput('');
    setDisplayNameInput('');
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
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '下載 PDF 失敗');
    } finally {
      setDownloadingLessonId(null);
    }
  };

  const openPath = (path: string) => {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new Event('alula:routechange'));
  };

  return (
    <div className="min-h-dvh bg-[#F6F2EA] text-[#1C1917]">
      {/* 頂部學生門戶標題列 */}
      <header className="border-b border-[#E7DFD1] bg-white/90 px-4 py-3.5 backdrop-blur-md sm:px-6">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/alula-logo.jpg"
              alt="Alula"
              className="h-9 w-9 rounded-xl border border-[#E7DFD1] object-cover"
            />
            <div>
              <h1 className="text-base font-extrabold text-[#1C1917]">Alula · 學生功課一覽表</h1>
              <p className="text-[11px] font-medium text-[#8C7A6B]">
                查看所有課業、做功課、做改正、睇老師批改與下載 PDF
              </p>
            </div>
          </div>

          {(googleEmail || searched) && (
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white px-3 py-1.5 text-xs font-bold text-[#6E6259] hover:bg-[#F3EDE2] hover:text-[#1C1917]"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>切換學生</span>
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-5 px-4 py-6 sm:px-6">
        {/* 登入／身份識別卡片 */}
        <section className="rounded-3xl border border-[#E7DFD1] bg-white p-5 shadow-2xs">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-[#1C1917]">
                <UserCheck className="h-4 w-4 text-[#3F5F4B]" />
                <span>學生登入</span>
              </h2>
              <p className="mt-0.5 text-xs text-[#6E6259]">
                建議使用學校 Google 帳號登入；亦可以直接輸入學號／姓名查詢你的課業。
              </p>
            </div>

            {cloudEnabled && !authLoading && (
              googleEmail ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#EDF3EF] px-3 py-1 text-xs font-bold text-[#2F4A39]">
                  <Sparkles className="h-3.5 w-3.5" />
                  已登入：{googleEmail}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleGoogleSignIn()}
                  className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-4 py-2 text-xs font-extrabold text-[#1C1917] shadow-2xs transition hover:bg-[#EFECE4]"
                >
                  <span>使用學校 Google 帳號登入</span>
                </button>
              )
            )}
          </div>

          <form
            onSubmit={handleManualSubmit}
            className="mt-4 grid grid-cols-1 gap-2.5 border-t border-[#F0ECE4] pt-4 sm:grid-cols-5"
          >
            <input
              type="text"
              value={studentNoInput}
              onChange={(e) => setStudentNoInput(e.target.value)}
              placeholder="學號（例如 5201 或 01）"
              className="rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white sm:col-span-2"
            />
            <input
              type="text"
              value={displayNameInput}
              onChange={(e) => setDisplayNameInput(e.target.value)}
              placeholder="姓名（選填，例如 陳憫華）"
              className="rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 text-xs font-semibold text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white sm:col-span-2"
            />
            <button
              type="submit"
              disabled={loadingList}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#3F5F4B] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#324D3C] disabled:opacity-50"
            >
              {loadingList ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Search className="h-3.5 w-3.5" />
              )}
              <span>查詢我的課業</span>
            </button>
          </form>

          {errorMsg && (
            <p className="mt-3 rounded-xl bg-rose-50 px-3 py-2 text-xs font-bold text-[#B55647]">
              {errorMsg}
            </p>
          )}
        </section>

        {/* 課業一覽表 */}
        {searched && (
          <section className="space-y-3">
            <div className="flex items-center justify-between px-1">
              <h2 className="flex items-center gap-1.5 text-sm font-extrabold text-[#1C1917]">
                <BookOpen className="h-4 w-4 text-[#537B9C]" />
                <span>我的課業（共 {lessons.length} 份）</span>
              </h2>
            </div>

            {lessons.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-[#DCDCD5] bg-white py-12 text-center">
                <p className="text-sm font-bold text-[#6E6259]">暫時搵唔到對應的課業紀錄</p>
                <p className="mt-1 text-xs text-[#8C7A6B]">
                  請檢查輸入的學號／姓名是否與老師名單一致，或先用老師派發的課堂 QR Code 入座一次。
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {lessons.map((item) => {
                  const stage: 'open' | 'correction' | 'locked' = !item.submissionLocked
                    ? 'open'
                    : item.correctionEnabled
                      ? 'correction'
                      : 'locked';

                  const primaryAction =
                    stage === 'open'
                      ? {
                          label: '做功課',
                          icon: PenLine,
                          cls: 'bg-[#355570] text-white hover:bg-[#294359]',
                          onClick: () => openPath(buildStudentWorkPath(item.workCode, item.studentKey)),
                        }
                      : stage === 'correction'
                        ? {
                            label: '做改正',
                            icon: PenLine,
                            cls: 'bg-[#15803D] text-white hover:bg-[#166534]',
                            onClick: () =>
                              openPath(buildStudentCorrectionPath(item.workCode, item.studentKey)),
                          }
                        : {
                            label: '睇批改',
                            icon: Eye,
                            cls: 'bg-[#6C7278] text-white hover:bg-[#5B6167]',
                            onClick: () =>
                              openPath(buildStudentPreviewPath(item.workCode, item.studentKey)),
                          };

                  const PrimaryIcon = primaryAction.icon;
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
                          ) : stage === 'correction' ? (
                            <span className="rounded-full bg-[#DCFCE7] px-2 py-0.5 text-[10px] font-extrabold text-[#166534]">
                              開放改正中（原卷已鎖）
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-[#F4F3EF] px-2 py-0.5 text-[10px] font-extrabold text-[#6E6259]">
                              <Lock className="h-2.5 w-2.5" />
                              已鎖定交卷（唯讀）
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2.5 text-[11px] font-medium text-[#8C7A6B]">
                          <span className="font-mono">{item.workCode}</span>
                          <span>{item.studentKey}</span>
                          {item.manualTotalScore !== null && (
                            <span className="font-extrabold text-[#3F5F4B]">
                              得分：{item.manualTotalScore}
                            </span>
                          )}
                          <span>
                            更新：{new Date(item.updatedAt).toLocaleDateString('zh-HK')}
                          </span>
                        </div>
                      </div>

                      {/* 學生簡潔 2 掣：主按鈕（做功課 / 做改正 / 睇批改）＋ 下載 PDF */}
                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          type="button"
                          onClick={primaryAction.onClick}
                          className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold shadow-2xs transition ${primaryAction.cls}`}
                        >
                          <PrimaryIcon className="h-3.5 w-3.5" />
                          <span>{primaryAction.label}</span>
                        </button>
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
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
