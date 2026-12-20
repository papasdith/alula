import type { Stroke, TextBox } from '../types';

const DRAFT_PREFIX = 'alula_stu_draft_v1:';

export interface StudentPageLocalDraft {
  studentDocId: string;
  pageId: string;
  updatedAt: number;
  studentStrokes: Stroke[];
  studentTexts: TextBox[];
}

function buildDraftKey(studentDocId: string, pageId: string): string {
  return `${DRAFT_PREFIX}${studentDocId}:${pageId}`;
}

/**
 * 每筆書寫即刻同步寫入本機 localStorage 雙重暫存：
 * 即使 iPad Safari 背景被殺或課室 Wi-Fi 斷線，重開／重連時可自動比對時間戳補傳至雲端，零遺失進度。
 */
export function saveStudentLocalDraft(params: {
  studentDocId: string;
  pageId: string;
  studentStrokes: Stroke[];
  studentTexts: TextBox[];
}): number {
  const updatedAt = Date.now();
  if (typeof window === 'undefined') return updatedAt;
  try {
    const payload: StudentPageLocalDraft = {
      studentDocId: params.studentDocId,
      pageId: params.pageId,
      updatedAt,
      studentStrokes: params.studentStrokes,
      studentTexts: params.studentTexts,
    };
    window.localStorage.setItem(
      buildDraftKey(params.studentDocId, params.pageId),
      JSON.stringify(payload),
    );
  } catch {
    // 忽略隱私模式或配額已滿
  }
  return updatedAt;
}

/** 雲端寫入成功後清除對應草稿（僅於未有更新的本機落筆時清除，避免誤刪剛畫的新筆跡） */
export function clearStudentLocalDraftIfUnchanged(
  studentDocId: string,
  pageId: string,
  savedAtMs: number,
): void {
  if (typeof window === 'undefined') return;
  try {
    const key = buildDraftKey(studentDocId, pageId);
    const raw = window.localStorage.getItem(key);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Partial<StudentPageLocalDraft>;
    if (typeof parsed.updatedAt === 'number' && parsed.updatedAt <= savedAtMs) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // 忽略
  }
}

/** 讀取某位學生在本機所有尚未成功同步到雲端的頁面草稿 */
export function loadPendingStudentLocalDrafts(studentDocId: string): StudentPageLocalDraft[] {
  if (typeof window === 'undefined') return [];
  const results: StudentPageLocalDraft[] = [];
  const prefix = `${DRAFT_PREFIX}${studentDocId}:`;
  try {
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (!key || !key.startsWith(prefix)) continue;
      const raw = window.localStorage.getItem(key);
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as Partial<StudentPageLocalDraft>;
        if (
          parsed.studentDocId === studentDocId &&
          typeof parsed.pageId === 'string' &&
          typeof parsed.updatedAt === 'number' &&
          Array.isArray(parsed.studentStrokes) &&
          Array.isArray(parsed.studentTexts)
        ) {
          results.push(parsed as StudentPageLocalDraft);
        }
      } catch {
        // 忽略損壞草稿
      }
    }
  } catch {
    // 忽略
  }
  return results;
}
