import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  EyeOff,
  FilePlus2,
  Hand,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minimize2,
  MoreHorizontal,
  Users,
  X,
} from 'lucide-react';
import {
  formatCleanStudentLabel,
  type LessonDocument,
  type StudentDoc,
  type StudentNotePaperStyle,
} from '@/core';
import { UiFontScalePicker } from './UiFontScalePicker';
import { PageViewModeToggle, type PageViewMode } from './ScrollPagesStack';

export type GradingViewMode = 'matrix' | 'single' | 'by_page' | 'by_question';

export interface StudentSwitcherBarProps {
  gradingViewMode?: GradingViewMode;
  onChangeGradingViewMode?: (mode: GradingViewMode) => void;
  students: StudentDoc[];
  activeStudent: StudentDoc | null;
  earnedScore: number | null;
  maxScore: number;
  anonymousMode: boolean;
  documents: LessonDocument[];
  activeDocId: string | null;
  activePageIndex: number;
  pageCount: number;
  /** 單人批改模式左下角快速跳題（上一題／下一題） */
  activeQuestionLabel?: string | null;
  activeQuestionIndex?: number;
  questionCount?: number;
  allQuestions?: Array<{ id: string; label: string; maxScore: number; earnedScore: number | null }>;
  onSelectQuestion?: (zoneId: string) => void;
  onSelectPageIndex?: (pageIndex: number) => void;
  onStepQuestion?: (delta: -1 | 1) => void;
  isFullscreen: boolean;
  isSplitMarkingOpen?: boolean;
  onToggleSplitMarking?: () => void;
  isSplitDocOpen?: boolean;
  onToggleSplitDoc?: () => void;
  onBack: () => void;
  onSwitchToPrep: () => void;
  onSelectStudent: (studentId: string) => void;
  onManualTotalScoreChange: (score: number | null) => void;
  onToggleAnonymous: () => void;
  onClearHand: () => void;
  onSelectDoc: (docId: string) => void;
  onStepPage: (delta: -1 | 1) => void;
  onOpenPageGrid: () => void;
  /** 為目前這位學生新增專屬個人筆記頁（空白頁／橫線單行紙／原稿格） */
  onAddStudentNotePage?: (style: StudentNotePaperStyle) => void;
  addingNotePage?: boolean;
  /** 該學生若有綠色改正層，於頂欄「加筆記頁」旁顯示切換開關，避免遮擋紙面 */
  hasCorrectionLayer?: boolean;
  showCorrectionLayer?: boolean;
  onToggleCorrectionLayer?: () => void;
  onOpenExportPdf?: () => void;
  onOpenScoringFormula?: () => void;
  hasCustomScoringFormula?: boolean;
  classroomControlNode?: React.ReactNode;
  pageViewMode?: PageViewMode;
  onChangePageViewMode?: (mode: PageViewMode) => void;
  onToggleFullscreen: () => void;
}

/**
 * 批改頁頂部學生列 ＋ 左右顯示學生姓名浮動換人掣（還原雛形極佳操作手感＋真全螢幕）
 */
export function StudentSwitcherBar({
  gradingViewMode = 'single',
  onChangeGradingViewMode,
  students,
  activeStudent,
  earnedScore,
  maxScore,
  anonymousMode,
  documents,
  activeDocId,
  activePageIndex,
  pageCount,
  isFullscreen,
  isSplitMarkingOpen = false,
  onToggleSplitMarking,
  isSplitDocOpen = false,
  onToggleSplitDoc,
  onBack,
  onSwitchToPrep,
  onSelectStudent,
  onManualTotalScoreChange,
  onToggleAnonymous,
  onClearHand,
  onSelectDoc,
  onStepPage,
  onOpenPageGrid,
  onAddStudentNotePage,
  addingNotePage = false,
  hasCorrectionLayer = false,
  showCorrectionLayer = true,
  onToggleCorrectionLayer,
  onOpenExportPdf,
  onOpenScoringFormula,
  hasCustomScoringFormula = false,
  classroomControlNode,
  pageViewMode = 'single',
  onChangePageViewMode,
  onToggleFullscreen,
}: StudentSwitcherBarProps) {
  const [showFullscreenMenu, setShowFullscreenMenu] = useState(false);
  const [showNotePaperMenu, setShowNotePaperMenu] = useState(false);

  const stepStudentInBar = (delta: -1 | 1) => {
    if (students.length <= 1 || !activeStudent) return;
    const idx = students.findIndex((s) => s.id === activeStudent.id);
    const nextIdx = (idx + delta + students.length) % students.length;
    onSelectStudent(students[nextIdx].id);
  };

  useEffect(() => {
    if (!isFullscreen) setShowFullscreenMenu(false);
  }, [isFullscreen]);

  // 全螢幕批改模式：收合為單行極簡實色頂欄（約 42px 高、絕不折行、唔模糊），將所有次要掣收進「⋯ 更多」彈窗並永遠保留明顯「退出全螢幕」，釋放 iPad 超過 180px 紙面空間
  if (isFullscreen && gradingViewMode !== 'matrix') {
    return (
      <header className="safe-top sticky top-0 z-30 border-b border-[#E6E5DF] bg-white shadow-2xs">
        <div className="relative flex items-center justify-between gap-1.5 px-2.5 py-1.5 sm:px-4">
          {/* 左：學生選擇（配頂欄 ‹/› 快速換人）＋ 總分與分項 */}
          <div className="flex min-w-0 items-center gap-1">
            {students.length > 1 && (
              <button
                type="button"
                onClick={() => stepStudentInBar(-1)}
                title="上一位學生"
                aria-label="上一位學生"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[#C2D4E3] bg-white text-[#355570] hover:bg-[#EBF2F7] active:scale-95"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
            )}
            <select
              aria-label={anonymousMode ? '匿名選擇學生' : '選擇學生'}
              value={activeStudent?.id ?? ''}
              onChange={(e) => onSelectStudent(e.target.value)}
              className="max-w-[130px] truncate rounded-[7px] border border-[#C2D4E3] bg-[#EBF2F7] px-2 py-1 text-xs font-bold text-[#355570] outline-none sm:max-w-[200px]"
            >
              {students.map((stu, idx) => (
                <option key={stu.id} value={stu.id} className="bg-white text-[#1C2430]">
                  {anonymousMode
                    ? `匿名學生 #${idx + 1}`
                    : `${formatCleanStudentLabel(stu)}${stu.needHelp ? ' ✋' : ''}`}
                </option>
              ))}
            </select>
            {students.length > 1 && (
              <button
                type="button"
                onClick={() => stepStudentInBar(1)}
                title="下一位學生"
                aria-label="下一位學生"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[#C2D4E3] bg-white text-[#355570] hover:bg-[#EBF2F7] active:scale-95"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            )}

            {activeStudent?.needHelp && !anonymousMode && (
              <button
                type="button"
                onClick={onClearHand}
                title="標記已協助"
                className="inline-flex shrink-0 items-center rounded-md bg-[#FEF6E7] px-1.5 py-1 text-[11px] font-bold text-[#9A5B13] ring-1 ring-[#F3D299]"
              >
                <Hand className="h-3 w-3" />
              </button>
            )}

            <div className="flex shrink-0 items-center gap-1 rounded-[7px] border border-[#C2D4E3] bg-[#F4F8FB] px-1.5 py-0.5">
              <input
                type="number"
                min={0}
                max={500}
                step={0.5}
                value={earnedScore ?? ''}
                placeholder="--"
                title="輸入此學生總分"
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (raw === '') onManualTotalScoreChange(null);
                  else {
                    const n = Number(raw);
                    if (Number.isFinite(n) && n >= 0) onManualTotalScoreChange(n);
                  }
                }}
                className="w-11 rounded-[5px] border border-[#C2D4E3] bg-white py-0.5 text-center text-xs font-bold text-[#1C1917] outline-none focus:border-[#537B9C]"
              />
              <span className="text-[11px] font-bold text-[#4A4D4A]">
                {maxScore > 0 ? `/${maxScore}` : '分'}
              </span>
              {onOpenScoringFormula && (
                <button
                  type="button"
                  onClick={onOpenScoringFormula}
                  title="分項給分器"
                  className={`inline-flex items-center gap-0.5 rounded-[5px] px-1.5 py-0.5 text-[11px] font-bold transition ${
                    hasCustomScoringFormula
                      ? 'bg-[#537B9C] text-white'
                      : 'border border-[#DCDCD5] bg-white text-[#355570]'
                  }`}
                >
                  <Calculator className="h-3 w-3" />
                  <span className="hidden xs:inline sm:inline">分項</span>
                </button>
              )}
            </div>
          </div>

          {/* 右：多文件精簡切換 ＋ 「⋯ 更多」全功能選單 ＋ 顯眼退出全螢幕 */}
          <div className="flex shrink-0 items-center gap-1.5">
            {documents.length > 1 && (
              <select
                aria-label="切換文件"
                value={activeDocId ?? documents[0]?.id ?? ''}
                onChange={(e) => onSelectDoc(e.target.value)}
                className="max-w-[115px] truncate rounded-[7px] border border-[#E4E3DD] bg-[#F4F3EF] px-2 py-1 text-xs font-bold text-[#383B38] outline-none sm:max-w-[160px]"
              >
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}
                  </option>
                ))}
              </select>
            )}

            <button
              type="button"
              onClick={() => setShowFullscreenMenu((v) => !v)}
              title="展開更多功能（模式切換、並排、匿名、匯出 PDF、備課頁）"
              className={`inline-flex items-center gap-1 rounded-[7px] border px-2 py-1 text-xs font-bold transition ${
                showFullscreenMenu
                  ? 'border-[#537B9C] bg-[#EBF2F7] text-[#355570]'
                  : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:bg-[#F7F7F4]'
              }`}
            >
              <MoreHorizontal className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">更多</span>
            </button>

            <button
              type="button"
              onClick={onToggleFullscreen}
              title="退出全螢幕模式"
              className="inline-flex items-center gap-1 rounded-[7px] border border-[#B55647] bg-[#B55647] px-2.5 py-1 text-xs font-bold text-white shadow-2xs transition hover:bg-[#9E493B] active:scale-95"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              <span>退出全螢幕</span>
            </button>
          </div>

          {showFullscreenMenu && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setShowFullscreenMenu(false)}
              />
              <div className="absolute right-2.5 top-full z-40 mt-1.5 w-72 rounded-2xl border border-[#E6E5DF] bg-white p-3 shadow-xl">
                {onChangeGradingViewMode && (
                  <div className="mb-2.5">
                    <div className="mb-1 text-[10px] font-bold text-[#7A7972]">批改檢視模式</div>
                    <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#E6E5DF] bg-[#F3F2EE] p-1 text-[11px] font-bold">
                      {(
                        [
                          { id: 'matrix', label: '全班總覽' },
                          { id: 'single', label: '單人批改' },
                          { id: 'by_page', label: '全班逐頁' },
                          { id: 'by_question', label: '全班逐題' },
                        ] as const
                      ).map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => {
                            onChangeGradingViewMode(item.id);
                            setShowFullscreenMenu(false);
                          }}
                          className={`rounded-lg px-2 py-1 transition ${
                            gradingViewMode === item.id
                              ? 'bg-white text-[#1C1917] shadow-2xs'
                              : 'text-[#6E6259] hover:bg-white/60'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {onAddStudentNotePage && gradingViewMode === 'single' && (
                  <div className="mb-2.5">
                    <div className="mb-1 text-[10px] font-bold text-[#7A7972]">為此學生加個人筆記頁（僅本人可見）</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'blank', label: '空白頁' },
                          { id: 'lined', label: '橫線紙' },
                          { id: 'grid', label: '原稿格' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={addingNotePage}
                          onClick={() => {
                            setShowFullscreenMenu(false);
                            onAddStudentNotePage(opt.id);
                          }}
                          className="rounded-lg border border-[#DCDCD5] bg-[#FAF8F4] px-2 py-1.5 text-[11px] font-bold text-[#272A27] transition hover:border-[#537B9C] hover:bg-[#EBF2F7] disabled:opacity-40"
                        >
                          ＋ {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {onChangePageViewMode && pageCount > 1 && (
                  <div className="mb-2.5 flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#7A7972]">閱讀／書寫方式</span>
                    <PageViewModeToggle
                      mode={pageViewMode}
                      onChange={(m) => {
                        onChangePageViewMode(m);
                        setShowFullscreenMenu(false);
                      }}
                      compact
                    />
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5 text-xs font-bold">
                  {onAddStudentNotePage && gradingViewMode === 'single' && (
                  <div className="mb-2.5">
                    <div className="mb-1 text-[10px] font-bold text-[#7A7972]">為此學生加個人筆記頁（僅本人可見）</div>
                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'blank', label: '空白頁' },
                          { id: 'lined', label: '橫線紙' },
                          { id: 'grid', label: '原稿格' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={addingNotePage}
                          onClick={() => {
                            setShowFullscreenMenu(false);
                            onAddStudentNotePage(opt.id);
                          }}
                          className="rounded-lg border border-[#DCDCD5] bg-[#FAF8F4] px-2 py-1.5 text-[11px] font-bold text-[#272A27] transition hover:border-[#537B9C] hover:bg-[#EBF2F7] disabled:opacity-40"
                        >
                          ＋ {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {onChangePageViewMode && pageCount > 1 && (
              <PageViewModeToggle
                mode={pageViewMode}
                onChange={onChangePageViewMode}
                compact
              />
            )}

            {onToggleSplitMarking && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleSplitMarking();
                        setShowFullscreenMenu(false);
                      }}
                      className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2 ${
                        isSplitMarkingOpen
                          ? 'border-[#6C7278] bg-[#6C7278] text-white'
                          : 'border-[#DCDCD5] bg-white text-[#2F3330]'
                      }`}
                    >
                      <Columns2 className="h-3.5 w-3.5" />
                      {isSplitMarkingOpen ? '關閉左右欄' : '左右欄'}
                    </button>
                  )}

                  {documents.length >= 2 && onToggleSplitDoc && (
                    <button
                      type="button"
                      onClick={() => {
                        onToggleSplitDoc();
                        setShowFullscreenMenu(false);
                      }}
                      className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2 ${
                        isSplitDocOpen
                          ? 'border-[#537B9C] bg-[#537B9C] text-white'
                          : 'border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                      }`}
                    >
                      <Columns2 className="h-3.5 w-3.5" />
                      {isSplitDocOpen ? '關閉並排' : '雙文件並排'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onToggleAnonymous();
                      setShowFullscreenMenu(false);
                    }}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl border px-2.5 py-2 ${
                      anonymousMode
                        ? 'border-[#6C7278] bg-[#6C7278] text-white'
                        : 'border-[#DCDCD5] bg-white text-[#2F3330]'
                    }`}
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    {anonymousMode ? '取消匿名' : '匿名模式'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onOpenPageGrid();
                      setShowFullscreenMenu(false);
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#DCDCD5] bg-white px-2.5 py-2 text-[#2F3330]"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    頁面總覽
                  </button>

                  {onOpenExportPdf && (
                    <button
                      type="button"
                      onClick={() => {
                        onOpenExportPdf();
                        setShowFullscreenMenu(false);
                      }}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-[#DCDCD5] bg-white px-2.5 py-2 text-[#2F3330]"
                    >
                      <Download className="h-3.5 w-3.5" />
                      匯出 PDF
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      onSwitchToPrep();
                      setShowFullscreenMenu(false);
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-xl bg-[#6E8F7B] px-2.5 py-2 text-white"
                  >
                    備課頁
                  </button>
                </div>

                <div className="mt-2.5 flex items-center justify-between border-t border-[#EFECE4] pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowFullscreenMenu(false);
                      onBack();
                    }}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold text-[#57534E] hover:bg-[#F4F3EF]"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    返回總表
                  </button>
                  <UiFontScalePicker variant="compact" />
                </div>
              </div>
            </>
          )}
        </div>
      </header>
    );
  }

  return (
    <header className="safe-top sticky top-0 z-30 border-b border-[#E6E5DF] bg-white shadow-2xs">
      <div className="flex flex-nowrap items-center justify-between gap-1.5 overflow-x-auto px-2.5 py-1 sm:px-4">
          {/* 左：返回 + 學生選擇 + 求助 + 直接輸入數字分數 */}
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 px-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              總表
            </button>

            {gradingViewMode !== 'matrix' && (
              <>
                <div className="flex items-center gap-1">
                  {students.length > 1 && (
                    <button
                      type="button"
                      onClick={() => stepStudentInBar(-1)}
                      title="上一位學生"
                      aria-label="上一位學生"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[#C2D4E3] bg-white text-[#355570] hover:bg-[#EBF2F7] active:scale-95"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <select
                    aria-label={anonymousMode ? '匿名選擇學生' : '選擇學生'}
                    value={activeStudent?.id ?? ''}
                    onChange={(e) => onSelectStudent(e.target.value)}
                    className="max-w-[140px] truncate rounded-[7px] border border-[#C2D4E3] bg-[#EBF2F7] px-2 py-1 text-xs font-bold text-[#355570] outline-none sm:text-xs lg:max-w-[220px] lg:text-sm"
                  >
                    {students.map((stu, idx) => (
                      <option key={stu.id} value={stu.id} className="bg-white text-[#1C2430]">
                        {anonymousMode
                          ? `匿名學生 #${idx + 1}`
                          : `${formatCleanStudentLabel(stu)}${stu.needHelp ? ' ✋求助中' : ''}`}
                      </option>
                    ))}
                  </select>
                  {students.length > 1 && (
                    <button
                      type="button"
                      onClick={() => stepStudentInBar(1)}
                      title="下一位學生"
                      aria-label="下一位學生"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] border border-[#C2D4E3] bg-white text-[#355570] hover:bg-[#EBF2F7] active:scale-95"
                    >
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                {activeStudent?.needHelp && !anonymousMode && (
                  <button
                    type="button"
                    onClick={onClearHand}
                    title="點擊標記已協助，消除求助提示"
                    className="inline-flex items-center gap-1 rounded-lg bg-[#FEF6E7] px-2 py-1 text-[11px] font-bold text-[#9A5B13] ring-1 ring-[#F3D299] hover:bg-[#FCECC8]"
                  >
                    <Hand className="h-3 w-3" />
                    消除求助
                  </button>
                )}

                {/* 直接輸入數字總分（無題目框亦可隨時輸入總分或點「分項」用評分準則給分） */}
                <div className="flex shrink-0 items-center gap-1 rounded-[7px] border border-[#C2D4E3] bg-[#F4F8FB] px-1.5 py-0.5">
                  <span className="hidden text-[11px] font-bold text-[#355570] lg:inline">總分</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    step={0.5}
                    value={earnedScore ?? ''}
                    placeholder="--"
                    title="直接輸入此學生整份功課總分（無需劃題目框亦可直接給分）"
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') onManualTotalScoreChange(null);
                      else {
                        const n = Number(raw);
                        if (Number.isFinite(n) && n >= 0) onManualTotalScoreChange(n);
                      }
                    }}
                    className="w-11 rounded-[5px] border border-[#C2D4E3] bg-white py-0.5 text-center text-xs font-bold text-[#1C1917] outline-none focus:border-[#537B9C]"
                  />
                  <span className="text-[11px] font-bold text-[#4A4D4A]">
                    {maxScore > 0 ? `/${maxScore}` : '分'}
                  </span>
                  {onOpenScoringFormula && (
                    <button
                      type="button"
                      onClick={onOpenScoringFormula}
                      title="開啟分項給分器為目前學生計分（亦可修改各分項滿分與比重）"
                      className={`ml-0.5 inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11px] font-bold transition ${
                        hasCustomScoringFormula
                          ? 'bg-[#537B9C] text-white hover:bg-[#446785]'
                          : 'border border-[#DCDCD5] bg-white text-[#355570] hover:border-[#537B9C] hover:bg-[#EBF2F7]'
                      }`}
                    >
                      <Calculator className="h-3 w-3" />
                      <span>分項</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          {/* 中：文件切換（多於 1 份文件時在 iPad 壓縮為下拉選單省位）+ 精簡換頁 + 總覽 + 加筆記頁 */}
          {gradingViewMode !== 'matrix' && (
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            {documents.length > 1 && (
              <>
                <select
                  aria-label="切換文件"
                  value={activeDocId ?? documents[0]?.id ?? ''}
                  onChange={(e) => onSelectDoc(e.target.value)}
                  className="h-7 max-w-[130px] shrink-0 truncate rounded-[7px] border border-[#C2D4E3] bg-[#EBF2F7] px-2 text-xs font-bold text-[#355570] outline-none xl:hidden"
                >
                  {documents.map((doc) => (
                    <option key={doc.id} value={doc.id} className="bg-white text-[#1C2430]">
                      {doc.title}
                    </option>
                  ))}
                </select>
                <div className="hidden items-center gap-1 xl:flex">
                  {documents.map((doc) => {
                    const active = doc.id === activeDocId;
                    return (
                      <button
                        key={doc.id}
                        type="button"
                        onClick={() => onSelectDoc(doc.id)}
                        className={`h-7 whitespace-nowrap rounded-[7px] px-2.5 text-xs font-bold transition ${
                          active
                            ? 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                            : 'border border-[#E4E3DD] bg-[#F4F3EF] text-[#383B38] hover:bg-[#EAE9E3]'
                        }`}
                      >
                        {doc.title}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            {pageCount > 0 && (
              <div className="ml-1 flex items-center gap-1">
                <button
                  type="button"
                  disabled={pageCount <= 1}
                  onClick={() => onStepPage(-1)}
                  className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-[#E4E3DD] bg-white text-[#383B38] hover:bg-[#F4F3EF] disabled:opacity-30"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-0.5 text-xs font-bold tabular-nums text-[#272A27]">
                  <span className="hidden lg:inline">第 </span>
                  {activePageIndex + 1}/{pageCount}
                  <span className="hidden lg:inline"> 頁</span>
                </span>
                <button
                  type="button"
                  disabled={pageCount <= 1}
                  onClick={() => onStepPage(1)}
                  className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-[#E4E3DD] bg-white text-[#383B38] hover:bg-[#F4F3EF] disabled:opacity-30"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onOpenPageGrid}
                  className="ml-0.5 inline-flex items-center gap-1 rounded-[7px] border border-[#DCDCD5] bg-white px-2 py-1 text-[11px] font-bold text-[#272A27] shadow-2xs hover:bg-[#F4F3EF]"
                >
                  <LayoutGrid className="h-3 w-3 text-[#4A4D4A]" />
                  總覽
                </button>
                {onAddStudentNotePage && gradingViewMode === 'single' && (
                  <div className="relative">
                    <button
                      type="button"
                      disabled={addingNotePage}
                      onClick={() => setShowNotePaperMenu((v) => !v)}
                      title="只為此學生新增一頁專屬筆記紙（其他學生不會看到），方便手寫補充講解"
                      className="inline-flex items-center gap-1 rounded-[7px] border border-[#C2D4E3] bg-[#F4F8FB] px-2 py-1 text-[11px] font-bold text-[#355570] shadow-2xs transition hover:bg-[#EBF2F7] disabled:opacity-50"
                    >
                      {addingNotePage ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <FilePlus2 className="h-3 w-3" />
                      )}
                      <span>加筆記頁</span>
                    </button>
                    {showNotePaperMenu && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setShowNotePaperMenu(false)}
                        />
                        <div className="absolute left-0 top-full z-40 mt-1.5 w-48 rounded-2xl border border-[#E6E5DF] bg-white p-1.5 shadow-xl">
                          <div className="px-2.5 py-1 text-[10px] font-bold text-[#8C7A6B]">
                            選擇筆記紙款式（僅此學生可見）
                          </div>
                          {(
                            [
                              { id: 'lined', label: '橫線單行紙', desc: '適合手寫文字講解與總評' },
                              { id: 'blank', label: '純白筆記頁', desc: '自由繪圖、腦圖或圈畫' },
                              { id: 'grid', label: '中文原稿格', desc: '示範段落改寫或範文' },
                            ] as const
                          ).map((opt) => (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setShowNotePaperMenu(false);
                                onAddStudentNotePage(opt.id);
                              }}
                              className="flex w-full flex-col rounded-xl px-2.5 py-2 text-left transition hover:bg-[#F4F8FB]"
                            >
                              <span className="text-xs font-bold text-[#1C1917]">{opt.label}</span>
                              <span className="text-[10px] text-[#7A7972]">{opt.desc}</span>
                            </button>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )}
                {hasCorrectionLayer && onToggleCorrectionLayer && gradingViewMode === 'single' && (
                  <button
                    type="button"
                    onClick={onToggleCorrectionLayer}
                    title="顯示或隱藏學生的綠色改正層"
                    className={`inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[7px] border px-2 text-[11px] font-bold shadow-2xs transition ${
                      showCorrectionLayer
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                        : 'border-[#DCDCD5] bg-white text-[#6E6259] hover:bg-[#F4F3EF]'
                    }`}
                  >
                    <span>{showCorrectionLayer ? '🟢 改正層' : '⚪ 隱藏改正'}</span>
                  </button>
                )}
              </div>
            )}
          </div>
          )}

          {/* 右上角：全班總覽時顯示課堂控制＋備課頁（綠）＋⚙️；批改模式時右上角永遠固定 ⚙️ */}
          <div className="ml-auto flex items-center gap-1.5">
            {gradingViewMode === 'matrix' && (
              <>
                {classroomControlNode}
                <button
                  type="button"
                  onClick={onToggleAnonymous}
                  title="一鍵隱藏全班學生姓名與學號（適合 AirPlay 課堂即時投屏講解）"
                  className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition active:scale-[0.99] ${
                    anonymousMode
                      ? 'border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                      : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:border-[#BDBDB4] hover:bg-[#F7F7F4]'
                  }`}
                >
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>{anonymousMode ? '匿名中' : '匿名'}</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleFullscreen}
                  title={isFullscreen ? '退出全螢幕模式' : '進入全螢幕批改模式'}
                  className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition active:scale-[0.99] ${
                    isFullscreen
                      ? 'border-[#B55647] bg-[#B55647] text-white hover:bg-[#9E493B]'
                      : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:border-[#BDBDB4] hover:bg-[#F7F7F4]'
                  }`}
                >
                  {isFullscreen ? (
                    <Minimize2 className="h-3.5 w-3.5" />
                  ) : (
                    <Maximize2 className="h-3.5 w-3.5 text-[#383B38]" />
                  )}
                  <span>{isFullscreen ? '退出全螢幕' : '全螢幕'}</span>
                </button>
                <span className="mx-0.5 hidden h-5 w-px bg-[#E6E5DF] sm:inline-block" aria-hidden="true" />
                <button
                  type="button"
                  onClick={onSwitchToPrep}
                  className="rounded-[8px] bg-[#6E8F7B] px-2.5 py-1.5 text-xs font-bold text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition hover:bg-[#5B7A67] active:scale-[0.99]"
                >
                  備課頁
                </button>
              </>
            )}
            <UiFontScalePicker variant="compact" />
          </div>
      </div>

      {/* 第 2 行（批改模式專用，嚴格單行橫向捲動絕不折成三四行，保留最大 iPad 書寫空間） */}
      {gradingViewMode !== 'matrix' && (
        <div className="flex flex-nowrap items-center justify-between gap-2 overflow-x-auto border-t border-[#F0EFEA] px-2.5 py-1 sm:px-4">
          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            {onChangeGradingViewMode && (
              <div className="flex shrink-0 items-center rounded-lg border border-[#E6E5DF] bg-[#F3F2EE] p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: 'matrix', label: '全班總覽' },
                    { id: 'single', label: '單人批改' },
                    { id: 'by_page', label: '全班逐頁' },
                    { id: 'by_question', label: '全班逐題' },
                  ] as const
                ).map((item) => {
                  const active = gradingViewMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onChangeGradingViewMode(item.id)}
                      className={`whitespace-nowrap rounded-md px-2 py-0.5 transition ${
                        active
                          ? 'bg-white text-[#1C1917] shadow-2xs'
                          : 'text-[#6E6259] hover:bg-white/60 hover:text-[#1C1917]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </div>
            )}

            {onChangePageViewMode && pageCount > 1 && (
              <PageViewModeToggle
                mode={pageViewMode}
                onChange={onChangePageViewMode}
                compact
              />
            )}

            {onToggleSplitMarking && (
              <button
                type="button"
                onClick={onToggleSplitMarking}
                title="左右欄長駐評分準則面板（換學生／換頁不關閉）"
                className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition active:scale-[0.99] ${
                  isSplitMarkingOpen
                    ? 'border-[#6C7278] bg-[#6C7278] text-white'
                    : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:border-[#BDBDB4] hover:bg-[#F7F7F4]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">
                  {isSplitMarkingOpen ? '左右欄中' : '左右欄'}
                </span>
              </button>
            )}

            {documents.length >= 2 && onToggleSplitDoc && (
              <button
                type="button"
                onClick={onToggleSplitDoc}
                title="同時並排開啟兩份文件批改（例如左邊看學生作文、右邊即時圈評分量表；學生端與匯出 PDF 兩份皆完整顯示）"
                className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition active:scale-[0.99] ${
                  isSplitDocOpen
                    ? 'border-[#537B9C] bg-[#537B9C] text-white'
                    : 'border-[#C2D4E3] bg-[#EBF2F7] text-[#355570] hover:bg-[#DFEAF2]'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                <span>{isSplitDocOpen ? '雙文件中' : '雙文件並排'}</span>
              </button>
            )}

            <span className="mx-0.5 hidden h-5 w-px bg-[#E6E5DF] sm:inline-block" aria-hidden="true" />

            {classroomControlNode}

            <button
              type="button"
              onClick={onToggleAnonymous}
              title="一鍵隱藏全班學生姓名與學號（適合 AirPlay 課堂即時投屏講解）"
              className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition active:scale-[0.99] ${
                anonymousMode
                  ? 'border-[#6C7278] bg-[#6C7278] text-white'
                  : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:border-[#BDBDB4] hover:bg-[#F7F7F4]'
              }`}
            >
              <EyeOff className="h-3.5 w-3.5" />
              <span>{anonymousMode ? '匿名中' : '匿名'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleFullscreen}
              title={isFullscreen ? '退出全螢幕模式' : '進入全螢幕批改模式'}
              className={`inline-flex items-center gap-1 rounded-[8px] border px-2.5 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition active:scale-[0.99] ${
                isFullscreen
                  ? 'border-[#B55647] bg-[#B55647] text-white hover:bg-[#9E493B]'
                  : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:border-[#BDBDB4] hover:bg-[#F7F7F4]'
              }`}
            >
              {isFullscreen ? (
                <Minimize2 className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5 text-[#383B38]" />
              )}
              <span>{isFullscreen ? '退出全螢幕' : '全螢幕'}</span>
            </button>
          </div>

          {/* 置右：匯出 PDF ＋ 備課頁（鼠尾綠） */}
          <div className="ml-auto flex shrink-0 flex-nowrap items-center gap-1.5">
            {onOpenExportPdf && (
              <button
                type="button"
                onClick={onOpenExportPdf}
                title="匯出此學生高清已批改 PDF（多選項）"
                className="inline-flex h-7 shrink-0 items-center gap-1 whitespace-nowrap rounded-[7px] border border-[#DCDCD5] bg-white px-2 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
              >
                <Download className="h-3.5 w-3.5 text-[#4A4D4A]" />
                <span>匯出</span>
              </button>
            )}

            <button
              type="button"
              onClick={onSwitchToPrep}
              className="rounded-[8px] bg-[#6E8F7B] px-2.5 py-1.5 text-xs font-bold text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition hover:bg-[#5B7A67] active:scale-[0.99]"
            >
              備課頁
            </button>
          </div>
        </div>
      )}
    </header>
  );
}

export interface WorksheetPaneOverlaysProps {
  students: StudentDoc[];
  activeStudent: StudentDoc | null;
  earnedScore: number | null;
  maxScore: number;
  anonymousMode: boolean;
  documents?: LessonDocument[];
  activeDocId?: string | null;
  onSelectDoc?: (docId: string) => void;
  activePageIndex: number;
  pageCount: number;
  /** 單人批改模式左下角快速跳題（上一題／下一題） */
  activeQuestionLabel?: string | null;
  activeQuestionIndex?: number;
  questionCount?: number;
  allQuestions?: Array<{ id: string; label: string; maxScore: number; earnedScore: number | null }>;
  onSelectQuestion?: (zoneId: string) => void;
  onSelectPageIndex?: (pageIndex: number) => void;
  onStepQuestion?: (delta: -1 | 1) => void;
  isFullscreen: boolean;
  onSelectStudent: (studentId: string) => void;
  onStepStudent: (delta: -1 | 1) => void;
  onStepPage: (delta: -1 | 1) => void;
  onToggleFullscreen: () => void;
}

/**
 * 專屬於「工作紙欄位內部」的浮動控制件（全螢幕狀態膠囊 ＋ 左右換人箭咀 ＋ 浮動換頁掣）：
 * - 短按左右學生掣：切換上／下一位學生
 * - 長按（或右鍵）左右學生掣：即刻彈出全班學生列表，一撳直達任何一位學生
 */
export function WorksheetPaneOverlays({
  students,
  activeStudent,
  anonymousMode,
  activePageIndex,
  pageCount,
  activeQuestionLabel = null,
  activeQuestionIndex = 0,
  questionCount = 0,
  allQuestions = [],
  onSelectQuestion,
  onSelectPageIndex,
  onStepQuestion,
  onSelectStudent,
  onStepStudent,
  onStepPage,
}: WorksheetPaneOverlaysProps) {
  const [pickerSide, setPickerSide] = useState<'left' | 'right' | null>(null);
  const [showJumpMenu, setShowJumpMenu] = useState(false);
  const leftStuBtnRef = useRef<HTMLButtonElement>(null);
  const rightStuBtnRef = useRef<HTMLButtonElement>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const longPressedRef = useRef(false);
  const pressingSideRef = useRef<'left' | 'right' | null>(null);

  // 徹底防止 iPad Safari 長按左右浮動學生名字時彈出 Copy / 選字反白選單（必須使用 non-passive 原生 touchstart）
  useEffect(() => {
    const nodes = [leftStuBtnRef.current, rightStuBtnRef.current].filter(
      (el): el is HTMLButtonElement => Boolean(el),
    );
    const blockTouchCallout = (e: TouchEvent) => {
      e.preventDefault();
    };
    nodes.forEach((node) => {
      node.addEventListener('touchstart', blockTouchCallout, { passive: false });
    });
    return () => {
      nodes.forEach((node) => {
        node.removeEventListener('touchstart', blockTouchCallout);
      });
    };
  }, [students.length]);

  const clearLongPress = () => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleStudentBtnPointerDown = (e: React.PointerEvent, side: 'left' | 'right') => {
    e.preventDefault();
    clearLongPress();
    longPressedRef.current = false;
    pressingSideRef.current = side;
    longPressTimerRef.current = window.setTimeout(() => {
      longPressedRef.current = true;
      pressingSideRef.current = null;
      setPickerSide(side);
    }, 400);
  };

  const handleStudentBtnPointerUp = (delta: -1 | 1, side: 'left' | 'right') => {
    clearLongPress();
    if (longPressedRef.current) {
      longPressedRef.current = false;
      pressingSideRef.current = null;
      return;
    }
    if (pressingSideRef.current === side) {
      pressingSideRef.current = null;
      onStepStudent(delta);
    }
  };

  const handleStudentBtnCancel = () => {
    clearLongPress();
    pressingSideRef.current = null;
  };

  // 長按「上一題／下一題」或「上一頁／下一頁」連續快速換頁／換題（永遠呼叫最新一輪 render 的 callback，避免閉包停在舊頁）
  const latestStepPageRef = useRef(onStepPage);
  latestStepPageRef.current = onStepPage;
  const latestStepQuestionRef = useRef(onStepQuestion);
  latestStepQuestionRef.current = onStepQuestion;

  const holdDelayRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);
  const holdModeRef = useRef<{ kind: 'page' | 'question'; delta: -1 | 1 } | null>(null);
  const suppressNextClickRef = useRef(false);
  const [holdingDir, setHoldingDir] = useState<'prev' | 'next' | null>(null);

  const runStep = (kind: 'page' | 'question', delta: -1 | 1) => {
    if (kind === 'question') {
      latestStepQuestionRef.current?.(delta);
    } else {
      latestStepPageRef.current(delta);
    }
  };

  const stopHoldRepeat = () => {
    if (holdDelayRef.current !== null) {
      window.clearTimeout(holdDelayRef.current);
      holdDelayRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
    holdModeRef.current = null;
    setHoldingDir(null);
  };

  useEffect(() => {
    const onRelease = () => {
      if (!holdModeRef.current) return;
      stopHoldRepeat();
    };
    window.addEventListener('pointerup', onRelease);
    window.addEventListener('pointercancel', onRelease);
    window.addEventListener('mouseup', onRelease);
    window.addEventListener('touchend', onRelease);
    window.addEventListener('blur', onRelease);
    return () => {
      window.removeEventListener('pointerup', onRelease);
      window.removeEventListener('pointercancel', onRelease);
      window.removeEventListener('mouseup', onRelease);
      window.removeEventListener('touchend', onRelease);
      window.removeEventListener('blur', onRelease);
      stopHoldRepeat();
    };
  }, []);

  const startHoldRepeat = (kind: 'page' | 'question', delta: -1 | 1) => {
    stopHoldRepeat();
    holdModeRef.current = { kind, delta };
    suppressNextClickRef.current = false;
    setHoldingDir(delta < 0 ? 'prev' : 'next');
    holdDelayRef.current = window.setTimeout(() => {
      suppressNextClickRef.current = true;
      const mode = holdModeRef.current;
      if (mode) runStep(mode.kind, mode.delta);
      holdIntervalRef.current = window.setInterval(() => {
        const cur = holdModeRef.current;
        if (cur) runStep(cur.kind, cur.delta);
      }, 150);
    }, 260);
  };

  const handleStepClick = (kind: 'page' | 'question', delta: -1 | 1) => {
    stopHoldRepeat();
    if (suppressNextClickRef.current) {
      suppressNextClickRef.current = false;
      return;
    }
    runStep(kind, delta);
  };

  const currentIdx = Math.max(0, students.findIndex((s) => s.id === activeStudent?.id));
  const prevStu =
    students.length > 1 ? students[(currentIdx - 1 + students.length) % students.length] : null;
  const nextStu =
    students.length > 1 ? students[(currentIdx + 1) % students.length] : null;

  return (
    <>
      {/* 全螢幕模式已完整保留頂欄所有按鈕與明顯「退出全螢幕」掣，不再於畫布頂部覆蓋模糊浮條 */}

      {/* 快速跳題／跳頁膠囊（iPad 放左上角與右上角縮放膠囊左右對稱，徹底避開底部工具箱與選色條；寬屏貼底右下角） */}
      {questionCount > 0 && onStepQuestion ? (
        <div className="no-touch-select absolute top-2.5 left-2.5 z-35 flex items-center gap-0.5 rounded-full border border-[#E6E5DF] bg-white/92 px-1 py-0.5 text-[11px] font-bold text-[#2F3330] shadow-md backdrop-blur-md xl:top-auto xl:right-2.5 xl:bottom-2.5 xl:left-auto">
          <button
            type="button"
            disabled={questionCount <= 1}
            onClick={() => handleStepClick('question', -1)}
            onPointerDown={() => startHoldRepeat('question', -1)}
            onContextMenu={(e) => e.preventDefault()}
            title="上一題（長按連跳）"
            aria-label="上一題"
            className={`no-touch-select inline-flex h-6 w-6 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-30 ${
              holdingDir === 'prev' ? 'bg-[#CE8461] text-white' : 'hover:bg-[#EFE8DB]'
            }`}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setShowJumpMenu((v) => !v)}
            title="點擊快速跳至任何題目"
            className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums transition ${
              showJumpMenu
                ? 'bg-[#CE8461] text-white'
                : 'text-[#B55647] hover:bg-[#EFE8DB]'
            }`}
          >
            {activeQuestionLabel ?? `Q${activeQuestionIndex + 1}`}
            <span className={`ml-1 font-semibold ${showJumpMenu ? 'text-white/85' : 'text-[#8C7A6B]'}`}>
              {activeQuestionIndex + 1}/{questionCount}
            </span>
          </button>
          <button
            type="button"
            disabled={questionCount <= 1}
            onClick={() => handleStepClick('question', 1)}
            onPointerDown={() => startHoldRepeat('question', 1)}
            onContextMenu={(e) => e.preventDefault()}
            title="下一題（長按連跳）"
            aria-label="下一題"
            className={`no-touch-select inline-flex h-6 w-6 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-30 ${
              holdingDir === 'next' ? 'bg-[#CE8461] text-white' : 'hover:bg-[#EFE8DB]'
            }`}
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        pageCount > 1 && (
          <div className="no-touch-select absolute top-2.5 left-2.5 z-35 flex items-center gap-0.5 rounded-full border border-[#E6E5DF] bg-white/92 px-1 py-0.5 text-[11px] font-bold text-[#2F3330] shadow-md backdrop-blur-md xl:top-auto xl:right-2.5 xl:bottom-2.5 xl:left-auto">
            <button
              type="button"
              disabled={pageCount <= 1}
              onClick={() => handleStepClick('page', -1)}
              onPointerDown={() => startHoldRepeat('page', -1)}
              onContextMenu={(e) => e.preventDefault()}
              title="上一頁（長按連翻）"
              aria-label="上一頁"
              className={`no-touch-select inline-flex h-6 w-6 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-30 ${
                holdingDir === 'prev' ? 'bg-[#CE8461] text-white' : 'hover:bg-[#EFE8DB]'
              }`}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setShowJumpMenu((v) => !v)}
              title="點擊快速跳至任何頁碼"
              className={`rounded-full px-1.5 py-0.5 text-[11px] font-extrabold tabular-nums transition ${
                showJumpMenu
                  ? 'bg-[#CE8461] text-white'
                  : 'text-[#2F3330] hover:bg-[#EFE8DB]'
              }`}
            >
              {activePageIndex + 1}/{pageCount}
            </button>
            <button
              type="button"
              disabled={pageCount <= 1}
              onClick={() => handleStepClick('page', 1)}
              onPointerDown={() => startHoldRepeat('page', 1)}
              onContextMenu={(e) => e.preventDefault()}
              title="下一頁（長按連翻）"
              aria-label="下一頁"
              className={`no-touch-select inline-flex h-6 w-6 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-30 ${
                holdingDir === 'next' ? 'bg-[#CE8461] text-white' : 'hover:bg-[#EFE8DB]'
              }`}
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )
      )}

      {prevStu && nextStu && (
        <>
          <button
            ref={leftStuBtnRef}
            type="button"
            draggable={false}
            onPointerDown={(e) => handleStudentBtnPointerDown(e, 'left')}
            onPointerUp={() => handleStudentBtnPointerUp(-1, 'left')}
            onPointerLeave={handleStudentBtnCancel}
            onPointerCancel={handleStudentBtnCancel}
            onContextMenu={(e) => {
              e.preventDefault();
              handleStudentBtnCancel();
              setPickerSide('left');
            }}
            title={`短按：上一位（${prevStu.studentNo ?? ''} ${prevStu.displayName}）｜長按開啟全班名單`}
            aria-label={`上一位學生：${anonymousMode ? '匿名學生' : prevStu.displayName}`}
            className="no-touch-select absolute top-1/2 left-0 z-35 flex h-16 w-8 -translate-y-1/2 items-center justify-center rounded-r-2xl border border-l-0 border-[#D5CFC4] bg-white/92 text-[#1C1917] shadow-md backdrop-blur-sm transition hover:w-9 hover:bg-white active:scale-95"
          >
            <ChevronLeft className="pointer-events-none h-5 w-5" />
          </button>
          <button
            ref={rightStuBtnRef}
            type="button"
            draggable={false}
            onPointerDown={(e) => handleStudentBtnPointerDown(e, 'right')}
            onPointerUp={() => handleStudentBtnPointerUp(1, 'right')}
            onPointerLeave={handleStudentBtnCancel}
            onPointerCancel={handleStudentBtnCancel}
            onContextMenu={(e) => {
              e.preventDefault();
              handleStudentBtnCancel();
              setPickerSide('right');
            }}
            title={`短按：下一位（${nextStu.studentNo ?? ''} ${nextStu.displayName}）｜長按開啟全班名單`}
            aria-label={`下一位學生：${anonymousMode ? '匿名學生' : nextStu.displayName}`}
            className="no-touch-select absolute top-1/2 right-0 z-35 flex h-16 w-8 -translate-y-1/2 items-center justify-center rounded-l-2xl border border-r-0 border-[#D5CFC4] bg-white/92 text-[#1C1917] shadow-md backdrop-blur-sm transition hover:w-9 hover:bg-white active:scale-95"
          >
            <ChevronRight className="pointer-events-none h-5 w-5" />
          </button>
        </>
      )}

      {/* 點擊中間 Q3 3/3 或頁碼彈出：快速跳題／跳頁選單 */}
      {showJumpMenu && (
        <div
          className="absolute inset-0 z-34"
          onClick={() => setShowJumpMenu(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute top-12 left-2.5 z-36 flex max-h-72 w-56 flex-col overflow-hidden rounded-2xl border border-[#E7DFD1] bg-white/98 shadow-2xl xl:top-auto xl:right-3 xl:bottom-14 xl:left-auto"
          >
            <div className="flex items-center justify-between border-b border-[#EFE8DB] bg-[#FAF6EE] px-3.5 py-2">
              <span className="text-xs font-extrabold text-[#1C1917]">
                {questionCount > 0 ? `快速跳題（共 ${questionCount} 題）` : `快速跳頁（共 ${pageCount} 頁）`}
              </span>
              <button
                type="button"
                onClick={() => setShowJumpMenu(false)}
                className="rounded-lg p-1 text-[#8C7A6B] hover:bg-[#EFE8DB] hover:text-[#1C1917]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-1.5">
              {questionCount > 0 && allQuestions.length > 0
                ? allQuestions.map((q, idx) => {
                    const isCurrent = idx === activeQuestionIndex;
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          onSelectQuestion?.(q.id);
                          setShowJumpMenu(false);
                        }}
                        className={`mb-1 flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-bold transition last:mb-0 ${
                          isCurrent
                            ? 'bg-[#EBF2F7] text-[#355570]'
                            : 'text-[#1C1917] hover:bg-[#FAF6EE]'
                        }`}
                      >
                        <span className="truncate">{q.label}</span>
                        <span
                          className={`ml-2 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                            isCurrent
                              ? 'bg-white/20 text-white'
                              : q.earnedScore !== null
                                ? 'bg-[#EDF3EF] text-[#4A6B57]'
                                : 'bg-[#F6F2EA] text-[#8C7A6B]'
                          }`}
                        >
                          {q.earnedScore !== null ? `${q.earnedScore}/${q.maxScore}` : `滿分 ${q.maxScore}`}
                        </span>
                      </button>
                    );
                  })
                : Array.from({ length: pageCount }, (_, idx) => {
                    const isCurrent = idx === activePageIndex;
                    return (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => {
                          onSelectPageIndex?.(idx);
                          setShowJumpMenu(false);
                        }}
                        className={`mb-1 flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-bold transition last:mb-0 ${
                          isCurrent
                            ? 'bg-[#EBF2F7] text-[#355570]'
                            : 'text-[#1C1917] hover:bg-[#FAF6EE]'
                        }`}
                      >
                        <span>第 {idx + 1} 頁</span>
                        {isCurrent && <span className="text-[10px] opacity-80">目前</span>}
                      </button>
                    );
                  })}
            </div>
          </div>
        </div>
      )}

      {/* 長按左右學生名字彈出：全班學生快速跳轉名單 */}
      {pickerSide && (
        <div
          className="absolute inset-0 z-35 bg-[#1C2430]/20 backdrop-blur-[1px]"
          onClick={() => setPickerSide(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`absolute top-1/2 flex max-h-[70%] w-60 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white/98 shadow-2xl ${
              pickerSide === 'left' ? 'left-3' : 'right-3'
            }`}
          >
            <div className="flex items-center justify-between border-b border-slate-100 bg-[#FCF9F1] px-3.5 py-2.5">
              <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#383B38]">
                <Users className="h-3.5 w-3.5" />
                全班學生（{students.length} 人）
              </span>
              <button
                type="button"
                onClick={() => setPickerSide(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-2">
              {students.map((stu, idx) => {
                const isCurrent = stu.id === activeStudent?.id;
                return (
                  <button
                    key={stu.id}
                    type="button"
                    onClick={() => {
                      onSelectStudent(stu.id);
                      setPickerSide(null);
                    }}
                    className={`mb-1 flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs font-bold transition last:mb-0 ${
                      isCurrent
                        ? 'bg-[#6C7278] text-white shadow-xs'
                        : 'text-[#1C2430] hover:bg-[#F2F3F0]'
                    }`}
                  >
                    <span className="truncate">
                      {anonymousMode
                        ? `匿名學生 #${idx + 1}`
                        : `${stu.studentNo ? `${stu.studentNo} ` : ''}${stu.displayName}`}
                    </span>
                    {stu.needHelp && (
                      <span
                        className={`ml-1.5 shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                          isCurrent
                            ? 'bg-amber-400 text-[#1C2430]'
                            : 'bg-[#FEF6E7] text-[#9A5B13]'
                        }`}
                      >
                        求助
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
