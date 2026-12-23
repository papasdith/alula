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
  | { kind: 'student-portal' }
  | { kind: 'student-join'; workCode: string }
  | { kind: 'student-work'; workCode: string; studentKey: string }
  | { kind: 'student-correction'; workCode: string; studentKey: string }
  | { kind: 'student-preview'; workCode: string; studentKey: string }
  | { kind: 'class-inspect'; workCode: string; token: string };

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

  if (parts[0] === 'student') {
    return { kind: 'student-portal' };
  }

  if (parts[0] === 'c' && parts.length >= 3) {
    const workCode = safeDecode(parts[1]).trim();
    const studentKey = safeDecode(parts.slice(2).join('/')).trim();
    if (workCode && studentKey) {
      return { kind: 'student-correction', workCode, studentKey };
    }
  }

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

  if (parts[0] === 'inspect' && parts.length >= 3) {
    const workCode = safeDecode(parts[1]).trim();
    const token = safeDecode(parts[2]).trim().toLowerCase();
    if (workCode && token) {
      return { kind: 'class-inspect', workCode, token };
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

export function buildStudentPortalPath(): string {
  return '/student';
}

export function buildStudentCorrectionPath(workCode: string, studentKey: string): string {
  return `/c/${encodeURIComponent(workCode.trim())}/${encodeURIComponent(studentKey.trim())}`;
}

export function buildStudentWorkPath(workCode: string, studentKey: string): string {
  return `/l/${encodeURIComponent(workCode.trim())}/${encodeURIComponent(studentKey.trim())}`;
}

export function buildStudentPreviewPath(workCode: string, studentKey: string): string {
  return `/v/${encodeURIComponent(workCode.trim())}/${encodeURIComponent(studentKey.trim())}`;
}

/** 依功課 ID 產生 8 碼查簿安全存取碼（防只知 Work Code 的學生猜到全班查簿網址） */
export function buildClassInspectToken(lessonId: string): string {
  const cleaned = lessonId.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
  return (cleaned.slice(0, 8) || 'inspect0').padEnd(8, '0');
}

/** 產生全班一條連結唯讀查簿專頁路徑（/inspect/:workCode/:token） */
export function buildClassInspectPath(workCode: string, lessonId: string): string {
  return `/inspect/${encodeURIComponent(workCode.trim())}/${encodeURIComponent(
    buildClassInspectToken(lessonId),
  )}`;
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

/**
 * 清除學生顯示名稱中的電郵地址（例如「陳子朗 (s202501@school.edu.hk)」→「陳子朗」），
 * 確保所有老師名單、下拉選單與投屏皆簡潔乾淨不露電郵。
 */
export function stripEmailFromName(raw: string): string {
  const cleaned = raw
    .replace(/\s*[（(][^\s()（）]*@[^\s()（）]*[）)]/g, '')
    .replace(/\s*<[^\s<>]*@[^\s<>]*>/g, '')
    .replace(/\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned) return cleaned;
  // 若原字串本身純屬電郵，取 @ 前段作為顯示稱呼
  const atIdx = raw.indexOf('@');
  return atIdx > 0 ? raw.slice(0, atIdx).trim() : raw.trim();
}

export function formatCleanStudentLabel(student: {
  studentNo?: string;
  displayName?: string;
  studentKey?: string;
}): string {
  const name = stripEmailFromName(student.displayName || student.studentKey || '');
  const no = (student.studentNo ?? '').trim();
  if (no && !name.startsWith(no)) {
    return `${no} ${name}`.trim();
  }
  return name;
}
