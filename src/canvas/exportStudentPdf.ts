import {
  EXPORT_MIN_WIDTH_PX,
  type LessonDocument,
  type Page,
  type StudentPageData,
  type TextBox,
} from '@/core';
import { renderStroke } from './LayerRenderer';

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法載入工作紙底圖'));
    img.src = src;
  });
}

function drawTextBoxesOnCanvas(
  ctx: CanvasRenderingContext2D,
  texts: readonly TextBox[],
  width: number,
  height: number,
): void {
  for (const tb of texts) {
    if (!tb.text.trim()) continue;
    ctx.save();
    const fontSize = Math.max(12, tb.fontSizeRatio * width);
    const x = tb.x * width;
    const y = tb.y * height;
    const maxW = Math.max(40, tb.w * width);
    const lineHeight = fontSize * 1.45;

    ctx.font = `500 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
    ctx.textBaseline = 'top';

    const rawLines = tb.text.split('\n');
    const wrapped: string[] = [];
    for (const raw of rawLines) {
      let line = '';
      for (const ch of raw) {
        const test = line + ch;
        if (ctx.measureText(test).width > maxW && line.length > 0) {
          wrapped.push(line);
          line = ch;
        } else {
          line = test;
        }
      }
      wrapped.push(line);
    }

    if (tb.backgroundColor && tb.backgroundColor !== 'transparent') {
      const padX = fontSize * 0.35;
      const padY = fontSize * 0.22;
      const boxH = wrapped.length * lineHeight + padY * 2;
      ctx.fillStyle = tb.backgroundColor;
      ctx.fillRect(x - padX, y - padY, maxW + padX * 2, boxH);
    }

    ctx.fillStyle = tb.color;
    wrapped.forEach((line, idx) => {
      ctx.fillText(line, x, y + idx * lineHeight);
    });
    ctx.restore();
  }
}

export interface ExportStudentPdfParams {
  lessonTitle: string;
  studentDisplayName: string;
  documents: readonly LessonDocument[];
  pages: readonly Page[];
  studentPageData: readonly StudentPageData[];
  onProgress?: (done: number, total: number) => void;
}

/**
 * 學生端自行匯出個人工作紙 PDF（供直接上載至 Google Classroom 繳交）：
 * - 按文件與頁碼順序合成底圖、母版層與學生作答筆跡／文字（若老師已批改亦一併保留顯示）
 * - 輸出寬度保證至少 1600px 清晰度，採 JPEG 0.92 壓縮以兼顧字跡銳利度與檔案大小
 */
export async function exportStudentPdf(params: ExportStudentPdfParams): Promise<void> {
  const { lessonTitle, studentDisplayName, documents, pages, studentPageData, onProgress } = params;

  const sortedDocs = [...documents].sort((a, b) => a.sortOrder - b.sortOrder);
  const orderedPages: Page[] = [];
  for (const doc of sortedDocs) {
    const docPages = pages
      .filter((p) => p.documentId === doc.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    orderedPages.push(...docPages);
  }

  if (orderedPages.length === 0) {
    throw new Error('目前沒有可匯出的工作紙頁面。');
  }

  const pageDataMap = new Map<string, StudentPageData>();
  for (const pd of studentPageData) {
    pageDataMap.set(pd.pageId, pd);
  }

  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const targetWidth = Math.min(EXPORT_MIN_WIDTH_PX, 1800);

  for (let i = 0; i < orderedPages.length; i++) {
    const page = orderedPages[i];
    const pd = pageDataMap.get(page.id);
    const imgUrl = pd?.customBaseImageUrl || page.baseImageUrl;
    const img = await loadHtmlImage(imgUrl);

    const naturalW = Math.max(1, img.naturalWidth || page.width);
    const naturalH = Math.max(1, img.naturalHeight || page.height);
    const outW = Math.max(naturalW, targetWidth);
    const outH = Math.round((naturalH / naturalW) * outW);

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器無法建立匯出畫布。');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);

    const surface = { width: outW, height: outH };

    for (const s of page.masterStrokes) {
      renderStroke(ctx, s, surface);
    }
    drawTextBoxesOnCanvas(ctx, page.masterTexts, outW, outH);

    if (pd) {
      for (const s of pd.studentStrokes) {
        renderStroke(ctx, s, surface);
      }
      drawTextBoxesOnCanvas(ctx, pd.studentTexts, outW, outH);

      for (const s of pd.feedbackStrokes) {
        renderStroke(ctx, s, surface);
      }
      drawTextBoxesOnCanvas(ctx, pd.feedbackTexts, outW, outH);
    }

    const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
    const base64 = dataUrl.split(',')[1] ?? '';
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let b = 0; b < binary.length; b++) {
      bytes[b] = binary.charCodeAt(b);
    }

    const embedded = await pdfDoc.embedJpg(bytes);
    // 以標準 A4 闊度 595pt 為基準按原頁比例設定 PDF 頁面大小
    const pdfWidth = 595.28;
    const pdfHeight = (outH / outW) * pdfWidth;
    const pdfPage = pdfDoc.addPage([pdfWidth, pdfHeight]);
    pdfPage.drawImage(embedded, {
      x: 0,
      y: 0,
      width: pdfWidth,
      height: pdfHeight,
    });

    onProgress?.(i + 1, orderedPages.length);
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const safeLesson = lessonTitle.replace(/[\\/:*?"<>|]/g, '_').trim() || '工作紙';
  const safeStudent = studentDisplayName.replace(/[\\/:*?"<>|]/g, '_').trim() || '學生';

  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeLesson}_${safeStudent}.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}
