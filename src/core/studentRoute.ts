/**
 * 網址解析與識別鍵正規化（純 TypeScript，零 DOM／零 React）
 * 支援：
 * - /（老師總覽頁）
 * - /lesson/:lessonId/prep（備課頁，支援 F5 重整留原頁與瀏覽器上一頁）
 * - /lesson/:lessonId/grading（批改頁，支援 F5 重整留原頁與瀏覽器上一頁）
 * - /l/:workCode（學生入座頁）
 * - /l/:workCode/:studentKey（學生個人專屬作答頁）
 * - /v/:workCode/:studentKey（純預覽唯讀查簿連結，鎖死防誤改）
 */

export type AppRouteMatch =
  | { kind: 'teacher-dashboard' }
  | { kind: 'teacher-lesson'; lessonId: string; view: 'prep' | 'grading' }
  | { kind: 'student-join'; workCode: string }
  | { kind: 'student-work'; workCode: string; studentKey: string }
  | { kind: 'student-preview'; workCode: string; studentKey: string };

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
    if (!workCode) return { kind: 'teacher-dashboard' };

    if (parts.length >= 3) {
      const studentKey = safeDecode(parts.slice(2).join('/')).trim();
      if (studentKey) {
        return { kind: 'student-work', workCode, studentKey };
      }
    }
    return { kind: 'student-join', workCode };
  }

  if (parts[0] === 'v' && parts.length >= 3) {
    const workCode = safeDecode(parts[1]).trim();
    const studentKey = safeDecode(parts.slice(2).join('/')).trim();
    if (workCode && studentKey) {
      return { kind: 'student-preview', workCode, studentKey };
    }
  }

  if (parts[0] === 'lesson' && parts.length >= 2) {
    const lessonId = safeDecode(parts[1]).trim();
    if (lessonId) {
      const view = parts[2] === 'grading' ? 'grading' : 'prep';
      return { kind: 'teacher-lesson', lessonId, view };
    }
  }

  return { kind: 'teacher-dashboard' };
}

export function buildTeacherLessonPath(lessonId: string, view: 'prep' | 'grading'): string {
  return `/lesson/${encodeURIComponent(lessonId.trim())}/${view}`;
}

export function buildStudentJoinPath(workCode: string): string {
  return `/l/${encodeURIComponent(workCode.trim())}`;
}

export function buildStudentWorkPath(workCode: string, studentKey: string): string {
  return `/l/${encodeURIComponent(workCode.trim())}/${encodeURIComponent(studentKey.trim())}`;
}

export function buildStudentPreviewPath(workCode: string, studentKey: string): string {
  return `/v/${encodeURIComponent(workCode.trim())}/${encodeURIComponent(studentKey.trim())}`;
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
