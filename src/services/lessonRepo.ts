import {
  generateWorkCode,
  normalizeWorkCode,
  type AnswerZone,
  type Lesson,
  type LessonDocument,
  type LessonSummary,
  type Page,
} from '@/core';
import {
  createLocalId,
  loadLocalWorkspaceData,
  saveLocalWorkspaceData,
} from './localWorkspaceStorage';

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
}

export const lessonRepo = {
  async listLessonSummaries(): Promise<LessonSummary[]> {
    const data = await loadLocalWorkspaceData();
    return [...data.lessons]
      .filter((l) => !l.archived)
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

  async getLessonWorkspace(lessonId: string): Promise<LessonWorkspaceBundle | null> {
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

    return { lesson, documents, pages, zones };
  },

  async suggestUniqueWorkCode(prefix = 'CHI'): Promise<string> {
    const data = await loadLocalWorkspaceData();
    const used = new Set(data.lessons.map((l) => l.workCode));
    for (let i = 0; i < 30; i++) {
      const candidate = generateWorkCode(prefix);
      if (!used.has(candidate)) return candidate;
    }
    return `${prefix}-${Date.now().toString().slice(-4)}`;
  },

  async createLesson(params: { title: string; workCode: string }): Promise<Lesson> {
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
      archived: false,
      createdAt: now,
      updatedAt: now,
    };
    data.lessons.push(lesson);
    await saveLocalWorkspaceData(data);
    return lesson;
  },

  async updateLesson(lessonId: string, patch: { title?: string; workCode?: string }): Promise<Lesson> {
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
    const data = await loadLocalWorkspaceData();
    const docIds = new Set(data.documents.filter((d) => d.lessonId === lessonId).map((d) => d.id));
    const pageIds = new Set(data.pages.filter((p) => docIds.has(p.documentId)).map((p) => p.id));

    data.lessons = data.lessons.filter((l) => l.id !== lessonId);
    data.documents = data.documents.filter((d) => d.lessonId !== lessonId);
    data.pages = data.pages.filter((p) => !docIds.has(p.documentId));
    data.zones = data.zones.filter((z) => !pageIds.has(z.pageId));
    data.studentDocs = data.studentDocs.filter((s) => s.lessonId !== lessonId);
    await saveLocalWorkspaceData(data);
  },
};
