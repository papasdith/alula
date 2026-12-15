import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Search, X } from 'lucide-react';
import type { AnswerZone, Page } from '@/core';

export interface QuickJumpQuestionModalProps {
  open: boolean;
  zones: AnswerZone[];
  pages: Page[];
  currentZoneId: string | null;
  scoreByZoneId: Map<string, number | null>;
  onSelectZone: (zoneId: string) => void;
  onClose: () => void;
}

/**
 * Shift + Q 快速跳題選單：
 * 支援 ↑ / ↓ 上下選擇題目（亦支援輸入題號篩選），按 Enter 即刻跳轉至該題所在頁面並鎖定焦點。
 */
export function QuickJumpQuestionModal({
  open,
  zones,
  pages,
  currentZoneId,
  scoreByZoneId,
  onSelectZone,
  onClose,
}: QuickJumpQuestionModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const initialIdx = currentZoneId ? zones.findIndex((z) => z.id === currentZoneId) : 0;
    setActiveIndex(initialIdx >= 0 ? initialIdx : 0);
  }, [open, currentZoneId, zones]);

  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (zones.length === 0) return;

      if (e.key === 'ArrowDown' || (e.shiftKey && e.key.toLowerCase() === 'q')) {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((idx) => (idx + 1) % zones.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((idx) => (idx - 1 + zones.length) % zones.length);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const chosen = zones[activeIndex];
        if (chosen) {
          onSelectZone(chosen.id);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, zones, activeIndex, onSelectZone, onClose]);

  if (!open || typeof document === 'undefined') return null;

  const pageNoById = new Map<string, number>();
  pages.forEach((p, idx) => {
    pageNoById.set(p.id, p.sortOrder + 1 || idx + 1);
  });

  return createPortal(
    <div
      className="fixed inset-0 z-[125] flex items-start justify-center bg-[#1C1917]/35 px-4 pt-[14vh] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[68vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#E6E5DF] bg-[#FCFCFA] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E6E5DF] bg-white px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EBF2F7] text-[#355570]">
              <Search className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="text-xs font-bold text-[#2F3330]">快速跳題（Shift + Q）</h2>
              <p className="text-[10px] text-[#787872]">按 ↑ / ↓ 選擇題目，按 Enter 跳至該題所在頁</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉快速跳題"
            className="rounded-lg p-1 text-[#787872] transition hover:bg-[#F2F2EE] hover:text-[#2F3330]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-2">
          {zones.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#787872]">此份功課尚未設定任何題目框。</p>
          ) : (
            <div className="space-y-1">
              {zones.map((z, idx) => {
                const isActive = idx === activeIndex;
                const pageNo = pageNoById.get(z.pageId) ?? 1;
                const earned = scoreByZoneId.get(z.id);
                const hasScore = earned !== null && earned !== undefined;
                return (
                  <button
                    key={z.id}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onSelectZone(z.id);
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                      isActive
                        ? 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#22394D] shadow-2xs'
                        : 'border border-transparent bg-transparent text-[#2F3330] hover:bg-[#F3F3EE]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-bold ${
                          isActive
                            ? 'bg-[#355570] text-white'
                            : 'bg-[#EEF0F2] text-[#3E4347]'
                        }`}
                      >
                        {z.label}
                      </span>
                      <span className="truncate text-[11px] text-[#6B7278]">第 {pageNo} 頁</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                          hasScore
                            ? 'bg-[#E8F5EE] text-[#2D6A4F]'
                            : 'bg-[#F3F3EE] text-[#787872]'
                        }`}
                      >
                        {hasScore ? `${earned} / ${z.maxScore}` : `-- / ${z.maxScore}`}
                      </span>
                      {isActive && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#355570]">
                          <CornerDownLeft className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#E6E5DF] bg-white px-4 py-2 text-[10px] text-[#787872]">
          <span>共 {zones.length} 題</span>
          <span className="flex items-center gap-2">
            <span>
              <kbd className="rounded border border-[#DCDCD5] bg-[#F7F7F3] px-1 font-mono">↑↓</kbd> 選擇
            </span>
            <span>
              <kbd className="rounded border border-[#DCDCD5] bg-[#F7F7F3] px-1 font-mono">Enter</kbd> 跳轉
            </span>
            <span>
              <kbd className="rounded border border-[#DCDCD5] bg-[#F7F7F3] px-1 font-mono">Esc</kbd> 取消
            </span>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
