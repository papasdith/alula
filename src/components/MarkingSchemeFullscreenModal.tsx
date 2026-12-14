import { useCallback, useEffect, useState } from 'react';
import { BookCheck, ChevronLeft, ChevronRight, ClipboardList, Minimize2 } from 'lucide-react';
import type { AnswerZone } from '@/core';
import { MarkdownRenderer } from './MarkdownRenderer';

export interface MarkingSchemeFullscreenModalProps {
  zones: AnswerZone[];
  initialZoneId: string;
  onClose: (lastZoneId?: string) => void;
}

/**
 * AirPlay 課堂全螢幕講解模式：
 * - 隱藏所有批改工具，以高清大字體呈現 DSE 評分準則表格與老師參考答案
 * - 支援全螢幕下即時切換題目（Q1 / Q2...）、切換「評分標準 / 老師參考答案」與調整投影字體大小
 */
export function MarkingSchemeFullscreenModal({
  zones,
  initialZoneId,
  onClose,
}: MarkingSchemeFullscreenModalProps) {
  const [activeZoneId, setActiveZoneId] = useState(initialZoneId);
  const [tab, setTab] = useState<'scheme' | 'answer'>('scheme');
  const [fontScale, setFontScale] = useState<1 | 1.15 | 1.3>(1);

  const activeZoneIndex = Math.max(
    0,
    zones.findIndex((z) => z.id === activeZoneId),
  );
  const activeZone = zones[activeZoneIndex] ?? zones[0] ?? null;

  const stepZone = useCallback(
    (delta: -1 | 1) => {
      if (zones.length <= 1) return;
      const nextIdx = (activeZoneIndex + delta + zones.length) % zones.length;
      const nextZone = zones[nextIdx];
      setActiveZoneId(nextZone.id);
      if (!nextZone.markingScheme?.modelAnswer?.trim()) {
        setTab('scheme');
      }
    },
    [zones, activeZoneIndex],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose(activeZoneId);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        stepZone(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        stepZone(1);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, activeZoneId, stepZone]);

  if (!activeZone) return null;

  const schemeText = activeZone.markingScheme?.text?.trim() ?? '';
  const modelAnswer = activeZone.markingScheme?.modelAnswer?.trim() ?? '';
  const refImg = activeZone.markingScheme?.referenceImageUrl?.trim() ?? '';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#FDFCF8] text-[#1C2430]">
      {/* 精簡課堂講解頂欄 */}
      <header className="safe-top flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DEC9] bg-white px-5 py-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-xl bg-[#6C7278] px-3 py-1 text-xs font-extrabold tracking-wide text-white">
            AirPlay 課堂講解模式
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            {zones.map((z) => {
              const selected = z.id === activeZone.id;
              return (
                <button
                  key={z.id}
                  type="button"
                  onClick={() => setActiveZoneId(z.id)}
                  className={`rounded-xl px-3 py-1.5 text-sm font-extrabold transition ${
                    selected
                      ? 'bg-[#B55647] text-white shadow-xs'
                      : 'bg-[#F2F2F7] text-[#383B38] hover:bg-[#F2F3F0]'
                  }`}
                >
                  {z.label}（{z.maxScore}分）
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* 僅於此題有參考答案時顯示雙分頁，避免課堂投影出現「尚未填寫」等尷尬提示 */}
          {modelAnswer && (
            <div className="flex rounded-xl border border-slate-200 bg-[#F2F2F7] p-1">
              <button
                type="button"
                onClick={() => setTab('scheme')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  tab === 'scheme' ? 'bg-white text-[#383B38] shadow-xs' : 'text-slate-600'
                }`}
              >
                <ClipboardList className="h-3.5 w-3.5" />
                評分標準
              </button>
              <button
                type="button"
                onClick={() => setTab('answer')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                  tab === 'answer' ? 'bg-white text-[#4A6B57] shadow-xs' : 'text-slate-600'
                }`}
              >
                <BookCheck className="h-3.5 w-3.5" />
                老師參考答案
              </button>
            </div>
          )}

          <div className="flex items-center rounded-xl border border-slate-200 bg-white px-1 py-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setFontScale(fontScale === 1.3 ? 1.15 : 1)}
              className="rounded-lg px-2 py-1 text-slate-700 hover:bg-slate-100"
            >
              A-
            </button>
            <button
              type="button"
              onClick={() => setFontScale(fontScale === 1 ? 1.15 : 1.3)}
              className="rounded-lg px-2 py-1 text-slate-700 hover:bg-slate-100"
            >
              A+
            </button>
          </div>

          <button
            type="button"
            onClick={() => onClose(activeZoneId)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#5B6167]"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            退出講解
          </button>
        </div>
      </header>

      {/* 高清大字體主內容區 */}
      <main className="flex-1 overflow-y-auto px-6 py-8 sm:px-12">
        <div
          className="mx-auto max-w-5xl rounded-3xl border border-[#E5DEC9] bg-white p-6 shadow-sm sm:p-10"
          style={{ fontSize: `${fontScale}rem` }}
        >
          <div className="mb-6 flex items-center justify-between border-b border-slate-100 pb-4">
            <h2 className="text-2xl font-extrabold text-[#383B38] sm:text-3xl">
              {activeZone.label} · {tab === 'answer' && modelAnswer ? '老師參考答案' : '評分標準'}
            </h2>
            <span className="rounded-2xl bg-[#FEF6E7] px-4 py-1.5 text-base font-extrabold text-[#9A5B13] ring-1 ring-[#F3D299]">
              滿分 {activeZone.maxScore} 分
            </span>
          </div>

          {tab === 'answer' && modelAnswer ? (
            <MarkdownRenderer content={modelAnswer} large />
          ) : schemeText ? (
            <MarkdownRenderer content={schemeText} large />
          ) : null}

          {refImg && (
            <div className="mt-6 overflow-hidden rounded-2xl border border-slate-200 bg-slate-50 p-3">
              <img
                src={refImg}
                alt={`${activeZone.label} 評分參考圖`}
                className="mx-auto max-h-[55vh] w-auto object-contain"
              />
            </div>
          )}
        </div>
      </main>

      {/* 底部上一題／下一題快捷導覽列（支援鍵盤 ← / →） */}
      {zones.length > 1 && (
        <footer className="safe-bottom flex items-center justify-between gap-3 border-t border-[#E5DEC9] bg-white/95 px-5 py-3 shadow-2xs backdrop-blur-md sm:px-10">
          <button
            type="button"
            onClick={() => stepZone(-1)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E5DEC9] bg-[#FAF6EE] px-4 py-2 text-sm font-extrabold text-[#1C1917] transition hover:bg-[#F1E8D8]"
          >
            <ChevronLeft className="h-4 w-4" />
            <span>上一題</span>
            <span className="hidden text-xs font-semibold text-[#8C7A6B] sm:inline">
              ({zones[(activeZoneIndex - 1 + zones.length) % zones.length]?.label})
            </span>
          </button>

          <span className="text-xs font-bold text-[#8C7A6B] tabular-nums">
            第 {activeZoneIndex + 1} / {zones.length} 題 · 可按鍵盤 ← / → 切換
          </span>

          <button
            type="button"
            onClick={() => stepZone(1)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-4 py-2 text-sm font-extrabold text-white shadow-xs transition hover:bg-[#5B6167]"
          >
            <span>下一題</span>
            <span className="hidden text-xs font-semibold text-white/75 sm:inline">
              ({zones[(activeZoneIndex + 1) % zones.length]?.label})
            </span>
            <ChevronRight className="h-4 w-4" />
          </button>
        </footer>
      )}
    </div>
  );
}
