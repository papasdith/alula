import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, RotateCcw, Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  getStickerDefinition,
  hitTestStroke,
  normalizeRectFromDrag,
  pixelToNormalizedPoint,
  TEXTBOX_DEFAULTS,
  type AnswerZone,
  type CustomBookmarkTag,
  type CustomCommentSticker,
  type CustomScoreSticker,
  type EditableLayer,
  type NormalizedPoint,
  type NormalizedRect,
  type Page,
  type StickerItem,
  type Stroke,
  type TextBox,
  type ToolType,
} from '@/core';
import { AnswerZoneOverlay } from './AnswerZoneOverlay';
import { renderLayerStrokes } from './LayerRenderer';
import { StickerLayer } from './StickerLayer';
import { StrokeEraser } from './StrokeEraser';
import { TextBoxLayer } from './TextBoxLayer';
import { clampZoom, ViewportGestureController } from './ViewportGestureController';

export interface WorksheetBoardProps {
  page: Page;
  editableLayer: Extract<EditableLayer, 'master' | 'feedback'>;
  activeTool: ToolType;
  color: string;
  penWidthRatio: number;
  highlighterWidthRatio: number;
  activeStampId: string;
  customComments?: CustomCommentSticker[];
  customScoreStamps?: CustomScoreSticker[];
  customBookmarkTags?: CustomBookmarkTag[];
  applePencilOnly: boolean;
  studentStrokes?: Stroke[];
  studentTexts?: TextBox[];
  feedbackStrokes?: Stroke[];
  feedbackTexts?: TextBox[];
  stickers?: StickerItem[];
  zones: AnswerZone[];
  zoneScoreMap?: ReadonlyMap<string, number | null>;
  onZoneScoreChange?: (zoneId: string, score: number | null) => void;
  selectedZoneId: string | null;
  viewingSchemeZoneId: string | null;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  onToggleFullscreen?: () => void;
  isFullscreen?: boolean;
  onSelectZone: (zoneId: string) => void;
  onToggleScheme: (zoneId: string) => void;
  onCreateZone?: (rect: NormalizedRect) => void;
  onCommitStrokes: (prev: Stroke[], next: Stroke[], kind: 'stroke:add' | 'stroke:erase', label: string) => void;
  onCommitTexts: (prev: TextBox[], next: TextBox[], kind: 'text:add' | 'text:move' | 'text:resize' | 'text:update' | 'text:delete', label: string) => void;
  onCommitStickers?: (prev: StickerItem[], next: StickerItem[], kind: 'sticker:add' | 'sticker:move' | 'sticker:delete', label: string) => void;
  /** 框選多物件時一次批次刪除（單一步驟可復原） */
  onBatchDeleteItems?: (payload: { strokeIds: string[]; textIds: string[]; stickerIds: string[] }) => void;
}

function rectsIntersect(a: NormalizedRect, b: NormalizedRect): boolean {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

function getTextBoxBounds(tb: TextBox): NormalizedRect {
  const lineCount = Math.max(1, tb.text.split('\n').length);
  const estH = Math.min(0.45, Math.max(0.045, lineCount * tb.fontSizeRatio * 1.7 + 0.02));
  return { x: tb.x, y: tb.y, w: tb.w, h: estH };
}

function getStrokeBounds(stroke: Stroke): NormalizedRect | null {
  if (stroke.points.length === 0) return null;
  let minX = 1;
  let minY = 1;
  let maxX = 0;
  let maxY = 0;
  for (const pt of stroke.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y > maxY) maxY = pt.y;
  }
  const pad = Math.max(0.012, stroke.widthRatio * 1.4);
  const x = Math.max(0, minX - pad);
  const y = Math.max(0, minY - pad);
  const w = Math.min(1 - x, Math.max(0.03, maxX - minX + pad * 2));
  const h = Math.min(1 - y, Math.max(0.025, maxY - minY + pad * 2));
  return { x, y, w, h };
}

/**
 * 單頁 5 層畫布引擎：
 * - 選取模式（select）支援點擊任意物件（筆觸 Stroke、貼紙 Sticker、文字框 TextBox）並立即出現「刪除」按鈕
 * - 嚴格鎖定 activePointerId，Apple Pencil 書寫時完全忽略手掌觸控，絕不斷筆或誤選頁面
 * - 真寬度縮放（50%–300%），放大後四個角落皆可平滑捲動
 */
export function WorksheetBoard({
  page,
  editableLayer,
  activeTool,
  color,
  penWidthRatio,
  highlighterWidthRatio,
  activeStampId,
  customComments = [],
  customScoreStamps = [],
  customBookmarkTags = [],
  applePencilOnly,
  studentStrokes = [],
  studentTexts = [],
  feedbackStrokes = [],
  feedbackTexts = [],
  stickers = [],
  zones,
  zoneScoreMap,
  onZoneScoreChange,
  selectedZoneId,
  viewingSchemeZoneId,
  zoom,
  onZoomChange,
  onToggleFullscreen,
  isFullscreen = false,
  onSelectZone,
  onToggleScheme,
  onCreateZone,
  onCommitStrokes,
  onCommitTexts,
  onCommitStickers,
  onBatchDeleteItems,
}: WorksheetBoardProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const masterCanvasRef = useRef<HTMLCanvasElement>(null);
  const studentCanvasRef = useRef<HTMLCanvasElement>(null);
  const feedbackCanvasRef = useRef<HTMLCanvasElement>(null);

  const [viewportWidth, setViewportWidth] = useState(960);
  const [draftZoneRect, setDraftZoneRect] = useState<NormalizedRect | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<NormalizedRect | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [multiSelectedTextIds, setMultiSelectedTextIds] = useState<string[]>([]);
  const [multiSelectedStickerIds, setMultiSelectedStickerIds] = useState<string[]>([]);

  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const selectTapOriginRef = useRef<{ x: number; y: number } | null>(null);
  const marqueeStartRef = useRef<NormalizedPoint | null>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const eraserRef = useRef(new StrokeEraser(0.018));
  const zoneDragStartRef = useRef<NormalizedPoint | null>(null);
  const gestureRef = useRef(new ViewportGestureController());
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);

  const activeCanvasRef = editableLayer === 'master' ? masterCanvasRef : feedbackCanvasRef;
  const activeStrokes = editableLayer === 'master' ? page.masterStrokes : feedbackStrokes;
  const activeTexts = editableLayer === 'master' ? page.masterTexts : feedbackTexts;

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0) setViewportWidth(el.clientWidth);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = activeCanvasRef.current;
    if (!canvas) return;
    const preventSafariSelect = (e: TouchEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      if (activeTool !== 'select' || !applePencilOnly || e.touches.length >= 2) {
        e.preventDefault();
      }
    };
    canvas.addEventListener('touchstart', preventSafariSelect, { passive: false });
    canvas.addEventListener('touchmove', preventSafariSelect, { passive: false });
    return () => {
      canvas.removeEventListener('touchstart', preventSafariSelect);
      canvas.removeEventListener('touchmove', preventSafariSelect);
    };
  }, [activeCanvasRef, activeTool, applePencilOnly, page.id]);

  useLayoutEffect(() => {
    const pending = pendingScrollRef.current;
    const scroller = scrollerRef.current;
    if (pending && scroller) {
      scroller.scrollLeft = pending.left;
      scroller.scrollTop = pending.top;
      pendingScrollRef.current = null;
    }
  }, [zoom]);

  useEffect(() => {
    if (scrollerRef.current) {
      scrollerRef.current.scrollTop = 0;
      scrollerRef.current.scrollLeft = 0;
    }
    setSelectedTextId(null);
    setEditingTextId(null);
    setSelectedStickerId(null);
    setSelectedStrokeIds([]);
    setMultiSelectedTextIds([]);
    setMultiSelectedStickerIds([]);
    setMarqueeRect(null);
  }, [page.id]);

  // 離開選取模式時清除框選狀態
  useEffect(() => {
    if (activeTool !== 'select') {
      setSelectedStrokeIds([]);
      setMultiSelectedTextIds([]);
      setMultiSelectedStickerIds([]);
      setMarqueeRect(null);
    }
  }, [activeTool]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const onWheel = (e: WheelEvent) => {
      const update = gestureRef.current.computeWheelZoom(e, scroller, zoom);
      if (update) {
        pendingScrollRef.current = { left: update.scrollLeft, top: update.scrollTop };
        onZoomChange(update.zoom);
      }
    };
    scroller.addEventListener('wheel', onWheel, { passive: false });
    return () => scroller.removeEventListener('wheel', onWheel);
  }, [zoom, onZoomChange]);

  const clearMultiSelection = useCallback(() => {
    setSelectedStrokeIds([]);
    setMultiSelectedTextIds([]);
    setMultiSelectedStickerIds([]);
  }, []);

  const deleteCurrentSelection = useCallback(() => {
    const strokeIds = selectedStrokeIds;
    const textIds =
      multiSelectedTextIds.length > 0
        ? multiSelectedTextIds
        : selectedTextId
          ? [selectedTextId]
          : [];
    const stickerIds =
      multiSelectedStickerIds.length > 0
        ? multiSelectedStickerIds
        : selectedStickerId
          ? [selectedStickerId]
          : [];

    const total = strokeIds.length + textIds.length + stickerIds.length;
    if (total === 0) return;

    setSelectedTextId(null);
    setSelectedStickerId(null);
    clearMultiSelection();

    if (onBatchDeleteItems) {
      onBatchDeleteItems({ strokeIds, textIds, stickerIds });
      return;
    }

    if (strokeIds.length > 0) {
      const idSet = new Set(strokeIds);
      onCommitStrokes(
        activeStrokes,
        activeStrokes.filter((s) => !idSet.has(s.id)),
        'stroke:erase',
        `刪除 ${strokeIds.length} 條筆跡`,
      );
    }
    if (textIds.length > 0) {
      const idSet = new Set(textIds);
      onCommitTexts(
        activeTexts,
        activeTexts.filter((t) => !idSet.has(t.id)),
        'text:delete',
        `刪除 ${textIds.length} 個文字框`,
      );
    }
    if (stickerIds.length > 0 && onCommitStickers) {
      const idSet = new Set(stickerIds);
      onCommitStickers(
        stickers,
        stickers.filter((s) => !idSet.has(s.id)),
        'sticker:delete',
        `刪除 ${stickerIds.length} 張貼紙`,
      );
    }
  }, [
    selectedStrokeIds,
    multiSelectedTextIds,
    multiSelectedStickerIds,
    selectedTextId,
    selectedStickerId,
    clearMultiSelection,
    onBatchDeleteItems,
    activeStrokes,
    activeTexts,
    stickers,
    onCommitStrokes,
    onCommitTexts,
    onCommitStickers,
  ]);

  // 鍵盤 Delete / Backspace 支援刪除單選或框選的全部物件（筆跡、貼紙、文字框）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const hasAny =
        selectedStrokeIds.length > 0 ||
        multiSelectedTextIds.length > 0 ||
        multiSelectedStickerIds.length > 0 ||
        Boolean(selectedStickerId) ||
        Boolean(selectedTextId);
      if (!hasAny) return;
      e.preventDefault();
      deleteCurrentSelection();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    selectedStrokeIds,
    multiSelectedTextIds,
    multiSelectedStickerIds,
    selectedStickerId,
    selectedTextId,
    deleteCurrentSelection,
  ]);

  const baseFitWidth = isFullscreen
    ? Math.max(320, Math.round(viewportWidth * 0.94))
    : Math.max(320, Math.min(960, Math.round(viewportWidth * 0.9)));
  const actualPaperWidth = Math.round(baseFitWidth * zoom);
  const aspectRatio = page.height / Math.max(1, page.width);

  useEffect(() => {
    renderLayerStrokes(masterCanvasRef.current, page.masterStrokes);
  }, [page.id, page.masterStrokes, page.width, page.height]);

  useEffect(() => {
    renderLayerStrokes(studentCanvasRef.current, studentStrokes);
  }, [page.id, studentStrokes, page.width, page.height]);

  useEffect(() => {
    renderLayerStrokes(feedbackCanvasRef.current, feedbackStrokes);
  }, [page.id, feedbackStrokes, page.width, page.height]);

  const selectionSummary = useMemo(() => {
    const rects: NormalizedRect[] = [];
    for (const sid of selectedStrokeIds) {
      const s = activeStrokes.find((item) => item.id === sid);
      const b = s ? getStrokeBounds(s) : null;
      if (b) rects.push(b);
    }
    for (const tid of multiSelectedTextIds) {
      const t = activeTexts.find((item) => item.id === tid);
      if (t) rects.push(getTextBoxBounds(t));
    }
    for (const stId of multiSelectedStickerIds) {
      const st = stickers.find((item) => item.id === stId);
      if (st) rects.push({ x: Math.max(0, st.x - 0.04), y: Math.max(0, st.y - 0.025), w: 0.08, h: 0.05 });
    }
    const count =
      selectedStrokeIds.length + multiSelectedTextIds.length + multiSelectedStickerIds.length;
    if (rects.length === 0 || count === 0) return null;
    let minX = 1;
    let minY = 1;
    let maxX = 0;
    let maxY = 0;
    for (const r of rects) {
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.w > maxX) maxX = r.x + r.w;
      if (r.y + r.h > maxY) maxY = r.y + r.h;
    }
    return {
      count,
      box: {
        x: Math.max(0, minX),
        y: Math.max(0, minY),
        w: Math.min(1 - Math.max(0, minX), Math.max(0.03, maxX - minX)),
        h: Math.min(1 - Math.max(0, minY), Math.max(0.025, maxY - minY)),
      },
    };
  }, [selectedStrokeIds, multiSelectedTextIds, multiSelectedStickerIds, activeStrokes, activeTexts, stickers]);

  const getPaperRect = useCallback(() => paperRef.current?.getBoundingClientRect() ?? null, []);

  const toNormalized = (clientX: number, clientY: number): NormalizedPoint => {
    const rect = getPaperRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return { x: 0, y: 0 };
    return pixelToNormalizedPoint(
      { x: clientX - rect.left, y: clientY - rect.top },
      { width: rect.width, height: rect.height },
    );
  };

  const abortTouchStrokeForPinch = () => {
    if (activePointerTypeRef.current === 'pen') return;
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;
    if (activeStrokeRef.current) {
      activeStrokeRef.current = null;
      renderLayerStrokes(activeCanvasRef.current, activeStrokes, null);
    }
    if (eraserRef.current.isActive()) {
      eraserRef.current.end();
      renderLayerStrokes(activeCanvasRef.current, activeStrokes, null);
    }
    if (zoneDragStartRef.current) {
      zoneDragStartRef.current = null;
      setDraftZoneRect(null);
    }
    if (marqueeStartRef.current) {
      marqueeStartRef.current = null;
      setMarqueeRect(null);
    }
  };

  const trySelectStrokeAt = (pt: NormalizedPoint) => {
    for (let i = activeStrokes.length - 1; i >= 0; i--) {
      if (hitTestStroke(activeStrokes[i], pt, 0.02, aspectRatio)) {
        setSelectedStrokeIds([activeStrokes[i].id]);
        setMultiSelectedTextIds([]);
        setMultiSelectedStickerIds([]);
        setSelectedTextId(null);
        setSelectedStickerId(null);
        return true;
      }
    }
    clearMultiSelection();
    return false;
  };

  const applyMarqueeSelection = (rect: NormalizedRect) => {
    const matchedStrokes = activeStrokes
      .filter((s) => {
        const b = getStrokeBounds(s);
        return b ? rectsIntersect(b, rect) : false;
      })
      .map((s) => s.id);
    const matchedTexts = activeTexts
      .filter((t) => rectsIntersect(getTextBoxBounds(t), rect))
      .map((t) => t.id);
    const matchedStickers =
      editableLayer === 'feedback'
        ? stickers
            .filter(
              (st) =>
                st.x >= rect.x &&
                st.x <= rect.x + rect.w &&
                st.y >= rect.y &&
                st.y <= rect.y + rect.h,
            )
            .map((st) => st.id)
        : [];

    const total = matchedStrokes.length + matchedTexts.length + matchedStickers.length;
    if (total === 0) {
      clearMultiSelection();
      setSelectedTextId(null);
      setSelectedStickerId(null);
      return;
    }

    // 單一貼紙或單一文字框時自動轉為單選（方便直接拖移或編輯）
    if (total === 1 && matchedStickers.length === 1) {
      clearMultiSelection();
      setSelectedTextId(null);
      setSelectedStickerId(matchedStickers[0]);
      return;
    }
    if (total === 1 && matchedTexts.length === 1) {
      clearMultiSelection();
      setSelectedStickerId(null);
      setSelectedTextId(matchedTexts[0]);
      return;
    }

    setSelectedTextId(null);
    setSelectedStickerId(null);
    setSelectedStrokeIds(matchedStrokes);
    setMultiSelectedTextIds(matchedTexts);
    setMultiSelectedStickerIds(matchedStickers);
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctrl = gestureRef.current;
    const scroller = scrollerRef.current;

    if (e.pointerType === 'touch' && activePointerTypeRef.current === 'pen') return;

    if (e.pointerType === 'touch') {
      const enteredPinch = ctrl.onTouchDown(e.pointerId, e.clientX, e.clientY, scroller, zoom);
      if (enteredPinch) {
        e.currentTarget.setPointerCapture(e.pointerId);
        abortTouchStrokeForPinch();
        return;
      }
      if (applePencilOnly) {
        e.currentTarget.setPointerCapture(e.pointerId);
        ctrl.beginSinglePan(e.pointerId, e.clientX, e.clientY, scroller);
        if (activeTool === 'select') {
          selectTapOriginRef.current = { x: e.clientX, y: e.clientY };
        }
        return;
      }
    }

    if (e.button !== 0 && e.pointerType === 'mouse') return;

    if (editingTextId) {
      setEditingTextId(null);
      return;
    }

    const pt = toNormalized(e.clientX, e.clientY);

    // 選取模式：支援單點選取單條筆跡，或拖曳拉出「框選範圍」批次選取筆跡／貼紙／文字
    if (activeTool === 'select') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      setSelectedTextId(null);
      setSelectedStickerId(null);
      clearMultiSelection();
      marqueeStartRef.current = pt;
      setMarqueeRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      return;
    }

    setSelectedTextId(null);
    setSelectedStickerId(null);
    clearMultiSelection();

    if (activeTool === 'zone' && editableLayer === 'master') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      zoneDragStartRef.current = pt;
      setDraftZoneRect({ x: pt.x, y: pt.y, w: 0, h: 0 });
      return;
    }

    if (activeTool === 'stamp' && editableLayer === 'feedback' && onCommitStickers) {
      e.preventDefault();
      const customCmt = customComments.find((c) => c.id === activeStampId);
      if (customCmt) {
        const item: StickerItem = {
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          presetId: customCmt.id,
          category: 'comment',
          label: customCmt.text,
          x: pt.x,
          y: pt.y,
          createdAt: Date.now(),
        };
        onCommitStickers(stickers, [...stickers, item], 'sticker:add', `蓋印貼紙「${customCmt.text}」`);
        return;
      }

      const customScore = customScoreStamps.find((s) => s.id === activeStampId);
      if (customScore) {
        const item: StickerItem = {
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          presetId: customScore.id,
          category: 'score',
          label: customScore.label,
          points: customScore.points,
          x: pt.x,
          y: pt.y,
          createdAt: Date.now(),
        };
        onCommitStickers(stickers, [...stickers, item], 'sticker:add', `蓋印分數 ${customScore.label}`);
        return;
      }

      const customTag = customBookmarkTags.find((t) => t.id === activeStampId);
      if (customTag) {
        const item: StickerItem = {
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          presetId: customTag.id,
          category: 'tag',
          label: customTag.label,
          x: pt.x,
          y: pt.y,
          createdAt: Date.now(),
        };
        onCommitStickers(stickers, [...stickers, item], 'sticker:add', `蓋印書籤「${customTag.label}」`);
        return;
      }

      const def = getStickerDefinition(activeStampId);
      if (!def) return;
      const item: StickerItem = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        presetId: def.id,
        category: def.category,
        label: def.label,
        ...(def.points !== undefined ? { points: def.points } : {}),
        x: pt.x,
        y: pt.y,
        createdAt: Date.now(),
      };
      onCommitStickers(stickers, [...stickers, item], 'sticker:add', `蓋印貼紙 ${def.label}`);
      return;
    }

    if (activeTool === 'text') {
      e.preventDefault();
      const now = Date.now();
      const box: TextBox = {
        id: `txt_${now}`,
        x: Math.max(0.02, Math.min(pt.x, 1 - TEXTBOX_DEFAULTS.widthRatio - 0.02)),
        y: Math.max(0.02, Math.min(pt.y, 0.92)),
        w: TEXTBOX_DEFAULTS.widthRatio,
        text: '',
        fontSizeRatio: TEXTBOX_DEFAULTS.fontSizeRatio,
        color,
        createdAt: now,
        updatedAt: now,
      };
      onCommitTexts(activeTexts, [...activeTexts, box], 'text:add', '新增文字框');
      setSelectedTextId(box.id);
      setEditingTextId(box.id);
      return;
    }

    if (activeTool === 'pen' || activeTool === 'highlighter') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      const isHighlight = activeTool === 'highlighter';
      activeStrokeRef.current = {
        id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: isHighlight ? 'highlighter' : 'pen',
        color,
        widthRatio: isHighlight ? highlighterWidthRatio : penWidthRatio,
        opacity: isHighlight ? 0.34 : 1,
        points: [{ ...pt, pressure: e.pressure }],
        createdAt: Date.now(),
      };
      renderLayerStrokes(activeCanvasRef.current, activeStrokes, activeStrokeRef.current);
      return;
    }

    if (activeTool === 'eraser') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      activePointerIdRef.current = e.pointerId;
      activePointerTypeRef.current = e.pointerType;
      const after = eraserRef.current.begin(activeStrokes, pt, aspectRatio);
      renderLayerStrokes(activeCanvasRef.current, after, null);
    }
  };

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch' && activePointerTypeRef.current === 'pen') return;

    if (e.pointerType === 'touch' && activePointerIdRef.current !== e.pointerId) {
      const res = gestureRef.current.onTouchMove(e.pointerId, e.clientX, e.clientY, scrollerRef.current);
      if (res === 'panned') return;
      if (res) {
        pendingScrollRef.current = { left: res.scrollLeft, top: res.scrollTop };
        onZoomChange(res.zoom);
        return;
      }
    }

    if (activePointerIdRef.current !== e.pointerId) return;

    if (marqueeStartRef.current) {
      setMarqueeRect(normalizeRectFromDrag(marqueeStartRef.current, toNormalized(e.clientX, e.clientY)));
      return;
    }

    if (zoneDragStartRef.current) {
      setDraftZoneRect(normalizeRectFromDrag(zoneDragStartRef.current, toNormalized(e.clientX, e.clientY)));
      return;
    }

    if (activeStrokeRef.current) {
      const nativeEv = e.nativeEvent as PointerEvent;
      const coalesced =
        typeof nativeEv.getCoalescedEvents === 'function' ? nativeEv.getCoalescedEvents() : [];
      if (coalesced.length > 0) {
        for (const ce of coalesced) {
          activeStrokeRef.current.points.push({
            ...toNormalized(ce.clientX, ce.clientY),
            pressure: ce.pressure,
          });
        }
      } else {
        activeStrokeRef.current.points.push({ ...toNormalized(e.clientX, e.clientY), pressure: e.pressure });
      }
      renderLayerStrokes(activeCanvasRef.current, activeStrokes, activeStrokeRef.current);
      return;
    }

    if (eraserRef.current.isActive()) {
      const { strokes, didErase } = eraserRef.current.eraseAt(toNormalized(e.clientX, e.clientY), aspectRatio);
      if (didErase) renderLayerStrokes(activeCanvasRef.current, strokes, null);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') {
      gestureRef.current.onTouchUp(e.pointerId, scrollerRef.current, zoom);
      // 選取模式下單指輕點（非拖曳捲動）即可點選該處筆跡並顯示刪除按鈕
      if (activeTool === 'select' && selectTapOriginRef.current) {
        const dist = Math.hypot(
          e.clientX - selectTapOriginRef.current.x,
          e.clientY - selectTapOriginRef.current.y,
        );
        selectTapOriginRef.current = null;
        if (dist < 8) {
          trySelectStrokeAt(toNormalized(e.clientX, e.clientY));
        }
      }
    }

    if (activePointerIdRef.current !== e.pointerId) return;
    activePointerIdRef.current = null;
    activePointerTypeRef.current = null;

    if (marqueeStartRef.current) {
      const rect = marqueeRect;
      marqueeStartRef.current = null;
      setMarqueeRect(null);
      if (!rect || (rect.w < 0.015 && rect.h < 0.015)) {
        trySelectStrokeAt(toNormalized(e.clientX, e.clientY));
      } else {
        applyMarqueeSelection(rect);
      }
      return;
    }

    if (zoneDragStartRef.current && draftZoneRect) {
      const rect = draftZoneRect;
      zoneDragStartRef.current = null;
      setDraftZoneRect(null);
      if (rect.w >= 0.03 && rect.h >= 0.02 && onCreateZone) onCreateZone(rect);
      return;
    }
    if (activeStrokeRef.current) {
      const finished = activeStrokeRef.current;
      activeStrokeRef.current = null;
      onCommitStrokes(
        activeStrokes,
        [...activeStrokes, finished],
        'stroke:add',
        finished.kind === 'highlighter' ? '新增螢光筆' : '新增筆跡',
      );
      return;
    }
    if (eraserRef.current.isActive()) {
      const res = eraserRef.current.end();
      if (res.changed) onCommitStrokes(res.initialStrokes, res.finalStrokes, 'stroke:erase', '擦除筆跡');
    }
  };

  const stepZoomAnchored = (nextZoomRaw: number) => {
    const nextZoom = clampZoom(nextZoomRaw);
    const scroller = scrollerRef.current;
    if (scroller && nextZoom !== zoom) {
      const cx = scroller.clientWidth * 0.5;
      const cy = scroller.clientHeight * 0.35;
      const scale = nextZoom / zoom;
      pendingScrollRef.current = {
        left: Math.max(0, (scroller.scrollLeft + cx) * scale - cx),
        top: Math.max(0, (scroller.scrollTop + cy) * scale - cy),
      };
    }
    onZoomChange(nextZoom);
  };

  const cursorClass =
    activeTool === 'select' ? 'cursor-default' : activeTool === 'text' ? 'cursor-text' : 'cursor-crosshair';

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F2F2F7]">
      <div
        ref={scrollerRef}
        className="flex-1 select-none overflow-auto px-3 pt-7 pb-32 [-webkit-overflow-scrolling:touch]"
      >
        <div className="mx-auto w-fit">
          <div
            ref={paperRef}
            style={{ width: `${actualPaperWidth}px` }}
            className="paper-no-select relative shrink-0 overflow-visible rounded-xl bg-white shadow-[0_8px_30px_rgba(30,58,95,0.10)] ring-1 ring-slate-300/70"
          >
            <img
              src={page.baseImageUrl}
              alt="工作紙底圖"
              draggable={false}
              className="pointer-events-none block h-auto w-full select-none rounded-xl"
            />

            <canvas
              ref={masterCanvasRef}
              width={page.width}
              height={page.height}
              onPointerDown={editableLayer === 'master' ? handleCanvasPointerDown : undefined}
              onPointerMove={editableLayer === 'master' ? handleCanvasPointerMove : undefined}
              onPointerUp={editableLayer === 'master' ? handleCanvasPointerUp : undefined}
              onPointerCancel={editableLayer === 'master' ? handleCanvasPointerUp : undefined}
              className={`draw-surface absolute inset-0 h-full w-full ${
                editableLayer === 'master' ? `z-10 ${cursorClass}` : 'pointer-events-none z-5'
              }`}
            />
            <TextBoxLayer
              texts={page.masterTexts}
              editable={editableLayer === 'master' && (activeTool === 'select' || activeTool === 'text')}
              paperWidthPx={actualPaperWidth}
              selectedTextId={editableLayer === 'master' ? selectedTextId : null}
              selectedTextIds={editableLayer === 'master' ? multiSelectedTextIds : []}
              editingTextId={editableLayer === 'master' ? editingTextId : null}
              zIndexClass={editableLayer === 'master' ? 'z-15' : 'z-6'}
              onSelect={(id) => {
                setSelectedTextId(id);
                if (id) clearMultiSelection();
              }}
              onStartEdit={setEditingTextId}
              onEndEdit={() => setEditingTextId(null)}
              onCommitChange={onCommitTexts}
              getPaperRect={getPaperRect}
            />

            {editableLayer === 'feedback' && (
              <>
                <canvas
                  ref={studentCanvasRef}
                  width={page.width}
                  height={page.height}
                  className="pointer-events-none absolute inset-0 z-8 h-full w-full"
                />
                <TextBoxLayer
                  texts={studentTexts}
                  editable={false}
                  paperWidthPx={actualPaperWidth}
                  selectedTextId={null}
                  editingTextId={null}
                  zIndexClass="z-9"
                  onSelect={() => {}}
                  onStartEdit={() => {}}
                  onEndEdit={() => {}}
                  onCommitChange={() => {}}
                  getPaperRect={getPaperRect}
                />
                <canvas
                  ref={feedbackCanvasRef}
                  width={page.width}
                  height={page.height}
                  onPointerDown={handleCanvasPointerDown}
                  onPointerMove={handleCanvasPointerMove}
                  onPointerUp={handleCanvasPointerUp}
                  onPointerCancel={handleCanvasPointerUp}
                  className={`draw-surface absolute inset-0 z-12 h-full w-full ${cursorClass}`}
                />
                <TextBoxLayer
                  texts={feedbackTexts}
                  editable={activeTool === 'select' || activeTool === 'text'}
                  paperWidthPx={actualPaperWidth}
                  selectedTextId={selectedTextId}
                  selectedTextIds={multiSelectedTextIds}
                  editingTextId={editingTextId}
                  zIndexClass="z-16"
                  onSelect={(id) => {
                    setSelectedTextId(id);
                    if (id) {
                      clearMultiSelection();
                      setSelectedStickerId(null);
                    }
                  }}
                  onStartEdit={setEditingTextId}
                  onEndEdit={() => setEditingTextId(null)}
                  onCommitChange={onCommitTexts}
                  getPaperRect={getPaperRect}
                />
                <StickerLayer
                  stickers={stickers}
                  editable
                  allowDrag={activeTool === 'select'}
                  selectedStickerId={selectedStickerId}
                  selectedStickerIds={multiSelectedStickerIds}
                  onSelect={(id) => {
                    setSelectedStickerId(id);
                    if (id) {
                      clearMultiSelection();
                      setSelectedTextId(null);
                    }
                  }}
                  onMoveCommit={(prev, next) =>
                    onCommitStickers?.(prev, next, 'sticker:move', '移動貼紙')
                  }
                  onDeleteSticker={(id) => {
                    setSelectedStickerId(null);
                    onCommitStickers?.(
                      stickers,
                      stickers.filter((s) => s.id !== id),
                      'sticker:delete',
                      '刪除貼紙',
                    );
                  }}
                  getPaperRect={getPaperRect}
                />
              </>
            )}

            {/* 框選拖曳中虛線選取框 */}
            {marqueeRect && (marqueeRect.w > 0.005 || marqueeRect.h > 0.005) && (
              <div
                style={{
                  left: `${marqueeRect.x * 100}%`,
                  top: `${marqueeRect.y * 100}%`,
                  width: `${marqueeRect.w * 100}%`,
                  height: `${marqueeRect.h * 100}%`,
                }}
                className="pointer-events-none absolute z-29 rounded-md border-2 border-dashed border-[#1E3A5F] bg-[#1E3A5F]/10"
              />
            )}

            {/* 單選筆跡或框選多物件時的聯合選取框 ＋ 明確「🗑️ 刪除選取」按鈕 */}
            {selectionSummary && (
              <div
                style={{
                  left: `${selectionSummary.box.x * 100}%`,
                  top: `${selectionSummary.box.y * 100}%`,
                  width: `${selectionSummary.box.w * 100}%`,
                  height: `${selectionSummary.box.h * 100}%`,
                }}
                className="pointer-events-none absolute z-28 rounded-lg border-2 border-dashed border-[#D9381E] bg-[#D9381E]/6"
              >
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteCurrentSelection();
                  }}
                  className="pointer-events-auto absolute bottom-full left-1/2 mb-1.5 inline-flex -translate-x-1/2 items-center gap-1 whitespace-nowrap rounded-full bg-[#D9381E] px-3 py-1 text-[11px] font-bold text-white shadow-lg hover:bg-[#B82D16]"
                >
                  <Trash2 className="h-3 w-3" />
                  {selectionSummary.count > 1 ? `刪除已選 ${selectionSummary.count} 項` : '刪除筆跡'}
                </button>
              </div>
            )}

            <AnswerZoneOverlay
              zones={zones}
              selectedZoneId={selectedZoneId}
              viewingSchemeZoneId={viewingSchemeZoneId}
              isZoneMode={activeTool === 'zone'}
              zoneScoreMap={zoneScoreMap}
              onZoneScoreChange={onZoneScoreChange}
              draftZoneRect={draftZoneRect}
              onSelectZone={onSelectZone}
              onToggleScheme={onToggleScheme}
            />
          </div>
        </div>
      </div>

      <div className="absolute right-3 bottom-24 z-25 flex items-center gap-1 rounded-full border border-slate-200/90 bg-white/88 px-2 py-1 text-xs font-bold text-[#1E3A5F] shadow-lg backdrop-blur-xl sm:bottom-20">
        <button
          type="button"
          onClick={() => stepZoomAnchored(zoom - 0.25)}
          title="縮小紙張"
          className="rounded-full p-1.5 transition hover:bg-slate-200/70"
        >
          <ZoomOut className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => stepZoomAnchored(1)}
          title="一鍵還原 100% 適應寬度"
          className="min-w-12 rounded-full px-1.5 py-1 text-center tabular-nums transition hover:bg-[#E8EEF5]"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => stepZoomAnchored(zoom + 0.25)}
          title="放大紙張"
          className="rounded-full p-1.5 transition hover:bg-slate-200/70"
        >
          <ZoomIn className="h-4 w-4" />
        </button>
        {zoom !== 1 && (
          <button
            type="button"
            onClick={() => stepZoomAnchored(1)}
            title="重設適應寬度"
            className="rounded-full p-1.5 text-slate-500 transition hover:bg-slate-200/70 hover:text-[#1E3A5F]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        )}
        {onToggleFullscreen && !isFullscreen && (
          <>
            <div className="mx-0.5 h-4 w-px bg-slate-200" />
            <button
              type="button"
              onClick={onToggleFullscreen}
              title="進入真全螢幕"
              className="rounded-full p-1.5 text-[#1E3A5F] transition hover:bg-[#E8EEF5]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
