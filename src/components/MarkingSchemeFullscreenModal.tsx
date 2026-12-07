import { useEffect, useState } from 'react';
import { BookCheck, ClipboardList, Minimize2 } from 'lucide-react';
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

  const activeZone = zones.find((z) => z.id === activeZoneId) ?? zones[0] ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose(activeZoneId);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, activeZoneId]);

  if (!activeZone) return null;

  const schemeText = activeZone.markingScheme?.text?.trim() ?? '';
  const modelAnswer = activeZone.markingScheme?.modelAnswer?.trim() ?? '';
  const refImg = activeZone.markingScheme?.referenceImageUrl?.trim() ?? '';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#FDFCF8] text-[#1C2430]">
      {/* 精簡課堂講解頂欄 */}
      <header className="safe-top flex flex-wrap items-center justify-between gap-3 border-b border-[#E5DEC9] bg-white px-5 py-3.5 shadow-2xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-xl bg-[#1E3A5F] px-3 py-1 text-xs font-extrabold tracking-wide text-white">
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
                      ? 'bg-[#D9381E] text-white shadow-xs'
                      : 'bg-[#F2F2F7] text-[#1E3A5F] hover:bg-[#E8EEF5]'
                  }`}
                >
                  {z.label}（{z.maxScore}分）
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* 切換：評分標準 / 老師參考答案 */}
          <div className="flex rounded-xl border border-slate-200 bg-[#F2F2F7] p-1">
            <button
              type="button"
              onClick={() => setTab('scheme')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                tab === 'scheme' ? 'bg-white text-[#1E3A5F] shadow-xs' : 'text-slate-600'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              評分標準
            </button>
            <button
              type="button"
              onClick={() => setTab('answer')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                tab === 'answer' ? 'bg-white text-[#2D6A4F] shadow-xs' : 'text-slate-600'
              }`}
            >
              <BookCheck className="h-3.5 w-3.5" />
              老師參考答案
            </button>
          </div>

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
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1E3A5F] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#162C49]"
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
            <h2 className="text-2xl font-extrabold text-[#1E3A5F] sm:text-3xl">
              {activeZone.label} · {tab === 'scheme' ? '評分標準（Marking Scheme）' : '老師參考答案'}
            </h2>
            <span className="rounded-2xl bg-[#FEF6E7] px-4 py-1.5 text-base font-extrabold text-[#9A5B13] ring-1 ring-[#F3D299]">
              滿分 {activeZone.maxScore} 分
            </span>
          </div>

          {tab === 'scheme' ? (
            schemeText ? (
              <MarkdownRenderer content={schemeText} large />
            ) : (
              <p className="text-base italic text-slate-400">此題尚未填寫評分準則。</p>
            )
          ) : modelAnswer ? (
            <MarkdownRenderer content={modelAnswer} large />
          ) : (
            <p className="text-base italic text-slate-400">
              此題尚未填寫老師參考答案（可於備課頁的答題區側欄補充）。
            </p>
          )}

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
    </div>
  );
}
