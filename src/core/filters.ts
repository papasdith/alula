import { doesStrokeIntersectRect, hitTestRect } from './coords';
import type {
  AnswerZone,
  FocusTarget,
  LessonDocument,
  Page,
  StickerItem,
  StudentDoc,
  StudentPageData,
} from './types';

/** Class View 狀態篩選模式 */
export type ClassFilterStatus =
  | 'all'
  | 'need_help'
  | 'scored'
  | 'unscored'
  | 'attempted'
  | 'unattempted';

export interface ClassViewFilter {
  status: ClassFilterStatus;
  /** 篩選具備指定書籤 Tag（presetId）的學生；空陣列代表不限 */
  bookmarkTagPresetIds: string[];
  /** 依姓名或學號模糊搜尋 */
  searchQuery: string;
}

export const DEFAULT_CLASS_VIEW_FILTER: ClassViewFilter = {
  status: 'all',
  bookmarkTagPresetIds: [],
  searchQuery: '',
};

/** 帶有完整精準跳轉定位資訊的書籤 Tag 命中項目 */
export interface BookmarkTagHit {
  sticker: StickerItem;
  studentDocId: string;
  documentId: string;
  documentTitle: string;
  pageId: string;
  pageIndex: number;
}

export interface StudentFilterCard {
  student: StudentDoc;
  hasAttempted: boolean;
  hasScore: boolean;
  /** 嚴格只包含 category === 'tag' 的書籤貼紙 */
  bookmarkTags: BookmarkTagHit[];
}

// ---------------------------------------------------------------------------
// 書籤 Tag 分離規則（§3.5）：絕不把 ✓ / ✗ / ★ 或 +1 / +2 當成書籤標籤
// ---------------------------------------------------------------------------

/** 判斷貼紙是否屬於可跳轉書籤 Tag */
export function isBookmarkTagSticker(sticker: StickerItem): boolean {
  return sticker.category === 'tag';
}

/** 僅回傳書籤類別的貼紙陣列 */
export function filterBookmarkTagStickers(stickers: readonly StickerItem[]): StickerItem[] {
  return stickers.filter(isBookmarkTagSticker);
}

/** 依書籤名稱統計數量（例如 `{ 佳句: 2, 錯別字: 1 }`，供 Class View 與 Excel 匯出共用） */
export function countBookmarkTagsByLabel(
  stickers: readonly StickerItem[],
): Record<string, number> {
  const counts: Record<string, number> = {};
  for (let i = 0; i < stickers.length; i++) {
    const item = stickers[i];
    if (!isBookmarkTagSticker(item)) continue;
    counts[item.label] = (counts[item.label] ?? 0) + 1;
  }
  return counts;
}

/** 提取某位學生在指定範圍（全功課或單一文件／頁面）內的所有書籤 Tag */
export function extractStudentBookmarkTags(params: {
  studentDocId: string;
  documents: readonly LessonDocument[];
  pages: readonly Page[];
  pageDataByPageId: ReadonlyMap<string, StudentPageData>;
  onlyDocumentId?: string;
  onlyPageId?: string;
}): BookmarkTagHit[] {
  const { studentDocId, documents, pages, pageDataByPageId, onlyDocumentId, onlyPageId } = params;

  const docMap = new Map<string, LessonDocument>();
  for (const doc of documents) {
    docMap.set(doc.id, doc);
  }

  // 依文件順序與頁碼排序，確保 Class View 卡片上的書籤順序穩定可預期
  const sortedPages = [...pages]
    .filter((p) => {
      if (onlyPageId && p.id !== onlyPageId) return false;
      if (onlyDocumentId && p.documentId !== onlyDocumentId) return false;
      return true;
    })
    .sort((a, b) => {
      const docA = docMap.get(a.documentId)?.sortOrder ?? 0;
      const docB = docMap.get(b.documentId)?.sortOrder ?? 0;
      if (docA !== docB) return docA - docB;
      return a.sortOrder - b.sortOrder;
    });

  const hits: BookmarkTagHit[] = [];
  for (const page of sortedPages) {
    const doc = docMap.get(page.documentId);
    if (!doc) continue;
    const pageData = pageDataByPageId.get(page.id);
    if (!pageData || pageData.stickers.length === 0) continue;

    for (const sticker of pageData.stickers) {
      if (!isBookmarkTagSticker(sticker)) continue;
      hits.push({
        sticker,
        studentDocId,
        documentId: doc.id,
        documentTitle: doc.title,
        pageId: page.id,
        pageIndex: page.sortOrder,
      });
    }
  }
  return hits;
}

/** 將書籤命中項目直接轉為 openStudentAt(target) 所需的精準跳轉目標 */
export function bookmarkHitToFocusTarget(hit: BookmarkTagHit): FocusTarget {
  return {
    studentDocId: hit.studentDocId,
    documentId: hit.documentId,
    pageId: hit.pageId,
    kind: 'sticker',
    stickerId: hit.sticker.id,
    focusPoint: { x: hit.sticker.x, y: hit.sticker.y },
  };
}

// ---------------------------------------------------------------------------
// 學生作答狀態判定（支援按頁與按題 AnswerZone）
// ---------------------------------------------------------------------------

/** 判斷學生是否在單一頁面留下任何筆跡或文字作答（不含老師批改層） */
export function hasStudentAttemptedPage(pageData: StudentPageData | undefined): boolean {
  if (!pageData) return false;
  if (pageData.studentStrokes.length > 0) return true;
  return pageData.studentTexts.some((tb) => tb.text.trim().length > 0);
}

/** 判斷學生是否在指定 AnswerZone 範圍內作答（用於「按題睇」的未作答篩選） */
export function hasStudentAttemptedZone(
  pageData: StudentPageData | undefined,
  zone: AnswerZone,
): boolean {
  if (!pageData) return false;

  for (const stroke of pageData.studentStrokes) {
    if (doesStrokeIntersectRect(stroke, zone)) {
      return true;
    }
  }

  for (const tb of pageData.studentTexts) {
    if (tb.text.trim().length === 0) continue;
    // 檢查文字框左上角或水平中點是否落於答題框內
    if (
      hitTestRect(zone, { x: tb.x, y: tb.y }) ||
      hitTestRect(zone, { x: tb.x + tb.w * 0.5, y: tb.y })
    ) {
      return true;
    }
  }

  return false;
}

// ---------------------------------------------------------------------------
// Class View 綜合篩選器
// ---------------------------------------------------------------------------

/** 依狀態、書籤 Tag 與搜尋關鍵字篩選學生卡片列表 */
export function filterClassStudents<T extends StudentFilterCard>(
  cards: readonly T[],
  filter: ClassViewFilter,
): T[] {
  const query = filter.searchQuery.trim().toLowerCase();
  const requiredTagIds = filter.bookmarkTagPresetIds;

  return cards.filter((card) => {
    // 1. 狀態篩選
    switch (filter.status) {
      case 'need_help':
        if (!card.student.needHelp) return false;
        break;
      case 'scored':
        if (!card.hasScore) return false;
        break;
      case 'unscored':
        if (card.hasScore) return false;
        break;
      case 'attempted':
        if (!card.hasAttempted) return false;
        break;
      case 'unattempted':
        if (card.hasAttempted) return false;
        break;
      case 'all':
      default:
        break;
    }

    // 2. 書籤 Tag 篩選（具備任一選定書籤即命中）
    if (requiredTagIds.length > 0) {
      const studentTagSet = new Set(card.bookmarkTags.map((hit) => hit.sticker.presetId));
      const matched = requiredTagIds.some((tagId) => studentTagSet.has(tagId));
      if (!matched) return false;
    }

    // 3. 姓名／學號關鍵字搜尋
    if (query.length > 0) {
      const nameHit = card.student.displayName.toLowerCase().includes(query);
      const keyHit = card.student.studentKey.toLowerCase().includes(query);
      const noHit = (card.student.studentNo ?? '').toLowerCase().includes(query);
      if (!nameHit && !keyHit && !noHit) return false;
    }

    return true;
  });
}
