import {
  Eraser,
  Highlighter,
  MousePointer2,
  PenLine,
  Redo2,
  SquareDashed,
  Type,
  Undo2,
} from 'lucide-react';
import { INK_COLORS, type ToolType } from '@/core';
import { performMasterRedo, performMasterUndo } from '@/features/masterWorkspaceFlow';
import { useToolStore } from '@/store/useToolStore';

interface ToolItem {
  id: ToolType;
  label: string;
  icon: typeof PenLine;
  accent?: string;
}

const MASTER_TOOLS: readonly ToolItem[] = [
  { id: 'select', label: '選取', icon: MousePointer2 },
  { id: 'pen', label: '母版畫筆', icon: PenLine },
  { id: 'highlighter', label: '螢光筆', icon: Highlighter },
  { id: 'eraser', label: '橡皮擦', icon: Eraser },
  { id: 'text', label: '母版文字', icon: Type },
  { id: 'zone', label: '框選答題區', icon: SquareDashed, accent: 'indigo' },
];

export function MasterFloatingDock() {
  const activeTool = useToolStore((s) => s.activeTool);
  const color = useToolStore((s) => s.color);
  const openPopover = useToolStore((s) => s.openPopover);
  const canUndo = useToolStore((s) => s.canUndo);
  const canRedo = useToolStore((s) => s.canRedo);
  const nextUndoLabel = useToolStore((s) => s.nextUndoLabel);
  const nextRedoLabel = useToolStore((s) => s.nextRedoLabel);

  const setTool = useToolStore((s) => s.setTool);
  const setColor = useToolStore((s) => s.setColor);
  const setOpenPopover = useToolStore((s) => s.setOpenPopover);

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex flex-col items-center gap-2 px-3">
      {/* 上方彈出式選色盤（不常駐佔位） */}
      {openPopover === 'color' && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-xl backdrop-blur-md">
          {INK_COLORS.map((c) => {
            const selected = color === c.hex;
            return (
              <button
                key={c.hex}
                type="button"
                title={c.name}
                onClick={() => setColor(c.hex)}
                className={`h-7 w-7 rounded-full border-2 transition ${
                  selected
                    ? 'scale-110 border-slate-900 ring-2 ring-indigo-300'
                    : 'border-white shadow-xs hover:scale-105'
                }`}
                style={{ backgroundColor: c.hex }}
              />
            );
          })}
        </div>
      )}

      {/* Apple 風格分層主膠囊 */}
      <div className="pointer-events-auto flex max-w-full items-center gap-1 overflow-x-auto rounded-3xl border border-slate-200/90 bg-white/95 px-2.5 py-2 shadow-2xl backdrop-blur-md">
        {MASTER_TOOLS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTool === item.id;
          const isZone = item.accent === 'indigo';
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTool(item.id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-2xl px-3 py-2 text-xs font-bold transition ${
                isActive
                  ? isZone
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-900 text-white shadow-sm'
                  : isZone
                    ? 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100'
                    : 'text-slate-700 hover:bg-slate-100'
              }`}
            >
              <Icon className="h-4 w-4" />
              <span className="hidden sm:inline">{item.label}</span>
            </button>
          );
        })}

        <div className="mx-1 h-6 w-px bg-slate-200" />

        {/* 顏色點 */}
        <button
          type="button"
          onClick={() => setOpenPopover(openPopover === 'color' ? null : 'color')}
          title="選擇筆跡／文字顏色"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 transition hover:bg-slate-100"
        >
          <span
            className="h-4.5 w-4.5 rounded-full ring-2 ring-white shadow-xs"
            style={{ backgroundColor: color }}
          />
        </button>

        <div className="mx-1 h-6 w-px bg-slate-200" />

        {/* Undo / Redo */}
        <button
          type="button"
          disabled={!canUndo}
          onClick={performMasterUndo}
          title={nextUndoLabel ? `復原：${nextUndoLabel} (Cmd/Ctrl+Z)` : '復原 (Cmd/Ctrl+Z)'}
          className="rounded-xl p-2 text-slate-700 transition hover:bg-slate-100 disabled:opacity-30"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!canRedo}
          onClick={performMasterRedo}
          title={
            nextRedoLabel
              ? `重做：${nextRedoLabel} (Cmd/Ctrl+Shift+Z)`
              : '重做 (Cmd/Ctrl+Shift+Z)'
          }
          className="rounded-xl p-2 text-slate-700 transition hover:bg-slate-100 disabled:opacity-30"
        >
          <Redo2 className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
