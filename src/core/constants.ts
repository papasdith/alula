import type { StickerDefinition } from './types';

/** 紙張與墨水（Paper & Ink）主題語意色碼 */
export const PAPER_INK_THEME = {
  canvasBg: '#F2F2F7',
  paperBg: '#FFFFFF',
  inkPrimary: '#1E3A5F',
  inkPrimaryHover: '#162C49',
  inkPrimarySoft: '#E8EEF5',
  cinnabarRed: '#D9381E',
  cinnabarRedHover: '#B82D16',
  cinnabarSoft: '#FDECE9',
} as const;

/** 畫筆／螢光筆／文字通用色盤（採溫潤文具墨水色調） */
export interface InkColorOption {
  hex: string;
  name: string;
}

export const INK_COLORS: readonly InkColorOption[] = [
  { hex: '#D9381E', name: '硃砂紅' },
  { hex: '#1E3A5F', name: '深靛墨藍' },
  { hex: '#1C2430', name: '松煙炭黑' },
  { hex: '#2D6A4F', name: '竹葉深綠' },
  { hex: '#9A5B13', name: '琥珀赭黃' },
  { hex: '#6D4C7D', name: '梅紫墨' },
  { hex: '#EAB308', name: '螢光淡黃' },
] as const;

/**
 * 預設貼紙盤（§3.5）：
 * - symbol：符號（不計分、不顯示為 Class View 書籤）
 * - score：分數貼紙（帶分值、不顯示為 Class View 書籤）
 * - tag：書籤 Tag（唯一顯示於 Class View 卡片與書籤統計的類別）
 */
export const STICKER_PALETTE: readonly StickerDefinition[] = [
  // 中文科批改符號（含雙剔極好、三角形尚欠詳盡）
  {
    id: 'sym_tick',
    category: 'symbol',
    label: '✓',
    text: '✓',
    color: '#2D6A4F',
    bg: '#E8F5EE',
    border: '#95D5B2',
  },
  {
    id: 'sym_double_tick',
    category: 'symbol',
    label: '✓✓',
    text: '✓✓',
    color: '#15803D',
    bg: '#DCFCE7',
    border: '#86EFAC',
  },
  {
    id: 'sym_triangle',
    category: 'symbol',
    label: '△',
    text: '△',
    color: '#B45309',
    bg: '#FEF3C7',
    border: '#FCD34D',
  },
  {
    id: 'sym_cross',
    category: 'symbol',
    label: '✗',
    text: '✗',
    color: '#D9381E',
    bg: '#FDECE9',
    border: '#F5B5A9',
  },
  {
    id: 'sym_question',
    category: 'symbol',
    label: '？',
    text: '？',
    color: '#1E3A5F',
    bg: '#E8EEF5',
    border: '#B8C9DF',
  },
  {
    id: 'sym_star',
    category: 'symbol',
    label: '★',
    text: '★',
    color: '#9A5B13',
    bg: '#FEF6E7',
    border: '#F3D299',
  },
  {
    id: 'scr_1',
    category: 'score',
    label: '+1',
    text: '+1',
    color: '#D9381E',
    bg: '#FDECE9',
    border: '#F5B5A9',
    points: 1,
  },
  {
    id: 'scr_2',
    category: 'score',
    label: '+2',
    text: '+2',
    color: '#D9381E',
    bg: '#FDECE9',
    border: '#F5B5A9',
    points: 2,
  },
  {
    id: 'scr_5',
    category: 'score',
    label: '+5',
    text: '+5',
    color: '#D9381E',
    bg: '#FDECE9',
    border: '#F5B5A9',
    points: 5,
  },
  {
    id: 'tag_good',
    category: 'tag',
    label: '佳句',
    text: '佳句',
    color: '#2D6A4F',
    bg: '#E8F5EE',
    border: '#95D5B2',
  },
  {
    id: 'tag_typo',
    category: 'tag',
    label: '錯別字',
    text: '錯別字',
    color: '#B82D16',
    bg: '#FDECE9',
    border: '#F5B5A9',
  },
  {
    id: 'tag_followup',
    category: 'tag',
    label: '需跟進',
    text: '需跟進',
    color: '#9A5B13',
    bg: '#FEF6E7',
    border: '#F3D299',
  },
] as const;

export function getStickerDefinition(presetId: string): StickerDefinition | undefined {
  return STICKER_PALETTE.find((item) => item.id === presetId);
}

export function getBookmarkTagDefinitions(): StickerDefinition[] {
  return STICKER_PALETTE.filter((item) => item.category === 'tag');
}

export const EXPORT_MIN_WIDTH_PX = 2000;
export const ZONE_THUMB_MAX_WIDTH_PX = 520;
export const SYNC_DEBOUNCE_MS = 500;
export const FOCUS_FLASH_DURATION_MS = 1500;

export const TEXTBOX_DEFAULTS = {
  widthRatio: 0.28,
  minWidthRatio: 0.08,
  maxWidthRatio: 0.92,
  fontSizeRatio: 0.022,
  minFontSizeRatio: 0.012,
  maxFontSizeRatio: 0.06,
  fontSizeStepRatio: 0.003,
} as const;

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

export function generateWorkCode(prefix = 'CHI', randomFn: () => number = Math.random): string {
  const cleanPrefix = prefix
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 6);

  const head =
    cleanPrefix.length > 0
      ? cleanPrefix
      : Array.from(
          { length: 3 },
          () => CODE_LETTERS[Math.floor(randomFn() * CODE_LETTERS.length)],
        ).join('');

  const digits = Math.floor(100 + randomFn() * 900);
  return `${head}-${digits}`;
}

export function normalizeWorkCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '-');
}

export function normalizeStudentKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}
