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

/** 老師畫筆／文字色盤（9 色，色相分明不接近，預設硃砂批改紅） */
export const INK_COLORS: readonly InkColorOption[] = [
  { hex: '#D9381E', name: '硃砂紅' },
  { hex: '#EC4899', name: '粉紅' },
  { hex: '#EA580C', name: '亮橙' },
  { hex: '#16A34A', name: '翠綠' },
  { hex: '#0891B2', name: '青藍' },
  { hex: '#2563EB', name: '寶藍' },
  { hex: '#7C3AED', name: '亮紫' },
  { hex: '#78350F', name: '咖啡棕' },
  { hex: '#111827', name: '純黑' },
] as const;

/** 老師與學生共用螢光筆色盤（6 色透亮螢光色，色相分明、絕無黑色或深暗色） */
export const HIGHLIGHTER_COLORS: readonly InkColorOption[] = [
  { hex: '#FDE047', name: '螢光黃' },
  { hex: '#4ADE80', name: '螢光綠' },
  { hex: '#38BDF8', name: '天空藍' },
  { hex: '#C084FC', name: '淡紫' },
  { hex: '#F472B6', name: '粉紅' },
  { hex: '#FB923C', name: '亮橙' },
] as const;

/** 學生端書寫筆色盤（7 色色相分明，不含紅色） */
export const STUDENT_INK_COLORS: readonly InkColorOption[] = [
  { hex: '#111827', name: '純黑' },
  { hex: '#2563EB', name: '寶藍' },
  { hex: '#0891B2', name: '青藍' },
  { hex: '#16A34A', name: '翠綠' },
  { hex: '#7C3AED', name: '亮紫' },
  { hex: '#D97706', name: '橙黃' },
  { hex: '#78350F', name: '咖啡棕' },
] as const;

/** 學生端螢光筆沿用與老師相同之清晰螢光色盤 */
export const STUDENT_HIGHLIGHTER_COLORS: readonly InkColorOption[] = HIGHLIGHTER_COLORS;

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
  // 查簿日期戳（支援自訂修改日期）與錯別字正方框（精準 1:1 紅框可調格仔大細）
  {
    id: 'sym_typo_box',
    category: 'symbol',
    label: '□ 錯別字框',
    text: '□',
    color: '#D9381E',
    bg: 'transparent',
    border: '#D9381E',
  },
  {
    id: 'sym_date_stamp',
    category: 'symbol',
    label: '已閱日期戳',
    text: '已閱',
    color: '#B91C1C',
    bg: '#FFF5F5',
    border: '#DC2626',
  },
  // 靚靚讚賞貼紙（內建中文科常用表揚印章）
  {
    id: 'praise_excellent',
    category: 'symbol',
    label: '🌟 佳作！',
    text: '🌟 佳作！',
    color: '#92400E',
    bg: '#FEF3C7',
    border: '#F59E0B',
  },
  {
    id: 'praise_wording',
    category: 'symbol',
    label: '✨ 用詞精準',
    text: '✨ 用詞精準',
    color: '#065F46',
    bg: '#D1FAE5',
    border: '#34D399',
  },
  {
    id: 'praise_progress',
    category: 'symbol',
    label: '📈 進步顯著',
    text: '📈 進步顯著',
    color: '#1E40AF',
    bg: '#DBEAFE',
    border: '#60A5FA',
  },
  {
    id: 'praise_handwriting',
    category: 'symbol',
    label: '✍️ 字體端正',
    text: '✍️ 字體端正',
    color: '#6B21A8',
    bg: '#F3E8FF',
    border: '#C084FC',
  },
  {
    id: 'praise_heart',
    category: 'symbol',
    label: '❤️ 抒情真摯',
    text: '❤️ 抒情真摯',
    color: '#9F1239',
    bg: '#FFE4E6',
    border: '#FB7185',
  },
  {
    id: 'praise_keepup',
    category: 'symbol',
    label: '🎉 繼續努力',
    text: '🎉 繼續努力',
    color: '#9A3412',
    bg: '#FFEDD5',
    border: '#FB923C',
  },
  {
    id: 'praise_perfect',
    category: 'symbol',
    label: '🏆 滿分表現',
    text: '🏆 滿分表現',
    color: '#854D0E',
    bg: '#FEF9C3',
    border: '#EAB308',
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
    id: 'tag_exemplar',
    category: 'tag',
    label: '⭐ 佳作參考',
    text: '⭐ 佳作參考',
    color: '#4A6B57',
    bg: '#EDF3EF',
    border: '#CFDCD4',
  },
  {
    id: 'tag_common_err',
    category: 'tag',
    label: '📌 常見錯誤',
    text: '📌 常見錯誤',
    color: '#B55647',
    bg: '#FCF6F5',
    border: '#E6C5BE',
  },
  {
    id: 'tag_reexplain',
    category: 'tag',
    label: '🔍 需再講解',
    text: '🔍 需再講解',
    color: '#355570',
    bg: '#EEF3F7',
    border: '#CAD8E4',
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
