import { hitTestRect } from './hitTest';
import { countBookmarkTagsByLabel, hasStudentAttemptedPage } from './filters';
import type {
  AnswerZone,
  LessonDocument,
  Page,
  ScoreRecord,
  StickerItem,
  StudentDoc,
  StudentPageData,
} from './types';

export type ScoreSource = 'numeric' | 'sticker' | 'manual_total' | 'none';

export interface ZoneScoreResult {
  zone: AnswerZone;
  score: number | null;
  maxScore: number;
  source: Exclude<ScoreSource, 'manual_total'>;
  zoneThumbUrl: string | null;
}

export interface DocumentScoreSummary {
  document: LessonDocument;
  earnedScore: number | null;
  maxScore: number;
  zoneScores: ZoneScoreResult[];
  /** 該文件內所有書籤 Tag 統計（僅 category === 'tag'） */
  bookmarkTagCounts: Record<string, number>;
  /** 該文件內書籤 Tag 清單（供 Excel 個別文件明細頁使用） */
  bookmarkTagLabels: string[];
}

export interface StudentLessonScoreSummary {
  student: StudentDoc;
  totalScore: number | null;
  maxScore: number;
  source: ScoreSource;
  hasScore: boolean;
  hasAttempted: boolean;
  documentSummaries: DocumentScoreSummary[];
  /** 全功課書籤 Tag 統計（供 Excel 全班總覽頁使用） */
  totalBookmarkTagCounts: Record<string, number>;
}

// ---------------------------------------------------------------------------
// 單題（AnswerZone）分數計算
// ---------------------------------------------------------------------------

/**
 * 計算單一 AnswerZone 的分數：
 * 1. 優先採用老師直接輸入的數字分數（ScoreRecord.numericScore）
 * 2. 若無數字輸入，回退加總落在該 AnswerZone 內部的分數貼紙（category === 'score'）
 * 3. 兩者皆無時回傳 null（未計分）
 */
export function calculateZoneScore(
  zone: AnswerZone,
  scoreRecord: ScoreRecord | undefined,
  pageStickers: readonly StickerItem[],
): ZoneScoreResult {
  const thumbUrl = scoreRecord?.zoneThumbUrl ?? null;

  if (
    scoreRecord &&
    scoreRecord.numericScore !== null &&
    Number.isFinite(scoreRecord.numericScore)
  ) {
    return {
      zone,
      score: scoreRecord.numericScore,
      maxScore: zone.maxScore,
      source: 'numeric',
      zoneThumbUrl: thumbUrl,
    };
  }

  let stickerSum = 0;
  let hasScoreSticker = false;
  for (let i = 0; i < pageStickers.length; i++) {
    const st = pageStickers[i];
    if (st.category !== 'score' || typeof st.points !== 'number') continue;
    if (hitTestRect(zone, { x: st.x, y: st.y })) {
      stickerSum += st.points;
      hasScoreSticker = true;
    }
  }

  if (hasScoreSticker) {
    return {
      zone,
      score: stickerSum,
      maxScore: zone.maxScore,
      source: 'sticker',
      zoneThumbUrl: thumbUrl,
    };
  }

  return {
    zone,
    score: null,
    maxScore: zone.maxScore,
    source: 'none',
    zoneThumbUrl: thumbUrl,
  };
}

// ---------------------------------------------------------------------------
// 單份文件（Document）小計與書籤統計
// ---------------------------------------------------------------------------

export function calculateDocumentScore(params: {
  document: LessonDocument;
  pages: readonly Page[];
  zones: readonly AnswerZone[];
  scoreRecordByZoneId: ReadonlyMap<string, ScoreRecord>;
  pageDataByPageId: ReadonlyMap<string, StudentPageData>;
}): DocumentScoreSummary {
  const { document: doc, pages, zones, scoreRecordByZoneId, pageDataByPageId } = params;

  const docPages = pages
    .filter((p) => p.documentId === doc.id)
    .sort((a, b) => a.sortOrder - b.sortOrder);

  const pageOrderMap = new Map<string, number>();
  const docPageIds = new Set<string>();
  for (const p of docPages) {
    docPageIds.add(p.id);
    pageOrderMap.set(p.id, p.sortOrder);
  }

  const docZones = zones
    .filter((z) => docPageIds.has(z.pageId))
    .sort((a, b) => {
      const pa = pageOrderMap.get(a.pageId) ?? 0;
      const pb = pageOrderMap.get(b.pageId) ?? 0;
      if (pa !== pb) return pa - pb;
      return a.sortOrder - b.sortOrder;
    });

  const zoneScores: ZoneScoreResult[] = [];
  let maxScore = 0;
  let zoneSum = 0;
  let anyZoneScored = false;

  for (const zone of docZones) {
    const stickers = pageDataByPageId.get(zone.pageId)?.stickers ?? [];
    const result = calculateZoneScore(zone, scoreRecordByZoneId.get(zone.id), stickers);
    zoneScores.push(result);
    maxScore += zone.maxScore;
    if (result.score !== null) {
      zoneSum += result.score;
      anyZoneScored = true;
    }
  }

  const allDocStickers: StickerItem[] = [];
  for (const page of docPages) {
    const data = pageDataByPageId.get(page.id);
    if (data) {
      allDocStickers.push(...data.stickers);
    }
  }

  let earnedScore: number | null = anyZoneScored ? zoneSum : null;
  if (docZones.length === 0) {
    let fallbackSum = 0;
    let foundScoreSticker = false;
    for (const st of allDocStickers) {
      if (st.category === 'score' && typeof st.points === 'number') {
        fallbackSum += st.points;
        foundScoreSticker = true;
      }
    }
    if (foundScoreSticker) {
      earnedScore = fallbackSum;
    }
  }

  const bookmarkTagCounts = countBookmarkTagsByLabel(allDocStickers);
  return {
    document: doc,
    earnedScore,
    maxScore,
    zoneScores,
    bookmarkTagCounts,
    bookmarkTagLabels: Object.keys(bookmarkTagCounts),
  };
}

// ---------------------------------------------------------------------------
// 單一學生全功課總分計算與徽章格式化
// ---------------------------------------------------------------------------

export function calculateStudentLessonScore(params: {
  student: StudentDoc;
  documents: readonly LessonDocument[];
  pages: readonly Page[];
  zones: readonly AnswerZone[];
  scoreRecords: readonly ScoreRecord[];
  pageDataList: readonly StudentPageData[];
}): StudentLessonScoreSummary {
  const { student, documents, pages, zones, scoreRecords, pageDataList } = params;
  const sortedDocs = [...documents].sort((a, b) => a.sortOrder - b.sortOrder);

  const scoreRecordByZoneId = new Map<string, ScoreRecord>();
  for (const rec of scoreRecords) {
    if (rec.studentDocId === student.id) {
      scoreRecordByZoneId.set(rec.zoneId, rec);
    }
  }

  const pageDataByPageId = new Map<string, StudentPageData>();
  let hasAttempted = false;
  for (const pd of pageDataList) {
    if (pd.studentDocId === student.id) {
      pageDataByPageId.set(pd.pageId, pd);
      if (!hasAttempted && hasStudentAttemptedPage(pd)) {
        hasAttempted = true;
      }
    }
  }

  const documentSummaries: DocumentScoreSummary[] = [];
  const totalBookmarkTagCounts: Record<string, number> = {};
  let maxScore = 0;
  let earnedSum = 0;
  let anyDocScored = false;
  let anyNumericSource = false;

  for (const doc of sortedDocs) {
    const summary = calculateDocumentScore({
      document: doc,
      pages,
      zones,
      scoreRecordByZoneId,
      pageDataByPageId,
    });
    documentSummaries.push(summary);
    maxScore += summary.maxScore;

    if (summary.earnedScore !== null) {
      earnedSum += summary.earnedScore;
      anyDocScored = true;
    }
    if (summary.zoneScores.some((zs) => zs.source === 'numeric')) {
      anyNumericSource = true;
    }
    for (const [label, count] of Object.entries(summary.bookmarkTagCounts)) {
      totalBookmarkTagCounts[label] = (totalBookmarkTagCounts[label] ?? 0) + count;
    }
  }

  const hasManualTotal =
    student.manualTotalScore !== null &&
    student.manualTotalScore !== undefined &&
    Number.isFinite(student.manualTotalScore);

  let totalScore: number | null = null;
  let source: ScoreSource = 'none';
  if (hasManualTotal) {
    totalScore = student.manualTotalScore as number;
    source = 'manual_total';
  } else if (anyDocScored) {
    totalScore = earnedSum;
    source = anyNumericSource ? 'numeric' : 'sticker';
  }

  return {
    student,
    totalScore,
    maxScore,
    source,
    hasScore: totalScore !== null,
    hasAttempted,
    documentSummaries,
    totalBookmarkTagCounts,
  };
}

/** 格式化綠色分數徽章文字（例如 `12 / 15` 或 `6 分`） */
export function formatScoreBadge(
  earned: number | null,
  maxScore: number,
): { hasScore: boolean; text: string | null } {
  if (earned === null || !Number.isFinite(earned)) {
    return { hasScore: false, text: null };
  }
  const rounded = Math.round(earned * 100) / 100;
  if (maxScore > 0) {
    return { hasScore: true, text: `${rounded} / ${maxScore}` };
  }
  return { hasScore: true, text: `${rounded} 分` };
}
