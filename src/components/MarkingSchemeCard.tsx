import { useState } from 'react';
import {
  ArrowLeftRight,
  BookCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Columns2,
  Maximize2,
  MessageSquarePlus,
  Minus,
  Pencil,
  PenLine,
  Plus,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { AnswerZone, CustomCommentSticker } from '@/core';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface MarkingSchemeCardProps {
  zone: AnswerZone;
  /** 本功課全部答題區（供並排／浮動卡內快速切換題目而不關閉面板） */
  allZones?: AnswerZone[];
  onSelectZone?: (zoneId: string) => void;
  gradingMode?: boolean;
  /** 批改模式範圍：single 單人批改（底部顯示下一題）｜ batch 全班逐頁／逐題（底部顯示下一位學生） */
  gradingScope?: 'single' | 'batch';
  /** 顯示模式：floating 浮動卡 ｜ split 左右並排長駐面板 */
  layoutMode?: 'floating' | 'split';
  /** 左右並排時的自訂闊度（px），由外層分隔線拖曳控制 */
  splitWidthPx?: number;
  onToggleLayoutMode?: () => void;
  /** 縮小模式（最小化為精巧膠囊，不關閉也不遺失目前選題） */
  minimized?: boolean;
  onToggleMinimized?: () => void;
  /** 停靠位置（右／左），切換後絕不遮擋答題區右下角 */
  dockSide?: 'right' | 'left';
  onToggleDockSide?: () => void;
  /** 批改模式顯示當前正在批改的學生姓名（切換學生時浮動卡保持開啟，清晰標示給分對象） */
  activeStudentLabel?: string;
  currentScore?: number | null;
  /** 該答題區內已蓋印的分數貼紙加總（供提示顯示） */
  zoneStickerSum?: number;
  customComments?: CustomCommentSticker[];
  onScoreChange?: (score: number | null) => void;
  onStepPrevQuestion?: () => void;
  onStepNextQuestion?: () => void;
  onStepNextStudent?: () => void;
  onAddCustomComment?: (text: string) => Promise<void>;
  /** 新增至全班共用評語／文字貼紙庫，並即時貼於本題右下角 */
  onAddAndInsertCommentAtZone?: (text: string, zone: AnswerZone) => Promise<void>;
  onRemoveCustomComment?: (commentId: string) => Promise<void>;
  /** 方式 A 專屬：點擊評語／文字貼紙直接精準落於該題右下角（不需再手點紙面） */
  onInsertCommentAtZone?: (comment: CustomCommentSticker, zone: AnswerZone) => void;
  /** 專屬評語 TextBox：只貼於目前學生該題右下角，不存入全班共用庫 */
  onInsertOneOffCommentAtZone?: (text: string, zone: AnswerZone) => void;
  onOpenAirplayFullscreen?: () => void;
  onEditScheme?: () => void;
  onClose: () => void;
}

/**
 * 評分準則浮動卡：
 * 1. 內建「📋 評分標準」與「✅ 參考答案」雙分頁，批改時隨時對照老師標準答案
 * 2. 切換學生時保持開啟並顯示「正批改：學生名」，給分即套用至畫面上該位學生
 * 3. 方式 A「💬 評語」與底部「🏷️ 貼紙」共用全班庫；在此點擊會直接貼於該題固定位置
 */
export function MarkingSchemeCard({
  zone,
  allZones = [],
  onSelectZone,
  gradingMode = false,
  gradingScope = 'single',
  layoutMode = 'floating',
  splitWidthPx,
  onToggleLayoutMode,
  minimized = false,
  onToggleMinimized,
  dockSide = 'right',
  onToggleDockSide,
  activeStudentLabel,
  currentScore = null,
  zoneStickerSum = 0,
  customComments = [],
  onScoreChange,
  onStepPrevQuestion,
  onStepNextQuestion,
  onStepNextStudent,
  onAddCustomComment,
  onAddAndInsertCommentAtZone,
  onRemoveCustomComment,
  onInsertCommentAtZone,
  onInsertOneOffCommentAtZone,
  onOpenAirplayFullscreen,
  onEditScheme,
  onClose,
}: MarkingSchemeCardProps) {
  const [tab, setTab] = useState<'scheme' | 'answer'>('scheme');
  const [newComment, setNewComment] = useState('');
  const [showOneOffBox, setShowOneOffBox] = useState(false);
  const [oneOffDraft, setOneOffDraft] = useState('');
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [allowHalfPoints, setAllowHalfPoints] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem('alula_marking_allow_half_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });

  const handleToggleHalfPoints = (checked: boolean) => {
    setAllowHalfPoints(checked);
    try {
      window.localStorage.setItem('alula_marking_allow_half_v1', checked ? '1' : '0');
    } catch {
      // 忽略
    }
  };

  const schemeText = zone.markingScheme?.text?.trim() ?? '';
  const modelAnswer = zone.markingScheme?.modelAnswer?.trim() ?? '';
  const refImg = zone.markingScheme?.referenceImageUrl?.trim() ?? '';

  const effectiveHalf = allowHalfPoints || !Number.isInteger(zone.maxScore);
  const quickButtons: number[] = [];
  if (gradingMode && zone.maxScore > 0 && zone.maxScore <= 12) {
    const step = effectiveHalf ? 0.5 : 1;
    for (let v = 0; v <= zone.maxScore + 1e-6; v += step) {
      quickButtons.push(Math.round(v * 2) / 2);
    }
  }

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newComment.trim();
    if (!cleaned) return;
    if (onAddAndInsertCommentAtZone) {
      await onAddAndInsertCommentAtZone(cleaned, zone);
    } else if (onAddCustomComment) {
      await onAddCustomComment(cleaned);
    }
    setNewComment('');
  };

  const handleSubmitOneOff = () => {
    const cleaned = oneOffDraft.trim();
    if (!cleaned || !onInsertOneOffCommentAtZone) return;
    onInsertOneOffCommentAtZone(cleaned, zone);
    setOneOffDraft('');
  };

  const handleQuickScore = (val: number) => {
    onScoreChange?.(val);
    if (!autoAdvance) return;
    if (gradingScope === 'single' && onStepNextQuestion) {
      onStepNextQuestion();
    } else if (gradingScope === 'batch' && onStepNextStudent) {
      onStepNextStudent();
    }
  };

  // 縮小（Minimize）狀態：收折成角落精緻膠囊，點擊即時展開且保留所有狀態
  if (minimized) {
    return (
      <div
        className={`safe-float-top fixed z-35 flex items-center gap-1.5 rounded-full border border-[#E5DEC9] bg-white/95 py-1.5 pr-1.5 pl-3 shadow-[0_10px_28px_rgba(30,58,95,0.18)] backdrop-blur-xl ${
          dockSide === 'left' ? 'left-4' : 'right-4'
        }`}
      >
        <button
          type="button"
          onClick={onToggleMinimized}
          title="展開評分參考面板"
          className="flex items-center gap-1.5 text-xs font-extrabold text-[#383B38] hover:text-[#B55647]"
        >
          <ClipboardList className="h-3.5 w-3.5 text-[#9A5B13]" />
          <span>{zone.label} 評分</span>
          {gradingMode && currentScore !== null && (
            <span className="rounded-full bg-[#EDF3EF] px-2 py-0.5 text-[11px] font-extrabold text-[#4A6B57]">
              {currentScore}/{zone.maxScore}
            </span>
          )}
          <span className="rounded-full bg-[#F2F3F0] px-2 py-0.5 text-[10px] font-bold text-[#383B38]">
            展開
          </span>
        </button>
        <button
          type="button"
          onClick={onClose}
          title="關閉"
          className="rounded-full p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  const isSplit = layoutMode === 'split';

  return (
    <aside
      style={isSplit && splitWidthPx ? { width: `${splitWidthPx}px` } : undefined}
      className={
        isSplit
          ? `z-25 flex h-full shrink-0 flex-col overflow-hidden bg-white shadow-sm ${
              splitWidthPx ? '' : 'w-[320px] md:w-[350px] xl:w-[390px]'
            } ${
              dockSide === 'left'
                ? 'border-r border-[#E5DEC9]'
                : 'border-l border-[#E5DEC9]'
            }`
          : `safe-float-top fixed z-35 flex max-h-[calc(100dvh-180px)] w-[min(92vw,380px)] flex-col overflow-hidden rounded-3xl border border-[#E5DEC9] bg-white/96 shadow-[0_16px_42px_rgba(30,58,95,0.20)] backdrop-blur-xl ${
              dockSide === 'left' ? 'left-4' : 'right-4'
            }`
      }
    >
      {/* 標題欄 + 三模式切換（浮動／左右欄／全螢幕）＋換邊／縮小／收起 */}
      <div className="border-b border-[#EFE8D5] bg-[#FCF9F1] px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <ClipboardList className="h-4 w-4 shrink-0 text-[#9A5B13]" />
            <span className="truncate text-sm font-extrabold text-[#383B38]">
              {zone.label} 評分
            </span>
            <span className="shrink-0 rounded-lg bg-[#FEF6E7] px-1.5 py-0.5 text-[11px] font-bold text-[#9A5B13] ring-1 ring-[#F3D299]">
              {zone.maxScore}分
            </span>
          </div>
          <div className="flex items-center gap-1">
            {onToggleDockSide && (
              <button
                type="button"
                onClick={onToggleDockSide}
                title={dockSide === 'right' ? '移至畫面左側' : '移至畫面右側'}
                className="inline-flex items-center gap-0.5 rounded-lg border border-[#E5DEC9] bg-white px-1.5 py-1 text-[11px] font-bold text-[#383B38] hover:bg-[#F2F3F0]"
              >
                <ArrowLeftRight className="h-3 w-3" />
                {dockSide === 'right' ? '移左' : '移右'}
              </button>
            )}
            {onToggleMinimized && (
              <button
                type="button"
                onClick={onToggleMinimized}
                title="縮小（不關閉，隨時再展開）"
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-200/70 hover:text-[#383B38]"
              >
                <Minus className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title="關閉"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-200/60 hover:text-slate-800"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 清晰三模式切換列：浮動 Pop-up ｜ 左右欄 Split ｜ 全螢幕 AirPlay */}
        {(onToggleLayoutMode || onOpenAirplayFullscreen) && (
          <div className="mt-2 flex items-center gap-1 rounded-xl border border-[#E5DEC9] bg-white/90 p-0.5 text-[11px] font-bold">
            {onToggleLayoutMode && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (isSplit) onToggleLayoutMode();
                  }}
                  className={`flex-1 rounded-lg px-2 py-1 text-center transition ${
                    !isSplit ? 'bg-[#6C7278] text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  浮動視窗
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isSplit) onToggleLayoutMode();
                  }}
                  className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 transition ${
                    isSplit ? 'bg-[#6C7278] text-white shadow-2xs' : 'text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <Columns2 className="h-3 w-3" />
                  左右欄
                </button>
              </>
            )}
            {onOpenAirplayFullscreen && (
              <button
                type="button"
                onClick={onOpenAirplayFullscreen}
                title="全螢幕大字體（AirPlay 課堂講解模式）"
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg px-2 py-1 text-[#9A5B13] transition hover:bg-[#FEF6E7]"
              >
                <Maximize2 className="h-3 w-3" />
                全螢幕
              </button>
            )}
            {onEditScheme && (
              <button
                type="button"
                onClick={onEditScheme}
                title="跳轉至備課頁框選模式編輯此題位置、滿分與評分準則"
                className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg px-2 py-1 text-[#383B38] transition hover:bg-[#F2F3F0]"
              >
                <Pencil className="h-3 w-3" />
                編輯
              </button>
            )}
          </div>
        )}

        {/* 多題快速切換膠囊（並排長駐時隨時切換 Q1 / Q2 / Q3 唔使關閉面板） */}
        {allZones.length > 1 && onSelectZone && (
          <div className="mt-2 flex flex-wrap items-center gap-1">
            {allZones.map((z) => {
              const active = z.id === zone.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => onSelectZone(z.id)}
                  className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition ${
                    active
                      ? 'bg-[#B55647] text-white shadow-2xs'
                      : 'bg-white/90 text-slate-600 ring-1 ring-[#E5DEC9] hover:bg-[#F2F3F0] hover:text-[#383B38]'
                  }`}
                >
                  {z.label}
                </button>
              );
            })}
          </div>
        )}

        {/* 雙分頁：僅於此題有填寫老師參考答案時才顯示「老師參考答案」分頁（無內容保持乾淨） */}
        <div className="mt-2 flex items-center justify-between gap-2">
          {modelAnswer ? (
            <div className="flex rounded-xl border border-[#E5DEC9] bg-white/80 p-0.5">
              <button
                type="button"
                onClick={() => setTab('scheme')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  tab === 'scheme' ? 'bg-[#6C7278] text-white' : 'text-slate-600 hover:text-[#383B38]'
                }`}
              >
                <ClipboardList className="h-3 w-3" />
                評分標準
              </button>
              <button
                type="button"
                onClick={() => setTab('answer')}
                className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  tab === 'answer' ? 'bg-[#6E8F7B] text-white' : 'text-slate-600 hover:text-[#4A6B57]'
                }`}
              >
                <BookCheck className="h-3 w-3" />
                老師參考答案
              </button>
            </div>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500">
              <ClipboardList className="h-3 w-3" />
              評分標準
            </span>
          )}

          {gradingMode && activeStudentLabel && (
            <span className="truncate rounded-lg bg-[#F2F3F0] px-2 py-1 text-[11px] font-extrabold text-[#383B38]">
              正批改：{activeStudentLabel}
            </span>
          )}
        </div>
      </div>

      {/* 內容區：評分標準 / 參考答案 + 方式 A 常用評語 */}
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {tab === 'answer' && modelAnswer ? (
          <div className="rounded-2xl border border-[#CFDCD4]/60 bg-[#F3F7F4] p-3">
            <MarkdownRenderer content={modelAnswer} />
          </div>
        ) : schemeText ? (
          <MarkdownRenderer content={schemeText} />
        ) : null}

        {refImg && (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
            <img
              src={refImg}
              alt={`${zone.label} 評分參考圖`}
              className="max-h-36 w-full object-contain"
            />
          </div>
        )}

        {/* 方式 A：評語／文字貼紙（在此點選＝穩定落於本題右下角）＋ 專屬評語 Toggle TextBox */}
        {gradingMode && (onAddCustomComment || onAddAndInsertCommentAtZone) && (
          <div className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-[#F8F9FB] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#383B38]">
                  <MessageSquarePlus className="h-3.5 w-3.5 text-[#B55647]" />
                  💬 評語／文字貼紙（一撳貼於 {zone.label} 右下角）
                </span>
                <p className="text-[10px] text-slate-400">
                  全班互通 · 若想隨手指貼紙請按底部「🏷️ 貼紙」
                </p>
              </div>
              {onInsertOneOffCommentAtZone && (
                <button
                  type="button"
                  onClick={() => setShowOneOffBox((v) => !v)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                    showOneOffBox
                      ? 'border-[#B55647] bg-[#B55647] text-white'
                      : 'border-[#383B38]/25 bg-white text-[#383B38] hover:bg-[#F2F3F0]'
                  }`}
                >
                  <PenLine className="h-3 w-3" />
                  專屬評語
                </button>
              )}
            </div>

            {/* 專屬評語 Toggle TextBox（只給目前學生，不存入全班共用庫） */}
            {showOneOffBox && onInsertOneOffCommentAtZone && (
              <div className="space-y-1.5 rounded-xl border border-[#F5B5A9] bg-[#FFFDF9] p-2.5">
                <div className="flex items-center justify-between text-[10px] font-bold text-[#B55647]">
                  <span>✍️ 寫給「{activeStudentLabel ?? '此學生'}」的專屬評語（不存入共用庫）</span>
                </div>
                <textarea
                  rows={2}
                  autoFocus
                  value={oneOffDraft}
                  onChange={(e) => setOneOffDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                      e.preventDefault();
                      handleSubmitOneOff();
                    }
                  }}
                  placeholder={`輸入專屬評語後按貼上，即出現於 ${zone.label} 右下角...`}
                  className="w-full resize-none rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#1C2430] outline-none focus:border-[#B55647]"
                />
                <div className="flex items-center justify-between">
                  <span className="text-[10px] text-slate-400">Cmd/Ctrl + Enter 快速貼上</span>
                  <button
                    type="button"
                    disabled={!oneOffDraft.trim()}
                    onClick={handleSubmitOneOff}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#B55647] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#9E473A] disabled:opacity-40"
                  >
                    <Send className="h-3 w-3" />
                    貼於 {zone.label} 右下角
                  </button>
                </div>
              </div>
            )}

            {customComments.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                共用庫目前為空白；在下方輸入後按「存入並貼上」，即同步至全班並貼於 {zone.label} 右下角。
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {customComments.map((c) => (
                  <div
                    key={c.id}
                    className="inline-flex items-center gap-1 rounded-full border border-[#383B38]/25 bg-white px-2.5 py-1 text-xs font-bold text-[#383B38] transition hover:border-[#B55647] hover:bg-[#FDECE9]/40"
                  >
                    <button
                      type="button"
                      onClick={() => onInsertCommentAtZone?.(c, zone)}
                      title={`點擊即貼於 ${zone.label} 右下角`}
                      className="max-w-48 truncate"
                    >
                      + {c.text}
                    </button>
                    {onRemoveCustomComment && (
                      <button
                        type="button"
                        onClick={() => void onRemoveCustomComment(c.id)}
                        title="從全班評語庫移除"
                        className="rounded-full p-0.5 text-slate-400 hover:text-[#B55647]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            <form onSubmit={handleAddComment} className="flex gap-1.5 pt-0.5">
              <input
                type="text"
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder="新增全班共用評語／文字貼紙..."
                className="flex-1 rounded-xl border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-[#1C2430] outline-none focus:border-[#383B38]"
              />
              <button
                type="submit"
                disabled={!newComment.trim()}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#6C7278] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#5B6167] disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" />
                存入並貼上
              </button>
            </form>
          </div>
        )}
      </div>

      {/* 批改模式：一鍵給分（支援含 0.5 分開關）+ 按模式區分「下一題／下一位學生」 */}
      {gradingMode && onScoreChange && (
        <div className="space-y-2 border-t border-slate-100 bg-[#F8F9FB] px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-bold text-[#383B38]">
                給分（{activeStudentLabel ?? '目前學生'}）
              </span>
              {zoneStickerSum !== 0 && (
                <span className="rounded-md bg-[#FDECE9] px-1.5 py-0.5 text-[10px] font-extrabold text-[#B55647]">
                  含貼紙 {zoneStickerSum > 0 ? `+${zoneStickerSum}` : zoneStickerSum}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {zone.maxScore > 0 && zone.maxScore <= 12 && (
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-[10px] font-bold text-slate-600 select-none hover:border-[#383B38] hover:text-[#383B38]">
                  <input
                    type="checkbox"
                    checked={effectiveHalf}
                    disabled={!Number.isInteger(zone.maxScore)}
                    onChange={(e) => handleToggleHalfPoints(e.target.checked)}
                    className="h-3 w-3 rounded accent-[#383B38]"
                  />
                  含 0.5 分
                </label>
              )}
              <div className="inline-flex items-center overflow-hidden rounded-xl border border-slate-300 bg-white">
                <button
                  type="button"
                  title="減 0.5 分"
                  onClick={() => {
                    const cur = currentScore ?? 0;
                    const next = Math.max(0, Math.round((cur - 0.5) * 2) / 2);
                    onScoreChange(next);
                  }}
                  className="px-2 py-1 text-xs font-extrabold text-slate-600 hover:bg-slate-100 hover:text-[#383B38] active:bg-slate-200"
                >
                  −0.5
                </button>
                <input
                  type="number"
                  min={0}
                  max={zone.maxScore > 0 ? zone.maxScore * 2 : 100}
                  step={0.5}
                  value={currentScore ?? ''}
                  placeholder="--"
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    if (raw === '') onScoreChange(null);
                    else {
                      const num = Number(raw);
                      if (Number.isFinite(num) && num >= 0) onScoreChange(num);
                    }
                  }}
                  className="w-12 border-x border-slate-200 bg-white px-1 py-1 text-center text-sm font-extrabold text-[#4A6B57] outline-none focus:bg-[#F4F8FB]"
                />
                <button
                  type="button"
                  title="加 0.5 分"
                  onClick={() => {
                    const cur = currentScore ?? 0;
                    const cap = zone.maxScore > 0 ? zone.maxScore * 2 : 100;
                    const next = Math.min(cap, Math.round((cur + 0.5) * 2) / 2);
                    onScoreChange(next);
                  }}
                  className="px-2 py-1 text-xs font-extrabold text-slate-600 hover:bg-slate-100 hover:text-[#383B38] active:bg-slate-200"
                >
                  +0.5
                </button>
              </div>
              <span className="text-xs font-semibold text-slate-500">/ {zone.maxScore}</span>
            </div>
          </div>

          {quickButtons.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {quickButtons.map((val) => {
                const selected = currentScore === val;
                return (
                  <button
                    key={val}
                    type="button"
                    onClick={() => handleQuickScore(val)}
                    className={`min-w-8 rounded-xl px-2 py-1 text-xs font-extrabold tabular-nums transition ${
                      selected
                        ? 'bg-[#6E8F7B] text-white shadow-xs'
                        : 'border border-slate-200 bg-white text-slate-700 hover:border-[#383B38] hover:text-[#383B38]'
                    }`}
                  >
                    {val}
                  </button>
                );
              })}
            </div>
          ) : zone.maxScore <= 0 ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-amber-800">
              此題滿分目前為 0 分（所以未展開一鍵分數掣）；去備課頁設定滿分（如 2 分、4 分）即會自動出現 0、0.5、1… 一鍵給分掣。
            </p>
          ) : null}

          {gradingScope === 'single' && (onStepPrevQuestion || onStepNextQuestion) && allZones.length > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={(e) => setAutoAdvance(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#383B38]"
                />
                點分後自動跳下一題
              </label>
              <div className="flex items-center gap-1">
                {onStepPrevQuestion && (
                  <button
                    type="button"
                    onClick={onStepPrevQuestion}
                    className="inline-flex items-center gap-0.5 rounded-lg bg-[#F2F3F0] px-2 py-1 text-[11px] font-bold text-[#383B38] hover:bg-[#E8EAE5]"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    上一題
                  </button>
                )}
                {onStepNextQuestion && (
                  <button
                    type="button"
                    onClick={onStepNextQuestion}
                    className="inline-flex items-center gap-0.5 rounded-lg bg-[#F2F3F0] px-2 py-1 text-[11px] font-bold text-[#383B38] hover:bg-[#E8EAE5]"
                  >
                    下一題
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {gradingScope === 'batch' && onStepNextStudent && (
            <div className="flex items-center justify-between pt-1">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={(e) => setAutoAdvance(e.target.checked)}
                  className="h-3.5 w-3.5 rounded accent-[#383B38]"
                />
                點分後自動跳下一位
              </label>
              <button
                type="button"
                onClick={onStepNextStudent}
                className="inline-flex items-center gap-0.5 rounded-lg bg-[#F2F3F0] px-2.5 py-1 text-[11px] font-bold text-[#383B38] hover:bg-[#E8EAE5]"
              >
                下一位學生
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}

      {!gradingMode && (
        <div className="flex items-center justify-between border-t border-slate-100 bg-[#F8F9FB] px-4 py-2.5">
          {onEditScheme ? (
            <button
              type="button"
              onClick={onEditScheme}
              className="inline-flex items-center gap-1 text-xs font-bold text-[#383B38] hover:underline"
            >
              <Pencil className="h-3.5 w-3.5" />
              編輯準則與參考答案
            </button>
          ) : (
            <span />
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-xs font-semibold text-slate-500 hover:bg-slate-200/60"
          >
            收起
          </button>
        </div>
      )}
    </aside>
  );
}
