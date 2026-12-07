import type { AnswerZone, MarkingScheme } from './types';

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
