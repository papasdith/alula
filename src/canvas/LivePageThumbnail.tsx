import { useEffect, useRef, useState } from 'react';
import { isRubricMetaSticker, type AnswerZone, type Page, type StickerItem, type Stroke } from '@/core';
import { renderStroke } from './LayerRenderer';
import { isPdfPageRef, useResolvedPageImageUrl } from './pdfPageCache';

export interface LivePageThumbnailProps {
  page: Page;
  /** 模式 B：該生獨立掃描頁底圖（支援圖片或 .pdf#page=N 按需縮圖渲染） */
  baseImageUrlOverride?: string | null;
  studentStrokes?: readonly Stroke[];
  feedbackStrokes?: readonly Stroke[];
  correctionStrokes?: readonly Stroke[];
  stickers?: readonly StickerItem[];
  /** 若指定 AnswerZone，則自動裁切放大該答題區（供「全班逐題」模式聚焦該題作答） */
  cropZone?: AnswerZone | null;
  /** 高清大圖模式（供並排投屏講評使用，避免低解析縮圖放大起格） */
  highRes?: boolean;
  /** 點擊縮圖上的快捷印章時即時移除該印章 */
  onRemoveSticker?: (stickerId: string) => void;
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
  correctionStrokes = [],
  stickers = [],
  cropZone = null,
  highRes = false,
  onRemoveSticker,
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

  const rawSourceUrl = baseImageUrlOverride || page.baseImageUrl;
  const { resolvedUrl: resolvedThumbUrl } = useResolvedPageImageUrl(
    rawSourceUrl,
    highRes ? 1400 : 380,
    { enabled: isVisible, priority: highRes ? 'high' : 'low' },
  );
  const [imgRetryCount, setImgRetryCount] = useState(0);
  const [forceRawUrl, setForceRawUrl] = useState(false);

  useEffect(() => {
    setImgRetryCount(0);
    setForceRawUrl(false);
  }, [rawSourceUrl]);

  const rawIsPdf = isPdfPageRef(rawSourceUrl);
  const baseImgSrc = (() => {
    if (rawIsPdf) {
      // 絕不把 .pdf#page=N 直接塞進 <img src>，避免 iPad Safari 顯示破圖問號
      return resolvedThumbUrl || null;
    }
    if (forceRawUrl) return rawSourceUrl;
    return resolvedThumbUrl || rawSourceUrl || null;
  })();

  const finalImgSrc = (() => {
    if (!baseImgSrc) return null;
    if (imgRetryCount === 0 || baseImgSrc.startsWith('data:') || baseImgSrc.startsWith('blob:')) {
      return baseImgSrc;
    }
    const sep = baseImgSrc.includes('?') ? '&' : '?';
    return `${baseImgSrc}${sep}_r=${imgRetryCount}`;
  })();

  const handleImgError = () => {
    // 若快取 blob URL 異常，先立刻切回原網址重試；一般網路瞬斷則自動退避重試 2 次
    if (!rawIsPdf && !forceRawUrl && resolvedThumbUrl && resolvedThumbUrl !== rawSourceUrl) {
      setForceRawUrl(true);
      return;
    }
    if (imgRetryCount >= 2) return;
    const nextRetry = imgRetryCount + 1;
    window.setTimeout(() => {
      setImgRetryCount(nextRetry);
    }, nextRetry === 1 ? 600 : 1600);
  };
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

  const thumbW = highRes ? 1200 : cropZone ? 360 : 220;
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
      for (const s of correctionStrokes) renderStroke(ctx, s, surface);
    } else {
      const surface = { width: thumbW, height: thumbH };
      for (const s of page.masterStrokes) renderStroke(ctx, s, surface);
      for (const s of studentStrokes) renderStroke(ctx, s, surface);
      for (const s of feedbackStrokes) renderStroke(ctx, s, surface);
      for (const s of correctionStrokes) renderStroke(ctx, s, surface);
    }

    ctx.restore();
  }, [page, studentStrokes, feedbackStrokes, correctionStrokes, cropZone, thumbW, thumbH]);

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
      style={
        cropZone
          ? { aspectRatio: `${thumbW} / ${thumbH}` }
          : !finalImgSrc
            ? { aspectRatio: `${naturalSize.w} / ${naturalSize.h}` }
            : undefined
      }
      className={`relative w-full overflow-hidden rounded-lg bg-white ring-1 ring-[#E7DFD1] ${className}`}
    >
      {!finalImgSrc ? (
        <div className="flex h-full min-h-[140px] w-full items-center justify-center bg-[#FAF9F6] text-[11px] font-medium text-[#8A8983]">
          載入頁圖中…
        </div>
      ) : cropImgStyle ? (
        <img
          src={finalImgSrc}
          alt="題目作答縮圖"
          loading="lazy"
          draggable={false}
          onError={handleImgError}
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
          src={finalImgSrc}
          alt="頁面縮圖"
          loading="lazy"
          draggable={false}
          onError={handleImgError}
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

      {/* 在縮圖右上角清晰顯示最新快捷回饋印章（全頁與按題裁切模式皆可見） */}
      {(() => {
        const visibleStickers = cropZone
          ? stickers.filter(
              (s) =>
                s.x >= cropZone.x - 0.06 &&
                s.x <= cropZone.x + cropZone.w + 0.06 &&
                s.y >= cropZone.y - 0.06 &&
                s.y <= cropZone.y + cropZone.h + 0.06,
            )
          : stickers;
        const quickLabels = visibleStickers
          .filter((s) => !isRubricMetaSticker(s) && (s.id.startsWith('stk_q_') || s.category === 'comment'))
          .slice(-2);
        return (
          <>
            {quickLabels.length > 0 && (
              <div className="absolute top-1 right-1 z-10 flex max-w-[90%] flex-wrap justify-end gap-0.5">
                {quickLabels.map((st) =>
                  onRemoveSticker ? (
                    <button
                      key={st.id}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveSticker(st.id);
                      }}
                      title={`點擊移除「${st.label}」印章`}
                      className="inline-flex items-center gap-0.5 truncate rounded-[4px] border border-[#E6E5DF] bg-white/95 px-1.5 py-0.5 text-[9px] font-bold text-[#272A27] shadow-2xs backdrop-blur-xs transition hover:border-[#B55647] hover:bg-[#FCF6F5] hover:text-[#B55647]"
                    >
                      <span>{st.label}</span>
                      <span className="opacity-60">×</span>
                    </button>
                  ) : (
                    <span
                      key={st.id}
                      className="pointer-events-none truncate rounded-[4px] border border-[#E6E5DF] bg-white/92 px-1.5 py-0.5 text-[9px] font-bold text-[#272A27] shadow-2xs backdrop-blur-xs"
                    >
                      {st.label}
                    </span>
                  ),
                )}
              </div>
            )}
            {visibleStickers.length > 0 && quickLabels.length === 0 && !cropZone && (
              <span className="pointer-events-none absolute right-1 bottom-1 rounded-full bg-[#B55647]/90 px-1.5 py-0.5 text-[9px] font-extrabold text-white shadow-2xs">
                🏷 {visibleStickers.length}
              </span>
            )}
          </>
        );
      })()}
    </div>
  );
}
