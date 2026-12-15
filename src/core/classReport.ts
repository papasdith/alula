import {
  calculateStudentLessonScore,
  type StudentLessonScoreSummary,
} from './scoreCalculator';
import type {
  AnswerZone,
  LessonDocument,
  Page,
  ScoreRecord,
  StudentDoc,
  StudentPageData,
} from './types';

export interface ClassScoreReport {
  lessonMaxScore: number;
  documents: LessonDocument[];
  /** 全班所有出現過或預設的書籤 Tag 名稱，供 Excel 欄位對齊 */
  allBookmarkTagLabels: string[];
  studentRows: StudentLessonScoreSummary[];
  totalStudents: number;
  scoredStudentCount: number;
  averageScore: number | null;
}

/**
 * 產出全班完整成績分析報表：
 * 直接對應 §3.8 Excel Sheet 1「全班總覽」與 Sheet 2+「個別文件明細」之資料來源，
 * 同時供 Teacher Dashboard / Class View 顯示統計指標。
 */
export function buildClassScoreReport(params: {
  students: readonly StudentDoc[];
  documents: readonly LessonDocument[];
  pages: readonly Page[];
  zones: readonly AnswerZone[];
  scoreRecords: readonly ScoreRecord[];
  pageDataList: readonly StudentPageData[];
  defaultTagLabels?: readonly string[];
}): ClassScoreReport {
  const {
    students,
    documents,
    pages,
    zones,
    scoreRecords,
    pageDataList,
    defaultTagLabels = ['⭐ 佳作參考', '📌 常見錯誤', '🔍 需再講解'],
  } = params;

  const sortedDocs = [...documents].sort((a, b) => a.sortOrder - b.sortOrder);
  const sortedStudents = [...students].sort((a, b) => {
    const noA = a.studentNo ?? '';
    const noB = b.studentNo ?? '';
    if (noA !== noB) return noA.localeCompare(noB, 'zh-Hant', { numeric: true });
    return a.displayName.localeCompare(b.displayName, 'zh-Hant');
  });

  const tagLabelSet = new Set<string>(defaultTagLabels);
  const studentRows: StudentLessonScoreSummary[] = [];

  let scoredStudentCount = 0;
  let scoreTotalAcrossClass = 0;

  for (const student of sortedStudents) {
    const row = calculateStudentLessonScore({
      student,
      documents: sortedDocs,
      pages,
      zones,
      scoreRecords,
      pageDataList,
    });
    studentRows.push(row);

    for (const label of Object.keys(row.totalBookmarkTagCounts)) {
      tagLabelSet.add(label);
    }
    if (row.totalScore !== null) {
      scoredStudentCount += 1;
      scoreTotalAcrossClass += row.totalScore;
    }
  }

  const lessonMaxScore = zones.reduce((acc, z) => acc + z.maxScore, 0);
  const averageScore =
    scoredStudentCount > 0
      ? Math.round((scoreTotalAcrossClass / scoredStudentCount) * 100) / 100
      : null;

  return {
    lessonMaxScore,
    documents: sortedDocs,
    allBookmarkTagLabels: Array.from(tagLabelSet),
    studentRows,
    totalStudents: sortedStudents.length,
    scoredStudentCount,
    averageScore,
  };
}
