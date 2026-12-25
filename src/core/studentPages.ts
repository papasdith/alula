import type { Page, StudentPageData } from './types';

export type StudentNotePaperStyle = 'blank' | 'lined' | 'grid';

/** 系統附加擴充頁／個人筆記槽位的檔名與網址識別標記（供 Live 與 Batch 統一過濾空白擴充頁） */
export const EXTENSION_PAGE_MARKER = 'alula_ext_';

export function isExtensionPlaceholderUrl(url?: string | null): boolean {
  if (!url) return false;
  return url.includes(EXTENSION_PAGE_MARKER);
}

/** 判斷某位學生在某一頁上是否有任何筆跡、文字、貼紙、評語或改正 */
export function hasStudentPageAnnotations(pd?: StudentPageData | null): boolean {
  if (!pd) return false;
  return (
    (pd.studentStrokes?.length ?? 0) > 0 ||
    (pd.studentTexts?.length ?? 0) > 0 ||
    (pd.feedbackStrokes?.length ?? 0) > 0 ||
    (pd.feedbackTexts?.length ?? 0) > 0 ||
    (pd.correctionStrokes?.length ?? 0) > 0 ||
    (pd.correctionTexts?.length ?? 0) > 0 ||
    (pd.stickers?.length ?? 0) > 0
  );
}

/**
 * 過濾單份文件（或跨文件清單）中對該名學生真正可見的頁面：
 * 1. 若學生在該頁擁有個人底圖（customBaseImageUrl，含批次答卷或老師新增的個人筆記頁）→ 一律顯示。
 * 2. 若該頁有任何老師紅筆／貼紙／文字／學生筆跡或改正 → 一律保留（不遺失任何批註）。
 * 3. 否則，若該頁屬於系統擴充槽位（alula_ext_），或該文件屬批次答卷（該學生在此文件的其他頁擁有 customBaseImageUrl，而此頁沒有）→ 自動隱藏！
 * 4. 安全保底：若過濾後整份文件變成 0 頁，保留第 1 頁避免空白畫面。
 */
export function filterVisibleStudentPages(
  pages: readonly Page[],
  studentPageData: readonly StudentPageData[],
  options?: { lessonMode?: 'live' | 'batch' },
): Page[] {
  if (pages.length === 0) return [];

  const pdByPageId = new Map<string, StudentPageData>();
  for (const pd of studentPageData) {
    pdByPageId.set(pd.pageId, pd);
  }

  // 按 documentId 檢查該名學生在該份文件是否擁有個人頁底圖（批次答卷模式）
  const docsWithStudentCustomPages = new Set<string>();
  for (const page of pages) {
    const pd = pdByPageId.get(page.id);
    if (pd?.customBaseImageUrl && !isExtensionPlaceholderUrl(page.baseImageUrl)) {
      docsWithStudentCustomPages.add(page.documentId);
    }
  }

  // 若整份功課是 batch 模式，且學生在該文件任何頁有 customBaseImageUrl（即使該頁底圖碰巧是 alula_ext_），也標記該文件為個人答卷文件
  if (options?.lessonMode === 'batch') {
    for (const page of pages) {
      const pd = pdByPageId.get(page.id);
      if (pd?.customBaseImageUrl) {
        docsWithStudentCustomPages.add(page.documentId);
      }
    }
  }

  // 按 documentId 分組過濾，確保每份文件至少保留 1 頁（若該文件原本有頁）
  const result: Page[] = [];
  const docIdsOrder: string[] = [];
  const pagesByDoc = new Map<string, Page[]>();
  for (const p of pages) {
    if (!pagesByDoc.has(p.documentId)) {
      docIdsOrder.push(p.documentId);
      pagesByDoc.set(p.documentId, []);
    }
    pagesByDoc.get(p.documentId)!.push(p);
  }

  for (const docId of docIdsOrder) {
    const group = pagesByDoc.get(docId) ?? [];
    const isPerStudentDoc = docsWithStudentCustomPages.has(docId);

    const visible = group.filter((page) => {
      const pd = pdByPageId.get(page.id);
      if (pd?.customBaseImageUrl) return true;
      if (hasStudentPageAnnotations(pd)) return true;
      if (isExtensionPlaceholderUrl(page.baseImageUrl)) return false;
      if (isPerStudentDoc) return false;
      return true;
    });

    if (visible.length > 0) {
      result.push(...visible);
    } else if (group.length > 0) {
      // 安全保底：至少保留首頁
      result.push(group[0]);
    }
  }

  return result;
}

/**
 * 尋找此文件中目前未被該名學生使用的「擴充頁槽位」（可供直接掛載個人筆記頁，免重覆增加文件頁數）
 */
export function findReusableExtensionSlotForStudent(
  docPages: readonly Page[],
  studentPageData: readonly StudentPageData[],
  options?: { lessonMode?: 'live' | 'batch' },
): Page | null {
  const pdByPageId = new Map<string, StudentPageData>();
  for (const pd of studentPageData) {
    pdByPageId.set(pd.pageId, pd);
  }

  const studentHasCustomInDoc = docPages.some((p) => Boolean(pdByPageId.get(p.id)?.customBaseImageUrl));

  for (const page of docPages) {
    const pd = pdByPageId.get(page.id);
    if (pd?.customBaseImageUrl) continue;
    if (hasStudentPageAnnotations(pd)) continue;
    if (isExtensionPlaceholderUrl(page.baseImageUrl)) return page;
    if (options?.lessonMode === 'batch' && studentHasCustomInDoc) return page;
  }

  return null;
}

/**
 * 產生乾淨高解析度 A4 直向筆記紙（1200×1697）：
 * - blank：溫潤米白空白筆記頁
 * - lined：香港學校單行簿橫線紙（含左邊紅線與頁頂留白）
 * - grid：中文作文原稿格仔紙（20×16 格，適合老師示範改寫段落）
 */
export function createNotePaperImage(style: StudentNotePaperStyle): {
  dataUrl: string;
  width: number;
  height: number;
  sourceName: string;
} {
  const width = 1200;
  const height = 1697;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // 溫暖紙張底色（不刺眼、列印亦清晰）
    ctx.fillStyle = '#FFFDF9';
    ctx.fillRect(0, 0, width, height);

    // 淡雅頁頂標籤
    ctx.fillStyle = '#A89B8E';
    ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
    ctx.textAlign = 'right';
    const tag =
      style === 'lined' ? '老師筆記頁 · 橫線紙' : style === 'grid' ? '老師筆記頁 · 原稿格' : '老師筆記頁 · 空白頁';
    ctx.fillText(tag, width - 64, 58);

    if (style === 'lined') {
      const topY = 128;
      const bottomY = height - 88;
      const lineGap = 54;
      const leftMargin = 122;

      // 橫線
      ctx.strokeStyle = '#D9E4EC';
      ctx.lineWidth = 1.6;
      for (let y = topY; y <= bottomY; y += lineGap) {
        ctx.beginPath();
        ctx.moveTo(64, y);
        ctx.lineTo(width - 64, y);
        ctx.stroke();
      }

      // 頁頂雙線
      ctx.strokeStyle = '#B8CBD9';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(64, topY - 8);
      ctx.lineTo(width - 64, topY - 8);
      ctx.stroke();

      // 左側單行簿紅線
      ctx.strokeStyle = 'rgba(217, 56, 30, 0.32)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(leftMargin, 84);
      ctx.lineTo(leftMargin, bottomY + 12);
      ctx.stroke();
    } else if (style === 'grid') {
      const cols = 16;
      const rows = 20;
      const marginX = 76;
      const marginTop = 108;
      const gridW = width - marginX * 2;
      const cellSize = Math.floor(gridW / cols);
      const actualGridW = cellSize * cols;
      const startX = Math.floor((width - actualGridW) / 2);
      const rowGap = 10;

      ctx.strokeStyle = '#C9D8CD';
      ctx.lineWidth = 1.4;

      for (let r = 0; r < rows; r++) {
        const y = marginTop + r * (cellSize + rowGap);
        if (y + cellSize > height - 64) break;
        // 整行外框
        ctx.strokeRect(startX, y, actualGridW, cellSize);
        // 格線
        for (let c = 1; c < cols; c++) {
          const x = startX + c * cellSize;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x, y + cellSize);
          ctx.stroke();
        }
      }
    }
  }

  const dataUrl = canvas.toDataURL('image/jpeg', 0.86);
  canvas.width = 0;
  canvas.height = 0;
  return {
    dataUrl,
    width,
    height,
    sourceName: `note_${style}_${Date.now()}.jpg`,
  };
}

/** 產生系統內部擴充槽位佔位底圖（帶有 alula_ext_ 標記，自動對未獲分配的學生隱藏） */
export function createExtensionSlotImage(pageIndex: number): {
  dataUrl: string;
  width: number;
  height: number;
  sourceName: string;
} {
  const width = 1200;
  const height = 1697;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#FAF6EE';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#8C7A6B';
    ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "PingFang HK", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`第 ${pageIndex + 1} 頁（擴充頁）`, width / 2, height / 2);
  }
  const dataUrl = canvas.toDataURL('image/jpeg', 0.72);
  canvas.width = 0;
  canvas.height = 0;
  return {
    dataUrl,
    width,
    height,
    sourceName: `${EXTENSION_PAGE_MARKER}blank_${pageIndex + 1}.jpg`,
  };
}
