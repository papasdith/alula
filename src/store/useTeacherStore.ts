import { create } from 'zustand';
import type {
  AnswerZone,
  Lesson,
  LessonDocument,
  LessonSummary,
  Page,
} from '@/core';

export type TeacherViewMode = 'dashboard' | 'master';

export interface ToastNotice {
  id: number;
  message: string;
  tone: 'info' | 'success' | 'error';
}

export interface TeacherStoreState {
  view: TeacherViewMode;
  isLoading: boolean;
  lessonSummaries: LessonSummary[];

  // 當前開啟功課的工作區狀態
  activeLesson: Lesson | null;
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  activeDocId: string | null;
  activePageId: string | null;
  selectedZoneId: string | null;
  /** 當前正打開側邊／浮動檢視「📋 評分準則」的題目 ID */
  viewingSchemeZoneId: string | null;

  // 介面彈窗與側欄狀態
  isFilesModalOpen: boolean;
  isPageGridOpen: boolean;
  isBatchSchemeModalOpen: boolean;
  isRightInspectorOpen: boolean;
  toast: ToastNotice | null;

  setLoading: (loading: boolean) => void;
  setLessonSummaries: (summaries: LessonSummary[]) => void;
  setWorkspaceBundle: (bundle: {
    lesson: Lesson;
    documents: LessonDocument[];
    pages: Page[];
    zones: AnswerZone[];
  }) => void;
  backToDashboard: () => void;
  setActiveDocId: (docId: string | null) => void;
  setActivePageId: (pageId: string | null) => void;
  setSelectedZoneId: (zoneId: string | null) => void;
  setViewingSchemeZoneId: (zoneId: string | null) => void;
  setFilesModalOpen: (open: boolean) => void;
  setPageGridOpen: (open: boolean) => void;
  setBatchSchemeModalOpen: (open: boolean) => void;
  setRightInspectorOpen: (open: boolean) => void;
  showToast: (message: string, tone?: ToastNotice['tone']) => void;
  clearToast: () => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useTeacherStore = create<TeacherStoreState>((set, get) => ({
  view: 'dashboard',
  isLoading: false,
  lessonSummaries: [],

  activeLesson: null,
  documents: [],
  pages: [],
  zones: [],
  activeDocId: null,
  activePageId: null,
  selectedZoneId: null,
  viewingSchemeZoneId: null,

  isFilesModalOpen: false,
  isPageGridOpen: false,
  isBatchSchemeModalOpen: false,
  isRightInspectorOpen: true,
  toast: null,

  setLoading: (isLoading) => set({ isLoading }),
  setLessonSummaries: (lessonSummaries) => set({ lessonSummaries }),

  setWorkspaceBundle: ({ lesson, documents, pages, zones }) => {
    const prevDocId = get().activeDocId;
    const prevPageId = get().activePageId;

    const validDoc = documents.find((d) => d.id === prevDocId) ?? documents[0] ?? null;
    const docPages = validDoc
      ? pages.filter((p) => p.documentId === validDoc.id).sort((a, b) => a.sortOrder - b.sortOrder)
      : [];
    const validPage = docPages.find((p) => p.id === prevPageId) ?? docPages[0] ?? null;

    set({
      view: 'master',
      activeLesson: lesson,
      documents,
      pages,
      zones,
      activeDocId: validDoc?.id ?? null,
      activePageId: validPage?.id ?? null,
    });
  },

  backToDashboard: () =>
    set({
      view: 'dashboard',
      activeLesson: null,
      documents: [],
      pages: [],
      zones: [],
      activeDocId: null,
      activePageId: null,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
      isFilesModalOpen: false,
      isPageGridOpen: false,
      isBatchSchemeModalOpen: false,
    }),

  setActiveDocId: (docId) => {
    const pages = get()
      .pages.filter((p) => p.documentId === docId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    set({
      activeDocId: docId,
      activePageId: pages[0]?.id ?? null,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
    });
  },

  setActivePageId: (pageId) =>
    set({
      activePageId: pageId,
      selectedZoneId: null,
      viewingSchemeZoneId: null,
    }),

  setSelectedZoneId: (selectedZoneId) => set({ selectedZoneId }),
  setViewingSchemeZoneId: (viewingSchemeZoneId) => set({ viewingSchemeZoneId }),
  setFilesModalOpen: (isFilesModalOpen) => set({ isFilesModalOpen }),
  setPageGridOpen: (isPageGridOpen) => set({ isPageGridOpen }),
  setBatchSchemeModalOpen: (isBatchSchemeModalOpen) => set({ isBatchSchemeModalOpen }),
  setRightInspectorOpen: (isRightInspectorOpen) => set({ isRightInspectorOpen }),

  showToast: (message, tone = 'info') => {
    if (toastTimer) clearTimeout(toastTimer);
    const id = Date.now();
    set({ toast: { id, message, tone } });
    toastTimer = setTimeout(() => {
      if (get().toast?.id === id) {
        set({ toast: null });
      }
    }, 3000);
  },
  clearToast: () => set({ toast: null }),
}));
