import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eraser,
  Hand,
  Highlighter,
  MessageSquarePlus,
  MousePointer2,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PenLine,
  Redo2,
  SquareDashed,
  Stamp,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import {
  getStickerDefinition,
  HIGHLIGHTER_COLORS,
  INK_COLORS,
  STICKER_PALETTE,
  type CustomBookmarkTag,
  type CustomCommentSticker,
  type CustomScoreSticker,
  type ToolType,
} from '@/core';
import type { DockPosition } from '@/store/useToolStore';
import { StickerPalettePopover } from './StickerPalettePopover';

const STROKE_WIDTH_PRESETS = [
  { ratio: 0.0022, dotPx: 6, name: '幼筆' },
  { ratio: 0.0034, dotPx: 9, name: '中筆' },
  { ratio: 0.006, dotPx: 13, name: '粗筆' },
] as const;

const HIGHLIGHTER_WIDTH_PRESETS = [
  { ratio: 0.014, dotPx: 8, name: '幼螢光筆' },
  { ratio: 0.02, dotPx: 11, name: '中螢光筆' },
  { ratio: 0.028, dotPx: 14, name: '粗螢光筆' },
] as const;

export interface FloatingToolDockProps {
  mode: 'prep' | 'grading';
  activeTool: ToolType;
  color: string;
  highlighterColor?: string;
  penWidthRatio: number;
  highlighterWidthRatio?: number;
  activeStampId: string;
  stickerBgStyle?: 'solid' | 'transparent';
  onChangeStickerBgStyle?: (style: 'solid' | 'transparent') => void;
  customComments?: CustomCommentSticker[];
  customScoreStamps?: CustomScoreSticker[];
  customBookmarkTags?: CustomBookmarkTag[];
  applePencilOnly: boolean;
  doubleTapSwitchEnabled?: boolean;
  dockPosition?: DockPosition;
  /** 若為 true，工具箱以 absolute 鎖定在工作紙欄位內，永不遮擋左右並排評分欄 */
  contained?: boolean;
  openPopover: 'color' | 'stamp' | null;
  canUndo: boolean;
  canRedo: boolean;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;
  canClearPage?: boolean;
  onSelectTool: (tool: ToolType) => void;
  onSelectColor: (hex: string) => void;
  onSelectHighlighterColor?: (hex: string) => void;
  onSelectPenWidth: (ratio: number) => void;
  onSelectHighlighterWidth?: (ratio: number) => void;
  onSelectStamp: (stampId: string) => void;
  onAddCustomComment?: (text: string) => Promise<void>;
  onRemoveCustomComment?: (commentId: string) => Promise<void>;
  onAddCustomScoreStamp?: (label: string, points: number) => Promise<void>;
  onRemoveCustomScoreStamp?: (stampId: string) => Promise<void>;
  onAddCustomBookmarkTag?: (label: string) => Promise<void>;
  onRemoveCustomBookmarkTag?: (tagId: string) => Promise<void>;
  onToggleApplePencilOnly: () => void;
  onToggleDoubleTapSwitch?: () => void;
  onChangeDockPosition?: (pos: DockPosition) => void;
  onTogglePopover: (popover: 'color' | 'stamp' | null) => void;
  onClearPage?: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

/**
 * 雙層懸浮文具箱：
 * - 第二層（上下文選項列）：點選畫筆／螢光筆／文字時，顏色與粗幼直接浮於正上方；點選「選取／橡皮擦」時顯示「清空本頁」
 * - 支援底部「左／中／右」停靠切換並自動記憶（照顧左撇子老師操作手感）
 * - 再點一次已啟用的工具按鈕 = 取消並回到選取模式
 */
export function FloatingToolDock({
  mode,
  activeTool,
  color,
  highlighterColor = HIGHLIGHTER_COLORS[0].hex,
  penWidthRatio,
  highlighterWidthRatio = 0.02,
  activeStampId,
  stickerBgStyle = 'solid',
  onChangeStickerBgStyle,
  customComments = [],
  customScoreStamps = [],
  customBookmarkTags = [],
  applePencilOnly,
  doubleTapSwitchEnabled = true,
  dockPosition = 'center',
  contained = false,
  openPopover,
  canUndo,
  canRedo,
  nextUndoLabel,
  nextRedoLabel,
  canClearPage = false,
  onSelectTool,
  onSelectColor,
  onSelectHighlighterColor,
  onSelectPenWidth,
  onSelectHighlighterWidth,
  onSelectStamp,
  onAddCustomComment,
  onRemoveCustomComment,
  onAddCustomScoreStamp,
  onRemoveCustomScoreStamp,
  onAddCustomBookmarkTag,
  onRemoveCustomBookmarkTag,
  onToggleApplePencilOnly,
  onToggleDoubleTapSwitch,
  onChangeDockPosition,
  onTogglePopover,
  onClearPage,
  onUndo,
  onRedo,
}: FloatingToolDockProps) {
  const [subBarCollapsed, setSubBarCollapsed] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const stampLongPressRef = useRef<number | null>(null);
  const stampLongPressedRef = useRef(false);

  // 切換工具時自動展開對應的第二層選項並重置清空確認狀態
  useEffect(() => {
    setSubBarCollapsed(false);
    setConfirmClear(false);
  }, [activeTool]);

  const activeStamp = getStickerDefinition(activeStampId);
  const activeCustomCmt = customComments.find((c) => c.id === activeStampId);
  const activeCustomScore = customScoreStamps.find((s) => s.id === activeStampId);
  const activeCustomTag = customBookmarkTags.find((t) => t.id === activeStampId);
  const stampButtonLabel =
    activeCustomCmt?.text ??
    activeCustomScore?.label ??
    activeCustomTag?.label ??
    activeStamp?.label ??
    '貼紙';

  const tools: Array<{ id: ToolType; label: string; icon: typeof PenLine; accent?: 'ink' | 'red' }> =
    mode === 'prep'
      ? [
          { id: 'select', label: '選取', icon: MousePointer2 },
          { id: 'pen', label: '母版畫筆', icon: PenLine },
          { id: 'highlighter', label: '螢光筆', icon: Highlighter },
          { id: 'eraser', label: '橡皮擦', icon: Eraser },
          { id: 'text', label: '母版文字', icon: Type },
          { id: 'zone', label: '框選答題區', icon: SquareDashed, accent: 'ink' },
        ]
      : [
          { id: 'select', label: '選取', icon: MousePointer2 },
          { id: 'pen', label: '批改筆', icon: PenLine, accent: 'red' },
          { id: 'highlighter', label: '螢光筆', icon: Highlighter },
          { id: 'eraser', label: '橡皮擦', icon: Eraser },
          { id: 'text', label: '文字', icon: Type },
        ];

  const handleStampDockClick = () => {
    if (stampLongPressedRef.current) {
      stampLongPressedRef.current = false;
      return;
    }
    if (activeTool === 'stamp' && openPopover === 'stamp') {
      onSelectTool('stamp'); // Untick 進入免誤觸瀏覽模式
      return;
    }
    onTogglePopover(openPopover === 'stamp' ? null : 'stamp');
  };

  const handleStampPointerDown = () => {
    if (stampLongPressRef.current !== null) window.clearTimeout(stampLongPressRef.current);
    stampLongPressedRef.current = false;
    stampLongPressRef.current = window.setTimeout(() => {
      stampLongPressedRef.current = true;
      onTogglePopover(null);
      setSubBarCollapsed(false);
      if (activeTool !== 'stamp') {
        onSelectStamp(activeStampId);
      }
    }, 380);
  };

  const clearStampLongPress = () => {
    if (stampLongPressRef.current !== null) {
      window.clearTimeout(stampLongPressRef.current);
      stampLongPressRef.current = null;
    }
  };

  // 計算目前啟用貼紙所屬類別的「同類速選清單」（方便老師像選色條一樣一撳切換同類符號／分數／書籤／評語）
  const activeStampCategory: 'symbol' | 'score' | 'tag' | 'comment' = activeCustomCmt
    ? 'comment'
    : activeCustomScore
      ? 'score'
      : activeCustomTag
        ? 'tag'
        : activeStamp?.category && activeStamp.category !== 'pin'
          ? activeStamp.category
          : 'symbol';

  const sameCategoryStamps: Array<{ id: string; label: string; color?: string; bg?: string; border?: string }> =
    activeStampCategory === 'symbol'
      ? STICKER_PALETTE.filter((s) => s.category === 'symbol').map((s) => ({
          id: s.id,
          label: s.label,
          color: s.color,
          bg: s.bg,
          border: s.border,
        }))
      : activeStampCategory === 'score'
        ? [
            ...STICKER_PALETTE.filter((s) => s.category === 'score').map((s) => ({
              id: s.id,
              label: s.label,
              color: s.color,
              bg: s.bg,
              border: s.border,
            })),
            ...customScoreStamps.map((s) => ({
              id: s.id,
              label: s.label,
              color: '#D9381E',
              bg: '#FDECE9',
              border: '#F5B5A9',
            })),
          ]
        : activeStampCategory === 'tag'
          ? [
              ...STICKER_PALETTE.filter((s) => s.category === 'tag').map((s) => ({
                id: s.id,
                label: s.label,
                color: s.color,
                bg: s.bg,
                border: s.border,
              })),
              ...customBookmarkTags.map((t) => ({
                id: t.id,
                label: t.label,
                color: '#1E3A5F',
                bg: '#E8EEF5',
                border: '#B8C9DF',
              })),
            ]
          : customComments.map((c) => ({
              id: c.id,
              label: c.text,
              color: '#D9381E',
              bg: '#FFFFFF',
              border: '#CBD5E1',
            }));

  const hasColorSubBar =
    activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'text';
  const hasActionSubBar = activeTool === 'select' || activeTool === 'eraser';
  const hasStampSubBar = mode === 'grading' && activeTool === 'stamp' && sameCategoryStamps.length > 0;
  const showTier2 =
    openPopover !== 'stamp' && !subBarCollapsed && (hasColorSubBar || hasActionSubBar || hasStampSubBar);

  const alignClass =
    dockPosition === 'left'
      ? 'items-start pl-3 sm:pl-5 pr-3'
      : dockPosition === 'right'
        ? 'items-end pr-3 sm:pr-5 pl-3'
        : 'items-center px-3';

  return (
    <div
      className={`pointer-events-none ${
        contained ? 'absolute inset-x-0 bottom-3' : 'fixed inset-x-0 bottom-3.5'
      } z-30 flex flex-col gap-2 ${alignClass}`}
    >
      {/* 第二層（A）：貼紙庫抽屜 */}
      {openPopover === 'stamp' && mode === 'grading' && (
        <StickerPalettePopover
          activeStampId={activeStampId}
          isStampToolActive={activeTool === 'stamp'}
          stickerBgStyle={stickerBgStyle}
          onChangeStickerBgStyle={onChangeStickerBgStyle}
          customComments={customComments}
          customScoreStamps={customScoreStamps}
          customBookmarkTags={customBookmarkTags}
          onSelectStamp={onSelectStamp}
          onAddCustomComment={onAddCustomComment}
          onRemoveCustomComment={onRemoveCustomComment}
          onAddCustomScoreStamp={onAddCustomScoreStamp}
          onRemoveCustomScoreStamp={onRemoveCustomScoreStamp}
          onAddCustomBookmarkTag={onAddCustomBookmarkTag}
          onRemoveCustomBookmarkTag={onRemoveCustomBookmarkTag}
        />
      )}

      {/* 第二層（B）：筆／螢光筆／文字的直覺選色與粗幼條，直接浮喺工具列正上方 */}
      {showTier2 && hasColorSubBar && (
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/94 px-3 py-1.5 shadow-[0_8px_24px_rgba(30,58,95,0.14)] backdrop-blur-xl">
          <div className="flex items-center gap-1.5">
            {(activeTool === 'highlighter' ? HIGHLIGHTER_COLORS : INK_COLORS).map((c) => {
              const currentColor = activeTool === 'highlighter' ? highlighterColor : color;
              const selected = currentColor.toLowerCase() === c.hex.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  onClick={() =>
                    activeTool === 'highlighter'
                      ? (onSelectHighlighterColor ?? onSelectColor)(c.hex)
                      : onSelectColor(c.hex)
                  }
                  className={`h-6 w-6 rounded-full border-2 transition ${
                    selected
                      ? 'scale-115 border-[#1E3A5F] ring-2 ring-[#1E3A5F]/25'
                      : 'border-white shadow-xs hover:scale-105'
                  }`}
                  style={{ backgroundColor: c.hex }}
                />
              );
            })}
            {/* 自訂調色盤 */}
            <label
              title="自訂顏色（開啟調色盤）"
              className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-2 border-white shadow-xs transition hover:scale-105"
              style={{
                background:
                  'conic-gradient(#EF4444, #F59E0B, #EAB308, #22C55E, #06B6D4, #3B82F6, #A855F7, #EC4899, #EF4444)',
              }}
            >
              <span className="h-2.5 w-2.5 rounded-full border border-white/80 bg-white/90" />
              <input
                type="color"
                aria-label="自訂顏色"
                value={activeTool === 'highlighter' ? highlighterColor : color}
                onChange={(e) =>
                  activeTool === 'highlighter'
                    ? (onSelectHighlighterColor ?? onSelectColor)(e.target.value)
                    : onSelectColor(e.target.value)
                }
                className="sr-only"
              />
            </label>
          </div>

          {activeTool === 'pen' && (
            <>
              <div className="h-4 w-px bg-slate-200" />
              <div className="flex items-center gap-1">
                {STROKE_WIDTH_PRESETS.map((preset) => {
                  const active = Math.abs(penWidthRatio - preset.ratio) < 0.0006;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      title={preset.name}
                      onClick={() => onSelectPenWidth(preset.ratio)}
                      className={`flex h-6 w-6 items-center justify-center rounded-lg transition ${
                        active ? 'bg-[#1E3A5F]' : 'bg-[#F2F2F7] hover:bg-slate-200'
                      }`}
                    >
                      <span
                        className={`rounded-full ${active ? 'bg-white' : 'bg-[#1E3A5F]'}`}
                        style={{ width: `${preset.dotPx}px`, height: `${preset.dotPx}px` }}
                      />
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {activeTool === 'highlighter' && onSelectHighlighterWidth && (
            <>
              <div className="h-4 w-px bg-slate-200" />
              <div className="flex items-center gap-1">
                {HIGHLIGHTER_WIDTH_PRESETS.map((preset) => {
                  const active = Math.abs(highlighterWidthRatio - preset.ratio) < 0.002;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      title={preset.name}
                      onClick={() => onSelectHighlighterWidth(preset.ratio)}
                      className={`flex h-6 w-6 items-center justify-center rounded-lg transition ${
                        active ? 'bg-[#1E3A5F]' : 'bg-[#F2F2F7] hover:bg-slate-200'
                      }`}
                    >
                      <span
                        className="rounded-full opacity-85"
                        style={{
                          width: `${preset.dotPx}px`,
                          height: `${preset.dotPx}px`,
                          backgroundColor: active ? '#FFFFFF' : highlighterColor,
                        }}
                      />
                    </button>
                  );
                })}
              </div>
            </>
          )}

          <button
            type="button"
            onClick={() => setSubBarCollapsed(true)}
            title="收起選色列"
            className="ml-0.5 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 第二層（C）：選取／橡皮擦上下文條（框選提示 ＋ 一鍵清空本頁） */}
      {showTier2 && hasActionSubBar && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-200/90 bg-white/94 px-3 py-1.5 text-xs shadow-[0_8px_24px_rgba(30,58,95,0.14)] backdrop-blur-xl">
          <span className="text-[11px] font-semibold text-slate-500">
            {activeTool === 'select'
              ? '點選單一物件或拖曳框選範圍批次刪除'
              : '拖曳擦除筆跡'}
          </span>
          {onClearPage && (
            <>
              <div className="h-4 w-px bg-slate-200" />
              {!confirmClear ? (
                <button
                  type="button"
                  disabled={!canClearPage}
                  onClick={() => setConfirmClear(true)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#FDECE9] px-2.5 py-1 text-[11px] font-bold text-[#D9381E] transition hover:bg-[#FADBD5] disabled:opacity-40"
                >
                  <Trash2 className="h-3 w-3" />
                  清空全頁
                </button>
              ) : (
                <div className="flex items-center gap-1">
                  <span className="text-[11px] font-bold text-[#D9381E]">清空本頁全部？</span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearPage();
                      setConfirmClear(false);
                    }}
                    className="rounded-lg bg-[#D9381E] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-[#B82D16]"
                  >
                    確定清空
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClear(false)}
                    className="rounded-lg bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-200"
                  >
                    取消
                  </button>
                </div>
              )}
            </>
          )}
          <button
            type="button"
            onClick={() => setSubBarCollapsed(true)}
            title="收起"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 第二層（D）：同類別貼紙速選條（像選色條一樣浮於上方，長按貼紙掣亦可隨時喚出秒切同類符號／分數／書籤／評語） */}
      {showTier2 && hasStampSubBar && (
        <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200/90 bg-white/94 px-2.5 py-1.5 shadow-[0_8px_24px_rgba(30,58,95,0.14)] backdrop-blur-xl">
          {sameCategoryStamps.map((st) => {
            const selected = st.id === activeStampId;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => {
                  if (!selected) onSelectStamp(st.id);
                }}
                style={{
                  color: st.color,
                  backgroundColor: st.bg,
                  borderColor: selected ? '#1E3A5F' : st.border,
                }}
                className={`max-w-36 truncate rounded-xl border px-2.5 py-1 text-xs font-extrabold transition ${
                  selected ? 'scale-105 ring-2 ring-[#1E3A5F]/25 shadow-2xs' : 'opacity-85 hover:opacity-100'
                }`}
              >
                {st.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setSubBarCollapsed(true)}
            title="收起同類貼紙條"
            className="ml-0.5 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <ChevronDown className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 第一層：精簡無文字圖示主工具列（釋放更多空間給浮動換學生／換頁掣） */}
      <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-full border border-slate-200/80 bg-white/92 px-2 py-1.5 shadow-[0_12px_36px_rgba(30,58,95,0.16)] backdrop-blur-xl">
        {tools.map((item) => {
          const Icon = item.icon;
          const isActive = activeTool === item.id;
          const activeClass =
            item.accent === 'red'
              ? 'bg-[#D9381E] text-white shadow-sm'
              : 'bg-[#1E3A5F] text-white shadow-sm';
          const idleClass =
            item.accent === 'ink'
              ? 'bg-[#E8EEF5] text-[#1E3A5F] hover:bg-[#DCE6F2]'
              : 'text-slate-700 hover:bg-slate-200/60';
          const showColorDot =
            item.id === 'pen' || item.id === 'highlighter' || item.id === 'text';

          return (
            <button
              key={item.id}
              type="button"
              aria-label={item.label}
              title={
                isActive
                  ? `${item.label}（再按一次取消並進入免誤觸瀏覽模式）`
                  : item.label
              }
              onClick={() => onSelectTool(item.id)}
              className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
                isActive ? activeClass : idleClass
              }`}
            >
              <Icon className="h-4.5 w-4.5" />
              {showColorDot && isActive && (
                <span
                  className="absolute right-1 bottom-1 h-2.5 w-2.5 rounded-full border border-white shadow-xs"
                  style={{ backgroundColor: color }}
                />
              )}
            </button>
          );
        })}

        {mode === 'grading' && (
          <>
            <button
              type="button"
              onClick={() => {
                onTogglePopover(null);
                onSelectTool('pin');
              }}
              aria-label="氣泡註解（長評語不遮字）"
              title="氣泡註解：點擊紙面釘下 ① ② 編號小氣泡輸入長評語（不遮字，匯出 PDF 自動排入右側備註欄）"
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
                activeTool === 'pin'
                  ? 'bg-[#D9381E] text-white shadow-sm'
                  : 'bg-[#FEF6E7] text-[#9A5B13] hover:bg-[#FCECC8]'
              }`}
            >
              <MessageSquarePlus className="h-4.5 w-4.5" />
            </button>

            <button
              type="button"
              onPointerDown={handleStampPointerDown}
              onPointerUp={clearStampLongPress}
              onPointerLeave={clearStampLongPress}
              onPointerCancel={clearStampLongPress}
              onContextMenu={(e) => {
                e.preventDefault();
                clearStampLongPress();
                onTogglePopover(null);
                setSubBarCollapsed(false);
                if (activeTool !== 'stamp') onSelectStamp(activeStampId);
              }}
              onClick={handleStampDockClick}
              aria-label="貼紙庫"
              title="短按：開啟完整貼紙庫｜長按：展開同類貼紙速選條"
              className={`no-touch-select inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-full transition ${
                activeTool === 'stamp'
                  ? 'bg-[#D9381E] px-2.5 text-xs font-bold text-white shadow-sm'
                  : 'w-9 bg-[#FDECE9] text-[#B82D16] hover:bg-[#FADBD5]'
              }`}
            >
              <Stamp className="h-4.5 w-4.5 shrink-0" />
              {activeTool === 'stamp' && (
                <span className="max-w-14 truncate text-[11px]">{stampButtonLabel}</span>
              )}
            </button>
          </>
        )}

        {/* 若第二層暫時被收起，顯示一粒小箭咀隨時展開選色／清空／貼紙速選列 */}
        {subBarCollapsed && openPopover !== 'stamp' && (hasColorSubBar || hasActionSubBar || hasStampSubBar) && (
          <button
            type="button"
            onClick={() => setSubBarCollapsed(false)}
            aria-label="展開工具選項列"
            title="展開工具選項列（顏色／粗幼／清空全頁）"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[#1E3A5F] hover:bg-[#E8EEF5]"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
        )}

        <div className="mx-0.5 h-5 w-px bg-slate-200" />

        <button
          type="button"
          onClick={onToggleApplePencilOnly}
          aria-label={applePencilOnly ? '防誤觸已開啟' : '開啟防誤觸'}
          title={
            applePencilOnly
              ? '防誤觸已開啟：僅觸控筆寫字，單指平滑捲動'
              : '點擊開啟「防誤觸」（單指改為捲動，防止手掌誤劃）'
          }
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition ${
            applePencilOnly
              ? 'bg-[#1E3A5F] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-200/60'
          }`}
        >
          <Hand className="h-4 w-4" />
        </button>

        {applePencilOnly && onToggleDoubleTapSwitch && (
          <button
            type="button"
            onClick={onToggleDoubleTapSwitch}
            aria-label={doubleTapSwitchEnabled ? '單指雙點切筆擦已開啟' : '單指雙點切筆擦已關閉'}
            title={
              doubleTapSwitchEnabled
                ? '單指雙點切筆／擦：已開啟（防誤觸時另一隻手單指快點兩下秒切批改筆與橡皮擦）'
                : '單指雙點切筆／擦：已關閉（點擊開啟）'
            }
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2 text-[10px] font-bold transition ${
              doubleTapSwitchEnabled
                ? 'bg-[#E8EEF5] text-[#1E3A5F] ring-1 ring-[#1E3A5F]/20'
                : 'bg-slate-100 text-slate-400 hover:text-slate-600'
            }`}
          >
            雙點切擦
          </button>
        )}

        <div className="mx-0.5 h-5 w-px bg-slate-200" />

        <button
          type="button"
          disabled={!canUndo}
          onClick={onUndo}
          title={nextUndoLabel ? `復原：${nextUndoLabel} (Cmd/Ctrl+Z)` : '復原 (Cmd/Ctrl+Z)'}
          className="rounded-full p-2 text-slate-700 transition hover:bg-slate-200/60 disabled:opacity-30"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={onRedo}
          title={
            nextRedoLabel
              ? `重做：${nextRedoLabel} (Cmd/Ctrl+Shift+Z)`
              : '重做 (Cmd/Ctrl+Shift+Z)'
          }
          className="rounded-full p-2 text-slate-700 transition hover:bg-slate-200/60 disabled:opacity-30"
        >
          <Redo2 className="h-4 w-4" />
        </button>

        {/* 左／中／右停靠切換（左撇子老師一按移到左邊並自動記住） */}
        {onChangeDockPosition && (
          <>
            <div className="mx-0.5 h-5 w-px bg-slate-200" />
            <div
              className="flex items-center rounded-full bg-slate-100 p-0.5"
              title="工具列停靠位置（左／中／右）"
            >
              {(
                [
                  { id: 'left', label: '靠左（適合左撇子）', icon: PanelLeft },
                  { id: 'center', label: '置中', icon: PanelBottom },
                  { id: 'right', label: '靠右', icon: PanelRight },
                ] as const
              ).map((pos) => {
                const PIcon = pos.icon;
                const active = dockPosition === pos.id;
                return (
                  <button
                    key={pos.id}
                    type="button"
                    title={pos.label}
                    onClick={() => onChangeDockPosition(pos.id)}
                    className={`rounded-full p-1.5 transition ${
                      active
                        ? 'bg-[#1E3A5F] text-white shadow-2xs'
                        : 'text-slate-500 hover:text-[#1E3A5F]'
                    }`}
                  >
                    <PIcon className="h-3.5 w-3.5" />
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
