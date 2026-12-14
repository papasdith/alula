import { useRef, useState } from 'react';
import { ClipboardList, Move, Trash2 } from 'lucide-react';
import { clampRect01, type AnswerZone, type NormalizedRect } from '@/core';

type ResizeCorner = 'nw' | 'ne' | 'sw' | 'se';

interface AnswerZoneOverlayProps {
  zones: AnswerZone[];
  selectedZoneId: string | null;
  viewingSchemeZoneId: string | null;
  isZoneMode: boolean;
  /** 批改模式下顯示各題即時分數徽章，且支援直接於左上角輸入數字分數 */
  zoneScoreMap?: ReadonlyMap<string, number | null>;
  onZoneScoreChange?: (zoneId: string, score: number | null) => void;
  /** 學生端唯讀得分呈現（只顯示老師已給分之題框與分色得分標籤，零評分操作） */
  studentReadOnly?: boolean;
  draftZoneRect: NormalizedRect | null;
  onSelectZone: (zoneId: string) => void;
  onToggleScheme: (zoneId: string) => void;
  /** 備課頁專屬：允許直接於左上角刪除答題框、拖移位置及拉角調整大細 */
  onDeleteZone?: (zoneId: string) => void;
  onUpdateZoneRect?: (zoneId: string, rect: NormalizedRect) => void;
  getPaperRect?: () => DOMRect | null;
}

const MIN_ZONE_W = 0.035;
const MIN_ZONE_H = 0.024;

function computeResizedRect(
  origin: NormalizedRect,
  corner: ResizeCorner,
  dx: number,
  dy: number,
): NormalizedRect {
  let left = origin.x;
  let top = origin.y;
  let right = origin.x + origin.w;
  let bottom = origin.y + origin.h;

  if (corner === 'nw' || corner === 'sw') {
    left = Math.max(0, Math.min(right - MIN_ZONE_W, origin.x + dx));
  }
  if (corner === 'ne' || corner === 'se') {
    right = Math.min(1, Math.max(left + MIN_ZONE_W, origin.x + origin.w + dx));
  }
  if (corner === 'nw' || corner === 'ne') {
    top = Math.max(0, Math.min(bottom - MIN_ZONE_H, origin.y + dy));
  }
  if (corner === 'sw' || corner === 'se') {
    bottom = Math.min(1, Math.max(top + MIN_ZONE_H, origin.y + origin.h + dy));
  }

  return clampRect01({
    x: left,
    y: top,
    w: right - left,
    h: bottom - top,
  });
}

/**
 * 答題框選座標層（嚴格綁定在 Paper Container 內部 0%–100%，絕不外凸漂移）：
 * - 每個答題區座標先經 clampRect01 鎖定於紙張範圍內
 * - 題號、直接分數輸入框與「評分準則」膠囊精巧貼於框內左上緣（top-1 left-1.5），絕不遮擋框外上方印刷題目
 * - 備課模式下：左上角可直接刪除框或拖曳移動，四角把手可直接調整大細
 */
export function AnswerZoneOverlay({
  zones,
  selectedZoneId,
  viewingSchemeZoneId,
  isZoneMode,
  zoneScoreMap,
  onZoneScoreChange,
  studentReadOnly = false,
  draftZoneRect,
  onSelectZone,
  onToggleScheme,
  onDeleteZone,
  onUpdateZoneRect,
  getPaperRect,
}: AnswerZoneOverlayProps) {
  const [liveDrag, setLiveDrag] = useState<{ zoneId: string; rect: NormalizedRect } | null>(null);
  const dragSessionRef = useRef<{
    zoneId: string;
    mode: 'move' | ResizeCorner;
    origin: NormalizedRect;
    startClientX: number;
    startClientY: number;
    moved: boolean;
  } | null>(null);

  const canEditGeometry = Boolean(onUpdateZoneRect && getPaperRect && !studentReadOnly);

  const startGeometryDrag = (
    e: React.PointerEvent,
    zone: AnswerZone,
    mode: 'move' | ResizeCorner,
  ) => {
    if (!canEditGeometry) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelectZone(zone.id);
    const origin = clampRect01(zone);
    dragSessionRef.current = {
      zoneId: zone.id,
      mode,
      origin,
      startClientX: e.clientX,
      startClientY: e.clientY,
      moved: false,
    };
    setLiveDrag({ zoneId: zone.id, rect: origin });
  };

  const handleGeometryMove = (e: React.PointerEvent) => {
    const sess = dragSessionRef.current;
    if (!sess || !getPaperRect) return;
    const paperRect = getPaperRect();
    if (!paperRect || paperRect.width <= 0 || paperRect.height <= 0) return;
    e.stopPropagation();

    const dx = (e.clientX - sess.startClientX) / paperRect.width;
    const dy = (e.clientY - sess.startClientY) / paperRect.height;
    if (Math.hypot(e.clientX - sess.startClientX, e.clientY - sess.startClientY) > 3) {
      sess.moved = true;
    }

    let nextRect: NormalizedRect;
    if (sess.mode === 'move') {
      const nextX = Math.max(0, Math.min(1 - sess.origin.w, sess.origin.x + dx));
      const nextY = Math.max(0, Math.min(1 - sess.origin.h, sess.origin.y + dy));
      nextRect = { x: nextX, y: nextY, w: sess.origin.w, h: sess.origin.h };
    } else {
      nextRect = computeResizedRect(sess.origin, sess.mode, dx, dy);
    }
    setLiveDrag({ zoneId: sess.zoneId, rect: nextRect });
  };

  const handleGeometryEnd = (e: React.PointerEvent) => {
    const sess = dragSessionRef.current;
    if (!sess) return;
    e.stopPropagation();
    dragSessionRef.current = null;
    const finalDrag = liveDrag;
    setLiveDrag(null);
    if (sess.moved && finalDrag && finalDrag.zoneId === sess.zoneId && onUpdateZoneRect) {
      onUpdateZoneRect(sess.zoneId, finalDrag.rect);
    }
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {zones.map((zone) => {
        const safe =
          liveDrag && liveDrag.zoneId === zone.id ? liveDrag.rect : clampRect01(zone);
        const isSelected = selectedZoneId === zone.id;
        const isSchemeOpen = viewingSchemeZoneId === zone.id;
        const hasScheme = Boolean(zone.markingScheme?.text?.trim());
        const earnedScore = zoneScoreMap?.get(zone.id) ?? null;
        const showResizeHandles = canEditGeometry && (isSelected || isZoneMode);

        if (studentReadOnly) {
          // 學生端未給分前保持 100% 乾淨紙張；已給分只顯示清爽分色小徽章（不畫礙眼大框，零遮字）
          if (earnedScore === null) return null;
          const tone =
            zone.maxScore > 0 && earnedScore >= zone.maxScore
              ? {
                  pill: 'bg-[#F0FDF4]/95 border-[#86EFAC] text-[#15803D]',
                  dot: 'bg-[#16A34A]',
                }
              : earnedScore > 0
                ? {
                    pill: 'bg-[#FFF7ED]/95 border-[#FDBA74] text-[#C2410C]',
                    dot: 'bg-[#EA580C]',
                  }
                : {
                    pill: 'bg-[#FEF2F2]/95 border-[#FCA5A5] text-[#B91C1C]',
                    dot: 'bg-[#D9381E]',
                  };

          return (
            <span
              key={zone.id}
              data-zone-id={zone.id}
              style={{
                top: `${safe.y * 100}%`,
                right: '1.8%',
              }}
              className={`pointer-events-none absolute inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold shadow-xs backdrop-blur-xs ${tone.pill}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
              {zone.label} · {earnedScore}/{zone.maxScore}
            </span>
          );
        }

        return (
          <div
            key={zone.id}
            data-zone-id={zone.id}
            style={{
              left: `${safe.x * 100}%`,
              top: `${safe.y * 100}%`,
              width: `${safe.w * 100}%`,
              height: `${safe.h * 100}%`,
            }}
            className={`absolute rounded-lg border-2 transition-colors ${
              isSelected || isSchemeOpen
                ? 'border-[#1E3A5F] bg-[#1E3A5F]/5'
                : isZoneMode
                  ? 'border-[#1E3A5F]/65 bg-[#1E3A5F]/4'
                  : 'border-dashed border-[#1E3A5F]/35'
            }`}
          >
            {/* 精巧貼於答題框內左上緣，永不遮蓋上方印刷題幹文字 */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute top-1 left-1.5 flex flex-wrap items-center gap-1 rounded-lg bg-white/90 px-1 py-0.5 shadow-xs backdrop-blur-sm"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectZone(zone.id);
                }}
                className="inline-flex items-center gap-1 rounded-md bg-[#1E3A5F] px-1.5 py-0.5 text-[11px] font-bold text-white transition hover:bg-[#162C49]"
              >
                <span>{zone.label}</span>
                {!onZoneScoreChange && <span className="opacity-80">· {zone.maxScore}分</span>}
              </button>

              {/* 備課模式：直接於左上角拖移位置與刪除答題框 */}
              {canEditGeometry && (
                <button
                  type="button"
                  onPointerDown={(e) => startGeometryDrag(e, zone, 'move')}
                  onPointerMove={handleGeometryMove}
                  onPointerUp={handleGeometryEnd}
                  onPointerCancel={handleGeometryEnd}
                  title="拖曳移動此答題框位置"
                  className="no-touch-select inline-flex cursor-grab items-center justify-center rounded-md bg-slate-100 p-1 text-slate-600 transition hover:bg-[#E8EEF5] hover:text-[#1E3A5F] active:cursor-grabbing"
                >
                  <Move className="h-3 w-3" />
                </button>
              )}

              {/* 批改模式：答題框左上角可直接文字輸入數字分數 */}
              {onZoneScoreChange ? (
                <div
                  className="inline-flex items-center gap-0.5 rounded-md border border-[#95D5B2] bg-[#E8F5EE] px-1.5 py-0.5 text-[11px] font-extrabold text-[#2D6A4F]"
                  title={`直接輸入 ${zone.label} 分數（滿分 ${zone.maxScore} 分）`}
                >
                  <input
                    type="number"
                    min={0}
                    max={zone.maxScore > 0 ? zone.maxScore * 2 : 100}
                    step={0.5}
                    value={earnedScore ?? ''}
                    placeholder="--"
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') {
                        onZoneScoreChange(zone.id, null);
                      } else {
                        const num = Number(raw);
                        if (Number.isFinite(num) && num >= 0) {
                          onZoneScoreChange(zone.id, num);
                        }
                      }
                    }}
                    className="w-9 rounded bg-white/95 px-1 py-0 text-center text-[11px] font-extrabold text-[#2D6A4F] outline-none ring-1 ring-[#95D5B2]/80 focus:ring-[#1E3A5F]"
                  />
                  <span>/{zone.maxScore}</span>
                </div>
              ) : (
                earnedScore !== null && (
                  <span className="rounded-md bg-[#E8F5EE] px-1.5 py-0.5 text-[11px] font-extrabold text-[#2D6A4F] ring-1 ring-[#95D5B2]">
                    {earnedScore}/{zone.maxScore}
                  </span>
                )
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleScheme(zone.id);
                }}
                title="開啟／切換此題評分準則（Marking Scheme）"
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold transition ${
                  isSchemeOpen
                    ? 'bg-[#D9381E] text-white'
                    : hasScheme
                      ? 'bg-[#FEF6E7] text-[#9A5B13] ring-1 ring-[#F3D299] hover:bg-[#FCECC8]'
                      : 'bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-100'
                }`}
              >
                <ClipboardList className="h-3 w-3" />
                評分
              </button>

              {onDeleteZone && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteZone(zone.id);
                  }}
                  title={`刪除答題框 ${zone.label}`}
                  className="inline-flex items-center justify-center rounded-md bg-rose-50 p-1 text-[#D9381E] transition hover:bg-[#D9381E] hover:text-white"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              )}
            </div>

            {/* 備課模式：四角縮放把手（支援滑鼠及 iPad 觸控拉動改大細） */}
            {showResizeHandles &&
              (
                [
                  { corner: 'nw' as const, pos: '-top-1.5 -left-1.5 cursor-nwse-resize' },
                  { corner: 'ne' as const, pos: '-top-1.5 -right-1.5 cursor-nesw-resize' },
                  { corner: 'sw' as const, pos: '-bottom-1.5 -left-1.5 cursor-nesw-resize' },
                  { corner: 'se' as const, pos: '-bottom-1.5 -right-1.5 cursor-nwse-resize' },
                ] as const
              ).map(({ corner, pos }) => (
                <div
                  key={corner}
                  role="button"
                  aria-label="調整答題框大小"
                  onPointerDown={(e) => startGeometryDrag(e, zone, corner)}
                  onPointerMove={handleGeometryMove}
                  onPointerUp={handleGeometryEnd}
                  onPointerCancel={handleGeometryEnd}
                  className={`no-touch-select pointer-events-auto absolute h-3.5 w-3.5 rounded-full border-2 border-[#1E3A5F] bg-white shadow-sm transition hover:scale-125 hover:bg-[#1E3A5F] ${pos}`}
                />
              ))}
          </div>
        );
      })}

      {draftZoneRect && (() => {
        const safeDraft = clampRect01(draftZoneRect);
        return (
          <div
            style={{
              left: `${safeDraft.x * 100}%`,
              top: `${safeDraft.y * 100}%`,
              width: `${safeDraft.w * 100}%`,
              height: `${safeDraft.h * 100}%`,
            }}
            className="absolute rounded-lg border-2 border-[#1E3A5F] bg-[#1E3A5F]/12"
          />
        );
      })()}
    </div>
  );
}
