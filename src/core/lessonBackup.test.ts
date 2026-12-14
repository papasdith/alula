import { describe, expect, it } from 'vitest';
import {
  buildBackupFileName,
  parseLessonBackup,
  serializeLessonBackup,
  type LessonBackupBundle,
} from './lessonBackup';

const sampleBundle: LessonBackupBundle = {
  lesson: {
    id: 'les_1',
    teacherId: 't_1',
    workCode: 'CHI-842',
    title: '中五上考卷二 寫作能力',
    mode: 'batch',
    archived: false,
    customComments: [],
    customScoreStamps: [],
    customBookmarkTags: [],
    schemeBank: [],
    createdAt: '2026-12-14T00:00:00Z',
    updatedAt: '2026-12-14T01:00:00Z',
  },
  documents: [
    {
      id: 'doc_1',
      lessonId: 'les_1',
      title: '學生答卷',
      sortOrder: 0,
      createdAt: '2026-12-14T00:00:00Z',
    },
  ],
  pages: [
    {
      id: 'pg_1',
      documentId: 'doc_1',
      sortOrder: 0,
      baseImageUrl: 'https://example.com/p1.jpg',
      width: 1000,
      height: 1414,
      masterStrokes: [],
      masterTexts: [],
    },
  ],
  zones: [
    {
      id: 'z_1',
      pageId: 'pg_1',
      documentId: 'doc_1',
      label: 'Q1',
      maxScore: 4,
      x: 0.1,
      y: 0.2,
      w: 0.5,
      h: 0.2,
      sortOrder: 0,
      markingScheme: { text: '言之成理即可' },
    },
  ],
  students: [
    {
      id: 'stu_1',
      lessonId: 'les_1',
      studentKey: '5219_梁紫妍',
      studentNo: '5219',
      displayName: '梁紫妍',
      needHelp: false,
      manualTotalScore: 74,
      updatedAt: '2026-12-14T01:00:00Z',
    },
  ],
  studentPageData: [],
  scoreRecords: [
    {
      id: 'sc_1',
      studentDocId: 'stu_1',
      zoneId: 'z_1',
      numericScore: 4,
      zoneThumbUrl: null,
      status: 'confirmed',
      updatedAt: '2026-12-14T01:00:00Z',
    },
  ],
};

describe('lessonBackup', () => {
  it('round-trips a full lesson bundle cleanly', () => {
    const json = serializeLessonBackup(sampleBundle);
    const parsed = parseLessonBackup(json);
    expect(parsed.app).toBe('alula');
    expect(parsed.schemaVersion).toBe(1);
    expect(parsed.bundle.lesson.title).toBe('中五上考卷二 寫作能力');
    expect(parsed.bundle.zones).toHaveLength(1);
    expect(parsed.bundle.students[0].manualTotalScore).toBe(74);
    expect(parsed.bundle.scoreRecords[0].numericScore).toBe(4);
  });

  it('rejects malformed or non-Alula JSON cleanly', () => {
    expect(() => parseLessonBackup('not json')).toThrow('JSON');
    expect(() => parseLessonBackup(JSON.stringify({ app: 'other' }))).toThrow('Alula');
  });

  it('sanitizes filenames safely', () => {
    const name = buildBackupFileName('閱讀/理解:卷一?', 'CHI-842');
    expect(name).toMatch(/^Alula備份_閱讀_理解_卷一__CHI-842_\d{8}\.json$/);
  });
});
