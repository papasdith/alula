import { create } from 'zustand';
import { HIGHLIGHTER_COLORS, INK_COLORS, STICKER_PALETTE, type ToolType } from '@/core';

export type DockPosition = 'left' | 'center' | 'right';

const DOCK_POS_STORAGE_KEY = 'markingboard_dock_position';
const PENCIL_ONLY_STORAGE_KEY = 'markingboard_apple_pencil_only';
const DOUBLE_TAP_SWITCH_STORAGE_KEY = 'markingboard_double_tap_switch';
const STICKER_BG_STORAGE_KEY = 'alula_sticker_bg_style';
const PEN_WIDTH_STORAGE_KEY = 'alula_pen_width_ratio';
const HIGHLIGHTER_WIDTH_STORAGE_KEY = 'alula_highlighter_width_ratio';
const PEN_COLOR_STORAGE_KEY = 'alula_pen_color';
const HIGHLIGHTER_COLOR_STORAGE_KEY = 'alula_highlighter_color';

function loadSavedNumber(key: string, fallback: number, min: number, max: number): number {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    const n = Number(raw);
    if (Number.isFinite(n) && n >= min && n <= max) return n;
  } catch {
    // 忽略
  }
  return fallback;
}

function loadSavedHexColor(key: string, fallback: string): string {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (raw && /^#[0-9a-fA-F]{6}$/.test(raw)) return raw;
  } catch {
    // 忽略
  }
  return fallback;
}

function loadSavedStickerBgStyle(): 'solid' | 'transparent' {
  if (typeof window === 'undefined') return 'solid';
  try {
    const raw = window.localStorage.getItem(STICKER_BG_STORAGE_KEY);
    if (raw === 'transparent' || raw === 'solid') return raw;
  } catch {
    // 忽略
  }
  return 'solid';
}

function detectIPadDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPad/i.test(ua)) return true;
  // iPadOS 13+ Safari 預設回報為 Macintosh，搭配多點觸控即可準確辨識 iPad
  return /Macintosh/i.test(ua) && typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints > 1;
}

function loadSavedApplePencilOnly(): boolean {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(PENCIL_ONLY_STORAGE_KEY);
      if (raw === 'true') return true;
      if (raw === 'false') return false;
    } catch {
      // 忽略隱私模式讀寫限制
    }
  }
  return detectIPadDevice();
}

function loadSavedDoubleTapSwitch(): boolean {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(DOUBLE_TAP_SWITCH_STORAGE_KEY);
      if (raw === 'true') return true;
      if (raw === 'false') return false;
    } catch {
      // 忽略隱私模式讀寫限制
    }
  }
  return true;
}

function loadSavedDockPosition(): DockPosition {
  if (typeof window === 'undefined') return 'center';
  try {
    const raw = window.localStorage.getItem(DOCK_POS_STORAGE_KEY);
    if (raw === 'left' || raw === 'center' || raw === 'right') return raw;
  } catch {
    // 忽略隱私模式讀寫限制
  }
  return 'center';
}

export interface ToolState {
  activeTool: ToolType;
  color: string;
  highlighterColor: string;
  penWidthRatio: number;
  highlighterWidthRatio: number;
  activeStampId: string;
  stickerBgStyle: 'solid' | 'transparent';
  applePencilOnly: boolean;
  doubleTapSwitchEnabled: boolean;
  dockPosition: DockPosition;
  openPopover: 'color' | 'stamp' | null;
  canUndo: boolean;
  canRedo: boolean;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;

  setTool: (tool: ToolType) => void;
  forceTool: (tool: ToolType) => void;
  setColor: (hex: string) => void;
  setHighlighterColor: (hex: string) => void;
  setPenWidthRatio: (ratio: number) => void;
  setHighlighterWidthRatio: (ratio: number) => void;
  selectStamp: (stampId: string) => void;
  setStickerBgStyle: (style: 'solid' | 'transparent') => void;
  toggleApplePencilOnly: () => void;
  toggleDoubleTapSwitch: () => void;
  quickSwitchPenEraser: () => ToolType;
  setDockPosition: (pos: DockPosition) => void;
  setOpenPopover: (popover: 'color' | 'stamp' | null) => void;
  syncHistoryState: (snapshot: {
    canUndo: boolean;
    canRedo: boolean;
    nextUndoLabel: string | null;
    nextRedoLabel: string | null;
  }) => void;
}

export const useToolStore = create<ToolState>((set) => ({
  activeTool: 'pen',
  color: loadSavedHexColor(PEN_COLOR_STORAGE_KEY, INK_COLORS[0].hex), // 預設硃砂批改紅 #D9381E，並記憶上次色調
  highlighterColor: loadSavedHexColor(HIGHLIGHTER_COLOR_STORAGE_KEY, HIGHLIGHTER_COLORS[0].hex),
  penWidthRatio: loadSavedNumber(PEN_WIDTH_STORAGE_KEY, 0.0034, 0.001, 0.04),
  highlighterWidthRatio: loadSavedNumber(HIGHLIGHTER_WIDTH_STORAGE_KEY, 0.02, 0.005, 0.08),
  activeStampId: STICKER_PALETTE[0].id,
  stickerBgStyle: loadSavedStickerBgStyle(),
  applePencilOnly: loadSavedApplePencilOnly(),
  doubleTapSwitchEnabled: loadSavedDoubleTapSwitch(),
  dockPosition: loadSavedDockPosition(),
  openPopover: null,
  canUndo: false,
  canRedo: false,
  nextUndoLabel: null,
  nextRedoLabel: null,

  setTool: (tool) =>
    set((state) => ({
      // 再點一下已選中的工具按鈕 = 取消選取 = 進入「免誤觸瀏覽模式」(hand，全部工具未選中)
      activeTool: state.activeTool === tool ? 'hand' : tool,
      openPopover: null,
    })),
  forceTool: (activeTool: ToolType) => set({ activeTool, openPopover: null }),
  setColor: (color) => {
    try {
      window.localStorage.setItem(PEN_COLOR_STORAGE_KEY, color);
    } catch {
      // 忽略
    }
    set({ color });
  },
  setHighlighterColor: (highlighterColor) => {
    try {
      window.localStorage.setItem(HIGHLIGHTER_COLOR_STORAGE_KEY, highlighterColor);
    } catch {
      // 忽略
    }
    set({ highlighterColor });
  },
  setPenWidthRatio: (penWidthRatio) => {
    try {
      window.localStorage.setItem(PEN_WIDTH_STORAGE_KEY, String(penWidthRatio));
    } catch {
      // 忽略
    }
    set({ penWidthRatio });
  },
  setHighlighterWidthRatio: (highlighterWidthRatio) => {
    try {
      window.localStorage.setItem(HIGHLIGHTER_WIDTH_STORAGE_KEY, String(highlighterWidthRatio));
    } catch {
      // 忽略
    }
    set({ highlighterWidthRatio });
  },
  setStickerBgStyle: (stickerBgStyle) => {
    try {
      window.localStorage.setItem(STICKER_BG_STORAGE_KEY, stickerBgStyle);
    } catch {
      // 忽略
    }
    set({ stickerBgStyle });
  },
  selectStamp: (stampId) =>
    set((state) => {
      // 再點一次已啟用的同一張貼紙 = 取消蓋印，回到「免誤觸瀏覽模式」
      if (state.activeTool === 'stamp' && state.activeStampId === stampId) {
        return { activeTool: 'hand', openPopover: null };
      }
      return { activeStampId: stampId, activeTool: 'stamp', openPopover: null };
    }),
  toggleApplePencilOnly: () =>
    set((s) => {
      const next = !s.applePencilOnly;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(PENCIL_ONLY_STORAGE_KEY, String(next));
        } catch {
          // 忽略
        }
      }
      return { applePencilOnly: next };
    }),
  toggleDoubleTapSwitch: () =>
    set((s) => {
      const next = !s.doubleTapSwitchEnabled;
      if (typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(DOUBLE_TAP_SWITCH_STORAGE_KEY, String(next));
        } catch {
          // 忽略
        }
      }
      return { doubleTapSwitchEnabled: next };
    }),
  quickSwitchPenEraser: () => {
    let nextTool: ToolType = 'pen';
    set((s) => {
      // 永遠優先切入「批改筆」模式；只有目前正在使用畫筆／螢光筆時才切去「橡皮擦」
      nextTool = s.activeTool === 'pen' || s.activeTool === 'highlighter' ? 'eraser' : 'pen';
      return { activeTool: nextTool, openPopover: null };
    });
    return nextTool;
  },
  setDockPosition: (dockPosition) => {
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(DOCK_POS_STORAGE_KEY, dockPosition);
      } catch {
        // 忽略
      }
    }
    set({ dockPosition });
  },
  setOpenPopover: (openPopover) => set({ openPopover }),
  syncHistoryState: (snapshot) => set(snapshot),
}));
