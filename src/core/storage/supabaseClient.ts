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

/** 檢查是否為已登入的正式老師帳號（排除學生匿名 Session） */
export function isTeacherUser(user: User | null | undefined): boolean {
  if (!user) return false;
  if (user.is_anonymous) return false;
  return Boolean(user.email);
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
