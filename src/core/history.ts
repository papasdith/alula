/**
 * 通用 Undo / Redo Command Stack（§3.3）
 * 純 TypeScript 實作，零 DOM／零 React 依賴。
 * 涵蓋：畫筆、螢光筆、擦除、新增／移動／調整闊度／修改／刪除文字框、
 * 新增／移動／刪除貼紙、框選／調整／刪除答題區。
 */

export type HistoryActionKind =
  | 'stroke:add'
  | 'stroke:erase'
  | 'text:add'
  | 'text:move'
  | 'text:resize'
  | 'text:update'
  | 'text:delete'
  | 'sticker:add'
  | 'sticker:move'
  | 'sticker:delete'
  | 'zone:add'
  | 'zone:update'
  | 'zone:delete'
  | 'batch';

export interface HistoryCommand {
  readonly id: string;
  readonly kind: HistoryActionKind;
  /** 供 UI 提示使用（例如「復原：刪除貼紙」） */
  readonly label: string;
  /** 可選作用域識別鍵（例如 `${pageId}:${layer}`） */
  readonly scopeKey?: string;
  readonly timestamp: number;
  execute(): void;
  undo(): void;
}

export interface HistorySnapshot {
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  nextUndoLabel: string | null;
  nextRedoLabel: string | null;
}

export type HistoryListener = (snapshot: HistorySnapshot) => void;

export interface HistoryStackOptions {
  /** 最大歷史深度，避免長課堂 40+ 頁造成記憶體無限增長（預設 100） */
  maxDepth?: number;
}

export interface PushCommandOptions {
  /**
   * 是否在推入堆疊時立即執行 command.execute()（預設 true）。
   * 若呼叫端已在拖曳互動期間完成樂觀更新，可傳入 false 僅記錄復原／重做動作。
   */
  runExecute?: boolean;
}

let commandSeq = 0;

function nextCommandId(kind: HistoryActionKind): string {
  commandSeq += 1;
  return `cmd_${kind}_${Date.now()}_${commandSeq}`;
}

/** 建立單一可復原命令 */
export function createCommand(params: {
  kind: HistoryActionKind;
  label: string;
  scopeKey?: string;
  execute: () => void;
  undo: () => void;
}): HistoryCommand {
  return {
    id: nextCommandId(params.kind),
    kind: params.kind,
    label: params.label,
    scopeKey: params.scopeKey,
    timestamp: Date.now(),
    execute: params.execute,
    undo: params.undo,
  };
}

/**
 * 將多個命令合併為單一原子操作（例如一次橡皮擦拖曳擦掉多條筆畫，
 * 按一次 Cmd/Ctrl+Z 即完整還原該次拖曳擦除的全部筆畫）。
 */
export function createBatchCommand(
  label: string,
  commands: readonly HistoryCommand[],
  scopeKey?: string,
): HistoryCommand {
  const list = [...commands];
  return createCommand({
    kind: 'batch',
    label,
    scopeKey,
    execute: () => {
      for (let i = 0; i < list.length; i++) {
        list[i].execute();
      }
    },
    undo: () => {
      for (let i = list.length - 1; i >= 0; i--) {
        list[i].undo();
      }
    },
  });
}

export class HistoryStack {
  private readonly maxDepth: number;
  private undoStack: HistoryCommand[] = [];
  private redoStack: HistoryCommand[] = [];
  private listeners = new Set<HistoryListener>();

  constructor(options: HistoryStackOptions = {}) {
    this.maxDepth = Math.max(1, options.maxDepth ?? 100);
  }

  push(command: HistoryCommand, options: PushCommandOptions = {}): void {
    const runExecute = options.runExecute ?? true;
    if (runExecute) {
      command.execute();
    }
    this.undoStack.push(command);
    if (this.undoStack.length > this.maxDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.emit();
  }

  undo(): HistoryCommand | null {
    const command = this.undoStack.pop();
    if (!command) return null;
    command.undo();
    this.redoStack.push(command);
    this.emit();
    return command;
  }

  redo(): HistoryCommand | null {
    const command = this.redoStack.pop();
    if (!command) return null;
    command.execute();
    this.undoStack.push(command);
    this.emit();
    return command;
  }

  clear(): void {
    if (this.undoStack.length === 0 && this.redoStack.length === 0) return;
    this.undoStack = [];
    this.redoStack = [];
    this.emit();
  }

  getSnapshot(): HistorySnapshot {
    const topUndo = this.undoStack[this.undoStack.length - 1];
    const topRedo = this.redoStack[this.redoStack.length - 1];
    return {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoCount: this.undoStack.length,
      redoCount: this.redoStack.length,
      nextUndoLabel: topUndo ? topUndo.label : null,
      nextRedoLabel: topRedo ? topRedo.label : null,
    };
  }

  subscribe(listener: HistoryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    this.listeners.forEach((listener) => listener(snapshot));
  }
}

/**
 * 依作用域隔離的歷史管理器（例如每位學生或每頁獨立 Undo/Redo，
 * 避免老師切換學生／切換頁碼後誤把上一位學生的批改復原掉）。
 */
export class ScopedHistoryManager {
  private readonly maxDepthPerScope: number;
  private readonly stacks = new Map<string, HistoryStack>();

  constructor(maxDepthPerScope = 100) {
    this.maxDepthPerScope = maxDepthPerScope;
  }

  getStack(scopeKey: string): HistoryStack {
    let stack = this.stacks.get(scopeKey);
    if (!stack) {
      stack = new HistoryStack({ maxDepth: this.maxDepthPerScope });
      this.stacks.set(scopeKey, stack);
    }
    return stack;
  }

  clearScope(scopeKey: string): void {
    const stack = this.stacks.get(scopeKey);
    if (stack) {
      stack.clear();
      this.stacks.delete(scopeKey);
    }
  }

  clearAll(): void {
    this.stacks.forEach((stack) => stack.clear());
    this.stacks.clear();
  }
}
