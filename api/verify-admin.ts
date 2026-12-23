import crypto from 'node:crypto';

/**
 * 🚉 9¾ 月台管理員密碼後端驗證端點（Vercel Serverless Function）
 *
 * 安全性設計：
 * 1. 優先讀取不帶 `VITE_` 前綴的伺服器專屬環境變數 `ADMIN_PASSCODE`（絕不會被打包進前端 JS）。
 * 2. 向下相容遷移期：若尚未設定 `ADMIN_PASSCODE`，會暫時退回 `VITE_ADMIN_PASSCODE`（建議儘快於 Vercel 改名並刪除 `VITE_ADMIN_PASSCODE`）；若兩者皆未設定則預設為 `9340`。
 * 3. 使用 `crypto.timingSafeEqual` 防計時攻擊比對，並要求已登入正式老師帳號（若已設定 Supabase）。
 */

interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
  end: () => void;
}

function timingSafeEquals(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hashB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

export default async function handler(req: VercelReq, res: VercelRes): Promise<void> {
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  let body: { passcode?: string } = {};
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body) : ((req.body ?? {}) as { passcode?: string });
  } catch {
    res.status(400).json({ ok: false, error: '無效的請求格式' });
    return;
  }

  const candidate = typeof body.passcode === 'string' ? body.passcode.trim() : '';
  if (!candidate) {
    res.status(400).json({ ok: false, error: '請輸入密碼' });
    return;
  }

  // 若已設定 Supabase，核驗發起請求者為已登入正式老師（排除未登入或匿名學生）
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const supabaseAnonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();

  if (supabaseUrl && supabaseAnonKey) {
    const authHeaderRaw = req.headers.authorization || req.headers.Authorization;
    const authHeader = Array.isArray(authHeaderRaw) ? authHeaderRaw[0] : authHeaderRaw;
    const accessToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!accessToken) {
      res.status(401).json({ ok: false, error: '請先登入老師帳號後再解鎖 9¾ 月台' });
      return;
    }

    try {
      const userResp = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
        headers: {
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${accessToken}`,
        },
      });
      if (!userResp.ok) {
        res.status(401).json({ ok: false, error: '老師登入憑證已過期，請重新整理後再試' });
        return;
      }
      const userData = (await userResp.json()) as {
        email?: string | null;
        is_anonymous?: boolean;
      };
      if (userData.is_anonymous || !userData.email) {
        res.status(403).json({ ok: false, error: '僅限正式老師帳號進入 9¾ 月台' });
        return;
      }
    } catch {
      res.status(502).json({ ok: false, error: '驗證老師身份時發生連線錯誤' });
      return;
    }
  }

  const serverPasscode = (process.env.ADMIN_PASSCODE || '').trim();
  const legacyPasscode = (process.env.VITE_ADMIN_PASSCODE || '').trim();
  const expected = serverPasscode || legacyPasscode || '9340';

  if (!timingSafeEquals(candidate, expected)) {
    res.status(403).json({ ok: false, error: '密碼不正確，請重試。' });
    return;
  }

  res.status(200).json({
    ok: true,
    usingServerSecret: Boolean(serverPasscode),
    usingLegacyEnv: !serverPasscode && Boolean(legacyPasscode),
    usingDefault: !serverPasscode && !legacyPasscode,
  });
}
