import { useEffect, useRef } from 'react';
import { Bold, Eraser, List, Table2 } from 'lucide-react';

/** 將現有 Markdown（表格／點列／粗體）轉為初始 HTML 供即見即所得編輯器顯示 */
function markdownToInitialHtml(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  // 若已為 HTML 片段則直接回傳
  if (/<(?:table|ul|ol|p|div|strong|span|br)\b/i.test(trimmed)) {
    return trimmed;
  }

  const escapeHtml = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');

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

    // Markdown 表格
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

    // 點列清單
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

export interface RichSchemeEditorProps {
  value: string;
  placeholder?: string;
  onChange: (nextHtml: string) => void;
}

/**
 * 老師友善「即見即所得」迷你編輯器（免學 Markdown）：
 * - 直接打字、按 Enter 即時換行
 * - 一鍵切換「• 點列清單」、「⊞ 插入表格」、「B 粗體」、「紅／藍／綠／黑字色」、「清除格式」
 */
export function RichSchemeEditor({
  value,
  placeholder = '直接輸入評分標準，或按上方工具列插入清單／表格...',
  onChange,
}: RichSchemeEditorProps) {
  const editorRef = useRef<HTMLDivElement>(null);
  const lastSyncedRef = useRef<string>('');

  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    if (value === lastSyncedRef.current) return;
    const html = markdownToInitialHtml(value);
    el.innerHTML = html;
    lastSyncedRef.current = value;
  }, [value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const html = el.innerHTML;
    lastSyncedRef.current = html;
    onChange(html);
  };

  const exec = (cmd: string, arg?: string) => {
    editorRef.current?.focus();
    document.execCommand(cmd, false, arg);
    emitChange();
  };

  const insertTable = () => {
    editorRef.current?.focus();
    const html =
      '<table><thead><tr><th>得分</th><th>評分準則</th></tr></thead><tbody><tr><td>4分</td><td></td></tr><tr><td>2-3分</td><td></td></tr><tr><td>1分</td><td></td></tr></tbody></table><p><br></p>';
    document.execCommand('insertHTML', false, html);
    emitChange();
  };

  const getActiveTable = (): HTMLTableElement | null => {
    const el = editorRef.current;
    if (!el) return null;
    const sel = window.getSelection();
    let node: Node | null = sel?.anchorNode ?? null;
    while (node && node !== el) {
      if (node instanceof HTMLTableElement) return node;
      node = node.parentNode;
    }
    const tables = el.querySelectorAll('table');
    return tables.length > 0 ? tables[tables.length - 1] : null;
  };

  const addTableRow = () => {
    const table = getActiveTable();
    if (!table) {
      insertTable();
      return;
    }
    const tbody = table.tBodies[0] ?? table.createTBody();
    const colCount =
      table.rows[0]?.cells.length || table.tHead?.rows[0]?.cells.length || 2;
    const tr = tbody.insertRow();
    for (let i = 0; i < colCount; i++) {
      const td = tr.insertCell();
      td.innerHTML = '<br>';
    }
    emitChange();
  };

  const addTableColumn = () => {
    const table = getActiveTable();
    if (!table) {
      insertTable();
      return;
    }
    const rows = Array.from(table.rows);
    rows.forEach((row, idx) => {
      const isHeader = row.parentElement?.tagName === 'THEAD' || idx === 0;
      if (isHeader) {
        const th = document.createElement('th');
        th.textContent = `欄 ${row.cells.length + 1}`;
        row.appendChild(th);
      } else {
        const td = row.insertCell();
        td.innerHTML = '<br>';
      }
    });
    emitChange();
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-300 bg-white focus-within:border-[#1E3A5F]">
      {/* 精簡即見即所得工具列 */}
      <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 bg-[#F8F9FB] px-2 py-1.5 text-[11px] font-bold">
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('insertUnorderedList')}
          title="點列清單"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-[#E8EEF5] hover:text-[#1E3A5F]"
        >
          <List className="h-3.5 w-3.5" />
          清單
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={insertTable}
          title="插入 DSE 給分表格"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-[#E8EEF5] hover:text-[#1E3A5F]"
        >
          <Table2 className="h-3.5 w-3.5" />
          表格
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={addTableRow}
          title="於表格新增一列（橫行）"
          className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-slate-700 hover:bg-[#E8EEF5] hover:text-[#1E3A5F]"
        >
          +列
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={addTableColumn}
          title="於表格新增一欄（直行）"
          className="rounded-lg border border-slate-200 bg-white px-1.5 py-1 text-slate-700 hover:bg-[#E8EEF5] hover:text-[#1E3A5F]"
        >
          +欄
        </button>
        <div className="mx-0.5 h-4 w-px bg-slate-200" />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => exec('bold')}
          title="粗體"
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-[#E8EEF5] hover:text-[#1E3A5F]"
        >
          <Bold className="h-3.5 w-3.5" />
          粗體
        </button>
        {(
          [
            { color: '#D9381E', label: '紅' },
            { color: '#1E3A5F', label: '藍' },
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
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-700 hover:bg-slate-100"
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
          className="ml-auto inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <Eraser className="h-3 w-3" />
          清除格式
        </button>
      </div>

      {/* 可編輯紙面區 */}
      <div
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        data-placeholder={placeholder}
        onInput={emitChange}
        onBlur={emitChange}
        className="rich-scheme-content min-h-[120px] max-h-[300px] overflow-y-auto px-3 py-2.5 text-xs leading-relaxed text-[#1C2430] outline-none"
      />
    </div>
  );
}
