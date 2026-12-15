import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Type } from 'lucide-react';
import {
  clampUiFontScale,
  loadSavedUiFontScale,
  persistUiFontScale,
  UI_FONT_SCALE_OPTIONS,
} from '@/core';

const FONT_SCALE_EVENT = 'alula-ui-font-scale-change';

export function applyUiFontScaleToDocument(percent: number): void {
  const safe = clampUiFontScale(percent);
  document.documentElement.style.fontSize = `${safe}%`;
}

export interface UiFontScalePickerProps {
  /** compact = 頂欄小按鈕（點擊彈出選擇器）；inline = 側欄內嵌 4 格快選條 */
  variant?: 'compact' | 'inline';
  /** 選填：於設定彈窗底部追加額外工具項（如匯入還原 .json 備份） */
  extraMenuNode?: ReactNode;
}

/**
 * 全站介面字體大小切換器（A- / 標準 / A+ / 特大），跨頁面與重新整理自動同步記憶。
 */
export function UiFontScalePicker({ variant = 'compact', extraMenuNode }: UiFontScalePickerProps) {
  const [scale, setScale] = useState<number>(() => loadSavedUiFontScale());
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onSync = (ev: Event) => {
      const next = (ev as CustomEvent<number>).detail;
      if (typeof next === 'number') setScale(next);
    };
    window.addEventListener(FONT_SCALE_EVENT, onSync);
    return () => window.removeEventListener(FONT_SCALE_EVENT, onSync);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDocDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDocDown);
    return () => document.removeEventListener('pointerdown', onDocDown);
  }, [open]);

  const updateScale = (next: number) => {
    const saved = persistUiFontScale(next);
    setScale(saved);
    applyUiFontScaleToDocument(saved);
    window.dispatchEvent(new CustomEvent<number>(FONT_SCALE_EVENT, { detail: saved }));
  };

  if (variant === 'inline') {
    return (
      <div className="rounded-lg border border-[#E6E5DF] bg-[#F8F9F7] p-2">
        <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-[#383B38]">
          <span className="inline-flex items-center gap-1">
            <Type className="h-3.5 w-3.5 text-[#537B9C]" />
            介面字體大小
          </span>
          <span className="font-mono text-[#537B9C]">{scale}%</span>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {UI_FONT_SCALE_OPTIONS.map((opt) => {
            const active = scale === opt.percent;
            return (
              <button
                key={opt.percent}
                type="button"
                onClick={() => updateScale(opt.percent)}
                className={`rounded-[5px] py-1 text-[11px] font-bold transition ${
                  active
                    ? 'bg-[#537B9C] text-white shadow-2xs'
                    : 'border border-[#E6E5DF] bg-white text-[#383B38] hover:border-[#537B9C]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`顯示設定：調整全頁字體大小（目前 ${scale}%）`}
        title={`顯示設定：全頁字體大小（目前 ${scale}%）`}
        className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-[#DCDCD5] bg-white text-sm shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.98]"
      >
        <span aria-hidden="true" className="leading-none">⚙️</span>
      </button>

      {open && (
        <div className="absolute top-full right-0 z-50 mt-1.5 w-52 rounded-xl border border-[#E6E5DF] bg-white p-2.5 shadow-xl">
          <div className="mb-2 flex items-center justify-between text-xs font-bold text-[#383B38]">
            <span>全頁字體大小</span>
            <span className="font-mono text-[#537B9C]">{scale}%</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {UI_FONT_SCALE_OPTIONS.map((opt) => {
              const active = scale === opt.percent;
              return (
                <button
                  key={opt.percent}
                  type="button"
                  onClick={() => updateScale(opt.percent)}
                  className={`rounded-lg px-2 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'bg-[#537B9C] text-white shadow-2xs'
                      : 'border border-[#E6E5DF] bg-[#F8F9F7] text-[#383B38] hover:border-[#537B9C] hover:bg-white'
                  }`}
                >
                  {opt.label}（{opt.percent}%）
                </button>
              );
            })}
          </div>
          <div className="mt-2 flex items-center justify-between gap-1.5 border-t border-dashed border-[#E6E5DF] pt-2">
            <button
              type="button"
              onClick={() => updateScale(scale - 5)}
              className="flex-1 rounded-lg border border-[#E6E5DF] bg-white py-1 text-xs font-bold text-[#383B38] hover:border-[#537B9C]"
            >
              A- 縮小
            </button>
            <button
              type="button"
              onClick={() => updateScale(scale + 5)}
              className="flex-1 rounded-lg border border-[#E6E5DF] bg-white py-1 text-xs font-bold text-[#383B38] hover:border-[#537B9C]"
            >
              A+ 放大
            </button>
          </div>
          {extraMenuNode && (
            <div className="mt-2 border-t border-dashed border-[#E6E5DF] pt-2">
              {extraMenuNode}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
