import { create } from 'zustand';
import {
  buildTeacherLessonPath,
  type AnswerZone,
  type Lesson,
  type LessonDocument,
  type LessonSummary,
  type Page,
  type ScoreRecord,
  type StudentDoc,
  type StudentPageData,
} from '@/core';

function syncBrowserPath(path: string): void {
  if (typeof window === 'undefined') return;
  if (window.location.pathname !== path) {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new Event('alula:routechange'));
  }
}

interface SavedLessonPos {
  docId?: string | null;
  pageId?: string | null;
  studentId?: string | null;
}

function readSavedLessonPos(lessonId: string): SavedLessonPos | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(`alula_lesson_pos:${lessonId}`);
    if (!raw) return null;
    return JSON.parse(raw) as SavedLessonPos;
  } catch {
    return null;
  }
}

function saveLessonPos(lessonId: string | undefined, patch: SavedLessonPos): void {
  if (!lessonId || typeof window === 'undefined') return;
  try {
    const prev = readSavedLessonPos(lessonId) ?? {};
    window.sessionStorage.setItem(
      `alula_lesson_pos:${lessonId}`,
      JSON.stringify({ ...prev, ...patch }),
    );
  } catch {
    // 忽略
  }
}

/** 保留內容未變動之項目引用，避免背景補拉觸發整頁 React 與 Canvas 無謂閃爍重繪 */
function preserveUnchangedById<T extends { id: string }>(prev: readonly T[], next: readonly T[]): T[] {
  if (prev.length === 0) return [...next];
  const prevMap = new Map(prev.map((item) => [item.id, item]));
  let allSame = prev.length === next.length;
  const merged = next.map((item, idx) => {
    const old = prevMap.get(item.id);
    if (old && JSON.stringify(old) === JSON.stringify(item)) {
      if (prev[idx] !== old) allSame = false;
      return old;
    }
    allSame = false;
    return item;
  });
  return allSame ? (prev as T[]) : merged;
}
import type { LessonWorkspaceBundle } from '@/core/storage';

export type AppPageView = 'dashboard' | 'prep' | 'grading';
export type GradingViewModeState = 'matrix' | 'single' | 'by_page' | 'by_question';

export interface ToastNotice {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export interface WorkspaceStoreState {
  view: AppPageView;
  gradingViewMode: GradingViewModeState;
  isLoading: boolean;
  lessonSummaries: LessonSummary[];

  activeLesson: Lesson | null;
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  students: StudentDoc[];
  studentPageData: StudentPageData[];
  scoreRecords: ScoreRecord[];

  activeDocId: string | null;
  activePageId: string | null;
  /** 記憶每份文件最後停留的頁碼，跨文件穿梭返回時停在原頁不跳回第 1 頁 */
  lastPageIdByDoc: Record<string, string>;
  activeStudentId: string | null;
  selectedZoneId: string | null;
  viewingSchemeZoneId: string | null;
  zoom: number;
  isZenMode: boolean;

  isFilesModalOpen: boolean;
  isPageGridOpen: boolean;
  isBatchSchemeModalOpen: boolean;
  isRightInspectorOpen: boolean;
  toast: ToastNotice | null;

  setLoading: (loading: boolean) => void;
  setLessonSummaries: (summaries: LessonSummary[]) => void;
  openWorkspaceBundle: (
    bundle: LessonWorkspaceBundle,
    targetView: 'prep' | 'grading',
    options?: { skipHistoryPush?: boolean; gradingViewMode?: GradingViewModeState },
  ) => void;
  refreshWorkspaceBundle: (bundle: LessonWorkspaceBundle) => void;
  backToDashboard: (options?: { skipHistoryPush?: boolean }) => void;
  setView: (view: AppPageView, options?: { skipHistoryPush?: boolean }) => void;
  setGradingViewMode: (mode: GradingViewModeState) => void;
  setActiveDocId: (docId: string | null) => void;
  setActivePageId: (pageId: string | null) => void;
  setActiveStudentId: (studentId: string | null) => void;
  setSelectedZoneId: (zoneId: string | null) => void;
  setViewingSchemeZoneId: (zoneId: string | null) => void;
  setZoom: (zoom: number) => void;
  setZenMode: (zen: boolean) => void;
  setFilesModalOpen: (open: boolean) => void;
  setPageGridOpen: (open: boolean) => void;
  setBatchSchemeModalOpen: (open: boolean) => void;
  setRightInspectorOpen: (open: boolean) => void;
  showToast: (message: string, tone?: ToastNotice['tone']) => void;
  clearToast: () => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

function resolveInitialDocAndPage(
  bundle: LessonWorkspaceBundle,
  preferZoneDoc: boolean,
  prevDocId?: string | null,
  prevPageId?: string | null,
): { docId: string | null; pageId: string | null } {
  let doc = bundle.documents.find((d) => d.id === prevDocId) ?? null;

  // 進入批改工作台時，預設優先定位到含有答題區（AnswerZone）的文件（如《答題紙》）
  if (!doc && preferZoneDoc && bundle.zones.length > 0) {
    const firstZonePage = bundle.pages.find((p) => p.id === bundle.zones[0].pageId);
    if (firstZonePage) {
      doc = bundle.documents.find((d) => d.id === firstZonePage.documentId) ?? null;
    }
  }
  if (!doc) doc = bundle.documents[0] ?? null;

  const docPages = doc
    ? bundle.pages.filter((p) => p.documentId === doc.id).sort((a, b) => a.sortOrder - b.sortOrder)
    : [];
  const page = docPages.find((p) => p.id === prevPageId) ?? docPages[0] ?? null;

  return { docId: doc?.id ?? null, pageId: page?.id ?? null };
}

export const useWorkspaceStore = create<WorkspaceStoreState>((set, get) => ({
  view: 'dashboard',
  gradingViewMode: 'single',
  isLoading: false,
  lessonSummaries: [],

  activeLesson: null,
  documents: [],
  pages: [],
  zones: [],
  students: [],
  studentPageData: [],
  scoreRecords: [],

  activeDocId: null,
  activePageId: null,
  lastPageIdByDoc: {},
  activeStudentId: null,
  selectedZoneId: null,
  viewingSchemeZoneId: null,
  zoom: 1,
  isZenMode: false,

  isFilesModalOpen: false,
  isPageGridOpen: false,
  isBatchSchemeModalOpen: false,
  isRightInspectorOpen: true,
  toast: null,

  setLoading: (isLoading) => set({ isLoading }),
  setLessonSummaries: (lessonSummaries) => set({ lessonSummaries }),

  openWorkspaceBundle: (bundle, targetView, options) => {
    const savedPos = readSavedLessonPos(bundle.lesson.id);
    const { docId, pageId } = resolveInitialDocAndPage(
      bundle,
      targetView === 'grading',
      savedPos?.docId,
      savedPos?.pageId,
    );
    const restoredStudent =
      (savedPos?.studentId
        ? bundle.students.find((s) => s.id === savedPos.studentId)
        : null) ??
      bundle.students[0] ??
      null;
    if (!options?.skipHistoryPush) {
      syncBrowserPath(buildTeacherLessonPath(bundle.lesson.id, targetView));
    }
    saveLessonPos(bundle.lesson.id, {
      docId,
      pageId,
      studentId: restoredStudent?.id ?? null,
    });
    set({
      view: targetView,
      gradingViewMode: options?.gradingViewMode ?? (targetView === 'grading' ? get().gradingViewMode : 'single'),
      activeLesson: bundle.lesson,
      documents: bundle.documents,
      pages: bundle.pages,
      zones: bundle.zones,
      students: bundle.students,
      studentPageData: bundle.studentPageData,
      scoreRecords: bundle.scoreRecords,
      activeDocId: docId,
      activePageId: pageId,
      activeStudentId: restoredStudent?.id ?? null,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
      zoom: 1,
      isZenMode: false,
    });
  },

  refreshWorkspaceBundle: (bundle) => {
    const state = get();
    const { docId, pageId } = resolveInitialDocAndPage(
      bundle,
      false,
      state.activeDocId,
      state.activePageId,
    );
    const validStudent =
      bundle.students.find((s) => s.id === state.activeStudentId) ?? bundle.students[0] ?? null;
    set({
      activeLesson:
        state.activeLesson &&
        JSON.stringify(state.activeLesson) === JSON.stringify(bundle.lesson)
          ? state.activeLesson
          : bundle.lesson,
      documents: preserveUnchangedById(state.documents, bundle.documents),
      pages: preserveUnchangedById(state.pages, bundle.pages),
      zones: preserveUnchangedById(state.zones, bundle.zones),
      students: preserveUnchangedById(state.students, bundle.students),
      studentPageData: preserveUnchangedById(state.studentPageData, bundle.studentPageData),
      scoreRecords: preserveUnchangedById(state.scoreRecords, bundle.scoreRecords),
      activeDocId: docId,
      activePageId: pageId,
      activeStudentId: validStudent?.id ?? null,
    });
  },

  backToDashboard: (options) => {
    if (!options?.skipHistoryPush) {
      syncBrowserPath('/');
    }
    set({
      view: 'dashboard',
      activeLesson: null,
      documents: [],
      pages: [],
      zones: [],
      students: [],
      studentPageData: [],
      scoreRecords: [],
      activeDocId: null,
      activePageId: null,
      lastPageIdByDoc: {},
      activeStudentId: null,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
      zoom: 1,
      isZenMode: false,
      isFilesModalOpen: false,
      isPageGridOpen: false,
      isBatchSchemeModalOpen: false,
    });
  },

  setView: (view, options) => {
    const lessonId = get().activeLesson?.id;
    if (!options?.skipHistoryPush) {
      if (view === 'dashboard') {
        syncBrowserPath('/');
      } else if (lessonId) {
        syncBrowserPath(buildTeacherLessonPath(lessonId, view));
      }
    }
    set({ view, viewingSchemeZoneId: null, isZenMode: false });
  },

  setGradingViewMode: (gradingViewMode) => set({ gradingViewMode }),

  setActiveDocId: (docId) => {
    const state = get();
    const nextMap = { ...state.lastPageIdByDoc };
    if (state.activeDocId && state.activePageId) {
      nextMap[state.activeDocId] = state.activePageId;
    }
    const pages = state.pages
      .filter((p) => p.documentId === docId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const rememberedId = docId ? nextMap[docId] : undefined;
    const nextPageId =
      (rememberedId && pages.some((p) => p.id === rememberedId) ? rememberedId : pages[0]?.id) ??
      null;
    saveLessonPos(state.activeLesson?.id, { docId, pageId: nextPageId });
    set({
      activeDocId: docId,
      activePageId: nextPageId,
      lastPageIdByDoc: nextMap,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
      zoom: 1,
    });
  },

  setActivePageId: (pageId) => {
    const state = get();
    const targetPage = pageId ? state.pages.find((p) => p.id === pageId) : null;
    const nextMap =
      targetPage && pageId
        ? { ...state.lastPageIdByDoc, [targetPage.documentId]: pageId }
        : state.lastPageIdByDoc;
    saveLessonPos(state.activeLesson?.id, { pageId });
    set({
      activePageId: pageId,
      lastPageIdByDoc: nextMap,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
      zoom: 1,
    });
  },

  // 切換學生時保持評分準則浮動卡開啟（方便連改全班同一題，打分即給畫面上該位學生）
  setActiveStudentId: (activeStudentId) => {
    saveLessonPos(get().activeLesson?.id, { studentId: activeStudentId });
    set({ activeStudentId });
  },
  setSelectedZoneId: (selectedZoneId) => set({ selectedZoneId }),
  setViewingSchemeZoneId: (viewingSchemeZoneId) => set({ viewingSchemeZoneId }),
  setZoom: (zoom) => set({ zoom }),
  setZenMode: (isZenMode) => set({ isZenMode }),
  setFilesModalOpen: (isFilesModalOpen) => set({ isFilesModalOpen }),
  setPageGridOpen: (isPageGridOpen) => set({ isPageGridOpen }),
  setBatchSchemeModalOpen: (isBatchSchemeModalOpen) => set({ isBatchSchemeModalOpen }),
  setRightInspectorOpen: (isRightInspectorOpen) => set({ isRightInspectorOpen }),

  showToast: (message, tone = 'info') => {
    if (toastTimer) clearTimeout(toastTimer);
    const id = Date.now();
    set({ toast: { id, message, tone } });
    toastTimer = setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3000);
  },
  clearToast: () => set({ toast: null }),
}));
