import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';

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
  const { error } = await sb.storage.from('lesson-pages').upload(path, bytes, {
    contentType: mime,
    upsert: true,
  });
  if (error) {
    throw new Error(`上載工作紙底圖至雲端失敗：${error.message}`);
  }

  const { data: pub } = sb.storage.from('lesson-pages').getPublicUrl(path);
  return pub.publicUrl;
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
  const ext = file.name.split('.').pop()?.toLowerCase() || 'pdf';
  const path = `${lessonId}/${fileKey}.${ext}`;
  const { error } = await sb.storage.from('lesson-pages').upload(path, file, {
    contentType: file.type || 'application/pdf',
    upsert: true,
  });
  if (error) {
    throw new Error(`直傳檔案至雲端失敗：${error.message}`);
  }
  const { data: pub } = sb.storage.from('lesson-pages').getPublicUrl(path);
  return pub.publicUrl;
}
