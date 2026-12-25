import crypto from 'node:crypto';

/**
 * Alula × Cloudflare R2 預簽名上載端點（Vercel Serverless Function，零外部套件依賴）
 *
 * 雙重安全鎖：
 * 1. 必須攜帶有效 Supabase 老師登入 JWT（拒絕未登入／匿名請求，防止陌生人濫用 R2 免費空間）
 * 2. 若已設定 VITE_TEACHER_EMAIL_ALLOWLIST，只允許白名單內老師取得上載簽名
 * 3. 若 Vercel 尚未設定 R2 環境變數，回傳 { enabled: false }，前端自動無縫沿用 Supabase Storage
 *
 * 所需 Vercel Environment Variables：
 * - R2_ACCOUNT_ID          （Cloudflare Account ID）
 * - R2_ACCESS_KEY_ID       （R2 API Token Access Key ID）
 * - R2_SECRET_ACCESS_KEY   （R2 API Token Secret Access Key）
 * - R2_BUCKET_NAME         （例如 alula-assets）
 * - R2_PUBLIC_URL          （例如 https://pub-xxxx.r2.dev 或自訂網域，結尾不加 /）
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

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeRfc3986(str: string): string {
  return encodeURIComponent(str).replace(
    /[!'()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

function sanitizeObjectKey(raw: string): string | null {
  const cleaned = raw.trim().replace(/^\/+/, '');
  if (!cleaned || cleaned.includes('..') || cleaned.length > 240) return null;
  if (!/^[a-zA-Z0-9/_\-.]+$/.test(cleaned)) return null;
  return cleaned;
}

/** 產生 AWS Signature V4 預簽名 PUT 網址（有效期 300 秒，僅限單一檔案與指定 Content-Type） */
function createR2PresignedPutUrl(params: {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  key: string;
  contentType: string;
  expiresSec?: number;
}): string {
  const {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    key,
    contentType,
    expiresSec = 300,
  } = params;

  const host = `${accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;

  const encodedPath = `/${encodeRfc3986(bucket)}/${key
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/')}`;

  const queryEntries: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expiresSec)],
    ['X-Amz-SignedHeaders', 'content-type;host'],
  ];
  queryEntries.sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = queryEntries
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
  const signedHeaders = 'content-type;host';
  const canonicalRequest = [
    'PUT',
    encodedPath,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  return `https://${host}${encodedPath}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

async function verifyAuthenticatedJwt(
  token: string,
  objectKey: string,
): Promise<{ ok: boolean; email?: string; reason?: string }> {
  const supabaseUrl = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').trim();
  const supabaseAnonKey = (
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!supabaseUrl || !supabaseAnonKey) {
    return { ok: false, reason: 'Supabase auth env missing on server' };
  }

  const resp = await fetch(`${supabaseUrl.replace(/\/+$/, '')}/auth/v1/user`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
      apikey: supabaseAnonKey,
    },
  });
  if (!resp.ok) {
    return { ok: false, reason: 'Invalid or expired session' };
  }
  const user = (await resp.json()) as { email?: string; is_anonymous?: boolean };
  if (user.is_anonymous || !user.email) {
    return { ok: false, reason: 'Anonymous users cannot upload to R2' };
  }

  // 若為學生自助交卷頁圖（位於 worksheets/ 路徑下），允許任何已通過學校 Google 登入的學生直傳 R2（免佔 Supabase 流量）
  const isStudentPageUpload = objectKey.startsWith('worksheets/') || objectKey.startsWith('pages/');
  const allowRaw = (process.env.VITE_TEACHER_EMAIL_ALLOWLIST || '').trim();
  if (allowRaw && !isStudentPageUpload) {
    const allowed = allowRaw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    if (allowed.length > 0 && !allowed.includes(user.email.toLowerCase())) {
      return { ok: false, reason: 'Email not in teacher allowlist' };
    }
  }
  return { ok: true, email: user.email };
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

  const accountId = (process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = (process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = (process.env.R2_BUCKET_NAME || '').trim();
  const publicBase = (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, '');

  // 若尚未於 Vercel 設定 R2 環境變數，明確回報 enabled: false，前端自動無縫回退 Supabase Storage
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket || !publicBase) {
    res.status(200).json({ ok: true, enabled: false });
    return;
  }

  const authHeader = String(req.headers.authorization || req.headers.Authorization || '');
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!bearerMatch?.[1]) {
    res.status(401).json({ ok: false, error: 'Missing Authorization Bearer token' });
    return;
  }

  let bodyObj: { key?: string; contentType?: string } = {};
  if (typeof req.body === 'string') {
    try {
      bodyObj = JSON.parse(req.body) as { key?: string; contentType?: string };
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    bodyObj = req.body as { key?: string; contentType?: string };
  }

  const safeKey = sanitizeObjectKey(String(bodyObj.key || ''));
  if (!safeKey) {
    res.status(400).json({ ok: false, error: 'Invalid object key' });
    return;
  }

  const authCheck = await verifyAuthenticatedJwt(bearerMatch[1].trim(), safeKey);
  if (!authCheck.ok) {
    res.status(403).json({ ok: false, error: authCheck.reason || 'Forbidden' });
    return;
  }

  const contentType =
    String(bodyObj.contentType || 'application/octet-stream')
      .trim()
      .toLowerCase() || 'application/octet-stream';

  const uploadUrl = createR2PresignedPutUrl({
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    key: safeKey,
    contentType,
    expiresSec: 300,
  });

  const publicUrl = `${publicBase}/${safeKey}`;
  res.status(200).json({
    ok: true,
    enabled: true,
    uploadUrl,
    publicUrl,
  });
}
