import { describe, expect, it } from 'vitest';
import type { Stroke } from '@/core';
import {
  buildSmoothInkOutline,
  LiveStrokeSmoother,
  quantizeNormalizedPoint,
  simplifyStrokePoints,
} from './strokeSmoothing';

describe('strokeSmoothing', () => {
  it('quantizes normalized coordinates to 4 decimal places and pressure to 3', () => {
    const q = quantizeNormalizedPoint({
      x: 0.12345678,
      y: 0.98765432,
      pressure: 0.654321,
    });
    expect(q.x).toBe(0.1235);
    expect(q.y).toBe(0.9877);
    expect(q.pressure).toBe(0.654);
  });

  it('filters micro-jitter and smooths points via LiveStrokeSmoother', () => {
    const smoother = new LiveStrokeSmoother(0.001);
    const p0 = smoother.reset({ x: 0.1, y: 0.1, pressure: 0.5 });
    expect(p0).toEqual({ x: 0.1, y: 0.1, pressure: 0.5 });

    // Micro jitter below threshold is filtered out
    expect(smoother.push({ x: 0.1002, y: 0.1002, pressure: 0.5 })).toBeNull();

    // Real movement is smoothed smoothly toward target
    const p1 = smoother.push({ x: 0.12, y: 0.1, pressure: 0.8 });
    expect(p1).not.toBeNull();
    expect(p1!.x).toBeGreaterThan(0.1);
    expect(p1!.x).toBeLessThanOrEqual(0.12);
    expect(p1!.pressure).toBeGreaterThan(0.5);
    expect(p1!.pressure).toBeLessThan(0.8);
  });

  it('simplifies collinear points while keeping corners and endpoints', () => {
    const straightLine = [
      { x: 0.1, y: 0.1, pressure: 0.5 },
      { x: 0.105, y: 0.1, pressure: 0.5 },
      { x: 0.11, y: 0.1, pressure: 0.5 },
      { x: 0.115, y: 0.1, pressure: 0.5 },
      { x: 0.12, y: 0.1, pressure: 0.5 },
      // Sharp corner downward
      { x: 0.12, y: 0.13, pressure: 0.5 },
    ];
    const simplified = simplifyStrokePoints(straightLine, 0.0005);
    expect(simplified.length).toBeLessThan(straightLine.length);
    expect(simplified[0]).toEqual({ x: 0.1, y: 0.1, pressure: 0.5 });
    expect(simplified[simplified.length - 1]).toEqual({ x: 0.12, y: 0.13, pressure: 0.5 });
    // Corner at (0.12, 0.1) must be preserved
    expect(simplified.some((p) => p.x === 0.12 && p.y === 0.1)).toBe(true);
  });

  it('builds a valid closed variable-width ink outline for pen strokes', () => {
    const stroke: Stroke = {
      id: 'stk_test',
      kind: 'pen',
      color: '#1C1917',
      widthRatio: 0.004,
      opacity: 1,
      createdAt: Date.now(),
      points: [
        { x: 0.1, y: 0.1, pressure: 0.3 },
        { x: 0.15, y: 0.12, pressure: 0.6 },
        { x: 0.22, y: 0.18, pressure: 0.85 },
        { x: 0.28, y: 0.22, pressure: 0.4 },
      ],
    };
    const outline = buildSmoothInkOutline(stroke, { width: 1600, height: 2200 });
    expect(outline).not.toBeNull();
    expect(outline!.length).toBeGreaterThanOrEqual(10);
    for (const pt of outline!) {
      expect(Number.isFinite(pt.x)).toBe(true);
      expect(Number.isFinite(pt.y)).toBe(true);
    }
  });
});
