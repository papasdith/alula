import type { LessonDocument, Page, Stroke, TextBox } from '../types';
import {
  createLocalId,
  loadLocalWorkspaceData,
  saveLocalWorkspaceData,
} from './localWorkspaceStorage';
import type { LoadedPageImage } from './pdfLoader';
import { isSupabaseConfigured } from './supabaseClient';
import { cloudDocumentRepo } from './supabaseRepos';

export const documentRepo = {
  async addDocument(
    lessonId: string,
    title: string,
    images: LoadedPageImage[],
  ): Promise<LessonDocument> {
    if (isSupabaseConfigured()) return cloudDocumentRepo.addDocument(lessonId, title, images);
    const data = await loadLocalWorkspaceData();
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (!lesson) throw new Error('找不到對應功課。');

    const existingDocs = data.documents.filter((d) => d.lessonId === lessonId);
    const now = new Date().toISOString();
    const doc: LessonDocument = {
      id: createLocalId('doc'),
      lessonId,
      title: title.trim() || `文件 ${existingDocs.length + 1}`,
      sortOrder: existingDocs.length,
      createdAt: now,
    };
    data.documents.push(doc);

    images.forEach((img, index) => {
      data.pages.push({
        id: createLocalId('page'),
        documentId: doc.id,
        sortOrder: index,
        baseImageUrl: img.dataUrl,
        width: img.width,
        height: img.height,
        masterStrokes: [],
        masterTexts: [],
      });
    });

    lesson.updatedAt = now;
    await saveLocalWorkspaceData(data);
    return doc;
  },

  async renameDocument(documentId: string, newTitle: string): Promise<void> {
    if (isSupabaseConfigured()) return cloudDocumentRepo.renameDocument(documentId, newTitle);
    const data = await loadLocalWorkspaceData();
    const doc = data.documents.find((d) => d.id === documentId);
    if (!doc) return;
    const clean = newTitle.trim();
    if (!clean) throw new Error('文件名稱不可為空白。');
    doc.title = clean;
    const lesson = data.lessons.find((l) => l.id === doc.lessonId);
    if (lesson) lesson.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
  },

  async deleteDocument(documentId: string): Promise<void> {
    if (isSupabaseConfigured()) return cloudDocumentRepo.deleteDocument(documentId);
    const data = await loadLocalWorkspaceData();
    const doc = data.documents.find((d) => d.id === documentId);
    if (!doc) return;
    const pageIds = new Set(data.pages.filter((p) => p.documentId === documentId).map((p) => p.id));

    data.documents = data.documents.filter((d) => d.id !== documentId);
    data.pages = data.pages.filter((p) => p.documentId !== documentId);
    data.zones = data.zones.filter((z) => !pageIds.has(z.pageId));

    data.documents
      .filter((d) => d.lessonId === doc.lessonId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((d, idx) => {
        d.sortOrder = idx;
      });

    const lesson = data.lessons.find((l) => l.id === doc.lessonId);
    if (lesson) lesson.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
  },

  async reorderDocuments(lessonId: string, orderedDocIds: string[]): Promise<void> {
    if (isSupabaseConfigured()) return cloudDocumentRepo.reorderDocuments(orderedDocIds);
    const data = await loadLocalWorkspaceData();
    const orderMap = new Map(orderedDocIds.map((id, idx) => [id, idx]));
    data.documents.forEach((d) => {
      if (d.lessonId === lessonId && orderMap.has(d.id)) {
        d.sortOrder = orderMap.get(d.id)!;
      }
    });
    const lesson = data.lessons.find((l) => l.id === lessonId);
    if (lesson) lesson.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
  },

  async appendPages(documentId: string, images: LoadedPageImage[]): Promise<Page[]> {
    if (isSupabaseConfigured()) return cloudDocumentRepo.appendPages(documentId, images);
    const data = await loadLocalWorkspaceData();
    const doc = data.documents.find((d) => d.id === documentId);
    if (!doc) throw new Error('找不到目標文件。');

    const existing = data.pages.filter((p) => p.documentId === documentId);
    const created: Page[] = images.map((img, i) => ({
      id: createLocalId('page'),
      documentId,
      sortOrder: existing.length + i,
      baseImageUrl: img.sourceName?.startsWith('alula_ext_')
        ? `${img.dataUrl}#alula_ext_`
        : img.dataUrl,
      width: img.width,
      height: img.height,
      masterStrokes: [],
      masterTexts: [],
    }));
    data.pages.push(...created);

    const lesson = data.lessons.find((l) => l.id === doc.lessonId);
    if (lesson) lesson.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
    return created;
  },

  async movePageOrder(pageId: string, delta: -1 | 1): Promise<void> {
    if (isSupabaseConfigured()) return cloudDocumentRepo.movePageOrder(pageId, delta);
    const data = await loadLocalWorkspaceData();
    const target = data.pages.find((p) => p.id === pageId);
    if (!target) return;

    const siblings = data.pages
      .filter((p) => p.documentId === target.documentId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const idx = siblings.findIndex((p) => p.id === pageId);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;

    const [moved] = siblings.splice(idx, 1);
    siblings.splice(swapIdx, 0, moved);
    siblings.forEach((p, i) => {
      p.sortOrder = i;
    });
    await saveLocalWorkspaceData(data);
  },

  async deletePage(pageId: string): Promise<void> {
    if (isSupabaseConfigured()) return cloudDocumentRepo.deletePage(pageId);
    const data = await loadLocalWorkspaceData();
    const target = data.pages.find((p) => p.id === pageId);
    if (!target) return;

    data.pages = data.pages.filter((p) => p.id !== pageId);
    data.zones = data.zones.filter((z) => z.pageId !== pageId);

    data.pages
      .filter((p) => p.documentId === target.documentId)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((p, i) => {
        p.sortOrder = i;
      });
    await saveLocalWorkspaceData(data);
  },

  async saveMasterLayer(pageId: string, strokes: Stroke[], texts: TextBox[]): Promise<void> {
    if (isSupabaseConfigured()) return cloudDocumentRepo.saveMasterLayer(pageId, strokes, texts);
    const data = await loadLocalWorkspaceData();
    const page = data.pages.find((p) => p.id === pageId);
    if (!page) return;
    page.masterStrokes = strokes;
    page.masterTexts = texts;
    await saveLocalWorkspaceData(data);
  },
};
