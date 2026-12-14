import { normalizedToPixelPoint, type Size2D, type Stroke } from '@/core';
import { buildSmoothInkOutline } from './strokeSmoothing';

/**
 * 獨立圖層渲染器（src/canvas/LayerRenderer.ts）
 * - 一般畫筆（pen）：使用可變粗幼平滑墨水輪廓 + 二次貝茲閉合曲線，模擬 Apple Notes / GoodNotes 自然筆鋒
 * - 螢光筆（highlighter）：使用單一路徑二次貝茲中點平滑，保持均勻透亮無疊色接縫
 */

function renderUniformBezierStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  surface: Size2D,
  baseLineWidth: number,
): void {
  const pts = stroke.points;
  ctx.lineWidth = Math.max(1.4, baseLineWidth);
  const p0 = normalizedToPixelPoint(pts[0], surface);
  ctx.beginPath();
  ctx.moveTo(p0.x, p0.y);

  if (pts.length === 2) {
    const p1 = normalizedToPixelPoint(pts[1], surface);
    ctx.lineTo(p1.x, p1.y);
  } else {
    for (let i = 1; i < pts.length - 1; i++) {
      const curr = normalizedToPixelPoint(pts[i], surface);
      const next = normalizedToPixelPoint(pts[i + 1], surface);
      const midX = (curr.x + next.x) * 0.5;
      const midY = (curr.y + next.y) * 0.5;
      ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
    }
    const last = normalizedToPixelPoint(pts[pts.length - 1], surface);
    ctx.lineTo(last.x, last.y);
  }

  ctx.stroke();
}

export function renderStroke(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  surface: Size2D,
): void {
  const pts = stroke.points;
  if (pts.length === 0) return;

  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.globalAlpha = stroke.opacity;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  const baseLineWidth = Math.max(1.5, stroke.widthRatio * surface.width);

  if (pts.length === 1) {
    const p0 = normalizedToPixelPoint(pts[0], surface);
    ctx.beginPath();
    ctx.arc(p0.x, p0.y, baseLineWidth * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  // 螢光筆或極短 2 點筆畫：使用均勻中點貝茲路徑（確保半透明無重疊深色接縫）
  if (stroke.kind === 'highlighter' || pts.length === 2) {
    renderUniformBezierStroke(ctx, stroke, surface, baseLineWidth);
    ctx.restore();
    return;
  }

  // 一般書寫筆（pen）：繪製自然壓感／速度粗幼變化之平滑輪廓
  const outline = buildSmoothInkOutline(stroke, surface);
  if (!outline || outline.length < 4) {
    renderUniformBezierStroke(ctx, stroke, surface, baseLineWidth);
    ctx.restore();
    return;
  }

  const len = outline.length;
  const firstMidX = (outline[len - 1].x + outline[0].x) * 0.5;
  const firstMidY = (outline[len - 1].y + outline[0].y) * 0.5;

  ctx.beginPath();
  ctx.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < len; i++) {
    const curr = outline[i];
    const next = outline[(i + 1) % len];
    const midX = (curr.x + next.x) * 0.5;
    const midY = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

export function renderLayerStrokes(
  canvas: HTMLCanvasElement | null,
  strokes: readonly Stroke[],
  liveStroke?: Stroke | null,
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const surface: Size2D = { width: canvas.width, height: canvas.height };
  ctx.clearRect(0, 0, surface.width, surface.height);

  for (let i = 0; i < strokes.length; i++) {
    renderStroke(ctx, strokes[i], surface);
  }
  if (liveStroke) {
    renderStroke(ctx, liveStroke, surface);
  }
}

/**
 * 專供即時書寫疊層（Live Canvas）使用：每次 pointermove 僅重繪正在書寫中的單一條筆畫，
 * 複雜度 O(1)，即使整頁已有數百筆中文字亦保持 120fps 絲滑零掉幀。
 */
export function renderLiveStrokeOnly(
  canvas: HTMLCanvasElement | null,
  liveStroke: Stroke | null,
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const surface: Size2D = { width: canvas.width, height: canvas.height };
  ctx.clearRect(0, 0, surface.width, surface.height);
  if (liveStroke) {
    renderStroke(ctx, liveStroke, surface);
  }
}
