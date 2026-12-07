import type {
  ScoreRecord,
  StickerItem,
  Stroke,
  StudentPageData,
  TextBox,
} from '../types';
import {
  createLocalId,
  loadLocalWorkspaceData,
  saveLocalWorkspaceData,
} from './localWorkspaceStorage';

/** 學生作答頁、老師批改層、貼紙與單題分數讀寫（Phase 3 本機版，Phase 5 替換為 Supabase） */
export const studentRepo = {
  async saveFeedbackLayer(params: {
    studentDocId: string;
    pageId: string;
    feedbackStrokes: Stroke[];
    feedbackTexts: TextBox[];
    stickers: StickerItem[];
  }): Promise<StudentPageData> {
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
    return { ...existing };
  },

  async saveZoneNumericScore(params: {
    studentDocId: string;
    zoneId: string;
    numericScore: number | null;
  }): Promise<ScoreRecord> {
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
    const data = await loadLocalWorkspaceData();
    const student = data.studentDocs.find((s) => s.id === studentDocId);
    if (!student) return;
    student.manualTotalScore = manualTotalScore;
    student.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
  },

  async toggleStudentNeedHelp(studentDocId: string, needHelp: boolean): Promise<void> {
    const data = await loadLocalWorkspaceData();
    const student = data.studentDocs.find((s) => s.id === studentDocId);
    if (!student) return;
    student.needHelp = needHelp;
    student.updatedAt = new Date().toISOString();
    await saveLocalWorkspaceData(data);
  },
};
