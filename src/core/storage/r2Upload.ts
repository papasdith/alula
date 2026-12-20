/**
 * Alula × Cloudflare R2 瀏覽器直傳工具：
 * - 先向同網域 `/api/r2-presign` 驗證老師登入 JWT 並取得 5 分鐘單檔預簽名網址
 * - 若 Vercel 尚未設定 R2 環境變數（或於本機 Vite 開發伺服器執行），自動快取 `disabled` 並回傳 `null`，
 *   由呼叫端無縫回退至 Supabase Storage，確保零報錯、零中斷
 */

let r2AvailabilityCache: 'unknown' | 'enabled' | 'disabled' = 'unknown';

export async function tryUploadAssetToR2(params: {
  key: string;
  body: Blob | Uint8Array;
  contentType: string;
  accessToken: string | null | undefined;
}): Promise<string | null> {
  if (typeof window === 'undefined') return null;
  if (r2AvailabilityCache === 'disabled') return null;
  if (!params.accessToken) return null;

  try {
    const presignResp = await fetch('/api/r2-presign', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        key: params.key,
        contentType: params.contentType,
      }),
    });

    // 本機 `vite dev` 未掛載 Vercel Serverless Function 時會回傳 404，靜默回退 Supabase Storage
    if (presignResp.status === 404 || presignResp.status === 405) {
      r2AvailabilityCache = 'disabled';
      return null;
    }
    if (!presignResp.ok) {
      return null;
    }

    const data = (await presignResp.json()) as {
      ok?: boolean;
      enabled?: boolean;
      uploadUrl?: string;
      publicUrl?: string;
    };

    if (!data.ok || !data.enabled || !data.uploadUrl || !data.publicUrl) {
      if (data.enabled === false) {
        r2AvailabilityCache = 'disabled';
      }
      return null;
    }

    r2AvailabilityCache = 'enabled';
    const uploadBody: Blob =
      params.body instanceof Blob
        ? params.body
        : new Blob([new Uint8Array(params.body)], { type: params.contentType });

    const putResp = await fetch(data.uploadUrl, {
      method: 'PUT',
      headers: {
        'Content-Type': params.contentType,
      },
      body: uploadBody,
    });

    if (!putResp.ok) {
      console.warn(`[Alula] Cloudflare R2 直傳失敗（HTTP ${putResp.status}），自動回退 Supabase Storage`);
      return null;
    }

    return `${data.publicUrl}?v=${Date.now()}`;
  } catch (err) {
    console.warn('[Alula] Cloudflare R2 預簽名或上載異常，自動回退 Supabase Storage：', err);
    return null;
  }
}
