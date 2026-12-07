import type { StickerDefinition } from './types';

/** 畫筆／螢光筆／文字通用色盤 */
export interface InkColorOption {
  hex: string;
  name: string;
}

export const INK_COLORS: readonly InkColorOption[] = [
  { hex: '#0f172a', name: '炭黑' },
  { hex: '#2563eb', name: '深藍' },
  { hex: '#dc2626', name: '批改紅' },
  { hex: '#16a34a', name: '翠綠' },
  { hex: '#7c3aed', name: '紫羅蘭' },
  { hex: '#ea580c', name: '亮橙' },
  { hex: '#eab308', name: '螢光黃' },
] as const;

/**
 * 預設貼紙盤（§3.5）：
 * - symbol：符號（不計分、不顯示為 Class View 書籤）
 * - score：分數貼紙（帶分值、不顯示為 Class View 書籤）
 * - tag：書籤 Tag（唯一顯示於 Class View 卡片與書籤統計的類別）
 */
export const STICKER_PALETTE: readonly StickerDefinition[] = [
  // 符號
  {
    id: 'sym_tick',
    category: 'symbol',
    label: '✓',
    text: '✓',
    color: '#16a34a',
    bg: '#dcfce7',
    border: '#86efac',
  },
  {
    id: 'sym_cross',
    category: 'symbol',
    label: '✗',
    text: '✗',
    color: '#dc2626',
    bg: '#fee2e2',
    border: '#fca5a5',
  },
  {
    id: 'sym_star',
    category: 'symbol',
    label: '★',
    text: '★',
    color: '#d97706',
    bg: '#fef3c7',
    border: '#fcd34d',
  },
  {
    id: 'sym_question',
    category: 'symbol',
    label: '？',
    text: '？',
    color: '#7c3aed',
    bg: '#f3e8ff',
    border: '#d8b4fe',
  },
  // 分數貼紙
  {
    id: 'scr_1',
    category: 'score',
    label: '+1',
    text: '+1',
    color: '#dc2626',
    bg: '#fff1f2',
    border: '#fda4af',
    points: 1,
  },
  {
    id: 'scr_2',
    category: 'score',
    label: '+2',
    text: '+2',
    color: '#dc2626',
    bg: '#fff1f2',
    border: '#fda4af',
    points: 2,
  },
  {
    id: 'scr_5',
    category: 'score',
    label: '+5',
    text: '+5',
    color: '#dc2626',
    bg: '#fff1f2',
    border: '#fda4af',
    points: 5,
  },
  // 書籤 Tag（可精準跳轉且獨立於分數顯示）
  {
    id: 'tag_good',
    category: 'tag',
    label: '佳句',
    text: '佳句',
    color: '#047857',
    bg: '#d1fae5',
    border: '#6ee7b7',
  },
  {
    id: 'tag_typo',
    category: 'tag',
    label: '錯別字',
    text: '錯別字',
    color: '#be123c',
    bg: '#ffe4e6',
    border: '#fda4af',
  },
  {
    id: 'tag_followup',
    category: 'tag',
    label: '需跟進',
    text: '需跟進',
    color: '#b45309',
    bg: '#fef3c7',
    border: '#fcd34d',
  },
] as const;

export function getStickerDefinition(presetId: string): StickerDefinition | undefined {
  return STICKER_PALETTE.find((item) => item.id === presetId);
}

export function getBookmarkTagDefinitions(): StickerDefinition[] {
  return STICKER_PALETTE.filter((item) => item.category === 'tag');
}

// ---------------------------------------------------------------------------
// 系統常數（對齊規格書 §3.6 – §4）
// ---------------------------------------------------------------------------

/** PDF 匯出內部合成最低寬度（確保中文手寫與底圖高清） */
export const EXPORT_MIN_WIDTH_PX = 2000;

/** 學生端本機裁切 AnswerZone WebP 縮圖目標寬度（400–600px） */
export const ZONE_THUMB_MAX_WIDTH_PX = 520;

/** 筆畫／裁切同步防抖時間（毫秒） */
export const SYNC_DEBOUNCE_MS = 500;

/** openStudentAt 精準跳轉邊框／光圈閃爍時間（毫秒） */
export const FOCUS_FLASH_DURATION_MS = 1500;

/** 文字框預設歸一化闊度與字級比例（A-/A+ 調整範圍） */
export const TEXTBOX_DEFAULTS = {
  widthRatio: 0.28,
  minWidthRatio: 0.08,
  maxWidthRatio: 0.92,
  fontSizeRatio: 0.022,
  minFontSizeRatio: 0.012,
  maxFontSizeRatio: 0.06,
  fontSizeStepRatio: 0.003,
} as const;

// ---------------------------------------------------------------------------
// Work Code 與學生登入鍵正規化工具
// ---------------------------------------------------------------------------

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** 產生易讀且不含易混淆字元 (I/O/0/1) 的短 Work Code，如 CHI-842 */
export function generateWorkCode(prefix = 'CHI', randomFn: () => number = Math.random): string {
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  const head =
    cleanPrefix.length > 0
      ? cleanPrefix
      : Array.from({ length: 3 }, () => CODE_LETTERS[Math.floor(randomFn() * CODE_LETTERS.length)]).join('');

  const digits = Math.floor(100 + randomFn() * 900);
  return `${head}-${digits}`;
}

/** 統一正規化 Work Code（去除首尾空白、全大寫、壓縮內部空白為連字號） */
export function normalizeWorkCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '-');
}

/** 統一正規化學生登入識別鍵（自動 trim 並折疊多餘空白，確保重登能精準接續作答） */
export function normalizeStudentKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}
