import { useEffect, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  getOrFetchCachedBlob,
  getOrFetchCachedObjectUrl,
  isCacheableRemoteAssetUrl,
  peekCachedAssetObjectUrl,
} from '@/core/storage/assetBlobCache';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

/**
 * 模式 B 高速按需 PDF 頁面渲染引擎（優先級佇列 ＋ 同步快取命中 ＋ 雙層 LRU）：
 * - 同步快取命中（peekCachedPdfPageUrl）：已預載或睇過嘅頁面 0ms 即出，完全唔閃 loading
 * - 優先級佇列：老師當前批改頁（priority: 'high'）永遠插隊優先渲染，絕不被背景縮圖拖慢
 * - 雙層 LRU 快取：常駐最多 24 份 PDF 文件（防 30 人全班 thrashing）＋ 最多 80 張已渲染頁圖
 */

interface ParsedPdfRef {
  pdfUrl: string;
  pageNumber: number; // 1-based
}

const PDF_REF_RE = /^(.+?)#page=(\d+)$/i;

export function parsePdfPageRef(url: string | null | undefined): ParsedPdfRef | null {
  if (!url) return null;
  const match = PDF_REF_RE.exec(url);
  if (!match) return null;
  const pdfUrl = match[1];
  const pageNumber = Number(match[2]);
  if (!Number.isFinite(pageNumber) || pageNumber < 1) return null;
  const lower = pdfUrl.toLowerCase();
  if (lower.startsWith('data:application/pdf') || lower.includes('.pdf')) {
    return { pdfUrl, pageNumber };
  }
  return null;
}

export function isPdfPageRef(url: string | null | undefined): boolean {
  return parsePdfPageRef(url) !== null;
}

function getBucketWidth(targetWidthPx: number): number {
  return targetWidthPx <= 520 ? 380 : targetWidthPx <= 1100 ? 1050 : 1400;
}

function buildCacheKey(parsed: ParsedPdfRef, bucketW: number): string {
  return `${parsed.pdfUrl}#p${parsed.pageNumber}@${bucketW}`;
}

// LRU 快取 1：已載入之 PDFDocumentProxy（常駐最多 24 份，防全班切換反覆重載）
const MAX_CACHED_DOCS = 24;
const pdfDocCache = new Map<string, Promise<pdfjsLib.PDFDocumentProxy>>();

function getCachedPdfDoc(pdfUrl: string): Promise<pdfjsLib.PDFDocumentProxy> {
  const existing = pdfDocCache.get(pdfUrl);
  if (existing) {
    pdfDocCache.delete(pdfUrl);
    pdfDocCache.set(pdfUrl, existing);
    return existing;
  }

  const promise = (async () => {
    if (pdfUrl.startsWith('data:application/pdf')) {
      const b64 = pdfUrl.split(',')[1] ?? '';
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return pdfjsLib.getDocument({ data: bytes }).promise;
    }
    // 優先從本機 IndexedDB 永久快取讀取整份 PDF（命中即 0 KB Supabase Egress；新上傳 PDF 因網址含唯一版本號必取最新版）
    if (/^https?:\/\//i.test(pdfUrl)) {
      const cachedBlob = await getOrFetchCachedBlob(pdfUrl);
      if (cachedBlob) {
        const bytes = new Uint8Array(await cachedBlob.arrayBuffer());
        return pdfjsLib.getDocument({ data: bytes }).promise;
      }
    }
    return pdfjsLib.getDocument({ url: pdfUrl, withCredentials: false }).promise;
  })();

  pdfDocCache.set(pdfUrl, promise);
  if (pdfDocCache.size > MAX_CACHED_DOCS) {
    const oldestKey = pdfDocCache.keys().next().value;
    if (oldestKey) {
      const oldestPromise = pdfDocCache.get(oldestKey);
      pdfDocCache.delete(oldestKey);
      void oldestPromise?.then((doc) => doc.destroy()).catch(() => undefined);
    }
  }

  promise.catch(() => {
    pdfDocCache.delete(pdfUrl);
  });
  return promise;
}

// LRU 快取 2：已渲染之頁面 Data URL（最多 80 張）
const MAX_CACHED_PAGES = 80;
const renderedPageCache = new Map<string, string>();
const inflightRenders = new Map<string, Promise<string>>();

/** 同步檢查是否已命中記憶體快取（0ms 直接返回，零閃爍） */
export function peekCachedPdfPageUrl(
  url: string | null | undefined,
  targetWidthPx = 1400,
): string | null {
  if (!url) return null;
  const parsed = parsePdfPageRef(url);
  if (!parsed) {
    if (isCacheableRemoteAssetUrl(url)) {
      return peekCachedAssetObjectUrl(url);
    }
    return url;
  }
  const key = buildCacheKey(parsed, getBucketWidth(targetWidthPx));
  return renderedPageCache.get(key) ?? null;
}

// 優先級渲染排程器（最多同時 2 個渲染任務，避免瀏覽器主執行緒卡頓；high 永遠優先於 low）
export type PdfRenderPriority = 'high' | 'low';

interface QueuedJob {
  priority: PdfRenderPriority;
  run: () => Promise<void>;
}

const MAX_CONCURRENT_RENDERS = 2;
let activeRenders = 0;
const highQueue: QueuedJob[] = [];
const lowQueue: QueuedJob[] = [];

function pumpRenderQueue(): void {
  while (activeRenders < MAX_CONCURRENT_RENDERS) {
    const next = highQueue.shift() ?? lowQueue.shift();
    if (!next) break;
    activeRenders += 1;
    void next
      .run()
      .finally(() => {
        activeRenders -= 1;
        pumpRenderQueue();
      });
  }
}

function enqueueRender<T>(priority: PdfRenderPriority, task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const job: QueuedJob = {
      priority,
      run: async () => {
        try {
          resolve(await task());
        } catch (err) {
          reject(err);
        }
      },
    };
    if (priority === 'high') highQueue.push(job);
    else lowQueue.push(job);
    pumpRenderQueue();
  });
}

/**
 * 將任意頁面底圖 URL 轉為 `<img>` 可直接顯示的圖片 URL：
 * - 一般圖片（`.jpg` / `.png` / `data:image/...`）：0ms 直接原樣回傳
 * - 原始 PDF 頁參照（`...pdf#page=N`）：按優先級佇列即時渲染並寫入 LRU 快取
 */
export async function resolveRenderablePageImageUrl(
  url: string,
  targetWidthPx = 1400,
  priority: PdfRenderPriority = 'high',
): Promise<string> {
  const parsed = parsePdfPageRef(url);
  if (!parsed) {
    if (isCacheableRemoteAssetUrl(url)) {
      return getOrFetchCachedObjectUrl(url);
    }
    return url;
  }

  const bucketW = getBucketWidth(targetWidthPx);
  const cacheKey = buildCacheKey(parsed, bucketW);

  const cached = renderedPageCache.get(cacheKey);
  if (cached) {
    renderedPageCache.delete(cacheKey);
    renderedPageCache.set(cacheKey, cached);
    return cached;
  }

  const inflight = inflightRenders.get(cacheKey);
  if (inflight) return inflight;

  const task = enqueueRender(priority, async () => {
    // 排隊期間可能已命中快取
    const again = renderedPageCache.get(cacheKey);
    if (again) return again;

    const doc = await getCachedPdfDoc(parsed.pdfUrl);
    const safePageNum = Math.min(doc.numPages, Math.max(1, parsed.pageNumber));
    const page = await doc.getPage(safePageNum);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(2.2, Math.max(0.55, bucketW / Math.max(1, baseVp.width)));
    const viewport = page.getViewport({ scale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法建立 PDF 即時渲染畫布');

    try {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const quality = bucketW <= 520 ? 0.68 : 0.84;
      const dataUrl = canvas.toDataURL('image/jpeg', quality);

      renderedPageCache.set(cacheKey, dataUrl);
      if (renderedPageCache.size > MAX_CACHED_PAGES) {
        const oldest = renderedPageCache.keys().next().value;
        if (oldest) renderedPageCache.delete(oldest);
      }
      return dataUrl;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
      page.cleanup();
    }
  });

  inflightRenders.set(cacheKey, task);
  try {
    return await task;
  } finally {
    inflightRenders.delete(cacheKey);
  }
}

// 一般圖片（JPG/PNG）預載快取，避免重覆建 Image 並提前解碼，令備課與批改翻頁 0ms 秒出
const preloadedImageUrls = new Set<string>();

/** 背景低優先級預載下一頁／下一位學生（同時支援一般圖片 URL 與原始 PDF 頁參照） */
export function prewarmPdfPageImage(url: string | null | undefined, targetWidthPx = 1400): void {
  if (!url) return;
  if (isPdfPageRef(url)) {
    if (peekCachedPdfPageUrl(url, targetWidthPx)) return;
    void resolveRenderablePageImageUrl(url, targetWidthPx, 'low').catch(() => undefined);
    return;
  }
  if (url.startsWith('data:') || preloadedImageUrls.has(url)) return;
  preloadedImageUrls.add(url);
  if (preloadedImageUrls.size > 120) {
    const oldest = preloadedImageUrls.values().next().value;
    if (oldest) preloadedImageUrls.delete(oldest);
  }
  const img = new Image();
  img.decoding = 'async';
  img.src = url;
  if (typeof img.decode === 'function') {
    void img.decode().catch(() => undefined);
  }
}

/**
 * React Hook：自動將 `.pdf#page=N` 按需轉為可渲染圖片 URL
 * - 若已命中快取：同步回傳（0ms、不閃 loading）
 * - `enabled = false` 時暫停載入（搭配 IntersectionObserver 僅渲染畫面內縮圖）
 */
export function useResolvedPageImageUrl(
  url: string | null | undefined,
  targetWidthPx = 1400,
  options?: { enabled?: boolean; priority?: PdfRenderPriority },
): { resolvedUrl: string | null; isRenderingPdf: boolean } {
  const enabled = options?.enabled ?? true;
  const priority = options?.priority ?? 'high';

  const syncHit = peekCachedPdfPageUrl(url, targetWidthPx);
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => syncHit);
  const [isRenderingPdf, setIsRenderingPdf] = useState<boolean>(
    () => Boolean(enabled && url && isPdfPageRef(url) && !syncHit),
  );

  useEffect(() => {
    if (!url) {
      setResolvedUrl(null);
      setIsRenderingPdf(false);
      return;
    }

    const hit = peekCachedPdfPageUrl(url, targetWidthPx);
    if (hit) {
      setResolvedUrl(hit);
      setIsRenderingPdf(false);
      return;
    }

    if (!enabled) {
      setIsRenderingPdf(false);
      return;
    }

    let active = true;
    setIsRenderingPdf(true);
    void resolveRenderablePageImageUrl(url, targetWidthPx, priority)
      .then((dataUrl) => {
        if (active) {
          setResolvedUrl(dataUrl);
          setIsRenderingPdf(false);
        }
      })
      .catch(() => {
        if (active) setIsRenderingPdf(false);
      });

    return () => {
      active = false;
    };
  }, [url, targetWidthPx, enabled, priority]);

  return { resolvedUrl: syncHit ?? resolvedUrl, isRenderingPdf: syncHit ? false : isRenderingPdf };
}
