import { create } from 'zustand';
import type {
  AnswerZone,
  Lesson,
  LessonDocument,
  LessonSummary,
  Page,
  ScoreRecord,
  StudentDoc,
  StudentPageData,
} from '@/core';
import type { LessonWorkspaceBundle } from '@/core/storage';

export type AppPageView = 'dashboard' | 'prep' | 'grading';

export interface ToastNotice {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export interface WorkspaceStoreState {
  view: AppPageView;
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
  openWorkspaceBundle: (bundle: LessonWorkspaceBundle, targetView: 'prep' | 'grading') => void;
  refreshWorkspaceBundle: (bundle: LessonWorkspaceBundle) => void;
  backToDashboard: () => void;
  setView: (view: AppPageView) => void;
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

  openWorkspaceBundle: (bundle, targetView) => {
    const { docId, pageId } = resolveInitialDocAndPage(bundle, targetView === 'grading');
    set({
      view: targetView,
      activeLesson: bundle.lesson,
      documents: bundle.documents,
      pages: bundle.pages,
      zones: bundle.zones,
      students: bundle.students,
      studentPageData: bundle.studentPageData,
      scoreRecords: bundle.scoreRecords,
      activeDocId: docId,
      activePageId: pageId,
      activeStudentId: bundle.students[0]?.id ?? null,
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
      activeLesson: bundle.lesson,
      documents: bundle.documents,
      pages: bundle.pages,
      zones: bundle.zones,
      students: bundle.students,
      studentPageData: bundle.studentPageData,
      scoreRecords: bundle.scoreRecords,
      activeDocId: docId,
      activePageId: pageId,
      activeStudentId: validStudent?.id ?? null,
    });
  },

  backToDashboard: () =>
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
      activeStudentId: null,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
      zoom: 1,
      isZenMode: false,
      isFilesModalOpen: false,
      isPageGridOpen: false,
      isBatchSchemeModalOpen: false,
    }),

  setView: (view) => set({ view, viewingSchemeZoneId: null, isZenMode: false }),

  setActiveDocId: (docId) => {
    const pages = get()
      .pages.filter((p) => p.documentId === docId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    set({
      activeDocId: docId,
      activePageId: pages[0]?.id ?? null,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
      zoom: 1,
    });
  },

  setActivePageId: (pageId) =>
    set({
      activePageId: pageId,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
      zoom: 1,
    }),

  // 切換學生時保持評分準則浮動卡開啟（方便連改全班同一題，打分即給畫面上該位學生）
  setActiveStudentId: (activeStudentId) => set({ activeStudentId }),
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
