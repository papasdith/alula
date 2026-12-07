import { hitTestStroke, type NormalizedPoint, type Stroke } from '@/core';

export interface EraseSessionResult {
  initialStrokes: Stroke[];
  finalStrokes: Stroke[];
  changed: boolean;
}

/**
 * 真橡皮擦引擎（§3.3）：
 * 僅針對當前可編輯圖層（Master 或 Feedback）的筆畫陣列進行空間命中移除，
 * 絕不覆蓋白色、不影響底圖／母版／學生作答層，亦不留黑色殘影。
 */
export class StrokeEraser {
  private initialStrokes: Stroke[] = [];
  private currentStrokes: Stroke[] = [];
  private changed = false;
  private active = false;
  private readonly radiusRatioX: number;

  constructor(radiusRatioX = 0.017) {
    this.radiusRatioX = radiusRatioX;
  }

  begin(strokes: readonly Stroke[], point: NormalizedPoint, aspectRatio: number): Stroke[] {
    this.initialStrokes = [...strokes];
    this.currentStrokes = [...strokes];
    this.changed = false;
    this.active = true;
    return this.eraseAt(point, aspectRatio).strokes;
  }

  eraseAt(
    point: NormalizedPoint,
    aspectRatio: number,
  ): { strokes: Stroke[]; didErase: boolean } {
    if (!this.active) return { strokes: this.currentStrokes, didErase: false };
    const beforeLen = this.currentStrokes.length;
    const remaining = this.currentStrokes.filter(
      (stroke) => !hitTestStroke(stroke, point, this.radiusRatioX, aspectRatio),
    );
    const didErase = remaining.length !== beforeLen;
    if (didErase) {
      this.currentStrokes = remaining;
      this.changed = true;
    }
    return { strokes: this.currentStrokes, didErase };
  }

  end(): EraseSessionResult {
    const result: EraseSessionResult = {
      initialStrokes: this.initialStrokes,
      finalStrokes: this.currentStrokes,
      changed: this.changed,
    };
    this.active = false;
    this.initialStrokes = [];
    this.currentStrokes = [];
    this.changed = false;
    return result;
  }

  isActive(): boolean {
    return this.active;
  }
}
