export const UI_FONT_SCALE_STORAGE_KEY = 'alula_ui_font_scale_v1';

export interface UiFontScaleOption {
  percent: number;
  label: string;
}

export const UI_FONT_SCALE_OPTIONS: readonly UiFontScaleOption[] = [
  { percent: 95, label: '精簡' },
  { percent: 105, label: '標準' },
  { percent: 115, label: '放大' },
  { percent: 125, label: '特大' },
] as const;

export const DEFAULT_UI_FONT_SCALE = 105;

export function clampUiFontScale(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_UI_FONT_SCALE;
  return Math.max(85, Math.min(135, Math.round(value)));
}

export function loadSavedUiFontScale(): number {
  try {
    const raw = globalThis.localStorage?.getItem(UI_FONT_SCALE_STORAGE_KEY);
    if (!raw) return DEFAULT_UI_FONT_SCALE;
    const n = Number(raw);
    if (!Number.isFinite(n)) return DEFAULT_UI_FONT_SCALE;
    return clampUiFontScale(n);
  } catch {
    return DEFAULT_UI_FONT_SCALE;
  }
}

export function persistUiFontScale(percent: number): number {
  const safe = clampUiFontScale(percent);
  try {
    globalThis.localStorage?.setItem(UI_FONT_SCALE_STORAGE_KEY, String(safe));
  } catch {
    // 忽略私密瀏覽限制
  }
  return safe;
}
