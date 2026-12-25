import {
  ArrowRight,
  BookOpen,
  FileStack,
  Hand,
  Loader2,
  LogOut,
  Plus,
} from 'lucide-react';
import type { LessonSummary } from '@/core';
import { UiFontScalePicker } from './UiFontScalePicker';

export interface HomePortalViewProps {
  liveCount: number;
  liveNeedHelpCount: number;
  batchCount: number;
  batchStudentTotal: number;
  recentSummaries: LessonSummary[];
  openingKey: string | null;
  cloudEnabled: boolean;
  teacherEmail: string | null;
  onEnterLive: () => void;
  onEnterBatch: () => void;
  onCreateLive: () => void;
  onCreateBatch: () => void;
  onOpenRecent: (summary: LessonSummary) => void;
  onPrefetchLesson: (lessonId: string) => void;
  onSecretLogoTap?: () => void;
  onSignOut: () => void;
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return '早安，老師';
  if (h < 18) return '午安，老師';
  return '晚安，老師';
}

function formatShortDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

/**
 * 登入後第一層「雙工作區分流首頁（Portal）」：
 * 純白書頁卡片 × 淺石膏紙底 × 鼠尾草綠與摩卡陶棕點綴，簡潔耐看。
 */
export function HomePortalView({
  liveCount,
  liveNeedHelpCount,
  batchCount,
  batchStudentTotal,
  recentSummaries,
  openingKey,
  cloudEnabled,
  teacherEmail,
  onEnterLive,
  onEnterBatch,
  onCreateLive,
  onCreateBatch,
  onOpenRecent,
  onPrefetchLesson,
  onSecretLogoTap,
  onSignOut,
}: HomePortalViewProps) {
  return (
    <div className="alula-paper-bg font-wenkai flex min-h-screen flex-col text-[#383B38]">
      {/* 頂部純淨白書頁導覽列 */}
      <header className="safe-top alula-glass sticky top-0 z-20 border-b border-[#E6E5DF]">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex items-center gap-2.5">
            <img
              src="/alula-mark.png"
              alt=""
              aria-hidden="true"
              className="h-11 w-auto object-contain"
            />
            <img
              src="/alula-wordmark.png"
              alt="Alula"
              onClick={onSecretLogoTap}
              className="h-6 w-auto cursor-pointer object-contain"
            />
            <span className="hidden border-l border-[#E6E5DF] pl-2.5 text-xs font-medium tracking-[0.08em] text-[#5C605C] sm:inline">
              中文科互動批改工作台
            </span>
          </div>

          <div className="flex items-center gap-2">
            {cloudEnabled && teacherEmail && (
              <button
                type="button"
                onClick={onSignOut}
                title={`目前登入：${teacherEmail}（點擊登出）`}
                className="inline-flex items-center gap-1.5 rounded-[6px] border border-[#E6E5DF] bg-[#F8F9F7] px-3 py-1.5 text-xs font-medium text-[#5C605C] transition hover:border-[#D9A79C] hover:bg-[#FCF6F5] hover:text-[#B86252]"
              >
                <span className="hidden max-w-36 truncate sm:inline">
                  {teacherEmail.split('@')[0]}
                </span>
                <LogOut className="h-3.5 w-3.5" />
              </button>
            )}
            <UiFontScalePicker variant="compact" />
          </div>
        </div>
      </header>

      {/* 主體內容：書卷問候 ＋ 雙分流純白書頁卡片 ＋ 最近編輯 */}
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col justify-center px-4 py-10 sm:px-6 sm:py-14">
        {/* 問候大標 */}
        <div className="mb-10 text-center">
          <h1 className="font-editorial text-3xl font-bold tracking-[0.12em] text-[#383B38] sm:text-4xl">
            {getGreeting()}
          </h1>
          <p className="mt-2.5 text-xs tracking-[0.08em] text-[#6B6F6B] sm:text-sm">
            願您於課堂與墨跡之間，批改從容如風。
          </p>
        </div>

        {/* 雙工作區純白書頁大卡 */}
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 md:gap-7">
          {/* 左卡：互動課堂（Live） */}
          <section className="alula-card alula-card-hover relative flex flex-col justify-between overflow-hidden rounded-[12px] p-7 sm:p-8">
            <div>
              <div className="mb-5 flex items-center justify-between border-b border-dashed border-[#E6E5DF] pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#CAD8E4] bg-[#EEF3F7] text-[#456987]">
                    <BookOpen className="h-5 w-5" />
                  </div>
                  <h2 className="font-editorial text-xl font-bold tracking-[0.06em] text-[#383B38]">
                    互動課堂
                  </h2>
                </div>
                <div
                  className="h-2.5 w-2.5 rounded-full border border-[#D5D4CD] bg-[#F3F2EE] shadow-inner"
                  aria-hidden="true"
                />
              </div>

              <p className="text-sm leading-7 text-[#5C605C]">
                即時派發工作紙與 QR Code、同步觀課、舉手提醒、母版解題與即場紅筆批改。
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E6E5DF] bg-[#F8F9F7] px-2.5 py-1 text-xs text-[#4E524E]">
                  進行中 <strong className="font-bold text-[#383B38]">{liveCount}</strong> 份功課
                </span>
                {liveNeedHelpCount > 0 && (
                  <span className="inline-flex items-center gap-1 rounded-[5px] border border-[#EBD4B7] bg-[#FDF8F1] px-2.5 py-1 text-xs font-bold text-[#8A5432]">
                    <Hand className="h-3.5 w-3.5" />
                    {liveNeedHelpCount} 位學生舉手
                  </span>
                )}
              </div>
            </div>

            <div className="mt-7 grid grid-cols-2 gap-2.5 border-t border-dashed border-[#E6E5DF] pt-5">
              <button
                type="button"
                onClick={onEnterLive}
                className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] bg-[#537B9C] px-3 text-xs font-bold tracking-[0.06em] text-white shadow-2xs transition hover:bg-[#456987] sm:text-sm"
              >
                <span>進入互動課堂</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onCreateLive}
                className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[#E6E5DF] bg-white px-3 text-xs font-bold text-[#4E524E] transition hover:border-[#537B9C] hover:bg-[#F8F9F7] hover:text-[#383B38] sm:text-sm"
              >
                <Plus className="h-4 w-4 shrink-0 text-[#537B9C]" />
                <span>建立新功課</span>
              </button>
            </div>
          </section>

          {/* 右卡：已做卷批次批改（Batch） */}
          <section className="alula-card alula-card-hover relative flex flex-col justify-between overflow-hidden rounded-[12px] p-7 sm:p-8">
            <div>
              <div className="mb-5 flex items-center justify-between border-b border-dashed border-[#E6E5DF] pb-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-[8px] border border-[#E7D8CC] bg-[#FBF7F4] text-[#8A5432]">
                    <FileStack className="h-5 w-5" />
                  </div>
                  <h2 className="font-editorial text-xl font-bold tracking-[0.06em] text-[#383B38]">
                    已做卷批次批改
                  </h2>
                </div>
                <div
                  className="h-2.5 w-2.5 rounded-full border border-[#D5D4CD] bg-[#F3F2EE] shadow-inner"
                  aria-hidden="true"
                />
              </div>

              <p className="text-sm leading-7 text-[#5C605C]">
                一次上載全班掃描 PDF、基準卷套框、整頁對齊微調、全班 PDF 與一條連結查簿。
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E6E5DF] bg-[#F8F9F7] px-2.5 py-1 text-xs text-[#4E524E]">
                  現有 <strong className="font-bold text-[#383B38]">{batchCount}</strong> 項批次任務
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-[5px] border border-[#E6E5DF] bg-[#F8F9F7] px-2.5 py-1 text-xs text-[#5C605C]">
                  共 {batchStudentTotal} 份學生答卷
                </span>
              </div>
            </div>

            <div className="mt-7 grid grid-cols-2 gap-2.5 border-t border-dashed border-[#E6E5DF] pt-5">
              <button
                type="button"
                onClick={onEnterBatch}
                className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] bg-[#6C7278] px-3 text-xs font-bold tracking-[0.06em] text-white shadow-2xs transition hover:bg-[#5B6167] sm:text-sm"
              >
                <span>進入批次批改</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
              <button
                type="button"
                onClick={onCreateBatch}
                className="inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[#E6E5DF] bg-white px-3 text-xs font-bold text-[#4E524E] transition hover:border-[#8A5432] hover:bg-[#FBF7F4] hover:text-[#8A5432] sm:text-sm"
              >
                <Plus className="h-4 w-4 shrink-0 text-[#8A5432]" />
                <span>批次匯入答卷</span>
              </button>
            </div>
          </section>
        </div>

        {/* 最近編輯的功課（最多 3 張書頁小卡） */}
        {recentSummaries.length > 0 && (
          <div className="mt-11">
            <div className="mb-3 flex items-center justify-between px-1">
              <span className="text-xs font-bold tracking-[0.14em] text-[#6B6F6B]">
                最近編輯
              </span>
            </div>
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
              {recentSummaries.slice(0, 3).map((summary) => {
                const isBatch = summary.lesson.mode === 'batch';
                const isOpening = openingKey === `${summary.lesson.id}:grading`;
                return (
                  <button
                    key={summary.lesson.id}
                    type="button"
                    disabled={Boolean(openingKey)}
                    onMouseEnter={() => onPrefetchLesson(summary.lesson.id)}
                    onClick={() => onOpenRecent(summary)}
                    className="alula-card alula-card-hover flex flex-col justify-between rounded-[10px] p-4 text-left disabled:opacity-60"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-dashed border-[#ECEBE6] pb-2">
                      <span
                        className={`rounded-[4px] px-2 py-0.5 text-[10px] font-bold ${
                          isBatch
                            ? 'bg-[#FBF7F4] text-[#8A5432]'
                            : 'bg-[#EEF3F7] text-[#456987]'
                        }`}
                      >
                        {isBatch ? '批次卷' : '互動課堂'}
                      </span>
                      <span className="font-mono text-[11px] text-[#7C7E79]">
                        {summary.lesson.workCode}
                      </span>
                    </div>

                    <div className="mt-2.5 flex items-center gap-1.5">
                      {isOpening && (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-[#537B9C]" />
                      )}
                      <span className="truncate text-sm font-bold text-[#383B38]">
                        {summary.lesson.title}
                      </span>
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11px] text-[#7C7E79]">
                      <span>
                        {summary.pageCount} 頁 · {summary.studentCount} 位學生
                      </span>
                      <span className="tabular-nums">{formatShortDate(summary.lastUpdatedAt)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
