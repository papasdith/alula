import { useEffect } from 'react';
import { ScopedHistoryManager } from '@/core';
import { useToolStore } from '@/store/useToolStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

/** 依頁碼與學生獨立隔離的復原／重做管理器 */
export const workspaceHistory = new ScopedHistoryManager(100);

export function syncHistoryUi(scopeKey: string): void {
  const stack = workspaceHistory.getStack(scopeKey);
  useToolStore.getState().syncHistoryState(stack.getSnapshot());
}

export function runScopedUndo(scopeKey: string): void {
  const undone = workspaceHistory.getStack(scopeKey).undo();
  syncHistoryUi(scopeKey);
  if (undone) {
    useWorkspaceStore.getState().showToast(`已復原：${undone.label}`, 'info');
  }
}

export function runScopedRedo(scopeKey: string): void {
  const redone = workspaceHistory.getStack(scopeKey).redo();
  syncHistoryUi(scopeKey);
  if (redone) {
    useWorkspaceStore.getState().showToast(`已重做：${redone.label}`, 'info');
  }
}

/** 綁定 Cmd/Ctrl+Z、Cmd/Ctrl+Shift+Z 與 Esc 退出連續蓋印模式（避開輸入框與中文 IME 組字） */
export function useCanvasKeyboardShortcuts(scopeKey: string): void {
  useEffect(() => {
    syncHistoryUi(scopeKey);
  }, [scopeKey]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      if (e.key === 'Escape') {
        const tool = useToolStore.getState();
        if (tool.activeTool === 'stamp' || tool.activeTool === 'zone') {
          tool.setTool('select');
          useWorkspaceStore.getState().showToast('已切換回「選取」模式', 'info');
        } else if (tool.openPopover) {
          tool.setOpenPopover(null);
        }
        return;
      }

      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      if (e.shiftKey) {
        runScopedRedo(scopeKey);
      } else {
        runScopedUndo(scopeKey);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [scopeKey]);
}
