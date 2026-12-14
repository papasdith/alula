import { useRef, useState } from 'react';
import { X } from 'lucide-react';
import { clamp01, getStickerDefinition, type StickerItem } from '@/core';

interface StickerLayerProps {
  stickers: StickerItem[];
  editable: boolean;
  allowDrag: boolean;
  selectedStickerId: string | null;
  selectedStickerIds?: readonly string[];
  onSelect: (id: string | null) => void;
  onMoveCommit: (prev: StickerItem[], next: StickerItem[]) => void;
  onDeleteSticker: (stickerId: string) => void;
  getPaperRect: () => DOMRect | null;
}

/**
 * 貼紙與常用評語圖層：
 * - 選取模式下點一下即顯示清晰「× 刪除按鈕」並可拖曳搬移
 * - 支援符號（含 ✓✓ / △）、分數貼紙（含自訂）、書籤 Tag（含自訂）與常用評語
 * - 仍保留雙擊／雙點快速刪除（支援 Undo 還原）
 */
export function StickerLayer({
  stickers,
  editable,
  allowDrag,
  selectedStickerId,
  selectedStickerIds = [],
  onSelect,
  onMoveCommit,
  onDeleteSticker,
  getPaperRect,
}: StickerLayerProps) {
  const [draggingItem, setDraggingItem] = useState<StickerItem | null>(null);
  const dragRef = useRef<{
    origin: StickerItem;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef<{ id: string; time: number; x: number; y: number } | null>(null);
  const recentlyDeletedRef = useRef<{ id: string; time: number } | null>(null);

  const deleteOnce = (id: string) => {
    const now = Date.now();
    if (
      recentlyDeletedRef.current &&
      recentlyDeletedRef.current.id === id &&
      now - recentlyDeletedRef.current.time < 500
    ) {
      return;
    }
    recentlyDeletedRef.current = { id, time: now };
    dragRef.current = null;
    setDraggingItem(null);
    onDeleteSticker(id);
  };

  const handlePointerDown = (e: React.PointerEvent, item: StickerItem) => {
    if (!editable) return;
    if ((e.target as HTMLElement).closest('button')) return;
    e.stopPropagation();

    const now = Date.now();
    const prev = lastTapRef.current;
    if (
      prev &&
      prev.id === item.id &&
      now - prev.time < 450 &&
      Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 36
    ) {
      lastTapRef.current = null;
      deleteOnce(item.id);
      return;
    }
    lastTapRef.current = { id: item.id, time: now, x: e.clientX, y: e.clientY };

    if (!allowDrag) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelect(item.id);
    dragRef.current = {
      origin: { ...item },
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    setDraggingItem({ ...item });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = getPaperRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    e.stopPropagation();

    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4) {
      drag.moved = true;
    }
    setDraggingItem({
      ...drag.origin,
      x: clamp01(drag.origin.x + dx),
      y: clamp01(drag.origin.y + dy),
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    dragRef.current = null;
    const finalItem = draggingItem;
    setDraggingItem(null);

    if (drag.moved && finalItem) {
      const next = stickers.map((s) => (s.id === finalItem.id ? finalItem : s));
      onMoveCommit(stickers, next);
    }
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-25">
      {stickers.map((raw) => {
        const item = draggingItem && draggingItem.id === raw.id ? draggingItem : raw;
        const def = getStickerDefinition(item.presetId);
        const isSingleSelected = editable && selectedStickerId === item.id;
        const isMultiSelected = editable && selectedStickerIds.includes(item.id);
        const isSelected = isSingleSelected || isMultiSelected;
        const isTag = item.category === 'tag';
        const isComment = item.category === 'comment';
        const isScore = item.category === 'score';

        // 紙面四類貼紙視覺明確區分（Paper & Ink 風格）：
        // 1. 書籤標籤（tag）：圓角膠囊＋按語意分色（佳句綠／錯別字紅／需跟進琥珀／自訂墨藍）＋小圓點
        // 2. 文字評語（comment）：85% 柔白紙＋淺灰框＋左硃砂紅細邊＋硃砂紅字（老師紅筆批語）
        // 3. 分數貼紙（score）：淡紅底＋紅框＋粗體印章
        // 4. 符號貼紙（symbol）：對應語意色印章（綠剔、紅叉、琥珀三角等）
        const isTransparent = item.bgStyle === 'transparent';
        const color = isComment
          ? '#D9381E'
          : isTag
            ? (def?.color ?? '#1E3A5F')
            : isScore
              ? (def?.color ?? '#D9381E')
              : (def?.color ?? '#2D6A4F');
        const bg = isTransparent
          ? 'transparent'
          : isComment
            ? 'rgba(255, 255, 255, 0.86)'
            : isTag
              ? (def?.bg ?? '#E8EEF5')
              : isScore
                ? (def?.bg ?? '#FDECE9')
                : (def?.bg ?? '#E8F5EE');
        const border = isTransparent
          ? 'transparent'
          : isComment
            ? '#CBD5E1'
            : isTag
              ? (def?.border ?? '#B8C9DF')
              : isScore
                ? (def?.border ?? '#F5B5A9')
                : (def?.border ?? '#95D5B2');
        const isLongComment = isComment && item.label.length > 16;

        return (
          <div
            key={item.id}
            data-sticker-id={item.id}
            onPointerDown={(e) => handlePointerDown(e, item)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onDoubleClick={(e) => {
              if (!editable) return;
              e.stopPropagation();
              deleteOnce(item.id);
            }}
            title={editable ? '點選可拖曳或刪除 · 雙擊即刪' : item.label}
            style={{
              left: `${item.x * 100}%`,
              top: `${item.y * 100}%`,
              color,
              backgroundColor: bg,
              borderColor: border,
              ...(isComment && !isTransparent
                ? { borderLeftColor: '#D9381E', borderLeftWidth: '2.5px' }
                : {}),
              ...(isTransparent
                ? { textShadow: '0 0 3px rgba(255,255,255,0.92), 0 0 1px rgba(255,255,255,0.95)' }
                : {}),
            }}
            className={`no-touch-select absolute border transition-transform ${
              isTransparent
                ? isComment || isTag
                  ? 'font-bold'
                  : 'font-extrabold'
                : isComment || isTag
                  ? 'font-semibold shadow-xs'
                  : 'font-bold shadow-md'
            } ${
              item.anchor === 'bottom-right'
                ? '-translate-x-full -translate-y-full'
                : '-translate-x-1/2 -translate-y-1/2'
            } ${
              editable && allowDrag
                ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
                : 'pointer-events-none'
            } ${
              isComment
                ? `rounded-md px-2 py-0.5 text-left text-[11px] leading-snug ${
                    isLongComment ? 'max-w-[200px] whitespace-normal' : 'whitespace-nowrap'
                  }`
                : isTag
                  ? 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] tracking-wide whitespace-nowrap'
                  : isScore
                    ? 'flex min-w-9 items-center justify-center rounded-lg px-2 py-0.5 text-sm font-extrabold leading-none'
                    : 'flex min-w-8 items-center justify-center rounded-xl px-2 py-1 text-base font-extrabold leading-none'
            } ${isSelected ? 'z-30 scale-105 ring-2 ring-[#1E3A5F] ring-offset-1' : ''}`}
          >
            {isTag && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: color }}
              />
            )}
            {item.label}

            {/* 單選狀態顯示明確「× 刪除」掣（任何模式下點中貼紙皆可一按即刪） */}
            {isSingleSelected && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  deleteOnce(item.id);
                }}
                title="刪除此貼紙"
                className="pointer-events-auto absolute -top-2.5 -right-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#D9381E] text-white shadow-md hover:bg-[#B82D16]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
