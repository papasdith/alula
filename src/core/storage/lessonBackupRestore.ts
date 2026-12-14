import {
  buildBackupFileName,
  serializeLessonBackup,
  type AlulaLessonBackupV1,
  type LessonBackupBundle,
} from '../lessonBackup';
import { lessonRepo } from './lessonRepo';
import {
  createLocalId,
  loadLocalWorkspaceData,
  saveLocalWorkspaceData,
} from './localWorkspaceStorage';
import { isSupabaseConfigured, requireSupabase } from './supabaseClient';
import { invalidateLessonWorkspaceCache } from './supabaseRepos';

export function downloadLessonBackupJson(bundle: LessonBackupBundle): string {
  const filename = buildBackupFileName(bundle.lesson.title, bundle.lesson.workCode);
  const json = serializeLessonBackup(bundle);
  const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return filename;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return createLocalId('rst');
}

/**
 * 將備份 JSON 完整還原為一份全新功課（自動配置全新不重複 Work Code 與 ID，絕不覆蓋現有功課）。
 * 同時支援 Supabase 雲端批次寫入與本機 IndexedDB 模式。
 */
export async function restoreLessonFromBackup(
  backup: AlulaLessonBackupV1,
  onProgress?: (msg: string) => void,
): Promise<{ lessonId: string; title: string; workCode: string; studentCount: number }> {
  const { bundle } = backup;
  const prefix = bundle.lesson.mode === 'batch' ? 'BAT' : 'CHI';
  onProgress?.('正在產生新功課代碼…');
  const newWorkCode = await lessonRepo.suggestUniqueWorkCode(prefix);
  const restoredTitle = bundle.lesson.title.endsWith('（還原）')
    ? bundle.lesson.title
    : `${bundle.lesson.title}（還原）`;

  const now = new Date().toISOString();

  if (isSupabaseConfigured()) {
    const sb = requireSupabase();
    const { data: sessionData } = await sb.auth.getSession();
    const teacherId = sessionData.session?.user?.id;
    if (!teacherId) throw new Error('請先登入老師帳號再還原備份。');

    const newLessonId = makeUuid();
    onProgress?.('正在建立功課與文件結構…');

    const { error: lessonErr } = await sb.from('lessons').insert({
      id: newLessonId,
      teacher_id: teacherId,
      work_code: newWorkCode,
      title: restoredTitle,
      mode: bundle.lesson.mode ?? 'live',
      archived: false,
      custom_comments: bundle.lesson.customComments ?? [],
      custom_score_stamps: bundle.lesson.customScoreStamps ?? [],
      custom_bookmark_tags: bundle.lesson.customBookmarkTags ?? [],
      scheme_bank: bundle.lesson.schemeBank ?? [],
    });
    if (lessonErr) throw new Error(`建立還原功課失敗：${lessonErr.message}`);

    const docIdMap = new Map<string, string>();
    const docRows = bundle.documents.map((d) => {
      const nid = makeUuid();
      docIdMap.set(d.id, nid);
      return {
        id: nid,
        lesson_id: newLessonId,
        title: d.title,
        sort_order: d.sortOrder,
      };
    });
    if (docRows.length > 0) {
      const { error } = await sb.from('documents').insert(docRows);
      if (error) throw new Error(`還原文件失敗：${error.message}`);
    }

    const pageIdMap = new Map<string, string>();
    const pageRows = bundle.pages
      .filter((p) => docIdMap.has(p.documentId))
      .map((p) => {
        const nid = makeUuid();
        pageIdMap.set(p.id, nid);
        return {
          id: nid,
          lesson_id: newLessonId,
          document_id: docIdMap.get(p.documentId)!,
          sort_order: p.sortOrder,
          base_image_url: p.baseImageUrl,
          width: p.width,
          height: p.height,
          master_strokes: p.masterStrokes ?? [],
          master_texts: p.masterTexts ?? [],
        };
      });
    if (pageRows.length > 0) {
      onProgress?.(`正在還原 ${pageRows.length} 頁工作紙…`);
      const { error } = await sb.from('pages').insert(pageRows);
      if (error) throw new Error(`還原頁面失敗：${error.message}`);
    }

    const zoneIdMap = new Map<string, string>();
    const zoneRows = bundle.zones
      .filter((z) => pageIdMap.has(z.pageId))
      .map((z) => {
        const nid = makeUuid();
        zoneIdMap.set(z.id, nid);
        return {
          id: nid,
          page_id: pageIdMap.get(z.pageId)!,
          label: z.label,
          max_score: z.maxScore,
          x: z.x,
          y: z.y,
          w: z.w,
          h: z.h,
          sort_order: z.sortOrder,
          marking_scheme: z.markingScheme ?? null,
        };
      });
    if (zoneRows.length > 0) {
      onProgress?.(`正在還原 ${zoneRows.length} 個答題框與評分準則…`);
      const { error } = await sb.from('answer_zones').insert(zoneRows);
      if (error) throw new Error(`還原答題區失敗：${error.message}`);
    }

    const stuIdMap = new Map<string, string>();
    const stuRows = bundle.students.map((s) => {
      const nid = makeUuid();
      stuIdMap.set(s.id, nid);
      return {
        id: nid,
        lesson_id: newLessonId,
        student_key: s.studentKey,
        student_no: s.studentNo ?? null,
        display_name: s.displayName,
        need_help: Boolean(s.needHelp),
        manual_total_score: s.manualTotalScore ?? null,
      };
    });
    if (stuRows.length > 0) {
      onProgress?.(`正在還原 ${stuRows.length} 位學生名單…`);
      const { error } = await sb.from('student_docs').insert(stuRows);
      if (error) throw new Error(`還原學生名單失敗：${error.message}`);
    }

    const spdRows = bundle.studentPageData
      .filter((pd) => stuIdMap.has(pd.studentDocId) && pageIdMap.has(pd.pageId))
      .map((pd) => ({
        id: makeUuid(),
        lesson_id: newLessonId,
        student_doc_id: stuIdMap.get(pd.studentDocId)!,
        page_id: pageIdMap.get(pd.pageId)!,
        student_strokes: pd.studentStrokes ?? [],
        student_texts: pd.studentTexts ?? [],
        feedback_strokes: pd.feedbackStrokes ?? [],
        feedback_texts: pd.feedbackTexts ?? [],
        stickers: pd.stickers ?? [],
        page_thumb_url: pd.pageThumbUrl ?? null,
        custom_base_image_url: pd.customBaseImageUrl ?? null,
        page_offset_x: pd.pageOffsetX ?? 0,
        page_offset_y: pd.pageOffsetY ?? 0,
      }));
    if (spdRows.length > 0) {
      onProgress?.(`正在還原 ${spdRows.length} 頁學生筆跡與批改…`);
      // 分批每 50 筆寫入，避免大功課超過單次請求體積上限
      for (let i = 0; i < spdRows.length; i += 50) {
        const chunk = spdRows.slice(i, i + 50);
        const { error } = await sb.from('student_page_data').insert(chunk);
        if (error) throw new Error(`還原學生作答筆跡失敗：${error.message}`);
      }
    }

    const scoreRows = bundle.scoreRecords
      .filter((sc) => stuIdMap.has(sc.studentDocId) && zoneIdMap.has(sc.zoneId))
      .map((sc) => ({
        id: makeUuid(),
        lesson_id: newLessonId,
        student_doc_id: stuIdMap.get(sc.studentDocId)!,
        zone_id: zoneIdMap.get(sc.zoneId)!,
        numeric_score: sc.numericScore,
        zone_thumb_url: sc.zoneThumbUrl ?? null,
        status: sc.status ?? 'confirmed',
      }));
    if (scoreRows.length > 0) {
      onProgress?.(`正在還原 ${scoreRows.length} 筆題目得分紀錄…`);
      const { error } = await sb.from('student_zone_scores').insert(scoreRows);
      if (error) throw new Error(`還原得分紀錄失敗：${error.message}`);
    }

    invalidateLessonWorkspaceCache();
    return {
      lessonId: newLessonId,
      title: restoredTitle,
      workCode: newWorkCode,
      studentCount: stuRows.length,
    };
  }

  // 本機 IndexedDB 模式還原
  onProgress?.('正在寫入本機資料庫…');
  const data = await loadLocalWorkspaceData();
  const newLessonId = createLocalId('les');
  const docIdMap = new Map<string, string>();
  const pageIdMap = new Map<string, string>();
  const zoneIdMap = new Map<string, string>();
  const stuIdMap = new Map<string, string>();

  data.lessons.push({
    ...bundle.lesson,
    id: newLessonId,
    workCode: newWorkCode,
    title: restoredTitle,
    archived: false,
    createdAt: now,
    updatedAt: now,
  });

  for (const d of bundle.documents) {
    const nid = createLocalId('doc');
    docIdMap.set(d.id, nid);
    data.documents.push({ ...d, id: nid, lessonId: newLessonId, createdAt: now });
  }
  for (const p of bundle.pages) {
    const newDocId = docIdMap.get(p.documentId);
    if (!newDocId) continue;
    const nid = createLocalId('pg');
    pageIdMap.set(p.id, nid);
    data.pages.push({ ...p, id: nid, documentId: newDocId });
  }
  for (const z of bundle.zones) {
    const newPageId = pageIdMap.get(z.pageId);
    if (!newPageId) continue;
    const nid = createLocalId('zone');
    zoneIdMap.set(z.id, nid);
    data.zones.push({
      ...z,
      id: nid,
      pageId: newPageId,
      documentId: z.documentId ? docIdMap.get(z.documentId) : undefined,
    });
  }
  for (const s of bundle.students) {
    const nid = createLocalId('stu');
    stuIdMap.set(s.id, nid);
    data.studentDocs.push({ ...s, id: nid, lessonId: newLessonId, updatedAt: now });
  }
  for (const pd of bundle.studentPageData) {
    const newStuId = stuIdMap.get(pd.studentDocId);
    const newPageId = pageIdMap.get(pd.pageId);
    if (!newStuId || !newPageId) continue;
    data.studentPageData.push({
      ...pd,
      id: createLocalId('spd'),
      studentDocId: newStuId,
      pageId: newPageId,
      updatedAt: now,
    });
  }
  for (const sc of bundle.scoreRecords) {
    const newStuId = stuIdMap.get(sc.studentDocId);
    const newZoneId = zoneIdMap.get(sc.zoneId);
    if (!newStuId || !newZoneId) continue;
    data.scoreRecords.push({
      ...sc,
      id: createLocalId('scr'),
      studentDocId: newStuId,
      zoneId: newZoneId,
      updatedAt: now,
    });
  }

  await saveLocalWorkspaceData(data);
  return {
    lessonId: newLessonId,
    title: restoredTitle,
    workCode: newWorkCode,
    studentCount: stuIdMap.size,
  };
}
