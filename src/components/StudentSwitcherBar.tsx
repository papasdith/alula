import { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  EyeOff,
  Hand,
  LayoutGrid,
  Maximize2,
  Minimize2,
  Users,
  X,
} from 'lucide-react';
import {
  formatCleanStudentLabel,
  formatScoreBadge,
  type LessonDocument,
  type StudentDoc,
} from '@/core';
import { UiFontScalePicker } from './UiFontScalePicker';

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
  onBack: () => void;
  onSwitchToPrep: () => void;
  onSelectStudent: (studentId: string) => void;
  onManualTotalScoreChange: (score: number | null) => void;
  onToggleAnonymous: () => void;
  onClearHand: () => void;
  onSelectDoc: (docId: string) => void;
  onStepPage: (delta: -1 | 1) => void;
  onOpenPageGrid: () => void;
  onOpenExportPdf?: () => void;
  onOpenScoringFormula?: () => void;
  hasCustomScoringFormula?: boolean;
  classroomControlNode?: React.ReactNode;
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
  onBack,
  onSwitchToPrep,
  onSelectStudent,
  onManualTotalScoreChange,
  onToggleAnonymous,
  onClearHand,
  onSelectDoc,
  onStepPage,
  onOpenPageGrid,
  onOpenExportPdf,
  onOpenScoringFormula,
  hasCustomScoringFormula = false,
  classroomControlNode,
  onToggleFullscreen,
}: StudentSwitcherBarProps) {
  if (isFullscreen) {
    // 全螢幕狀態列改由 GradingPage 放進「工作紙欄內」渲染（見 WorksheetFullscreenOverlay），絕不遮擋左右並排評分欄
    return null;
  }

  return (
    <header className="safe-top sticky top-0 z-25 border-b border-[#E6E5DF] bg-white/95 shadow-2xs backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5">
          {/* 左：返回 + 學生選擇 + 求助 + 直接輸入數字分數 */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              總表
            </button>

            {gradingViewMode !== 'matrix' && (
              <>
                <select
                  aria-label={anonymousMode ? '匿名選擇學生' : '選擇學生'}
                  value={activeStudent?.id ?? ''}
                  onChange={(e) => onSelectStudent(e.target.value)}
                  className="rounded-[8px] border border-[#C2D4E3] bg-[#EBF2F7] px-3 py-1.5 text-xs font-bold text-[#355570] outline-none sm:text-sm"
                >
                  {students.map((stu, idx) => (
                    <option key={stu.id} value={stu.id} className="bg-white text-[#1C2430]">
                      {anonymousMode
                        ? `匿名學生 #${idx + 1}`
                        : `${formatCleanStudentLabel(stu)}${stu.needHelp ? ' ✋求助中' : ''}`}
                    </option>
                  ))}
                </select>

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

                {/* 直接輸入數字總分（簡潔中性底色，減少頂欄色彩雜訊） */}
                <div className="flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-[#F8F9F7] px-2 py-1">
                  <span className="text-[11px] font-bold text-[#4A4D4A]">分數</span>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    step={0.5}
                    value={earnedScore ?? ''}
                    placeholder="--"
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') onManualTotalScoreChange(null);
                      else {
                        const n = Number(raw);
                        if (Number.isFinite(n) && n >= 0) onManualTotalScoreChange(n);
                      }
                    }}
                    className="w-12 rounded-[6px] border border-[#DCDCD5] bg-white py-0.5 text-center text-xs font-bold text-[#1C1917] outline-none focus:border-[#537B9C]"
                  />
                  {maxScore > 0 && <span className="text-[11px] font-bold text-[#4A4D4A]">/ {maxScore}</span>}
                  {onOpenScoringFormula && (
                    <button
                      type="button"
                      onClick={onOpenScoringFormula}
                      title="開啟分項給分器為目前學生計分（全班計分規則請於備課頁設定）"
                      className={`ml-0.5 rounded-[5px] p-1 transition ${
                        hasCustomScoringFormula
                          ? 'bg-[#EBF2F7] text-[#355570]'
                          : 'text-[#4A4D4A] hover:bg-white'
                      }`}
                    >
                      <Calculator className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </>
            )}
          </div>

          {/* 中：文件切換（僅多於 1 份文件時顯示）+ 精簡換頁 + 總覽（非全班總覽矩陣時顯示） */}
          {gradingViewMode !== 'matrix' && (
          <div className="flex flex-wrap items-center gap-1.5">
            {documents.length > 1 && documents.map((doc) => {
              const active = doc.id === activeDocId;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onSelectDoc(doc.id)}
                  className={`rounded-[8px] px-2.5 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                      : 'border border-[#E4E3DD] bg-[#F4F3EF] text-[#383B38] hover:bg-[#EAE9E3]'
                  }`}
                >
                  {doc.title}
                </button>
              );
            })}
            {pageCount > 0 && (
              <div className="ml-1 flex items-center gap-1">
                <button
                  type="button"
                  disabled={activePageIndex <= 0}
                  onClick={() => onStepPage(-1)}
                  className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-[#E4E3DD] bg-white text-[#383B38] hover:bg-[#F4F3EF] disabled:opacity-30"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-1 text-xs font-bold tabular-nums text-[#272A27]">
                  第 {activePageIndex + 1}/{pageCount} 頁
                </span>
                <button
                  type="button"
                  disabled={activePageIndex >= pageCount - 1}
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
                  title="進入全螢幕批改模式"
                  className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
                >
                  <Maximize2 className="h-3.5 w-3.5 text-[#383B38]" />
                  <span className="hidden sm:inline">全螢幕</span>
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

      {/* 第 2 行（批改模式專用）：左＝批改檢視＋課堂控制；右＝匯出 PDF＋備課頁（綠） */}
      {gradingViewMode !== 'matrix' && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F0EFEA] px-3 py-1.5 sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {onChangeGradingViewMode && (
              <div className="flex items-center rounded-xl border border-[#E6E5DF] bg-[#F3F2EE] p-0.5 text-[11px] font-bold">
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
                      className={`rounded-lg px-2 py-1 transition ${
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
              title="進入全螢幕批改模式"
              className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
            >
              <Maximize2 className="h-3.5 w-3.5 text-[#383B38]" />
              <span className="hidden sm:inline">全螢幕</span>
            </button>
          </div>

          {/* 置右：匯出 PDF ＋ 備課頁（鼠尾綠） */}
          <div className="ml-auto flex items-center gap-1.5">
            {onOpenExportPdf && (
              <button
                type="button"
                onClick={onOpenExportPdf}
                title="匯出此學生高清已批改 PDF（多選項）"
                className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
              >
                <Download className="h-3.5 w-3.5 text-[#4A4D4A]" />
                <span className="hidden sm:inline">匯出 PDF</span>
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
  earnedScore,
  maxScore,
  anonymousMode,
  documents = [],
  activeDocId = null,
  onSelectDoc,
  activePageIndex,
  pageCount,
  activeQuestionLabel = null,
  activeQuestionIndex = 0,
  questionCount = 0,
  allQuestions = [],
  onSelectQuestion,
  onSelectPageIndex,
  onStepQuestion,
  isFullscreen,
  onSelectStudent,
  onStepStudent,
  onStepPage,
  onToggleFullscreen,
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

  const badge = formatScoreBadge(earnedScore, maxScore);
  const currentIdx = Math.max(0, students.findIndex((s) => s.id === activeStudent?.id));
  const prevStu =
    students.length > 1 ? students[(currentIdx - 1 + students.length) % students.length] : null;
  const nextStu =
    students.length > 1 ? students[(currentIdx + 1) % students.length] : null;

  return (
    <>
      {isFullscreen && (
        <div className="safe-top-offset absolute right-3 z-30 flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/95 px-3 py-1.5 text-xs font-bold text-[#383B38] shadow-xl backdrop-blur-xl">
          <span>
            {anonymousMode
              ? '匿名學生'
              : `${activeStudent?.studentNo ?? ''} ${activeStudent?.displayName ?? ''}`}
          </span>
          {badge.hasScore && (
            <span className="rounded-full bg-[#EDF3EF] px-2 py-0.5 text-[11px] text-[#4A6B57]">
              {badge.text}
            </span>
          )}
          {documents.length > 1 && onSelectDoc && (
            <>
              <div className="mx-0.5 h-3.5 w-px bg-slate-200" />
              <select
                aria-label="切換文件"
                value={activeDocId ?? ''}
                onChange={(e) => onSelectDoc(e.target.value)}
                className="max-w-36 truncate rounded-full border border-slate-200 bg-[#F2F2F7] px-2 py-0.5 text-[11px] font-bold text-[#383B38] outline-none"
              >
                {documents.map((doc) => (
                  <option key={doc.id} value={doc.id}>
                    {doc.title}
                  </option>
                ))}
              </select>
            </>
          )}
          {pageCount > 1 && (
            <>
              <div className="mx-0.5 h-3.5 w-px bg-slate-200" />
              <button
                type="button"
                disabled={activePageIndex <= 0}
                onClick={() => onStepPage(-1)}
                className="rounded-full p-0.5 hover:bg-slate-100 disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="tabular-nums">
                {activePageIndex + 1}/{pageCount}
              </span>
              <button
                type="button"
                disabled={activePageIndex >= pageCount - 1}
                onClick={() => onStepPage(1)}
                className="rounded-full p-0.5 hover:bg-slate-100 disabled:opacity-30"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onToggleFullscreen}
            className="ml-1 inline-flex items-center gap-1 rounded-full bg-[#6C7278] px-2.5 py-1 text-[11px] text-white hover:bg-[#5B6167]"
          >
            <Minimize2 className="h-3 w-3" />
            退出全螢幕
          </button>
        </div>
      )}

      {/* 右下角浮動快速導覽膠囊（與左下角 100% 縮放對調，右手拇指順手；長按「上一／下一」可連續快速換頁／換題） */}
      {questionCount > 0 && onStepQuestion ? (
        <div className="no-touch-select absolute right-3 bottom-24 z-35 flex items-center gap-0.5 rounded-full border border-[#E7DFD1] bg-[#FAF6EE]/95 px-1.5 py-1 text-xs font-bold text-[#1C1917] shadow-lg backdrop-blur-xl sm:bottom-20">
          <button
            type="button"
            disabled={questionCount <= 1}
            onClick={() => handleStepClick('question', -1)}
            onPointerDown={() => startHoldRepeat('question', -1)}
            onContextMenu={(e) => e.preventDefault()}
            title="短按：上一題｜長按：快速連續切換"
            className={`no-touch-select inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-bold transition active:scale-95 disabled:opacity-30 ${
              holdingDir === 'prev' ? 'bg-[#CE8461] text-white' : 'hover:bg-[#EFE8DB]'
            }`}
          >
            <ChevronLeft className="h-3.5 w-3.5" />
            上一題
          </button>
          <button
            type="button"
            onClick={() => setShowJumpMenu((v) => !v)}
            title="點擊快速跳至任何題目"
            className={`rounded-full px-2 py-1 text-[11px] font-extrabold tabular-nums transition ${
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
            title="短按：下一題｜長按：快速連續切換"
            className={`no-touch-select inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-bold transition active:scale-95 disabled:opacity-30 ${
              holdingDir === 'next' ? 'bg-[#CE8461] text-white' : 'hover:bg-[#EFE8DB]'
            }`}
          >
            下一題
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        pageCount > 1 && (
          <div className="no-touch-select absolute right-3 bottom-24 z-35 flex items-center gap-0.5 rounded-full border border-[#E7DFD1] bg-[#FAF6EE]/95 px-1.5 py-1 text-xs font-bold text-[#1C1917] shadow-lg backdrop-blur-xl sm:bottom-20">
            <button
              type="button"
              disabled={activePageIndex <= 0}
              onClick={() => handleStepClick('page', -1)}
              onPointerDown={() => startHoldRepeat('page', -1)}
              onContextMenu={(e) => e.preventDefault()}
              title="短按：上一頁｜長按：快速連續翻頁"
              className={`no-touch-select inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-bold transition active:scale-95 disabled:opacity-30 ${
                holdingDir === 'prev' ? 'bg-[#CE8461] text-white' : 'hover:bg-[#EFE8DB]'
              }`}
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              上一頁
            </button>
            <button
              type="button"
              onClick={() => setShowJumpMenu((v) => !v)}
              title="點擊快速跳至任何頁碼"
              className={`rounded-full px-2 py-1 text-[11px] font-extrabold tabular-nums transition ${
                showJumpMenu
                  ? 'bg-[#CE8461] text-white'
                  : 'text-[#1C1917] hover:bg-[#EFE8DB]'
              }`}
            >
              {activePageIndex + 1}/{pageCount}
            </button>
            <button
              type="button"
              disabled={activePageIndex >= pageCount - 1}
              onClick={() => handleStepClick('page', 1)}
              onPointerDown={() => startHoldRepeat('page', 1)}
              onContextMenu={(e) => e.preventDefault()}
              title="短按：下一頁｜長按：快速連續翻頁"
              className={`no-touch-select inline-flex items-center gap-0.5 rounded-full px-2 py-1 text-[11px] font-bold transition active:scale-95 disabled:opacity-30 ${
                holdingDir === 'next' ? 'bg-[#CE8461] text-white' : 'hover:bg-[#EFE8DB]'
              }`}
            >
              下一頁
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
            className="no-touch-select absolute top-1/2 left-2 z-25 flex -translate-y-1/2 flex-col items-center gap-0.5 rounded-2xl border border-slate-200/80 bg-white/86 px-2 py-3 text-[#383B38] shadow-lg backdrop-blur-xl transition hover:bg-white active:scale-95 sm:left-3 sm:px-2.5"
          >
            <ChevronLeft className="pointer-events-none h-5 w-5" />
            <span className="no-touch-select pointer-events-none max-w-12 truncate text-[10px] font-bold">
              {anonymousMode ? '上一位' : prevStu.displayName}
            </span>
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
            className="no-touch-select absolute top-1/2 right-2 z-25 flex -translate-y-1/2 flex-col items-center gap-0.5 rounded-2xl border border-slate-200/80 bg-white/86 px-2 py-3 text-[#383B38] shadow-lg backdrop-blur-xl transition hover:bg-white active:scale-95 sm:right-3 sm:px-2.5"
          >
            <ChevronRight className="pointer-events-none h-5 w-5" />
            <span className="no-touch-select pointer-events-none max-w-12 truncate text-[10px] font-bold">
              {anonymousMode ? '下一位' : nextStu.displayName}
            </span>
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
            className="absolute right-3 bottom-36 z-36 flex max-h-72 w-56 flex-col overflow-hidden rounded-2xl border border-[#E7DFD1] bg-white/98 shadow-2xl sm:bottom-32"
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
