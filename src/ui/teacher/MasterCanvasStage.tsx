import { useEffect, useRef, useState } from 'react';
import {
  hitTestStroke,
  normalizedToPixelPoint,
  normalizeRectFromDrag,
  pixelToNormalizedPoint,
  TEXTBOX_DEFAULTS,
  type AnswerZone,
  type NormalizedPoint,
  type NormalizedRect,
  type Page,
  type Stroke,
  type TextBox,
} from '@/core';
import {
  commitMasterLayerChange,
  createAnswerZoneWithHistory,
} from '@/features/masterWorkspaceFlow';
import { useTeacherStore } from '@/store/useTeacherStore';
import { useToolStore } from '@/store/useToolStore';
import { AnswerZoneOverlay } from './AnswerZoneOverlay';
import { MasterTextOverlay } from './MasterTextOverlay';

interface MasterCanvasStageProps {
  page: Page;
  pageZones: AnswerZone[];
}

function drawStrokeOnCtx(
  ctx: CanvasRenderingContext2D,
  stroke: Stroke,
  width: number,
  height: number,
): void {
  if (stroke.points.length === 0) return;
  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.fillStyle = stroke.color;
  ctx.globalAlpha = stroke.opacity;
  ctx.lineWidth = Math.max(1.5, stroke.widthRatio * width);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.points.length === 1) {
    const pt = normalizedToPixelPoint(stroke.points[0], { width, height });
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, ctx.lineWidth * 0.5, 0, Math.PI * 2);
    ctx.fill();
  } else {
    ctx.beginPath();
    const first = normalizedToPixelPoint(stroke.points[0], { width, height });
    ctx.moveTo(first.x, first.y);
    for (let i = 1; i < stroke.points.length; i++) {
      const pt = normalizedToPixelPoint(stroke.points[i], { width, height });
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Phase 2 母版解題＋框選答題區同頁畫布（Phase 3 將升級為完整 5 層 iPad 畫布引擎）。
 * 筆畫繪製全程直接操作 Canvas 2D Context，pointermove 不觸發 React 重繪。
 */
export function MasterCanvasStage({ page, pageZones }: MasterCanvasStageProps) {
  const activeTool = useToolStore((s) => s.activeTool);
  const color = useToolStore((s) => s.color);
  const penWidthRatio = useToolStore((s) => s.penWidthRatio);
  const highlighterWidthRatio = useToolStore((s) => s.highlighterWidthRatio);

  const selectedZoneId = useTeacherStore((s) => s.selectedZoneId);
  const setSelectedZoneId = useTeacherStore((s) => s.setSelectedZoneId);
  const viewingSchemeZoneId = useTeacherStore((s) => s.viewingSchemeZoneId);
  const setViewingSchemeZoneId = useTeacherStore((s) => s.setViewingSchemeZoneId);
  const setRightInspectorOpen = useTeacherStore((s) => s.setRightInspectorOpen);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const erasingSessionRef = useRef<{ initial: Stroke[]; current: Stroke[]; changed: boolean } | null>(null);
  const zoneDragStartRef = useRef<NormalizedPoint | null>(null);

  const [draftZoneRect, setDraftZoneRect] = useState<NormalizedRect | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);

  const aspectRatio = page.height / Math.max(1, page.width);

  const redrawCanvas = (strokes: Stroke[], liveStroke?: Stroke | null) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    for (const s of strokes) {
      drawStrokeOnCtx(ctx, s, canvas.width, canvas.height);
    }
    if (liveStroke) {
      drawStrokeOnCtx(ctx, liveStroke, canvas.width, canvas.height);
    }
  };

  useEffect(() => {
    redrawCanvas(page.masterStrokes, null);
  }, [page.id, page.masterStrokes, page.width, page.height]);

  const getNormalizedPoint = (e: React.PointerEvent): NormalizedPoint => {
    const el = containerRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    return pixelToNormalizedPoint(
      { x: e.clientX - rect.left, y: e.clientY - rect.top },
      { width: rect.width, height: rect.height },
    );
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const pt = getNormalizedPoint(e);

    if (activeTool === 'zone') {
      e.currentTarget.setPointerCapture(e.pointerId);
      zoneDragStartRef.current = pt;
      setDraftZoneRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      return;
    }

    if (activeTool === 'text') {
      const now = Date.now();
      const newBox: TextBox = {
        id: `txt_${now}`,
        x: Math.min(pt.x, 1 - TEXTBOX_DEFAULTS.widthRatio),
        y: pt.y,
        w: TEXTBOX_DEFAULTS.widthRatio,
        text: '',
        fontSizeRatio: TEXTBOX_DEFAULTS.fontSizeRatio,
        color,
        createdAt: now,
        updatedAt: now,
      };
      commitMasterLayerChange({
        pageId: page.id,
        label: '新增母版文字',
        kind: 'text:add',
        prevStrokes: page.masterStrokes,
        nextStrokes: page.masterStrokes,
        prevTexts: page.masterTexts,
        nextTexts: [...page.masterTexts, newBox],
      });
      setEditingTextId(newBox.id);
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const isHighlight = activeTool === 'highlighter';
      activeStrokeRef.current = {
        id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: isHighlight ? 'highlighter' : 'pen',
        color,
        widthRatio: isHighlight ? highlighterWidthRatio : penWidthRatio,
        opacity: isHighlight ? 0.35 : 1,
        points: [{ ...pt, pressure: e.pressure }],
        createdAt: Date.now(),
      };
      redrawCanvas(page.masterStrokes, activeStrokeRef.current);
      return;
    }

    if (activeTool === 'eraser') {
      e.currentTarget.setPointerCapture(e.pointerId);
      const remaining = page.masterStrokes.filter(
        (s) => !hitTestStroke(s, pt, 0.016, aspectRatio),
      );
      const changed = remaining.length !== page.masterStrokes.length;
      erasingSessionRef.current = { initial: page.masterStrokes, current: remaining, changed };
      if (changed) redrawCanvas(remaining, null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (zoneDragStartRef.current) {
      setDraftZoneRect(normalizeRectFromDrag(zoneDragStartRef.current, getNormalizedPoint(e)));
      return;
    }
    if (activeStrokeRef.current) {
      activeStrokeRef.current.points.push({ ...getNormalizedPoint(e), pressure: e.pressure });
      redrawCanvas(page.masterStrokes, activeStrokeRef.current);
      return;
    }
    if (erasingSessionRef.current) {
      const pt = getNormalizedPoint(e);
      const before = erasingSessionRef.current.current;
      const after = before.filter((s) => !hitTestStroke(s, pt, 0.016, aspectRatio));
      if (after.length !== before.length) {
        erasingSessionRef.current.current = after;
        erasingSessionRef.current.changed = true;
        redrawCanvas(after, null);
      }
    }
  };

  const handlePointerUp = () => {
    if (zoneDragStartRef.current && draftZoneRect) {
      const rect = draftZoneRect;
      zoneDragStartRef.current = null;
      setDraftZoneRect(null);
      if (rect.w >= 0.03 && rect.h >= 0.025) {
        void createAnswerZoneWithHistory(rect);
      }
      return;
    }
    if (activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      commitMasterLayerChange({
        pageId: page.id,
        label: finished.kind === 'highlighter' ? '新增母版螢光筆' : '新增母版筆跡',
        kind: 'stroke:add',
        prevStrokes: page.masterStrokes,
        nextStrokes: [...page.masterStrokes, finished],
        prevTexts: page.masterTexts,
        nextTexts: page.masterTexts,
      });
      return;
    }
    if (erasingSessionRef.current) {
      const session = erasingSessionRef.current;
      erasingSessionRef.current = null;
      if (session.changed) {
        commitMasterLayerChange({
          pageId: page.id,
          label: '擦除母版筆跡',
          kind: 'stroke:erase',
          prevStrokes: session.initial,
          nextStrokes: session.current,
          prevTexts: page.masterTexts,
          nextTexts: page.masterTexts,
        });
      }
    }
  };

  const handleFinishTextEdit = (tb: TextBox, val: string) => {
    setEditingTextId(null);
    if (val.trim() === '') {
      handleDeleteText(tb.id);
    } else if (val !== tb.text) {
      commitMasterLayerChange({
        pageId: page.id,
        label: '修改母版文字',
        kind: 'text:update',
        prevStrokes: page.masterStrokes,
        nextStrokes: page.masterStrokes,
        prevTexts: page.masterTexts,
        nextTexts: page.masterTexts.map((item) =>
          item.id === tb.id ? { ...item, text: val, updatedAt: Date.now() } : item,
        ),
      });
    }
  };

  const handleDeleteText = (id: string) => {
    commitMasterLayerChange({
      pageId: page.id,
      label: '刪除母版文字',
      kind: 'text:delete',
      prevStrokes: page.masterStrokes,
      nextStrokes: page.masterStrokes,
      prevTexts: page.masterTexts,
      nextTexts: page.masterTexts.filter((t) => t.id !== id),
    });
  };

  const cursorClass =
    activeTool === 'text'
      ? 'cursor-text'
      : activeTool === 'select'
        ? 'cursor-default'
        : 'cursor-crosshair';

  return (
    <div className="flex flex-1 flex-col items-center overflow-auto px-4 pt-5 pb-28">
      <div
        ref={containerRef}
        className="relative w-full max-w-[860px] overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-xl"
        style={{ aspectRatio: `${page.width} / ${page.height}` }}
      >
        <img
          src={page.baseImageUrl}
          alt="工作紙底圖"
          draggable={false}
          className="pointer-events-none h-full w-full select-none object-contain"
        />

        <canvas
          ref={canvasRef}
          width={page.width}
          height={page.height}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`draw-surface absolute inset-0 h-full w-full ${cursorClass}`}
        />

        <MasterTextOverlay
          texts={page.masterTexts}
          editingTextId={editingTextId}
          onStartEdit={setEditingTextId}
          onFinishEdit={handleFinishTextEdit}
          onDelete={handleDeleteText}
        />

        <AnswerZoneOverlay
          zones={pageZones}
          selectedZoneId={selectedZoneId}
          viewingSchemeZoneId={viewingSchemeZoneId}
          isZoneMode={activeTool === 'zone'}
          draftZoneRect={draftZoneRect}
          onSelectZone={(id) => {
            setSelectedZoneId(id);
            setRightInspectorOpen(true);
          }}
          onToggleScheme={(id) =>
            setViewingSchemeZoneId(viewingSchemeZoneId === id ? null : id)
          }
        />
      </div>
    </div>
  );
}
