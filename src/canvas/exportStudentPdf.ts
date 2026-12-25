import {
  EXPORT_MIN_WIDTH_PX,
  filterVisibleStudentPages,
  getStickerDefinition,
  isRubricMetaSticker,
  type AnswerZone,
  type LessonDocument,
  type Page,
  type StickerItem,
  type StudentPageData,
  type TextBox,
} from '@/core';
import { renderStroke } from './LayerRenderer';
import { resolveRenderablePageImageUrl } from './pdfPageCache';

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(src)) {
      img.crossOrigin = 'anonymous';
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('無法載入工作紙底圖'));
    img.src = src;
  });
}

async function loadImageViaCorsFetch(url: string): Promise<HTMLImageElement> {
  const res = await fetch(url, { mode: 'cors', cache: 'reload' });
  if (!res.ok) {
    throw new Error(`無法載入工作紙底圖（HTTP ${res.status}）`);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await loadHtmlImage(objectUrl);
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

async function drawTextBoxesOnCanvas(
  ctx: CanvasRenderingContext2D,
  texts: readonly TextBox[],
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
  imageCache: Map<string, HTMLImageElement>,
): Promise<void> {
  for (const tb of texts) {
    if (tb.imageUrl) {
      try {
        const img = await loadCachedImage(tb.imageUrl, imageCache);
        const imgW = Math.max(24, tb.w * width);
        const ratio = tb.aspectRatio ?? img.naturalHeight / Math.max(1, img.naturalWidth);
        const imgH = Math.max(24, imgW * ratio);
        ctx.save();
        ctx.drawImage(img, offsetX + tb.x * width, offsetY + tb.y * height, imgW, imgH);
        ctx.restore();
      } catch {
        // 忽略單張圖片載入失敗，避免中斷整份 PDF
      }
      continue;
    }
    if (!tb.text.trim()) continue;
    ctx.save();
    const fontSize = Math.max(12, tb.fontSizeRatio * width);
    const x = offsetX + tb.x * width;
    const y = offsetY + tb.y * height;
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

async function drawStickersOnCanvas(
  ctx: CanvasRenderingContext2D,
  stickers: readonly StickerItem[],
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
  imageCache: Map<string, HTMLImageElement>,
): Promise<void> {
  let pinCounter = 0;
  for (const st of stickers) {
    if (isRubricMetaSticker(st)) continue;
    ctx.save();
    if (st.category === 'pin') {
      if (st.label.trim() === '' && !st.audioUrl) {
        ctx.restore();
        continue;
      }
      pinCounter += 1;
      const cx = offsetX + st.x * width;
      const cy = offsetY + st.y * height;
      const r = Math.max(15, width * 0.0115);

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fillStyle = '#D9381E';
      ctx.fill();
      ctx.lineWidth = Math.max(2.5, width * 0.0022);
      ctx.strokeStyle = '#FFFFFF';
      ctx.stroke();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = `900 ${Math.round(r * 1.15)}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(pinCounter), cx, cy + 1);
      ctx.restore();
      continue;
    }

    // 錯別字正方框（精準 1:1 紅框）
    if (st.presetId === 'sym_typo_box') {
      const boxSize = Math.max(16, (st.widthRatio ?? 0.036) * width);
      const cx = offsetX + st.x * width;
      const cy = offsetY + st.y * height;
      ctx.strokeStyle = '#D9381E';
      ctx.lineWidth = Math.max(3, width * 0.0028);
      ctx.strokeRect(cx - boxSize / 2, cy - boxSize / 2, boxSize, boxSize);
      ctx.restore();
      continue;
    }

    // 查簿日期（純紅字、無框線無底色）
    if (st.presetId === 'sym_date_stamp') {
      const dateStr = st.customDate || st.label.replace(/^已閱\s*/, '').trim() || '';
      const sc = st.scale ?? 1;
      const cx = offsetX + st.x * width;
      const cy = offsetY + st.y * height;
      const dateFont = Math.max(20, width * 0.019 * sc);
      ctx.font = `900 ${dateFont}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.fillStyle = '#D9381E';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dateStr, cx, cy + 1);
      ctx.restore();
      continue;
    }

    // 老師自訂上載讚賞圖片貼紙
    if (st.imageUrl) {
      try {
        const img = await loadCachedImage(st.imageUrl, imageCache);
        const imgW = Math.max(36, (st.widthRatio ?? 0.14) * width);
        const ratio = st.aspectRatio ?? img.naturalHeight / Math.max(1, img.naturalWidth);
        const imgH = Math.max(36, imgW * ratio);
        const cx = offsetX + st.x * width;
        const cy = offsetY + st.y * height;
        ctx.drawImage(img, cx - imgW / 2, cy - imgH / 2, imgW, imgH);
      } catch {
        // 忽略單張貼紙圖片載入失敗
      }
      ctx.restore();
      continue;
    }

    const def = getStickerDefinition(st.presetId);
    const scale = st.scale ?? 1;
    const basePx = Math.max(20, width * 0.022 * scale);
    const cx = offsetX + st.x * width;
    const cy = offsetY + st.y * height;

    const text = st.label || def?.text || '';
    const isComment = st.category === 'comment';
    const fontSize = isComment ? basePx * 0.72 : basePx * 0.9;
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
    ctx.textBaseline = 'middle';

    const textW = ctx.measureText(text).width;
    const padX = fontSize * 0.55;
    const padY = fontSize * 0.35;
    const boxW = textW + padX * 2;
    const boxH = fontSize + padY * 2;

    const bx = st.anchor === 'bottom-right' ? cx - boxW : cx - boxW / 2;
    const by = st.anchor === 'bottom-right' ? cy - boxH : cy - boxH / 2;

    const isTransparent = st.bgStyle === 'transparent';
    const bg = def?.bg ?? (isComment ? 'rgba(255,255,255,0.92)' : '#FDECE9');
    const border = def?.border ?? (isComment ? '#CBD5E1' : '#F5B5A9');
    const fg = def?.color ?? '#D9381E';

    if (!isTransparent) {
      drawRoundedRect(ctx, bx, by, boxW, boxH, boxH * 0.32);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.lineWidth = Math.max(1.5, width * 0.0014);
      ctx.strokeStyle = border;
      ctx.stroke();

      if (isComment) {
        ctx.fillStyle = '#D9381E';
        ctx.fillRect(bx, by + 2, Math.max(3, width * 0.0025), boxH - 4);
      }
    }

    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.fillText(text, bx + boxW / 2, by + boxH / 2 + 1);
    ctx.restore();
  }
}

function getScoreToneColor(earned: number, maxScore: number): string {
  if (maxScore > 0 && earned >= maxScore) return '#16A34A';
  if (earned > 0) return '#EA580C';
  return '#D9381E';
}

function drawScoreZonesOnCanvas(
  ctx: CanvasRenderingContext2D,
  zones: readonly AnswerZone[],
  zoneScoreMap: ReadonlyMap<string, number | null>,
  offsetX: number,
  offsetY: number,
  width: number,
  height: number,
): void {
  for (const z of zones) {
    const earned = zoneScoreMap.get(z.id) ?? null;
    if (earned === null) continue;
    const isFull = z.maxScore > 0 && earned >= z.maxScore;
    const isPartial = earned > 0 && !isFull;
    const dotColor = isFull ? '#16A34A' : isPartial ? '#EA580C' : '#D9381E';
    const bgColor = isFull ? '#F0FDF4' : isPartial ? '#FFF7ED' : '#FEF2F2';
    const borderColor = isFull ? '#86EFAC' : isPartial ? '#FDBA74' : '#FCA5A5';
    const textColor = isFull ? '#15803D' : isPartial ? '#C2410C' : '#B91C1C';

    const y = offsetY + z.y * height;

    ctx.save();
    // 清爽分色小徽章：一律對齊紙張右邊界留白處垂直排齊，永不遮蓋題目文字
    const label = `${z.label} · ${earned}/${z.maxScore}`;
    const fontSize = Math.max(18, width * 0.0145);
    ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
    const tw = ctx.measureText(label).width;
    const dotR = fontSize * 0.22;
    const padX = fontSize * 0.55;
    const badgeW = tw + padX * 2 + dotR * 2 + fontSize * 0.35;
    const badgeH = fontSize * 1.6;
    const marginRight = Math.max(16, width * 0.018);
    const badgeX = offsetX + width - badgeW - marginRight;
    const badgeY = Math.max(offsetY + 6, Math.min(offsetY + height - badgeH - 6, y));

    drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH / 2);
    ctx.fillStyle = bgColor;
    ctx.fill();
    ctx.lineWidth = Math.max(1.8, width * 0.0014);
    ctx.strokeStyle = borderColor;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(badgeX + padX + dotR, badgeY + badgeH / 2, dotR, 0, Math.PI * 2);
    ctx.fillStyle = dotColor;
    ctx.fill();

    ctx.fillStyle = textColor;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, badgeX + padX + dotR * 2 + fontSize * 0.35, badgeY + badgeH / 2 + 1);
    ctx.restore();
  }
}

export type GradedPdfScope = 'all_docs' | 'current_doc' | 'current_page';

export interface ExportGradedPdfOptions {
  scope: GradedPdfScope;
  includeStudentLayer: boolean;
  includeFeedbackLayer: boolean;
  includeStickers: boolean;
  includeScoreBoxes: boolean;
  includeMasterLayer: boolean;
  includeHeaderSummary: boolean;
  includeSidePanel: boolean;
  anonymousMode: boolean;
  /** 尾頁嵌入「本功課手寫錯別字改正頁」（僅在老師勾選且該生有 □ 錯別字框時附加） */
  includeTypoWallAppendix?: boolean;
}

export interface ExportGradedPdfParams {
  lessonTitle: string;
  studentDisplayName: string;
  documents: readonly LessonDocument[];
  pages: readonly Page[];
  zones: readonly AnswerZone[];
  zoneScoreMap: ReadonlyMap<string, number | null>;
  totalEarned: number | null;
  totalMax: number;
  studentPageData: readonly StudentPageData[];
  activeDocId?: string | null;
  activePageId?: string | null;
  options: ExportGradedPdfOptions;
  onProgress?: (done: number, total: number) => void;
}

function sanitizeFileName(raw: string, fallback: string): string {
  return raw.replace(/[\\/:*?"<>|]/g, '_').trim() || fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function loadCachedImage(
  url: string,
  cache: Map<string, HTMLImageElement>,
): Promise<HTMLImageElement> {
  const existing = cache.get(url);
  if (existing) return existing;

  try {
    const resolvedUrl = await resolveRenderablePageImageUrl(url, 1500);
    const loaded = await loadHtmlImage(resolvedUrl);
    cache.set(url, loaded);
    return loaded;
  } catch (firstErr) {
    // 常見元兇：頁面 <img> 曾無 crossOrigin 載入過同一張圖，導致匯出加 crossOrigin='anonymous' 撞中非 CORS 磁碟快取而報錯；
    // 改用 fetch(mode: 'cors', cache: 'reload') 抓成同源 Blob 即可 100% 繞過快取碰撞且不污染 Canvas。
    if (/^https?:\/\//i.test(url) && !/#page=\d+/i.test(url) && !/\.pdf(?:[?#]|$)/i.test(url)) {
      try {
        const fetched = await loadImageViaCorsFetch(url);
        cache.set(url, fetched);
        return fetched;
      } catch {
        const sep = url.includes('?') ? '&' : '?';
        const retried = await loadImageViaCorsFetch(`${url}${sep}_pdf=${Date.now()}`);
        cache.set(url, retried);
        return retried;
      }
    }
    // PDF 頁面若首次渲染遇暫時性錯誤，降解析度重試一次
    if (/#page=\d+/i.test(url) || /\.pdf(?:[?#]|$)/i.test(url)) {
      const retryUrl = await resolveRenderablePageImageUrl(url, 1200);
      const loaded = await loadHtmlImage(retryUrl);
      cache.set(url, loaded);
      return loaded;
    }
    throw firstErr;
  }
}

function resolveOrderedPages(
  documents: readonly LessonDocument[],
  pages: readonly Page[],
  scope: GradedPdfScope,
  activeDocId?: string | null,
  activePageId?: string | null,
): Page[] {
  const sortedDocs = [...documents].sort((a, b) => a.sortOrder - b.sortOrder);
  if (scope === 'current_page' && activePageId) {
    const found = pages.find((p) => p.id === activePageId);
    return found ? [found] : [];
  }
  if (scope === 'current_doc' && activeDocId) {
    return pages
      .filter((p) => p.documentId === activeDocId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }
  const ordered: Page[] = [];
  for (const doc of sortedDocs) {
    ordered.push(
      ...pages.filter((p) => p.documentId === doc.id).sort((a, b) => a.sortOrder - b.sortOrder),
    );
  }
  return ordered;
}

interface AppendStudentPagesParams {
  pdfDoc: import('pdf-lib').PDFDocument;
  orderedPages: readonly Page[];
  lessonTitle: string;
  labelName: string;
  zones: readonly AnswerZone[];
  zoneScoreMap: ReadonlyMap<string, number | null>;
  totalEarned: number | null;
  totalMax: number;
  studentPageData: readonly StudentPageData[];
  options: ExportGradedPdfOptions;
  imageCache: Map<string, HTMLImageElement>;
  targetWidth?: number;
  onPageProgress?: (done: number, total: number) => void;
}

async function appendStudentPagesToPdfDoc(params: AppendStudentPagesParams): Promise<void> {
  const {
    pdfDoc,
    orderedPages,
    lessonTitle,
    labelName,
    zones,
    zoneScoreMap,
    totalEarned,
    totalMax,
    studentPageData,
    options,
    imageCache,
    targetWidth = Math.min(EXPORT_MIN_WIDTH_PX, 1800),
    onPageProgress,
  } = params;

  const pageDataMap = new Map<string, StudentPageData>();
  for (const pd of studentPageData) {
    pageDataMap.set(pd.pageId, pd);
  }

  // 自動略過無任何批註／筆跡的空白擴充頁（保留學生實交頁面與老師新增的個人筆記頁）
  const visiblePages = filterVisibleStudentPages(orderedPages, studentPageData);

  // 檢查整份匯出卷面是否有任何一頁包含氣泡／語音備註：
  // 只要有任一頁有備註，全份所有頁統一保留右側欄（列印比例完全一致）；
  // 若全份皆無備註，則全份皆不展開右側欄（簡潔純淨原卷＋紙面得分小徽章）。
  const docHasAnyPinComments =
    options.includeStickers &&
    visiblePages.some((page) => {
      const pd = pageDataMap.get(page.id);
      return Boolean(
        pd?.stickers.some(
          (s) => s.category === 'pin' && (s.label.trim() !== '' || Boolean(s.audioUrl)),
        ),
      );
    });

  for (let i = 0; i < visiblePages.length; i++) {
    const page = visiblePages[i];
    const pd = pageDataMap.get(page.id);
    const pageZones = zones
      .filter((z) => z.pageId === page.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);

    const imgUrl = pd?.customBaseImageUrl || page.baseImageUrl;
    const img = await loadCachedImage(imgUrl, imageCache);

    const naturalW = Math.max(1, img.naturalWidth || page.width);
    const naturalH = Math.max(1, img.naturalHeight || page.height);
    const paperW = Math.max(naturalW, targetWidth);
    const paperH = Math.round((naturalH / naturalW) * paperW);

    const pagePins =
      pd && options.includeStickers
        ? pd.stickers.filter(
            (s) => s.category === 'pin' && (s.label.trim() !== '' || Boolean(s.audioUrl)),
          )
        : [];
    // 全份統一：只要整份卷有任一頁含備註，全份皆顯示一致寬度右側欄；全部無備註則全份無右欄
    const showSidePanel = docHasAnyPinComments;
    const headerH = options.includeHeaderSummary ? Math.round(paperW * 0.055) : 0;
    const sideW = showSidePanel ? Math.round(paperW * 0.28) : 0;
    const totalW = paperW + sideW;
    const totalH = paperH + headerH;

    const canvas = document.createElement('canvas');
    canvas.width = totalW;
    canvas.height = totalH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('瀏覽器無法建立匯出畫布。');

    try {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, totalW, totalH);

      // 1. 頁首摘要列（總分 ｜ 學生姓名 ｜ 本頁得分）
      if (options.includeHeaderSummary) {
        ctx.save();
        ctx.fillStyle = '#FAF6EE';
        ctx.fillRect(0, 0, totalW, headerH);
        ctx.strokeStyle = '#E7DFD1';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, headerH - 1);
        ctx.lineTo(totalW, headerH - 1);
        ctx.stroke();

        const pageMax = pageZones.reduce((acc, z) => acc + z.maxScore, 0);
        const pageEarnedList = pageZones
          .map((z) => zoneScoreMap.get(z.id) ?? null)
          .filter((v): v is number => v !== null);
        const pageEarned =
          pageEarnedList.length > 0 ? pageEarnedList.reduce((a, b) => a + b, 0) : null;

        const fontSize = Math.max(24, Math.round(paperW * 0.02));
        ctx.font = `800 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
        ctx.textBaseline = 'middle';
        ctx.fillStyle = '#1C1917';

        const midY = headerH / 2;
        const pad = Math.round(paperW * 0.025);

        const hasMeaningfulTotal = totalEarned !== null && totalEarned > 0;
        ctx.textAlign = 'left';
        const totalStr = hasMeaningfulTotal
          ? `總分 ${totalEarned}${totalMax > 0 ? ` / ${totalMax}` : ' 分'}`
          : lessonTitle;
        ctx.fillText(totalStr, pad, midY);

        ctx.textAlign = 'center';
        ctx.fillStyle = '#57534E';
        ctx.fillText(labelName, totalW / 2, midY);

        ctx.textAlign = 'right';
        ctx.fillStyle = '#1C1917';
        const pageRightStr =
          hasMeaningfulTotal && pageEarned !== null && pageMax > 0
            ? `本頁 ${pageEarned}/${pageMax}  ·  第 ${i + 1}/${visiblePages.length} 頁`
            : `第 ${i + 1} / ${visiblePages.length} 頁`;
        ctx.fillText(pageRightStr, totalW - pad, midY);
        ctx.restore();
      }

      // 2. 紙張底圖與各圖層
      ctx.drawImage(img, 0, headerH, paperW, paperH);

      const drawLayerWithOffset = (strokes: readonly import('@/core').Stroke[]) => {
        ctx.save();
        ctx.translate(0, headerH);
        for (const s of strokes) {
          renderStroke(ctx, s, { width: paperW, height: paperH });
        }
        ctx.restore();
      };

      if (options.includeMasterLayer) {
        drawLayerWithOffset(page.masterStrokes);
        await drawTextBoxesOnCanvas(ctx, page.masterTexts, 0, headerH, paperW, paperH, imageCache);
      }

      if (pd && options.includeStudentLayer) {
        drawLayerWithOffset(pd.studentStrokes);
        await drawTextBoxesOnCanvas(ctx, pd.studentTexts, 0, headerH, paperW, paperH, imageCache);
      }

      if (pd && options.includeFeedbackLayer) {
        drawLayerWithOffset(pd.feedbackStrokes);
        await drawTextBoxesOnCanvas(ctx, pd.feedbackTexts, 0, headerH, paperW, paperH, imageCache);
      }

      if (pd && (pd.correctionStrokes?.length || pd.correctionTexts?.length)) {
        drawLayerWithOffset(pd.correctionStrokes ?? []);
        await drawTextBoxesOnCanvas(ctx, pd.correctionTexts ?? [], 0, headerH, paperW, paperH, imageCache);
      }

      if (pd && options.includeStickers) {
        await drawStickersOnCanvas(ctx, pd.stickers, 0, headerH, paperW, paperH, imageCache);
      }

      if (options.includeScoreBoxes && pageZones.length > 0) {
        drawScoreZonesOnCanvas(ctx, pageZones, zoneScoreMap, 0, headerH, paperW, paperH);
      }

      // 3. 右側評分與氣泡評語邊欄（不遮原卷）
      if (showSidePanel && sideW > 0) {
        ctx.save();
        ctx.fillStyle = '#FAF8F4';
        ctx.fillRect(paperW, headerH, sideW, paperH);
        ctx.strokeStyle = '#E7DFD1';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(paperW, headerH);
        ctx.lineTo(paperW, totalH);
        ctx.stroke();

        const sidePad = Math.round(sideW * 0.08);
        const titleSize = Math.max(20, Math.round(paperW * 0.015));
        ctx.font = `800 ${titleSize}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
        ctx.fillStyle = '#8C7A6B';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillText(
          options.includeSidePanel ? '本頁得分與評語' : '老師氣泡評語',
          paperW + sidePad,
          headerH + sidePad,
        );

        let cursorY = headerH + sidePad + titleSize * 2;
        const cardW = sideW - sidePad * 2;
        const bodySize = Math.max(18, Math.round(paperW * 0.0135));
        const lineH = Math.round(bodySize * 1.48);

        // 將「題目分數卡」與「紅色氣泡評語卡」依紙面實際 Y 高度混合由上而下排序，
        // 確保貼喺 Q1 旁邊嘅評語就排喺 Q1 旁邊，唔會被推落最底！
        type SideItem =
          | { kind: 'zone'; targetY: number; zone: AnswerZone }
          | { kind: 'pin'; targetY: number; pin: StickerItem; pinNo: number };

        const sideItems: SideItem[] = [];
        if (options.includeSidePanel) {
          for (const z of pageZones) {
            sideItems.push({ kind: 'zone', targetY: headerH + z.y * paperH, zone: z });
          }
        }
        pagePins.forEach((pin, idx) => {
          sideItems.push({
            kind: 'pin',
            targetY: headerH + pin.y * paperH - 18,
            pin,
            pinNo: idx + 1,
          });
        });
        sideItems.sort((a, b) => a.targetY - b.targetY);

        for (const item of sideItems) {
          if (item.kind === 'zone') {
            const z = item.zone;
            const earned = zoneScoreMap.get(z.id) ?? null;
            const tone = earned !== null ? getScoreToneColor(earned, z.maxScore) : '#94A3B8';
            const cardH = Math.max(76, Math.round(titleSize * 3.4));
            const cardY = Math.max(cursorY, item.targetY);

            // 虛線連接題框右緣與右側分數卡
            ctx.save();
            ctx.setLineDash([6, 6]);
            ctx.strokeStyle = tone;
            ctx.lineWidth = 1.8;
            ctx.beginPath();
            ctx.moveTo((z.x + z.w) * paperW, headerH + z.y * paperH + 16);
            ctx.lineTo(paperW + sidePad, cardY + 18);
            ctx.stroke();
            ctx.restore();

            drawRoundedRect(ctx, paperW + sidePad, cardY, cardW, cardH, 10);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = '#E7DFD1';
            ctx.lineWidth = 2;
            ctx.stroke();

            // 左邊色條
            ctx.fillStyle = tone;
            ctx.fillRect(paperW + sidePad, cardY + 4, 6, cardH - 8);

            ctx.fillStyle = '#1C1917';
            ctx.font = `700 ${Math.round(titleSize * 1.05)}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
            const scoreText =
              earned !== null ? `${z.label}   ${earned} / ${z.maxScore} 分` : `${z.label}   未評分`;
            ctx.fillText(scoreText, paperW + sidePad + 18, cardY + 18);

            cursorY = cardY + cardH + 14;
          } else {
            const { pin, pinNo } = item;
            const audioNotice = pin.audioUrl
              ? `🎙️ 老師語音評語${
                  pin.audioDurationSec
                    ? `（${String(Math.floor(pin.audioDurationSec / 60)).padStart(2, '0')}:${String(
                        Math.round(pin.audioDurationSec % 60),
                      ).padStart(2, '0')}）`
                    : ''
                }— 請開啟唯讀連結收聽`
              : '';
            const pinDisplayText = [pin.label.trim(), audioNotice].filter(Boolean).join('\n');
            ctx.font = `500 ${bodySize}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
            const wrapped: string[] = [];
            const maxTextW = cardW - 34;
            for (const para of pinDisplayText.split('\n')) {
              let line = '';
              for (const ch of para) {
                const test = line + ch;
                if (ctx.measureText(test).width > maxTextW && line) {
                  wrapped.push(line);
                  line = ch;
                } else {
                  line = test;
                }
              }
              if (line) wrapped.push(line);
            }
            const lines = wrapped.length > 0 ? wrapped : [pinDisplayText];
            const cardH = Math.max(66, 36 + lines.length * lineH + 14);
            const pinPxX = Math.round(pin.x * paperW);
            const pinPxY = headerH + Math.round(pin.y * paperH);
            const maxAllowedY = Math.max(cursorY, totalH - cardH - 16);
            const cardY = Math.min(maxAllowedY, Math.max(cursorY, item.targetY));

            // 畫出從紙面紅色波波（pin）連向右側評語卡的細虛線，一眼對應位置
            ctx.save();
            ctx.strokeStyle = 'rgba(217, 56, 30, 0.52)';
            ctx.lineWidth = 2;
            ctx.setLineDash([6, 5]);
            ctx.beginPath();
            ctx.moveTo(Math.min(paperW - 6, pinPxX + 18), pinPxY);
            ctx.lineTo(paperW + sidePad, cardY + 20);
            ctx.stroke();
            ctx.restore();

            drawRoundedRect(ctx, paperW + sidePad, cardY, cardW, cardH, 10);
            ctx.fillStyle = '#FFFFFF';
            ctx.fill();
            ctx.strokeStyle = '#F5B5A9';
            ctx.lineWidth = 2;
            ctx.stroke();

            ctx.fillStyle = '#D9381E';
            ctx.fillRect(paperW + sidePad, cardY + 4, 5, cardH - 8);

            ctx.font = `700 ${Math.round(bodySize * 0.95)}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
            ctx.fillStyle = '#D9381E';
            ctx.fillText(`評語 #${pinNo}`, paperW + sidePad + 16, cardY + 12);

            ctx.font = `500 ${bodySize}px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif`;
            ctx.fillStyle = '#1C1917';
            lines.forEach((ln, li) => {
              ctx.fillText(ln, paperW + sidePad + 16, cardY + 12 + lineH + li * lineH);
            });

            cursorY = cardY + cardH + 14;
          }
        }
        ctx.restore();
      }

      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const base64 = dataUrl.split(',')[1] ?? '';
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let b = 0; b < binary.length; b++) {
        bytes[b] = binary.charCodeAt(b);
      }

      const embedded = await pdfDoc.embedJpg(bytes);
      const pdfWidth = showSidePanel ? 740 : 595.28;
      const pdfHeight = (totalH / totalW) * pdfWidth;
      const pdfPage = pdfDoc.addPage([pdfWidth, pdfHeight]);
      pdfPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: pdfWidth,
        height: pdfHeight,
      });
    } finally {
      // 立即釋放畫布記憶體，防止全班多頁批次匯出於 iPad Safari 爆 RAM
      canvas.width = 0;
      canvas.height = 0;
    }

    onPageProgress?.(i + 1, orderedPages.length);
    // 讓出事件迴圈更新進度條 UI
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  }

  // 若老師勾選「尾頁嵌入錯別字改正頁」，且該學生於本功課有至少 1 個「□ 錯別字框」，自動於尾頁附加 5×6 錯字改正頁
  if (options.includeTypoWallAppendix) {
    const typoItems = extractLessonTypoWallItems({
      lessonTitle,
      lessonDate: new Date().toLocaleDateString('zh-HK'),
      pages: orderedPages,
      studentPageData,
    });
    if (typoItems.length > 0) {
      await appendTypoWallPagesToPdfDoc({
        pdfDoc,
        studentDisplayName: labelName,
        items: typoItems,
        imageCache,
        headerSubtitleSuffix: `（${lessonTitle}）`,
      });
    }
  }
}

export async function buildStudentGradedPdfBytes(
  params: ExportGradedPdfParams & { imageCache?: Map<string, HTMLImageElement> },
): Promise<Uint8Array> {
  const {
    lessonTitle,
    studentDisplayName,
    documents,
    pages,
    zones,
    zoneScoreMap,
    totalEarned,
    totalMax,
    studentPageData,
    activeDocId,
    activePageId,
    options,
    onProgress,
    imageCache = new Map<string, HTMLImageElement>(),
  } = params;

  const orderedPages = resolveOrderedPages(documents, pages, options.scope, activeDocId, activePageId);
  if (orderedPages.length === 0) {
    throw new Error('目前沒有可匯出的工作紙頁面。');
  }

  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const labelName = options.anonymousMode ? '匿名範文' : studentDisplayName;

  await appendStudentPagesToPdfDoc({
    pdfDoc,
    orderedPages,
    lessonTitle,
    labelName,
    zones,
    zoneScoreMap,
    totalEarned,
    totalMax,
    studentPageData,
    options,
    imageCache,
    onPageProgress: onProgress,
  });

  return await pdfDoc.save();
}

/**
 * 老師／學生通用高清 PDF 匯出引擎（支援多選項：範圍、圖層、貼紙、每題分色得分框、頁首摘要、右側評分邊欄與匿名範文）
 */
export async function exportGradedPdf(params: ExportGradedPdfParams): Promise<void> {
  const pdfBytes = await buildStudentGradedPdfBytes(params);
  const labelName = params.options.anonymousMode ? '匿名範文' : params.studentDisplayName;
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const safeLesson = sanitizeFileName(params.lessonTitle, '工作紙');
  const safeStudent = sanitizeFileName(labelName, '學生');
  triggerBlobDownload(blob, `${safeLesson}_${safeStudent}.pdf`);
}

export type ClassPdfOutputMode = 'merged' | 'zip';

export interface ClassExportStudentEntry {
  studentKey: string;
  displayName: string;
  studentPageData: readonly StudentPageData[];
  zoneScoreMap: ReadonlyMap<string, number | null>;
  totalEarned: number | null;
  totalMax: number;
}

export interface ClassPdfExportProgress {
  studentIndex: number;
  studentTotal: number;
  studentLabel: string;
  pageDone: number;
  pageTotal: number;
  phase: 'rendering' | 'packaging';
}

export interface ExportClassGradedPdfParams {
  lessonTitle: string;
  documents: readonly LessonDocument[];
  pages: readonly Page[];
  zones: readonly AnswerZone[];
  students: readonly ClassExportStudentEntry[];
  outputMode: ClassPdfOutputMode;
  options: ExportGradedPdfOptions;
  onProgress?: (progress: ClassPdfExportProgress) => void;
}

/**
 * 全班批次高清 PDF 匯出引擎：
 * - `merged`：將所有已勾選學生的已批改工作紙順序合併為單一全班 `.pdf`（方便查簿或一次過列印）
 * - `zip`：每位學生各生成獨立 `.pdf` 並打包成單一 `.zip` 壓縮檔（方便逐位發回／存檔）
 * 共用底圖快取（imageCache）並逐頁釋放 canvas 記憶體，確保 iPad 與桌面流暢執行。
 */
export async function exportClassGradedPdf(params: ExportClassGradedPdfParams): Promise<void> {
  const { lessonTitle, documents, pages, zones, students, outputMode, options, onProgress } = params;
  if (students.length === 0) {
    throw new Error('請先勾選至少一位學生。');
  }

  const orderedPages = resolveOrderedPages(documents, pages, options.scope);
  if (orderedPages.length === 0) {
    throw new Error('目前沒有可匯出的工作紙頁面。');
  }

  const { PDFDocument } = await import('pdf-lib');
  const imageCache = new Map<string, HTMLImageElement>();
  const safeLesson = sanitizeFileName(lessonTitle, '全班工作紙');
  // 批次匯出多學生時採用 1500px 兼顧高清筆跡與檔案體積
  const batchTargetWidth = students.length >= 12 ? 1400 : 1600;

  if (outputMode === 'merged') {
    const mergedDoc = await PDFDocument.create();

    for (let sIdx = 0; sIdx < students.length; sIdx++) {
      const stu = students[sIdx];
      const labelName = options.anonymousMode
        ? `匿名同學 #${String(sIdx + 1).padStart(2, '0')}`
        : stu.displayName;

      onProgress?.({
        studentIndex: sIdx + 1,
        studentTotal: students.length,
        studentLabel: labelName,
        pageDone: 0,
        pageTotal: orderedPages.length,
        phase: 'rendering',
      });

      await appendStudentPagesToPdfDoc({
        pdfDoc: mergedDoc,
        orderedPages,
        lessonTitle,
        labelName,
        zones,
        zoneScoreMap: stu.zoneScoreMap,
        totalEarned: stu.totalEarned,
        totalMax: stu.totalMax,
        studentPageData: stu.studentPageData,
        options,
        imageCache,
        targetWidth: batchTargetWidth,
        onPageProgress: (done, total) => {
          onProgress?.({
            studentIndex: sIdx + 1,
            studentTotal: students.length,
            studentLabel: labelName,
            pageDone: done,
            pageTotal: total,
            phase: 'rendering',
          });
        },
      });
    }

    onProgress?.({
      studentIndex: students.length,
      studentTotal: students.length,
      studentLabel: '正在封裝全班 PDF…',
      pageDone: orderedPages.length,
      pageTotal: orderedPages.length,
      phase: 'packaging',
    });
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    const mergedBytes = await mergedDoc.save();
    const blob = new Blob([mergedBytes as unknown as BlobPart], { type: 'application/pdf' });
    triggerBlobDownload(blob, `${safeLesson}_全班合併_${students.length}人.pdf`);
    return;
  }

  // outputMode === 'zip'
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const usedNames = new Set<string>();

  for (let sIdx = 0; sIdx < students.length; sIdx++) {
    const stu = students[sIdx];
    const labelName = options.anonymousMode
      ? `匿名同學 #${String(sIdx + 1).padStart(2, '0')}`
      : stu.displayName;

    onProgress?.({
      studentIndex: sIdx + 1,
      studentTotal: students.length,
      studentLabel: labelName,
      pageDone: 0,
      pageTotal: orderedPages.length,
      phase: 'rendering',
    });

    const singleDoc = await PDFDocument.create();
    await appendStudentPagesToPdfDoc({
      pdfDoc: singleDoc,
      orderedPages,
      lessonTitle,
      labelName,
      zones,
      zoneScoreMap: stu.zoneScoreMap,
      totalEarned: stu.totalEarned,
      totalMax: stu.totalMax,
      studentPageData: stu.studentPageData,
      options,
      imageCache,
      targetWidth: batchTargetWidth,
      onPageProgress: (done, total) => {
        onProgress?.({
          studentIndex: sIdx + 1,
          studentTotal: students.length,
          studentLabel: labelName,
          pageDone: done,
          pageTotal: total,
          phase: 'rendering',
        });
      },
    });

    const singleBytes = await singleDoc.save();
    const prefix = String(sIdx + 1).padStart(2, '0');
    let baseName = `${prefix}_${sanitizeFileName(labelName, '學生')}`;
    let fileName = `${baseName}.pdf`;
    let dup = 2;
    while (usedNames.has(fileName)) {
      fileName = `${baseName}_${dup++}.pdf`;
    }
    usedNames.add(fileName);
    zip.file(fileName, singleBytes);
  }

  onProgress?.({
    studentIndex: students.length,
    studentTotal: students.length,
    studentLabel: '正在壓縮 ZIP 檔案…',
    pageDone: orderedPages.length,
    pageTotal: orderedPages.length,
    phase: 'packaging',
  });
  await new Promise((resolve) => window.setTimeout(resolve, 0));

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  triggerBlobDownload(zipBlob, `${safeLesson}_全班獨立PDF_${students.length}人.zip`);
}

export interface ExportStudentPdfParams {
  lessonTitle: string;
  studentDisplayName: string;
  documents: readonly LessonDocument[];
  pages: readonly Page[];
  zones?: readonly AnswerZone[];
  zoneScoreMap?: ReadonlyMap<string, number | null>;
  totalEarned?: number | null;
  totalMax?: number;
  studentPageData: readonly StudentPageData[];
  /** 若老師於本功課勾選了「自動附帶錯別字改正頁」，下載 PDF 尾頁自動附上該生本份功課的錯別字改正頁 */
  includeTypoWallAppendix?: boolean;
  onProgress?: (done: number, total: number) => void;
}

/**
 * 學生端「智慧單一版本」一鍵匯出個人 PDF（免學生揀錯版本交上 Google Classroom）：
 * - 未批改：輸出乾淨頁首（姓名＋頁碼）＋原卷＋學生作答
 * - 老師已給分：自動加上頁首「總分＋姓名＋本頁得分」與卷面清爽分色小徽章（無礙眼大框）
 */
export async function exportStudentPdf(params: ExportStudentPdfParams): Promise<void> {
  const zones = params.zones ?? [];
  const zoneScoreMap = params.zoneScoreMap ?? new Map<string, number | null>();
  const hasAnyScore =
    (params.totalEarned !== null && params.totalEarned !== undefined && params.totalEarned > 0) ||
    Array.from(zoneScoreMap.values()).some((v) => v !== null && v > 0);

  return exportGradedPdf({
    lessonTitle: params.lessonTitle,
    studentDisplayName: params.studentDisplayName,
    documents: params.documents,
    pages: params.pages,
    zones,
    zoneScoreMap,
    totalEarned: params.totalEarned ?? null,
    totalMax: params.totalMax ?? 0,
    studentPageData: params.studentPageData,
    options: {
      scope: 'all_docs',
      includeStudentLayer: true,
      includeFeedbackLayer: true,
      includeStickers: true,
      includeScoreBoxes: hasAnyScore,
      includeMasterLayer: true,
      includeHeaderSummary: true,
      includeSidePanel: false,
      anonymousMode: false,
      includeTypoWallAppendix: Boolean(params.includeTypoWallAppendix),
    },
    onProgress: params.onProgress,
  });
}

export interface TermPortfolioLessonEntry {
  lessonTitle: string;
  documents: readonly LessonDocument[];
  pages: readonly Page[];
  zones: readonly AnswerZone[];
  zoneScoreMap: ReadonlyMap<string, number | null>;
  totalEarned: number | null;
  totalMax: number;
  studentPageData: readonly StudentPageData[];
}

/**
 * 學期級「學生全學期作品集 PDF」一鍵合併匯出（家長日／科主任查簿專用）：
 * - 依時間順將該生全學期已繳交／已批改功課全部合併為單一高清 PDF
 * - 每份功課自動帶上該功課專屬頁首（總分或功課名＋學生姓名＋頁碼）及原卷／紅筆／改正層
 */
export async function exportStudentTermPortfolioPdf(params: {
  studentDisplayName: string;
  lessons: readonly TermPortfolioLessonEntry[];
  onProgress?: (lessonIndex: number, totalLessons: number, lessonTitle: string) => void;
}): Promise<void> {
  const validLessons = params.lessons.filter((l) => l.pages.length > 0);
  if (validLessons.length === 0) {
    throw new Error('該學生目前沒有可匯出的已繳交功課頁面。');
  }

  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const imageCache = new Map<string, HTMLImageElement>();

  for (let i = 0; i < validLessons.length; i += 1) {
    const entry = validLessons[i];
    params.onProgress?.(i + 1, validLessons.length, entry.lessonTitle);

    const orderedPages = resolveOrderedPages(entry.documents, entry.pages, 'all_docs', null, null);
    if (orderedPages.length === 0) continue;

    const hasAnyScore =
      (entry.totalEarned !== null && entry.totalEarned > 0) ||
      Array.from(entry.zoneScoreMap.values()).some((v) => v !== null && v > 0);

    await appendStudentPagesToPdfDoc({
      pdfDoc,
      orderedPages,
      lessonTitle: entry.lessonTitle,
      labelName: params.studentDisplayName,
      zones: entry.zones,
      zoneScoreMap: entry.zoneScoreMap,
      totalEarned: entry.totalEarned,
      totalMax: entry.totalMax,
      studentPageData: entry.studentPageData,
      options: {
        scope: 'all_docs',
        includeStudentLayer: true,
        includeFeedbackLayer: true,
        includeStickers: true,
        includeScoreBoxes: hasAnyScore,
        includeMasterLayer: true,
        includeHeaderSummary: true,
        includeSidePanel: false,
        anonymousMode: false,
      },
      imageCache,
    });
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const safeStu = sanitizeFileName(params.studentDisplayName, '學生');
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `${safeStu}_全學期作品集_${dateTag}.pdf`);
}

export interface TypoWallPdfItem {
  lessonTitle: string;
  lessonDate: string;
  page: Page;
  pd: StudentPageData;
  /** 0..1 正規化裁切區域（以錯別字紅框為中心） */
  cropZone: { x: number; y: number; w: number; h: number };
}

/** 從單份功課的頁面與學生資料中擷取全部「□ 錯別字框」裁切項目 */
export function extractLessonTypoWallItems(params: {
  lessonTitle: string;
  lessonDate?: string;
  pages: readonly Page[];
  studentPageData: readonly StudentPageData[];
}): TypoWallPdfItem[] {
  const pageById = new Map(params.pages.map((p) => [p.id, p]));
  const items: TypoWallPdfItem[] = [];
  const dateStr = params.lessonDate ?? new Date().toLocaleDateString('zh-HK');

  for (const pd of params.studentPageData) {
    const page = pageById.get(pd.pageId);
    if (!page) continue;
    for (const st of pd.stickers) {
      const isTypoBox =
        st.presetId === 'sym_typo_box' ||
        st.presetId === 'typo_box' ||
        st.label.trim() === '□' ||
        st.label.includes('錯別字框');
      if (!isTypoBox) continue;
      const wRatio = st.widthRatio ?? 0.036;
      const aspect = Math.max(0.3, page.width / Math.max(1, page.height));
      const hRatio = wRatio * aspect;
      const cropW = Math.min(0.32, Math.max(0.085, wRatio * 2.4));
      const cropH = Math.min(0.32, Math.max(0.065, hRatio * 2.4));
      const cropX = Math.max(0, Math.min(1 - cropW, st.x - cropW / 2));
      const cropY = Math.max(0, Math.min(1 - cropH, st.y - cropH / 2));
      items.push({
        lessonTitle: params.lessonTitle,
        lessonDate: dateStr,
        page,
        pd,
        cropZone: { x: cropX, y: cropY, w: cropW, h: cropH },
      });
    }
  }
  return items;
}

async function appendTypoWallPagesToPdfDoc(params: {
  pdfDoc: import('pdf-lib').PDFDocument;
  studentDisplayName: string;
  items: readonly TypoWallPdfItem[];
  imageCache: Map<string, HTMLImageElement>;
  headerSubtitleSuffix?: string;
  onProgress?: (done: number, total: number) => void;
}): Promise<void> {
  const { pdfDoc, studentDisplayName, items, imageCache, headerSubtitleSuffix = '', onProgress } =
    params;
  if (items.length === 0) return;

  // A4 比例高解析畫布（1654 × 2339 px ≈ 200 DPI）— 5 欄 × 6 列 = 每頁 30 個錯字（慳紙又清晰易寫）
  const PAGE_W = 1654;
  const PAGE_H = 2339;
  const PAD_X = 72;
  const HEADER_H = 168;
  const FOOTER_H = 56;
  const COLS = 5;
  const ROWS = 6;
  const PER_PAGE = COLS * ROWS;
  const GAP_X = 20;
  const GAP_Y = 20;
  const CELL_W = Math.floor((PAGE_W - PAD_X * 2 - GAP_X * (COLS - 1)) / COLS);
  const CELL_H = Math.floor((PAGE_H - HEADER_H - FOOTER_H - GAP_Y * (ROWS - 1)) / ROWS);

  const totalPages = Math.ceil(items.length / PER_PAGE);
  const dateStr = new Date().toLocaleDateString('zh-HK');

  const resolveImage = async (src: string): Promise<HTMLImageElement | null> => {
    const cached = imageCache.get(src);
    if (cached) return cached;
    try {
      const resolvedUrl = await resolveRenderablePageImageUrl(src, 1800);
      let img: HTMLImageElement;
      try {
        img = await loadHtmlImage(resolvedUrl);
      } catch {
        img = await loadImageViaCorsFetch(resolvedUrl);
      }
      imageCache.set(src, img);
      return img;
    } catch {
      return null;
    }
  };

  let processed = 0;
  for (let pIdx = 0; pIdx < totalPages; pIdx += 1) {
    const slice = items.slice(pIdx * PER_PAGE, (pIdx + 1) * PER_PAGE);

    const canvas = document.createElement('canvas');
    canvas.width = PAGE_W;
    canvas.height = PAGE_H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法建立錯字牆 PDF 畫布');

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    ctx.fillStyle = '#FAF6EE';
    ctx.fillRect(0, 0, PAGE_W, HEADER_H - 14);
    ctx.strokeStyle = '#E7DFD1';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(0, HEADER_H - 14);
    ctx.lineTo(PAGE_W, HEADER_H - 14);
    ctx.stroke();

    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#7F291D';
    ctx.font = '800 38px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
    ctx.fillText(`□ ${studentDisplayName} · 手寫錯別字改正頁${headerSubtitleSuffix}`, PAD_X, 34);

    ctx.fillStyle = '#6E6259';
    ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
    ctx.fillText(
      `累計 ${items.length} 個錯別字 · 匯出日期 ${dateStr} · 請於每格下方橫線親手寫上正字，溫故知新！`,
      PAD_X,
      92,
    );

    ctx.textAlign = 'right';
    ctx.fillStyle = '#8C7A6B';
    ctx.font = '700 22px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
    ctx.fillText(`錯字頁 ${pIdx + 1} / ${totalPages}`, PAGE_W - PAD_X, 42);

    for (let idx = 0; idx < slice.length; idx += 1) {
      const item = slice[idx];
      const col = idx % COLS;
      const row = Math.floor(idx / COLS);
      const cellX = PAD_X + col * (CELL_W + GAP_X);
      const cellY = HEADER_H + row * (CELL_H + GAP_Y);

      ctx.save();
      ctx.fillStyle = '#FCF9F6';
      ctx.strokeStyle = '#E6D6CE';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.roundRect(cellX, cellY, CELL_W, CELL_H, 12);
      ctx.fill();
      ctx.stroke();

      const imgPad = 10;
      const imgX = cellX + imgPad;
      const imgY = cellY + imgPad;
      const imgW = CELL_W - imgPad * 2;
      const imgH = CELL_H - 96;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(imgX, imgY, imgW, imgH);

      const srcUrl = item.pd.customBaseImageUrl || item.page.baseImageUrl;
      const img = await resolveImage(srcUrl);
      if (img) {
        const natW = Math.max(1, img.naturalWidth || item.page.width);
        const natH = Math.max(1, img.naturalHeight || item.page.height);
        const sx = item.cropZone.x * natW;
        const sy = item.cropZone.y * natH;
        const sw = Math.max(16, item.cropZone.w * natW);
        const sh = Math.max(16, item.cropZone.h * natH);

        const scale = Math.min(imgW / sw, imgH / sh);
        const drawW = sw * scale;
        const drawH = sh * scale;
        const drawX = imgX + (imgW - drawW) / 2;
        const drawY = imgY + (imgH - drawH) / 2;

        ctx.save();
        ctx.beginPath();
        ctx.rect(imgX, imgY, imgW, imgH);
        ctx.clip();

        ctx.drawImage(img, sx, sy, sw, sh, drawX, drawY, drawW, drawH);

        const fullW = natW * scale;
        const fullH = natH * scale;
        ctx.translate(drawX - sx * scale, drawY - sy * scale);
        const surface = { width: fullW, height: fullH };
        for (const s of item.page.masterStrokes) renderStroke(ctx, s, surface);
        for (const s of item.pd.studentStrokes) renderStroke(ctx, s, surface);
        for (const s of item.pd.feedbackStrokes) renderStroke(ctx, s, surface);
        for (const s of item.pd.correctionStrokes ?? []) renderStroke(ctx, s, surface);
        ctx.restore();

        const boxSize = Math.min(drawW, drawH) * 0.44;
        ctx.strokeStyle = 'rgba(200, 62, 43, 0.78)';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(
          imgX + (imgW - boxSize) / 2,
          imgY + (imgH - boxSize) / 2,
          boxSize,
          boxSize,
        );
      }

      ctx.strokeStyle = '#E8DFD5';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(imgX, imgY, imgW, imgH);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#57534E';
      ctx.font = '700 16px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
      const shortTitle =
        item.lessonTitle.length > 10 ? `${item.lessonTitle.slice(0, 9)}…` : item.lessonTitle;
      ctx.fillText(`#${pIdx * PER_PAGE + idx + 1} ${shortTitle}`, imgX, imgY + imgH + 8);

      const lineY = cellY + CELL_H - 36;
      ctx.fillStyle = '#7F291D';
      ctx.font = '700 18px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
      ctx.fillText('正字：', imgX, lineY - 2);
      ctx.strokeStyle = '#C8A59E';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(imgX + 56, lineY + 20);
      ctx.lineTo(imgX + imgW - 4, lineY + 20);
      ctx.stroke();

      ctx.restore();

      processed += 1;
      onProgress?.(processed, items.length);
    }

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const jpegBytes = Uint8Array.from(atob(jpegDataUrl.split(',')[1]), (c) => c.charCodeAt(0));
    const embedded = await pdfDoc.embedJpg(jpegBytes);
    const pdfPage = pdfDoc.addPage([595.28, 841.89]);
    pdfPage.drawImage(embedded, { x: 0, y: 0, width: 595.28, height: 841.89 });
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * 匯出「學生全學期手寫錯別字檢討牆 PDF」（A4 排版，每頁 30 格 5×6）：
 * - 每格高清裁切出學生手寫原字（連老師紅筆與綠色改正層）＋中央紅框提示＋出處功課名
 * - 格底附「正字：＿＿＿＿」手寫練習橫線，列印俾學生檢討或家長日展示極具震撼力
 */
export async function exportStudentTypoWallPdf(params: {
  studentDisplayName: string;
  items: readonly TypoWallPdfItem[];
  onProgress?: (done: number, total: number) => void;
}): Promise<void> {
  const { studentDisplayName, items, onProgress } = params;
  if (items.length === 0) {
    throw new Error('暫未有「□ 錯別字框」紀錄可供匯出。');
  }

  const { PDFDocument } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();
  const imageCache = new Map<string, HTMLImageElement>();

  await appendTypoWallPagesToPdfDoc({
    pdfDoc,
    studentDisplayName,
    items,
    imageCache,
    onProgress,
  });

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const safeStu = sanitizeFileName(studentDisplayName, '學生');
  const dateTag = new Date().toISOString().slice(0, 10);
  triggerBlobDownload(blob, `${safeStu}_全學期錯別字檢討牆_${dateTag}.pdf`);
}
