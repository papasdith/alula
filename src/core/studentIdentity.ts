import { stripEmailFromName } from './studentRoute';

/**
 * 清除香港中文科批次卷常見檔名雜質（例如 `_甲部`、`_乙部`、`_實用文`、`_寫作評估`、`(副本)`、開頭 2 位序號 `01 ` 等）
 */
export function stripStudentPaperSuffixes(raw: string): string {
  let s = stripEmailFromName(raw).trim();
  if (!s) return '';

  // 多次去除常見尾綴（如 `_甲部`、`（乙部）`、`_實用寫作`、`_命題寫作`、`_作文`、`_閱讀`、`_寫作評估`、`_報告`、`_卷一`、`_評分`、`(1)`）
  const suffixPattern =
    /(?:[_\-\s]+|[（(])(?:甲部|乙部|丙部|甲|乙|丙|實用文|實用寫作|命題寫作|寫作評估|寫作|作文|閱讀|閱讀理解|報告|評分|評分表|卷一|卷二|副本|copy|\d+)[）)]?\s*$/i;
  for (let i = 0; i < 4; i += 1) {
    const next = s.replace(suffixPattern, '').trim();
    if (next === s) break;
    s = next;
  }
  return s.replace(/[_\-\s]+$/, '').trim();
}

/**
 * 從學號／姓名／studentKey 中擷取「4 位標準學號」（例如 `5201`）
 * 支援：`01 5201 陳一心_甲部`、`5201_陳一心`、`5201`、`陳一心(5201)`
 */
export function extractFourDigitStudentNo(
  studentNo?: string | null,
  displayName?: string | null,
  studentKey?: string | null,
): string {
  const candidates = [studentNo ?? '', displayName ?? '', studentKey ?? ''];
  for (const raw of candidates) {
    const text = raw.trim();
    if (!text) continue;
    // 優先精準 4 位數字（排除年份如 2025/2026/2027 除非本身就係 4 位純學號）
    const matches = text.match(/(?<!\d)\d{4}(?!\d)/g);
    if (matches && matches.length > 0) {
      const nonYear = matches.find((m) => !/^20[2-3]\d$/.test(m));
      if (nonYear) return nonYear;
      if (/^\d{4}$/.test(text)) return matches[0];
    }
  }
  return '';
}

export interface CanonicalStudentIdentity {
  /** 跨功課唯一合併鍵：優先 `id:5201`，否則 `name:<cleanName>` */
  canonicalId: string;
  /** 4 位學號（若有），否則沿用原 studentNo */
  studentNo: string;
  /** 清理掉序號、4 位學號與 `_甲部/_乙部` 後的乾淨姓名 */
  cleanName: string;
  /** 建議顯示標題（例如 `5201 陳一心`） */
  displayLabel: string;
}

/**
 * 計算學生的「3 層統一身分識別」（供跨功課成績總表與全學期成長檔案合併同一個學生）：
 * 1. 有 4 位學號（如 `5201`）→ 以 `id:5201` 為唯一身分證（即使一份叫 `01 5201 陳一心_甲部`，另一份只有 `5201`，亦自動合併！）
 * 2. 無 4 位學號 → 清理常見卷面後綴後，以純姓名歸併
 * 3. 都沒有 → 退回 studentKey
 */
export function resolveCanonicalStudentIdentity(stu: {
  studentKey: string;
  studentNo?: string | null;
  displayName?: string | null;
}): CanonicalStudentIdentity {
  const fourDigit = extractFourDigitStudentNo(stu.studentNo, stu.displayName, stu.studentKey);

  // 先從 displayName 或 studentKey 提取乾淨姓名
  const rawNameSource = (stu.displayName || stu.studentKey || '').trim();
  let cleanName = stripStudentPaperSuffixes(rawNameSource);

  // 若 cleanName 開頭或中間夾雜了 2 位序號（如 `01 `）或 4 位學號（如 `5201 `），剝走以取得純姓名
  if (fourDigit) {
    cleanName = cleanName
      .replace(new RegExp(`^\\d{1,2}[_\\-\\s.]+(?=${fourDigit}(?!\\d))`), '')
      .replace(new RegExp(`(?<!\\d)${fourDigit}(?!\\d)`), '')
      .replace(/^[_\-\s.]+|[_\-\s.]+$/g, '')
      .trim();
  }
  // 再次移除殘留開頭 2 位班號序號（如 `01 陳一心` → `陳一心`）
  cleanName = cleanName.replace(/^\d{1,2}[_\-\s.]+(?=[\u4e00-\u9fffA-Za-z])/, '').trim();
  cleanName = stripStudentPaperSuffixes(cleanName);

  const effectiveNo = fourDigit || (stu.studentNo ?? '').trim();

  if (fourDigit) {
    return {
      canonicalId: `id:${fourDigit}`,
      studentNo: fourDigit,
      cleanName,
      displayLabel: cleanName ? `${fourDigit} ${cleanName}` : fourDigit,
    };
  }

  const normalizedNameKey = cleanName.replace(/\s+/g, '').toLowerCase();
  if (normalizedNameKey) {
    return {
      canonicalId: `name:${normalizedNameKey}`,
      studentNo: effectiveNo,
      cleanName,
      displayLabel: effectiveNo ? `${effectiveNo} ${cleanName}` : cleanName,
    };
  }

  const fallback = stu.studentKey.trim();
  return {
    canonicalId: `key:${fallback.toLowerCase()}`,
    studentNo: effectiveNo,
    cleanName: fallback,
    displayLabel: fallback,
  };
}

/**
 * 合併同一位學生多筆紀錄時，挑選最完整乾淨的顯示姓名（優先有中文字、字數適中、不含 `_甲部/_乙部`）
 */
export function pickPreferredStudentName(currentName: string, candidateName: string): string {
  const a = currentName.trim();
  const b = candidateName.trim();
  if (!a) return b;
  if (!b) return a;
  const aHasCjk = /[\u4e00-\u9fff]/.test(a);
  const bHasCjk = /[\u4e00-\u9fff]/.test(b);
  if (bHasCjk && !aHasCjk) return b;
  if (aHasCjk && !bHasCjk) return a;
  // 若兩者皆有或皆無中文，優先揀非純數字、較完整者
  const aDigitsOnly = /^\d+$/.test(a);
  const bDigitsOnly = /^\d+$/.test(b);
  if (aDigitsOnly && !bDigitsOnly) return b;
  if (!aDigitsOnly && bDigitsOnly) return a;
  return b.length > a.length && b.length <= 16 ? b : a;
}
