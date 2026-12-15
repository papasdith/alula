/**
 * Platform 9¾ 管理員進階儲存路由設定（純邏輯，零 React）：
 * - 僅供系統擁有者以主密碼（VITE_ADMIN_PASSCODE，未設定時預設 9340）解鎖進入
 * - 所有其他新老師帳號一律預設使用 Supabase，且嚴格按 userId 隔離，同機切換帳號絕不外洩設定
 */

import { getSupabaseClient, isSupabaseConfigured } from './storage/supabaseClient';

export type StorageProviderKind = 'supabase' | 'google_drive';

export interface AdminStorageConfig {
  defaultProvider: StorageProviderKind;
  schoolDriveScriptUrl: string;
  /** 逐份功課覆寫儲存目標（lessonId -> 'supabase' | 'google_drive'） */
  lessonOverrides: Record<string, StorageProviderKind>;
}

const STORAGE_CONFIG_KEY = 'alula_admin_storage_config_v1';
const STORAGE_OWNER_UID_KEY = 'alula_admin_storage_owner_uid_v1';

/** 取得系統管理員 9¾ 月台主密碼（由 Vercel 環境變數 VITE_ADMIN_PASSCODE 控制，預設 9340） */
export function getAdminMasterPasscode(): string {
  const envVal = (import.meta.env.VITE_ADMIN_PASSCODE as string | undefined)?.trim();
  return envVal && envVal.length > 0 ? envVal : '9340';
}

const DEFAULT_CONFIG: AdminStorageConfig = {
  defaultProvider: 'supabase',
  schoolDriveScriptUrl: '',
  lessonOverrides: {},
};

export function loadAdminStorageConfig(): AdminStorageConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return { ...DEFAULT_CONFIG, lessonOverrides: {} };
    const parsed = JSON.parse(raw) as Partial<AdminStorageConfig>;
    return {
      defaultProvider: parsed.defaultProvider === 'google_drive' ? 'google_drive' : 'supabase',
      schoolDriveScriptUrl:
        typeof parsed.schoolDriveScriptUrl === 'string' ? parsed.schoolDriveScriptUrl.trim() : '',
      lessonOverrides:
        parsed.lessonOverrides && typeof parsed.lessonOverrides === 'object'
          ? { ...parsed.lessonOverrides }
          : {},
    };
  } catch {
    return { ...DEFAULT_CONFIG, lessonOverrides: {} };
  }
}

let cloudSyncTimer: number | null = null;

function scheduleAdminStorageCloudSync(cfg: AdminStorageConfig): void {
  if (!isSupabaseConfigured()) return;
  const sb = getSupabaseClient();
  if (!sb) return;
  if (cloudSyncTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(cloudSyncTimer);
  }
  const run = () => {
    cloudSyncTimer = null;
    void sb.auth
      .updateUser({
        data: {
          alula_admin_storage_v1: {
            defaultProvider: cfg.defaultProvider,
            schoolDriveScriptUrl: cfg.schoolDriveScriptUrl,
            lessonOverrides: cfg.lessonOverrides,
          },
        },
      })
      .catch(() => {
        // 離線或未登入時靜默保留本機設定
      });
  };
  if (typeof window !== 'undefined') {
    cloudSyncTimer = window.setTimeout(run, 400);
  } else {
    run();
  }
}

export function saveAdminStorageConfig(cfg: AdminStorageConfig): void {
  try {
    window.localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // 忽略本機寫入限制
  }
  scheduleAdminStorageCloudSync(cfg);
}

/**
 * 從當前已登入老師的 Supabase 帳號 `user_metadata` 拉取 9¾ 月台設定：
 * - 嚴格按 `userId` 隔離：同一部電腦切換另一個老師帳號登入時，立即清空前一個帳號的本機快取並改用新帳號設定（新帳號預設 Supabase）。
 * - 同一個帳號換裝置（Mac ↔ iPad）則自動帶出已存設定，毋須重貼 `/exec`。
 */
export async function pullAdminStorageConfigFromCloud(): Promise<AdminStorageConfig> {
  const local = loadAdminStorageConfig();
  if (!isSupabaseConfigured()) return local;
  const sb = getSupabaseClient();
  if (!sb) return local;
  try {
    const { data } = await sb.auth.getUser();
    const uid = data.user?.id ?? '';
    if (!uid) return { ...DEFAULT_CONFIG, lessonOverrides: {} };

    const prevUid = window.localStorage.getItem(STORAGE_OWNER_UID_KEY) ?? '';
    const isDifferentAccount = Boolean(prevUid && prevUid !== uid);
    window.localStorage.setItem(STORAGE_OWNER_UID_KEY, uid);

    const remote = data.user?.user_metadata?.alula_admin_storage_v1 as
      | Partial<AdminStorageConfig>
      | undefined;

    if (!remote || typeof remote !== 'object') {
      // 若切換了另一個老師帳號（且新帳號未曾設定 9¾），嚴格重設為預設 Supabase，絕不繼承前一位老師的 Drive 網址！
      if (isDifferentAccount) {
        const clean: AdminStorageConfig = { ...DEFAULT_CONFIG, lessonOverrides: {} };
        window.localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(clean));
        return clean;
      }
      if (local.schoolDriveScriptUrl || Object.keys(local.lessonOverrides).length > 0) {
        scheduleAdminStorageCloudSync(local);
      }
      return local;
    }

    const baseLocal = isDifferentAccount ? { ...DEFAULT_CONFIG, lessonOverrides: {} } : local;
    const merged: AdminStorageConfig = {
      defaultProvider:
        remote.defaultProvider === 'google_drive' || remote.defaultProvider === 'supabase'
          ? remote.defaultProvider
          : baseLocal.defaultProvider,
      schoolDriveScriptUrl:
        typeof remote.schoolDriveScriptUrl === 'string' && remote.schoolDriveScriptUrl.trim()
          ? remote.schoolDriveScriptUrl.trim()
          : baseLocal.schoolDriveScriptUrl,
      lessonOverrides: {
        ...baseLocal.lessonOverrides,
        ...(remote.lessonOverrides && typeof remote.lessonOverrides === 'object'
          ? remote.lessonOverrides
          : {}),
      },
    };
    window.localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(merged));
    return merged;
  } catch {
    return local;
  }
}

export function resolveLessonStorageProvider(
  lessonId: string,
  cfg: AdminStorageConfig = loadAdminStorageConfig(),
): StorageProviderKind {
  const override = cfg.lessonOverrides[lessonId];
  if (override === 'google_drive' || override === 'supabase') return override;
  return cfg.defaultProvider;
}

export interface DriveUploadResult {
  fileId: string;
  viewUrl: string;
  directUrl: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * 清理 Apps Script 網址前後空白（保留完整網域路徑，避免網域部署腳本被誤改為 404）。
 */
export function normalizeAppsScriptUrl(raw: string): string {
  return raw.trim();
}

/**
 * 透過老師已部署之學校 Google Apps Script Web App 上載單一檔案至 Google Drive。
 * 使用 text/plain 以避免瀏覽器 CORS preflight 被 Apps Script 拒絕。
 */
export async function uploadFileToGoogleDriveScript(params: {
  scriptUrl: string;
  lessonFolder: string;
  subFolder?: 'pdfs' | 'audio' | 'html';
  fileName: string;
  mimeType: string;
  bytes: Uint8Array;
}): Promise<DriveUploadResult> {
  const url = normalizeAppsScriptUrl(params.scriptUrl);
  if (!url) throw new Error('尚未設定 Google Drive Apps Script 網址。');
  const resp = await fetch(url, {
    method: 'POST',
    redirect: 'follow',
    credentials: 'omit',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({
      lessonFolder: params.lessonFolder,
      subFolder: params.subFolder,
      fileName: params.fileName,
      mimeType: params.mimeType,
      base64: uint8ToBase64(params.bytes),
    }),
  });
  if (!resp.ok) {
    throw new Error(`Google Drive 歸檔服務回應異常（HTTP ${resp.status}）`);
  }
  const data = (await resp.json()) as {
    ok?: boolean;
    fileId?: string;
    viewUrl?: string;
    directUrl?: string;
    error?: string;
  };
  if (!data.ok || !data.viewUrl || !data.directUrl || !data.fileId) {
    throw new Error(data.error || 'Google Drive 歸檔回傳格式不正確');
  }
  return {
    fileId: data.fileId,
    viewUrl: data.viewUrl,
    directUrl: data.directUrl,
  };
}
