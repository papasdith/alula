import { create } from 'zustand';
import { INK_COLORS, type ToolType } from '@/core';

export interface ToolState {
  activeTool: ToolType;
  color: string;
  penWidthRatio: number;
  highlighterWidthRatio: number;
  openPopover: 'color' | null;
  canUndo: boolean;
  canRedo: boolean;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;

  setTool: (tool: ToolType) => void;
  setColor: (hex: string) => void;
  setPenWidthRatio: (ratio: number) => void;
  setOpenPopover: (popover: 'color' | null) => void;
  syncHistoryState: (snapshot: {
    canUndo: boolean;
    canRedo: boolean;
    nextUndoLabel: string | null;
    nextRedoLabel: string | null;
  }) => void;
}

export const useToolStore = create<ToolState>((set) => ({
  activeTool: 'pen',
  color: INK_COLORS[2].hex, // 預設批改紅／解題紅
  penWidthRatio: 0.0032,
  highlighterWidthRatio: 0.018,
  openPopover: null,
  canUndo: false,
  canRedo: false,
  nextUndoLabel: null,
  nextRedoLabel: null,

  setTool: (activeTool) => set({ activeTool, openPopover: null }),
  setColor: (color) => set({ color, openPopover: null }),
  setPenWidthRatio: (penWidthRatio) => set({ penWidthRatio }),
  setOpenPopover: (openPopover) => set({ openPopover }),
  syncHistoryState: (snapshot) => set(snapshot),
}));
