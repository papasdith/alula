import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Hash, Loader2, User } from 'lucide-react';
import { normalizeWorkCode } from '@/core';
import { lessonRepo, studentRepo, type PublicLessonInfo } from '@/core/storage';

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
    const cleanName = displayName.trim();
    if (!cleanName) {
      setErrorMsg('請先輸入你的姓名。');
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      const joined = await studentRepo.joinLessonByCode({
        workCode: lessonInfo.workCode,
        studentNo: studentNo.trim() || undefined,
        displayName: cleanName,
      });
      saveLastStudentHint(joined.workCode, {
        studentKey: joined.studentKey,
        studentNo: studentNo.trim() || undefined,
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
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#F2F2F7] px-4 py-10 pt-[calc(2.5rem+env(safe-area-inset-top))]">
      <div className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200/90 bg-white shadow-[0_14px_40px_rgba(30,58,95,0.10)]">
        {/* 頂部書卷橫幅 */}
        <div className="border-b border-slate-100 bg-[#FCF9F1] px-6 py-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-2xl bg-[#1E3A5F] text-white shadow-xs">
              <BookOpen className="h-4.5 w-4.5" />
            </div>
            <div>
              <p className="text-[11px] font-bold tracking-wider text-slate-500">
                Alula 互動工作紙
              </p>
              <h1 className="text-base font-extrabold text-[#1E3A5F]">學生入座開始作答</h1>
            </div>
          </div>
        </div>

        <div className="px-6 py-6">
          {loading ? (
            <div className="flex flex-col items-center justify-center py-10 text-slate-500">
              <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#1E3A5F]" />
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
                    className="flex-1 rounded-2xl border border-slate-200 bg-[#F2F2F7]/60 px-4 py-2.5 font-mono text-sm font-bold text-[#1E3A5F] outline-none transition focus:border-[#1E3A5F] focus:bg-white"
                  />
                  <button
                    type="submit"
                    className="rounded-2xl bg-[#1E3A5F] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#162C49]"
                  >
                    前往
                  </button>
                </div>
              </form>
            </div>
          ) : (
            <div className="space-y-5">
              {/* 功課資訊卡片 */}
              <div className="rounded-2xl border border-[#E8EEF5] bg-[#F7F9FC] px-4 py-3.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-lg bg-[#E8EEF5] px-2.5 py-0.5 font-mono text-xs font-black tracking-wider text-[#1E3A5F]">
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
                  className="flex w-full items-center justify-between rounded-2xl border border-emerald-200 bg-emerald-50/80 px-4 py-3 text-left transition hover:bg-emerald-100/70"
                >
                  <div>
                    <p className="text-[11px] font-bold text-emerald-700">上次使用紀錄</p>
                    <p className="text-sm font-extrabold text-emerald-950">
                      繼續以「{savedHint.studentKey}」作答
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-emerald-700" />
                </button>
              )}

              <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
                <div>
                  <label
                    htmlFor="student-no-input"
                    className="mb-1.5 flex items-center gap-1.5 text-xs font-bold text-slate-600"
                  >
                    <Hash className="h-3.5 w-3.5 text-slate-400" />
                    班號／學號（選填）
                  </label>
                  <input
                    id="student-no-input"
                    type="text"
                    inputMode="numeric"
                    value={studentNo}
                    onChange={(e) => setStudentNo(e.target.value)}
                    placeholder="例如：05"
                    className="w-full rounded-2xl border border-slate-200 bg-[#F2F2F7]/50 px-4 py-3 text-sm font-semibold text-[#1C2430] outline-none transition focus:border-[#1E3A5F] focus:bg-white"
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
                    className="w-full rounded-2xl border border-slate-200 bg-[#F2F2F7]/50 px-4 py-3 text-sm font-semibold text-[#1C2430] outline-none transition focus:border-[#1E3A5F] focus:bg-white"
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
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#1E3A5F] px-5 py-3.5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#162C49] disabled:opacity-45"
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

              <p className="text-center text-[11px] leading-relaxed text-slate-400">
                進入後系統會自動為你建立個人作答連結，作答筆跡會自動儲存。
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
