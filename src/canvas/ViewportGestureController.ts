/**
 * 原生級 iPad 雙指捏合縮放（50%–300%）＋ 原生捲動容器平移控制器
 * 與舊版 CSS transform 方案不同，本控制器透過更新「實際紙張佈局闊度 + 原生 scrollLeft/scrollTop」
 * 進行縮放與平移，確保放大至 200%–300% 時絕不切邊、四個角落都能順暢拖曳捲動且筆跡 100% 精準對位。
 */

export const MIN_ZOOM = 0.5;
export const MAX_ZOOM = 3.0;

export function clampZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return 1;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(zoom * 100) / 100));
}

interface TouchPt {
  x: number;
  y: number;
}

export interface PinchUpdatePayload {
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
}

export class ViewportGestureController {
  private touchPointers = new Map<number, TouchPt>();
  private pinchStartDist = 0;
  private pinchStartZoom = 1;
  private pinchStartMid = { x: 0, y: 0 };
  private pinchStartContentAnchor = { x: 0, y: 0 };

  private singlePan: {
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
  } | null = null;

  isPinching(): boolean {
    return this.touchPointers.size >= 2;
  }

  /** 記錄觸控點；回傳 true 代表已進入雙指捏合／平移手勢（應立刻取消誤觸筆畫） */
  onTouchDown(
    pointerId: number,
    clientX: number,
    clientY: number,
    scroller: HTMLElement | null,
    currentZoom: number,
  ): boolean {
    this.touchPointers.set(pointerId, { x: clientX, y: clientY });
    if (this.touchPointers.size >= 2 && scroller) {
      this.singlePan = null;
      this.capturePinchAnchor(scroller, currentZoom);
      return true;
    }
    return false;
  }

  /** 開啟單指原生捲動平移（用於「選取模式」或「Apple Pencil 防誤觸」模式） */
  beginSinglePan(
    pointerId: number,
    clientX: number,
    clientY: number,
    scroller: HTMLElement | null,
  ): void {
    if (!scroller) return;
    this.singlePan = {
      pointerId,
      startX: clientX,
      startY: clientY,
      startScrollLeft: scroller.scrollLeft,
      startScrollTop: scroller.scrollTop,
    };
  }

  onTouchMove(
    pointerId: number,
    clientX: number,
    clientY: number,
    scroller: HTMLElement | null,
  ): PinchUpdatePayload | 'panned' | null {
    if (this.touchPointers.has(pointerId)) {
      this.touchPointers.set(pointerId, { x: clientX, y: clientY });
    }

    if (this.touchPointers.size >= 2 && scroller) {
      const pts = Array.from(this.touchPointers.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const midX = (pts[0].x + pts[1].x) * 0.5;
      const midY = (pts[0].y + pts[1].y) * 0.5;

      const ratio = this.pinchStartDist > 10 ? dist / this.pinchStartDist : 1;
      const nextZoom = clampZoom(this.pinchStartZoom * ratio);
      const zoomScale = nextZoom / this.pinchStartZoom;

      const rect = scroller.getBoundingClientRect();
      const midInViewportX = midX - rect.left;
      const midInViewportY = midY - rect.top;

      // 將捏合焦點鎖定在兩指中點，兼顧同時雙指拖曳平移
      const targetScrollLeft = Math.max(0, this.pinchStartContentAnchor.x * zoomScale - midInViewportX);
      const targetScrollTop = Math.max(0, this.pinchStartContentAnchor.y * zoomScale - midInViewportY);

      return { zoom: nextZoom, scrollLeft: targetScrollLeft, scrollTop: targetScrollTop };
    }

    if (this.singlePan && this.singlePan.pointerId === pointerId && scroller) {
      const dx = clientX - this.singlePan.startX;
      const dy = clientY - this.singlePan.startY;
      scroller.scrollLeft = this.singlePan.startScrollLeft - dx;
      scroller.scrollTop = this.singlePan.startScrollTop - dy;
      return 'panned';
    }

    return null;
  }

  onTouchUp(pointerId: number, scroller: HTMLElement | null, currentZoom: number): void {
    this.touchPointers.delete(pointerId);
    if (this.singlePan?.pointerId === pointerId) {
      this.singlePan = null;
    }
    if (this.touchPointers.size >= 2 && scroller) {
      this.capturePinchAnchor(scroller, currentZoom);
    }
  }

  /** Mac 觸控板雙指捏合（ctrlKey + wheel）並對準游標位置縮放 */
  computeWheelZoom(
    e: WheelEvent,
    scroller: HTMLElement,
    currentZoom: number,
  ): PinchUpdatePayload | null {
    if (!e.ctrlKey && !e.metaKey) return null;
    e.preventDefault();
    const factor = Math.exp(-e.deltaY * 0.005);
    const nextZoom = clampZoom(currentZoom * factor);
    if (nextZoom === currentZoom) return null;

    const rect = scroller.getBoundingClientRect();
    const cursorX = e.clientX - rect.left;
    const cursorY = e.clientY - rect.top;
    const scale = nextZoom / currentZoom;

    return {
      zoom: nextZoom,
      scrollLeft: Math.max(0, (scroller.scrollLeft + cursorX) * scale - cursorX),
      scrollTop: Math.max(0, (scroller.scrollTop + cursorY) * scale - cursorY),
    };
  }

  private capturePinchAnchor(scroller: HTMLElement, currentZoom: number): void {
    const pts = Array.from(this.touchPointers.values());
    if (pts.length < 2) return;
    const rect = scroller.getBoundingClientRect();
    this.pinchStartDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
    this.pinchStartZoom = currentZoom;
    this.pinchStartMid = {
      x: (pts[0].x + pts[1].x) * 0.5,
      y: (pts[0].y + pts[1].y) * 0.5,
    };
    this.pinchStartContentAnchor = {
      x: scroller.scrollLeft + (this.pinchStartMid.x - rect.left),
      y: scroller.scrollTop + (this.pinchStartMid.y - rect.top),
    };
  }
}
