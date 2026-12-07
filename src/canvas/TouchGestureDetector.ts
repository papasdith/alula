/**
 * 跨平台螢幕觸控手勢偵測器（不綁死 Apple Pencil，任何平板／觸控筆皆可用）：
 * 1. 雙指輕點紙面 = 復原（Undo）
 * 2. 三指輕點紙面 = 重做（Redo）
 * 3. 開啟「防誤觸」時，另一隻手單指快點紙面兩下 = 秒切「批改筆 ↔ 橡皮擦」
 *
 * 設計重點：
 * - 任何手指移動超過容差（14px）即自動失效，絕不誤觸或干擾雙指捏合縮放與平滑捲動。
 */

export type ScreenGestureResult =
  | 'two_finger_tap'
  | 'three_finger_tap'
  | 'single_double_tap'
  | null;

interface FingerTrack {
  startX: number;
  startY: number;
  maxMove: number;
}

export class TouchGestureDetector {
  private activeFingers = new Map<number, FingerTrack>();
  private sessionStartTime = 0;
  private maxConcurrentFingers = 0;
  private invalidated = false;

  private lastSingleTap: { time: number; x: number; y: number } | null = null;

  onTouchDown(pointerId: number, clientX: number, clientY: number): void {
    const now = Date.now();
    if (this.activeFingers.size === 0) {
      this.sessionStartTime = now;
      this.maxConcurrentFingers = 0;
      this.invalidated = false;
    }
    this.activeFingers.set(pointerId, {
      startX: clientX,
      startY: clientY,
      maxMove: 0,
    });
    if (this.activeFingers.size > this.maxConcurrentFingers) {
      this.maxConcurrentFingers = this.activeFingers.size;
    }
    if (this.maxConcurrentFingers >= 2) {
      // 進入多指操作時清除先前的單指雙點紀錄
      this.lastSingleTap = null;
    }
  }

  onTouchMove(pointerId: number, clientX: number, clientY: number): void {
    const track = this.activeFingers.get(pointerId);
    if (!track) return;
    const dist = Math.hypot(clientX - track.startX, clientY - track.startY);
    if (dist > track.maxMove) {
      track.maxMove = dist;
    }
    const threshold = this.maxConcurrentFingers >= 2 ? 16 : 14;
    if (dist > threshold) {
      this.invalidated = true;
    }
  }

  /** 強制標記本次手勢為移動／縮放，避免釋放時誤觸輕點手勢 */
  invalidate(): void {
    this.invalidated = true;
  }

  onTouchUp(
    pointerId: number,
    clientX: number,
    clientY: number,
    options: { allowSingleDoubleTap: boolean },
  ): ScreenGestureResult {
    const track = this.activeFingers.get(pointerId);
    this.activeFingers.delete(pointerId);

    // 必須等待所有手指都離開紙面才判定完整手勢
    if (this.activeFingers.size > 0) {
      return null;
    }

    const now = Date.now();
    const duration = now - this.sessionStartTime;
    const peakFingers = this.maxConcurrentFingers;
    const wasInvalid = this.invalidated;

    this.maxConcurrentFingers = 0;
    this.invalidated = false;

    if (wasInvalid || !track) {
      this.lastSingleTap = null;
      return null;
    }

    if (peakFingers === 2 && duration <= 320) {
      this.lastSingleTap = null;
      return 'two_finger_tap';
    }

    if (peakFingers === 3 && duration <= 350) {
      this.lastSingleTap = null;
      return 'three_finger_tap';
    }

    if (peakFingers === 1 && duration <= 300 && options.allowSingleDoubleTap) {
      const prev = this.lastSingleTap;
      if (
        prev &&
        now - prev.time <= 420 &&
        Math.hypot(clientX - prev.x, clientY - prev.y) <= 44
      ) {
        this.lastSingleTap = null;
        return 'single_double_tap';
      }
      this.lastSingleTap = { time: now, x: clientX, y: clientY };
      return null;
    }

    this.lastSingleTap = null;
    return null;
  }

  onTouchCancel(pointerId: number): void {
    this.activeFingers.delete(pointerId);
    this.invalidated = true;
    if (this.activeFingers.size === 0) {
      this.maxConcurrentFingers = 0;
      this.invalidated = false;
    }
  }
}
