import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface LoadedPageImage {
  dataUrl: string;
  width: number;
  height: number;
  sourceName: string;
}

export interface PdfLoadProgress {
  current: number;
  total: number;
  fileName: string;
}

const TARGET_RENDER_WIDTH_PX = 1600;

export interface PdfLoadOptions {
  targetWidthPx?: number;
  jpegQuality?: number;
}

/**
 * 極速讀取 PDF 總頁數（0 Canvas 渲染，約 10–20ms），供模式 B 直傳原始 PDF 引擎使用
 */
export async function getPdfPageCount(file: File): Promise<number> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const count = pdf.numPages;
  await pdf.destroy();
  return count;
}

/**
 * 嚴格按單頁（Page 1, Page 2...）獨立解析多頁 PDF 為單頁高清底圖陣列。
 * 絕不垂直拼接長圖，確保每頁皆為獨立 Page 紀錄與精準寬高比例。
 */
export async function loadPdfFileToImages(
  file: File,
  onProgress?: (progress: PdfLoadProgress) => void,
  options?: PdfLoadOptions,
): Promise<LoadedPageImage[]> {
  const targetWidth = options?.targetWidthPx ?? TARGET_RENDER_WIDTH_PX;
  const jpegQuality = options?.jpegQuality ?? 0.9;
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;

  const results: LoadedPageImage[] = [];
  const totalPages = pdf.numPages;

  for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
    onProgress?.({ current: pageNum, total: totalPages, fileName: file.name });

    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    const scale = Math.min(2.6, Math.max(1.15, targetWidth / baseViewport.width));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('無法初始化畫布環境以解析 PDF。');
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: ctx, viewport }).promise;

    const dataUrl = canvas.toDataURL('image/jpeg', jpegQuality);
    results.push({
      dataUrl,
      width: canvas.width,
      height: canvas.height,
      sourceName: `${file.name} (P.${pageNum})`,
    });

    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }

  await pdf.destroy();
  return results;
}

export async function loadImageFile(file: File): Promise<LoadedPageImage> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`讀取圖片失敗：${file.name}`));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error(`圖片格式無效：${file.name}`));
    el.src = dataUrl;
  });

  const naturalW = img.naturalWidth || 1240;
  const naturalH = img.naturalHeight || 1754;
  const maxWidth = 2000;

  if (naturalW <= maxWidth) {
    return { dataUrl, width: naturalW, height: naturalH, sourceName: file.name };
  }

  const ratio = maxWidth / naturalW;
  const w = Math.round(naturalW * ratio);
  const h = Math.round(naturalH * ratio);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { dataUrl, width: naturalW, height: naturalH, sourceName: file.name };
  }
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);

  const compressed = canvas.toDataURL('image/jpeg', 0.92);
  canvas.width = 0;
  canvas.height = 0;
  return { dataUrl: compressed, width: w, height: h, sourceName: file.name };
}

export async function loadWorksheetFiles(
  files: FileList | File[],
  onProgress?: (progress: PdfLoadProgress) => void,
  options?: PdfLoadOptions,
): Promise<LoadedPageImage[]> {
  const list = Array.from(files);
  const allPages: LoadedPageImage[] = [];

  for (const file of list) {
    const lower = file.name.toLowerCase();
    const isPdf = file.type === 'application/pdf' || lower.endsWith('.pdf');
    const isImage =
      file.type.startsWith('image/') ||
      lower.endsWith('.jpg') ||
      lower.endsWith('.jpeg') ||
      lower.endsWith('.png') ||
      lower.endsWith('.webp');

    if (isPdf) {
      const pdfPages = await loadPdfFileToImages(file, onProgress, options);
      allPages.push(...pdfPages);
    } else if (isImage) {
      onProgress?.({ current: 1, total: 1, fileName: file.name });
      const imgPage = await loadImageFile(file);
      allPages.push(imgPage);
    }
  }
  return allPages;
}

export function createBlankPageImage(
  style: 'lined' | 'plain' = 'lined',
  width = 1240,
  height = 1754,
): LoadedPageImage {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.strokeStyle = '#e5e7eb';
    ctx.lineWidth = 2;
    ctx.strokeRect(42, 42, width - 84, height - 84);
    if (style === 'lined') {
      ctx.strokeStyle = '#d1d5db';
      ctx.lineWidth = 1.5;
      for (let y = 180; y <= height - 110; y += 68) {
        ctx.beginPath();
        ctx.moveTo(84, y);
        ctx.lineTo(width - 84, y);
        ctx.stroke();
      }
    }
  }
  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return { dataUrl, width, height, sourceName: '空白頁' };
}
