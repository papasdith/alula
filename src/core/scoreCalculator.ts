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
  /** 僅來自數字輸入框的基準分數（不含貼紙） */
  numericBase: number | null;
  /** 落於該答題區內的分數貼紙加總 */
  stickerSum: number;
  maxScore: number;
  source: Exclude<ScoreSource, 'manual_total'>;
  zoneThumbUrl: string | null;
}

export interface DocumentScoreSummary {
  document: LessonDocument;
  earnedScore: number | null;
  maxScore: number;
  zoneScores: ZoneScoreResult[];
  /** 落於答題區以外（紙張空白／邊緣）的分數貼紙加總 */
  unzonedStickerScore: number;
  bookmarkTagCounts: Record<string, number>;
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
  totalBookmarkTagCounts: Record<string, number>;
}

/**
 * 計算單一 AnswerZone 的分數：
 * - 無手動數字分時：直接加總落於答題區內的全部正負分數貼紙（最低為 0）
 * - 有手動數字分（評分卡或答題框輸入）時：以該數字分為基準，加上「之後才蓋印」的分數貼紙，
 *   確保永遠不會因先貼貼紙再改數字、之後清空貼紙而出現負分異常（例如 -60 分）
 */
export function calculateZoneScore(
  zone: AnswerZone,
  scoreRecord: ScoreRecord | undefined,
  pageStickers: readonly StickerItem[],
): ZoneScoreResult {
  const thumbUrl = scoreRecord?.zoneThumbUrl ?? null;
  const hasNumeric =
    scoreRecord !== undefined &&
    scoreRecord.numericScore !== null &&
    Number.isFinite(scoreRecord.numericScore) &&
    scoreRecord.numericScore >= 0;
  const numericBase = hasNumeric ? (scoreRecord.numericScore as number) : null;
  const numericUpdatedAtMs =
    hasNumeric && scoreRecord?.updatedAt ? Date.parse(scoreRecord.updatedAt) || 0 : 0;

  let allStickerSum = 0;
  let postNumericStickerSum = 0;
  let hasAnySticker = false;

  for (let i = 0; i < pageStickers.length; i++) {
    const st = pageStickers[i];
    if (st.category !== 'score' || typeof st.points !== 'number') continue;
    if (hitTestRect(zone, { x: st.x, y: st.y })) {
      allStickerSum += st.points;
      hasAnySticker = true;
      if (hasNumeric && st.createdAt >= numericUpdatedAtMs) {
        postNumericStickerSum += st.points;
      }
    }
  }

  if (hasNumeric) {
    const combined = Math.max(0, Math.round(((numericBase as number) + postNumericStickerSum) * 100) / 100);
    return {
      zone,
      score: combined,
      numericBase,
      stickerSum: postNumericStickerSum,
      maxScore: zone.maxScore,
      source: 'numeric',
      zoneThumbUrl: thumbUrl,
    };
  }

  if (hasAnySticker) {
    return {
      zone,
      score: Math.max(0, Math.round(allStickerSum * 100) / 100),
      numericBase: null,
      stickerSum: allStickerSum,
      maxScore: zone.maxScore,
      source: 'sticker',
      zoneThumbUrl: thumbUrl,
    };
  }

  return {
    zone,
    score: null,
    numericBase: null,
    stickerSum: 0,
    maxScore: zone.maxScore,
    source: 'none',
    zoneThumbUrl: thumbUrl,
  };
}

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

  // 統計整份文件貼紙，並把「落在答題區以外」的分數貼紙也計入總分，絕不遺漏
  const allDocStickers: StickerItem[] = [];
  let unzonedStickerScore = 0;
  let hasUnzonedScoreSticker = false;

  for (const page of docPages) {
    const data = pageDataByPageId.get(page.id);
    if (!data) continue;
    allDocStickers.push(...data.stickers);

    const zonesOnPage = docZones.filter((z) => z.pageId === page.id);
    for (const st of data.stickers) {
      if (st.category !== 'score' || typeof st.points !== 'number') continue;
      const insideAnyZone = zonesOnPage.some((z) => hitTestRect(z, { x: st.x, y: st.y }));
      if (!insideAnyZone) {
        unzonedStickerScore += st.points;
        hasUnzonedScoreSticker = true;
      }
    }
  }

  const earnedScore: number | null =
    anyZoneScored || hasUnzonedScoreSticker
      ? Math.max(0, Math.round((zoneSum + unzonedStickerScore) * 100) / 100)
      : null;

  const bookmarkTagCounts = countBookmarkTagsByLabel(allDocStickers);
  return {
    document: doc,
    earnedScore,
    maxScore,
    zoneScores,
    unzonedStickerScore,
    bookmarkTagCounts,
    bookmarkTagLabels: Object.keys(bookmarkTagCounts),
  };
}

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
    totalScore = Math.round(earnedSum * 100) / 100;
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
