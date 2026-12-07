import { create } from 'zustand';
import { INK_COLORS, STICKER_PALETTE, type ToolType } from '@/core';

export type DockPosition = 'left' | 'center' | 'right';

const DOCK_POS_STORAGE_KEY = 'markingboard_dock_position';
const PENCIL_ONLY_STORAGE_KEY = 'markingboard_apple_pencil_only';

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
  penWidthRatio: number;
  highlighterWidthRatio: number;
  activeStampId: string;
  applePencilOnly: boolean;
  dockPosition: DockPosition;
  openPopover: 'color' | 'stamp' | null;
  canUndo: boolean;
  canRedo: boolean;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;

  setTool: (tool: ToolType) => void;
  forceTool: (tool: ToolType) => void;
  setColor: (hex: string) => void;
  setPenWidthRatio: (ratio: number) => void;
  selectStamp: (stampId: string) => void;
  toggleApplePencilOnly: () => void;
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
  color: INK_COLORS[0].hex, // 預設硃砂批改紅 #D9381E
  penWidthRatio: 0.0034,
  highlighterWidthRatio: 0.018,
  activeStampId: STICKER_PALETTE[0].id,
  applePencilOnly: loadSavedApplePencilOnly(),
  dockPosition: loadSavedDockPosition(),
  openPopover: null,
  canUndo: false,
  canRedo: false,
  nextUndoLabel: null,
  nextRedoLabel: null,

  setTool: (tool) =>
    set((state) => ({
      // 再點一下已選中的工具按鈕 = 取消選取 = 變回「選取模式」(select)
      activeTool: tool !== 'select' && state.activeTool === tool ? 'select' : tool,
      openPopover: null,
    })),
  forceTool: (activeTool: ToolType) => set({ activeTool, openPopover: null }),
  setColor: (color) => set({ color }),
  setPenWidthRatio: (penWidthRatio) => set({ penWidthRatio }),
  selectStamp: (stampId) =>
    set((state) => {
      // 再點一次已啟用的同一張貼紙 = 取消蓋印，回到「選取模式」
      if (state.activeTool === 'stamp' && state.activeStampId === stampId) {
        return { activeTool: 'select', openPopover: null };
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
