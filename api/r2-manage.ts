import crypto from 'node:crypto';

/**
 * Alula × Cloudflare R2 空間監控與自動清理端點（Vercel Serverless Function，零外部套件依賴）
 *
 * 功能：
 * - action: 'stats'       -> 掃描 R2 Bucket 內所有檔案總容量、檔案數及 Key 清單（供 9¾ 月台顯示 10GB 免費額度進度條與偵測孤兒檔案）
 * - action: 'delete_keys' -> 批量刪除指定 R2 物件（供刪除功課自動清舊檔、或 9¾ 月台一鍵清理孤兒檔案）
 *
 * 安全鎖：與 r2-presign.ts 相同，必須通過 Supabase 老師登入 JWT 驗證。
 */

interface VercelReq {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  body?: unknown;
}

interface VercelRes {
  status: (code: number) => VercelRes;
  json: (payload: unknown) => void;
  end: () => void;
}

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBase: string;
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
  if (!cleaned || cleaned.includes('..') || cleaned.length > 300) return null;
  if (!/^[a-zA-Z0-9/_\-.]+$/.test(cleaned)) return null;
  return cleaned;
}

async function signedR2Fetch(params: {
  cfg: R2Config;
  method: 'GET' | 'DELETE';
  path: string;
  query?: Array<[string, string]>;
}): Promise<Response> {
  const { cfg, method, path, query = [] } = params;
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const region = 'auto';
  const service = 's3';
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const payloadHash = sha256Hex('');

  const sortedQuery = [...query].sort(([a], [b]) => a.localeCompare(b));
  const canonicalQuery = sortedQuery
    .map(([k, v]) => `${encodeRfc3986(k)}=${encodeRfc3986(v)}`)
    .join('&');

  const canonicalHeaders = `host:${host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    method,
    path,
    canonicalQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authHeader = `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const url = `https://${host}${path}${canonicalQuery ? `?${canonicalQuery}` : ''}`;

  return fetch(url, {
    method,
    headers: {
      Host: host,
      'x-amz-date': amzDate,
      'x-amz-content-sha256': payloadHash,
      Authorization: authHeader,
    },
  });
}

function decodeXmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'");
}

function parseListObjectsV2Xml(xml: string): {
  objects: Array<{ key: string; size: number }>;
  nextToken: string | null;
} {
  const objects: Array<{ key: string; size: number }> = [];
  const itemRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match: RegExpExecArray | null;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const keyMatch = /<Key>([\s\S]*?)<\/Key>/.exec(block);
    const sizeMatch = /<Size>(\d+)<\/Size>/.exec(block);
    if (keyMatch?.[1]) {
      objects.push({
        key: decodeXmlEntities(keyMatch[1]),
        size: sizeMatch?.[1] ? Number(sizeMatch[1]) || 0 : 0,
      });
    }
  }
  const truncated = /<IsTruncated>true<\/IsTruncated>/.test(xml);
  const tokenMatch = /<NextContinuationToken>([\s\S]*?)<\/NextContinuationToken>/.exec(xml);
  return {
    objects,
    nextToken: truncated && tokenMatch?.[1] ? decodeXmlEntities(tokenMatch[1]) : null,
  };
}

async function listAllObjects(cfg: R2Config): Promise<Array<{ key: string; size: number }>> {
  const all: Array<{ key: string; size: number }> = [];
  let token: string | null = null;
  const bucketPath = `/${encodeRfc3986(cfg.bucket)}`;
  // 安全上限：最多翻 20 頁（20,000 個物件），避免無窮迴圈
  for (let page = 0; page < 20; page += 1) {
    const query: Array<[string, string]> = [
      ['list-type', '2'],
      ['max-keys', '1000'],
    ];
    if (token) query.push(['continuation-token', token]);
    const resp = await signedR2Fetch({ cfg, method: 'GET', path: bucketPath, query });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => '');
      throw new Error(`R2 ListObjects 失敗 (${resp.status})：${txt.slice(0, 120)}`);
    }
    const xml = await resp.text();
    const parsed = parseListObjectsV2Xml(xml);
    all.push(...parsed.objects);
    if (!parsed.nextToken) break;
    token = parsed.nextToken;
  }
  return all;
}

async function deleteObjectKey(cfg: R2Config, key: string): Promise<boolean> {
  const encodedPath = `/${encodeRfc3986(cfg.bucket)}/${key
    .split('/')
    .map((seg) => encodeRfc3986(seg))
    .join('/')}`;
  const resp = await signedR2Fetch({ cfg, method: 'DELETE', path: encodedPath });
  return resp.ok || resp.status === 404;
}

async function verifyTeacherJwt(token: string): Promise<{ ok: boolean; email?: string; reason?: string }> {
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
    return { ok: false, reason: 'Invalid or expired teacher session' };
  }
  const user = (await resp.json()) as { email?: string; is_anonymous?: boolean };
  if (user.is_anonymous || !user.email) {
    return { ok: false, reason: 'Anonymous users cannot manage R2' };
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

  const cfg: R2Config = {
    accountId: (process.env.R2_ACCOUNT_ID || '').trim(),
    accessKeyId: (process.env.R2_ACCESS_KEY_ID || '').trim(),
    secretAccessKey: (process.env.R2_SECRET_ACCESS_KEY || '').trim(),
    bucket: (process.env.R2_BUCKET_NAME || '').trim(),
    publicBase: (process.env.R2_PUBLIC_URL || '').trim().replace(/\/+$/, ''),
  };

  if (!cfg.accountId || !cfg.accessKeyId || !cfg.secretAccessKey || !cfg.bucket || !cfg.publicBase) {
    res.status(200).json({ ok: true, enabled: false });
    return;
  }

  const authHeader = String(req.headers.authorization || req.headers.Authorization || '');
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!bearerMatch?.[1]) {
    res.status(401).json({ ok: false, error: 'Missing Authorization Bearer token' });
    return;
  }

  const authCheck = await verifyTeacherJwt(bearerMatch[1].trim());
  if (!authCheck.ok) {
    res.status(403).json({ ok: false, error: authCheck.reason || 'Forbidden' });
    return;
  }

  let bodyObj: { action?: string; keys?: unknown } = {};
  if (typeof req.body === 'string') {
    try {
      bodyObj = JSON.parse(req.body) as { action?: string; keys?: unknown };
    } catch {
      res.status(400).json({ ok: false, error: 'Invalid JSON body' });
      return;
    }
  } else if (req.body && typeof req.body === 'object') {
    bodyObj = req.body as { action?: string; keys?: unknown };
  }

  try {
    if (bodyObj.action === 'stats') {
      const objects = await listAllObjects(cfg);
      const totalBytes = objects.reduce((acc, o) => acc + o.size, 0);
      const quotaBytes = 10 * 1024 * 1024 * 1024; // 10 GB 免費上限
      res.status(200).json({
        ok: true,
        enabled: true,
        bucket: cfg.bucket,
        publicBase: cfg.publicBase,
        totalBytes,
        quotaBytes,
        usagePercent: Math.min(100, Math.round((totalBytes / quotaBytes) * 10000) / 100),
        objectCount: objects.length,
        objects,
      });
      return;
    }

    if (bodyObj.action === 'delete_keys') {
      const rawKeys = Array.isArray(bodyObj.keys) ? bodyObj.keys : [];
      const safeKeys = Array.from(
        new Set(
          rawKeys
            .map((k) => sanitizeObjectKey(String(k || '')))
            .filter((k): k is string => Boolean(k)),
        ),
      );
      if (safeKeys.length === 0) {
        res.status(200).json({ ok: true, enabled: true, deletedCount: 0 });
        return;
      }

      let deletedCount = 0;
      const BATCH_SIZE = 10;
      for (let i = 0; i < safeKeys.length; i += BATCH_SIZE) {
        const chunk = safeKeys.slice(i, i + BATCH_SIZE);
        const results = await Promise.all(chunk.map((k) => deleteObjectKey(cfg, k)));
        deletedCount += results.filter(Boolean).length;
      }
      res.status(200).json({ ok: true, enabled: true, deletedCount });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unsupported action' });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'R2 management error',
    });
  }
}
