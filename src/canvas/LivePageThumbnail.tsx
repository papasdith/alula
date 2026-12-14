import { useEffect, useRef, useState } from 'react';
import type { AnswerZone, Page, StickerItem, Stroke } from '@/core';
import { renderStroke } from './LayerRenderer';
import { useResolvedPageImageUrl } from './pdfPageCache';

export interface LivePageThumbnailProps {
  page: Page;
  /** 模式 B：該生獨立掃描頁底圖（支援圖片或 .pdf#page=N 按需縮圖渲染） */
  baseImageUrlOverride?: string | null;
  studentStrokes?: readonly Stroke[];
  feedbackStrokes?: readonly Stroke[];
  stickers?: readonly StickerItem[];
  /** 若指定 AnswerZone，則自動裁切放大該答題區（供「全班逐題」模式聚焦該題作答） */
  cropZone?: AnswerZone | null;
  className?: string;
}

/**
 * 輕量即時縮圖畫布（src/canvas/LivePageThumbnail.tsx）：
 * - 嚴格依底圖真實自然寬高比（naturalWidth / naturalHeight）渲染，絕不拉長壓扁字體
 * - 直接把母版筆跡 + 學生作答 + 老師紅筆即時疊畫到小型 Canvas，跨機即時同步
 */
export function LivePageThumbnail({
  page,
  baseImageUrlOverride = null,
  studentStrokes = [],
  feedbackStrokes = [],
  stickers = [],
  cropZone = null,
  className = '',
}: LivePageThumbnailProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [isVisible, setIsVisible] = useState(false);

  // 僅當縮圖捲動到可視範圍附近（±250px）才觸發 PDF 按需渲染，徹底避免 30×11 頁同時搶佔主執行緒
  useEffect(() => {
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '250px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const { resolvedUrl: resolvedThumbUrl } = useResolvedPageImageUrl(
    baseImageUrlOverride || page.baseImageUrl,
    380,
    { enabled: isVisible, priority: 'low' },
  );
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({
    w: Math.max(1, page.width),
    h: Math.max(1, page.height),
  });

  useEffect(() => {
    setNaturalSize({
      w: Math.max(1, page.width),
      h: Math.max(1, page.height),
    });
  }, [page.id, page.width, page.height]);

  const realAspect = cropZone
    ? (cropZone.h * naturalSize.h) / Math.max(1, cropZone.w * naturalSize.w)
    : naturalSize.h / Math.max(1, naturalSize.w);

  const thumbW = cropZone ? 360 : 220;
  const thumbH = Math.max(48, Math.round(thumbW * realAspect));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, thumbW, thumbH);
    ctx.save();

    if (cropZone) {
      const padX = Math.min(0.02, cropZone.w * 0.05);
      const padY = Math.min(0.02, cropZone.h * 0.05);
      const vx = Math.max(0, cropZone.x - padX);
      const vy = Math.max(0, cropZone.y - padY);
      const vw = Math.min(1 - vx, cropZone.w + padX * 2);
      const vh = Math.min(1 - vy, cropZone.h + padY * 2);

      const fullW = thumbW / Math.max(0.05, vw);
      const fullH = thumbH / Math.max(0.05, vh);
      ctx.translate(-vx * fullW, -vy * fullH);
      const surface = { width: fullW, height: fullH };

      for (const s of page.masterStrokes) renderStroke(ctx, s, surface);
      for (const s of studentStrokes) renderStroke(ctx, s, surface);
      for (const s of feedbackStrokes) renderStroke(ctx, s, surface);
    } else {
      const surface = { width: thumbW, height: thumbH };
      for (const s of page.masterStrokes) renderStroke(ctx, s, surface);
      for (const s of studentStrokes) renderStroke(ctx, s, surface);
      for (const s of feedbackStrokes) renderStroke(ctx, s, surface);
    }

    ctx.restore();
  }, [page, studentStrokes, feedbackStrokes, cropZone, thumbW, thumbH]);

  const cropImgStyle = cropZone
    ? (() => {
        const padX = Math.min(0.02, cropZone.w * 0.05);
        const padY = Math.min(0.02, cropZone.h * 0.05);
        const vx = Math.max(0, cropZone.x - padX);
        const vy = Math.max(0, cropZone.y - padY);
        const vw = Math.min(1 - vx, cropZone.w + padX * 2);
        const vh = Math.min(1 - vy, cropZone.h + padY * 2);
        return {
          width: `${100 / Math.max(0.05, vw)}%`,
          height: `${100 / Math.max(0.05, vh)}%`,
          left: `${(-vx / Math.max(0.05, vw)) * 100}%`,
          top: `${(-vy / Math.max(0.05, vh)) * 100}%`,
        };
      })()
    : null;

  return (
    <div
      ref={containerRef}
      style={cropZone ? { aspectRatio: `${thumbW} / ${thumbH}` } : undefined}
      className={`relative w-full overflow-hidden rounded-lg bg-white ring-1 ring-[#E7DFD1] ${className}`}
    >
      {cropImgStyle ? (
        <img
          src={resolvedThumbUrl || page.baseImageUrl}
          alt="題目作答縮圖"
          loading="lazy"
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
            }
          }}
          style={cropImgStyle}
          className="pointer-events-none absolute max-w-none select-none"
        />
      ) : (
        <img
          src={resolvedThumbUrl || page.baseImageUrl}
          alt="頁面縮圖"
          loading="lazy"
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth > 0 && img.naturalHeight > 0) {
              setNaturalSize({ w: img.naturalWidth, h: img.naturalHeight });
            }
          }}
          className="pointer-events-none block h-auto w-full select-none"
        />
      )}

      <canvas
        ref={canvasRef}
        width={thumbW}
        height={thumbH}
        className="pointer-events-none absolute inset-0 h-full w-full"
      />

      {stickers.length > 0 && !cropZone && (
        <span className="pointer-events-none absolute right-1 bottom-1 rounded-full bg-[#D9381E]/90 px-1.5 py-0.5 text-[9px] font-extrabold text-white shadow-2xs">
          🏷 {stickers.length}
        </span>
      )}
    </div>
  );
}
