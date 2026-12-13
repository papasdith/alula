/**
 * 學生端網址解析與識別鍵正規化（純 TypeScript，零 DOM／零 React）
 * 支援：
 * - /l/:workCode（學生入座頁）
 * - /l/:workCode/:studentKey（學生個人專屬作答頁）
 */

export type AppRouteMatch =
  | { kind: 'teacher' }
  | { kind: 'student-join'; workCode: string }
  | { kind: 'student-work'; workCode: string; studentKey: string };

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseAppRoute(pathname: string): AppRouteMatch {
  const clean = pathname.replace(/\/+$/, '') || '/';
  const parts = clean.split('/').filter(Boolean);

  if (parts[0] === 'l' && parts.length >= 2) {
    const workCode = safeDecode(parts[1]).trim();
    if (!workCode) return { kind: 'teacher' };

    if (parts.length >= 3) {
      const studentKey = safeDecode(parts.slice(2).join('/')).trim();
      if (studentKey) {
        return { kind: 'student-work', workCode, studentKey };
      }
    }
    return { kind: 'student-join', workCode };
  }

  return { kind: 'teacher' };
}

export function buildStudentJoinPath(workCode: string): string {
  return `/l/${encodeURIComponent(workCode.trim())}`;
}

export function buildStudentWorkPath(workCode: string, studentKey: string): string {
  return `/l/${encodeURIComponent(workCode.trim())}/${encodeURIComponent(studentKey.trim())}`;
}

/**
 * 產生標準化的學生識別鍵（與老師端名單格式對齊，例如「05 陳大文」或「陳大文」）。
 */
export function buildStudentKey(studentNo: string | undefined, displayName: string): string {
  const cleanName = displayName.trim().replace(/\s+/g, ' ');
  const rawNo = (studentNo ?? '').trim().replace(/\s+/g, '');
  if (!rawNo) return cleanName;
  const normalizedNo = /^\d$/.test(rawNo) ? `0${rawNo}` : rawNo;
  return `${normalizedNo} ${cleanName}`.trim();
}
