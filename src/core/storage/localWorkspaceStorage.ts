import {
  buildInitialDemoStoreData,
  type LocalWorkspaceStoreData,
} from './demoSeed';
import { idbGet, idbSet } from './localDb';

const STORAGE_KEY_V3 = 'workspace_v3';
const STORAGE_KEY_V2 = 'workspace_v2';

let cache: LocalWorkspaceStoreData | null = null;

export function createLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function loadLocalWorkspaceData(): Promise<LocalWorkspaceStoreData> {
  if (cache) return cache;

  const storedV3 = await idbGet<LocalWorkspaceStoreData>(STORAGE_KEY_V3);
  if (storedV3 && Array.isArray(storedV3.lessons)) {
    // 清理舊版已移除的「✓·」符號貼紙，並修復任何曾產生的負數異常分數紀錄
    let mutated = false;
    const sanitizedPageData = (storedV3.studentPageData ?? []).map((pd) => {
      if (!pd.stickers?.some((s) => s.presetId === 'sym_half_tick')) return pd;
      mutated = true;
      return {
        ...pd,
        stickers: pd.stickers.map((s) =>
          s.presetId === 'sym_half_tick'
            ? { ...s, presetId: 'sym_triangle', label: '△' }
            : s,
        ),
      };
    });
    const sanitizedScores = (storedV3.scoreRecords ?? []).map((rec) => {
      if (rec.numericScore !== null && rec.numericScore < 0) {
        mutated = true;
        return { ...rec, numericScore: null };
      }
      return rec;
    });
    const sanitizedStudents = (storedV3.studentDocs ?? []).map((stu) => {
      if (stu.manualTotalScore !== null && stu.manualTotalScore !== undefined && stu.manualTotalScore < 0) {
        mutated = true;
        return { ...stu, manualTotalScore: null };
      }
      return stu;
    });

    cache = mutated
      ? {
          ...storedV3,
          studentPageData: sanitizedPageData,
          scoreRecords: sanitizedScores,
          studentDocs: sanitizedStudents,
        }
      : storedV3;
    if (mutated) {
      await idbSet(STORAGE_KEY_V3, cache);
    }
    return cache;
  }

  // 升級至聚焦單一豐富示範功課（CHI-842 含 6 位學生＋模擬批改＋DSE Markdown 表格），
  // 同時保留老師自己新建或上傳過的非示範功課！
  const freshDemo = buildInitialDemoStoreData();
  const storedV2 = await idbGet<LocalWorkspaceStoreData>(STORAGE_KEY_V2);

  if (storedV2 && Array.isArray(storedV2.lessons)) {
    const customLessons = storedV2.lessons.filter(
      (l) => l.id !== 'lesson_demo_chi842' && l.id !== 'lesson_demo_dse305',
    );
    const customLessonIds = new Set(customLessons.map((l) => l.id));
    const customDocs = (storedV2.documents ?? []).filter((d) => customLessonIds.has(d.lessonId));
    const customDocIds = new Set(customDocs.map((d) => d.id));
    const customPages = (storedV2.pages ?? []).filter((p) => customDocIds.has(p.documentId));
    const customPageIds = new Set(customPages.map((p) => p.id));
    const customZones = (storedV2.zones ?? []).filter((z) => customPageIds.has(z.pageId));
    const customStudents = (storedV2.studentDocs ?? []).filter((s) =>
      customLessonIds.has(s.lessonId),
    );
    const customStuIds = new Set(customStudents.map((s) => s.id));
    const customPageData = (storedV2.studentPageData ?? []).filter((pd) =>
      customStuIds.has(pd.studentDocId),
    );
    const customScores = (storedV2.scoreRecords ?? []).filter((sr) =>
      customStuIds.has(sr.studentDocId),
    );

    cache = {
      lessons: [...freshDemo.lessons, ...customLessons],
      documents: [...freshDemo.documents, ...customDocs],
      pages: [...freshDemo.pages, ...customPages],
      zones: [...freshDemo.zones, ...customZones],
      studentDocs: [...freshDemo.studentDocs, ...customStudents],
      studentPageData: [...freshDemo.studentPageData, ...customPageData],
      scoreRecords: [...freshDemo.scoreRecords, ...customScores],
    };
  } else {
    cache = freshDemo;
  }

  await idbSet(STORAGE_KEY_V3, cache);
  return cache;
}

export async function saveLocalWorkspaceData(data: LocalWorkspaceStoreData): Promise<void> {
  cache = data;
  await idbSet(STORAGE_KEY_V3, data);
}
