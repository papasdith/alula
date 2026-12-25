import { generateWorkCode, normalizeWorkCode } from '../constants';
import { normalizeZoneLabelKey, type ParsedSchemeEntry } from '../markingScheme';
import { buildClassInspectToken, buildStudentKey } from '../studentRoute';
import type {
  AnswerZone,
  CustomBookmarkTag,
  CustomCommentSticker,
  CustomScoreSticker,
  Lesson,
  LessonDocument,
  LessonMode,
  LessonSummary,
  MarkingScheme,
  NormalizedRect,
  Page,
  SchemeBankItem,
  ScoreRecord,
  ScoreRecordStatus,
  StickerItem,
  Stroke,
  StudentDoc,
  StudentPageData,
  TextBox,
} from '../types';
import type { LessonScoringConfig } from '../scoringFormula';
import type { LessonWorkspaceBundle } from './lessonRepo';
import type { LoadedPageImage } from './pdfLoader';
import {
  ensureStudentAnonSession,
  isSupabaseConfigured,
  requireSupabase,
  uploadPageDataUrlToStorage,
} from './supabaseClient';
import {
  createDualTrackLessonSubscription,
  type LessonRealtimeHandlers,
} from './realtimeSync';
import { deleteR2Keys, extractR2KeyFromUrl } from './r2Manage';

// ---------------------------------------------------------------------------
// Row -> Domain Mappers
// ---------------------------------------------------------------------------

interface LessonRow {
  id: string;
  teacher_id: string;
  work_code: string;
  title: string;
  mode?: string | null;
  archived: boolean;
  custom_comments?: CustomCommentSticker[] | null;
  custom_score_stamps?: CustomScoreSticker[] | null;
  custom_bookmark_tags?: CustomBookmarkTag[] | null;
  scheme_bank?: SchemeBankItem[] | null;
  inspect_enabled?: boolean | null;
  inspect_passcode?: string | null;
  inspect_expires_at?: string | null;
  scoring_config?: LessonScoringConfig | null;
  inspect_allow_download?: boolean | null;
  submission_locked?: boolean | null;
  grading_published?: boolean | null;
  correction_enabled?: boolean | null;
  created_at: string;
  updated_at: string;
}

export type LessonStudentStage = 'open' | 'locked' | 'graded' | 'correction';

export interface StudentPortalLessonItem {
  lessonId: string;
  workCode: string;
  title: string;
  mode: LessonMode;
  submissionLocked: boolean;
  gradingPublished: boolean;
  correctionEnabled: boolean;
  studentDocId: string;
  studentKey: string;
  studentNo?: string | null;
  displayName: string;
  manualTotalScore: number | null;
  updatedAt: string;
}

export interface LessonInspectionSettingsPatch {
  inspectEnabled: boolean;
  inspectPasscode?: string | null;
  inspectExpiresAt?: string | null;
  inspectAllowDownload?: boolean;
}

export interface ClassInspectionStatusResult {
  status: 'ok' | 'requires_passcode' | 'disabled' | 'expired' | 'not_found';
  lessonTitle?: string;
  workCode?: string;
  allowDownload?: boolean;
  expiresAt?: string | null;
}

export interface ClassInspectionBundleResult {
  bundle: LessonWorkspaceBundle | null;
  allowDownload: boolean;
  error?: 'DISABLED' | 'EXPIRED' | 'INVALID_PASSCODE' | 'NOT_FOUND';
}

interface DocumentRow {
  id: string;
  lesson_id: string;
  title: string;
  sort_order: number;
  created_at: string;
}

interface PageRow {
  id: string;
  document_id: string;
  lesson_id: string;
  sort_order: number;
  base_image_url: string;
  width: number;
  height: number;
  master_strokes?: Stroke[] | null;
  master_texts?: TextBox[] | null;
}

interface ZoneRow {
  id: string;
  page_id: string;
  label: string;
  max_score: number | string;
  x: number;
  y: number;
  w: number;
  h: number;
  sort_order: number;
  marking_scheme?: MarkingScheme | null;
}

interface StudentDocRow {
  id: string;
  lesson_id: string;
  student_key: string;
  student_no?: string | null;
  display_name: string;
  need_help: boolean;
  manual_total_score?: number | string | null;
  updated_at: string;
}

interface StudentPageDataRow {
  id: string;
  lesson_id: string;
  student_doc_id: string;
  page_id: string;
  student_strokes?: Stroke[] | null;
  student_texts?: TextBox[] | null;
  feedback_strokes?: Stroke[] | null;
  feedback_texts?: TextBox[] | null;
  correction_strokes?: Stroke[] | null;
  correction_texts?: TextBox[] | null;
  stickers?: StickerItem[] | null;
  page_thumb_url?: string | null;
  custom_base_image_url?: string | null;
  page_offset_x?: number | null;
  page_offset_y?: number | null;
  updated_at?: string;
}

interface ScoreRow {
  id: string;
  student_doc_id: string;
  zone_id: string;
  numeric_score: number | string | null;
  zone_thumb_url?: string | null;
  status?: string | null;
  updated_at: string;
}

function mapLesson(row: LessonRow): Lesson {
  return {
    id: row.id,
    teacherId: row.teacher_id,
    workCode: row.work_code,
    title: row.title,
    mode: (row.mode === 'batch' ? 'batch' : 'live') as LessonMode,
    archived: row.archived,
    customComments: Array.isArray(row.custom_comments) ? row.custom_comments : [],
    customScoreStamps: Array.isArray(row.custom_score_stamps) ? row.custom_score_stamps : [],
    customBookmarkTags: Array.isArray(row.custom_bookmark_tags) ? row.custom_bookmark_tags : [],
    schemeBank: Array.isArray(row.scheme_bank) ? row.scheme_bank : [],
    inspectEnabled: Boolean(row.inspect_enabled),
    inspectPasscode: row.inspect_passcode ?? null,
    inspectExpiresAt: row.inspect_expires_at ?? null,
    inspectAllowDownload: Boolean(row.inspect_allow_download),
    submissionLocked: Boolean(row.submission_locked),
    gradingPublished: Boolean(row.grading_published),
    correctionEnabled: Boolean(row.correction_enabled),
    scoringConfig: row.scoring_config ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapDocument(row: DocumentRow): LessonDocument {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    title: row.title,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
  };
}

function mapPage(row: PageRow): Page {
  return {
    id: row.id,
    documentId: row.document_id,
    sortOrder: row.sort_order,
    baseImageUrl: row.base_image_url,
    width: row.width,
    height: row.height,
    masterStrokes: Array.isArray(row.master_strokes) ? row.master_strokes : [],
    masterTexts: Array.isArray(row.master_texts) ? row.master_texts : [],
  };
}

function mapZone(row: ZoneRow, pageDocMap?: ReadonlyMap<string, string>): AnswerZone {
  return {
    id: row.id,
    pageId: row.page_id,
    documentId: pageDocMap?.get(row.page_id),
    label: row.label,
    maxScore: Number(row.max_score ?? 0),
    x: Number(row.x),
    y: Number(row.y),
    w: Number(row.w),
    h: Number(row.h),
    sortOrder: row.sort_order,
    markingScheme: row.marking_scheme ?? null,
  };
}

function mapStudentDoc(row: StudentDocRow): StudentDoc {
  return {
    id: row.id,
    lessonId: row.lesson_id,
    studentKey: row.student_key,
    studentNo: row.student_no ?? undefined,
    displayName: row.display_name,
    needHelp: Boolean(row.need_help),
    manualTotalScore:
      row.manual_total_score === null || row.manual_total_score === undefined
        ? null
        : Number(row.manual_total_score),
    updatedAt: row.updated_at,
  };
}

function mapStudentPageData(row: StudentPageDataRow): StudentPageData {
  return {
    id: row.id,
    studentDocId: row.student_doc_id,
    pageId: row.page_id,
    studentStrokes: Array.isArray(row.student_strokes) ? row.student_strokes : [],
    studentTexts: Array.isArray(row.student_texts) ? row.student_texts : [],
    feedbackStrokes: Array.isArray(row.feedback_strokes) ? row.feedback_strokes : [],
    feedbackTexts: Array.isArray(row.feedback_texts) ? row.feedback_texts : [],
    correctionStrokes: Array.isArray(row.correction_strokes) ? row.correction_strokes : [],
    correctionTexts: Array.isArray(row.correction_texts) ? row.correction_texts : [],
    stickers: Array.isArray(row.stickers) ? row.stickers : [],
    pageThumbUrl: row.page_thumb_url ?? null,
    customBaseImageUrl: row.custom_base_image_url ?? null,
    pageOffsetX: typeof row.page_offset_x === 'number' ? row.page_offset_x : 0,
    pageOffsetY: typeof row.page_offset_y === 'number' ? row.page_offset_y : 0,
    updatedAt: row.updated_at,
  };
}

function mapScoreRecord(row: ScoreRow): ScoreRecord {
  return {
    id: row.id,
    studentDocId: row.student_doc_id,
    zoneId: row.zone_id,
    numericScore:
      row.numeric_score === null || row.numeric_score === undefined
        ? null
        : Number(row.numeric_score),
    zoneThumbUrl: row.zone_thumb_url ?? null,
    status: (row.status === 'draft' ? 'draft' : 'confirmed') as ScoreRecordStatus,
    updatedAt: row.updated_at,
  };
}

async function getSignedInTeacherId(): Promise<string> {
  const sb = requireSupabase();
  // 優先讀本地記憶體 session（0ms，免除每次查詢前多打一次遠端 Auth RTT）
  const { data: sessionData } = await sb.auth.getSession();
  if (sessionData.session?.user?.id) {
    return sessionData.session.user.id;
  }
  const { data } = await sb.auth.getUser();
  if (!data.user?.id) {
    throw new Error('請先登入老師帳號。');
  }
  return data.user.id;
}

// ---------------------------------------------------------------------------
// Workspace 記憶體短時快取（Stale-While-Revalidate，加速首頁進入與分頁切換）
// ---------------------------------------------------------------------------

const WORKSPACE_CACHE_TTL_MS = 180_000;
const workspaceBundleCache = new Map<
  string,
  { bundle: LessonWorkspaceBundle; fetchedAt: number }
>();
const inflightWorkspaceRequests = new Map<string, Promise<LessonWorkspaceBundle | null>>();

export function getCachedLessonWorkspace(lessonId: string): LessonWorkspaceBundle | null {
  const entry = workspaceBundleCache.get(lessonId);
  if (!entry) return null;
  if (Date.now() - entry.fetchedAt > WORKSPACE_CACHE_TTL_MS) return null;
  return entry.bundle;
}

export function invalidateLessonWorkspaceCache(lessonId?: string): void {
  if (lessonId) {
    workspaceBundleCache.delete(lessonId);
  } else {
    workspaceBundleCache.clear();
  }
}

// ---------------------------------------------------------------------------
// 學生端公開資訊與安全入座 RPC
// ---------------------------------------------------------------------------

export interface PublicLessonInfo {
  lessonId: string;
  lessonTitle: string;
  workCode: string;
  documentCount: number;
  pageCount: number;
}

export async function getCloudLessonPublicInfo(
  rawWorkCode: string,
): Promise<PublicLessonInfo | null> {
  const code = normalizeWorkCode(rawWorkCode);
  if (!code) return null;
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('get_lesson_public_info', { p_work_code: code });
  if (error || !Array.isArray(data) || data.length === 0) return null;
  const row = data[0] as {
    lesson_id: string;
    lesson_title: string;
    work_code: string;
    document_count: number;
    page_count: number;
  };
  return {
    lessonId: row.lesson_id,
    lessonTitle: row.lesson_title,
    workCode: row.work_code,
    documentCount: row.document_count ?? 0,
    pageCount: row.page_count ?? 0,
  };
}

export async function joinCloudLessonByCode(params: {
  workCode: string;
  studentNo?: string;
  displayName: string;
}): Promise<{ workCode: string; studentKey: string; studentDocId: string; lessonId: string }> {
  await ensureStudentAnonSession();
  const sb = requireSupabase();
  const cleanName = params.displayName.trim().replace(/\s+/g, ' ');
  if (!cleanName) throw new Error('請輸入你的姓名。');
  const rawNo = (params.studentNo ?? '').trim().replace(/\s+/g, '');
  const normalizedNo = rawNo ? (/^\d$/.test(rawNo) ? `0${rawNo}` : rawNo) : null;
  const studentKey = buildStudentKey(normalizedNo ?? undefined, cleanName);

  const { data, error } = await sb.rpc('join_lesson_by_code', {
    p_work_code: normalizeWorkCode(params.workCode),
    p_student_key: studentKey,
    p_display_name: cleanName,
    p_student_no: normalizedNo,
  });

  if (error || !Array.isArray(data) || data.length === 0) {
    throw new Error(error?.message ?? '無法進入工作紙，請確認功課代碼是否正確。');
  }
  const row = data[0] as {
    lesson_id: string;
    work_code: string;
    student_doc_id: string;
    student_key: string;
  };
  return {
    lessonId: row.lesson_id,
    workCode: row.work_code,
    studentDocId: row.student_doc_id,
    studentKey: row.student_key,
  };
}

export async function loadCloudStudentWorkspace(
  rawWorkCode: string,
  rawStudentKey: string,
): Promise<{ bundle: LessonWorkspaceBundle; student: StudentDoc } | null> {
  await ensureStudentAnonSession();
  const sb = requireSupabase();
  const code = normalizeWorkCode(rawWorkCode);
  if (!code) return null;

  const { data: resumed, error: resumeErr } = await sb.rpc('resume_student_by_key', {
    p_work_code: code,
    p_student_key: rawStudentKey.trim(),
  });
  if (resumeErr || !Array.isArray(resumed) || resumed.length === 0) {
    return null;
  }

  const r = resumed[0] as {
    lesson_id: string;
    student_doc_id: string;
    student_key: string;
    student_no: string | null;
    display_name: string;
    need_help: boolean;
    updated_at: string;
  };

  const student: StudentDoc = {
    id: r.student_doc_id,
    lessonId: r.lesson_id,
    studentKey: r.student_key,
    studentNo: r.student_no ?? undefined,
    displayName: r.display_name,
    needHelp: Boolean(r.need_help),
    updatedAt: r.updated_at,
  };

  const [lessonRes, docsRes, pagesRes, spdRes, scoresRes] = await Promise.all([
    sb.from('lessons').select('*').eq('id', r.lesson_id).single(),
    sb.from('documents').select('*').eq('lesson_id', r.lesson_id).order('sort_order'),
    sb.from('pages').select('*').eq('lesson_id', r.lesson_id).order('sort_order'),
    sb.from('student_page_data').select('*').eq('student_doc_id', student.id),
    sb.from('student_zone_scores').select('*').eq('student_doc_id', student.id),
  ]);

  if (lessonRes.error || !lessonRes.data) return null;
  const lesson = mapLesson(lessonRes.data as LessonRow);
  const documents = ((docsRes.data ?? []) as DocumentRow[]).map(mapDocument);
  const pages = ((pagesRes.data ?? []) as PageRow[]).map(mapPage);
  const pageIds = pages.map((p) => p.id);
  const pageDocMap = new Map(pages.map((p) => [p.id, p.documentId]));

  let zones: AnswerZone[] = [];
  if (pageIds.length > 0) {
    const { data: zonesData } = await sb
      .from('answer_zones')
      .select('*')
      .in('page_id', pageIds)
      .order('sort_order');
    zones = ((zonesData ?? []) as ZoneRow[]).map((z) => mapZone(z, pageDocMap));
  }

  const studentPageData = ((spdRes.data ?? []) as StudentPageDataRow[]).map(mapStudentPageData);
  const scoreRecords = ((scoresRes.data ?? []) as ScoreRow[]).map(mapScoreRecord);

  return {
    student,
    bundle: {
      lesson,
      documents,
      pages,
      zones,
      students: [student],
      studentPageData,
      scoreRecords,
    },
  };
}

// ---------------------------------------------------------------------------
// Cloud Lesson Repo
// ---------------------------------------------------------------------------

export const cloudLessonRepo = {
  async listLessonSummaries(options?: { includeArchived?: boolean }): Promise<LessonSummary[]> {
    const sb = requireSupabase();
    const teacherId = await getSignedInTeacherId();

    const fullCols =
      'id, teacher_id, work_code, title, mode, archived, inspect_enabled, inspect_passcode, inspect_expires_at, inspect_allow_download, submission_locked, grading_published, correction_enabled, created_at, updated_at';
    const legacyCols = 'id, teacher_id, work_code, title, mode, archived, created_at, updated_at';

    const buildQuery = (cols: string) => {
      let q = sb.from('lessons').select(cols).eq('teacher_id', teacherId);
      if (!options?.includeArchived) {
        q = q.eq('archived', false);
      }
      return q.order('updated_at', { ascending: false });
    };

    let { data: lessonsData, error } = await buildQuery(fullCols);
    if (
      error &&
      (error.code === '42703' ||
        error.message.includes('inspect_') ||
        error.message.includes('submission_locked') ||
        error.message.includes('grading_published') ||
        error.message.includes('correction_enabled'))
    ) {
      // 尚未在 Supabase 執行最新欄位 SQL 時，自動平滑退回舊欄位查詢
      const fallback = await buildQuery(legacyCols);
      lessonsData = fallback.data;
      error = fallback.error;
    }

    if (error) throw new Error(`無法載入功課清單：${error.message}`);
    const lessons = ((lessonsData ?? []) as unknown as LessonRow[]).map(mapLesson);
    if (lessons.length === 0) return [];

    const lessonIds = lessons.map((l) => l.id);
    const [docsRes, pagesRes, studentsRes] = await Promise.all([
      sb.from('documents').select('id, lesson_id').in('lesson_id', lessonIds),
      sb.from('pages').select('id, lesson_id').in('lesson_id', lessonIds),
      sb.from('student_docs').select('id, lesson_id, need_help').in('lesson_id', lessonIds),
    ]);

    const docCounts = new Map<string, number>();
    for (const d of (docsRes.data ?? []) as Array<{ id: string; lesson_id: string }>) {
      docCounts.set(d.lesson_id, (docCounts.get(d.lesson_id) ?? 0) + 1);
    }
    const pageCounts = new Map<string, number>();
    for (const p of (pagesRes.data ?? []) as Array<{ id: string; lesson_id: string }>) {
      pageCounts.set(p.lesson_id, (pageCounts.get(p.lesson_id) ?? 0) + 1);
    }
    const studentCounts = new Map<string, number>();
    const helpCounts = new Map<string, number>();
    for (const s of (studentsRes.data ?? []) as Array<{
      id: string;
      lesson_id: string;
      need_help: boolean;
    }>) {
      studentCounts.set(s.lesson_id, (studentCounts.get(s.lesson_id) ?? 0) + 1);
      if (s.need_help) {
        helpCounts.set(s.lesson_id, (helpCounts.get(s.lesson_id) ?? 0) + 1);
      }
    }

    return lessons.map((lesson) => ({
      lesson,
      documentCount: docCounts.get(lesson.id) ?? 0,
      pageCount: pageCounts.get(lesson.id) ?? 0,
      studentCount: studentCounts.get(lesson.id) ?? 0,
      needHelpCount: helpCounts.get(lesson.id) ?? 0,
      lastUpdatedAt: lesson.updatedAt,
    }));
  },

  async getLessonWorkspace(lessonId: string): Promise<LessonWorkspaceBundle | null> {
    const existingInflight = inflightWorkspaceRequests.get(lessonId);
    if (existingInflight) return existingInflight;

    const req = (async (): Promise<LessonWorkspaceBundle | null> => {
      const sb = requireSupabase();
      // 一次過平行拉取 6 張表（節省一整輪 Round-Trip 延遲）
      const [lessonRes, docsRes, pagesRes, studentsRes, spdRes, scoresRes] = await Promise.all([
        sb.from('lessons').select('*').eq('id', lessonId).single(),
        sb.from('documents').select('*').eq('lesson_id', lessonId).order('sort_order'),
        sb.from('pages').select('*').eq('lesson_id', lessonId).order('sort_order'),
        sb.from('student_docs').select('*').eq('lesson_id', lessonId).order('student_key'),
        sb.from('student_page_data').select('*').eq('lesson_id', lessonId),
        sb.from('student_zone_scores').select('*').eq('lesson_id', lessonId),
      ]);

      if (lessonRes.error || !lessonRes.data) return null;

      const documents = ((docsRes.data ?? []) as DocumentRow[]).map(mapDocument);
      const pages = ((pagesRes.data ?? []) as PageRow[]).map(mapPage);
      const pageIds = pages.map((p) => p.id);
      const pageDocMap = new Map(pages.map((p) => [p.id, p.documentId]));

      let zones: AnswerZone[] = [];
      if (pageIds.length > 0) {
        const { data: zonesData } = await sb
          .from('answer_zones')
          .select('*')
          .in('page_id', pageIds)
          .order('sort_order');
        zones = ((zonesData ?? []) as ZoneRow[]).map((z) => mapZone(z, pageDocMap));
      }

      const students = ((studentsRes.data ?? []) as StudentDocRow[]).map(mapStudentDoc);
      const studentPageData = ((spdRes.data ?? []) as StudentPageDataRow[]).map(mapStudentPageData);
      const scoreRecords = ((scoresRes.data ?? []) as ScoreRow[]).map(mapScoreRecord);

      const bundle: LessonWorkspaceBundle = {
        lesson: mapLesson(lessonRes.data as LessonRow),
        documents,
        pages,
        zones,
        students,
        studentPageData,
        scoreRecords,
      };
      workspaceBundleCache.set(lessonId, { bundle, fetchedAt: Date.now() });
      return bundle;
    })();

    inflightWorkspaceRequests.set(lessonId, req);
    try {
      return await req;
    } finally {
      inflightWorkspaceRequests.delete(lessonId);
    }
  },

  /** 查詢全班查簿連結狀態（檢查是否已開放、是否過期、是否需輸入密碼） */
  async getClassInspectionStatus(
    rawWorkCode: string,
    rawToken: string,
  ): Promise<ClassInspectionStatusResult> {
    const code = normalizeWorkCode(rawWorkCode);
    const token = rawToken.trim().toLowerCase();
    if (!code || !token) return { status: 'not_found' };

    const sb = requireSupabase();
    const { data, error } = await sb.rpc('get_class_inspection_status', {
      p_work_code: code,
      p_token: token,
    });

    if (!error && data && typeof data === 'object') {
      const payload = data as ClassInspectionStatusResult;
      if (payload.status) return payload;
    }

    // 若尚未於 Supabase 安裝新版查簿狀態 RPC，且目前為已登入老師帳號，回傳檢視狀態
    const { data: lessonRow } = await sb
      .from('lessons')
      .select('id, title, work_code, archived, inspect_enabled, inspect_passcode, inspect_expires_at, inspect_allow_download')
      .ilike('work_code', code)
      .maybeSingle();
    if (!lessonRow?.id) return { status: 'not_found' };
    if (buildClassInspectToken(lessonRow.id as string) !== token) return { status: 'not_found' };

    const row = lessonRow as Partial<LessonRow>;
    if (row.archived || !row.inspect_enabled) {
      return { status: 'disabled', lessonTitle: row.title, workCode: row.work_code };
    }
    if (row.inspect_expires_at && new Date(row.inspect_expires_at).getTime() <= Date.now()) {
      return {
        status: 'expired',
        lessonTitle: row.title,
        workCode: row.work_code,
        expiresAt: row.inspect_expires_at,
      };
    }
    if (row.inspect_passcode && row.inspect_passcode.trim().length > 0) {
      return {
        status: 'requires_passcode',
        lessonTitle: row.title,
        workCode: row.work_code,
        allowDownload: Boolean(row.inspect_allow_download),
        expiresAt: row.inspect_expires_at ?? null,
      };
    }
    return {
      status: 'ok',
      lessonTitle: row.title,
      workCode: row.work_code,
      allowDownload: Boolean(row.inspect_allow_download),
      expiresAt: row.inspect_expires_at ?? null,
    };
  },

  /** 全班一條連結唯讀查簿專頁查詢（由 Supabase RPC 伺服器端驗證開關、過期日與密碼） */
  async getClassInspectionBundle(
    rawWorkCode: string,
    rawToken: string,
    passcode?: string,
  ): Promise<ClassInspectionBundleResult> {
    const code = normalizeWorkCode(rawWorkCode);
    const token = rawToken.trim().toLowerCase();
    if (!code || !token) return { bundle: null, allowDownload: false, error: 'NOT_FOUND' };

    const sb = requireSupabase();
    const { data: rpcData, error: rpcError } = await sb.rpc('get_class_inspection_bundle', {
      p_work_code: code,
      p_token: token,
      p_passcode: passcode?.trim() ?? null,
    });

    if (!rpcError && rpcData && typeof rpcData === 'object') {
      const payload = rpcData as {
        error?: 'DISABLED' | 'EXPIRED' | 'INVALID_PASSCODE' | 'NOT_FOUND';
        allowDownload?: boolean;
        lesson?: LessonRow;
        documents?: DocumentRow[];
        pages?: PageRow[];
        zones?: ZoneRow[];
        students?: StudentDocRow[];
        studentPageData?: StudentPageDataRow[];
        scoreRecords?: ScoreRow[];
      };
      if (payload.error) {
        return { bundle: null, allowDownload: false, error: payload.error };
      }
      if (payload.lesson) {
        const documents = (payload.documents ?? []).map(mapDocument);
        const pages = (payload.pages ?? []).map(mapPage);
        const pageDocMap = new Map(pages.map((p) => [p.id, p.documentId]));
        const zones = (payload.zones ?? []).map((z) => mapZone(z, pageDocMap));
        return {
          bundle: {
            lesson: mapLesson(payload.lesson),
            documents,
            pages,
            zones,
            students: (payload.students ?? []).map(mapStudentDoc),
            studentPageData: (payload.studentPageData ?? []).map(mapStudentPageData),
            scoreRecords: (payload.scoreRecords ?? []).map(mapScoreRecord),
          },
          allowDownload: Boolean(payload.allowDownload ?? payload.lesson.inspect_allow_download),
        };
      }
    }

    return { bundle: null, allowDownload: false, error: 'DISABLED' };
  },

  /** 封存或解除封存單份功課（封存後會自動停用學生 Code 與查簿連結） */
  async setLessonArchived(lessonId: string, archived: boolean): Promise<void> {
    const sb = requireSupabase();
    const { error } = await sb
      .from('lessons')
      .update({ archived })
      .eq('id', lessonId);
    if (error) throw new Error(`${archived ? '封存' : '解除封存'}功課失敗：${error.message}`);
    workspaceBundleCache.delete(lessonId);
  },

  /** 9¾ 月台批量更新多份功課的查簿開放狀態、密碼、過期日與下載權限 */
  async batchUpdateInspectionSettings(
    lessonIds: string[],
    patch: LessonInspectionSettingsPatch,
  ): Promise<void> {
    if (lessonIds.length === 0) return;
    const sb = requireSupabase();
    const payload: Record<string, unknown> = {
      inspect_enabled: patch.inspectEnabled,
    };
    if (patch.inspectPasscode !== undefined) {
      payload.inspect_passcode = patch.inspectPasscode?.trim() || null;
    }
    if (patch.inspectExpiresAt !== undefined) {
      payload.inspect_expires_at = patch.inspectExpiresAt || null;
    }
    if (patch.inspectAllowDownload !== undefined) {
      payload.inspect_allow_download = patch.inspectAllowDownload;
    }

    const { error } = await sb
      .from('lessons')
      .update(payload)
      .in('id', lessonIds);

    if (error) {
      if (error.code === '42703' || error.message.includes('inspect_')) {
        throw new Error(
          '請先於 Supabase SQL Editor 執行一次最新的 supabase/class_inspection_rpc.sql，以啟用查簿安全鎖欄位。',
        );
      }
      throw new Error(`更新查簿權限失敗：${error.message}`);
    }
    for (const id of lessonIds) {
      workspaceBundleCache.delete(id);
    }
  },

  /** 老師首頁批量切換功課階段：做功課（open）／已截止（locked）／已批改（graded）／做改正（correction） */
  async batchUpdateLessonStage(lessonIds: string[], stage: LessonStudentStage): Promise<void> {
    if (lessonIds.length === 0) return;
    const sb = requireSupabase();
    const submission_locked = stage !== 'open';
    const grading_published = stage === 'graded' || stage === 'correction';
    const correction_enabled = stage === 'correction';
    const { error } = await sb
      .from('lessons')
      .update({ submission_locked, grading_published, correction_enabled })
      .in('id', lessonIds);
    if (error) {
      if (
        error.code === '42703' ||
        error.message.includes('submission_locked') ||
        error.message.includes('grading_published') ||
        error.message.includes('correction_enabled')
      ) {
        throw new Error(
          '請先於 Supabase SQL Editor 執行一次最新的 supabase/student_portal_and_corrections.sql，以啟用「已截止／已批改／做改正」狀態。',
        );
      }
      throw new Error(`更新功課狀態失敗：${error.message}`);
    }
    for (const id of lessonIds) {
      workspaceBundleCache.delete(id);
    }
  },

  async suggestUniqueWorkCode(prefix = 'CHI'): Promise<string> {
    const sb = requireSupabase();
    const { data } = await sb.from('lessons').select('work_code');
    const used = new Set(((data ?? []) as Array<{ work_code: string }>).map((r) => r.work_code));
    for (let i = 0; i < 30; i++) {
      const candidate = generateWorkCode(prefix);
      if (!used.has(candidate)) return candidate;
    }
    return `${prefix}-${Date.now().toString().slice(-4)}`;
  },

  async createLesson(params: {
    title: string;
    workCode: string;
    mode?: LessonMode;
  }): Promise<Lesson> {
    const sb = requireSupabase();
    const teacherId = await getSignedInTeacherId();
    const title = params.title.trim();
    if (!title) throw new Error('請輸入功課名稱。');
    const workCode = normalizeWorkCode(params.workCode);
    if (!workCode) throw new Error('請輸入有效的 Work Code（例如 CHI-842）。');

    const { data, error } = await sb
      .from('lessons')
      .insert({
        teacher_id: teacherId,
        work_code: workCode,
        title,
        mode: params.mode ?? 'live',
      })
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error(`Work Code「${workCode}」已被使用，請改用其他代碼。`);
      }
      throw new Error(`建立功課失敗：${error.message}`);
    }
    return mapLesson(data as LessonRow);
  },

  async updateLesson(
    lessonId: string,
    patch: { title?: string; workCode?: string },
  ): Promise<Lesson> {
    const sb = requireSupabase();
    const updatePayload: Record<string, unknown> = {};
    if (patch.title !== undefined) {
      const cleanTitle = patch.title.trim();
      if (!cleanTitle) throw new Error('功課名稱不可為空白。');
      updatePayload.title = cleanTitle;
    }
    if (patch.workCode !== undefined) {
      const code = normalizeWorkCode(patch.workCode);
      if (!code) throw new Error('請輸入有效的 Work Code。');
      updatePayload.work_code = code;
    }

    const { data, error } = await sb
      .from('lessons')
      .update(updatePayload)
      .eq('id', lessonId)
      .select('*')
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error(`Work Code「${patch.workCode}」已被使用，請改用其他代碼。`);
      }
      throw new Error(`更新功課失敗：${error.message}`);
    }
    return mapLesson(data as LessonRow);
  },

  async duplicateLesson(lessonId: string): Promise<Lesson> {
    const sb = requireSupabase();
    const bundle = await this.getLessonWorkspace(lessonId);
    if (!bundle) throw new Error('找不到要複製的功課。');

    const newCode = await this.suggestUniqueWorkCode(
      bundle.lesson.workCode.split('-')[0] || 'CHI',
    );
    const created = await this.createLesson({
      title: `${bundle.lesson.title}（副本）`,
      workCode: newCode,
    });

    await sb
      .from('lessons')
      .update({
        custom_comments: bundle.lesson.customComments ?? [],
        custom_score_stamps: bundle.lesson.customScoreStamps ?? [],
        custom_bookmark_tags: bundle.lesson.customBookmarkTags ?? [],
        scheme_bank: bundle.lesson.schemeBank ?? [],
      })
      .eq('id', created.id);

    for (const doc of bundle.documents) {
      const { data: newDoc } = await sb
        .from('documents')
        .insert({
          lesson_id: created.id,
          title: doc.title,
          sort_order: doc.sortOrder,
        })
        .select('*')
        .single();
      if (!newDoc) continue;

      const docPages = bundle.pages.filter((p) => p.documentId === doc.id);
      for (const page of docPages) {
        const { data: newPage } = await sb
          .from('pages')
          .insert({
            document_id: (newDoc as DocumentRow).id,
            lesson_id: created.id,
            sort_order: page.sortOrder,
            base_image_url: page.baseImageUrl,
            width: page.width,
            height: page.height,
            master_strokes: page.masterStrokes,
            master_texts: page.masterTexts,
          })
          .select('*')
          .single();
        if (!newPage) continue;

        const pageZones = bundle.zones.filter((z) => z.pageId === page.id);
        if (pageZones.length > 0) {
          await sb.from('answer_zones').insert(
            pageZones.map((z) => ({
              page_id: (newPage as PageRow).id,
              label: z.label,
              max_score: z.maxScore,
              x: z.x,
              y: z.y,
              w: z.w,
              h: z.h,
              sort_order: z.sortOrder,
              marking_scheme: z.markingScheme ?? null,
            })),
          );
        }
      }
    }

    return created;
  },

  async deleteLesson(lessonId: string): Promise<void> {
    const sb = requireSupabase();

    // 刪除前先收集此功課所有在 Cloudflare R2 上的檔案 Key（底圖、PDF、語音、圖片貼紙），刪完後自動同步清理以保護 10GB 免費額度
    const r2KeysToDelete: string[] = [];
    try {
      const [docsRes, stuRes] = await Promise.all([
        sb.from('documents').select('id').eq('lesson_id', lessonId),
        sb.from('student_docs').select('id').eq('lesson_id', lessonId),
      ]);
      const docIds = ((docsRes.data ?? []) as Array<{ id: string }>).map((d) => d.id);
      const stuIds = ((stuRes.data ?? []) as Array<{ id: string }>).map((s) => s.id);

      if (docIds.length > 0) {
        const { data: pagesData } = await sb
          .from('pages')
          .select('base_image_url')
          .in('document_id', docIds);
        for (const p of (pagesData ?? []) as Array<{ base_image_url?: string | null }>) {
          const k = extractR2KeyFromUrl(p.base_image_url);
          if (k) r2KeysToDelete.push(k);
        }
      }
      if (stuIds.length > 0) {
        const { data: spdData } = await sb
          .from('student_page_data')
          .select('custom_base_image_url, stickers')
          .in('student_doc_id', stuIds);
        for (const pd of (spdData ?? []) as Array<{
          custom_base_image_url?: string | null;
          stickers?: Array<{ audioUrl?: string; imageUrl?: string }> | null;
        }>) {
          const k = extractR2KeyFromUrl(pd.custom_base_image_url);
          if (k) r2KeysToDelete.push(k);
          if (Array.isArray(pd.stickers)) {
            for (const st of pd.stickers) {
              const ak = extractR2KeyFromUrl(st?.audioUrl);
              if (ak) r2KeysToDelete.push(ak);
              const ik = extractR2KeyFromUrl(st?.imageUrl);
              if (ik) r2KeysToDelete.push(ik);
            }
          }
        }
      }
    } catch {
      // 收集 R2 key 失敗絕不阻斷功課刪除
    }

    const { error } = await sb.from('lessons').delete().eq('id', lessonId);
    if (error) throw new Error(`刪除功課失敗：${error.message}`);

    if (r2KeysToDelete.length > 0) {
      void deleteR2Keys(r2KeysToDelete);
    }
  },

  async addCustomComment(lessonId: string, rawText: string): Promise<CustomCommentSticker[]> {
    const sb = requireSupabase();
    const text = rawText.trim();
    const { data } = await sb
      .from('lessons')
      .select('custom_comments')
      .eq('id', lessonId)
      .single();
    const current = Array.isArray(data?.custom_comments)
      ? (data.custom_comments as CustomCommentSticker[])
      : [];
    if (!text || current.some((c) => c.text === text)) return current;
    const next = [...current, { id: `cmt_${Date.now()}`, text, createdAt: Date.now() }];
    await sb.from('lessons').update({ custom_comments: next }).eq('id', lessonId);
    return next;
  },

  async removeCustomComment(lessonId: string, commentId: string): Promise<CustomCommentSticker[]> {
    const sb = requireSupabase();
    const { data } = await sb
      .from('lessons')
      .select('custom_comments')
      .eq('id', lessonId)
      .single();
    const current = Array.isArray(data?.custom_comments)
      ? (data.custom_comments as CustomCommentSticker[])
      : [];
    const next = current.filter((c) => c.id !== commentId);
    await sb.from('lessons').update({ custom_comments: next }).eq('id', lessonId);
    return next;
  },

  async addCustomScoreStamp(
    lessonId: string,
    rawLabel: string,
    points: number,
  ): Promise<CustomScoreSticker[]> {
    const sb = requireSupabase();
    const label = rawLabel.trim();
    const { data } = await sb
      .from('lessons')
      .select('custom_score_stamps')
      .eq('id', lessonId)
      .single();
    const current = Array.isArray(data?.custom_score_stamps)
      ? (data.custom_score_stamps as CustomScoreSticker[])
      : [];
    if (!label || current.some((s) => s.label === label)) return current;
    const next = [...current, { id: `cscr_${Date.now()}`, label, points, createdAt: Date.now() }];
    await sb.from('lessons').update({ custom_score_stamps: next }).eq('id', lessonId);
    return next;
  },

  async removeCustomScoreStamp(lessonId: string, stampId: string): Promise<CustomScoreSticker[]> {
    const sb = requireSupabase();
    const { data } = await sb
      .from('lessons')
      .select('custom_score_stamps')
      .eq('id', lessonId)
      .single();
    const current = Array.isArray(data?.custom_score_stamps)
      ? (data.custom_score_stamps as CustomScoreSticker[])
      : [];
    const next = current.filter((s) => s.id !== stampId);
    await sb.from('lessons').update({ custom_score_stamps: next }).eq('id', lessonId);
    return next;
  },

  async addCustomBookmarkTag(lessonId: string, rawLabel: string): Promise<CustomBookmarkTag[]> {
    const sb = requireSupabase();
    const label = rawLabel.trim();
    const { data } = await sb
      .from('lessons')
      .select('custom_bookmark_tags')
      .eq('id', lessonId)
      .single();
    const current = Array.isArray(data?.custom_bookmark_tags)
      ? (data.custom_bookmark_tags as CustomBookmarkTag[])
      : [];
    if (!label || current.some((t) => t.label === label)) return current;
    const next = [...current, { id: `ctag_${Date.now()}`, label, createdAt: Date.now() }];
    await sb.from('lessons').update({ custom_bookmark_tags: next }).eq('id', lessonId);
    return next;
  },

  async removeCustomBookmarkTag(lessonId: string, tagId: string): Promise<CustomBookmarkTag[]> {
    const sb = requireSupabase();
    const { data } = await sb
      .from('lessons')
      .select('custom_bookmark_tags')
      .eq('id', lessonId)
      .single();
    const current = Array.isArray(data?.custom_bookmark_tags)
      ? (data.custom_bookmark_tags as CustomBookmarkTag[])
      : [];
    const next = current.filter((t) => t.id !== tagId);
    await sb.from('lessons').update({ custom_bookmark_tags: next }).eq('id', lessonId);
    return next;
  },

  async saveSchemeBank(lessonId: string, bank: SchemeBankItem[]): Promise<SchemeBankItem[]> {
    const sb = requireSupabase();
    const next = bank.map((item) => ({ ...item }));
    await sb.from('lessons').update({ scheme_bank: next }).eq('id', lessonId);
    return next;
  },

  async saveScoringConfig(
    lessonId: string,
    config: LessonScoringConfig,
  ): Promise<LessonScoringConfig> {
    const sb = requireSupabase();
    const { error } = await sb
      .from('lessons')
      .update({ scoring_config: config })
      .eq('id', lessonId);
    if (error) {
      // 若老師尚未於 Supabase 執行 scoring_config_column.sql，保持靜默降級至本機快取，不阻斷備課或批改
      console.warn('[Alula] 雲端同步 scoring_config 失敗（請確認已執行 scoring_config_column.sql）：', error.message);
    }
    return config;
  },
};

// ---------------------------------------------------------------------------
// Cloud Document Repo
// ---------------------------------------------------------------------------

export const cloudDocumentRepo = {
  async addDocument(
    lessonId: string,
    title: string,
    images: LoadedPageImage[],
  ): Promise<LessonDocument> {
    const sb = requireSupabase();
    const { data: existingDocs } = await sb
      .from('documents')
      .select('id')
      .eq('lesson_id', lessonId);

    const sortOrder = (existingDocs ?? []).length;
    const { data: docRow, error: docErr } = await sb
      .from('documents')
      .insert({
        lesson_id: lessonId,
        title: title.trim() || `文件 ${sortOrder + 1}`,
        sort_order: sortOrder,
      })
      .select('*')
      .single();

    if (docErr || !docRow) {
      throw new Error(`新增文件失敗：${docErr?.message ?? '未知錯誤'}`);
    }
    const doc = mapDocument(docRow as DocumentRow);

    const uploadedUrls = await Promise.all(
      images.map((img, idx) =>
        uploadPageDataUrlToStorage(lessonId, `${doc.id}_p${idx}_${Date.now()}`, img.dataUrl),
      ),
    );

    if (uploadedUrls.length > 0) {
      const { error: pageErr } = await sb.from('pages').insert(
        images.map((img, idx) => ({
          document_id: doc.id,
          lesson_id: lessonId,
          sort_order: idx,
          base_image_url: uploadedUrls[idx],
          width: img.width,
          height: img.height,
        })),
      );
      if (pageErr) throw new Error(`儲存頁面失敗：${pageErr.message}`);
    }

    await sb
      .from('lessons')
      .update({ updated_at: new Date().toISOString() })
      .eq('id', lessonId);
    return doc;
  },

  async renameDocument(documentId: string, newTitle: string): Promise<void> {
    const clean = newTitle.trim();
    if (!clean) throw new Error('文件名稱不可為空白。');
    const sb = requireSupabase();
    await sb.from('documents').update({ title: clean }).eq('id', documentId);
  },

  async deleteDocument(documentId: string): Promise<void> {
    const sb = requireSupabase();
    const { data: target } = await sb
      .from('documents')
      .select('lesson_id')
      .eq('id', documentId)
      .single();
    await sb.from('documents').delete().eq('id', documentId);
    if (target?.lesson_id) {
      const { data: rest } = await sb
        .from('documents')
        .select('id')
        .eq('lesson_id', target.lesson_id)
        .order('sort_order');
      if (rest) {
        await Promise.all(
          rest.map((d, idx) => sb.from('documents').update({ sort_order: idx }).eq('id', d.id)),
        );
      }
    }
  },

  async reorderDocuments(orderedDocIds: string[]): Promise<void> {
    if (orderedDocIds.length === 0) return;
    const sb = requireSupabase();
    await Promise.all(
      orderedDocIds.map((id, idx) => sb.from('documents').update({ sort_order: idx }).eq('id', id)),
    );
  },

  async appendPages(documentId: string, images: LoadedPageImage[]): Promise<Page[]> {
    const sb = requireSupabase();
    const { data: doc } = await sb
      .from('documents')
      .select('lesson_id')
      .eq('id', documentId)
      .single();
    if (!doc?.lesson_id) throw new Error('找不到目標文件。');

    const { data: existingPages } = await sb
      .from('pages')
      .select('id')
      .eq('document_id', documentId);
    const startIdx = (existingPages ?? []).length;

    const uploadedUrls = await Promise.all(
      images.map((img, idx) => {
        const isExtSlot = img.sourceName?.startsWith('alula_ext_');
        const keyPrefix = isExtSlot
          ? `${documentId}_alula_ext_p${startIdx + idx}_${Date.now()}`
          : `${documentId}_p${startIdx + idx}_${Date.now()}`;
        return uploadPageDataUrlToStorage(doc.lesson_id as string, keyPrefix, img.dataUrl);
      }),
    );

    const { data: created, error } = await sb
      .from('pages')
      .insert(
        images.map((img, idx) => ({
          document_id: documentId,
          lesson_id: doc.lesson_id as string,
          sort_order: startIdx + idx,
          base_image_url: uploadedUrls[idx],
          width: img.width,
          height: img.height,
        })),
      )
      .select('*');

    if (error) throw new Error(`新增頁面失敗：${error.message}`);
    return ((created ?? []) as PageRow[]).map(mapPage);
  },

  async movePageOrder(pageId: string, delta: -1 | 1): Promise<void> {
    const sb = requireSupabase();
    const { data: target } = await sb
      .from('pages')
      .select('id, document_id')
      .eq('id', pageId)
      .single();
    if (!target) return;

    const { data: siblings } = await sb
      .from('pages')
      .select('id, sort_order')
      .eq('document_id', target.document_id)
      .order('sort_order');
    if (!siblings) return;

    const idx = siblings.findIndex((p) => p.id === pageId);
    const swapIdx = idx + delta;
    if (idx < 0 || swapIdx < 0 || swapIdx >= siblings.length) return;

    const list = [...siblings];
    const [moved] = list.splice(idx, 1);
    list.splice(swapIdx, 0, moved);

    await Promise.all(
      list.map((p, i) => sb.from('pages').update({ sort_order: i }).eq('id', p.id)),
    );
  },

  async deletePage(pageId: string): Promise<void> {
    const sb = requireSupabase();
    const { data: target } = await sb
      .from('pages')
      .select('document_id')
      .eq('id', pageId)
      .single();
    await sb.from('pages').delete().eq('id', pageId);
    if (target?.document_id) {
      const { data: rest } = await sb
        .from('pages')
        .select('id')
        .eq('document_id', target.document_id)
        .order('sort_order');
      if (rest) {
        await Promise.all(
          rest.map((p, i) => sb.from('pages').update({ sort_order: i }).eq('id', p.id)),
        );
      }
    }
  },

  async saveMasterLayer(pageId: string, strokes: Stroke[], texts: TextBox[]): Promise<void> {
    const sb = requireSupabase();
    await sb
      .from('pages')
      .update({
        master_strokes: strokes,
        master_texts: texts,
      })
      .eq('id', pageId);
  },
};

// ---------------------------------------------------------------------------
// Cloud Zone Repo
// ---------------------------------------------------------------------------

export const cloudZoneRepo = {
  async createZone(params: {
    pageId: string;
    documentId: string;
    rect: NormalizedRect;
    label?: string;
    maxScore?: number;
    markingScheme?: MarkingScheme | null;
  }): Promise<AnswerZone> {
    const sb = requireSupabase();
    const { data: pageRow } = await sb
      .from('pages')
      .select('lesson_id')
      .eq('id', params.pageId)
      .single();

    let lessonPageIds: string[] = [params.pageId];
    if (pageRow?.lesson_id) {
      const { data: pages } = await sb
        .from('pages')
        .select('id')
        .eq('lesson_id', pageRow.lesson_id);
      if (pages && pages.length > 0) {
        lessonPageIds = pages.map((p) => p.id as string);
      }
    }

    const { data: existingZones } = await sb
      .from('answer_zones')
      .select('label')
      .in('page_id', lessonPageIds);
    const usedKeys = new Set(
      ((existingZones ?? []) as Array<{ label: string }>).map((z) =>
        normalizeZoneLabelKey(z.label),
      ),
    );

    const pickUniqueLabel = (preferred?: string): string => {
      const cleaned = preferred?.trim();
      if (cleaned && !usedKeys.has(normalizeZoneLabelKey(cleaned))) {
        return cleaned;
      }
      let num = (existingZones?.length ?? 0) + 1;
      while (usedKeys.has(`Q${num}`)) num += 1;
      return `Q${num}`;
    };

    const { data, error } = await sb
      .from('answer_zones')
      .insert({
        page_id: params.pageId,
        label: pickUniqueLabel(params.label),
        max_score: params.maxScore ?? 0,
        x: params.rect.x,
        y: params.rect.y,
        w: params.rect.w,
        h: params.rect.h,
        sort_order: existingZones?.length ?? 0,
        marking_scheme: params.markingScheme ?? null,
      })
      .select('*')
      .single();

    if (error || !data) throw new Error(`建立答題區失敗：${error?.message ?? '未知錯誤'}`);
    return mapZone(data as ZoneRow, new Map([[params.pageId, params.documentId]]));
  },

  async restoreZone(zone: AnswerZone): Promise<void> {
    const sb = requireSupabase();
    await sb.from('answer_zones').upsert({
      id: zone.id,
      page_id: zone.pageId,
      label: zone.label,
      max_score: zone.maxScore,
      x: zone.x,
      y: zone.y,
      w: zone.w,
      h: zone.h,
      sort_order: zone.sortOrder,
      marking_scheme: zone.markingScheme ?? null,
    });
  },

  async updateZone(
    zoneId: string,
    patch: Partial<Pick<AnswerZone, 'label' | 'maxScore' | 'x' | 'y' | 'w' | 'h' | 'markingScheme'>>,
  ): Promise<AnswerZone | null> {
    const sb = requireSupabase();
    const updatePayload: Record<string, unknown> = {};
    if (patch.label !== undefined) updatePayload.label = patch.label;
    if (patch.maxScore !== undefined) updatePayload.max_score = patch.maxScore;
    if (patch.x !== undefined) updatePayload.x = patch.x;
    if (patch.y !== undefined) updatePayload.y = patch.y;
    if (patch.w !== undefined) updatePayload.w = patch.w;
    if (patch.h !== undefined) updatePayload.h = patch.h;
    if (patch.markingScheme !== undefined) updatePayload.marking_scheme = patch.markingScheme;

    const { data, error } = await sb
      .from('answer_zones')
      .update(updatePayload)
      .eq('id', zoneId)
      .select('*')
      .single();
    if (error || !data) return null;
    return mapZone(data as ZoneRow);
  },

  async deleteZone(zoneId: string): Promise<void> {
    const sb = requireSupabase();
    await sb.from('answer_zones').delete().eq('id', zoneId);
  },

  async reorderZones(orderedZoneIds: readonly string[]): Promise<void> {
    if (orderedZoneIds.length === 0) return;
    const sb = requireSupabase();
    await Promise.all(
      orderedZoneIds.map((id, idx) =>
        sb.from('answer_zones').update({ sort_order: idx }).eq('id', id),
      ),
    );
  },

  async batchApplyMarkingSchemes(
    lessonId: string,
    entries: readonly ParsedSchemeEntry[],
  ): Promise<{ updatedCount: number; unmatchedLabels: string[] }> {
    const sb = requireSupabase();
    const { data: pages } = await sb.from('pages').select('id').eq('lesson_id', lessonId);
    const pageIds = ((pages ?? []) as Array<{ id: string }>).map((p) => p.id);
    if (pageIds.length === 0) {
      return { updatedCount: 0, unmatchedLabels: entries.map((e) => e.label) };
    }

    const { data: zonesData } = await sb
      .from('answer_zones')
      .select('*')
      .in('page_id', pageIds);
    const zones = (zonesData ?? []) as ZoneRow[];
    const zoneByKey = new Map(zones.map((z) => [normalizeZoneLabelKey(z.label), z]));

    let updatedCount = 0;
    const unmatchedLabels: string[] = [];

    for (const entry of entries) {
      const target = zoneByKey.get(normalizeZoneLabelKey(entry.label));
      if (!target) {
        unmatchedLabels.push(entry.label);
        continue;
      }
      const patch: Record<string, unknown> = { marking_scheme: entry.scheme };
      if (entry.maxScore !== undefined) patch.max_score = entry.maxScore;
      await sb.from('answer_zones').update(patch).eq('id', target.id);
      updatedCount += 1;
    }

    return { updatedCount, unmatchedLabels };
  },
};

// ---------------------------------------------------------------------------
// Cloud Student Repo
// ---------------------------------------------------------------------------

export const cloudStudentRepo = {
  async saveStudentLayer(params: {
    studentDocId: string;
    pageId: string;
    studentStrokes: Stroke[];
    studentTexts: TextBox[];
  }): Promise<void> {
    const sb = requireSupabase();
    // 不回傳整行 JSONB（省去 .select('*') 讀取與下行流量，大幅減低 Supabase Disk IO）
    const { error } = await sb
      .from('student_page_data')
      .upsert(
        {
          student_doc_id: params.studentDocId,
          page_id: params.pageId,
          student_strokes: params.studentStrokes,
          student_texts: params.studentTexts,
        },
        { onConflict: 'student_doc_id,page_id' },
      );

    if (error) {
      throw new Error(`儲存學生作答失敗：${error.message}`);
    }
  },

  async saveFeedbackLayer(params: {
    studentDocId: string;
    pageId: string;
    feedbackStrokes: Stroke[];
    feedbackTexts: TextBox[];
    stickers: StickerItem[];
  }): Promise<void> {
    const sb = requireSupabase();
    // 不回傳整行 JSONB（省去 .select('*') 讀取與下行流量，大幅減低 Supabase Disk IO）
    const { error } = await sb
      .from('student_page_data')
      .upsert(
        {
          student_doc_id: params.studentDocId,
          page_id: params.pageId,
          feedback_strokes: params.feedbackStrokes,
          feedback_texts: params.feedbackTexts,
          stickers: params.stickers,
        },
        { onConflict: 'student_doc_id,page_id' },
      );

    if (error) {
      throw new Error(`儲存批改層失敗：${error.message}`);
    }
  },

  async saveStudentPageBaseAndOffset(params: {
    lessonId: string;
    studentDocId: string;
    pageId: string;
    customBaseImageUrl?: string | null;
    pageOffsetX?: number;
    pageOffsetY?: number;
  }): Promise<StudentPageData> {
    const sb = requireSupabase();
    let resolvedUrl = params.customBaseImageUrl;
    if (resolvedUrl && resolvedUrl.startsWith('data:image/')) {
      const pageKey = `batch_${params.studentDocId}_${params.pageId}_${Date.now()}`;
      resolvedUrl = await uploadPageDataUrlToStorage(params.lessonId, pageKey, resolvedUrl);
    }

    const payload: Record<string, unknown> = {
      student_doc_id: params.studentDocId,
      page_id: params.pageId,
    };
    if (resolvedUrl !== undefined) payload.custom_base_image_url = resolvedUrl;
    if (params.pageOffsetX !== undefined) payload.page_offset_x = params.pageOffsetX;
    if (params.pageOffsetY !== undefined) payload.page_offset_y = params.pageOffsetY;

    const { data, error } = await sb
      .from('student_page_data')
      .upsert(payload, { onConflict: 'student_doc_id,page_id' })
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`儲存批次卷面底圖失敗：${error?.message ?? '未知錯誤'}`);
    }
    return mapStudentPageData(data as StudentPageDataRow);
  },

  /** 單一位學生一次並行上傳全部頁面底圖 + 單次資料庫批次 upsert（減少 3-6 倍網路來回） */
  async saveStudentPagesBatchBaseImages(params: {
    lessonId: string;
    studentDocId: string;
    entries: readonly { pageId: string; dataUrl: string }[];
  }): Promise<void> {
    if (params.entries.length === 0) return;
    const sb = requireSupabase();
    const ts = Date.now();

    const uploaded = await Promise.all(
      params.entries.map(async (entry, idx) => {
        const url = entry.dataUrl.startsWith('data:image/')
          ? await uploadPageDataUrlToStorage(
              params.lessonId,
              `batch_${params.studentDocId}_${entry.pageId}_${ts}_${idx}`,
              entry.dataUrl,
            )
          : entry.dataUrl;
        return {
          student_doc_id: params.studentDocId,
          page_id: entry.pageId,
          custom_base_image_url: url,
          page_offset_x: 0,
          page_offset_y: 0,
        };
      }),
    );

    const { error } = await sb
      .from('student_page_data')
      .upsert(uploaded, { onConflict: 'student_doc_id,page_id' });
    if (error) {
      throw new Error(`批次寫入學生卷面失敗：${error.message}`);
    }
  },

  async deleteStudentDoc(studentDocId: string): Promise<void> {
    const sb = requireSupabase();
    const { error } = await sb.from('student_docs').delete().eq('id', studentDocId);
    if (error) {
      throw new Error(`刪除學生答卷失敗：${error.message}`);
    }
  },

  async saveZoneNumericScore(params: {
    studentDocId: string;
    zoneId: string;
    numericScore: number | null;
  }): Promise<ScoreRecord> {
    const sb = requireSupabase();
    const { data, error } = await sb
      .from('student_zone_scores')
      .upsert(
        {
          student_doc_id: params.studentDocId,
          zone_id: params.zoneId,
          numeric_score: params.numericScore,
          status: 'confirmed',
        },
        { onConflict: 'student_doc_id,zone_id' },
      )
      .select('*')
      .single();

    if (error || !data) {
      throw new Error(`儲存分數失敗：${error?.message ?? '未知錯誤'}`);
    }
    return mapScoreRecord(data as ScoreRow);
  },

  async saveManualTotalScore(
    studentDocId: string,
    manualTotalScore: number | null,
  ): Promise<void> {
    const sb = requireSupabase();
    await sb
      .from('student_docs')
      .update({ manual_total_score: manualTotalScore })
      .eq('id', studentDocId);
  },

  async toggleStudentNeedHelp(studentDocId: string, needHelp: boolean): Promise<void> {
    const sb = requireSupabase();
    await sb.from('student_docs').update({ need_help: needHelp }).eq('id', studentDocId);
  },

  /** 清除單一學生在指定頁面的獨立掃描底圖／個人報告（不刪除學生本身與其他文件） */
  async clearStudentDocumentBaseImages(studentDocId: string, pageIds: string[]): Promise<void> {
    if (pageIds.length === 0) return;
    const sb = requireSupabase();
    const { error } = await sb
      .from('student_page_data')
      .update({ custom_base_image_url: null })
      .eq('student_doc_id', studentDocId)
      .in('page_id', pageIds);
    if (error) {
      throw new Error(`清除學生該份文件失敗：${error.message}`);
    }
  },

  /** 移除單一學生的個人筆記頁／多餘擴充頁（清除底圖與該頁圖層，不影響其他同學） */
  async clearStudentNotePage(studentDocId: string, pageId: string): Promise<void> {
    const sb = requireSupabase();
    const { error } = await sb
      .from('student_page_data')
      .update({
        custom_base_image_url: null,
        student_strokes: [],
        student_texts: [],
        feedback_strokes: [],
        feedback_texts: [],
        stickers: [],
      })
      .eq('student_doc_id', studentDocId)
      .eq('page_id', pageId);
    if (error) {
      throw new Error(`移除筆記頁失敗：${error.message}`);
    }
  },

  /** 儲存學生獨立改正層（/c/ 或改正模式專用，絕不改動原卷作答或老師紅筆） */
  async saveStudentCorrectionLayer(params: {
    studentDocId: string;
    pageId: string;
    correctionStrokes: Stroke[];
    correctionTexts: TextBox[];
  }): Promise<void> {
    const sb = requireSupabase();
    const { error } = await sb.from('student_page_data').upsert(
      {
        student_doc_id: params.studentDocId,
        page_id: params.pageId,
        correction_strokes: params.correctionStrokes,
        correction_texts: params.correctionTexts,
      },
      { onConflict: 'student_doc_id,page_id' },
    );
    if (error) {
      if (error.code === '42703' || error.message.includes('correction_')) {
        throw new Error('請先於 Supabase SQL Editor 執行一次 student_portal_and_corrections.sql 以啟用改正層。');
      }
      throw new Error(`儲存改正層失敗：${error.message}`);
    }
  },

  /** 學生專屬門戶（/student）查詢該生所有未封存功課 */
  async listStudentPortalLessons(params: {
    email?: string | null;
    studentNo?: string | null;
    displayName?: string | null;
  }): Promise<StudentPortalLessonItem[]> {
    const sb = requireSupabase();
    const { data, error } = await sb.rpc('get_student_portal_lessons', {
      p_email: params.email?.trim() || null,
      p_student_no: params.studentNo?.trim() || null,
      p_display_name: params.displayName?.trim() || null,
    });
    if (error) {
      if (error.code === 'PGRST202' || error.message.includes('get_student_portal_lessons')) {
        throw new Error(
          '請先於 Supabase SQL Editor 執行一次 supabase/student_portal_and_corrections.sql，以啟用學生專屬門戶查詢。',
        );
      }
      throw new Error(`載入學生功課清單失敗：${error.message}`);
    }
    return Array.isArray(data) ? (data as StudentPortalLessonItem[]) : [];
  },
};

// ---------------------------------------------------------------------------
// Supabase Realtime 雙軌即時同步訂閱（Broadcast 毫秒級推送 + Postgres Changes 雙保險）
// ---------------------------------------------------------------------------

export type LessonRealtimeCallbacks = LessonRealtimeHandlers;

export function subscribeLessonRealtime(
  lessonId: string,
  callbacks: LessonRealtimeCallbacks,
): () => void {
  if (!isSupabaseConfigured()) return () => {};
  return createDualTrackLessonSubscription(lessonId, callbacks, {
    mapPage: (row) => mapPage(row as unknown as PageRow),
    mapStudentDoc: (row) => mapStudentDoc(row as unknown as StudentDocRow),
    mapStudentPageData: (row) => mapStudentPageData(row as unknown as StudentPageDataRow),
    mapScoreRecord: (row) => mapScoreRecord(row as unknown as ScoreRow),
  });
}
