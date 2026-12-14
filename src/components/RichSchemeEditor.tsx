import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bold,
  Eraser,
  List,
  Maximize2,
  Minimize2,
  Redo2,
  Table2,
  Trash2,
  Undo2,
} from 'lucide-react';

/** 將現有 Markdown（表格／點列／粗體）轉為乾淨 HTML 供所見即所得編輯器初始化 */
function markdownToInitialHtml(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/<(?:table|ul|ol|p|div|strong|span|br)\b/i.test(trimmed)) {
    return trimmed;
  }

  const escapeHtml = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const inlineMd = (s: string) =>
    escapeHtml(s)
      .replace(/&lt;br\s*\/?&gt;/gi, '<br>')
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>');

  const lines = trimmed.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trim();
    if (!line) {
      i += 1;
      continue;
    }

    if (
      line.includes('|') &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|/.test(lines[i + 1].trim())
    ) {
      const splitRow = (r: string) =>
        r
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => inlineMd(c.trim()));
      const headers = splitRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        bodyRows.push(splitRow(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead>`;
      const tbody = `<tbody>${bodyRows
        .map((r) => `<tr>${headers.map((_, ci) => `<td>${r[ci] ?? ''}</td>`).join('')}</tr>`)
        .join('')}</tbody>`;
      out.push(`<table>${thead}${tbody}</table>`);
      continue;
    }

    if (/^[-*•]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(`<li>${inlineMd(lines[i].trim().replace(/^[-*•]\s+/, ''))}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    out.push(`<p>${inlineMd(line)}</p>`);
    i += 1;
  }

  return out.join('');
}

/** 清理貼上自 Word / 網頁的雜亂樣式，只保留乾淨文字、換行、清單與表格結構，徹底防止 Cut/Paste 移位 */
function cleanPastedHtml(rawHtml: string): string {
  const parser = new DOMParser();
  const doc = parser.parseFromString(rawHtml, 'text/html');
  const ALLOWED = new Set([
    'P',
    'BR',
    'STRONG',
    'B',
    'EM',
    'I',
    'UL',
    'OL',
    'LI',
    'TABLE',
    'THEAD',
    'TBODY',
    'TR',
    'TH',
    'TD',
  ]);

  const walk = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.textContent ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as HTMLElement;
    const tag = el.tagName.toUpperCase();
    if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'META' || tag === 'LINK') return '';
    const inner = Array.from(el.childNodes).map(walk).join('');
    if (tag === 'BR') return '<br>';
    if (ALLOWED.has(tag)) {
      const lower = tag.toLowerCase();
      return `<${lower}>${inner}</${lower}>`;
    }
    if (tag === 'DIV' || /^H[1-6]$/.test(tag)) {
      return inner.trim() ? `<p>${inner}</p>` : '';
    }
    return inner;
  };

  return Array.from(doc.body.childNodes).map(walk).join('');
}

export interface RichSchemeEditorProps {
  value: string;
  label?: string;
  placeholder?: string;
  onChange: (nextHtml: string) => void;
}

/**
 * 專為習慣 Word 的老師設計的「即見即所得」編輯器：
 * - 完整自帶 Undo / Redo 歷史（支援 Cmd/Ctrl+Z、Cmd/Ctrl+Shift+Z 及按鈕）
 * - 光標放於表格任何格仔，即可按「上插列／下插列／刪此列／左插欄／右插欄／刪此欄」
 * - 攔截並淨化 Cut / Paste，保留結構且絕不移位變形
 * - 支援一鍵「⛶ 放大全螢幕編輯」，大畫面寬闊順手修改
 */
export function RichSchemeEditor({
  value,
  label,
  placeholder = '直接輸入內容，按 Enter 換行...',
  onChange,
}: RichSchemeEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const initializedRef = useRef(false);
  const lastEmittedRef = useRef<string>(value);

  // 獨立 Undo / Redo 歷史棧（確保表格增刪列欄與文字編輯皆可 100% 復原）
  const historyRef = useRef<string[]>([]);
  const historyIdxRef = useRef<number>(-1);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [inTable, setInTable] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [hoverGrid, setHoverGrid] = useState<{ rows: number; cols: number }>({ rows: 3, cols: 2 });
  const savedRangeRef = useRef<Range | null>(null);

  const syncUndoFlags = () => {
    setCanUndo(historyIdxRef.current > 0);
    setCanRedo(historyIdxRef.current < historyRef.current.length - 1);
  };

  const pushHistory = useCallback((html: string) => {
    const stack = historyRef.current;
    const idx = historyIdxRef.current;
    if (idx >= 0 && stack[idx] === html) return;
    const nextStack = stack.slice(0, idx + 1);
    nextStack.push(html);
    if (nextStack.length > 60) nextStack.shift();
    historyRef.current = nextStack;
    historyIdxRef.current = nextStack.length - 1;
    syncUndoFlags();
  }, []);

  // 初次掛載或外部（例如 AI 局部更新）大幅變更值時同步
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (initializedRef.current && value === lastEmittedRef.current) return;
    const html = markdownToInitialHtml(value);
    el.innerHTML = html;
    initializedRef.current = true;
    lastEmittedRef.current = value;
    historyRef.current = [html];
    historyIdxRef.current = 0;
    syncUndoFlags();
  }, [value]);

  const emitChange = useCallback(
    (recordHistory = true) => {
      const el = editorRef.current;
      if (!el) return;
      const html = el.innerHTML;
      const isEffectivelyEmpty =
        el.textContent?.trim() === '' && !el.querySelector('table, ul, ol');
      const finalVal = isEffectivelyEmpty ? '' : html;
      lastEmittedRef.current = finalVal;
      if (recordHistory) pushHistory(finalVal);
      onChange(finalVal);
    },
    [onChange, pushHistory],
  );

  const handleUndo = useCallback(() => {
    if (historyIdxRef.current <= 0) return;
    historyIdxRef.current -= 1;
    const html = historyRef.current[historyIdxRef.current] ?? '';
    if (editorRef.current) editorRef.current.innerHTML = html;
    lastEmittedRef.current = html;
    syncUndoFlags();
    onChange(html);
  }, [onChange]);

  const handleRedo = useCallback(() => {
    if (historyIdxRef.current >= historyRef.current.length - 1) return;
    historyIdxRef.current += 1;
    const html = historyRef.current[historyIdxRef.current] ?? '';
    if (editorRef.current) editorRef.current.innerHTML = html;
    lastEmittedRef.current = html;
    syncUndoFlags();
    onChange(html);
  }, [onChange]);

  const getActiveCellContext = (): {
    table: HTMLTableElement;
    row: HTMLTableRowElement;
    cell: HTMLTableCellElement;
    colIndex: number;
  } | null => {
    const el = editorRef.current;
    if (!el) return null;
    const sel = window.getSelection();
    let node: Node | null = sel?.anchorNode ?? null;
    let cell: HTMLTableCellElement | null = null;
    let row: HTMLTableRowElement | null = null;
    let table: HTMLTableElement | null = null;
    while (node && node !== el) {
      if (!cell && (node instanceof HTMLTableCellElement)) cell = node;
      if (!row && node instanceof HTMLTableRowElement) row = node;
      if (!table && node instanceof HTMLTableElement) table = node;
      node = node.parentNode;
    }
    if (!table || !row || !cell) return null;
    return { table, row, cell, colIndex: cell.cellIndex };
  };

  const refreshSelectionContext = () => {
    setInTable(Boolean(getActiveCellContext()));
  };

  const exec = (cmd: string, arg?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, arg);
    emitChange(true);
    refreshSelectionContext();
  };

  const saveCurrentSelection = () => {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && editorRef.current?.contains(sel.anchorNode)) {
      savedRangeRef.current = sel.getRangeAt(0).cloneRange();
    }
  };

  const insertTableWithSize = (rows: number, cols: number) => {
    const el = editorRef.current;
    if (!el) return;
    el.focus();
    const sel = window.getSelection();
    if (sel && savedRangeRef.current) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }

    const headerCells = Array.from({ length: cols }, (_, ci) => {
      if (cols === 2 && ci === 0) return '<th>得分</th>';
      if (cols === 2 && ci === 1) return '<th>評分準則</th>';
      return `<th>標題 ${ci + 1}</th>`;
    }).join('');
    const bodyRowCount = Math.max(1, rows - 1);
    const bodyRows = Array.from({ length: bodyRowCount }, () => {
      const tds = Array.from({ length: cols }, () => '<td><br></td>').join('');
      return `<tr>${tds}</tr>`;
    }).join('');

    const html = `<table><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table><p><br></p>`;
    document.execCommand('insertHTML', false, html);
    setTablePickerOpen(false);
    emitChange(true);
    refreshSelectionContext();
  };

  const deleteWholeTable = () => {
    const ctx = getActiveCellContext();
    if (!ctx) return;
    ctx.table.remove();
    setInTable(false);
    emitChange(true);
  };

  const insertRowRelative = (position: 'above' | 'below') => {
    const ctx = getActiveCellContext();
    if (!ctx) return;
    const colCount = Math.max(1, ctx.row.cells.length);
    const isInThead = ctx.row.parentElement?.tagName === 'THEAD';
    const targetParent = isInThead
      ? (ctx.table.tBodies[0] ?? ctx.table.createTBody())
      : (ctx.row.parentElement as HTMLTableSectionElement);
    const newTr = document.createElement('tr');
    for (let i = 0; i < colCount; i++) {
      const td = document.createElement('td');
      td.innerHTML = '<br>';
      newTr.appendChild(td);
    }
    if (isInThead) {
      targetParent.insertBefore(newTr, targetParent.firstChild);
    } else if (position === 'above') {
      targetParent.insertBefore(newTr, ctx.row);
    } else {
      targetParent.insertBefore(newTr, ctx.row.nextSibling);
    }
    emitChange(true);
  };

  const deleteCurrentRow = () => {
    const ctx = getActiveCellContext();
    if (!ctx) return;
    if (ctx.table.rows.length <= 1) {
      ctx.table.remove();
      setInTable(false);
    } else {
      ctx.row.remove();
    }
    emitChange(true);
  };

  const insertColumnRelative = (side: 'left' | 'right') => {
    const ctx = getActiveCellContext();
    if (!ctx) return;
    const targetIdx = side === 'left' ? ctx.colIndex : ctx.colIndex + 1;
    Array.from(ctx.table.rows).forEach((r, rIdx) => {
      const isHeader = r.parentElement?.tagName === 'THEAD' || rIdx === 0;
      const newCell = document.createElement(isHeader ? 'th' : 'td');
      newCell.innerHTML = isHeader ? '新欄' : '<br>';
      const refCell = r.cells[targetIdx] ?? null;
      r.insertBefore(newCell, refCell);
    });
    emitChange(true);
  };

  const deleteCurrentColumn = () => {
    const ctx = getActiveCellContext();
    if (!ctx) return;
    const maxCols = ctx.table.rows[0]?.cells.length ?? 0;
    if (maxCols <= 1) {
      ctx.table.remove();
      setInTable(false);
    } else {
      Array.from(ctx.table.rows).forEach((r) => {
        if (r.cells[ctx.colIndex]) r.deleteCell(ctx.colIndex);
      });
    }
    emitChange(true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Tab') {
      const ctx = getActiveCellContext();
      if (ctx) {
        e.preventDefault();
        const allCells = Array.from(ctx.table.querySelectorAll<HTMLTableCellElement>('th, td'));
        const curIdx = allCells.indexOf(ctx.cell);
        const nextIdx = e.shiftKey ? curIdx - 1 : curIdx + 1;
        if (nextIdx >= 0 && nextIdx < allCells.length) {
          const target = allCells[nextIdx];
          const range = document.createRange();
          range.selectNodeContents(target);
          range.collapse(false);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(range);
        } else if (!e.shiftKey && nextIdx >= allCells.length) {
          insertRowRelative('below');
        }
        return;
      }
    }

    if ((e.metaKey || e.ctrlKey) && !e.altKey) {
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        handleUndo();
        return;
      }
      if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        e.stopPropagation();
        handleRedo();
        return;
      }
    }
    if (e.key === 'Escape' && isFullscreen) {
      e.preventDefault();
      e.stopPropagation();
      setIsFullscreen(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const htmlData = e.clipboardData.getData('text/html');
    const textData = e.clipboardData.getData('text/plain');
    if (htmlData) {
      const cleaned = cleanPastedHtml(htmlData);
      document.execCommand('insertHTML', false, cleaned);
    } else if (textData) {
      const escaped = textData
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/\r\n/g, '\n')
        .replace(/\n/g, '<br>');
      document.execCommand('insertHTML', false, escaped);
    }
    emitChange(true);
    refreshSelectionContext();
  };

  const editorBody = (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-[70] flex flex-col bg-[#F2F2F7] p-3 sm:p-6'
          : 'overflow-visible rounded-xl border border-slate-300 bg-white focus-within:border-[#383B38]'
      }
    >
      <div
        className={
          isFullscreen
            ? 'mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl'
            : 'flex flex-col'
        }
      >
        {isFullscreen && (
          <div className="flex items-center justify-between border-b border-slate-100 bg-[#FCF9F1] px-5 py-3">
            <span className="text-sm font-extrabold text-[#383B38]">
              {label ? `全螢幕編輯：${label}` : '全螢幕評分準則編輯器'}
            </span>
            <button
              type="button"
              onClick={() => setIsFullscreen(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#666B70] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#555A5F]"
            >
              <Minimize2 className="h-3.5 w-3.5" />
              完成並退出全螢幕
            </button>
          </div>
        )}

        {/* 主格式工具列（支援復原／重做／清單／表格／粗體／字色／全螢幕） */}
        <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-[#F8F9FB] px-2.5 py-1.5 text-[11px] font-bold">
          <button
            type="button"
            disabled={!canUndo}
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleUndo}
            title="復原（Cmd/Ctrl+Z）"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-[#F2F3F0] hover:text-[#383B38] disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            disabled={!canRedo}
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleRedo}
            title="重做（Cmd/Ctrl+Shift+Z）"
            className="rounded-lg border border-slate-200 bg-white p-1.5 text-slate-700 hover:bg-[#F2F3F0] hover:text-[#383B38] disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>

          <div className="mx-0.5 h-4 w-px bg-slate-200" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('insertUnorderedList')}
            title="點列清單"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-[#F2F3F0] hover:text-[#383B38]"
          >
            <List className="h-3.5 w-3.5" />
            清單
          </button>
          <div className="relative">
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                saveCurrentSelection();
              }}
              onClick={() => setTablePickerOpen((v) => !v)}
              title="點選格仔插入任意大小表格"
              className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 transition ${
                tablePickerOpen
                  ? 'border-[#383B38] bg-[#F2F3F0] text-[#383B38]'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-[#F2F3F0] hover:text-[#383B38]'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" />
              表格
            </button>

            {tablePickerOpen && (
              <div
                onMouseDown={(e) => e.preventDefault()}
                className="absolute top-full left-0 z-50 mt-1.5 w-52 rounded-2xl border border-slate-200 bg-white p-3 shadow-xl space-y-2.5"
              >
                <button
                  type="button"
                  onClick={() => insertTableWithSize(4, 2)}
                  className="w-full rounded-xl bg-[#FEF6E7] px-2.5 py-1.5 text-[11px] font-extrabold text-[#9A5B13] ring-1 ring-[#F3D299] hover:bg-[#FCECC8]"
                >
                  一鍵插入 DSE 給分表（2欄）
                </button>
                <div className="border-t border-slate-100 pt-2">
                  <p className="mb-1.5 text-center text-[11px] font-bold text-[#383B38]">
                    自訂格仔：{hoverGrid.rows} 行 × {hoverGrid.cols} 欄
                  </p>
                  <div className="grid grid-cols-6 gap-1">
                    {Array.from({ length: 36 }, (_, idx) => {
                      const r = Math.floor(idx / 6) + 1;
                      const c = (idx % 6) + 1;
                      const active = r <= hoverGrid.rows && c <= hoverGrid.cols;
                      return (
                        <button
                          key={idx}
                          type="button"
                          onMouseEnter={() => setHoverGrid({ rows: r, cols: c })}
                          onClick={() => insertTableWithSize(r, c)}
                          className={`h-5 w-full rounded border transition ${
                            active
                              ? 'border-[#383B38] bg-[#E8EAE5]'
                              : 'border-slate-200 bg-[#F8F9FB] hover:border-slate-300'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="mx-0.5 h-4 w-px bg-slate-200" />

          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('bold')}
            title="粗體"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-[#F2F3F0] hover:text-[#383B38]"
          >
            <Bold className="h-3.5 w-3.5" />
            粗體
          </button>
          {(
            [
              { color: '#B55647', label: '紅' },
              { color: '#383B38', label: '藍' },
              { color: '#2D6A4F', label: '綠' },
              { color: '#1C2430', label: '黑' },
            ] as const
          ).map((c) => (
            <button
              key={c.color}
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => exec('foreColor', c.color)}
              title={`反白文字後點選變${c.label}色`}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-slate-700 hover:bg-slate-100"
            >
              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.color }} />
              {c.label}
            </button>
          ))}
          <button
            type="button"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => exec('removeFormat')}
            title="清除選取文字格式"
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
          >
            <Eraser className="h-3 w-3" />
            清格式
          </button>

          {!isFullscreen && (
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setIsFullscreen(true)}
              title="放大至全螢幕大視窗編輯（好改好多）"
              className="ml-auto inline-flex items-center gap-1 rounded-lg bg-[#F2F3F0] px-2.5 py-1 text-[#383B38] hover:bg-[#E8EAE5]"
            >
              <Maximize2 className="h-3 w-3" />
              放大編輯
            </button>
          )}
        </div>

        {/* 光標位於表格內時出現的 Word 級表格操作列（精準於光標所在列／欄插入或刪除） */}
        {inTable && (
          <div className="flex flex-wrap items-center gap-1 border-b border-[#E5DEC9] bg-[#FCF9F1] px-2.5 py-1.5 text-[11px] font-bold text-[#9A5B13]">
            <span className="mr-1 text-[10px] font-extrabold text-[#383B38]">表格操作：</span>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertRowRelative('above')}
              className="rounded-md border border-[#E5DEC9] bg-white px-2 py-0.5 hover:bg-[#FEF6E7]"
            >
              上方插列
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertRowRelative('below')}
              className="rounded-md border border-[#E5DEC9] bg-white px-2 py-0.5 hover:bg-[#FEF6E7]"
            >
              下方插列
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertColumnRelative('left')}
              className="rounded-md border border-[#E5DEC9] bg-white px-2 py-0.5 hover:bg-[#FEF6E7]"
            >
              左側插欄
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => insertColumnRelative('right')}
              className="rounded-md border border-[#E5DEC9] bg-white px-2 py-0.5 hover:bg-[#FEF6E7]"
            >
              右側插欄
            </button>
            <div className="mx-0.5 h-3.5 w-px bg-[#E5DEC9]" />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={deleteCurrentRow}
              className="inline-flex items-center gap-0.5 rounded-md border border-[#F5B5A9] bg-white px-2 py-0.5 text-[#B55647] hover:bg-[#FDECE9]"
            >
              <Trash2 className="h-3 w-3" />
              刪此列
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={deleteCurrentColumn}
              className="inline-flex items-center gap-0.5 rounded-md border border-[#F5B5A9] bg-white px-2 py-0.5 text-[#B55647] hover:bg-[#FDECE9]"
            >
              <Trash2 className="h-3 w-3" />
              刪此欄
            </button>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={deleteWholeTable}
              className="inline-flex items-center gap-0.5 rounded-md border border-[#F5B5A9] bg-[#FDECE9] px-2 py-0.5 text-[#9E473A] hover:bg-[#FADBD5]"
            >
              <Trash2 className="h-3 w-3" />
              刪表格
            </button>
            <span className="ml-auto hidden text-[10px] font-semibold text-slate-400 sm:inline">
              Tab 跳下一格
            </span>
          </div>
        )}

        {/* 可編輯紙面區 */}
        <div
          ref={editorRef}
          contentEditable
          suppressContentEditableWarning
          data-placeholder={placeholder}
          onInput={() => emitChange(true)}
          onBlur={() => emitChange(true)}
          onKeyUp={refreshSelectionContext}
          onMouseUp={refreshSelectionContext}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          className={`rich-scheme-content overflow-y-auto text-[#1C2430] outline-none ${
            isFullscreen
              ? 'flex-1 px-8 py-6 text-base leading-relaxed'
              : 'min-h-[130px] max-h-[300px] px-3 py-2.5 text-xs leading-relaxed'
          }`}
        />
      </div>
    </div>
  );

  return editorBody;
}
