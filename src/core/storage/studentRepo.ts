import { buildStudentKey } from '../studentRoute';
import type {
  ScoreRecord,
  StickerItem,
  Stroke,
  StudentDoc,
  StudentPageData,
  TextBox,
} from '../types';
import {
  createLocalId,
  loadLocalWorkspaceData,
  saveLocalWorkspaceData,
} from './localWorkspaceStorage';
import { isSupabaseConfigured } from './supabaseClient';
import {
  cloudStudentRepo,
  joinCloudLessonByCode,
  loadCloudStudentWorkspace,
} from './supabaseRepos';
import { lessonRepo, type LessonWorkspaceBundle } from './lessonRepo';

/** 學生作答頁、老師批改層、貼紙與單題分數讀寫（Phase 3 本機版，Phase 5 替換為 Supabase） */
export const studentRepo = {
  /** 學生透過 Work Code 入座：若名單中已有同一識別鍵或同名學號則沿用，否則建立新學生紀錄 */
  async joinOrFindStudent(params: {
    lessonId: string;
    studentNo?: string;
    displayName: string;
  }): Promise<StudentDoc> {
    const cleanName = params.displayName.trim().replace(/\s+/g, ' ');
    if (!cleanName) {
      throw new Error('請輸入你的姓名。');
    }
    const rawNo = (params.studentNo ?? '').trim().replace(/\s+/g, '');
    const normalizedNo = rawNo ? (/^\d$/.test(rawNo) ? `0${rawNo}` : rawNo) : undefined;
    const studentKey = buildStudentKey(normalizedNo, cleanName);

    const data = await loadLocalWorkspaceData();
    const lowerKey = studentKey.toLowerCase();
    const existing = data.studentDocs.find(
      (s) =>
        s.lessonId === params.lessonId &&
        (s.studentKey.toLowerCase() === lowerKey ||
          (s.displayName.trim().toLowerCase() === cleanName.toLowerCase() &&
            (s.studentNo ?? '').trim() === (normalizedNo ?? ''))),
    );
    if (existing) {
      return { ...existing };
    }

    const now = new Date().toISOString();
    const created: StudentDoc = {
      id: createLocalId('stu'),
      lessonId: params.lessonId,
      studentKey,
      studentNo: normalizedNo,
      displayName: cleanName,
      needHelp: false,
      updatedAt: now,
    };
    data.studentDocs.push(created);
    await saveLocalWorkspaceData(data);
    return { ...created };
  },

  /** 依 studentKey 取得學生紀錄（供 /l/:workCode/:studentKey 個人連結重開使用） */
  async findStudentByKey(lessonId: string, rawStudentKey: string): Promise<StudentDoc | null> {
    const key = rawStudentKey.trim().toLowerCase();
    if (!key) return null;
    const data = await loadLocalWorkspaceData();
    const found = data.studentDocs.find(
      (s) => s.lessonId === lessonId && s.studentKey.trim().toLowerCase() === key,
    );
    return found ? { ...found } : null;
  },

  /** 學生端依 Work Code + 姓名入座（雲端經安全 RPC，本機寫入 IndexedDB） */
  async joinLessonByCode(params: {
    workCode: string;
    studentNo?: string;
    displayName: string;
  }): Promise<{ workCode: string; studentKey: string; studentDocId: string; lessonId: string }> {
    if (isSupabaseConfigured()) return joinCloudLessonByCode(params);
    const bundle = await lessonRepo.getLessonWorkspaceByWorkCode(params.workCode);
    if (!bundle) throw new Error(`找不到功課代碼「${params.workCode}」。`);
    const student = await this.joinOrFindStudent({
      lessonId: bundle.lesson.id,
      studentNo: params.studentNo,
      displayName: params.displayName,
    });
    return {
      workCode: bundle.lesson.workCode,
      studentKey: student.studentKey,
      studentDocId: student.id,
      lessonId: bundle.lesson.id,
    };
  },

  /** 學生端載入個人作答工作區（雲端經安全 RPC 驗證與綁定 Session，本機讀 IndexedDB） */
  async loadStudentWorkspace(
    workCode: string,
    studentKey: string,
  ): Promise<{ bundle: LessonWorkspaceBundle; student: StudentDoc } | null> {
    if (isSupabaseConfigured()) return loadCloudStudentWorkspace(workCode, studentKey);
    const bundle = await lessonRepo.getLessonWorkspaceByWorkCode(workCode);
    if (!bundle) return null;
    const student = await this.findStudentByKey(bundle.lesson.id, studentKey);
    if (!student) return null;
    return { bundle, student };
  },

  /** 學生端儲存作答筆跡與文字（僅寫入 student 層，絕不覆蓋老師批改層或貼紙） */
  async saveStudentLayer(params: {
    studentDocId: string;
    pageId: string;
    studentStrokes: Stroke[];
    studentTexts: TextBox[];
  }): Promise<void> {
    if (isSupabaseConfigured()) {
      await cloudStudentRepo.saveStudentLayer(params);
      return;
    }
    const data = await loadLocalWorkspaceData();
    const now = new Date().toISOString();
    let existing = data.studentPageData.find(
      (pd) => pd.studentDocId === params.studentDocId && pd.pageId === params.pageId,
    );

    if (!existing) {
      existing = {
        id: createLocalId('spd'),
        studentDocId: params.studentDocId,
        pageId: params.pageId,
        studentStrokes: params.studentStrokes,
        studentTexts: params.studentTexts,
        feedbackStrokes: [],
        feedbackTexts: [],
        stickers: [],
        pageThumbUrl: null,
        updatedAt: now,
      };
      data.studentPageData.push(existing);
    } else {
      existing.studentStrokes = params.studentStrokes;
      existing.studentTexts = params.studentTexts;
      existing.updatedAt = now;
    }

    const stu = data.studentDocs.find((s) => s.id === params.studentDocId);
    if (stu) {
      stu.updatedAt = now;
    }

    await saveLocalWorkspaceData(data);
  },

  async saveFeedbackLayer(params: {
    studentDocId: string;
    pageId: string;
    feedbackStrokes: Stroke[];
    feedbackTexts: TextBox[];
    stickers: StickerItem[];
  }): Promise<void> {
    if (isSupabaseConfigured()) {
      await cloudStudentRepo.saveFeedbackLayer(params);
      return;
    }
    const data = await loadLocalWorkspaceData();
    const now = new Date().toISOString();
    let existing = data.studentPageData.find(
      (pd) => pd.studentDocId === params.studentDocId && pd.pageId === params.pageId,
    );

    if (!existing) {
      existing = {
        id: createLocalId('spd'),
        studentDocId: params.studentDocId,
        pageId: params.pageId,
        studentStrokes: [],
        studentTexts: [],
        feedbackStrokes: params.feedbackStrokes,
        feedbackTexts: params.feedbackTexts,
        stickers: params.stickers,
        pageThumbUrl: null,
        updatedAt: now,
      };
      data.studentPageData.push(existing);
    } else {
      existing.feedbackStrokes = params.feedbackStrokes;
      existing.feedbackTexts = params.feedbackTexts;
      existing.stickers = params.stickers;
      existing.updatedAt = now;
    }

    await saveLocalWorkspaceData(data);
  },

  async saveZoneNumericScore(params: {
    studentDocId: string;
    zoneId: string;
    numericScore: number | null;
  }): Promise<ScoreRecord> {
    if (isSupabaseConfigured()) return cloudStudentRepo.saveZoneNumericScore(params);
    const data = await loadLocalWorkspaceData();
    const now = new Date().toISOString();
    let record = data.scoreRecords.find(
      (r) => r.studentDocId === params.studentDocId && r.zoneId === params.zoneId,
    );

    if (!record) {
      record = {
        id: createLocalId('scr'),
        studentDocId: params.studentDocId,
        zoneId: params.zoneId,
        numericScore: params.numericScore,
        zoneThumbUrl: null,
        status: 'confirmed',
        updatedAt: now,
      };
      data.scoreRecords.push(record);
    } else {
      record.numericScore = params.numericScore;
      record.status = 'confirmed';
      record.updatedAt = now;
    }

    await saveLocalWorkspaceData(data);
    return { ...record };
  },

  async saveManualTotalScore(studentDocId: string, manualTotalScore: number | null): Promise<void> {
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.saveManualTotalScore(studentDocId, manualTotalScore);
    }
    const data = await loadLocalWorkspaceData();
    const student = data.studentDocs.find((s) => s.id === studentDocId);
    if (!student) return;
    student.manualTotalScore = manualTotalScore;
    student.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
  },

  async toggleStudentNeedHelp(studentDocId: string, needHelp: boolean): Promise<void> {
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.toggleStudentNeedHelp(studentDocId, needHelp);
    }
    const data = await loadLocalWorkspaceData();
    const student = data.studentDocs.find((s) => s.id === studentDocId);
    if (!student) return;
    student.needHelp = needHelp;
    student.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
  },

  /** 模式 B：儲存該學生的獨立掃描頁底圖與整頁位移微調（pageOffsetX / pageOffsetY） */
  async saveStudentPageBaseAndOffset(params: {
    lessonId: string;
    studentDocId: string;
    pageId: string;
    customBaseImageUrl?: string | null;
    pageOffsetX?: number;
    pageOffsetY?: number;
  }): Promise<StudentPageData> {
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.saveStudentPageBaseAndOffset(params);
    }
    const data = await loadLocalWorkspaceData();
    const now = new Date().toISOString();
    let existing = data.studentPageData.find(
      (pd) => pd.studentDocId === params.studentDocId && pd.pageId === params.pageId,
    );
    if (!existing) {
      existing = {
        id: createLocalId('spd'),
        studentDocId: params.studentDocId,
        pageId: params.pageId,
        studentStrokes: [],
        studentTexts: [],
        feedbackStrokes: [],
        feedbackTexts: [],
        stickers: [],
        pageThumbUrl: null,
        customBaseImageUrl: params.customBaseImageUrl ?? null,
        pageOffsetX: params.pageOffsetX ?? 0,
        pageOffsetY: params.pageOffsetY ?? 0,
        updatedAt: now,
      };
      data.studentPageData.push(existing);
    } else {
      if (params.customBaseImageUrl !== undefined) {
        existing.customBaseImageUrl = params.customBaseImageUrl;
      }
      if (params.pageOffsetX !== undefined) existing.pageOffsetX = params.pageOffsetX;
      if (params.pageOffsetY !== undefined) existing.pageOffsetY = params.pageOffsetY;
      existing.updatedAt = now;
    }
    await saveLocalWorkspaceData(data);
    return { ...existing };
  },

  /** 單一位學生一次批次寫入多頁掃描底圖（雲端並行上傳 Storage + 單次 DB upsert，速度提升 5–8 倍） */
  async saveStudentPagesBatchBaseImages(params: {
    lessonId: string;
    studentDocId: string;
    entries: readonly { pageId: string; dataUrl: string }[];
  }): Promise<void> {
    if (params.entries.length === 0) return;
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.saveStudentPagesBatchBaseImages(params);
    }
    const data = await loadLocalWorkspaceData();
    const now = new Date().toISOString();
    for (const entry of params.entries) {
      const existing = data.studentPageData.find(
        (pd) => pd.studentDocId === params.studentDocId && pd.pageId === entry.pageId,
      );
      if (existing) {
        existing.customBaseImageUrl = entry.dataUrl;
        existing.pageOffsetX = 0;
        existing.pageOffsetY = 0;
        existing.updatedAt = now;
      } else {
        data.studentPageData.push({
          id: createLocalId('spd'),
          studentDocId: params.studentDocId,
          pageId: entry.pageId,
          studentStrokes: [],
          studentTexts: [],
          feedbackStrokes: [],
          feedbackTexts: [],
          stickers: [],
          pageThumbUrl: null,
          customBaseImageUrl: entry.dataUrl,
          pageOffsetX: 0,
          pageOffsetY: 0,
          updatedAt: now,
        });
      }
    }
    await saveLocalWorkspaceData(data);
  },

  /** 清除單一學生在指定頁面的獨立掃描底圖／個人報告（保留該學生其他文件） */
  async clearStudentDocumentBaseImages(studentDocId: string, pageIds: string[]): Promise<void> {
    if (pageIds.length === 0) return;
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.clearStudentDocumentBaseImages(studentDocId, pageIds);
    }
    const idSet = new Set(pageIds);
    const data = await loadLocalWorkspaceData();
    for (const pd of data.studentPageData) {
      if (pd.studentDocId === studentDocId && idSet.has(pd.pageId)) {
        pd.customBaseImageUrl = null;
        pd.updatedAt = new Date().toISOString();
      }
    }
    await saveLocalWorkspaceData(data);
  },

  /** 移除單一學生的個人筆記頁（清除該頁底圖與筆跡，系統即自動對該學生隱藏） */
  async clearStudentNotePage(studentDocId: string, pageId: string): Promise<void> {
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.clearStudentNotePage(studentDocId, pageId);
    }
    const data = await loadLocalWorkspaceData();
    for (const pd of data.studentPageData) {
      if (pd.studentDocId === studentDocId && pd.pageId === pageId) {
        pd.customBaseImageUrl = null;
        pd.studentStrokes = [];
        pd.studentTexts = [];
        pd.feedbackStrokes = [];
        pd.feedbackTexts = [];
        pd.correctionStrokes = [];
        pd.correctionTexts = [];
        pd.stickers = [];
        pd.updatedAt = new Date().toISOString();
      }
    }
    await saveLocalWorkspaceData(data);
  },

  /** 儲存學生獨立改正層（不改動原卷作答與老師紅筆） */
  async saveStudentCorrectionLayer(params: {
    studentDocId: string;
    pageId: string;
    correctionStrokes: Stroke[];
    correctionTexts: TextBox[];
  }): Promise<void> {
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.saveStudentCorrectionLayer(params);
    }
    const data = await loadLocalWorkspaceData();
    const now = new Date().toISOString();
    const existing = data.studentPageData.find(
      (pd) => pd.studentDocId === params.studentDocId && pd.pageId === params.pageId,
    );
    if (existing) {
      existing.correctionStrokes = params.correctionStrokes;
      existing.correctionTexts = params.correctionTexts;
      existing.updatedAt = now;
    } else {
      data.studentPageData.push({
        id: createLocalId('spd'),
        studentDocId: params.studentDocId,
        pageId: params.pageId,
        studentStrokes: [],
        studentTexts: [],
        feedbackStrokes: [],
        feedbackTexts: [],
        correctionStrokes: params.correctionStrokes,
        correctionTexts: params.correctionTexts,
        stickers: [],
        pageThumbUrl: null,
        updatedAt: now,
      });
    }
    await saveLocalWorkspaceData(data);
  },

  /** 學生專屬門戶（/student）查詢個人所有未封存功課 */
  async listStudentPortalLessons(params: {
    email?: string | null;
    studentNo?: string | null;
    displayName?: string | null;
  }) {
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.listStudentPortalLessons(params);
    }
    const data = await loadLocalWorkspaceData();
    const qNo = (params.studentNo ?? '').trim().toLowerCase();
    const qName = (params.displayName ?? '').trim().toLowerCase();
    const qEmail = (params.email ?? '').trim().toLowerCase();
    const lessonMap = new Map(data.lessons.map((l) => [l.id, l]));
    return data.studentDocs
      .filter((s) => {
        const l = lessonMap.get(s.lessonId);
        if (!l || l.archived) return false;
        if (qEmail && (s.studentEmail ?? '').toLowerCase() === qEmail) return true;
        if (qNo && ((s.studentNo ?? '').toLowerCase() === qNo || s.studentKey.toLowerCase().includes(qNo))) {
          return !qName || s.displayName.toLowerCase().includes(qName) || s.studentKey.toLowerCase().includes(qName);
        }
        if (!qNo && qName) {
          return s.displayName.toLowerCase().includes(qName) || s.studentKey.toLowerCase().includes(qName);
        }
        return false;
      })
      .map((s) => {
        const l = lessonMap.get(s.lessonId)!;
        return {
          lessonId: l.id,
          workCode: l.workCode,
          title: l.title,
          mode: l.mode ?? 'live',
          submissionLocked: Boolean(l.submissionLocked),
          gradingPublished: Boolean(l.gradingPublished),
          correctionEnabled: Boolean(l.correctionEnabled),
          studentDocId: s.id,
          studentKey: s.studentKey,
          studentNo: s.studentNo ?? null,
          displayName: s.displayName,
          manualTotalScore: s.manualTotalScore ?? null,
          updatedAt: s.updatedAt > l.updatedAt ? s.updatedAt : l.updatedAt,
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  /** 刪除單一學生及其所有作答頁、批改層與得分紀錄 */
  async deleteStudentDoc(studentDocId: string): Promise<void> {
    if (isSupabaseConfigured()) {
      return cloudStudentRepo.deleteStudentDoc(studentDocId);
    }
    const data = await loadLocalWorkspaceData();
    data.studentDocs = data.studentDocs.filter((s) => s.id !== studentDocId);
    data.studentPageData = data.studentPageData.filter((pd) => pd.studentDocId !== studentDocId);
    data.scoreRecords = data.scoreRecords.filter((sr) => sr.studentDocId !== studentDocId);
    await saveLocalWorkspaceData(data);
  },
};
