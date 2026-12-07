import { EXPORT_MIN_WIDTH_PX } from './constants';
import type {
  NormalizedPoint,
  NormalizedRect,
  PixelPoint,
  PixelRect,
  Size2D,
} from './types';

export {
  aspectCorrectedDistance,
  doesStrokeIntersectRect,
  hitTestRect,
  hitTestSticker,
  hitTestStroke,
  pointToSegmentDistance,
} from './hitTest';

/** 將數值限制在 [0, 1] 歸一化區間 */
export function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

/** 將歸一化矩形裁切限制於 [0, 1] 頁面範圍內 */
export function clampRect01(rect: NormalizedRect): NormalizedRect {
  const x = clamp01(rect.x);
  const y = clamp01(rect.y);
  const maxW = Math.max(0, 1 - x);
  const maxH = Math.max(0, 1 - y);
  const w = Math.min(Math.max(0, rect.w), maxW);
  const h = Math.min(Math.max(0, rect.h), maxH);
  return { x, y, w, h };
}

/** 由拖曳起點與終點建立合法歸一化矩形（支援任意方向拖曳） */
export function normalizeRectFromDrag(
  start: NormalizedPoint,
  end: NormalizedPoint,
): NormalizedRect {
  const x1 = clamp01(start.x);
  const y1 = clamp01(start.y);
  const x2 = clamp01(end.x);
  const y2 = clamp01(end.y);
  return {
    x: Math.min(x1, x2),
    y: Math.min(y1, y2),
    w: Math.abs(x2 - x1),
    h: Math.abs(y2 - y1),
  };
}

// ---------------------------------------------------------------------------
// 歸一化 (0..1) <-> 畫布像素（左上角為原點）
// ---------------------------------------------------------------------------

export function normalizedToPixelPoint(point: NormalizedPoint, surface: Size2D): PixelPoint {
  return {
    x: point.x * surface.width,
    y: point.y * surface.height,
  };
}

export function pixelToNormalizedPoint(point: PixelPoint, surface: Size2D): NormalizedPoint {
  if (surface.width <= 0 || surface.height <= 0) {
    return { x: 0, y: 0 };
  }
  return {
    x: clamp01(point.x / surface.width),
    y: clamp01(point.y / surface.height),
  };
}

export function normalizedToPixelRect(rect: NormalizedRect, surface: Size2D): PixelRect {
  return {
    x: rect.x * surface.width,
    y: rect.y * surface.height,
    w: rect.w * surface.width,
    h: rect.h * surface.height,
  };
}

export function pixelToNormalizedRect(rect: PixelRect, surface: Size2D): NormalizedRect {
  if (surface.width <= 0 || surface.height <= 0) {
    return { x: 0, y: 0, w: 0, h: 0 };
  }
  return clampRect01({
    x: rect.x / surface.width,
    y: rect.y / surface.height,
    w: rect.w / surface.width,
    h: rect.h / surface.height,
  });
}

// ---------------------------------------------------------------------------
// 歸一化 (0..1) -> PDF 座標（pdf-lib 原點在左下角，自動翻轉 Y 軸）
// ---------------------------------------------------------------------------

export function normalizedToPdfPoint(point: NormalizedPoint, pdfPage: Size2D): PixelPoint {
  return {
    x: point.x * pdfPage.width,
    y: (1 - point.y) * pdfPage.height,
  };
}

export function normalizedToPdfRect(rect: NormalizedRect, pdfPage: Size2D): PixelRect {
  const w = rect.w * pdfPage.width;
  const h = rect.h * pdfPage.height;
  return {
    x: rect.x * pdfPage.width,
    y: (1 - rect.y - rect.h) * pdfPage.height,
    w,
    h,
  };
}

/** 計算高清匯出畫布像素尺寸（保證寬度至少 2000px 並維持原始長寬比） */
export function computeExportCanvasSize(
  naturalSize: Size2D,
  minWidthPx: number = EXPORT_MIN_WIDTH_PX,
): Size2D {
  const safeW = Math.max(1, naturalSize.width);
  const safeH = Math.max(1, naturalSize.height);
  const targetWidth = Math.max(safeW, minWidthPx);
  const targetHeight = Math.round((targetWidth / safeW) * safeH);
  return { width: Math.round(targetWidth), height: targetHeight };
}
