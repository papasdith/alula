import { useEffect, useMemo, useRef, useState } from 'react';
import { Calculator, Check, Columns2, PanelRightClose, Settings2, X } from 'lucide-react';
import {
  evaluateRubricScore,
  type LessonScoringConfig,
  type StudentRubricBreakdown,
} from '@/core';

export interface RubricGradingPanelProps {
  layoutMode: 'floating' | 'docked';
  studentLabel: string;
  studentId: string;
  scoringConfig: LessonScoringConfig;
  existingBreakdown: StudentRubricBreakdown | null;
  manualTotalScore: number | null;
  onToggleLayoutMode: () => void;
  onOpenSchemaSettings: () => void;
  onApplyBreakdown: (breakdown: StudentRubricBreakdown) => void;
  onManualTotalChange: (score: number | null) => void;
  onClose: () => void;
}

/**
 * 批改頁專屬「分項＋總分」非阻塞給分面板（支援「浮動彈窗」或「左右欄並排」）：
 * - 全純數字輸入（無拉桿），對照卷面即睇即入分
 * - Enter / Tab 自動跳至下一個分項輸入框（最後一項按 Enter 直接確定套用）
 * - ↑ / ↓ 鍵微調目前分項分數（精確夾限 0..滿分）
 * - 換學生時自動載入該生已儲存之分項分數明細
 */
export function RubricGradingPanel({
  layoutMode,
  studentLabel,
  studentId,
  scoringConfig,
  existingBreakdown,
  manualTotalScore,
  onToggleLayoutMode,
  onOpenSchemaSettings,
  onApplyBreakdown,
  onManualTotalChange,
  onClose,
}: RubricGradingPanelProps) {
  const items = scoringConfig.rubricItems;
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [draftStrings, setDraftStrings] = useState<Record<string, string>>({});
  const [directTotalDraft, setDirectTotalDraft] = useState<string>('');

  // 切換學生或設定變更時，自動同步該生已儲存的分項分數
  useEffect(() => {
    const next: Record<string, string> = {};
    const savedMap = new Map<string, number>();
    if (existingBreakdown) {
      for (const it of existingBreakdown.items) {
        savedMap.set(it.id, it.score);
      }
    }
    for (const item of items) {
      const saved = savedMap.get(item.id);
      next[item.id] = saved !== undefined ? String(saved) : '';
    }
    setDraftStrings(next);
    setDirectTotalDraft(
      manualTotalScore !== null && manualTotalScore !== undefined ? String(manualTotalScore) : '',
    );
  }, [studentId, existingBreakdown, items, manualTotalScore]);

  // 開啟或換學生時自動聚焦第一個輸入框（方便全鍵盤入分）
  useEffect(() => {
    const t = window.setTimeout(() => {
      const first = inputRefs.current[0];
      if (first) {
        first.focus();
        first.select();
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [studentId]);

  const numericValues = useMemo(() => {
    const map: Record<string, number> = {};
    for (const item of items) {
      const raw = (draftStrings[item.id] ?? '').trim();
      const n = raw === '' ? 0 : Number(raw);
      map[item.id] = Number.isFinite(n) ? Math.max(0, Math.min(item.maxScore, n)) : 0;
    }
    return map;
  }, [items, draftStrings]);

  const hasAnyFilled = useMemo(
    () => items.some((it) => (draftStrings[it.id] ?? '').trim() !== ''),
    [items, draftStrings],
  );

  const rubricEval = useMemo(
    () =>
      evaluateRubricScore({
        items,
        values: numericValues,
        useWeights: scoringConfig.rubricUseWeights,
        targetMax: scoringConfig.rubricTargetMax || 100,
        rounding: scoringConfig.rounding,
      }),
    [items, numericValues, scoringConfig],
  );

  const commitBreakdown = () => {
    if (items.length === 0) {
      const trimmed = directTotalDraft.trim();
      if (trimmed === '') {
        onManualTotalChange(null);
      } else {
        const n = Number(trimmed);
        if (Number.isFinite(n) && n >= 0) onManualTotalChange(n);
      }
      return;
    }
    const breakdown: StudentRubricBreakdown = {
      total: rubricEval.total,
      maxScore: rubricEval.effectiveMax,
      useWeights: scoringConfig.rubricUseWeights,
      items: items.map((it) => ({
        id: it.id,
        name: it.name,
        score: numericValues[it.id] ?? 0,
        maxScore: it.maxScore,
        weight: it.weight,
        isDeduction: Boolean(it.isDeduction),
      })),
      updatedAt: Date.now(),
    };
    onApplyBreakdown(breakdown);
  };

  const handleItemKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, idx: number) => {
    const item = items[idx];
    if (!item) return;

    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      const step = item.maxScore <= 10 ? 0.5 : 1;
      const curRaw = (draftStrings[item.id] ?? '').trim();
      const cur = curRaw === '' ? 0 : Number(curRaw) || 0;
      const delta = e.key === 'ArrowUp' ? step : -step;
      const next = Math.max(0, Math.min(item.maxScore, Math.round((cur + delta) * 10) / 10));
      setDraftStrings((prev) => ({ ...prev, [item.id]: String(next) }));
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      const nextInput = inputRefs.current[idx + 1];
      if (nextInput) {
        nextInput.focus();
        nextInput.select();
      } else {
        commitBreakdown();
      }
    }
  };

  const panelBody = (
    <div className="flex h-full flex-col overflow-hidden bg-white">
      {/* 標題列 */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E6E5DF] bg-[#FAF9F6] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#EBF2F7] text-[#355570]">
            <Calculator className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h3 className="truncate text-xs font-bold text-[#2F3330]">
              分項與總分輸入
            </h3>
            <p className="truncate text-[10px] text-[#787872]">{studentLabel}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onOpenSchemaSettings}
            title="設定各分項滿分與比重"
            className="inline-flex items-center gap-1 rounded-lg border border-[#DCDCD5] bg-white px-2 py-1 text-[11px] font-semibold text-[#355570] hover:border-[#537B9C] hover:bg-[#EBF2F7]"
          >
            <Settings2 className="h-3 w-3" />
            <span>設滿分</span>
          </button>
          <button
            type="button"
            onClick={onToggleLayoutMode}
            title={layoutMode === 'docked' ? '改為浮動彈窗' : '改為左右欄並排'}
            className="inline-flex items-center gap-1 rounded-lg border border-[#DCDCD5] bg-white px-2 py-1 text-[11px] font-semibold text-[#383B38] hover:bg-[#F4F3EF]"
          >
            {layoutMode === 'docked' ? (
              <>
                <PanelRightClose className="h-3 w-3" />
                <span>浮動</span>
              </>
            ) : (
              <>
                <Columns2 className="h-3 w-3" />
                <span>左右欄</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉分項給分面板"
            className="rounded-lg p-1 text-[#787872] hover:bg-[#EFEFEA] hover:text-[#2F3330]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* 內容：純數字分項輸入清單 */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
        <div className="flex items-center justify-between text-[10px] text-[#787872]">
          <span>純數字入分（支援 Tab／Enter 跳下一項，↑↓ 鍵增減）</span>
        </div>

        {items.length > 0 ? (
          <div className="space-y-2">
            {items.map((item, idx) => (
              <div
                key={item.id}
                className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 ${
                  item.isDeduction
                    ? 'border-[#E8C5BE] bg-[#FCF6F5]'
                    : 'border-[#E6E5DF] bg-[#FAF9F6]'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-bold text-[#2F3330]">{item.name}</div>
                  <div className="text-[10px] text-[#787872]">
                    {item.isDeduction ? `扣分項（最高扣 ${item.maxScore}）` : `滿分 ${item.maxScore}`}
                    {scoringConfig.rubricUseWeights && !item.isDeduction ? ` · 比重 ${item.weight}%` : ''}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {item.isDeduction && (
                    <span className="text-xs font-bold text-[#B55647]">−</span>
                  )}
                  <input
                    ref={(el) => {
                      inputRefs.current[idx] = el;
                    }}
                    type="number"
                    inputMode="decimal"
                    min={0}
                    max={item.maxScore}
                    step={item.maxScore <= 10 ? 0.5 : 1}
                    placeholder="--"
                    value={draftStrings[item.id] ?? ''}
                    onFocus={(e) => e.currentTarget.select()}
                    onKeyDown={(e) => handleItemKeyDown(e, idx)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setDraftStrings((prev) => ({ ...prev, [item.id]: raw }));
                    }}
                    className={`w-16 rounded-lg border bg-white px-2 py-1.5 text-center font-mono text-sm font-bold outline-none focus:ring-2 ${
                      item.isDeduction
                        ? 'border-[#DFB2A9] text-[#B55647] focus:border-[#B55647] focus:ring-[#B55647]/20'
                        : 'border-[#C2D4E3] text-[#1C1917] focus:border-[#537B9C] focus:ring-[#537B9C]/20'
                    }`}
                  />
                  <span className="w-10 text-[11px] font-semibold tabular-nums text-[#787872]">
                    / {item.maxScore}
                  </span>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="rounded-xl border border-[#E6E5DF] bg-[#FAF9F6] p-3.5 text-xs text-[#5C666F]">
            尚未設定分項準則，可直接輸入整份總分，或按右上角「設滿分」新增分項（例如 DSE 內容／表達／結構）。
          </div>
        )}

        {/* 總分區（有分項時即時自動計算；無分項時可直接數字輸入） */}
        <div className="flex items-center justify-between rounded-xl border border-[#C2D4E3] bg-[#F4F8FB] px-3.5 py-3">
          <div>
            <div className="text-xs font-bold text-[#355570]">
              {items.length > 0 ? '自動計算總分' : '整份功課總分'}
            </div>
            <div className="text-[10px] text-[#5C666F]">
              {items.length > 0
                ? '儲存後學生端會同時顯示各分項與總分'
                : '按 Enter 即儲存'}
            </div>
          </div>
          {items.length > 0 ? (
            <div className="font-mono text-xl font-extrabold tabular-nums text-[#22394D]">
              {hasAnyFilled ? rubricEval.total : '--'}{' '}
              <span className="text-xs font-semibold text-[#5C666F]">
                / {rubricEval.effectiveMax}
              </span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <input
                ref={(el) => {
                  inputRefs.current[0] = el;
                }}
                type="number"
                inputMode="decimal"
                min={0}
                max={500}
                step={0.5}
                placeholder="--"
                value={directTotalDraft}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    commitBreakdown();
                  }
                }}
                onChange={(e) => setDirectTotalDraft(e.target.value)}
                className="w-20 rounded-lg border border-[#C2D4E3] bg-white px-2 py-1.5 text-center font-mono text-sm font-bold text-[#1C1917] outline-none focus:border-[#537B9C]"
              />
              <span className="text-xs font-bold text-[#5C666F]">分</span>
            </div>
          )}
        </div>
      </div>

      {/* 底部儲存掣 */}
      <div className="flex items-center justify-end gap-2 border-t border-[#E6E5DF] bg-[#FAF9F6] px-4 py-2.5">
        <button
          type="button"
          onClick={commitBreakdown}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#537B9C] px-4 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#446785]"
        >
          <Check className="h-3.5 w-3.5" />
          {items.length > 0
            ? `儲存分項與總分（${hasAnyFilled ? rubricEval.total : 0} / ${rubricEval.effectiveMax}）`
            : '儲存總分'}
        </button>
      </div>
    </div>
  );

  if (layoutMode === 'docked') {
    return (
      <aside className="flex h-full w-full shrink-0 flex-col border-l border-[#E6E5DF] bg-white shadow-sm md:w-[340px] lg:w-[380px]">
        {panelBody}
      </aside>
    );
  }

  return (
    <div className="fixed right-4 bottom-20 z-45 flex max-h-[76vh] w-[min(92vw,360px)] flex-col overflow-hidden rounded-2xl border border-[#DCDCD5] bg-white shadow-2xl">
      {panelBody}
    </div>
  );
}
