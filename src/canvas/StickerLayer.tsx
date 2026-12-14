import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, MessageSquareText, Trash2, X } from 'lucide-react';
import { clamp01, getStickerDefinition, type StickerItem } from '@/core';

interface StickerLayerProps {
  stickers: StickerItem[];
  editable: boolean;
  allowDrag: boolean;
  selectedStickerId: string | null;
  selectedStickerIds?: readonly string[];
  /** 剛釘下但尚未輸入完成的氣泡註解 ID（僅本機編輯，確認後才同步） */
  editingPinId?: string | null;
  onStartEditPin?: (id: string | null) => void;
  onUpdatePinComment?: (stickerId: string, nextText: string) => void;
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
  editingPinId = null,
  onStartEditPin,
  onUpdatePinComment,
  onSelect,
  onMoveCommit,
  onDeleteSticker,
  getPaperRect,
}: StickerLayerProps) {
  const [draggingItem, setDraggingItem] = useState<StickerItem | null>(null);
  const [openReadPinId, setOpenReadPinId] = useState<string | null>(null);
  const [pinDraftText, setPinDraftText] = useState('');
  const pinTextareaRef = useRef<HTMLTextAreaElement>(null);

  // 為本頁所有氣泡註解（pin）依建立順序編配 ①、②、③ 編號
  const pinNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    let n = 0;
    for (const s of stickers) {
      if (s.category === 'pin') {
        n += 1;
        map.set(s.id, n);
      }
    }
    return map;
  }, [stickers]);

  useEffect(() => {
    if (!editingPinId) return;
    const target = stickers.find((s) => s.id === editingPinId);
    if (!target) return;
    setPinDraftText(target.label);
    const raf = window.requestAnimationFrame(() => {
      const el = pinTextareaRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editingPinId]);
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
        const isSingleSelected = editable && selectedStickerId === item.id;
        const isMultiSelected = editable && selectedStickerIds.includes(item.id);
        const isSelected = isSingleSelected || isMultiSelected;

        // 獨立渲染：氣泡註解（Pin Comment ① ② ③），零遮字且支援長評語展開與編輯
        if (item.category === 'pin') {
          const pinNo = pinNumberMap.get(item.id) ?? 1;
          const isEditingPin = editable && editingPinId === item.id;
          const isReadOpen = !editable && openReadPinId === item.id;
          // 若氣泡靠右半邊，展開卡片自動向左靠齊以免超出紙張右邊界
          const alignRight = item.x > 0.58;
          // 唯讀端（學生）絕不顯示未輸入完成的空白氣泡
          if (!editable && item.label.trim() === '') return null;

          return (
            <div
              key={item.id}
              data-sticker-id={item.id}
              style={{
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
              }}
              className="pointer-events-auto absolute z-28 -translate-x-1/2 -translate-y-1/2"
              onPointerDown={(e) => {
                e.stopPropagation();
                if (editable && allowDrag && !isEditingPin) {
                  handlePointerDown(e, item);
                }
              }}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (editable) {
                    onSelect(item.id);
                    onStartEditPin?.(isEditingPin ? null : item.id);
                  } else {
                    setOpenReadPinId((curr) => (curr === item.id ? null : item.id));
                  }
                }}
                title={
                  editable
                    ? `氣泡註解 #${pinNo}：點擊檢視／編輯評語`
                    : `老師評語 #${pinNo}：點擊展開閱讀`
                }
                className={`no-touch-select flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#D9381E] text-[11px] font-black text-white shadow-md transition hover:scale-110 ${
                  isSelected || isEditingPin || isReadOpen
                    ? 'scale-110 ring-2 ring-[#1E3A5F] ring-offset-1'
                    : ''
                }`}
              >
                {pinNo}
              </button>

              {/* 老師編輯氣泡評語彈卡 */}
              {isEditingPin && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute top-full z-40 mt-2 w-64 rounded-2xl border border-[#E7DFD1] bg-white p-3 shadow-2xl ${
                    alignRight ? 'right-0' : 'left-0'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#D9381E]">
                      <MessageSquareText className="h-3.5 w-3.5" />
                      氣泡註解 #{pinNo}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        onStartEditPin?.(null);
                        deleteOnce(item.id);
                      }}
                      title="刪除此氣泡註解"
                      className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#D9381E]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <textarea
                    ref={pinTextareaRef}
                    rows={3}
                    value={pinDraftText}
                    onChange={(e) => setPinDraftText(e.target.value)}
                    onKeyDown={(e) => {
                      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                        e.preventDefault();
                        onUpdatePinComment?.(item.id, pinDraftText);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        onStartEditPin?.(null);
                        if (item.label.trim() === '') deleteOnce(item.id);
                      }
                    }}
                    placeholder="輸入詳細批改評語（按完成後同步至學生端，匯出 PDF 自動排入右側備註欄）…"
                    className="w-full resize-y rounded-xl border border-[#E7DFD1] bg-[#FAF6EE]/60 p-2 text-xs leading-relaxed text-[#1C1917] outline-none focus:border-[#CE8461] focus:bg-white"
                  />
                  <div className="mt-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        onStartEditPin?.(null);
                        if (item.label.trim() === '') deleteOnce(item.id);
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdatePinComment?.(item.id, pinDraftText)}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#D9381E] px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs hover:bg-[#B82D16]"
                    >
                      <Check className="h-3 w-3" />
                      完成
                    </button>
                  </div>
                </div>
              )}

              {/* 學生端唯讀展開評語卡 */}
              {isReadOpen && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute top-full z-40 mt-2 w-60 rounded-2xl border border-[#F5B5A9] bg-white p-3 shadow-xl ${
                    alignRight ? 'right-0' : 'left-0'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#D9381E]">
                      <MessageSquareText className="h-3.5 w-3.5" />
                      老師評語 #{pinNo}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenReadPinId(null)}
                      className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed font-medium text-[#1C1917]">
                    {item.label}
                  </p>
                </div>
              )}
            </div>
          );
        }

        const def = getStickerDefinition(item.presetId);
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
