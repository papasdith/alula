import { useEffect, useRef, useState } from 'react';
import { GripHorizontal, Trash2 } from 'lucide-react';
import {
  clamp01,
  INK_COLORS,
  TEXTBOX_DEFAULTS,
  type TextBox,
} from '@/core';

interface TextBoxLayerProps {
  texts: TextBox[];
  editable: boolean;
  paperWidthPx: number;
  selectedTextId: string | null;
  selectedTextIds?: readonly string[];
  editingTextId: string | null;
  zIndexClass?: string;
  onSelect: (id: string | null) => void;
  onStartEdit: (id: string) => void;
  onEndEdit: () => void;
  onCommitChange: (
    prevTexts: TextBox[],
    nextTexts: TextBox[],
    kind: 'text:move' | 'text:resize' | 'text:update' | 'text:delete',
    label: string,
  ) => void;
  getPaperRect: () => DOMRect | null;
}

/**
 * 清晰文字輸入框圖層（§3.4 規格 + 徹底修復電腦／iPad 點擊無法打字問題）：
 * - 編輯模式於下一幀自動聚焦 textarea 並提供「完成／取消」明確按鈕，避免 pointerdown 瞬間失焦誤刪文字框
 * - 拖曳框體／頂部把手：純平移（cursor: move）
 * - 拖曳左右中點把手：只改闊度 w 自動換行，字體大小絕不拉伸變形（cursor: ew-resize）
 * - 浮動小工具列：A- / A+ / 選色 / 刪除，並完整保護中文 IME 組字
 */
export function TextBoxLayer({
  texts,
  editable,
  paperWidthPx,
  selectedTextId,
  selectedTextIds = [],
  editingTextId,
  zIndexClass = 'z-15',
  onSelect,
  onStartEdit,
  onEndEdit,
  onCommitChange,
  getPaperRect,
}: TextBoxLayerProps) {
  const [draftBox, setDraftBox] = useState<TextBox | null>(null);
  const [editValue, setEditValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const editOpenedAtRef = useRef(0);

  const dragRef = useRef<{
    mode: 'move' | 'resize-left' | 'resize-right';
    originBox: TextBox;
    startClientX: number;
    startClientY: number;
  } | null>(null);

  // 進入編輯模式時同步內容並於下一幀穩定聚焦（徹底解決滑鼠點擊 canvas 後立即失焦問題）
  useEffect(() => {
    if (!editingTextId) return;
    const target = texts.find((t) => t.id === editingTextId);
    if (!target) return;
    setEditValue(target.text);
    editOpenedAtRef.current = Date.now();
    const raf = requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [editingTextId]);

  const startDrag = (
    e: React.PointerEvent,
    tb: TextBox,
    mode: 'move' | 'resize-left' | 'resize-right',
  ) => {
    if (!editable || editingTextId === tb.id) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelect(tb.id);
    dragRef.current = {
      mode,
      originBox: { ...tb },
      startClientX: e.clientX,
      startClientY: e.clientY,
    };
    setDraftBox({ ...tb });
  };

  const handleDragMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = getPaperRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    e.stopPropagation();

    const dxNorm = (e.clientX - drag.startClientX) / rect.width;
    const dyNorm = (e.clientY - drag.startClientY) / rect.height;
    const orig = drag.originBox;

    if (drag.mode === 'move') {
      const nextX = Math.max(0, Math.min(1 - orig.w, orig.x + dxNorm));
      const nextY = clamp01(orig.y + dyNorm);
      setDraftBox({ ...orig, x: nextX, y: nextY });
      return;
    }

    if (drag.mode === 'resize-right') {
      const nextW = Math.max(
        TEXTBOX_DEFAULTS.minWidthRatio,
        Math.min(1 - orig.x, Math.min(TEXTBOX_DEFAULTS.maxWidthRatio, orig.w + dxNorm)),
      );
      setDraftBox({ ...orig, w: nextW });
      return;
    }

    const rightEdge = orig.x + orig.w;
    const clampedX = Math.max(0, Math.min(rightEdge - TEXTBOX_DEFAULTS.minWidthRatio, orig.x + dxNorm));
    const nextW = Math.min(TEXTBOX_DEFAULTS.maxWidthRatio, rightEdge - clampedX);
    setDraftBox({ ...orig, x: rightEdge - nextW, w: nextW });
  };

  const handleDragEnd = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    dragRef.current = null;
    const finalBox = draftBox;
    setDraftBox(null);
    if (!finalBox) return;

    const moved =
      Math.abs(finalBox.x - drag.originBox.x) > 0.001 ||
      Math.abs(finalBox.y - drag.originBox.y) > 0.001 ||
      Math.abs(finalBox.w - drag.originBox.w) > 0.001;
    if (!moved) return;

    const nextTexts = texts.map((item) =>
      item.id === finalBox.id ? { ...finalBox, updatedAt: Date.now() } : item,
    );
    const kind = drag.mode === 'move' ? 'text:move' : 'text:resize';
    const label = drag.mode === 'move' ? '移動文字框' : '調整文字框闊度';
    onCommitChange(texts, nextTexts, kind, label);
  };

  const adjustFontSize = (tb: TextBox, delta: number) => {
    const nextRatio = Math.max(
      TEXTBOX_DEFAULTS.minFontSizeRatio,
      Math.min(TEXTBOX_DEFAULTS.maxFontSizeRatio, tb.fontSizeRatio + delta),
    );
    if (nextRatio === tb.fontSizeRatio) return;
    const nextTexts = texts.map((item) =>
      item.id === tb.id ? { ...item, fontSizeRatio: nextRatio, updatedAt: Date.now() } : item,
    );
    onCommitChange(texts, nextTexts, 'text:update', '調整文字大小');
  };

  const changeColor = (tb: TextBox, hex: string) => {
    const nextTexts = texts.map((item) =>
      item.id === tb.id ? { ...item, color: hex, updatedAt: Date.now() } : item,
    );
    onCommitChange(texts, nextTexts, 'text:update', '更改文字顏色');
  };

  const deleteBox = (id: string) => {
    onSelect(null);
    onEndEdit();
    onCommitChange(
      texts,
      texts.filter((item) => item.id !== id),
      'text:delete',
      '刪除文字框',
    );
  };

  const commitEdit = (tb: TextBox, rawVal: string) => {
    onEndEdit();
    if (rawVal.trim() === '') {
      deleteBox(tb.id);
    } else if (rawVal !== tb.text) {
      const nextTexts = texts.map((item) =>
        item.id === tb.id ? { ...item, text: rawVal, updatedAt: Date.now() } : item,
      );
      onCommitChange(texts, nextTexts, 'text:update', '修改文字內容');
    }
  };

  const cancelEdit = (tb: TextBox) => {
    onEndEdit();
    if (tb.text.trim() === '') {
      deleteBox(tb.id);
    }
  };

  return (
    <div className={`pointer-events-none absolute inset-0 ${zIndexClass}`}>
      {texts.map((raw) => {
        const tb = draftBox && draftBox.id === raw.id ? draftBox : raw;
        const isEditing = editable && editingTextId === tb.id;
        // 圖片貼紙（師生皆可上載）：獨立渲染為可拖曳移位、右下角等比縮放、一按即刪的清晰圖片框
        if (tb.imageUrl) {
          const isSingleSelectedImg = editable && selectedTextId === tb.id;
          const isMultiSelectedImg = editable && selectedTextIds.includes(tb.id);
          const isSelectedImg = isSingleSelectedImg || isMultiSelectedImg;
          return (
            <div
              key={tb.id}
              onPointerDown={(e) => {
                if (!editable) return;
                startDrag(e, tb, 'move');
              }}
              onPointerMove={handleDragMove}
              onPointerUp={handleDragEnd}
              style={{
                left: `${tb.x * 100}%`,
                top: `${tb.y * 100}%`,
                width: `${tb.w * 100}%`,
              }}
              className={`no-touch-select absolute rounded-xl transition-shadow ${
                editable ? 'pointer-events-auto cursor-move' : 'pointer-events-none'
              } ${
                isSelectedImg
                  ? 'z-30 ring-2 ring-[#1E3A5F] ring-offset-1 shadow-lg'
                  : editable
                    ? 'hover:ring-1 hover:ring-[#1E3A5F]/40'
                    : ''
              }`}
            >
              <img
                src={tb.imageUrl}
                alt={tb.text || '上載圖片'}
                draggable={false}
                className="pointer-events-none block h-auto w-full rounded-lg select-none"
              />
              {isSingleSelectedImg && (
                <>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteBox(tb.id);
                    }}
                    title="刪除此圖片"
                    className="pointer-events-auto absolute -top-2.5 -right-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-[#D9381E] text-white shadow-md hover:bg-[#B82D16]"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                  <div
                    onPointerDown={(e) => startDrag(e, tb, 'resize-right')}
                    onPointerMove={handleDragMove}
                    onPointerUp={handleDragEnd}
                    title="拖曳放大／縮細圖片"
                    className="pointer-events-auto absolute -right-2 -bottom-2 flex h-6 w-6 cursor-nwse-resize items-center justify-center rounded-full border-2 border-white bg-[#1E3A5F] text-[10px] font-bold text-white shadow-md"
                  >
                    ⤢
                  </div>
                </>
              )}
            </div>
          );
        }
        // 唯讀檢視端（例如學生看老師批改文字）絕不顯示未輸入完成的空白文字框
        if (!editable && !isEditing && tb.text.trim() === '') return null;
        const isSingleSelected = editable && selectedTextId === tb.id;
        const isMultiSelected = editable && selectedTextIds.includes(tb.id);
        const isSelected = isSingleSelected || isMultiSelected;
        // 文字大小嚴格按紙張寬度等比縮放（移除 13px 下限鎖死，避免 50%／200% 縮放時文字相對格仔變大變細或移位）
        const fontSizePx = Math.max(4, tb.fontSizeRatio * paperWidthPx);
        const editFontSizePx = Math.max(12, fontSizePx);

        return (
          <div
            key={tb.id}
            style={{
              left: `${tb.x * 100}%`,
              top: `${tb.y * 100}%`,
              width: `${tb.w * 100}%`,
            }}
            className={`absolute rounded-xl transition-colors ${
              editable ? 'pointer-events-auto' : 'pointer-events-none'
            } ${
              isEditing
                ? 'z-30 border-2 border-[#1E3A5F] bg-white/95 shadow-xl'
                : isSelected
                  ? 'border-2 border-dashed border-[#1E3A5F] bg-white/85 shadow-sm'
                  : editable
                    ? 'border border-dashed border-transparent hover:border-[#1E3A5F]/40'
                    : ''
            }`}
          >
            {isSingleSelected && !isEditing && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute bottom-full left-0 z-30 mb-1.5 flex items-center gap-1 rounded-xl border border-slate-200 bg-white/95 px-2 py-1 shadow-lg backdrop-blur-md"
              >
                <span
                  onPointerDown={(e) => startDrag(e, tb, 'move')}
                  onPointerMove={handleDragMove}
                  onPointerUp={handleDragEnd}
                  title="拖曳移動位置"
                  className="cursor-move rounded p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                >
                  <GripHorizontal className="h-3.5 w-3.5" />
                </span>
                <button
                  type="button"
                  onClick={() => adjustFontSize(tb, -TEXTBOX_DEFAULTS.fontSizeStepRatio)}
                  className="rounded px-1.5 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  A-
                </button>
                <button
                  type="button"
                  onClick={() => adjustFontSize(tb, TEXTBOX_DEFAULTS.fontSizeStepRatio)}
                  className="rounded px-1.5 py-0.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                >
                  A+
                </button>
                <div className="mx-0.5 h-3.5 w-px bg-slate-200" />
                <div className="flex flex-wrap items-center gap-1">
                  {INK_COLORS.map((c) => (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.name}
                      onClick={() => changeColor(tb, c.hex)}
                      className={`h-4 w-4 rounded-full border transition hover:scale-110 ${
                        tb.color.toLowerCase() === c.hex.toLowerCase()
                          ? 'scale-115 border-slate-900 ring-1 ring-slate-900/25'
                          : 'border-white shadow-2xs'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                  <label
                    title="自由選色（開啟調色盤）"
                    onClick={(e) => e.stopPropagation()}
                    className="relative flex h-4 w-4 cursor-pointer items-center justify-center rounded-full border border-white shadow-2xs transition hover:scale-110"
                    style={{
                      background:
                        'conic-gradient(#EF4444, #F59E0B, #EAB308, #22C55E, #06B6D4, #3B82F6, #A855F7, #EC4899, #EF4444)',
                    }}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
                    <input
                      type="color"
                      aria-label="自由選色"
                      value={/^#[0-9a-fA-F]{6}$/.test(tb.color) ? tb.color : '#D9381E'}
                      onChange={(e) => changeColor(tb, e.target.value)}
                      className="sr-only"
                    />
                  </label>
                </div>
                <button
                  type="button"
                  onClick={() => deleteBox(tb.id)}
                  title="刪除文字框"
                  className="ml-0.5 rounded p-0.5 text-slate-400 hover:bg-rose-50 hover:text-[#D9381E]"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {isSingleSelected && !isEditing && (
              <>
                <div
                  onPointerDown={(e) => startDrag(e, tb, 'resize-left')}
                  onPointerMove={handleDragMove}
                  onPointerUp={handleDragEnd}
                  title="拖曳調整闊度（自動換行，不變形）"
                  className="absolute top-1/2 -left-1.5 h-5 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-full border border-[#1E3A5F] bg-white shadow-xs"
                />
                <div
                  onPointerDown={(e) => startDrag(e, tb, 'resize-right')}
                  onPointerMove={handleDragMove}
                  onPointerUp={handleDragEnd}
                  title="拖曳調整闊度（自動換行，不變形）"
                  className="absolute top-1/2 -right-1.5 h-5 w-2.5 -translate-y-1/2 cursor-ew-resize rounded-full border border-[#1E3A5F] bg-white shadow-xs"
                />
              </>
            )}

            {isEditing ? (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
                className="p-2"
              >
                <textarea
                  ref={textareaRef}
                  rows={Math.max(2, editValue.split('\n').length)}
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  placeholder="輸入中文或評語（Enter 確定，Shift+Enter 換行）..."
                  onKeyDown={(e) => {
                    if (e.nativeEvent.isComposing) return;
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      e.stopPropagation();
                      commitEdit(tb, editValue);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      e.stopPropagation();
                      cancelEdit(tb);
                    }
                  }}
                  onBlur={() => {
                    // 避免剛點下建立時 350ms 內因事件順序觸發意外失焦刪框
                    if (Date.now() - editOpenedAtRef.current < 350) return;
                    if (editValue.trim() !== '') {
                      commitEdit(tb, editValue);
                    }
                  }}
                  style={{ fontSize: `${editFontSizePx}px`, color: tb.color }}
                  className="w-full resize-none bg-transparent font-medium leading-relaxed outline-none"
                />
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-1.5">
                  <div className="flex flex-wrap items-center gap-1">
                    {INK_COLORS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        title={c.name}
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => changeColor(tb, c.hex)}
                        className={`h-3.5 w-3.5 rounded-full border transition hover:scale-110 ${
                          tb.color.toLowerCase() === c.hex.toLowerCase()
                            ? 'scale-115 border-slate-900 ring-1 ring-slate-900/25'
                            : 'border-white shadow-2xs'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    ))}
                    <label
                      title="自由選色（開啟調色盤）"
                      onMouseDown={(e) => e.preventDefault()}
                      className="relative flex h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-full border border-white shadow-2xs transition hover:scale-110"
                      style={{
                        background:
                          'conic-gradient(#EF4444, #F59E0B, #EAB308, #22C55E, #06B6D4, #3B82F6, #A855F7, #EC4899, #EF4444)',
                      }}
                    >
                      <span className="h-1 w-1 rounded-full bg-white/90" />
                      <input
                        type="color"
                        aria-label="自由選色"
                        value={/^#[0-9a-fA-F]{6}$/.test(tb.color) ? tb.color : '#D9381E'}
                        onChange={(e) => changeColor(tb, e.target.value)}
                        className="sr-only"
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => cancelEdit(tb)}
                      className="rounded-lg px-2 py-0.5 text-[11px] font-bold text-slate-500 hover:bg-slate-100"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => commitEdit(tb, editValue)}
                      className="rounded-lg bg-[#1E3A5F] px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-[#162C49]"
                    >
                      完成
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div
                onPointerDown={(e) => {
                  if (!editable) return;
                  startDrag(e, tb, 'move');
                }}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onDoubleClick={(e) => {
                  if (!editable) return;
                  e.stopPropagation();
                  onStartEdit(tb.id);
                }}
                style={{
                  fontSize: `${fontSizePx}px`,
                  color: tb.color,
                  padding: '0.16em 0.24em',
                }}
                className={`select-none whitespace-pre-wrap break-words font-medium leading-[1.45] ${
                  editable ? 'cursor-move' : ''
                }`}
              >
                {tb.text || '（雙擊輸入文字）'}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
