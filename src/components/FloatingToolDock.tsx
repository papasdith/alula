import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eraser,
  Hand,
  Highlighter,
  ImagePlus,
  MessageSquarePlus,
  Minimize2,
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
  BUILTIN_PRAISE_STICKERS,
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
  onInsertCanvasImage?: (file: File) => Promise<void>;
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
  onInsertCanvasImage,
  onToggleApplePencilOnly,
  onToggleDoubleTapSwitch,
  onChangeDockPosition,
  onTogglePopover,
  onClearPage,
  onUndo,
  onRedo,
}: FloatingToolDockProps) {
  const [subBarCollapsed, setSubBarCollapsed] = useState(false);
  const [uploadingCanvasImg, setUploadingCanvasImg] = useState(false);
  const canvasImgInputRef = useRef<HTMLInputElement>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [isDockMinimized, setIsDockMinimized] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem('alula_dock_minimized') === 'true';
    } catch {
      return false;
    }
  });
  const [orbOffset, setOrbOffset] = useState<{ x: number; y: number } | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.localStorage.getItem('alula_dock_orb_pos');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { x?: number; y?: number };
      if (typeof parsed.x === 'number' && typeof parsed.y === 'number') {
        return { x: parsed.x, y: parsed.y };
      }
    } catch {
      // 忽略
    }
    return null;
  });
  const [isRadialOpen, setIsRadialOpen] = useState(false);
  const [radialHoverIdx, setRadialHoverIdx] = useState<number | null>(null);
  const orbLongPressTimerRef = useRef<number | null>(null);
  const orbDragRef = useRef<{
    startClientX: number;
    startClientY: number;
    originX: number;
    originY: number;
    moved: boolean;
    radialOpened: boolean;
  } | null>(null);
  const stampLongPressRef = useRef<number | null>(null);
  const stampLongPressedRef = useRef(false);

  const clearOrbLongPress = () => {
    if (orbLongPressTimerRef.current !== null) {
      window.clearTimeout(orbLongPressTimerRef.current);
      orbLongPressTimerRef.current = null;
    }
  };

  useEffect(() => () => clearOrbLongPress(), []);

  const toggleDockMinimized = (next: boolean) => {
    clearOrbLongPress();
    setIsRadialOpen(false);
    setRadialHoverIdx(null);
    setIsDockMinimized(next);
    if (next) {
      onTogglePopover(null);
    }
    try {
      window.localStorage.setItem('alula_dock_minimized', String(next));
    } catch {
      // 忽略
    }
  };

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
    // 從其他工具切回貼紙工具時，直接沿用上一次所選貼紙（activeStampId）立即蓋印，唔使重開貼紙庫重頭揀；
    // 已處於貼紙工具時再點一下，才展開／收合完整貼紙庫換款。
    if (activeTool !== 'stamp') {
      onTogglePopover(null);
      onSelectStamp(activeStampId);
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

  // 計算目前啟用貼紙所屬類別的「同類速選清單」（□ 錯別字框與日期戳直接歸入批改符號一齊速切；讚賞圖像貼紙獨立分流）
  const activeStampCategory: 'symbol' | 'praise' | 'score' | 'tag' | 'comment' =
    activeStampId.startsWith('praise_') || activeStampId.startsWith('cust_img_')
      ? 'praise'
      : activeCustomCmt
        ? 'comment'
        : activeCustomScore
          ? 'score'
          : activeCustomTag
            ? 'tag'
            : activeStamp?.category && activeStamp.category !== 'pin'
              ? activeStamp.category
              : 'symbol';

  const sameCategoryStamps: Array<{ id: string; label: string; color?: string; bg?: string; border?: string }> =
    activeStampCategory === 'praise'
      ? BUILTIN_PRAISE_STICKERS.map((art) => ({
          id: art.id,
          label: art.label.split('・')[1] ?? art.label,
          color: '#92400E',
          bg: '#FEFCE8',
          border: '#F59E0B',
        }))
      : activeStampCategory === 'symbol'
        ? STICKER_PALETTE.filter(
            (s) => s.category === 'symbol' && !s.id.startsWith('praise_'),
          ).map((s) => ({
            id: s.id,
            label: s.id === 'sym_typo_box' ? '□' : s.label,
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
              color: '#B55647',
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
                color: '#383B38',
                bg: '#F2F3F0',
                border: '#B8C9DF',
              })),
            ]
          : customComments.map((c) => ({
              id: c.id,
              label: c.text,
              color: '#B55647',
              bg: '#FFFFFF',
              border: '#CBD5E1',
            }));

  const hasColorSubBar =
    activeTool === 'pen' || activeTool === 'highlighter' || activeTool === 'text';
  const hasActionSubBar = activeTool === 'select' || activeTool === 'eraser';
  const hasStampSubBar = mode === 'grading' && activeTool === 'stamp' && sameCategoryStamps.length > 0;
  const showTier2 =
    openPopover !== 'stamp' && !subBarCollapsed && (hasColorSubBar || hasActionSubBar || hasStampSubBar);

  // Apple Notes 風格「自由懸浮小圓掣」：可拖去畫面任何位置（上下左右四角皆可），輕點展開、鬆手自動記住座標
  if (isDockMinimized) {
    const ActiveIcon =
      activeTool === 'highlighter'
        ? Highlighter
        : activeTool === 'eraser'
          ? Eraser
          : activeTool === 'text'
            ? Type
            : activeTool === 'select'
              ? MousePointer2
              : activeTool === 'pin'
                ? MessageSquarePlus
                : activeTool === 'stamp'
                  ? Stamp
                  : activeTool === 'zone'
                    ? SquareDashed
                    : activeTool === 'hand'
                      ? Hand
                      : PenLine;
    const activeAccentColor =
      activeTool === 'highlighter'
        ? highlighterColor
        : activeTool === 'pen' || activeTool === 'text'
          ? color
          : '#537B9C';

    const clampOrb = (x: number, y: number) => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      return {
        x: Math.max(12, Math.min(vw - 56, Math.round(x))),
        y: Math.max(64, Math.min(vh - 64, Math.round(y))),
      };
    };

    const defaultOrbPos = () => {
      const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
      const x =
        dockPosition === 'left' ? 20 : dockPosition === 'right' ? vw - 64 : Math.round(vw / 2 - 22);
      return clampOrb(x, vh - 76);
    };

    const pos = orbOffset ? clampOrb(orbOffset.x, orbOffset.y) : defaultOrbPos();

    // Apple Pencil Pro Squeeze 風格圓環快切清單（批改模式含貼紙印章共 7 個高頻工具）
    const radialItems: Array<{
      id: ToolType | 'undo';
      label: string;
      icon: typeof PenLine;
      accent?: string;
    }> =
      mode === 'grading'
        ? [
            { id: 'pen', label: '紅筆', icon: PenLine, accent: color },
            { id: 'highlighter', label: '螢光筆', icon: Highlighter, accent: highlighterColor },
            { id: 'eraser', label: '擦膠', icon: Eraser, accent: '#6C7278' },
            { id: 'stamp', label: '貼紙印章', icon: Stamp, accent: '#B55647' },
            { id: 'select', label: '選取', icon: MousePointer2, accent: '#355570' },
            { id: 'text', label: '文字', icon: Type, accent: color },
            { id: 'pin', label: '氣泡評語', icon: MessageSquarePlus, accent: '#B55647' },
          ]
        : [
            { id: 'pen', label: '批註筆', icon: PenLine, accent: color },
            { id: 'highlighter', label: '螢光筆', icon: Highlighter, accent: highlighterColor },
            { id: 'eraser', label: '擦膠', icon: Eraser, accent: '#6C7278' },
            { id: 'select', label: '選取', icon: MousePointer2, accent: '#355570' },
            { id: 'text', label: '文字', icon: Type, accent: color },
            { id: 'zone', label: '答題框', icon: SquareDashed, accent: '#537B9C' },
          ];

    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const wheelRadius = mode === 'grading' ? 72 : 66;
    const wheelCx = Math.max(wheelRadius + 30, Math.min(vw - wheelRadius - 30, pos.x + 22));
    const wheelCy = Math.max(wheelRadius + 64, Math.min(vh - wheelRadius - 36, pos.y + 22));

    const getRadialItemPos = (index: number) => {
      // 由正上方 (-90°) 順時針均勻排列 6 粒按鈕
      const angle = -Math.PI / 2 + (index / radialItems.length) * Math.PI * 2;
      return {
        x: wheelCx + Math.cos(angle) * wheelRadius,
        y: wheelCy + Math.sin(angle) * wheelRadius,
      };
    };

    const hitTestRadialIndex = (clientX: number, clientY: number): number | null => {
      const distFromCenter = Math.hypot(clientX - wheelCx, clientY - wheelCy);
      if (distFromCenter < 24 || distFromCenter > wheelRadius + 44) return null;
      let bestIdx: number | null = null;
      let bestDist = Infinity;
      for (let i = 0; i < radialItems.length; i++) {
        const pt = getRadialItemPos(i);
        const d = Math.hypot(clientX - pt.x, clientY - pt.y);
        if (d < bestDist && d <= 40) {
          bestDist = d;
          bestIdx = i;
        }
      }
      return bestIdx;
    };

    const activateRadialItem = (item: (typeof radialItems)[number]) => {
      if (item.id === 'undo') {
        onUndo();
      } else {
        onSelectTool(item.id);
      }
      setIsRadialOpen(false);
      setRadialHoverIdx(null);
    };

    return (
      <>
        {isRadialOpen && (
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              setIsRadialOpen(false);
              setRadialHoverIdx(null);
            }}
            className="fixed inset-0 z-39 bg-black/5"
          />
        )}

        {/* Apple Pencil Pro Squeeze 風格圓環快切盤 */}
        {isRadialOpen && (
          <div
            style={{ left: `${wheelCx}px`, top: `${wheelCy}px` }}
            className="pointer-events-none fixed z-45 -translate-x-1/2 -translate-y-1/2"
          >
            {/* 柔和半透明底環 */}
            <div
              style={{
                width: `${wheelRadius * 2 + 52}px`,
                height: `${wheelRadius * 2 + 52}px`,
              }}
              className="rounded-full border border-[#DCDCD5]/80 bg-white/80 shadow-[0_14px_40px_rgba(30,58,95,0.22)] backdrop-blur-xl"
            />
            {/* 中心即時工具提示字 */}
            <div className="absolute top-1/2 left-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-[#E6E5DF] bg-[#FAF9F6] px-1 text-center text-[10px] font-extrabold text-[#355570] shadow-inner">
              {radialHoverIdx !== null ? radialItems[radialHoverIdx]?.label : '滑選'}
            </div>

            {radialItems.map((item, idx) => {
              const Icon = item.icon;
              const angle = -Math.PI / 2 + (idx / radialItems.length) * Math.PI * 2;
              const ox = Math.cos(angle) * wheelRadius;
              const oy = Math.sin(angle) * wheelRadius;
              const isSelected = activeTool === item.id;
              const isHovered = radialHoverIdx === idx;
              return (
                <button
                  key={item.id}
                  type="button"
                  style={{
                    left: `calc(50% + ${ox.toFixed(1)}px)`,
                    top: `calc(50% + ${oy.toFixed(1)}px)`,
                  }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    activateRadialItem(item);
                  }}
                  title={item.label}
                  className={`pointer-events-auto absolute flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border shadow-md transition ${
                    isHovered
                      ? 'scale-120 border-[#537B9C] bg-[#537B9C] text-white shadow-lg'
                      : isSelected
                        ? 'scale-105 border-[#355570] bg-[#EBF2F7] text-[#355570]'
                        : 'border-[#E6E5DF] bg-white text-[#2F3330] hover:scale-110 hover:bg-[#F7F7F4]'
                  }`}
                >
                  <Icon
                    className="h-4.5 w-4.5"
                    style={!isHovered && item.accent ? { color: item.accent } : undefined}
                  />
                </button>
              );
            })}
          </div>
        )}

        <button
          type="button"
          style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
          onContextMenu={(e) => e.preventDefault()}
          onPointerDown={(e) => {
            e.stopPropagation();
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            clearOrbLongPress();
            orbDragRef.current = {
              startClientX: e.clientX,
              startClientY: e.clientY,
              originX: pos.x,
              originY: pos.y,
              moved: false,
              radialOpened: false,
            };
            // 長按 260ms 唔郁 → 彈出 Apple Pencil Squeeze 風格圓環快切盤
            orbLongPressTimerRef.current = window.setTimeout(() => {
              const drag = orbDragRef.current;
              if (drag && !drag.moved) {
                drag.radialOpened = true;
                setIsRadialOpen(true);
                setRadialHoverIdx(null);
              }
            }, 260);
          }}
          onPointerMove={(e) => {
            const drag = orbDragRef.current;
            if (!drag) return;
            e.stopPropagation();
            const dx = e.clientX - drag.startClientX;
            const dy = e.clientY - drag.startClientY;

            // 若已長按彈出圓環：手指／筆直接滑去目標工具即高亮預選（唔使放手再點）
            if (drag.radialOpened) {
              setRadialHoverIdx(hitTestRadialIndex(e.clientX, e.clientY));
              return;
            }

            if (Math.hypot(dx, dy) > 7) {
              drag.moved = true;
              clearOrbLongPress();
            }
            if (drag.moved) {
              setOrbOffset(clampOrb(drag.originX + dx, drag.originY + dy));
            }
          }}
          onPointerUp={(e) => {
            clearOrbLongPress();
            const drag = orbDragRef.current;
            orbDragRef.current = null;
            if (!drag) return;
            e.stopPropagation();

            if (drag.radialOpened) {
              const chosenIdx = hitTestRadialIndex(e.clientX, e.clientY);
              if (chosenIdx !== null && radialItems[chosenIdx]) {
                activateRadialItem(radialItems[chosenIdx]);
              }
              // 若原地放手（未滑去任何工具），保留圓環讓老師直接點選
              return;
            }

            if (drag.moved) {
              const finalPos = clampOrb(
                drag.originX + (e.clientX - drag.startClientX),
                drag.originY + (e.clientY - drag.startClientY),
              );
              setOrbOffset(finalPos);
              try {
                window.localStorage.setItem('alula_dock_orb_pos', JSON.stringify(finalPos));
              } catch {
                // 忽略
              }
              if (onChangeDockPosition && typeof window !== 'undefined') {
                const ratio = (finalPos.x + 22) / (window.innerWidth || 1024);
                const nextDock: DockPosition =
                  ratio < 0.34 ? 'left' : ratio > 0.66 ? 'right' : 'center';
                onChangeDockPosition(nextDock);
              }
            } else {
              toggleDockMinimized(false);
            }
          }}
          onPointerCancel={() => {
            clearOrbLongPress();
            orbDragRef.current = null;
          }}
          aria-label="輕點展開工具列｜長按彈出圓環快切工具｜拖曳自由移位"
          title="輕點：展開工具列｜長按：Apple Pencil 風格圓環快切工具｜拖曳：移去畫面任何角落"
          className="no-touch-select fixed z-40 flex h-11 w-11 cursor-grab touch-none items-center justify-center rounded-full border border-[#DCDCD5] bg-white/95 text-[#2F3330] shadow-[0_8px_24px_rgba(30,58,95,0.20)] backdrop-blur-xl transition-transform hover:scale-105 active:scale-95 active:cursor-grabbing"
        >
          <ActiveIcon className="h-5 w-5" style={{ color: activeAccentColor }} />
          <span
            className="absolute right-1.5 bottom-1.5 h-2.5 w-2.5 rounded-full border border-white shadow-2xs"
            style={{ backgroundColor: activeAccentColor }}
          />
        </button>
      </>
    );
  }

  const isSideDock = dockPosition === 'left' || dockPosition === 'right';
  const outerDockClass =
    dockPosition === 'left'
      ? `${contained ? 'absolute' : 'fixed'} top-2 bottom-12 left-2 z-30 flex flex-row-reverse items-center gap-1.5`
      : dockPosition === 'right'
        ? `${contained ? 'absolute' : 'fixed'} top-2 bottom-12 right-2 z-30 flex flex-row items-center gap-1.5`
        : `${contained ? 'absolute inset-x-0 bottom-3' : 'fixed inset-x-0 bottom-3.5'} z-30 flex flex-col items-center gap-2 px-3`;

  const dividerClass = isSideDock ? 'my-0.5 h-px w-4 bg-slate-200' : 'mx-0.5 h-5 w-px bg-slate-200';

  return (
    <div className={`pointer-events-none ${outerDockClass}`}>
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

      {/* 第二層（B）：筆／螢光筆／文字的直覺選色與粗幼條（側邊直排時自動轉為貼邊直排，絕不橫跨遮住文章） */}
      {showTier2 && hasColorSubBar && (
        <div
          className={`pointer-events-auto flex items-center rounded-2xl border border-slate-200/90 bg-white/95 shadow-[0_8px_24px_rgba(30,58,95,0.14)] backdrop-blur-xl ${
            isSideDock
              ? 'max-h-full flex-col gap-1.5 overflow-y-auto px-1.5 py-2'
              : 'flex-wrap gap-2 px-3 py-1.5'
          }`}
        >
          <div className={`flex items-center ${isSideDock ? 'flex-col gap-1' : 'gap-1.5'}`}>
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
                      ? 'scale-115 border-[#383B38] ring-2 ring-[#383B38]/25'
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
              <div className={isSideDock ? 'h-px w-4 bg-slate-200' : 'h-4 w-px bg-slate-200'} />
              <div className={`flex items-center gap-1 ${isSideDock ? 'flex-col' : ''}`}>
                {STROKE_WIDTH_PRESETS.map((preset) => {
                  const active = Math.abs(penWidthRatio - preset.ratio) < 0.0006;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      title={preset.name}
                      onClick={() => onSelectPenWidth(preset.ratio)}
                      className={`flex h-6 w-6 items-center justify-center rounded-lg transition ${
                        active ? 'bg-[#6C7278]' : 'bg-[#F2F2F7] hover:bg-slate-200'
                      }`}
                    >
                      <span
                        className={`rounded-full ${active ? 'bg-white' : 'bg-[#6C7278]'}`}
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
              <div className={isSideDock ? 'h-px w-4 bg-slate-200' : 'h-4 w-px bg-slate-200'} />
              <div className={`flex items-center gap-1 ${isSideDock ? 'flex-col' : ''}`}>
                {HIGHLIGHTER_WIDTH_PRESETS.map((preset) => {
                  const active = Math.abs(highlighterWidthRatio - preset.ratio) < 0.002;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      title={preset.name}
                      onClick={() => onSelectHighlighterWidth(preset.ratio)}
                      className={`flex h-6 w-6 items-center justify-center rounded-lg transition ${
                        active ? 'bg-[#6C7278]' : 'bg-[#F2F2F7] hover:bg-slate-200'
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

      {/* 第二層（C）：選取／橡皮擦上下文條（側邊停靠時直排貼邊，絕不橫跨遮住文章） */}
      {showTier2 && hasActionSubBar && (
        <div
          className={`pointer-events-auto flex items-center rounded-2xl border border-[#EAE4DA] bg-white/95 text-xs shadow-[0_8px_24px_rgba(28,25,23,0.10)] backdrop-blur-xl ${
            isSideDock ? 'flex-col gap-1.5 px-1.5 py-2' : 'gap-2 px-3 py-1.5'
          }`}
        >
          {!isSideDock && (
            <span className="text-[11px] font-semibold text-slate-500">
              {activeTool === 'select'
                ? '點選單一物件或拖曳框選範圍批次刪除'
                : '拖曳擦除筆跡'}
            </span>
          )}
          {onClearPage && (
            <>
              {!isSideDock && <div className="h-4 w-px bg-slate-200" />}
              {!confirmClear ? (
                <button
                  type="button"
                  disabled={!canClearPage}
                  onClick={() => setConfirmClear(true)}
                  title="清空本頁所有筆跡與批註"
                  className={`inline-flex items-center justify-center rounded-xl bg-[#FDECE9] text-[11px] font-bold text-[#B55647] transition hover:bg-[#FADBD5] disabled:opacity-40 ${
                    isSideDock ? 'flex-col gap-1 px-1.5 py-2' : 'gap-1 px-2.5 py-1'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span className={isSideDock ? '[writing-mode:vertical-rl] tracking-widest' : ''}>
                    清空全頁
                  </span>
                </button>
              ) : (
                <div className={`flex items-center gap-1 ${isSideDock ? 'flex-col' : ''}`}>
                  <span
                    className={`text-[11px] font-bold text-[#B55647] ${
                      isSideDock ? '[writing-mode:vertical-rl] tracking-wider' : ''
                    }`}
                  >
                    確定清空？
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      onClearPage();
                      setConfirmClear(false);
                    }}
                    className="rounded-lg bg-[#B55647] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-[#9E473A]"
                  >
                    確定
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

      {/* 第二層（D）：同類別貼紙速選條（側邊停靠時自動轉為貼邊直排，絕不橫跨遮住文章） */}
      {showTier2 && hasStampSubBar && (
        <div
          className={`pointer-events-auto flex items-center rounded-2xl border border-[#EAE4DA] bg-white/95 shadow-[0_8px_24px_rgba(28,25,23,0.10)] backdrop-blur-xl ${
            isSideDock
              ? 'max-h-full max-w-[116px] flex-col gap-1 overflow-y-auto px-1.5 py-2'
              : 'max-w-full flex-wrap gap-1.5 px-2.5 py-1.5'
          }`}
        >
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
                  borderColor: selected ? '#383B38' : st.border,
                }}
                className={`max-w-36 truncate rounded-xl border px-2.5 py-1 text-xs font-extrabold transition ${
                  selected ? 'scale-105 ring-2 ring-[#383B38]/25 shadow-2xs' : 'opacity-85 hover:opacity-100'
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

      {/* 第一層：精簡無文字圖示主工具列（置中＝底部橫排；靠左／靠右＝Apple Notes 風格緊湊側邊直排，上下留空絕不遮擋頂欄與翻頁掣） */}
      <div
        className={`pointer-events-auto flex items-center border border-[#EAE4DA] bg-white/95 shadow-[0_12px_32px_rgba(28,25,23,0.12)] backdrop-blur-xl ${
          isSideDock
            ? 'max-h-full flex-col gap-0.5 overflow-y-auto rounded-2xl px-1 py-1.5'
            : 'max-w-full flex-row gap-1 overflow-x-auto rounded-full px-2 py-1.5'
        }`}
      >
        {tools.map((item) => {
          const Icon = item.icon;
          const isActive = activeTool === item.id;
          const activeClass =
            item.accent === 'red'
              ? 'bg-[#B55647] text-white shadow-sm'
              : 'bg-[#6C7278] text-white shadow-sm';
          const idleClass =
            item.accent === 'ink'
              ? 'bg-[#F2F3F0] text-[#383B38] hover:bg-[#E8EAE5]'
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
                  ? 'bg-[#B55647] text-white shadow-sm'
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
              title={`點一下：直接用上次貼紙（${stampButtonLabel}）｜已啟用時再點：開啟完整貼紙庫`}
              className={`no-touch-select inline-flex h-9 shrink-0 items-center justify-center gap-1 rounded-full transition ${
                activeTool === 'stamp'
                  ? isSideDock
                    ? 'w-9 bg-[#B55647] text-white shadow-sm'
                    : 'bg-[#B55647] px-2.5 text-xs font-bold text-white shadow-sm'
                  : 'w-9 bg-[#FDECE9] text-[#9E473A] hover:bg-[#FADBD5]'
              }`}
            >
              <Stamp className="h-4.5 w-4.5 shrink-0" />
              {activeTool === 'stamp' && !isSideDock && (
                <span className="max-w-14 truncate text-[11px]">{stampButtonLabel}</span>
              )}
            </button>

            {/* 老師獨立「🖼 上載圖片」掣（與貼紙徹底分開，跟學生端一致，貼上後可自由移位與放大縮細） */}
            {onInsertCanvasImage && (
              <>
                <button
                  type="button"
                  disabled={uploadingCanvasImg}
                  onClick={() => {
                    onTogglePopover(null);
                    canvasImgInputRef.current?.click();
                  }}
                  aria-label="上載圖片貼上紙面"
                  title="上載圖片貼上紙面（可拖曳移位及放大縮細）"
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EBF2F7] text-[#355570] transition hover:bg-[#DFEAF2] disabled:opacity-50"
                >
                  <ImagePlus className="h-4.5 w-4.5" />
                </button>
                <input
                  ref={canvasImgInputRef}
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setUploadingCanvasImg(true);
                    try {
                      await onInsertCanvasImage(file);
                    } finally {
                      setUploadingCanvasImg(false);
                    }
                  }}
                  className="hidden"
                />
              </>
            )}
          </>
        )}

        {/* 若第二層暫時被收起，顯示一粒小箭咀隨時展開選色／清空／貼紙速選列 */}
        {subBarCollapsed && openPopover !== 'stamp' && (hasColorSubBar || hasActionSubBar || hasStampSubBar) && (
          <button
            type="button"
            onClick={() => setSubBarCollapsed(false)}
            aria-label="展開工具選項列"
            title="展開工具選項列（顏色／粗幼／清空全頁）"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-200 bg-white text-[#383B38] hover:bg-[#F2F3F0]"
          >
            <ChevronUp className="h-3.5 w-3.5" />
          </button>
        )}

        <div className={dividerClass} />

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
              ? 'bg-[#6C7278] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-200/60'
          }`}
        >
          <Hand className="h-4 w-4" />
        </button>

        {applePencilOnly && onToggleDoubleTapSwitch && !isSideDock && (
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
                ? 'bg-[#F2F3F0] text-[#383B38] ring-1 ring-[#383B38]/20'
                : 'bg-slate-100 text-slate-400 hover:text-slate-600'
            }`}
          >
            雙點切擦
          </button>
        )}

        <div className={dividerClass} />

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

        {/* 左／中／右停靠切換（靠左／靠右自動變成側邊直排工具列，置中為底部橫排） */}
        {onChangeDockPosition && (
          <>
            <div className={dividerClass} />
            <div
              className={`flex items-center rounded-full bg-slate-100 p-0.5 ${
                isSideDock ? 'flex-col' : 'flex-row'
              }`}
              title="工具列停靠位置（靠左直排／底部橫排／靠右直排）"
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
                        ? 'bg-[#6C7278] text-white shadow-2xs'
                        : 'text-slate-500 hover:text-[#383B38]'
                    }`}
                  >
                    <PIcon className="h-3.5 w-3.5" />
                  </button>
                );
              })}
            </div>
          </>
        )}

        {/* Apple Notes 風格「收埋縮細」掣：一鍵縮成小圓點不遮題目 */}
        <div className={dividerClass} />
        <button
          type="button"
          onClick={() => toggleDockMinimized(true)}
          aria-label="收起縮細工具列"
          title="收起工具列成小圓點（唔再遮擋題目；輕點小圓點可展開，左右拖曳可靠左／中／右）"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-200/70 hover:text-[#2F3330]"
        >
          <Minimize2 className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
