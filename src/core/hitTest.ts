import type {
  NormalizedPoint,
  NormalizedRect,
  StickerItem,
  Stroke,
} from './types';

/**
 * 空間命中測試與距離運算（純幾何數學，零 DOM 依賴）
 * 供 StrokeEraser（真橡皮擦）、StickerController（拖曳／雙擊刪除）與 ZoneCropper 使用。
 */

/** 計算視覺等比空間下的歐氏距離（以頁寬 = 1 為單位，aspectRatio = height / width） */
export function aspectCorrectedDistance(
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspectRatio: number,
): number {
  const dx = a.x - b.x;
  const dy = (a.y - b.y) * aspectRatio;
  return Math.hypot(dx, dy);
}

/** 點 p 到線段 ab 的最短距離（經長寬比修正，以頁寬比例計） */
export function pointToSegmentDistance(
  p: NormalizedPoint,
  a: NormalizedPoint,
  b: NormalizedPoint,
  aspectRatio: number,
): number {
  const px = p.x;
  const py = p.y * aspectRatio;
  const ax = a.x;
  const ay = a.y * aspectRatio;
  const bx = b.x;
  const by = b.y * aspectRatio;

  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;

  if (abLenSq === 0) {
    return Math.hypot(px - ax, py - ay);
  }

  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (py - ay) * aby) / abLenSq));
  const closestX = ax + t * abx;
  const closestY = ay + t * aby;
  return Math.hypot(px - closestX, py - closestY);
}

/**
 * 筆畫命中測試（供真橡皮擦 StrokeEraser 使用）
 * @param stroke 目標筆畫
 * @param point 橡皮擦觸點（歸一化座標）
 * @param eraserRadiusX 橡皮擦半徑（相對於頁寬比例）
 * @param aspectRatio 頁面長寬比（height / width）
 */
export function hitTestStroke(
  stroke: Stroke,
  point: NormalizedPoint,
  eraserRadiusX: number,
  aspectRatio: number,
): boolean {
  const pts = stroke.points;
  if (pts.length === 0) return false;

  const threshold = Math.max(0, eraserRadiusX) + stroke.widthRatio * 0.5;
  const padY = aspectRatio > 0 ? threshold / aspectRatio : threshold;

  // 快速包圍盒過濾（Bounding Box Fast-Reject）
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const pt = pts[i];
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }

  if (
    point.x < minX - threshold ||
    point.x > maxX + threshold ||
    point.y < minY - padY ||
    point.y > maxY + padY
  ) {
    return false;
  }

  if (pts.length === 1) {
    return aspectCorrectedDistance(point, pts[0], aspectRatio) <= threshold;
  }

  for (let i = 0; i < pts.length - 1; i++) {
    if (pointToSegmentDistance(point, pts[i], pts[i + 1], aspectRatio) <= threshold) {
      return true;
    }
  }
  return false;
}

/** 判斷點是否落在歸一化矩形內（可附帶容許邊距） */
export function hitTestRect(
  rect: NormalizedRect,
  point: NormalizedPoint,
  paddingX = 0,
  paddingY = paddingX,
): boolean {
  return (
    point.x >= rect.x - paddingX &&
    point.x <= rect.x + rect.w + paddingX &&
    point.y >= rect.y - paddingY &&
    point.y <= rect.y + rect.h + paddingY
  );
}

/** 貼紙命中測試（以長寬比修正後的圓形半徑判斷，供拖曳與雙擊刪除使用） */
export function hitTestSticker(
  sticker: StickerItem,
  point: NormalizedPoint,
  hitRadiusX: number,
  aspectRatio: number,
): boolean {
  const scale = sticker.scale ?? 1;
  const effectiveRadius = hitRadiusX * scale;
  return (
    aspectCorrectedDistance(point, { x: sticker.x, y: sticker.y }, aspectRatio) <= effectiveRadius
  );
}

/** 檢查筆畫是否與指定矩形相交（供學生端偵測受影響 AnswerZone 以局部重切縮圖） */
export function doesStrokeIntersectRect(stroke: Stroke, rect: NormalizedRect): boolean {
  if (stroke.points.length === 0) return false;

  const rectRight = rect.x + rect.w;
  const rectBottom = rect.y + rect.h;

  for (let i = 0; i < stroke.points.length; i++) {
    const p = stroke.points[i];
    if (p.x >= rect.x && p.x <= rectRight && p.y >= rect.y && p.y <= rectBottom) {
      return true;
    }
    if (i > 0) {
      const prev = stroke.points[i - 1];
      const segMinX = Math.min(prev.x, p.x);
      const segMaxX = Math.max(prev.x, p.x);
      const segMinY = Math.min(prev.y, p.y);
      const segMaxY = Math.max(prev.y, p.y);
      const bboxOverlaps =
        segMaxX >= rect.x && segMinX <= rectRight && segMaxY >= rect.y && segMinY <= rectBottom;
      if (bboxOverlaps && segmentIntersectsRect(prev, p, rect)) {
        return true;
      }
    }
  }
  return false;
}

/** Liang-Barsky 線段與矩形相交判定 */
function segmentIntersectsRect(
  a: NormalizedPoint,
  b: NormalizedPoint,
  rect: NormalizedRect,
): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const p = [-dx, dx, -dy, dy];
  const q = [a.x - rect.x, rect.x + rect.w - a.x, a.y - rect.y, rect.y + rect.h - a.y];

  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return false;
    } else {
      const t = q[i] / p[i];
      if (p[i] < 0) {
        if (t > t1) return false;
        if (t > t0) t0 = t;
      } else {
        if (t < t0) return false;
        if (t < t1) t1 = t;
      }
    }
  }
  return t0 <= t1;
}
