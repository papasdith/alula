import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

export interface R2ObjectSummary {
  key: string;
  size: number;
}

export interface R2StorageStats {
  enabled: boolean;
  bucket?: string;
  publicBase?: string;
  totalBytes: number;
  quotaBytes: number;
  usagePercent: number;
  objectCount: number;
  objects: R2ObjectSummary[];
}

/**
 * 從 R2 公開網址擷取物件 Key（自動移除 #page=N 與 query string）
 */
export function extractR2KeyFromUrl(url?: string | null): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed.startsWith('http://') && !trimmed.startsWith('https://')) return null;
  try {
    const parsed = new URL(trimmed);
    // 支援 Cloudflare R2 預設 pub-*.r2.dev 或自訂 R2 網域路徑
    if (!parsed.hostname.endsWith('.r2.dev') && !parsed.hostname.includes('r2.')) {
      return null;
    }
    const key = decodeURIComponent(parsed.pathname).replace(/^\/+/, '');
    if (!key || key.includes('..')) return null;
    return key;
  } catch {
    return null;
  }
}

async function getTeacherAccessToken(): Promise<string | null> {
  const sb = getSupabaseClient();
  if (!sb) return null;
  const { data } = await sb.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function fetchR2StorageStats(): Promise<R2StorageStats> {
  const token = await getTeacherAccessToken();
  if (!token) {
    return {
      enabled: false,
      totalBytes: 0,
      quotaBytes: 10 * 1024 * 1024 * 1024,
      usagePercent: 0,
      objectCount: 0,
      objects: [],
    };
  }
  const resp = await fetch('/api/r2-manage', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ action: 'stats' }),
  });
  if (!resp.ok) {
    const err = (await resp.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error || `讀取 R2 用量失敗 (${resp.status})`);
  }
  const payload = (await resp.json()) as Partial<R2StorageStats> & { ok?: boolean };
  if (!payload.enabled) {
    return {
      enabled: false,
      totalBytes: 0,
      quotaBytes: 10 * 1024 * 1024 * 1024,
      usagePercent: 0,
      objectCount: 0,
      objects: [],
    };
  }
  return {
    enabled: true,
    bucket: payload.bucket,
    publicBase: payload.publicBase,
    totalBytes: payload.totalBytes ?? 0,
    quotaBytes: payload.quotaBytes ?? 10 * 1024 * 1024 * 1024,
    usagePercent: payload.usagePercent ?? 0,
    objectCount: payload.objectCount ?? 0,
    objects: Array.isArray(payload.objects) ? payload.objects : [],
  };
}

export async function deleteR2Keys(keys: string[]): Promise<number> {
  const uniqueKeys = Array.from(new Set(keys.filter(Boolean)));
  if (uniqueKeys.length === 0) return 0;
  const token = await getTeacherAccessToken();
  if (!token) return 0;
  try {
    const resp = await fetch('/api/r2-manage', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ action: 'delete_keys', keys: uniqueKeys }),
    });
    if (!resp.ok) return 0;
    const data = (await resp.json()) as { deletedCount?: number };
    return data.deletedCount ?? 0;
  } catch {
    return 0;
  }
}

/**
 * 掃描 Supabase 內所有仍在使用的 R2 檔案 Key，讓 9¾ 月台能精準識別孤兒檔案（已刪功課或舊版 PDF 殘留）
 */
export async function collectActiveR2KeysFromSupabase(): Promise<Set<string>> {
  const active = new Set<string>();
  if (!isSupabaseConfigured()) return active;
  const sb = getSupabaseClient();
  if (!sb) return active;

  const [pagesRes, spdRes] = await Promise.all([
    sb.from('pages').select('base_image_url'),
    sb.from('student_page_data').select('custom_base_image_url, stickers'),
  ]);

  if (Array.isArray(pagesRes.data)) {
    for (const row of pagesRes.data as Array<{ base_image_url?: string | null }>) {
      const k = extractR2KeyFromUrl(row.base_image_url);
      if (k) active.add(k);
    }
  }

  if (Array.isArray(spdRes.data)) {
    for (const row of spdRes.data as Array<{
      custom_base_image_url?: string | null;
      stickers?: Array<{ audioUrl?: string; imageUrl?: string }> | null;
    }>) {
      const k = extractR2KeyFromUrl(row.custom_base_image_url);
      if (k) active.add(k);
      if (Array.isArray(row.stickers)) {
        for (const st of row.stickers) {
          const ak = extractR2KeyFromUrl(st?.audioUrl);
          if (ak) active.add(ak);
          const ik = extractR2KeyFromUrl(st?.imageUrl);
          if (ik) active.add(ik);
        }
      }
    }
  }

  return active;
}

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const gb = bytes / (1024 * 1024 * 1024);
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  const mb = bytes / (1024 * 1024);
  if (mb >= 0.1) return `${mb.toFixed(1)} MB`;
  const kb = bytes / 1024;
  return `${Math.max(1, Math.round(kb))} KB`;
}
