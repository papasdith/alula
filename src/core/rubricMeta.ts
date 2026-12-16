import type { StickerItem, StudentPageData } from './types';

export const RUBRIC_META_STICKER_ID = '__alula_rubric_meta__';

export interface StudentRubricItemScore {
  id: string;
  name: string;
  score: number;
  maxScore: number;
  weight: number;
  isDeduction: boolean;
}

export interface StudentRubricBreakdown {
  total: number;
  maxScore: number;
  useWeights: boolean;
  items: StudentRubricItemScore[];
  updatedAt: number;
}

/** 判斷是否為系統內部隱藏的分項分數同步紀錄（不應渲染於紙張畫布或 PDF 貼紙圖層） */
export function isRubricMetaSticker(st: Pick<StickerItem, 'id' | 'stampId'>): boolean {
  return st.id === RUBRIC_META_STICKER_ID || st.stampId === '__rubric_meta__';
}

/** 從學生頁面資料中擷取該生最新的分項給分明細 */
export function extractStudentRubricBreakdown(
  pageDataList: readonly StudentPageData[],
  studentDocId: string,
): StudentRubricBreakdown | null {
  for (const pd of pageDataList) {
    if (pd.studentDocId !== studentDocId) continue;
    const meta = (pd.stickers ?? []).find((st) => isRubricMetaSticker(st));
    if (!meta?.label) continue;
    try {
      const parsed = JSON.parse(meta.label) as Partial<StudentRubricBreakdown>;
      if (
        typeof parsed.total === 'number' &&
        typeof parsed.maxScore === 'number' &&
        Array.isArray(parsed.items)
      ) {
        return {
          total: parsed.total,
          maxScore: parsed.maxScore,
          useWeights: Boolean(parsed.useWeights),
          items: parsed.items,
          updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : Date.now(),
        };
      }
    } catch {
      // 忽略損壞紀錄
    }
  }
  return null;
}

/** 將學生分項給分明細寫入第一頁 stickers 陣列中（自動去重更新，支援即時雲端同步） */
export function upsertStudentRubricBreakdownInStickers(
  stickers: readonly StickerItem[],
  breakdown: StudentRubricBreakdown,
): StickerItem[] {
  const filtered = stickers.filter((st) => !isRubricMetaSticker(st));
  const metaSticker: StickerItem = {
    id: RUBRIC_META_STICKER_ID,
    stampId: '__rubric_meta__',
    category: 'score',
    label: JSON.stringify(breakdown),
    x: -1,
    y: -1,
    color: 'transparent',
    bgColor: 'transparent',
    scale: 0,
    createdAt: breakdown.updatedAt,
  };
  return [...filtered, metaSticker];
}
