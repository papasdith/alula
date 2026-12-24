import { generateWorkCode, normalizeWorkCode } from '../constants';
import { buildClassInspectToken } from '../studentRoute';
import type { LessonScoringConfig } from '../scoringFormula';
import type {
  AnswerZone,
  Lesson,
  LessonDocument,
  LessonMode,
  LessonSummary,
  Page,
  SchemeBankItem,
  ScoreRecord,
  StudentDoc,
  StudentPageData,
} from '../types';
import {
  createLocalId,
  loadLocalWorkspaceData,
  saveLocalWorkspaceData,
} from './localWorkspaceStorage';
import { isSupabaseConfigured } from './supabaseClient';
import {
  cloudLessonRepo,
  getCloudLessonPublicInfo,
  type ClassInspectionBundleResult,
  type ClassInspectionStatusResult,
  type LessonInspectionSettingsPatch,
  type LessonStudentStage,
  type PublicLessonInfo,
  type StudentPortalLessonItem,
} from './supabaseRepos';

export type {
  ClassInspectionBundleResult,
  ClassInspectionStatusResult,
  LessonInspectionSettingsPatch,
  LessonStudentStage,
  StudentPortalLessonItem,
};

function assertUniqueWorkCode(
  lessons: readonly Lesson[],
  rawCode: string,
  ignoreLessonId?: string,
): string {
  const code = normalizeWorkCode(rawCode);
  if (!code) {
    throw new Error('請輸入有效的 Work Code（例如 CHI-842）。');
  }
  const duplicate = lessons.find((l) => l.workCode === code && l.id !== ignoreLessonId);
  if (duplicate) {
    throw new Error(`Work Code「${code}」已被功課《${duplicate.title}》使用，請改用其他代碼。`);
  }
  return code;
}

export interface LessonWorkspaceBundle {
  lesson: Lesson;
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  students: StudentDoc[];
  studentPageData: StudentPageData[];
  scoreRecords: ScoreRecord[];
}

export const lessonRepo = {
  async listLessonSummaries(options?: { includeArchived?: boolean }): Promise<LessonSummary[]> {
    if (isSupabaseConfigured()) return cloudLessonRepo.listLessonSummaries(options);
    const data = await loadLocalWorkspaceData();
    return [...data.lessons]
      .filter((l) => (options?.includeArchived ? true : !l.archived))
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .map((lesson) => {
        const docs = data.documents.filter((d) => d.lessonId === lesson.id);
        const docIds = new Set(docs.map((d) => d.id));
        const pageCount = data.pages.filter((p) => docIds.has(p.documentId)).length;
        const students = data.studentDocs.filter((s) => s.lessonId === lesson.id);
        return {
          lesson,
          documentCount: docs.length,
          pageCount,
          studentCount: students.length,
          needHelpCount: students.filter((s) => s.needHelp).length,
          lastUpdatedAt: lesson.updatedAt,
        };
      });
  },

  async setLessonArchived(lessonId: string, archived: boolean): Promise<void> {
    if (isSupabaseConfigured()) return cloudLessonRepo.setLessonArchived(lessonId, archived);
    const data = await loadLocalWorkspaceData();
    const target = data.lessons.find((l) => l.id === lessonId);
    if (!target) throw new Error('找不到該功課。');
    target.archived = archived;
    target.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
  },

  async batchUpdateLessonStage(lessonIds: string[], stage: LessonStudentStage): Promise<void> {
    if (isSupabaseConfigured()) {
      return cloudLessonRepo.batchUpdateLessonStage(lessonIds, stage);
    }
    const idSet = new Set(lessonIds);
    const data = await loadLocalWorkspaceData();
    for (const l of data.lessons) {
      if (!idSet.has(l.id)) continue;
      l.submissionLocked = stage !== 'open';
      l.gradingPublished = stage === 'graded' || stage === 'correction';
      l.correctionEnabled = stage === 'correction';
    }
    await saveLocalWorkspaceData(data);
  },

  async batchUpdateInspectionSettings(
    lessonIds: string[],
    patch: LessonInspectionSettingsPatch,
  ): Promise<void> {
    if (isSupabaseConfigured()) {
      return cloudLessonRepo.batchUpdateInspectionSettings(lessonIds, patch);
    }
    const idSet = new Set(lessonIds);
    const data = await loadLocalWorkspaceData();
    for (const l of data.lessons) {
      if (!idSet.has(l.id)) continue;
      l.inspectEnabled = patch.inspectEnabled;
      if (patch.inspectPasscode !== undefined) {
        l.inspectPasscode = patch.inspectPasscode?.trim() || null;
      }
      if (patch.inspectExpiresAt !== undefined) {
        l.inspectExpiresAt = patch.inspectExpiresAt || null;
      }
      if (patch.inspectAllowDownload !== undefined) {
        l.inspectAllowDownload = patch.inspectAllowDownload;
      }
    }
    await saveLocalWorkspaceData(data);
  },

  async getLessonWorkspace(lessonId: string): Promise<LessonWorkspaceBundle | null> {
    if (isSupabaseConfigured()) return cloudLessonRepo.getLessonWorkspace(lessonId);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) return null;

    const documents = data.documents
      .filter((d) => d.lessonId === lessonId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const docIds = new Set(documents.map((d) => d.id));

    const pages = data.pages
      .filter((p) => docIds.has(p.documentId))
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const pageIds = new Set(pages.map((p) => p.id));

    const zones = data.zones
      .filter((z) => pageIds.has(z.pageId))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    let students = data.studentDocs.filter((s) => s.lessonId === lessonId);
    // 若新功課尚無學生，為 Phase 3 批改工作台自動提供 4 位示範學生以便即刻試改
    if (students.length === 0) {
      const now = new Date().toISOString();
      const seeded: StudentDoc[] = [
        { id: createLocalId('stu'), lessonId, studentKey: '01 陳小明', studentNo: '01', displayName: '陳小明', needHelp: false, updatedAt: now },
        { id: createLocalId('stu'), lessonId, studentKey: '02 林詩雅', studentNo: '02', displayName: '林詩雅', needHelp: false, updatedAt: now },
        { id: createLocalId('stu'), lessonId, studentKey: '03 張志豪', studentNo: '03', displayName: '張志豪', needHelp: true, updatedAt: now },
        { id: createLocalId('stu'), lessonId, studentKey: '04 黃家欣', studentNo: '04', displayName: '黃家欣', needHelp: false, updatedAt: now },
      ];
      data.studentDocs.push(...seeded);
      await saveLocalWorkspaceData(data);
      students = seeded;
    }

    const studentIds = new Set(students.map((s) => s.id));
    const studentPageData = data.studentPageData.filter((pd) => studentIds.has(pd.studentDocId));
    const scoreRecords = data.scoreRecords.filter((sr) => studentIds.has(sr.studentDocId));

    return { lesson, documents, pages, zones, students, studentPageData, scoreRecords };
  },

  async getLessonWorkspaceByWorkCode(rawWorkCode: string): Promise<LessonWorkspaceBundle | null> {
    const code = normalizeWorkCode(rawWorkCode);
    if (!code) return null;
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => !l.archived && l.workCode === code);
    if (!lesson) return null;

    const documents = data.documents
      .filter((d) => d.lessonId === lesson.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const docIds = new Set(documents.map((d) => d.id));

    const pages = data.pages
      .filter((p) => docIds.has(p.documentId))
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const pageIds = new Set(pages.map((p) => p.id));

    const zones = data.zones
      .filter((z) => pageIds.has(z.pageId))
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const students = data.studentDocs.filter((s) => s.lessonId === lesson.id);
    const studentIds = new Set(students.map((s) => s.id));
    const studentPageData = data.studentPageData.filter((pd) => studentIds.has(pd.studentDocId));
    const scoreRecords = data.scoreRecords.filter((sr) => studentIds.has(sr.studentDocId));

    return { lesson, documents, pages, zones, students, studentPageData, scoreRecords };
  },

  /** 查詢全班查簿連結狀態（檢查是否已開放、過期或需密碼） */
  async getClassInspectionStatus(
    rawWorkCode: string,
    rawToken: string,
  ): Promise<ClassInspectionStatusResult> {
    if (isSupabaseConfigured()) {
      return cloudLessonRepo.getClassInspectionStatus(rawWorkCode, rawToken);
    }
    const bundle = await this.getLessonWorkspaceByWorkCode(rawWorkCode);
    if (!bundle || buildClassInspectToken(bundle.lesson.id) !== rawToken.trim().toLowerCase()) {
      return { status: 'not_found' };
    }
    const l = bundle.lesson;
    if (l.archived || !l.inspectEnabled) {
      return { status: 'disabled', lessonTitle: l.title, workCode: l.workCode };
    }
    if (l.inspectExpiresAt && new Date(l.inspectExpiresAt).getTime() <= Date.now()) {
      return { status: 'expired', lessonTitle: l.title, workCode: l.workCode, expiresAt: l.inspectExpiresAt };
    }
    if (l.inspectPasscode && l.inspectPasscode.trim()) {
      return {
        status: 'requires_passcode',
        lessonTitle: l.title,
        workCode: l.workCode,
        allowDownload: Boolean(l.inspectAllowDownload),
        expiresAt: l.inspectExpiresAt ?? null,
      };
    }
    return {
      status: 'ok',
      lessonTitle: l.title,
      workCode: l.workCode,
      allowDownload: Boolean(l.inspectAllowDownload),
      expiresAt: l.inspectExpiresAt ?? null,
    };
  },

  /** 全班一條連結唯讀查簿專頁查詢（核對 Work Code ＋ 安全碼 ＋ 開關 ＋ 過期日 ＋ 密碼） */
  async getClassInspectionBundle(
    rawWorkCode: string,
    rawToken: string,
    passcode?: string,
  ): Promise<ClassInspectionBundleResult> {
    if (isSupabaseConfigured()) {
      return cloudLessonRepo.getClassInspectionBundle(rawWorkCode, rawToken, passcode);
    }
    const bundle = await this.getLessonWorkspaceByWorkCode(rawWorkCode);
    if (!bundle || buildClassInspectToken(bundle.lesson.id) !== rawToken.trim().toLowerCase()) {
      return { bundle: null, allowDownload: false, error: 'NOT_FOUND' };
    }
    const l = bundle.lesson;
    if (l.archived || !l.inspectEnabled) {
      return { bundle: null, allowDownload: false, error: 'DISABLED' };
    }
    if (l.inspectExpiresAt && new Date(l.inspectExpiresAt).getTime() <= Date.now()) {
      return { bundle: null, allowDownload: false, error: 'EXPIRED' };
    }
    if (l.inspectPasscode && l.inspectPasscode.trim()) {
      if ((passcode ?? '').trim().toLowerCase() !== l.inspectPasscode.trim().toLowerCase()) {
        return { bundle: null, allowDownload: false, error: 'INVALID_PASSCODE' };
      }
    }
    return { bundle, allowDownload: Boolean(l.inspectAllowDownload) };
  },

  /** 學生入座頁公開資訊查詢（雲端走 RPC、本機讀 IndexedDB，皆不暴露全班名單） */
  async getLessonPublicInfoByCode(rawWorkCode: string): Promise<PublicLessonInfo | null> {
    if (isSupabaseConfigured()) return getCloudLessonPublicInfo(rawWorkCode);
    const bundle = await this.getLessonWorkspaceByWorkCode(rawWorkCode);
    if (!bundle) return null;
    return {
      lessonId: bundle.lesson.id,
      lessonTitle: bundle.lesson.title,
      workCode: bundle.lesson.workCode,
      documentCount: bundle.documents.length,
      pageCount: bundle.pages.length,
    };
  },

  async suggestUniqueWorkCode(prefix = 'CHI'): Promise<string> {
    if (isSupabaseConfigured()) return cloudLessonRepo.suggestUniqueWorkCode(prefix);
    const data = await loadLocalWorkspaceData();
    const used = new Set(data.lessons.map((l) => l.workCode));
    for (let i = 0; i < 30; i++) {
      const candidate = generateWorkCode(prefix);
      if (!used.has(candidate)) return candidate;
    }
    return `${prefix}-${Date.now().toString().slice(-4)}`;
  },

  async createLesson(params: {
    title: string;
    workCode: string;
    mode?: LessonMode;
  }): Promise<Lesson> {
    if (isSupabaseConfigured()) return cloudLessonRepo.createLesson(params);
    const data = await loadLocalWorkspaceData();
    const title = params.title.trim();
    if (!title) throw new Error('請輸入功課名稱。');
    const workCode = assertUniqueWorkCode(data.lessons, params.workCode);

    const now = new Date().toISOString();
    const lesson: Lesson = {
      id: createLocalId('lesson'),
      teacherId: 'local_teacher',
      workCode,
      title,
      mode: params.mode ?? 'live',
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    data.lessons.push(lesson);
    await saveLocalWorkspaceData(data);
    return lesson;
  },

  async updateLesson(lessonId: string, patch: { title?: string; workCode?: string }): Promise<Lesson> {
    if (isSupabaseConfigured()) return cloudLessonRepo.updateLesson(lessonId, patch);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) throw new Error('找不到該功課。');

    if (patch.title !== undefined) {
      const cleanTitle = patch.title.trim();
      if (!cleanTitle) throw new Error('功課名稱不可為空白。');
      lesson.title = cleanTitle;
    }
    if (patch.workCode !== undefined) {
      lesson.workCode = assertUniqueWorkCode(data.lessons, patch.workCode, lessonId);
    }
    lesson.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
    return { ...lesson };
  },

  async duplicateLesson(lessonId: string): Promise<Lesson> {
    if (isSupabaseConfigured()) return cloudLessonRepo.duplicateLesson(lessonId);
    const data = await loadLocalWorkspaceData();
    const source = data.lessons.find((l) => l.id === lessonId);
    if (!source) throw new Error('找不到要複製的功課。');

    const newCode = await this.suggestUniqueWorkCode(source.workCode.split('-')[0] || 'CHI');
    const now = new Date().toISOString();
    const newLesson: Lesson = {
      ...source,
      id: createLocalId('lesson'),
      workCode: newCode,
      title: `${source.title}（副本）`,
      createdAt: now,
      updatedAt: now,
    };
    data.lessons.push(newLesson);

    for (const doc of data.documents.filter((d) => d.lessonId === lessonId)) {
      const newDocId = createLocalId('doc');
      data.documents.push({ ...doc, id: newDocId, lessonId: newLesson.id, createdAt: now });

      for (const page of data.pages.filter((p) => p.documentId === doc.id)) {
        const newPageId = createLocalId('page');
        data.pages.push({
          ...page,
          id: newPageId,
          documentId: newDocId,
          masterStrokes: structuredClone(page.masterStrokes),
          masterTexts: structuredClone(page.masterTexts),
        });

        for (const zone of data.zones.filter((z) => z.pageId === page.id)) {
          data.zones.push({
            ...zone,
            id: createLocalId('zone'),
            pageId: newPageId,
            documentId: newDocId,
            markingScheme: zone.markingScheme ? { ...zone.markingScheme } : null,
          });
        }
      }
    }

    await saveLocalWorkspaceData(data);
    return newLesson;
  },

  async deleteLesson(lessonId: string): Promise<void> {
    if (isSupabaseConfigured()) return cloudLessonRepo.deleteLesson(lessonId);
    const data = await loadLocalWorkspaceData();
    const docIds = new Set(data.documents.filter((d) => d.lessonId === lessonId).map((d) => d.id));
    const pageIds = new Set(data.pages.filter((p) => docIds.has(p.documentId)).map((p) => p.id));
    const stuIds = new Set(data.studentDocs.filter((s) => s.lessonId === lessonId).map((s) => s.id));

    data.lessons = data.lessons.filter((l) => l.id !== lessonId);
    data.documents = data.documents.filter((d) => d.lessonId !== lessonId);
    data.pages = data.pages.filter((p) => !docIds.has(p.documentId));
    data.zones = data.zones.filter((z) => !pageIds.has(z.pageId));
    data.studentDocs = data.studentDocs.filter((s) => s.lessonId !== lessonId);
    data.studentPageData = data.studentPageData.filter((pd) => !stuIds.has(pd.studentDocId));
    data.scoreRecords = data.scoreRecords.filter((sr) => !stuIds.has(sr.studentDocId));
    await saveLocalWorkspaceData(data);
  },

  /** 新增老師常用評語／短句至全班共用貼紙庫（方式 A 與方式 B 共用，預設空白） */
  async addCustomComment(lessonId: string, rawText: string) {
    if (isSupabaseConfigured()) return cloudLessonRepo.addCustomComment(lessonId, rawText);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) throw new Error('找不到該功課。');
    const text = rawText.trim();
    if (!text) return lesson.customComments ?? [];

    const current = lesson.customComments ?? [];
    if (current.some((c) => c.text === text)) return current;

    const next = [...current, { id: createLocalId('cmt'), text, createdAt: Date.now() }];
    lesson.customComments = next;
    await saveLocalWorkspaceData(data);
    return next;
  },

  /** 從全班共用評語貼紙庫移除指定短句 */
  async removeCustomComment(lessonId: string, commentId: string) {
    if (isSupabaseConfigured()) return cloudLessonRepo.removeCustomComment(lessonId, commentId);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) return [];
    const next = (lesson.customComments ?? []).filter((c) => c.id !== commentId);
    lesson.customComments = next;
    await saveLocalWorkspaceData(data);
    return next;
  },

  /** 新增老師自訂分數貼紙（如 +0.5、+3、-1） */
  async addCustomScoreStamp(lessonId: string, rawLabel: string, points: number) {
    if (isSupabaseConfigured()) {
      return cloudLessonRepo.addCustomScoreStamp(lessonId, rawLabel, points);
    }
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) return [];
    const label = rawLabel.trim();
    if (!label) return lesson.customScoreStamps ?? [];
    const current = lesson.customScoreStamps ?? [];
    if (current.some((s) => s.label === label)) return current;

    const next = [
      ...current,
      { id: createLocalId('cscr'), label, points, createdAt: Date.now() },
    ];
    lesson.customScoreStamps = next;
    await saveLocalWorkspaceData(data);
    return next;
  },

  async removeCustomScoreStamp(lessonId: string, stampId: string) {
    if (isSupabaseConfigured()) return cloudLessonRepo.removeCustomScoreStamp(lessonId, stampId);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) return [];
    const next = (lesson.customScoreStamps ?? []).filter((s) => s.id !== stampId);
    lesson.customScoreStamps = next;
    await saveLocalWorkspaceData(data);
    return next;
  },

  /** 新增老師自訂書籤 Tag（如 離題、欠例子） */
  async addCustomBookmarkTag(lessonId: string, rawLabel: string) {
    if (isSupabaseConfigured()) return cloudLessonRepo.addCustomBookmarkTag(lessonId, rawLabel);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) return [];
    const label = rawLabel.trim();
    if (!label) return lesson.customBookmarkTags ?? [];
    const current = lesson.customBookmarkTags ?? [];
    if (current.some((t) => t.label === label)) return current;

    const next = [...current, { id: createLocalId('ctag'), label, createdAt: Date.now() }];
    lesson.customBookmarkTags = next;
    await saveLocalWorkspaceData(data);
    return next;
  },

  async removeCustomBookmarkTag(lessonId: string, tagId: string) {
    if (isSupabaseConfigured()) return cloudLessonRepo.removeCustomBookmarkTag(lessonId, tagId);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) return [];
    const next = (lesson.customBookmarkTags ?? []).filter((t) => t.id !== tagId);
    lesson.customBookmarkTags = next;
    await saveLocalWorkspaceData(data);
    return next;
  },

  /** 儲存功課的 AI 評分準則庫（供備課頁拉框自動順序配對及隨時增刪修訂） */
  async saveSchemeBank(lessonId: string, bank: SchemeBankItem[]): Promise<SchemeBankItem[]> {
    if (isSupabaseConfigured()) return cloudLessonRepo.saveSchemeBank(lessonId, bank);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) return [];
    lesson.schemeBank = bank.map((item) => ({ ...item }));
    lesson.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
    return lesson.schemeBank;
  },

  /** 儲存並雲端同步功課計分規則（跨 Mac／iPad／學生端一致讀取） */
  async saveScoringConfig(
    lessonId: string,
    config: LessonScoringConfig,
  ): Promise<LessonScoringConfig> {
    if (isSupabaseConfigured()) return cloudLessonRepo.saveScoringConfig(lessonId, config);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (lesson) {
      lesson.scoringConfig = { ...config };
      lesson.updatedAt = new Date().toISOString();
      await saveLocalWorkspaceData(data);
    }
    return config;
  },
};
