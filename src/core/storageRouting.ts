/**
 * Platform 9¾ 管理員進階儲存路由設定（純邏輯，零 React）：
 * - 支援老師逐份功課決定語音／歸檔存放在 Supabase（校外補習通用）或學校 Google Drive（無限空間）
 */

export type StorageProviderKind = 'supabase' | 'google_drive';

export interface AdminStorageConfig {
  defaultProvider: StorageProviderKind;
  schoolDriveScriptUrl: string;
  /** 逐份功課覆寫儲存目標（lessonId -> 'supabase' | 'google_drive'） */
  lessonOverrides: Record<string, StorageProviderKind>;
}

const STORAGE_CONFIG_KEY = 'alula_admin_storage_config_v1';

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

export function saveAdminStorageConfig(cfg: AdminStorageConfig): void {
  try {
    window.localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(cfg));
  } catch {
    // 忽略本機寫入限制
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
