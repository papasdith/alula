import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import {
  loadAdminStorageConfig,
  normalizeAppsScriptUrl,
  resolveLessonStorageProvider,
  uploadFileToGoogleDriveScript,
} from '../storageRouting';
import { tryUploadAssetToR2 } from './r2Upload';

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

let cachedClient: SupabaseClient | null = null;

/** 是否已設定 Supabase 雲端環境變數（未設定時自動回退至本機 IndexedDB 模式，確保離線開發零阻力） */
export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

export function requireSupabase(): SupabaseClient {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('尚未設定 Supabase 環境變數（VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY）。');
  }
  return client;
}

const TEACHER_ALLOWLIST_RAW =
  (import.meta.env.VITE_TEACHER_EMAIL_ALLOWLIST as string | undefined)?.trim() ?? '';

/** 檢查電郵是否符合可選之老師白名單（若未設定 VITE_TEACHER_EMAIL_ALLOWLIST 則容許所有正式註冊電郵） */
export function isTeacherEmailAllowed(email: string | null | undefined): boolean {
  if (!email) return false;
  if (!TEACHER_ALLOWLIST_RAW) return true;
  const clean = email.trim().toLowerCase();
  const rules = TEACHER_ALLOWLIST_RAW.split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (rules.length === 0) return true;
  return rules.some((rule) => (rule.startsWith('@') ? clean.endsWith(rule) : clean === rule));
}

/** 檢查是否為已登入的正式老師帳號（排除學生匿名 Session，並尊重老師電郵白名單） */
export function isTeacherUser(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.is_anonymous) return false;
  if (!user.email) return false;
  return isTeacherEmailAllowed(user.email);
}

export interface AccessWhitelists {
  teacherWhitelist: string[];
  studentWhitelist: string[];
}

/** 透過 Supabase RPC 核驗單一電郵是否符合 9¾ 月台設定的老師／學生白名單（未安裝 SQL 時自動放行不阻斷） */
export async function checkCloudEmailAccess(
  role: 'teacher' | 'student',
  email: string | null | undefined,
): Promise<boolean> {
  const clean = (email ?? '').trim().toLowerCase();
  if (!clean) return false;
  if (role === 'teacher' && !isTeacherEmailAllowed(clean)) return false;
  if (!isSupabaseConfigured()) return true;
  const sb = getSupabaseClient();
  if (!sb) return true;
  try {
    const { data, error } = await sb.rpc('check_email_access', {
      p_role: role,
      p_email: clean,
    });
    if (error) return true;
    return data !== false;
  } catch {
    return true;
  }
}

/** 讀取 9¾ 月台「老師＋學生電郵白名單」設定 */
export async function loadAccessWhitelists(): Promise<AccessWhitelists> {
  if (!isSupabaseConfigured()) {
    return { teacherWhitelist: [], studentWhitelist: [] };
  }
  const sb = getSupabaseClient();
  if (!sb) return { teacherWhitelist: [], studentWhitelist: [] };
  const { data, error } = await sb.rpc('get_access_whitelists');
  if (error || !data || typeof data !== 'object') {
    return { teacherWhitelist: [], studentWhitelist: [] };
  }
  const parsed = data as Partial<AccessWhitelists>;
  return {
    teacherWhitelist: Array.isArray(parsed.teacherWhitelist) ? parsed.teacherWhitelist : [],
    studentWhitelist: Array.isArray(parsed.studentWhitelist) ? parsed.studentWhitelist : [],
  };
}

/** 儲存 9¾ 月台「老師＋學生電郵白名單」設定至 Supabase */
export async function saveAccessWhitelists(
  next: AccessWhitelists,
): Promise<AccessWhitelists> {
  const sb = requireSupabase();
  const { data, error } = await sb.rpc('save_access_whitelists', {
    p_teacher_whitelist: next.teacherWhitelist,
    p_student_whitelist: next.studentWhitelist,
  });
  if (error) {
    if (error.code === 'PGRST202' || error.message.includes('save_access_whitelists')) {
      throw new Error(
        '請先於 Supabase SQL Editor 執行一次最新的 supabase/student_portal_and_corrections.sql，以啟用雲端白名單儲存。',
      );
    }
    throw new Error(`儲存白名單失敗：${error.message}`);
  }
  const parsed = (data ?? {}) as Partial<AccessWhitelists>;
  return {
    teacherWhitelist: Array.isArray(parsed.teacherWhitelist)
      ? parsed.teacherWhitelist
      : next.teacherWhitelist,
    studentWhitelist: Array.isArray(parsed.studentWhitelist)
      ? parsed.studentWhitelist
      : next.studentWhitelist,
  };
}

/** 呼叫 Supabase Google OAuth 一鍵登入（強制顯示選取帳號視窗，照顧學校共用 iPad） */
export async function signInWithGoogleOAuth(redirectTo?: string): Promise<void> {
  const sb = requireSupabase();
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: redirectTo || window.location.href,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });
  if (error) {
    throw new Error(
      error.message.includes('provider is not enabled')
        ? '尚未於 Supabase 後台 Authentication → Providers 開啟 Google 登入。'
        : `Google 登入失敗：${error.message}`,
    );
  }
}

/**
 * 確保學生端擁有有效 Supabase Auth Session：
 * 若尚未登入則自動呼叫 Anonymous Sign-In，讓學生無需建立帳號即可通過 RLS 存取自己份卷。
 */
export async function ensureStudentAnonSession(): Promise<string> {
  const sb = requireSupabase();
  const { data: sessionData } = await sb.auth.getSession();
  if (sessionData.session?.user?.id) {
    return sessionData.session.user.id;
  }
  const { data, error } = await sb.auth.signInAnonymously();
  if (error || !data.user?.id) {
    throw new Error(
      error?.message?.includes('Anonymous')
        ? '請先於 Supabase 後台 Authentication → Providers 開啟「Anonymous Sign-Ins」。'
        : `無法建立學生連線工作階段：${error?.message ?? '未知錯誤'}`,
    );
  }
  return data.user.id;
}

/** 將瀏覽器 data URL 底圖上傳至 Supabase Storage 並回傳公開連結 */
export async function uploadPageDataUrlToStorage(
  lessonId: string,
  pageKey: string,
  dataUrl: string,
): Promise<string> {
  if (!dataUrl.startsWith('data:')) {
    return dataUrl;
  }
  const sb = requireSupabase();
  const match = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return dataUrl;

  const mime = match[1] || 'image/jpeg';
  const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }

  const path = `${lessonId}/${pageKey}.${ext}`;

  // 若 Vercel 已設定 Cloudflare R2，優先直傳至 R2（10 GB 免費 ＋ 無限免費下載流量），否則無縫沿用 Supabase Storage
  const { data: sessData } = await sb.auth.getSession();
  const r2Url = await tryUploadAssetToR2({
    key: `lesson-pages/${path}`,
    body: bytes,
    contentType: mime,
    accessToken: sessData.session?.access_token,
  });
  if (r2Url) return r2Url;

  const { error } = await sb.storage.from('lesson-pages').upload(path, bytes, {
    contentType: mime,
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) {
    throw new Error(`上載工作紙底圖至雲端失敗：${error.message}`);
  }

  const { data: pub } = sb.storage.from('lesson-pages').getPublicUrl(path);
  return `${pub.publicUrl}?v=${Date.now()}`;
}

/**
 * 模式 B 極速直傳原始檔案（如學生整份 PDF）至 Supabase Storage 並回傳公開連結：
 * 跳過逐頁轉圖與 base64 編碼，30 份 11 頁大卷僅需 30 次上傳而非 330 次。
 */
export async function uploadRawFileToStorage(
  lessonId: string,
  fileKey: string,
  file: File,
): Promise<string> {
  const sb = requireSupabase();
  // Google Drive 匯出檔案常見無副檔名或含中文／斜線（如 `2627 上考卷二 26/2`），必須強制取安全副檔名避免觸發 Storage Invalid Key
  const mime = (file.type || '').toLowerCase();
  const rawDotExt = file.name.includes('.') ? file.name.split('.').pop()?.toLowerCase() ?? '' : '';
  const safeDotExt = /^[a-z0-9]{2,5}$/.test(rawDotExt) ? rawDotExt : '';
  const ext = mime.includes('pdf')
    ? 'pdf'
    : mime.includes('png')
      ? 'png'
      : mime.includes('webp')
        ? 'webp'
        : mime.includes('jpeg') || mime.includes('jpg')
          ? 'jpg'
          : safeDotExt || 'pdf';
  const safeFileKey = fileKey.replace(/[^a-zA-Z0-9_-]/g, '_');
  const path = `${lessonId}/${safeFileKey}.${ext}`;
  const contentType = file.type || (ext === 'pdf' ? 'application/pdf' : `image/${ext}`);

  // 若 Vercel 已設定 Cloudflare R2，優先直傳整份 PDF／掃描大圖至 R2（零 Supabase Egress）
  const { data: sessData } = await sb.auth.getSession();
  const r2Url = await tryUploadAssetToR2({
    key: `lesson-pages/${path}`,
    body: file,
    contentType,
    accessToken: sessData.session?.access_token,
  });
  if (r2Url) return r2Url;

  const { error } = await sb.storage.from('lesson-pages').upload(path, file, {
    contentType,
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) {
    throw new Error(`直傳檔案至雲端失敗：${error.message}`);
  }
  const { data: pub } = sb.storage.from('lesson-pages').getPublicUrl(path);
  return `${pub.publicUrl}?v=${Date.now()}`;
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('讀取錄音檔失敗'));
    reader.readAsDataURL(blob);
  });
}

/**
 * 上載老師語音氣泡評語（最長 5 分鐘原生壓縮音檔）至 Supabase Storage；
 * 若處於本機離線模式，或 Supabase `lesson-pages` bucket 尚未開放 `audio/*` MIME 類型，
 * 則自動優雅回退為壓縮 Data URL 儲存，確保即刻可錄可播不報錯。
 */
export async function uploadVoiceNoteToStorage(
  lessonId: string,
  noteKey: string,
  blob: Blob,
  ext: string,
): Promise<string> {
  const safeExt = ext.replace(/[^a-z0-9]/gi, '').toLowerCase() || 'webm';
  const contentType =
    blob.type || (safeExt === 'm4a' || safeExt === 'mp4' ? 'audio/mp4' : 'audio/webm');

  // 若老師於「9¾ 月台管理員模式」為此功課啟用了學校 Google Drive 路由，優先直傳至學校無限空間
  const adminCfg = loadAdminStorageConfig();
  if (
    adminCfg.schoolDriveScriptUrl &&
    resolveLessonStorageProvider(lessonId, adminCfg) === 'google_drive'
  ) {
    try {
      const buf = await blob.arrayBuffer();
      const uploaded = await uploadFileToGoogleDriveScript({
        scriptUrl: adminCfg.schoolDriveScriptUrl,
        lessonFolder: `Alula_${lessonId.slice(0, 8)}`,
        subFolder: 'audio',
        fileName: `voice-${noteKey}.${safeExt}`,
        mimeType: contentType,
        bytes: new Uint8Array(buf),
      });
      const cleanScript = normalizeAppsScriptUrl(adminCfg.schoolDriveScriptUrl);
      const sep = cleanScript.includes('?') ? '&' : '?';
      return `${cleanScript}${sep}action=audio&id=${encodeURIComponent(uploaded.fileId)}`;
    } catch (err) {
      console.warn('[Alula] Google Drive 語音上載失敗，自動回退至 Supabase／內嵌模式：', err);
    }
  }

  if (!isSupabaseConfigured()) {
    return await blobToDataUrl(blob);
  }
  const sb = requireSupabase();
  const path = `${lessonId}/voice-${noteKey}.${safeExt}`;

  // 若未啟用 9¾ 月台 Google Drive 路由，且 Vercel 已設定 Cloudflare R2，優先直傳語音至 R2
  const { data: sessData } = await sb.auth.getSession();
  const r2Url = await tryUploadAssetToR2({
    key: `lesson-pages/${path}`,
    body: blob,
    contentType,
    accessToken: sessData.session?.access_token,
  });
  if (r2Url) return r2Url;

  const { error } = await sb.storage.from('lesson-pages').upload(path, blob, {
    contentType,
    cacheControl: '31536000',
    upsert: true,
  });
  if (error) {
    // 若 Supabase bucket 限制了 allowed_mime_types（未加入 audio/*），自動無縫回退為內嵌音檔 Data URL
    if (/mime/i.test(error.message) || /not supported/i.test(error.message)) {
      return await blobToDataUrl(blob);
    }
    throw new Error(`上載語音評語至雲端失敗：${error.message}`);
  }
  const { data: pub } = sb.storage.from('lesson-pages').getPublicUrl(path);
  return pub.publicUrl;
}
