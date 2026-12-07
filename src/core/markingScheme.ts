import type { AnswerZone, MarkingScheme, SchemeBankItem } from './types';

export interface ParsedSchemeEntry {
  label: string;
  scheme: MarkingScheme;
  /** 可選：若 JSON 同時提供滿分，讓批次貼上也能順便更新滿分 */
  maxScore?: number;
}

export interface BatchSchemeParseResult {
  ok: boolean;
  entries: ParsedSchemeEntry[];
  error?: string;
}

export interface BatchSchemeMatchPreview {
  matched: Array<{ zone: AnswerZone; entry: ParsedSchemeEntry }>;
  unmatchedLabels: string[];
}

/** 正規化題號比對鍵（忽略空白與大小寫，例如 " q1 " -> "Q1"） */
export function normalizeZoneLabelKey(label: string): string {
  return label.trim().replace(/\s+/g, '').toUpperCase();
}

function coerceSchemeObject(raw: unknown): { scheme: MarkingScheme; maxScore?: number } | null {
  if (typeof raw === 'string') {
    const text = raw.trim();
    return text.length > 0 ? { scheme: { text } } : null;
  }
  if (raw && typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    const textVal =
      typeof obj.text === 'string'
        ? obj.text
        : typeof obj.criteria === 'string'
          ? obj.criteria
          : typeof obj.marking_scheme === 'string'
            ? obj.marking_scheme
            : typeof obj.markingScheme === 'string'
              ? obj.markingScheme
              : '';
    const refImg =
      typeof obj.referenceImageUrl === 'string'
        ? obj.referenceImageUrl.trim()
        : typeof obj.reference_image_url === 'string'
          ? obj.reference_image_url.trim()
          : undefined;
    const modelAnswer =
      typeof obj.modelAnswer === 'string'
        ? obj.modelAnswer.trim()
        : typeof obj.model_answer === 'string'
          ? obj.model_answer.trim()
          : typeof obj.referenceAnswer === 'string'
            ? obj.referenceAnswer.trim()
            : undefined;
    const maxScore =
      typeof obj.maxScore === 'number' && Number.isFinite(obj.maxScore) && obj.maxScore >= 0
        ? obj.maxScore
        : typeof obj.max_score === 'number' && Number.isFinite(obj.max_score) && obj.max_score >= 0
          ? obj.max_score
          : undefined;

    if (textVal.trim().length === 0 && !refImg && !modelAnswer) return null;
    return {
      scheme: {
        text: textVal.trim(),
        ...(modelAnswer ? { modelAnswer } : {}),
        ...(refImg ? { referenceImageUrl: refImg } : {}),
      },
      maxScore,
    };
  }
  return null;
}

/**
 * 解析老師由外部 AI 整理並貼上的 Marking Scheme JSON。
 * 同時相容兩種常見格式：
 * 1. 物件對照：{ "Q1": "評分準則文字...", "Q2": { "text": "...", "maxScore": 4 } }
 * 2. 陣列格式：[ { "label": "Q1", "text": "..." }, ... ]
 */
export function parseMarkingSchemeBatchJson(rawInput: string): BatchSchemeParseResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, entries: [], error: '請先貼上 JSON 內容。' };
  }

  // 自動移除常見的 Markdown ```json ... ``` 程式碼圍欄，方便直接由 AI 對話複製貼上
  const unwrapped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(unwrapped);
  } catch {
    return {
      ok: false,
      entries: [],
      error: 'JSON 格式有誤，請檢查引號、逗號或大括號是否完整。',
    };
  }

  const entries: ParsedSchemeEntry[] = [];

  if (Array.isArray(parsed)) {
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Record<string, unknown>;
      const label =
        typeof rec.label === 'string'
          ? rec.label.trim()
          : typeof rec.question === 'string'
            ? rec.question.trim()
            : typeof rec.q === 'string'
              ? rec.q.trim()
              : '';
      if (!label) continue;
      const coerced = coerceSchemeObject(rec);
      if (coerced) {
        entries.push({ label, scheme: coerced.scheme, maxScore: coerced.maxScore });
      }
    }
  } else if (parsed && typeof parsed === 'object') {
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      const label = key.trim();
      if (!label) continue;
      const coerced = coerceSchemeObject(val);
      if (coerced) {
        entries.push({ label, scheme: coerced.scheme, maxScore: coerced.maxScore });
      }
    }
  } else {
    return {
      ok: false,
      entries: [],
      error: 'JSON 必須為物件（如 {"Q1": "..."}）或陣列格式。',
    };
  }

  if (entries.length === 0) {
    return {
      ok: false,
      entries: [],
      error: '未能讀出任何有效的題目評分準則，請參考範例格式。',
    };
  }

  return { ok: true, entries };
}

/** 預覽批次 JSON 與目前功課內 AnswerZone 的配對結果 */
export function previewMarkingSchemeMatches(
  zones: readonly AnswerZone[],
  entries: readonly ParsedSchemeEntry[],
): BatchSchemeMatchPreview {
  const zoneByKey = new Map<string, AnswerZone>();
  for (const zone of zones) {
    zoneByKey.set(normalizeZoneLabelKey(zone.label), zone);
  }

  const matched: Array<{ zone: AnswerZone; entry: ParsedSchemeEntry }> = [];
  const unmatchedLabels: string[] = [];

  for (const entry of entries) {
    const hit = zoneByKey.get(normalizeZoneLabelKey(entry.label));
    if (hit) {
      matched.push({ zone: hit, entry });
    } else {
      unmatchedLabels.push(entry.label);
    }
  }

  return { matched, unmatchedLabels };
}

/** 從題目標題行抽出滿分（支援 4分、2.5分、滿分6分、4 marks 等） */
function extractMaxScoreFromText(line: string): number | undefined {
  const m =
    line.match(/[（(\[【]?\s*(?:滿分\s*)?(\d+(?:\.\d+)?)\s*(?:分|marks?|pts?)\s*[）)\]】]?/i);
  if (!m) return undefined;
  const num = Number(m[1]);
  return Number.isFinite(num) && num >= 0 ? num : undefined;
}

/** 偵測是否為新題目開頭行，回傳正規化題號與滿分 */
function parseQuestionHeadingLine(rawLine: string): { label: string; maxScore?: number; rest: string } | null {
  const line = rawLine.trim();
  if (!line || line.startsWith('|') || line.startsWith('-') || line.startsWith('* ') || line.startsWith('•')) {
    return null;
  }

  // 去除開頭 Markdown 標題符號與粗體符號（例如 "## **Q1（4分）**"）
  const cleaned = line
    .replace(/^#{1,6}\s+/, '')
    .replace(/^\*{1,2}(.+?)\*{1,2}$/, '$1')
    .trim();

  // 模式 1：Q1 / Q1a / Q2(i) / 題1 / 第1題 / 第 12 題
  const qMatch = cleaned.match(
    /^(?:\*{0,2})(?:(Q\s*\d+[a-zA-Z]?(?:\([ivxIVX0-9a-zA-Z]+\))?)|第\s*(\d+)\s*題|題\s*(\d+))(?:\*{0,2})(?:\s*[:：.．、\-—\s]|(?=[（(\[【])|$)(.*)$/i,
  );
  if (qMatch) {
    const rawQ = qMatch[1]
      ? qMatch[1].replace(/\s+/g, '').toUpperCase()
      : `Q${qMatch[2] ?? qMatch[3]}`;
    const rest = (qMatch[4] ?? '').trim();
    const maxScore = extractMaxScoreFromText(cleaned);
    return { label: rawQ, maxScore, rest };
  }

  // 模式 2：Markdown 標題內的純數字題號（例如 "### 1. 試分析...（4分）" 或 "1. （4分）..."）
  const isHeadingOrBold = /^#{1,6}\s+/.test(line) || /^\*\*/.test(line);
  const numMatch = cleaned.match(/^(\d{1,2})\s*[.．、:：]\s*(.+)$/);
  if (numMatch && (isHeadingOrBold || extractMaxScoreFromText(cleaned) !== undefined)) {
    const num = Number(numMatch[1]);
    if (num >= 1 && num <= 99) {
      return {
        label: `Q${num}`,
        maxScore: extractMaxScoreFromText(cleaned),
        rest: numMatch[2].trim(),
      };
    }
  }

  return null;
}

/** 將單題正文拆出「評分標準」與「參考答案（modelAnswer）」 */
function splitSchemeAndModelAnswer(bodyLines: string[]): { text: string; modelAnswer?: string } {
  const schemeLines: string[] = [];
  const answerLines: string[] = [];
  let inAnswer = false;

  const answerHeaderRe =
    /^(?:[-*•]\s*)?(?:#{1,6}\s*)?(?:\*{1,2}|【)?\s*(?:老師)?(?:參考答案|答案示例|示例答案|標準答案|示範答案)\s*[:：]?\s*(?:\*{1,2}|】)?\s*[:：]?\s*(.*)$/;
  const backToSchemeRe =
    /^(?:[-*•]\s*)?(?:#{1,6}\s*)?(?:\*{1,2}|【)?\s*(?:評分準則|評分標準|給分準則|給分標準|評分原則)\s*[:：]?\s*(?:\*{1,2}|】)?\s*[:：]?\s*(.*)$/;

  for (const raw of bodyLines) {
    const trimmed = raw.trim();
    const ansMatch = trimmed.match(answerHeaderRe);
    if (ansMatch) {
      inAnswer = true;
      const inline = ansMatch[1]?.trim();
      if (inline) answerLines.push(inline);
      continue;
    }
    const schemeMatch = trimmed.match(backToSchemeRe);
    if (schemeMatch && inAnswer) {
      inAnswer = false;
      const inline = schemeMatch[1]?.trim();
      if (inline) schemeLines.push(inline);
      continue;
    }

    if (inAnswer) {
      answerLines.push(raw);
    } else {
      schemeLines.push(raw);
    }
  }

  const text = schemeLines.join('\n').trim();
  const modelAnswer = answerLines.join('\n').trim();
  return {
    text,
    ...(modelAnswer ? { modelAnswer } : {}),
  };
}

/** 將貼上自網頁／Word／AI 的 Tab 分隔表格（如 "得分\t評分準則"）自動轉回標準 Markdown 表格 */
function convertTabTablesToMarkdown(input: string): string {
  const lines = input.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  let i = 0;

  while (i < lines.length) {
    if (lines[i].includes('\t')) {
      const tableLines: string[][] = [];
      while (i < lines.length && lines[i].includes('\t')) {
        tableLines.push(lines[i].split('\t').map((c) => c.trim()));
        i += 1;
      }
      if (tableLines.length >= 2) {
        const colCount = Math.max(...tableLines.map((r) => r.length));
        const padRow = (r: string[]) =>
          `| ${Array.from({ length: colCount }, (_, ci) => r[ci] ?? '').join(' | ')} |`;
        out.push(padRow(tableLines[0]));
        out.push(`| ${Array.from({ length: colCount }, () => '---').join(' | ')} |`);
        for (let r = 1; r < tableLines.length; r++) {
          out.push(padRow(tableLines[r]));
        }
      } else {
        out.push(tableLines[0].join(' '));
      }
      continue;
    }
    out.push(lines[i]);
    i += 1;
  }
  return out.join('\n');
}

/**
 * 統一解析 AI 產出的評分準則庫（同時支援 Markdown、Tab 表格、純文字、JSON）：
 * - 自動偵測所有題號（Q1、Q2、第 1 題、1. 等）、滿分（含 0.5 分）、評分準則與參考答案
 */
export function parseMarkingSchemeMarkdownOrText(rawInput: string): BatchSchemeParseResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, entries: [], error: '請先貼上 AI 整理好的評分準則內容。' };
  }

  // 若輸入為 JSON（或 ```json 圍欄），直接相容原有 JSON 解析器
  const unwrapped = convertTabTablesToMarkdown(
    trimmed
      .replace(/^```(?:json|markdown|md)?\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim(),
  );
  if (unwrapped.startsWith('{') || unwrapped.startsWith('[')) {
    const jsonRes = parseMarkingSchemeBatchJson(unwrapped);
    if (jsonRes.ok) return jsonRes;
  }

  const lines = unwrapped.replace(/\r\n/g, '\n').split('\n');
  const blocks: Array<{ label: string; maxScore?: number; lines: string[] }> = [];
  let current: { label: string; maxScore?: number; lines: string[] } | null = null;

  for (const line of lines) {
    const heading = parseQuestionHeadingLine(line);
    if (heading) {
      if (current) blocks.push(current);
      current = {
        label: heading.label,
        maxScore: heading.maxScore,
        lines: [],
      };
      // 若標題行後半段帶有評分描述（非純粹「(4分)」），保留為首行說明
      const cleanedRest = heading.rest
        .replace(/^[（(\[【]\s*(?:滿分\s*)?\d+(?:\.\d+)?\s*(?:分|marks?|pts?)\s*[）)\]】]\s*/i, '')
        .trim();
      if (cleanedRest) {
        current.lines.push(cleanedRest);
      }
      continue;
    }

    if (current) {
      // 若標題行無滿分，嘗試由正文前兩行（如「滿分：4分」）補抓滿分
      if (current.maxScore === undefined && current.lines.length < 3) {
        const inlineScore = line.match(/^(?:[-*•]\s*)?(?:\*{0,2})?(?:滿分|分數|配分)\s*[:：]\s*(\d+(?:\.\d+)?)\s*分?/);
        if (inlineScore) {
          const parsedScore = Number(inlineScore[1]);
          if (Number.isFinite(parsedScore) && parsedScore >= 0) {
            current.maxScore = parsedScore;
            continue;
          }
        }
      }
      current.lines.push(line);
    }
  }
  if (current) blocks.push(current);

  if (blocks.length === 0) {
    // 若老師貼上沒有寫「Q1 / 第1題」的評分區塊（例如 "### DSE 動作描寫評分準則（滿分 4 分）"），
    // 自動按 Markdown 標題（## / ###）或整段內容拆出並順序編為 Q1、Q2...，不再直接報錯擋住老師！
    const headingBlocks: Array<{ maxScore?: number; lines: string[] }> = [];
    let curH: { maxScore?: number; lines: string[] } | null = null;
    for (const line of lines) {
      if (/^#{1,6}\s+/.test(line.trim())) {
        if (curH) headingBlocks.push(curH);
        const headingText = line.trim().replace(/^#{1,6}\s+/, '').trim();
        curH = {
          maxScore: extractMaxScoreFromText(headingText),
          lines: [line],
        };
      } else if (curH) {
        curH.lines.push(line);
      }
    }
    if (curH) headingBlocks.push(curH);

    if (headingBlocks.length > 0) {
      headingBlocks.forEach((hb, idx) => {
        blocks.push({
          label: `Q${idx + 1}`,
          maxScore: hb.maxScore,
          lines: hb.lines,
        });
      });
    } else if (lines.some((l) => l.trim().length > 0)) {
      blocks.push({
        label: 'Q1',
        maxScore: extractMaxScoreFromText(lines[0] ?? ''),
        lines,
      });
    } else {
      return {
        ok: false,
        entries: [],
        error: '未能讀出有效評分內容，請確認已貼上評分準則文字。',
      };
    }
  }

  const entries: ParsedSchemeEntry[] = blocks.map((blk) => {
    const { text, modelAnswer } = splitSchemeAndModelAnswer(blk.lines);
    return {
      label: blk.label,
      maxScore: blk.maxScore ?? 4,
      scheme: {
        text: text || '（待補充評分準則）',
        ...(modelAnswer ? { modelAnswer } : {}),
      },
    };
  });

  return { ok: true, entries };
}

export interface SchemeBankPairingStatus {
  pairedCount: number;
  totalCount: number;
  unpairedItems: SchemeBankItem[];
  pairedItemIds: Set<string>;
  nextAutoItem: SchemeBankItem | null;
}

/** 計算準則庫與全功課答題區的配對進度與待配對池 */
export function getSchemeBankPairingStatus(
  bank: readonly SchemeBankItem[],
  zones: readonly AnswerZone[],
): SchemeBankPairingStatus {
  const zoneKeys = new Set(zones.map((z) => normalizeZoneLabelKey(z.label)));
  const pairedItemIds = new Set<string>();
  const unpairedItems: SchemeBankItem[] = [];

  for (const item of bank) {
    const key = normalizeZoneLabelKey(item.label);
    if (zoneKeys.has(key)) {
      pairedItemIds.add(item.id);
    } else {
      unpairedItems.push(item);
    }
  }

  return {
    pairedCount: pairedItemIds.size,
    totalCount: bank.length,
    unpairedItems,
    pairedItemIds,
    nextAutoItem: unpairedItems[0] ?? null,
  };
}
