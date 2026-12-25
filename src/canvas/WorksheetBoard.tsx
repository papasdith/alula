import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Trash2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  getBuiltinPraiseSticker,
  getStickerDefinition,
  hitTestStroke,
  INK_COLORS,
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
import { useToolStore } from '@/store/useToolStore';
import { renderLayerStrokes, renderLiveStrokeOnly } from './LayerRenderer';
import { LiveStrokeSmoother } from './strokeSmoothing';
import { isPdfPageRef, useResolvedPageImageUrl } from './pdfPageCache';
import { StickerLayer } from './StickerLayer';
import { StrokeEraser } from './StrokeEraser';
import { TextBoxLayer } from './TextBoxLayer';
import { TouchGestureDetector } from './TouchGestureDetector';
import { clampZoom, ViewportGestureController } from './ViewportGestureController';

export interface WorksheetBoardProps {
  page: Page;
  /** 預留欄位（模式 B）：個別學生獨立底圖覆蓋連結 */
  baseImageUrlOverride?: string | null;
  /** 模式 B：整頁位移微調比例（例如 0.01 代表向右／向下微移 1%） */
  pageOffsetX?: number;
  pageOffsetY?: number;
  editableLayer: EditableLayer;
  activeTool: ToolType;
  color: string;
  penWidthRatio: number;
  highlighterWidthRatio: number;
  activeStampId: string;
  stickerBgStyle?: 'solid' | 'transparent';
  customComments?: CustomCommentSticker[];
  customScoreStamps?: CustomScoreSticker[];
  customBookmarkTags?: CustomBookmarkTag[];
  applePencilOnly: boolean;
  doubleTapSwitchEnabled?: boolean;
  studentStrokes?: Stroke[];
  studentTexts?: TextBox[];
  feedbackStrokes?: Stroke[];
  feedbackTexts?: TextBox[];
  correctionStrokes?: Stroke[];
  correctionTexts?: TextBox[];
  stickers?: StickerItem[];
  zones: AnswerZone[];
  zoneScoreMap?: ReadonlyMap<string, number | null>;
  onZoneScoreChange?: (zoneId: string, score: number | null) => void;
  selectedZoneId: string | null;
  viewingSchemeZoneId: string | null;
  /** 指定要捲動對準的答題框 ID 與觸發序號（例如單人批改點「下一題 →」時自動對準） */
  focusZoneId?: string | null;
  focusZoneNonce?: number;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  /** 縮放比例（100%）膠囊停靠方向：預設 right；老師批改頁改停靠 left，將右下角留給「上一題／下一題」 */
  zoomPillSide?: 'left' | 'right';
  onToggleFullscreen?: () => void;
  isFullscreen?: boolean;
  onSelectZone: (zoneId: string) => void;
  onToggleScheme: (zoneId: string) => void;
  onCreateZone?: (rect: NormalizedRect) => void;
  onDeleteZone?: (zoneId: string) => void;
  onUpdateZoneRect?: (zoneId: string, rect: NormalizedRect) => void;
  onCommitStrokes: (prev: Stroke[], next: Stroke[], kind: 'stroke:add' | 'stroke:erase', label: string) => void;
  onCommitTexts: (prev: TextBox[], next: TextBox[], kind: 'text:add' | 'text:move' | 'text:resize' | 'text:update' | 'text:delete', label: string) => void;
  onCommitStickers?: (prev: StickerItem[], next: StickerItem[], kind: 'sticker:add' | 'sticker:move' | 'sticker:delete', label: string) => void;
  /** 上載老師語音氣泡評語（最長 5 分鐘原生壓縮音檔） */
  onUploadVoiceNote?: (blob: Blob, ext: string) => Promise<string>;
  /** 框選多物件時一次批次刪除（單一步驟可復原） */
  onBatchDeleteItems?: (payload: { strokeIds: string[]; textIds: string[]; stickerIds: string[] }) => void;
  /** 跨平台螢幕手勢：雙指輕點復原、三指輕點重做、防誤觸單指雙點切筆擦、iPad 單指左右撥動切題／切頁 */
  onGestureUndo?: () => void;
  onGestureRedo?: () => void;
  onQuickSwitchPenEraser?: () => void;
  onSwipeHorizontal?: (delta: -1 | 1) => void;
  /** 連續垂直捲動模式：嵌入於外層 ScrollPagesStack 時，不各自建立獨立捲軸與縮放浮球 */
  embeddedInScrollStack?: boolean;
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
  baseImageUrlOverride,
  pageOffsetX = 0,
  pageOffsetY = 0,
  editableLayer,
  activeTool,
  color,
  penWidthRatio,
  highlighterWidthRatio,
  activeStampId,
  stickerBgStyle = 'solid',
  customComments = [],
  customScoreStamps = [],
  customBookmarkTags = [],
  applePencilOnly,
  doubleTapSwitchEnabled = true,
  studentStrokes = [],
  studentTexts = [],
  feedbackStrokes = [],
  feedbackTexts = [],
  correctionStrokes = [],
  correctionTexts = [],
  stickers = [],
  zones,
  zoneScoreMap,
  onZoneScoreChange,
  selectedZoneId,
  viewingSchemeZoneId,
  focusZoneId = null,
  focusZoneNonce = 0,
  zoom,
  onZoomChange,
  zoomPillSide = 'right',
  isFullscreen = false,
  embeddedInScrollStack = false,
  onSelectZone,
  onToggleScheme,
  onCreateZone,
  onDeleteZone,
  onUpdateZoneRect,
  onCommitStrokes,
  onCommitTexts,
  onCommitStickers,
  onUploadVoiceNote,
  onBatchDeleteItems,
  onGestureUndo,
  onGestureRedo,
  onQuickSwitchPenEraser,
  onSwipeHorizontal,
}: WorksheetBoardProps) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const touchSwipeRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const scrollerPinchRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const paperRef = useRef<HTMLDivElement>(null);
  const rawBaseImageUrl = baseImageUrlOverride || page.baseImageUrl;
  const { resolvedUrl: resolvedBaseImageUrl, isRenderingPdf } = useResolvedPageImageUrl(
    rawBaseImageUrl,
    1450,
  );
  const [baseImgRetryCount, setBaseImgRetryCount] = useState(0);
  const [forceRawBaseImg, setForceRawBaseImg] = useState(false);

  useEffect(() => {
    setBaseImgRetryCount(0);
    setForceRawBaseImg(false);
  }, [rawBaseImageUrl]);

  const baseRawIsPdf = isPdfPageRef(rawBaseImageUrl);
  const effectiveBaseImgSrc = (() => {
    const candidate = baseRawIsPdf
      ? resolvedBaseImageUrl || null
      : forceRawBaseImg
        ? rawBaseImageUrl
        : resolvedBaseImageUrl || rawBaseImageUrl || null;
    if (!candidate) return null;
    if (
      baseImgRetryCount === 0 ||
      candidate.startsWith('data:') ||
      candidate.startsWith('blob:')
    ) {
      return candidate;
    }
    const sep = candidate.includes('?') ? '&' : '?';
    return `${candidate}${sep}_r=${baseImgRetryCount}`;
  })();

  const handleBaseImgError = () => {
    if (!baseRawIsPdf && !forceRawBaseImg && resolvedBaseImageUrl && resolvedBaseImageUrl !== rawBaseImageUrl) {
      setForceRawBaseImg(true);
      return;
    }
    if (baseImgRetryCount >= 2) return;
    const nextRetry = baseImgRetryCount + 1;
    window.setTimeout(() => {
      setBaseImgRetryCount(nextRetry);
    }, nextRetry === 1 ? 600 : 1600);
  };
  const masterCanvasRef = useRef<HTMLCanvasElement>(null);
  const studentCanvasRef = useRef<HTMLCanvasElement>(null);
  const feedbackCanvasRef = useRef<HTMLCanvasElement>(null);
  const correctionCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveSmootherRef = useRef(new LiveStrokeSmoother());
  const liveRafRef = useRef<number | null>(null);

  const [viewportWidth, setViewportWidth] = useState(960);
  const [draftZoneRect, setDraftZoneRect] = useState<NormalizedRect | null>(null);
  const [marqueeRect, setMarqueeRect] = useState<NormalizedRect | null>(null);
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [pendingTextBox, setPendingTextBox] = useState<TextBox | null>(null);
  const [selectedStickerId, setSelectedStickerId] = useState<string | null>(null);
  const [editingPinId, setEditingPinId] = useState<string | null>(null);
  const [pendingPinSticker, setPendingPinSticker] = useState<StickerItem | null>(null);
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);
  const [multiSelectedTextIds, setMultiSelectedTextIds] = useState<string[]>([]);
  const [multiSelectedStickerIds, setMultiSelectedStickerIds] = useState<string[]>([]);

  const activePointerIdRef = useRef<number | null>(null);
  const activePointerTypeRef = useRef<string | null>(null);
  const selectTapOriginRef = useRef<{ x: number; y: number } | null>(null);
  const marqueeStartRef = useRef<NormalizedPoint | null>(null);
  const [selectionTransform, setSelectionTransform] = useState<{
    dx: number;
    dy: number;
    scale: number;
    cx: number;
    cy: number;
  } | null>(null);
  const selectionTransformRef = useRef<{
    mode: 'move' | 'resize';
    startClientX: number;
    startClientY: number;
    cx: number;
    cy: number;
    startDistPx: number;
    dx: number;
    dy: number;
    scale: number;
  } | null>(null);
  const activeStrokeRef = useRef<Stroke | null>(null);
  const eraserRef = useRef(new StrokeEraser(0.018));
  const zoneDragStartRef = useRef<NormalizedPoint | null>(null);
  const gestureRef = useRef(new ViewportGestureController());
  const touchGestureRef = useRef(new TouchGestureDetector());
  const handPanRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    startScrollTop: number;
    moved: boolean;
  } | null>(null);
  const handStickerTapRef = useRef<{ id: string; time: number; x: number; y: number } | null>(null);
  const pendingScrollRef = useRef<{ left: number; top: number } | null>(null);

  const activeCanvasRef =
    editableLayer === 'master'
      ? masterCanvasRef
      : editableLayer === 'student'
        ? studentCanvasRef
        : editableLayer === 'correction'
          ? correctionCanvasRef
          : feedbackCanvasRef;
  const activeStrokes =
    editableLayer === 'master'
      ? page.masterStrokes
      : editableLayer === 'student'
        ? studentStrokes
        : editableLayer === 'correction'
          ? correctionStrokes
          : feedbackStrokes;
  const activeTexts =
    editableLayer === 'master'
      ? page.masterTexts
      : editableLayer === 'student'
        ? studentTexts
        : editableLayer === 'correction'
          ? correctionTexts
          : feedbackTexts;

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
      if ((activeTool !== 'select' && activeTool !== 'hand') || !applePencilOnly || e.touches.length >= 2) {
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
    const targetZoneOnNewPage = focusZoneId
      ? zonesRef.current.some((z) => z.id === focusZoneId && z.pageId === page.id)
      : false;
    if (scrollerRef.current && !targetZoneOnNewPage) {
      scrollerRef.current.scrollTop = 0;
      scrollerRef.current.scrollLeft = 0;
    }
    setSelectedTextId(null);
    setEditingTextId(null);
    setPendingTextBox(null);
    setSelectedStickerId(null);
    setEditingPinId(null);
    setPendingPinSticker(null);
    setSelectedStrokeIds([]);
    setMultiSelectedTextIds([]);
    setMultiSelectedStickerIds([]);
    setMarqueeRect(null);
  }, [page.id, focusZoneId]);

  // 鍵盤 ↑ / ↓ 直接平滑捲動工作紙（免先點擊捲軸容器，單人批改與逐頁批改皆順手）
  useEffect(() => {
    const onScrollKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable) {
        return;
      }
      const scroller = scrollerRef.current;
      if (!scroller) return;
      e.preventDefault();
      const step = Math.max(90, Math.round(scroller.clientHeight * 0.22));
      scroller.scrollBy({
        top: e.key === 'ArrowDown' ? step : -step,
        behavior: 'smooth',
      });
    };
    window.addEventListener('keydown', onScrollKey);
    return () => window.removeEventListener('keydown', onScrollKey);
  }, []);

  const zonesRef = useRef(zones);
  zonesRef.current = zones;

  // 切換題目（如點「下一題 →」）時，自動平滑捲動對準目標答題框（絕不因背景同步更新 zones 而誤觸捲動跳位）
  useEffect(() => {
    if (!focusZoneId) return;
    const targetZone = zonesRef.current.find((z) => z.id === focusZoneId);
    if (!targetZone) return;
    const scroller = scrollerRef.current;
    const paper = paperRef.current;
    if (!scroller || !paper) return;

    const scrollToZone = () => {
      const zoneEl = Array.from(paper.querySelectorAll<HTMLElement>('[data-zone-id]')).find(
        (el) => el.dataset.zoneId === focusZoneId,
      );
      if (!zoneEl) return;
      if (embeddedInScrollStack) {
        zoneEl.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
          inline: 'nearest',
        });
        return;
      }
      const scrollerRect = scroller.getBoundingClientRect();
      const zoneRect = zoneEl.getBoundingClientRect();
      const zoneTopInContent = scroller.scrollTop + (zoneRect.top - scrollerRect.top);
      const zoneLeftInContent = scroller.scrollLeft + (zoneRect.left - scrollerRect.left);
      const targetTop = Math.max(0, zoneTopInContent - Math.min(120, scroller.clientHeight * 0.22));
      const targetLeft = Math.max(
        0,
        zoneLeftInContent - Math.max(24, (scroller.clientWidth - zoneRect.width) * 0.5),
      );
      scroller.scrollTo({
        top: targetTop,
        left: targetLeft,
        behavior: 'smooth',
      });
    };

    if (embeddedInScrollStack) {
      const timer = window.setTimeout(scrollToZone, 120);
      return () => window.clearTimeout(timer);
    }

    const raf = window.requestAnimationFrame(scrollToZone);
    return () => window.cancelAnimationFrame(raf);
  }, [focusZoneId, focusZoneNonce, page.id, embeddedInScrollStack]);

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

  // 選取模式：拖曳紅虛線選區框內即可集體移位（筆跡、文字框、貼紙一齊移動並支援復原）
  const commitMoveCurrentSelection = useCallback(
    (dx: number, dy: number) => {
      if (Math.abs(dx) < 0.001 && Math.abs(dy) < 0.001) return;
      const clamp01 = (v: number) => Math.max(0.005, Math.min(0.995, v));
      const strokeSet = new Set(selectedStrokeIds);
      const textSet = new Set(
        multiSelectedTextIds.length > 0
          ? multiSelectedTextIds
          : selectedTextId
            ? [selectedTextId]
            : [],
      );
      const stickerSet = new Set(
        multiSelectedStickerIds.length > 0
          ? multiSelectedStickerIds
          : selectedStickerId
            ? [selectedStickerId]
            : [],
      );

      if (strokeSet.size > 0) {
        const nextStrokes = activeStrokes.map((s) =>
          strokeSet.has(s.id)
            ? {
                ...s,
                points: s.points.map((p) => ({
                  ...p,
                  x: clamp01(p.x + dx),
                  y: clamp01(p.y + dy),
                })),
              }
            : s,
        );
        onCommitStrokes(activeStrokes, nextStrokes, 'stroke:add', '移動選取筆跡');
      }
      if (textSet.size > 0) {
        const nextTexts = activeTexts.map((t) =>
          textSet.has(t.id)
            ? {
                ...t,
                x: clamp01(t.x + dx),
                y: clamp01(t.y + dy),
                updatedAt: Date.now(),
              }
            : t,
        );
        onCommitTexts(activeTexts, nextTexts, 'text:update', '移動選取文字');
      }
      if (stickerSet.size > 0 && onCommitStickers) {
        const nextStickers = stickers.map((st) =>
          stickerSet.has(st.id)
            ? {
                ...st,
                x: clamp01(st.x + dx),
                y: clamp01(st.y + dy),
              }
            : st,
        );
        onCommitStickers(stickers, nextStickers, 'sticker:move', '移動選取貼紙');
      }
    },
    [
      selectedStrokeIds,
      multiSelectedTextIds,
      selectedTextId,
      multiSelectedStickerIds,
      selectedStickerId,
      activeStrokes,
      activeTexts,
      stickers,
      onCommitStrokes,
      onCommitTexts,
      onCommitStickers,
    ],
  );

  // 選取模式：集體放大／縮小已選物件（筆跡、文字框、貼紙皆以選區中心等比縮放，並支援復原）
  const scaleCurrentSelection = useCallback(
    (factor: number) => {
      const clamp01 = (v: number) => Math.max(0.005, Math.min(0.995, v));
      const strokeSet = new Set(selectedStrokeIds);
      const textSet = new Set(
        multiSelectedTextIds.length > 0
          ? multiSelectedTextIds
          : selectedTextId
            ? [selectedTextId]
            : [],
      );
      const stickerSet = new Set(
        multiSelectedStickerIds.length > 0
          ? multiSelectedStickerIds
          : selectedStickerId
            ? [selectedStickerId]
            : [],
      );
      if (strokeSet.size === 0 && textSet.size === 0 && stickerSet.size === 0) return;

      // 計算選取中心點
      let minX = 1;
      let minY = 1;
      let maxX = 0;
      let maxY = 0;
      for (const s of activeStrokes) {
        if (!strokeSet.has(s.id)) continue;
        for (const p of s.points) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
      }
      for (const t of activeTexts) {
        if (!textSet.has(t.id)) continue;
        minX = Math.min(minX, t.x);
        minY = Math.min(minY, t.y);
        maxX = Math.max(maxX, t.x + t.w);
        maxY = Math.max(maxY, t.y + 0.05);
      }
      for (const st of stickers) {
        if (!stickerSet.has(st.id)) continue;
        minX = Math.min(minX, st.x);
        minY = Math.min(minY, st.y);
        maxX = Math.max(maxX, st.x);
        maxY = Math.max(maxY, st.y);
      }
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;

      if (strokeSet.size > 0) {
        const nextStrokes = activeStrokes.map((s) => {
          if (!strokeSet.has(s.id)) return s;
          return {
            ...s,
            widthRatio: Math.max(0.001, Math.min(0.08, s.widthRatio * (1 + (factor - 1) * 0.5))),
            points: s.points.map((p) => ({
              ...p,
              x: clamp01(cx + (p.x - cx) * factor),
              y: clamp01(cy + (p.y - cy) * factor),
            })),
          };
        });
        onCommitStrokes(activeStrokes, nextStrokes, 'stroke:add', factor > 1 ? '放大選取筆跡' : '縮小選取筆跡');
      }
      if (textSet.size > 0) {
        const nextTexts = activeTexts.map((t) => {
          if (!textSet.has(t.id)) return t;
          const nextW = Math.max(0.08, Math.min(0.92, t.w * factor));
          const nextFont = Math.max(
            TEXTBOX_DEFAULTS.minFontSizeRatio,
            Math.min(TEXTBOX_DEFAULTS.maxFontSizeRatio, t.fontSizeRatio * factor),
          );
          return {
            ...t,
            x: clamp01(cx + (t.x - cx) * factor),
            y: clamp01(cy + (t.y - cy) * factor),
            w: nextW,
            fontSizeRatio: nextFont,
            updatedAt: Date.now(),
          };
        });
        onCommitTexts(activeTexts, nextTexts, 'text:update', factor > 1 ? '放大選取文字' : '縮小選取文字');
      }
      if (stickerSet.size > 0 && onCommitStickers) {
        const nextStickers = stickers.map((st) => {
          if (!stickerSet.has(st.id)) return st;
          return {
            ...st,
            x: clamp01(cx + (st.x - cx) * factor),
            y: clamp01(cy + (st.y - cy) * factor),
          };
        });
        onCommitStickers(stickers, nextStickers, 'sticker:move', factor > 1 ? '放大選取位置' : '縮小選取位置');
      }
    },
    [
      selectedStrokeIds,
      multiSelectedTextIds,
      selectedTextId,
      multiSelectedStickerIds,
      selectedStickerId,
      activeStrokes,
      activeTexts,
      stickers,
      onCommitStrokes,
      onCommitTexts,
      onCommitStickers,
    ],
  );

  // 選取模式：集體更改已選筆跡與文字框顏色（支援復原）
  const recolorCurrentSelection = useCallback(
    (hex: string) => {
      const strokeSet = new Set(selectedStrokeIds);
      const textSet = new Set(
        multiSelectedTextIds.length > 0
          ? multiSelectedTextIds
          : selectedTextId
            ? [selectedTextId]
            : [],
      );
      if (strokeSet.size > 0) {
        const nextStrokes = activeStrokes.map((s) =>
          strokeSet.has(s.id) ? { ...s, color: hex } : s,
        );
        onCommitStrokes(activeStrokes, nextStrokes, 'stroke:add', '集體更改筆跡顏色');
      }
      if (textSet.size > 0) {
        const nextTexts = activeTexts.map((t) =>
          textSet.has(t.id) ? { ...t, color: hex, updatedAt: Date.now() } : t,
        );
        onCommitTexts(activeTexts, nextTexts, 'text:update', '集體更改文字顏色');
      }
    },
    [
      selectedStrokeIds,
      multiSelectedTextIds,
      selectedTextId,
      activeStrokes,
      activeTexts,
      onCommitStrokes,
      onCommitTexts,
    ],
  );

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
    ? Math.max(320, Math.round(viewportWidth * 0.98))
    : Math.max(320, Math.min(960, Math.round(viewportWidth * 0.9)));
  const actualPaperWidth = Math.round(baseFitWidth * zoom);
  const aspectRatio = page.height / Math.max(1, page.width);

  // 確保畫布像素解像度足夠高清（即使原圖較細或放大至 200%，筆跡依然銳利順滑）
  const canvasBackingWidth = Math.min(2400, Math.max(page.width, 1600));
  const canvasBackingHeight = Math.max(1, Math.round(canvasBackingWidth * aspectRatio));

  const scheduleLiveStrokeRender = useCallback(() => {
    if (liveRafRef.current !== null) return;
    liveRafRef.current = window.requestAnimationFrame(() => {
      liveRafRef.current = null;
      renderLiveStrokeOnly(liveCanvasRef.current, activeStrokeRef.current);
    });
  }, []);

  const clearLiveStrokeCanvas = useCallback(() => {
    if (liveRafRef.current !== null) {
      window.cancelAnimationFrame(liveRafRef.current);
      liveRafRef.current = null;
    }
    renderLiveStrokeOnly(liveCanvasRef.current, null);
  }, []);

  useEffect(() => {
    return () => {
      if (liveRafRef.current !== null) {
        window.cancelAnimationFrame(liveRafRef.current);
        liveRafRef.current = null;
      }
    };
  }, []);

  const transformSelectedStrokesForLayer = useCallback(
    (layer: EditableLayer, list: Stroke[]): Stroke[] => {
      if (!selectionTransform || editableLayer !== layer || selectedStrokeIds.length === 0) {
        return list;
      }
      const { dx, dy, scale, cx, cy } = selectionTransform;
      const clamp01 = (v: number) => Math.max(0.005, Math.min(0.995, v));
      const strokeSet = new Set(selectedStrokeIds);
      return list.map((s) => {
        if (!strokeSet.has(s.id)) return s;
        return {
          ...s,
          widthRatio:
            scale !== 1
              ? Math.max(0.001, Math.min(0.08, s.widthRatio * (1 + (scale - 1) * 0.5)))
              : s.widthRatio,
          points: s.points.map((p) => ({
            ...p,
            x: clamp01(cx + (p.x - cx) * scale + dx),
            y: clamp01(cy + (p.y - cy) * scale + dy),
          })),
        };
      });
    },
    [selectionTransform, editableLayer, selectedStrokeIds],
  );

  const renderedMasterStrokes = useMemo(
    () => transformSelectedStrokesForLayer('master', page.masterStrokes),
    [transformSelectedStrokesForLayer, page.masterStrokes],
  );
  const renderedStudentStrokes = useMemo(
    () => transformSelectedStrokesForLayer('student', studentStrokes),
    [transformSelectedStrokesForLayer, studentStrokes],
  );
  const renderedFeedbackStrokes = useMemo(
    () => transformSelectedStrokesForLayer('feedback', feedbackStrokes),
    [transformSelectedStrokesForLayer, feedbackStrokes],
  );
  const renderedCorrectionStrokes = useMemo(
    () => transformSelectedStrokesForLayer('correction', correctionStrokes),
    [transformSelectedStrokesForLayer, correctionStrokes],
  );

  useEffect(() => {
    renderLayerStrokes(masterCanvasRef.current, renderedMasterStrokes);
  }, [page.id, renderedMasterStrokes, canvasBackingWidth, canvasBackingHeight]);

  useEffect(() => {
    renderLayerStrokes(studentCanvasRef.current, renderedStudentStrokes);
  }, [page.id, renderedStudentStrokes, canvasBackingWidth, canvasBackingHeight]);

  useEffect(() => {
    renderLayerStrokes(feedbackCanvasRef.current, renderedFeedbackStrokes);
  }, [page.id, renderedFeedbackStrokes, canvasBackingWidth, canvasBackingHeight]);

  useEffect(() => {
    renderLayerStrokes(correctionCanvasRef.current, renderedCorrectionStrokes);
  }, [page.id, renderedCorrectionStrokes, canvasBackingWidth, canvasBackingHeight]);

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
      clearLiveStrokeCanvas();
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

  const findStickerIdAt = (clientX: number, clientY: number): string | null => {
    if (editableLayer !== 'feedback' || !onCommitStickers) return null;
    const paper = paperRef.current;
    if (!paper) return null;
    const nodes = paper.querySelectorAll<HTMLElement>('[data-sticker-id]');
    for (let i = nodes.length - 1; i >= 0; i--) {
      const node = nodes[i];
      const rect = node.getBoundingClientRect();
      if (
        clientX >= rect.left - 8 &&
        clientX <= rect.right + 8 &&
        clientY >= rect.top - 8 &&
        clientY <= rect.bottom + 8
      ) {
        const id = node.dataset.stickerId;
        if (id && stickers.some((s) => s.id === id)) {
          return id;
        }
      }
    }
    return null;
  };

  const tryStickerTapAt = (clientX: number, clientY: number): 'deleted' | 'selected' | 'none' => {
    const hitId = findStickerIdAt(clientX, clientY);
    if (!hitId || !onCommitStickers) {
      handStickerTapRef.current = null;
      return 'none';
    }
    const now = Date.now();
    const prev = handStickerTapRef.current;
    if (
      prev &&
      prev.id === hitId &&
      now - prev.time < 500 &&
      Math.hypot(clientX - prev.x, clientY - prev.y) < 42
    ) {
      handStickerTapRef.current = null;
      setSelectedStickerId(null);
      onCommitStickers(
        stickers,
        stickers.filter((s) => s.id !== hitId),
        'sticker:delete',
        '刪除貼紙',
      );
      return 'deleted';
    }
    handStickerTapRef.current = { id: hitId, time: now, x: clientX, y: clientY };
    setSelectedStickerId(hitId);
    setSelectedTextId(null);
    clearMultiSelection();
    return 'selected';
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctrl = gestureRef.current;
    const scroller = scrollerRef.current;

    if (e.pointerType === 'touch' && activePointerTypeRef.current === 'pen') return;

    if (e.pointerType === 'touch') {
      touchGestureRef.current.onTouchDown(e.pointerId, e.clientX, e.clientY);
      const enteredPinch = ctrl.onTouchDown(e.pointerId, e.clientX, e.clientY, scroller, zoom);
      if (enteredPinch) {
        e.currentTarget.setPointerCapture(e.pointerId);
        abortTouchStrokeForPinch();
        handPanRef.current = null;
        return;
      }
      if (applePencilOnly || activeTool === 'hand') {
        e.currentTarget.setPointerCapture(e.pointerId);
        ctrl.beginSinglePan(e.pointerId, e.clientX, e.clientY, scroller);
        selectTapOriginRef.current = { x: e.clientX, y: e.clientY };
        return;
      }
    }

    if (e.button !== 0 && e.pointerType === 'mouse') return;

    if (editingTextId) {
      setEditingTextId(null);
      return;
    }

    // 免誤觸瀏覽模式（全部工具未選中）：滑鼠或觸控筆拖曳直接平滑捲動 PDF，絕不誤劃或拉歪物件
    if (activeTool === 'hand') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      if (scroller) {
        handPanRef.current = {
          pointerId: e.pointerId,
          startX: e.clientX,
          startY: e.clientY,
          startScrollLeft: scroller.scrollLeft,
          startScrollTop: scroller.scrollTop,
          moved: false,
        };
      }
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

    if (activeTool === 'pin' && editableLayer === 'feedback' && onCommitStickers) {
      e.preventDefault();
      // 點擊紙面釘下新氣泡註解（暫存本機，待輸入完成按確認後才正式同步至學生端）
      const newPin: StickerItem = {
        id: `pin_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        presetId: 'pin_comment',
        category: 'pin',
        label: '',
        x: pt.x,
        y: pt.y,
        createdAt: Date.now(),
      };
      setPendingPinSticker(newPin);
      setSelectedStickerId(newPin.id);
      setEditingPinId(newPin.id);
      return;
    }

    if (activeTool === 'stamp' && editableLayer === 'feedback' && onCommitStickers) {
      e.preventDefault();
      // 貼紙模式下：若正使用「錯別字正方框」，不讓鄰近評語／氣泡搶走點擊，避免撞車；
      // 其他貼紙則保留「點正現有貼紙＝選取／拖曳／雙擊刪除」
      if (activeStampId !== 'sym_typo_box') {
        const stickerRes = tryStickerTapAt(e.clientX, e.clientY);
        if (stickerRes !== 'none') {
          return;
        }
      }
      const customCmt = customComments.find((c) => c.id === activeStampId);
      if (customCmt) {
        const item: StickerItem = {
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          presetId: customCmt.id,
          category: 'comment',
          label: customCmt.text,
          x: pt.x,
          y: pt.y,
          bgStyle: stickerBgStyle,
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
          bgStyle: stickerBgStyle,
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
          bgStyle: stickerBgStyle,
          createdAt: Date.now(),
        };
        onCommitStickers(stickers, [...stickers, item], 'sticker:add', `蓋印書籤「${customTag.label}」`);
        return;
      }

      // 內建 6 款插畫圖像版讚賞貼紙（真實透明底圖像貼紙，支援自由移位、放大縮細與高清匯出 PDF）
      const builtinPraise = getBuiltinPraiseSticker(activeStampId);
      if (builtinPraise) {
        const item: StickerItem = {
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          presetId: builtinPraise.id,
          category: 'symbol',
          label: builtinPraise.label,
          imageUrl: builtinPraise.imageUrl,
          aspectRatio: builtinPraise.aspectRatio,
          widthRatio: 0.13,
          x: pt.x,
          y: pt.y,
          createdAt: Date.now(),
        };
        onCommitStickers(stickers, [...stickers, item], 'sticker:add', `蓋印讚賞貼紙「${builtinPraise.label}」`);
        return;
      }

      // 老師自訂上載讚賞圖片貼紙
      const toolState = useToolStore.getState();
      const customImg = toolState.customImageStickers.find((img) => img.id === activeStampId);
      if (customImg) {
        const item: StickerItem = {
          id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          presetId: customImg.id,
          category: 'symbol',
          label: customImg.label,
          imageUrl: customImg.imageUrl,
          aspectRatio: customImg.aspectRatio,
          widthRatio: 0.14,
          x: pt.x,
          y: pt.y,
          createdAt: Date.now(),
        };
        onCommitStickers(stickers, [...stickers, item], 'sticker:add', `蓋印圖片貼紙「${customImg.label}」`);
        return;
      }

      const def = getStickerDefinition(activeStampId);
      if (!def) return;
      const item: StickerItem = {
        id: `st_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        presetId: def.id,
        category: def.category,
        label: def.id === 'sym_date_stamp' ? toolState.stampDate : def.label,
        ...(def.points !== undefined ? { points: def.points } : {}),
        ...(def.id === 'sym_typo_box' ? { widthRatio: toolState.typoBoxSizeRatio } : {}),
        ...(def.id === 'sym_date_stamp' ? { customDate: toolState.stampDate } : {}),
        x: pt.x,
        y: pt.y,
        bgStyle: stickerBgStyle,
        createdAt: Date.now(),
      };
      onCommitStickers(stickers, [...stickers, item], 'sticker:add', `蓋印貼紙 ${item.label}`);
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
      // 先暫存於本機草稿，待老師／學生按「完成」確認內容後才正式寫入並同步給對方
      setPendingTextBox(box);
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
      const startPt = liveSmootherRef.current.reset({ ...pt, pressure: e.pressure });
      activeStrokeRef.current = {
        id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        kind: isHighlight ? 'highlighter' : 'pen',
        color,
        widthRatio: isHighlight ? highlighterWidthRatio : penWidthRatio,
        opacity: isHighlight ? 0.34 : 1,
        points: [startPt],
        createdAt: Date.now(),
      };
      // 落筆即時渲染到獨立 Live Canvas（O(1) 零延遲）
      renderLiveStrokeOnly(liveCanvasRef.current, activeStrokeRef.current);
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

    if (handPanRef.current && handPanRef.current.pointerId === e.pointerId) {
      const scroller = scrollerRef.current;
      if (scroller) {
        const dx = e.clientX - handPanRef.current.startX;
        const dy = e.clientY - handPanRef.current.startY;
        if (Math.hypot(dx, dy) > 10) {
          handPanRef.current.moved = true;
        }
        scroller.scrollLeft = handPanRef.current.startScrollLeft - dx;
        scroller.scrollTop = handPanRef.current.startScrollTop - dy;
      }
      return;
    }

    if (e.pointerType === 'touch') {
      touchGestureRef.current.onTouchMove(e.pointerId, e.clientX, e.clientY);
    }

    if (e.pointerType === 'touch' && activePointerIdRef.current !== e.pointerId) {
      const res = gestureRef.current.onTouchMove(e.pointerId, e.clientX, e.clientY, scrollerRef.current);
      if (res === 'panned') return;
      if (res) {
        if (Math.abs(res.zoom - zoom) > 0.015) {
          touchGestureRef.current.invalidate();
        }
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
      let addedAny = false;
      if (coalesced.length > 0) {
        for (const ce of coalesced) {
          const smoothed = liveSmootherRef.current.push({
            ...toNormalized(ce.clientX, ce.clientY),
            pressure: ce.pressure,
          });
          if (smoothed) {
            activeStrokeRef.current.points.push(smoothed);
            addedAny = true;
          }
        }
      } else {
        const smoothed = liveSmootherRef.current.push({
          ...toNormalized(e.clientX, e.clientY),
          pressure: e.pressure,
        });
        if (smoothed) {
          activeStrokeRef.current.points.push(smoothed);
          addedAny = true;
        }
      }
      if (addedAny) {
        scheduleLiveStrokeRender();
      }
      return;
    }

    if (eraserRef.current.isActive()) {
      const { strokes, didErase } = eraserRef.current.eraseAt(toNormalized(e.clientX, e.clientY), aspectRatio);
      if (didErase) renderLayerStrokes(activeCanvasRef.current, strokes, null);
    }
  };

  const handleCanvasPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const isCancel = e.type === 'pointercancel';

    if (handPanRef.current && handPanRef.current.pointerId === e.pointerId) {
      const wasMoved = handPanRef.current.moved;
      handPanRef.current = null;
      if (!isCancel && !wasMoved) {
        const res = tryStickerTapAt(e.clientX, e.clientY);
        if (res === 'none') setSelectedStickerId(null);
      }
      return;
    }

    if (e.pointerType === 'touch') {
      gestureRef.current.onTouchUp(e.pointerId, scrollerRef.current, zoom);

      let stickerTapRes: 'deleted' | 'selected' | 'none' = 'none';
      if (!isCancel && selectTapOriginRef.current) {
        const dist = Math.hypot(
          e.clientX - selectTapOriginRef.current.x,
          e.clientY - selectTapOriginRef.current.y,
        );
        selectTapOriginRef.current = null;
        if (dist < 14) {
          if (activeTool === 'hand' || applePencilOnly) {
            stickerTapRes = tryStickerTapAt(e.clientX, e.clientY);
            if (stickerTapRes === 'none') setSelectedStickerId(null);
          }
          if (stickerTapRes === 'none' && activeTool === 'select') {
            trySelectStrokeAt(toNormalized(e.clientX, e.clientY));
          }
        }
      }

      if (isCancel) {
        touchGestureRef.current.onTouchCancel(e.pointerId);
      } else {
        const gesture = touchGestureRef.current.onTouchUp(e.pointerId, e.clientX, e.clientY, {
          allowSingleDoubleTap:
            applePencilOnly && doubleTapSwitchEnabled && stickerTapRes === 'none',
        });
        if (gesture === 'two_finger_tap') {
          onGestureUndo?.();
          return;
        }
        if (gesture === 'three_finger_tap') {
          onGestureRedo?.();
          return;
        }
        if (gesture === 'single_double_tap') {
          onQuickSwitchPenEraser?.();
          return;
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
      clearLiveStrokeCanvas();

      // 畫筆／螢光筆模式下：若僅係極短輕點並精準命中現有貼紙，改為選取顯示「×」或雙擊即時刪除（不留紅點）
      const pts = finished.points;
      let maxSpan = 0;
      if (pts.length > 0) {
        const p0 = pts[0];
        for (let i = 1; i < pts.length; i++) {
          const d = Math.hypot(pts[i].x - p0.x, pts[i].y - p0.y);
          if (d > maxSpan) maxSpan = d;
        }
      }
      if (!isCancel && maxSpan < 0.008 && findStickerIdAt(e.clientX, e.clientY)) {
        tryStickerTapAt(e.clientX, e.clientY);
        return;
      }

      // 100% 所寫即所得（WYSIWYG）：不於收筆後篡改點位，確保落筆前與落筆後像素級完全一致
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
      if (res.changed) {
        onCommitStrokes(res.initialStrokes, res.finalStrokes, 'stroke:erase', '擦除筆跡');
      } else if (!isCancel) {
        tryStickerTapAt(e.clientX, e.clientY);
      }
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

  const handleEditableTextCommit = (
    prevTexts: TextBox[],
    nextTexts: TextBox[],
    kind: 'text:add' | 'text:move' | 'text:resize' | 'text:update' | 'text:delete',
    label: string,
  ) => {
    if (pendingTextBox) {
      const pendingId = pendingTextBox.id;
      const savedPending = nextTexts.find((t) => t.id === pendingId);
      setPendingTextBox(null);
      if (!savedPending || savedPending.text.trim() === '') {
        // 空白或取消：直接丟棄本機草稿，絕不發送給對方或留空框
        return;
      }
      const cleanPrev = prevTexts.filter((t) => t.id !== pendingId);
      onCommitTexts(cleanPrev, [...cleanPrev, savedPending], 'text:add', '新增文字框');
      return;
    }
    onCommitTexts(prevTexts, nextTexts, kind, label);
  };

  const handleEditableTextEndEdit = () => {
    setEditingTextId(null);
    if (pendingTextBox) {
      setPendingTextBox(null);
    }
  };

  const transformSelectedTextsForLayer = (layer: EditableLayer, list: TextBox[]): TextBox[] => {
    if (!selectionTransform || editableLayer !== layer) return list;
    const textIds =
      multiSelectedTextIds.length > 0
        ? multiSelectedTextIds
        : selectedTextId
          ? [selectedTextId]
          : [];
    if (textIds.length === 0) return list;
    const { dx, dy, scale, cx, cy } = selectionTransform;
    const clamp01 = (v: number) => Math.max(0.005, Math.min(0.995, v));
    const textSet = new Set(textIds);
    return list.map((t) => {
      if (!textSet.has(t.id)) return t;
      return {
        ...t,
        x: clamp01(cx + (t.x - cx) * scale + dx),
        y: clamp01(cy + (t.y - cy) * scale + dy),
        w: scale !== 1 ? Math.max(0.08, Math.min(0.92, t.w * scale)) : t.w,
        fontSizeRatio:
          scale !== 1
            ? Math.max(
                TEXTBOX_DEFAULTS.minFontSizeRatio,
                Math.min(TEXTBOX_DEFAULTS.maxFontSizeRatio, t.fontSizeRatio * scale),
              )
            : t.fontSizeRatio,
      };
    });
  };

  const masterDisplayTexts = transformSelectedTextsForLayer(
    'master',
    editableLayer === 'master' && pendingTextBox
      ? [...page.masterTexts, pendingTextBox]
      : page.masterTexts,
  );
  const studentDisplayTexts = transformSelectedTextsForLayer(
    'student',
    editableLayer === 'student' && pendingTextBox
      ? [...studentTexts, pendingTextBox]
      : studentTexts,
  );
  const feedbackDisplayTexts = transformSelectedTextsForLayer(
    'feedback',
    editableLayer === 'feedback' && pendingTextBox
      ? [...feedbackTexts, pendingTextBox]
      : feedbackTexts,
  );
  const correctionDisplayTexts = transformSelectedTextsForLayer(
    'correction',
    editableLayer === 'correction' && pendingTextBox
      ? [...correctionTexts, pendingTextBox]
      : correctionTexts,
  );

  const rawDisplayStickers =
    editableLayer === 'feedback' && pendingPinSticker
      ? [...stickers, pendingPinSticker]
      : stickers;

  const displayStickers = (() => {
    if (!selectionTransform || editableLayer !== 'feedback') return rawDisplayStickers;
    const stickerIds =
      multiSelectedStickerIds.length > 0
        ? multiSelectedStickerIds
        : selectedStickerId
          ? [selectedStickerId]
          : [];
    if (stickerIds.length === 0) return rawDisplayStickers;
    const { dx, dy, scale, cx, cy } = selectionTransform;
    const clamp01 = (v: number) => Math.max(0.005, Math.min(0.995, v));
    const stSet = new Set(stickerIds);
    return rawDisplayStickers.map((st) =>
      stSet.has(st.id)
        ? {
            ...st,
            x: clamp01(cx + (st.x - cx) * scale + dx),
            y: clamp01(cy + (st.y - cy) * scale + dy),
          }
        : st,
    );
  })();

  const handleUpdatePinComment = (
    stickerId: string,
    rawText: string,
    audio?: { audioUrl?: string; audioDurationSec?: number },
  ) => {
    const cleaned = rawText.trim();
    const hasAudio = Boolean(audio?.audioUrl);
    setEditingPinId(null);
    if (pendingPinSticker && pendingPinSticker.id === stickerId) {
      const draft = pendingPinSticker;
      setPendingPinSticker(null);
      if ((!cleaned && !hasAudio) || !onCommitStickers) return;
      onCommitStickers(
        stickers,
        [
          ...stickers,
          {
            ...draft,
            label: cleaned,
            audioUrl: audio?.audioUrl,
            audioDurationSec: audio?.audioDurationSec,
          },
        ],
        'sticker:add',
        hasAudio ? '新增語音氣泡評語' : '新增氣泡註解',
      );
      return;
    }
    if (!onCommitStickers) return;
    if (!cleaned && !hasAudio) {
      onCommitStickers(
        stickers,
        stickers.filter((s) => s.id !== stickerId),
        'sticker:delete',
        '刪除氣泡註解',
      );
      return;
    }
    onCommitStickers(
      stickers,
      stickers.map((s) =>
        s.id === stickerId
          ? {
              ...s,
              label: cleaned,
              audioUrl: audio?.audioUrl,
              audioDurationSec: audio?.audioDurationSec,
            }
          : s,
      ),
      'sticker:move',
      hasAudio ? '編輯語音氣泡評語' : '編輯氣泡註解',
    );
  };

  const cursorClass =
    activeTool === 'hand'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'select'
        ? 'cursor-default'
        : activeTool === 'text'
          ? 'cursor-text'
          : 'cursor-crosshair';

  return (
    <div
      className={
        embeddedInScrollStack
          ? 'relative flex w-full flex-col'
          : 'relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F6F2EA]'
      }
    >
      <div
        ref={scrollerRef}
        onTouchStart={(e) => {
          // 雙指捏合縮放（支援左右並排副文件與紙張外緣空白區，任何位置皆可順滑兩指縮放）
          if (e.touches.length === 2) {
            touchSwipeRef.current = null;
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            scrollerPinchRef.current = {
              startDist: Math.max(10, Math.hypot(dx, dy)),
              startZoom: zoom,
            };
            return;
          }
          scrollerPinchRef.current = null;
          if (embeddedInScrollStack || !onSwipeHorizontal || e.touches.length !== 1 || zoom > 1.05) {
            touchSwipeRef.current = null;
            return;
          }
          const t = e.touches[0] as Touch & { touchType?: string };
          // 絕對禁止 Apple Pencil（stylus）觸發左右撥頁，避免書寫或拖曳物件時誤跳頁
          if (t.touchType === 'stylus') {
            touchSwipeRef.current = null;
            return;
          }
          // 選取／拖曳中或未開瀏覽模式時，不觸發手指左右撥頁
          if (
            selectionTransformRef.current ||
            activeTool === 'select' ||
            (activeTool !== 'hand' && activeTool !== null && !applePencilOnly)
          ) {
            touchSwipeRef.current = null;
            return;
          }
          const target = e.target as HTMLElement | null;
          if (
            target?.closest(
              'button, input, textarea, select, audio, [data-sticker-id], [data-selection-box]',
            )
          ) {
            touchSwipeRef.current = null;
            return;
          }
          touchSwipeRef.current = { x: t.clientX, y: t.clientY, t: Date.now() };
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && scrollerPinchRef.current) {
            touchSwipeRef.current = null;
            const dx = e.touches[0].clientX - e.touches[1].clientX;
            const dy = e.touches[0].clientY - e.touches[1].clientY;
            const dist = Math.hypot(dx, dy);
            const nextZoom = clampZoom(
              scrollerPinchRef.current.startZoom * (dist / scrollerPinchRef.current.startDist),
            );
            onZoomChange(nextZoom);
            return;
          }
          if (e.touches.length > 1) touchSwipeRef.current = null;
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2) {
            scrollerPinchRef.current = null;
          }
          const start = touchSwipeRef.current;
          touchSwipeRef.current = null;
          if (!start || !onSwipeHorizontal || e.changedTouches.length !== 1) return;
          const dt = Date.now() - start.t;
          if (dt > 500) return;
          const end = e.changedTouches[0];
          const dx = end.clientX - start.x;
          const dy = end.clientY - start.y;
          if (Math.abs(dx) >= 72 && Math.abs(dx) > Math.abs(dy) * 1.75) {
            // 手指向左撥（dx < 0）＝ 下一題／下一頁（跟鍵盤 →）；向右撥（dx > 0）＝ 上一題／上一頁（跟鍵盤 ←）
            onSwipeHorizontal(dx < 0 ? 1 : -1);
          }
        }}
        onTouchCancel={() => {
          touchSwipeRef.current = null;
          scrollerPinchRef.current = null;
        }}
        className={
          embeddedInScrollStack
            ? 'w-full select-none overflow-visible px-1 py-1'
            : `flex-1 select-none overflow-auto overscroll-none [-webkit-overflow-scrolling:touch] ${
                isFullscreen ? 'px-1.5 pt-2 pb-24' : 'px-3 pt-7 pb-32'
              }`
        }
      >
        <div className="mx-auto w-fit">
          <div
            ref={paperRef}
            style={{ width: `${actualPaperWidth}px` }}
            className="paper-no-select relative shrink-0 overflow-visible rounded-xl bg-white shadow-[0_8px_30px_rgba(30,58,95,0.10)] ring-1 ring-slate-300/70"
          >
            <div className="relative overflow-hidden rounded-xl">
              {effectiveBaseImgSrc ? (
                <img
                  src={effectiveBaseImgSrc}
                  alt="工作紙底圖"
                  draggable={false}
                  onError={handleBaseImgError}
                  style={
                    pageOffsetX !== 0 || pageOffsetY !== 0
                      ? {
                          transform: `translate(${(pageOffsetX * 100).toFixed(2)}%, ${(pageOffsetY * 100).toFixed(2)}%)`,
                        }
                      : undefined
                  }
                  className="pointer-events-none block h-auto w-full select-none rounded-xl transition-transform duration-100"
                />
              ) : (
                <div
                  style={{ aspectRatio: `${Math.max(1, page.width)} / ${Math.max(1, page.height)}` }}
                  className="flex w-full items-center justify-center bg-[#FAF9F6] text-xs font-semibold text-[#8A8983]"
                >
                  正在載入工作紙底圖…
                </div>
              )}
              {isRenderingPdf && (
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-[#FAF6EE]/75 text-xs font-bold text-[#6E6259]">
                  正在高清渲染此頁 PDF…
                </div>
              )}
            </div>

            <canvas
              ref={masterCanvasRef}
              width={canvasBackingWidth}
              height={canvasBackingHeight}
              onPointerDown={editableLayer === 'master' ? handleCanvasPointerDown : undefined}
              onPointerMove={editableLayer === 'master' ? handleCanvasPointerMove : undefined}
              onPointerUp={editableLayer === 'master' ? handleCanvasPointerUp : undefined}
              onPointerCancel={editableLayer === 'master' ? handleCanvasPointerUp : undefined}
              className={`draw-surface absolute inset-0 h-full w-full ${
                editableLayer === 'master' ? `z-10 ${cursorClass}` : 'pointer-events-none z-5'
              }`}
            />
            <TextBoxLayer
              texts={masterDisplayTexts}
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
              onEndEdit={handleEditableTextEndEdit}
              onCommitChange={handleEditableTextCommit}
              getPaperRect={getPaperRect}
            />

            {(editableLayer === 'feedback' || editableLayer === 'student' || editableLayer === 'correction') && (
              <>
                <canvas
                  ref={studentCanvasRef}
                  width={canvasBackingWidth}
                  height={canvasBackingHeight}
                  onPointerDown={editableLayer === 'student' ? handleCanvasPointerDown : undefined}
                  onPointerMove={editableLayer === 'student' ? handleCanvasPointerMove : undefined}
                  onPointerUp={editableLayer === 'student' ? handleCanvasPointerUp : undefined}
                  onPointerCancel={editableLayer === 'student' ? handleCanvasPointerUp : undefined}
                  className={`draw-surface absolute inset-0 h-full w-full ${
                    editableLayer === 'student' ? `z-12 ${cursorClass}` : 'pointer-events-none z-8'
                  }`}
                />
                <TextBoxLayer
                  texts={studentDisplayTexts}
                  editable={
                    editableLayer === 'student' && (activeTool === 'select' || activeTool === 'text')
                  }
                  paperWidthPx={actualPaperWidth}
                  selectedTextId={editableLayer === 'student' ? selectedTextId : null}
                  selectedTextIds={editableLayer === 'student' ? multiSelectedTextIds : []}
                  editingTextId={editableLayer === 'student' ? editingTextId : null}
                  zIndexClass={editableLayer === 'student' ? 'z-16' : 'z-9'}
                  onSelect={(id) => {
                    if (editableLayer !== 'student') return;
                    setSelectedTextId(id);
                    if (id) clearMultiSelection();
                  }}
                  onStartEdit={(id) => {
                    if (editableLayer === 'student') setEditingTextId(id);
                  }}
                  onEndEdit={() => {
                    if (editableLayer === 'student') handleEditableTextEndEdit();
                  }}
                  onCommitChange={editableLayer === 'student' ? handleEditableTextCommit : () => {}}
                  getPaperRect={getPaperRect}
                />
                <canvas
                  ref={feedbackCanvasRef}
                  width={canvasBackingWidth}
                  height={canvasBackingHeight}
                  onPointerDown={editableLayer === 'feedback' ? handleCanvasPointerDown : undefined}
                  onPointerMove={editableLayer === 'feedback' ? handleCanvasPointerMove : undefined}
                  onPointerUp={editableLayer === 'feedback' ? handleCanvasPointerUp : undefined}
                  onPointerCancel={editableLayer === 'feedback' ? handleCanvasPointerUp : undefined}
                  className={`draw-surface absolute inset-0 h-full w-full ${
                    editableLayer === 'feedback' ? `z-12 ${cursorClass}` : 'pointer-events-none z-14'
                  }`}
                />
                <TextBoxLayer
                  texts={feedbackDisplayTexts}
                  editable={
                    editableLayer === 'feedback' && (activeTool === 'select' || activeTool === 'text')
                  }
                  paperWidthPx={actualPaperWidth}
                  selectedTextId={editableLayer === 'feedback' ? selectedTextId : null}
                  selectedTextIds={editableLayer === 'feedback' ? multiSelectedTextIds : []}
                  editingTextId={editableLayer === 'feedback' ? editingTextId : null}
                  zIndexClass={editableLayer === 'feedback' ? 'z-16' : 'z-15'}
                  onSelect={(id) => {
                    if (editableLayer !== 'feedback') return;
                    setSelectedTextId(id);
                    if (id) {
                      clearMultiSelection();
                      setSelectedStickerId(null);
                    }
                  }}
                  onStartEdit={(id) => {
                    if (editableLayer === 'feedback') setEditingTextId(id);
                  }}
                  onEndEdit={() => {
                    if (editableLayer === 'feedback') handleEditableTextEndEdit();
                  }}
                  onCommitChange={editableLayer === 'feedback' ? handleEditableTextCommit : () => {}}
                  getPaperRect={getPaperRect}
                />
                <canvas
                  ref={correctionCanvasRef}
                  width={canvasBackingWidth}
                  height={canvasBackingHeight}
                  onPointerDown={editableLayer === 'correction' ? handleCanvasPointerDown : undefined}
                  onPointerMove={editableLayer === 'correction' ? handleCanvasPointerMove : undefined}
                  onPointerUp={editableLayer === 'correction' ? handleCanvasPointerUp : undefined}
                  onPointerCancel={editableLayer === 'correction' ? handleCanvasPointerUp : undefined}
                  className={`draw-surface absolute inset-0 h-full w-full ${
                    editableLayer === 'correction' ? `z-14 ${cursorClass}` : 'pointer-events-none z-13'
                  }`}
                />
                <TextBoxLayer
                  texts={correctionDisplayTexts}
                  editable={
                    editableLayer === 'correction' && (activeTool === 'select' || activeTool === 'text')
                  }
                  paperWidthPx={actualPaperWidth}
                  selectedTextId={editableLayer === 'correction' ? selectedTextId : null}
                  selectedTextIds={editableLayer === 'correction' ? multiSelectedTextIds : []}
                  editingTextId={editableLayer === 'correction' ? editingTextId : null}
                  zIndexClass={editableLayer === 'correction' ? 'z-17' : 'z-15'}
                  onSelect={(id) => {
                    if (editableLayer !== 'correction') return;
                    setSelectedTextId(id);
                    if (id) clearMultiSelection();
                  }}
                  onStartEdit={(id) => {
                    if (editableLayer === 'correction') setEditingTextId(id);
                  }}
                  onEndEdit={() => {
                    if (editableLayer === 'correction') handleEditableTextEndEdit();
                  }}
                  onCommitChange={editableLayer === 'correction' ? handleEditableTextCommit : () => {}}
                  getPaperRect={getPaperRect}
                />
                <StickerLayer
                  stickers={displayStickers}
                  editable={editableLayer === 'feedback'}
                  allowDrag={editableLayer === 'feedback' && (activeTool === 'select' || activeTool === 'stamp')}
                  paperWidthPx={actualPaperWidth}
                  selectedStickerId={editableLayer === 'feedback' ? selectedStickerId : null}
                  selectedStickerIds={editableLayer === 'feedback' ? multiSelectedStickerIds : []}
                  editingPinId={editableLayer === 'feedback' ? editingPinId : null}
                  onStartEditPin={(id) => {
                    if (editableLayer !== 'feedback') return;
                    setEditingPinId(id);
                    if (!id && pendingPinSticker) setPendingPinSticker(null);
                  }}
                  onUpdatePinComment={handleUpdatePinComment}
                  onUploadVoiceNote={onUploadVoiceNote}
                  onSelect={(id) => {
                    if (editableLayer !== 'feedback') return;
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
                    if (pendingPinSticker && pendingPinSticker.id === id) {
                      setPendingPinSticker(null);
                      setEditingPinId(null);
                      setSelectedStickerId(null);
                      return;
                    }
                    setSelectedStickerId(null);
                    setEditingPinId(null);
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

            {/* 獨立即時書寫疊層（O(1) 渲染，不重繪整頁既有筆跡） */}
            <canvas
              ref={liveCanvasRef}
              width={canvasBackingWidth}
              height={canvasBackingHeight}
              className="pointer-events-none absolute inset-0 z-13 h-full w-full"
            />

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

            {/* 單選筆跡或框選多物件時的聯合選取框：拖曳框內即時同步移位、拉四角圓點即時同步縮放 ＋ 集體改色／刪除 */}
            {selectionSummary && (() => {
              const rawBox = selectionSummary.box;
              const t = selectionTransform;
              const liveBox = t
                ? {
                    x: t.cx + (rawBox.x - t.cx) * t.scale + t.dx,
                    y: t.cy + (rawBox.y - t.cy) * t.scale + t.dy,
                    w: rawBox.w * t.scale,
                    h: rawBox.h * t.scale,
                  }
                : rawBox;

              const startCornerResize = (e: React.PointerEvent) => {
                if (activeTool !== 'select') return;
                e.stopPropagation();
                const rect = getPaperRect();
                if (!rect || rect.width <= 0 || rect.height <= 0) return;
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                const cx = rawBox.x + rawBox.w / 2;
                const cy = rawBox.y + rawBox.h / 2;
                const centerPxX = rect.left + cx * rect.width;
                const centerPxY = rect.top + cy * rect.height;
                const startDistPx = Math.max(
                  12,
                  Math.hypot(e.clientX - centerPxX, e.clientY - centerPxY),
                );
                selectionTransformRef.current = {
                  mode: 'resize',
                  startClientX: e.clientX,
                  startClientY: e.clientY,
                  cx,
                  cy,
                  startDistPx,
                  dx: 0,
                  dy: 0,
                  scale: 1,
                };
                setSelectionTransform({ dx: 0, dy: 0, scale: 1, cx, cy });
              };

              const handleSelectionPointerMove = (e: React.PointerEvent) => {
                const drag = selectionTransformRef.current;
                if (!drag) return;
                const rect = getPaperRect();
                if (!rect || rect.width <= 0 || rect.height <= 0) return;
                e.stopPropagation();
                if (drag.mode === 'move') {
                  const dx = (e.clientX - drag.startClientX) / rect.width;
                  const dy = (e.clientY - drag.startClientY) / rect.height;
                  drag.dx = dx;
                  drag.dy = dy;
                  setSelectionTransform({ dx, dy, scale: 1, cx: drag.cx, cy: drag.cy });
                } else {
                  const centerPxX = rect.left + drag.cx * rect.width;
                  const centerPxY = rect.top + drag.cy * rect.height;
                  const curDistPx = Math.hypot(e.clientX - centerPxX, e.clientY - centerPxY);
                  const nextScale = Math.max(0.35, Math.min(3, curDistPx / drag.startDistPx));
                  drag.scale = nextScale;
                  setSelectionTransform({ dx: 0, dy: 0, scale: nextScale, cx: drag.cx, cy: drag.cy });
                }
              };

              const handleSelectionPointerUp = (e: React.PointerEvent) => {
                const drag = selectionTransformRef.current;
                if (!drag) return;
                e.stopPropagation();
                selectionTransformRef.current = null;
                setSelectionTransform(null);
                if (drag.mode === 'move') {
                  commitMoveCurrentSelection(drag.dx, drag.dy);
                } else if (Math.abs(drag.scale - 1) >= 0.02) {
                  scaleCurrentSelection(drag.scale);
                }
              };

              const handleSelectionPointerCancel = () => {
                selectionTransformRef.current = null;
                setSelectionTransform(null);
              };

              return (
                <div
                  data-selection-box="true"
                  style={{
                    left: `${liveBox.x * 100}%`,
                    top: `${liveBox.y * 100}%`,
                    width: `${liveBox.w * 100}%`,
                    height: `${liveBox.h * 100}%`,
                  }}
                  onPointerDown={(e) => {
                    if (activeTool !== 'select') return;
                    e.stopPropagation();
                    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                    const cx = rawBox.x + rawBox.w / 2;
                    const cy = rawBox.y + rawBox.h / 2;
                    selectionTransformRef.current = {
                      mode: 'move',
                      startClientX: e.clientX,
                      startClientY: e.clientY,
                      cx,
                      cy,
                      startDistPx: 1,
                      dx: 0,
                      dy: 0,
                      scale: 1,
                    };
                    setSelectionTransform({ dx: 0, dy: 0, scale: 1, cx, cy });
                  }}
                  onPointerMove={handleSelectionPointerMove}
                  onPointerUp={handleSelectionPointerUp}
                  onPointerCancel={handleSelectionPointerCancel}
                  title="拖曳框內可即時移位，拉動四角圓點可自由縮放"
                  className="pointer-events-auto absolute z-28 cursor-move touch-none rounded-lg border-2 border-dashed border-[#D9381E] bg-[#D9381E]/8 active:cursor-grabbing"
                >
                  {/* 四角自由拖拉縮放圓點（支援滑鼠、手指與 Apple Pencil） */}
                  {(
                    [
                      { pos: '-top-2 -left-2 cursor-nwse-resize', key: 'nw' },
                      { pos: '-top-2 -right-2 cursor-nesw-resize', key: 'ne' },
                      { pos: '-bottom-2 -left-2 cursor-nesw-resize', key: 'sw' },
                      { pos: '-bottom-2 -right-2 cursor-nwse-resize', key: 'se' },
                    ] as const
                  ).map((corner) => (
                    <div
                      key={corner.key}
                      data-selection-box="true"
                      onPointerDown={startCornerResize}
                      onPointerMove={handleSelectionPointerMove}
                      onPointerUp={handleSelectionPointerUp}
                      onPointerCancel={handleSelectionPointerCancel}
                      title="按住拖拉即可等比放大或縮小"
                      className={`pointer-events-auto absolute ${corner.pos} h-4 w-4 touch-none rounded-full border-2 border-[#D9381E] bg-white shadow-md transition hover:scale-125`}
                    />
                  ))}

                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="pointer-events-auto absolute bottom-full left-1/2 mb-2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#E6E5DF] bg-white/95 px-2.5 py-1 shadow-xl backdrop-blur-md"
                  >
                    {(selectedStrokeIds.length > 0 ||
                      multiSelectedTextIds.length > 0 ||
                      Boolean(selectedTextId)) && (
                      <>
                        <div className="flex items-center gap-1">
                          {INK_COLORS.slice(0, 6).map((c) => (
                            <button
                              key={c.hex}
                              type="button"
                              title={`集體改為${c.name}`}
                              onClick={(e) => {
                                e.stopPropagation();
                                recolorCurrentSelection(c.hex);
                              }}
                              className="h-4 w-4 rounded-full border border-white shadow-2xs transition hover:scale-115"
                              style={{ backgroundColor: c.hex }}
                            />
                          ))}
                          <label
                            title="集體自由選色"
                            onClick={(e) => e.stopPropagation()}
                            className="relative flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border border-white shadow-2xs transition hover:scale-115"
                            style={{
                              background:
                                'conic-gradient(#EF4444, #F59E0B, #EAB308, #22C55E, #06B6D4, #3B82F6, #A855F7, #EC4899, #EF4444)',
                            }}
                          >
                            <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
                            <input
                              type="color"
                              aria-label="集體自由選色"
                              defaultValue="#D9381E"
                              onChange={(e) => recolorCurrentSelection(e.target.value)}
                              className="sr-only"
                            />
                          </label>
                        </div>
                        <span className="h-4 w-px bg-[#E6E5DF]" />
                      </>
                    )}

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteCurrentSelection();
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-[#B55647] px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-[#9E493B]"
                    >
                      <Trash2 className="h-3 w-3" />
                      {selectionSummary.count > 1 ? `刪除 ${selectionSummary.count} 項` : '刪除'}
                    </button>
                  </div>
                </div>
              );
            })()}

            <AnswerZoneOverlay
              zones={zones}
              selectedZoneId={selectedZoneId}
              viewingSchemeZoneId={viewingSchemeZoneId}
              isZoneMode={activeTool === 'zone'}
              zoneScoreMap={zoneScoreMap}
              onZoneScoreChange={onZoneScoreChange}
              studentReadOnly={editableLayer === 'student'}
              draftZoneRect={draftZoneRect}
              onSelectZone={onSelectZone}
              onToggleScheme={onToggleScheme}
              onDeleteZone={editableLayer === 'master' ? onDeleteZone : undefined}
              onUpdateZoneRect={editableLayer === 'master' ? onUpdateZoneRect : undefined}
              getPaperRect={getPaperRect}
            />
          </div>
        </div>
      </div>

      {!embeddedInScrollStack && (
      <div
        className={`absolute top-2.5 right-2.5 z-25 flex items-center gap-0.5 rounded-full border border-[#E6E5DF] bg-white/92 px-1 py-0.5 text-[11px] font-bold text-[#2F3330] shadow-md backdrop-blur-md xl:top-auto xl:bottom-2.5 ${
          zoomPillSide === 'left' ? 'xl:right-auto xl:left-2.5' : 'xl:right-2.5'
        }`}
      >
        <button
          type="button"
          onClick={() => stepZoomAnchored(zoom - 0.25)}
          title="縮小紙張"
          className="rounded-full p-1 transition hover:bg-slate-200/70"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => stepZoomAnchored(1)}
          title="一鍵還原 100% 適應寬度"
          className="min-w-10 rounded-full px-1 py-0.5 text-center tabular-nums transition hover:bg-[#EBF2F7]"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => stepZoomAnchored(zoom + 0.25)}
          title="放大紙張"
          className="rounded-full p-1 transition hover:bg-slate-200/70"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
      </div>
      )}
    </div>
  );
}
