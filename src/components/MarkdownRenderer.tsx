import type { ReactNode } from 'react';

interface MarkdownRendererProps {
  content: string;
  /** 大字體模式（用於 AirPlay 全螢幕課堂投屏講解） */
  large?: boolean;
}

function renderInline(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const regex = /(<br\s*\/?>|\*\*[^*]+\*\*|`[^`]+`|\*[^*]+\*)/gi;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (/^<br\s*\/?>$/i.test(token)) {
      parts.push(<br key={key++} />);
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={key++} className="font-extrabold text-[#1E3A5F]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code key={key++} className="rounded bg-[#F2F2F7] px-1.5 py-0.5 font-mono text-[0.9em] text-[#D9381E]">
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(
        <em key={key++} className="italic">
          {token.slice(1, -1)}
        </em>,
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  const cells = splitTableRow(trimmed);
  return cells.length > 0 && cells.every((c) => /^:?-{2,}:?$/.test(c));
}

function sanitizeRichHtml(raw: string): string {
  return raw
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\son\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/javascript:/gi, '');
}

/**
 * 輕量零依賴 Markdown 與即見即所得富文本渲染器：
 * 完整支援 DSE 給分表格（| 得分 | 評分準則 |）、富文本編輯器 HTML、粗體、標題與項目清單。
 */
export function MarkdownRenderer({ content, large = false }: MarkdownRendererProps) {
  const trimmedAll = content.trim();
  if (/<(?:table|ul|ol|p|div|strong|font|span)\b/i.test(trimmedAll)) {
    const safeHtml = sanitizeRichHtml(trimmedAll);
    return (
      <div
        className={`rich-scheme-content space-y-1.5 text-slate-800 ${
          large ? 'text-lg sm:text-xl leading-relaxed' : 'text-xs sm:text-sm leading-relaxed'
        }`}
        dangerouslySetInnerHTML={{ __html: safeHtml }}
      />
    );
  }

  const lines = content.replace(/\r\n/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;

  const textSize = large ? 'text-lg sm:text-xl leading-relaxed' : 'text-sm leading-relaxed';
  const cellPad = large ? 'px-4 py-3 text-base sm:text-lg' : 'px-2.5 py-1.5 text-xs';

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // 1. Markdown 表格偵測（表頭 + 分隔線）
    if (trimmed.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1])) {
      const headers = splitTableRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }

      blocks.push(
        <div key={key++} className="my-2 overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-slate-200 bg-[#E8EEF5] text-[#1E3A5F]">
                {headers.map((h, idx) => (
                  <th key={idx} className={`font-extrabold ${cellPad}`}>
                    {renderInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rIdx) => (
                <tr
                  key={rIdx}
                  className={`border-b border-slate-100 last:border-b-0 ${
                    rIdx % 2 === 1 ? 'bg-[#F8F9FB]' : 'bg-white'
                  }`}
                >
                  {headers.map((_, cIdx) => (
                    <td key={cIdx} className={`align-top text-slate-800 ${cellPad}`}>
                      {renderInline(row[cIdx] ?? '')}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    // 2. 標題（#, ##, ###）
    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(trimmed);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const cls =
        level === 1
          ? large
            ? 'text-2xl font-extrabold text-[#1E3A5F]'
            : 'text-base font-extrabold text-[#1E3A5F]'
          : large
            ? 'text-xl font-extrabold text-[#1E3A5F]'
            : 'text-sm font-extrabold text-[#1E3A5F]';
      blocks.push(
        <h3 key={key++} className={`mt-2 mb-1 ${cls}`}>
          {renderInline(headingMatch[2])}
        </h3>,
      );
      i += 1;
      continue;
    }

    // 3. 項目清單（- 或 *）
    if (/^[-*•]\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^[-*•]\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ul key={key++} className={`list-disc space-y-1 pl-5 text-slate-800 ${textSize}`}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ul>,
      );
      continue;
    }

    // 4. 編號清單（1. 2.）
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        items.push(lines[i].trim().replace(/^\d+\.\s+/, ''));
        i += 1;
      }
      blocks.push(
        <ol key={key++} className={`list-decimal space-y-1 pl-5 text-slate-800 ${textSize}`}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    // 5. 一般段落
    blocks.push(
      <p key={key++} className={`whitespace-pre-wrap text-slate-800 ${textSize}`}>
        {renderInline(line)}
      </p>,
    );
    i += 1;
  }

  return <div className="space-y-2">{blocks}</div>;
}
