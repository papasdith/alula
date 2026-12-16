import type {
  AnswerZone,
  Lesson,
  LessonDocument,
  Page,
  ScoreRecord,
  StudentDoc,
  StudentPageData,
} from './types';

export interface LessonBackupBundle {
  lesson: Lesson;
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  students: StudentDoc[];
  studentPageData: StudentPageData[];
  scoreRecords: ScoreRecord[];
}

export interface AlulaLessonBackupV1 {
  app: 'alula';
  schemaVersion: 1;
  exportedAt: string;
  bundle: LessonBackupBundle;
}

export function buildBackupFileName(lessonTitle: string, workCode: string): string {
  const safeTitle = lessonTitle
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .slice(0, 40) || '未命名功課';
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `Alula備份_${safeTitle}_${workCode}_${stamp}.json`;
}

export function buildTemplateFileName(lessonTitle: string): string {
  const safeTitle = lessonTitle
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_')
    .slice(0, 40) || '未命名母版';
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  return `Alula空白母版_${safeTitle}_${stamp}.json`;
}

export function serializeLessonBackup(bundle: LessonBackupBundle): string {
  const payload: AlulaLessonBackupV1 = {
    app: 'alula',
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    bundle,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * 匯出純空白母版（保留全部工作紙底圖、老師母版筆跡／文字、題目框與評分準則，完全清空學生作答與分數），
 * 日後於首頁 ⚙️「匯入還原備份（.json）」匯入即可重複派發給新班別或下學年使用。
 */
export function serializeLessonTemplateBackup(
  bundle: Pick<LessonBackupBundle, 'lesson' | 'documents' | 'pages' | 'zones'>,
): string {
  return serializeLessonBackup({
    lesson: bundle.lesson,
    documents: bundle.documents,
    pages: bundle.pages,
    zones: bundle.zones,
    students: [],
    studentPageData: [],
    scoreRecords: [],
  });
}

export function parseLessonBackup(rawText: string): AlulaLessonBackupV1 {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('備份檔案不是有效的 JSON 格式，請確認檔案是否完整。');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('備份檔案內容無效。');
  }

  const obj = parsed as Partial<AlulaLessonBackupV1>;
  if (obj.app !== 'alula' || obj.schemaVersion !== 1 || !obj.bundle) {
    throw new Error('這不是受支援的 Alula 功課備份檔（v1）。');
  }

  const b = obj.bundle as Partial<LessonBackupBundle>;
  if (!b.lesson || typeof b.lesson.title !== 'string' || !b.lesson.title.trim()) {
    throw new Error('備份檔缺少有效的功課標題資料。');
  }
  if (!Array.isArray(b.documents) || !Array.isArray(b.pages)) {
    throw new Error('備份檔缺少文件或頁面資料。');
  }

  return {
    app: 'alula',
    schemaVersion: 1,
    exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
    bundle: {
      lesson: b.lesson,
      documents: b.documents,
      pages: b.pages,
      zones: Array.isArray(b.zones) ? b.zones : [],
      students: Array.isArray(b.students) ? b.students : [],
      studentPageData: Array.isArray(b.studentPageData) ? b.studentPageData : [],
      scoreRecords: Array.isArray(b.scoreRecords) ? b.scoreRecords : [],
    },
  };
}
