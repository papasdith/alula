import { useMemo, useState } from 'react';
import { Calculator, Check, CopyPlus, PenLine, Plus, RotateCcw, Save, Trash2, X } from 'lucide-react';
import {
  deleteRubricTemplate,
  evaluateRubricScore,
  evaluateScoringFormula,
  evaluateSectionWeightedScore,
  HK_CHINESE_SCORING_PRESETS,
  loadRubricTemplates,
  resetBuiltinRubricTemplate,
  saveRubricTemplate,
  type AnswerZone,
  type LessonScoringConfig,
  type RubricCriterionItem,
  type RubricTemplate,
  type ScoringRoundingMode,
  type SectionWeightItem,
} from '@/core';

export interface ScoringFormulaModalProps {
  lessonTitle: string;
  studentLabel?: string;
  /** 'prep' = 備課頁設定全卷計分規則與分項模板；'grading' = 批改頁快速為目前學生分項給分 */
  contextMode?: 'prep' | 'grading';
  defaultTab?: 'paper' | 'rubric';
  zones: readonly AnswerZone[];
  zoneScoreMap: ReadonlyMap<string, number | null>;
  rawEarned: number | null;
  rawMax: number;
  initialConfig: LessonScoringConfig;
  onSaveConfig: (next: LessonScoringConfig) => void;
  onApplyRubricScore?: (
    totalScore: number,
    targetMax: number,
    breakdownText: string,
    updatedConfig: LessonScoringConfig,
  ) => void;
  onClose: () => void;
}

/**
 * 彈性計分、DSE 分部比重（甲乙部）與靈活分項給分器彈窗：
 * - 分頁 1：純粹加總 ／ 分部比重折算（如 DSE 卷一甲部 30%＋乙部 70%）／ 自由算式
 * - 分頁 2：全靈活分項給分器（自由增刪分項、扣分項、自訂每項滿分與比重，附 DSE 寫作／實用文／卷二甲乙部預設）
 */
export function ScoringFormulaModal({
  lessonTitle,
  studentLabel = '',
  contextMode = 'prep',
  defaultTab,
  zones,
  zoneScoreMap,
  rawEarned,
  rawMax,
  initialConfig,
  onSaveConfig,
  onApplyRubricScore,
  onClose,
}: ScoringFormulaModalProps) {
  const [tab, setTab] = useState<'paper' | 'rubric'>(
    defaultTab ?? (contextMode === 'grading' || initialConfig.mode === 'rubric' ? 'rubric' : 'paper'),
  );

  // 分頁 1 狀態：全卷計分規則（只包含 standard / sections / formula）
  const [paperMode, setPaperMode] = useState<'standard' | 'sections' | 'formula'>(
    initialConfig.mode === 'sections' || initialConfig.mode === 'formula'
      ? initialConfig.mode
      : 'standard',
  );
  const [formula, setFormula] = useState(initialConfig.formula);
  const [customMaxStr, setCustomMaxStr] = useState(
    initialConfig.customMaxScore !== null ? String(initialConfig.customMaxScore) : '100',
  );
  const [rounding, setRounding] = useState<ScoringRoundingMode>(initialConfig.rounding);
  const [sections, setSections] = useState<SectionWeightItem[]>(() =>
    initialConfig.sections.map((s) => ({ ...s, zoneIds: [...s.zoneIds] })),
  );

  // 分頁 2 狀態：靈活分項給分器＋可自訂儲存之範本庫
  const [templates, setTemplates] = useState<RubricTemplate[]>(() => loadRubricTemplates());
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(() => {
    const loaded = loadRubricTemplates();
    return loaded[0]?.id ?? null;
  });
  const [templateName, setTemplateName] = useState<string>(() => {
    const loaded = loadRubricTemplates();
    return loaded[0]?.label ?? '自訂評分範本';
  });
  const [templateFeedback, setTemplateFeedback] = useState<string | null>(null);
  const [rubricItems, setRubricItems] = useState<RubricCriterionItem[]>(() =>
    initialConfig.rubricItems.map((it) => ({ ...it })),
  );
  const [rubricUseWeights, setRubricUseWeights] = useState(initialConfig.rubricUseWeights);
  const [rubricTargetMax, setRubricTargetMax] = useState(initialConfig.rubricTargetMax || 100);
  // 批改頁預設專注給分，需改各分項滿分／比重時才展開編輯；備課頁則永遠處於設定每項總分與比重模式
  const [editingRubricSchema, setEditingRubricSchema] = useState(contextMode === 'prep');
  const [rubricValues, setRubricValues] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const it of initialConfig.rubricItems) {
      init[it.id] = it.isDeduction ? 0 : Math.round(it.maxScore * 0.7);
    }
    return init;
  });

  const parsedTargetMax = useMemo(() => {
    const n = Number(customMaxStr.trim());
    return Number.isFinite(n) && n > 0 ? n : rawMax > 0 ? rawMax : 100;
  }, [customMaxStr, rawMax]);

  const sampleRaw = rawEarned ?? (rawMax > 0 ? Math.round(rawMax * 0.75) : 12);
  const sampleMax = rawMax > 0 ? rawMax : 16;

  const formulaEval = useMemo(
    () => evaluateScoringFormula(formula, { raw: sampleRaw, max: sampleMax }, rounding),
    [formula, sampleRaw, sampleMax, rounding],
  );

  const sectionEval = useMemo(
    () =>
      evaluateSectionWeightedScore({
        sections,
        zones,
        zoneScoreMap,
        targetMaxScore: parsedTargetMax,
        rounding,
      }),
    [sections, zones, zoneScoreMap, parsedTargetMax, rounding],
  );

  const rubricEval = useMemo(
    () =>
      evaluateRubricScore({
        items: rubricItems,
        values: rubricValues,
        useWeights: rubricUseWeights,
        targetMax: rubricTargetMax,
        rounding,
      }),
    [rubricItems, rubricValues, rubricUseWeights, rubricTargetMax, rounding],
  );

  const totalSectionWeight = sections.reduce((acc, s) => acc + Math.max(0, s.weightPercent), 0);
  const totalRubricWeight = rubricItems
    .filter((i) => !i.isDeduction)
    .reduce((acc, i) => acc + Math.max(0, i.weight), 0);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? null,
    [templates, selectedTemplateId],
  );

  const buildPaperConfig = (): LessonScoringConfig => ({
    mode: paperMode,
    enabled: paperMode !== 'standard',
    formula: formula.trim() || 'raw',
    customMaxScore:
      paperMode === 'standard' ? null : customMaxStr.trim() ? parsedTargetMax : null,
    rounding,
    sections,
    rubricItems,
    rubricUseWeights,
    rubricTargetMax,
  });

  const buildRubricConfig = (): LessonScoringConfig => ({
    mode: 'rubric',
    enabled: true,
    formula: formula.trim() || 'raw',
    customMaxScore: rubricEval.effectiveMax,
    rounding,
    sections,
    rubricItems,
    rubricUseWeights,
    rubricTargetMax,
  });

  const handleToggleZoneInSection = (sectionId: string, zoneId: string) => {
    setSections((prev) =>
      prev.map((sec) => {
        if (sec.id === sectionId) {
          const exists = sec.zoneIds.includes(zoneId);
          return {
            ...sec,
            zoneIds: exists
              ? sec.zoneIds.filter((id) => id !== zoneId)
              : [...sec.zoneIds, zoneId],
          };
        }
        // 同一題不同時屬於兩個分部，自動從其他分部移除
        return {
          ...sec,
          zoneIds: sec.zoneIds.filter((id) => id !== zoneId),
        };
      }),
    );
  };

  const handleLoadRubricTemplate = (tpl: RubricTemplate) => {
    setSelectedTemplateId(tpl.id);
    setTemplateName(tpl.label);
    setTemplateFeedback(null);
    setRubricItems(tpl.items.map((it) => ({ ...it })));
    setRubricUseWeights(tpl.useWeights);
    setRubricTargetMax(tpl.targetMax);
    const nextVals: Record<string, number> = {};
    for (const it of tpl.items) {
      nextVals[it.id] = it.isDeduction ? 0 : Math.round(it.maxScore * 0.7);
    }
    setRubricValues(nextVals);
  };

  const handleStartNewTemplate = () => {
    setSelectedTemplateId(null);
    setTemplateName('新自訂評分範本');
    setTemplateFeedback('請修改名稱與分項後，按「儲存範本」即可永久保存。');
  };

  const handleSaveCurrentTemplate = (asNew = false) => {
    if (rubricItems.length === 0) return;
    const isCreating = asNew || !selectedTemplateId;
    const nextId = isCreating ? `custom_${Date.now()}` : selectedTemplateId!;
    const rawName = templateName.trim() || '自訂評分範本';
    const finalLabel =
      asNew && activeTemplate && rawName === activeTemplate.label
        ? `${rawName}（自訂）`
        : rawName;
    const nextList = saveRubricTemplate({
      id: nextId,
      label: finalLabel,
      isBuiltin: isCreating ? false : activeTemplate?.isBuiltin,
      useWeights: rubricUseWeights,
      targetMax: rubricTargetMax,
      items: rubricItems.map((it) => ({ ...it })),
    });
    setTemplates(nextList);
    setSelectedTemplateId(nextId);
    setTemplateName(finalLabel);
    setTemplateFeedback(
      isCreating
        ? `已新增範本「${finalLabel}」（只更新範本庫；如要套用到本功課請按右下角「套用」）`
        : `已儲存更新範本「${finalLabel}」（只更新範本庫；如要套用到本功課請按右下角「套用」）`,
    );
  };

  const handleDeleteCurrentTemplate = () => {
    if (!activeTemplate || activeTemplate.isBuiltin) return;
    const nextList = deleteRubricTemplate(activeTemplate.id);
    setTemplates(nextList);
    const first = nextList[0];
    if (first) {
      handleLoadRubricTemplate(first);
    } else {
      setSelectedTemplateId(null);
    }
    setTemplateFeedback(`已刪除自訂範本「${activeTemplate.label}」`);
  };

  const handleResetBuiltinTemplate = () => {
    if (!activeTemplate?.isBuiltin) return;
    const nextList = resetBuiltinRubricTemplate(activeTemplate.id);
    setTemplates(nextList);
    const restored = nextList.find((t) => t.id === activeTemplate.id);
    if (restored) {
      handleLoadRubricTemplate(restored);
      setTemplateFeedback(`已重設「${restored.label}」為預設配分`);
    }
  };

  const handleAddRubricItem = (isDeduction: boolean) => {
    const id = `r_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const newItem: RubricCriterionItem = isDeduction
      ? { id, name: '錯別字／扣分項', maxScore: 3, weight: 0, isDeduction: true }
      : { id, name: `分項 ${rubricItems.length + 1}`, maxScore: 10, weight: 10, isDeduction: false };
    setRubricItems((prev) => [...prev, newItem]);
    setRubricValues((prev) => ({ ...prev, [id]: isDeduction ? 0 : 7 }));
  };

  const handleApplyRubric = () => {
    const parts = rubricItems.map((it) => {
      const v = rubricValues[it.id] ?? 0;
      if (it.isDeduction) return v > 0 ? `${it.name} -${v}` : '';
      return `${it.name} ${v}/${it.maxScore}`;
    });
    const breakdown = `${parts.filter(Boolean).join(' · ')}（總分 ${rubricEval.total}/${rubricEval.effectiveMax}）`;
    const cfg = buildRubricConfig();
    if (onApplyRubricScore) {
      onApplyRubricScore(rubricEval.total, rubricEval.effectiveMax, breakdown, cfg);
    } else {
      onSaveConfig(cfg);
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#6C7278]/45 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-[#E7DFD1] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 頂部 */}
        <div className="flex items-center justify-between border-b border-[#EFE8DB] bg-[#FAF6EE] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Calculator className="h-5 w-5 text-[#CE8461]" />
            <div>
              <h2 className="text-sm font-extrabold text-[#1C1917]">
                彈性計分、DSE 分部比重與靈活分項給分
              </h2>
              <p className="text-[11px] font-semibold text-[#8C7A6B]">
                {contextMode === 'prep'
                  ? `${lessonTitle} · 全班計分規則與評分模板（套用全班）`
                  : `${lessonTitle} · 目前學生：${studentLabel}`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#8C7A6B] hover:bg-[#EFE8DB] hover:text-[#1C1917]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 雙分頁 */}
        <div className="flex gap-1.5 border-b border-[#EFE8DB] bg-[#FAF6EE]/50 px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('paper')}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition ${
              tab === 'paper'
                ? 'bg-[#6C7278] text-white shadow-2xs'
                : 'bg-white text-[#57534E] ring-1 ring-[#E7DFD1] hover:bg-[#FAF6EE]'
            }`}
          >
            <Calculator className="h-3.5 w-3.5" />
            全卷計分規則（純加總／甲乙部比重／公式）
          </button>
          <button
            type="button"
            onClick={() => setTab('rubric')}
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-extrabold transition ${
              tab === 'rubric'
                ? 'bg-[#6C7278] text-white shadow-2xs'
                : 'bg-white text-[#57534E] ring-1 ring-[#E7DFD1] hover:bg-[#FAF6EE]'
            }`}
          >
            <PenLine className="h-3.5 w-3.5" />
            靈活分項給分器（可增刪分項與比重）
          </button>
        </div>

        {/* 主內容（可捲動） */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {tab === 'paper' ? (
            <div className="space-y-4">
              {/* 3 模式切換 */}
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { id: 'standard', title: '標準純加總', desc: '所有已框題目直接相加' },
                    { id: 'sections', title: '分部比重折算', desc: '如 DSE 卷一甲 30%＋乙 70%' },
                    { id: 'formula', title: '自由折算算式', desc: '自訂 raw / max 四則公式' },
                  ] as const
                ).map((item) => {
                  const active = paperMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setPaperMode(item.id)}
                      className={`rounded-2xl border p-3 text-left transition ${
                        active
                          ? 'border-[#6C7278] bg-[#FAF6EE] text-[#1C1917] ring-1 ring-[#1C1917]'
                          : 'border-[#E7DFD1] bg-white text-[#57534E] hover:bg-[#FAF6EE]/60'
                      }`}
                    >
                      <p className="text-xs font-extrabold">{item.title}</p>
                      <p className="mt-0.5 text-[10px] text-[#8C7A6B]">{item.desc}</p>
                    </button>
                  );
                })}
              </div>

              {/* 模式 2：分部比重（甲乙部） */}
              {paperMode === 'sections' && (
                <div className="space-y-3 rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/45 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-[#1C1917]">
                        分部與佔比設定（總比重：{totalSectionWeight}%）
                      </p>
                      <p className="text-[11px] text-[#8C7A6B]">
                        點選下方題號即可歸類至甲部／乙部，系統會自動按比例折算至目標滿分
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setSections((prev) => [
                          ...prev,
                          {
                            id: `sec_${Date.now()}`,
                            name: `第 ${prev.length + 1} 部分`,
                            zoneIds: [],
                            weightPercent: 20,
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-[#6C7278] px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-[#5B6167]"
                    >
                      <Plus className="h-3 w-3" />
                      新增分部
                    </button>
                  </div>

                  <div className="space-y-2.5">
                    {sections.map((sec) => (
                      <div
                        key={sec.id}
                        className="space-y-2 rounded-xl border border-[#E7DFD1] bg-white p-3"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="text"
                            value={sec.name}
                            onChange={(e) =>
                              setSections((prev) =>
                                prev.map((s) =>
                                  s.id === sec.id ? { ...s, name: e.target.value } : s,
                                ),
                              )
                            }
                            className="min-w-0 flex-1 rounded-lg border border-[#DDD3C3] px-2.5 py-1 text-xs font-bold outline-none focus:border-[#6C7278]"
                          />
                          <div className="flex items-center gap-1 text-xs font-bold text-[#57534E]">
                            <span>佔比</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={sec.weightPercent}
                              onChange={(e) =>
                                setSections((prev) =>
                                  prev.map((s) =>
                                    s.id === sec.id
                                      ? { ...s, weightPercent: Number(e.target.value) || 0 }
                                      : s,
                                  ),
                                )
                              }
                              className="w-14 rounded-lg border border-[#DDD3C3] px-2 py-1 text-center font-mono text-xs font-extrabold text-[#1C1917] outline-none"
                            />
                            <span>%</span>
                          </div>
                          {sections.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setSections((prev) => prev.filter((s) => s.id !== sec.id))
                              }
                              className="rounded-lg p-1 text-[#8C7A6B] hover:bg-rose-50 hover:text-[#B55647]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        {zones.length === 0 ? (
                          <p className="text-[11px] text-[#8C7A6B]">
                            此功課尚未框選答題區（請先於備課頁框題，或改用右側「靈活分項給分器」）。
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {zones.map((z) => {
                              const picked = sec.zoneIds.includes(z.id);
                              return (
                                <button
                                  key={z.id}
                                  type="button"
                                  onClick={() => handleToggleZoneInSection(sec.id, z.id)}
                                  className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                                    picked
                                      ? 'bg-[#6C7278] text-white'
                                      : 'border border-[#E7DFD1] bg-[#FAF6EE]/60 text-[#57534E] hover:bg-[#EFE8DB]'
                                  }`}
                                >
                                  {z.label}（{z.maxScore}分）
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>

                  {/* 分部即時試算 */}
                  <div className="rounded-xl border border-[#CFDCD4] bg-[#EDF3EF] px-3.5 py-2.5 text-xs font-bold text-[#365141]">
                    {sectionEval.sectionDetails.map((d) => (
                      <span key={d.id} className="mr-3 inline-block">
                        {d.name}：{d.earned}/{d.max}（{d.weightPercent}%）
                      </span>
                    ))}
                    <div className="mt-1 font-extrabold">
                      折算總分：
                      {sectionEval.total !== null
                        ? `${sectionEval.total} / ${parsedTargetMax} 分`
                        : '（目前學生尚未評分或未勾選題目）'}
                    </div>
                  </div>
                </div>
              )}

              {/* 模式 3：自由算式 */}
              {paperMode === 'formula' && (
                <div className="space-y-3 rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/45 p-4">
                  <div className="flex flex-wrap gap-1.5">
                    {HK_CHINESE_SCORING_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setFormula(preset.formula);
                          setCustomMaxStr(
                            preset.customMaxScore !== null ? String(preset.customMaxScore) : '',
                          );
                          setRounding(preset.rounding);
                        }}
                        className="rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-1 text-[11px] font-bold text-[#44403C] transition hover:border-[#CE8461] hover:bg-[#FEF6E7]"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-bold text-[#44403C]">
                      折算算式（可用變數 <code className="rounded bg-white px-1">raw</code>、
                      <code className="rounded bg-white px-1">max</code>）
                    </label>
                    <input
                      type="text"
                      value={formula}
                      onChange={(e) => setFormula(e.target.value)}
                      placeholder="例如：raw / max * 100"
                      className="w-full rounded-xl border border-[#DDD3C3] bg-white px-3 py-2 font-mono text-xs font-bold text-[#1C1917] outline-none focus:border-[#6C7278]"
                    />
                  </div>

                  <div
                    className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
                      formulaEval.ok
                        ? 'border-[#CFDCD4] bg-[#EDF3EF] text-[#365141]'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    {formulaEval.ok ? (
                      <span>
                        試算預覽：原始 {sampleRaw} / {sampleMax} → 折算後{' '}
                        <span className="text-sm font-black underline">{formulaEval.value}</span> /{' '}
                        {parsedTargetMax} 分
                      </span>
                    ) : (
                      <span>公式錯誤：{formulaEval.error}</span>
                    )}
                  </div>
                </div>
              )}

              {/* 目標滿分與取整（分部與公式模式共用） */}
              {paperMode !== 'standard' && (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#EFE8DB] bg-white px-4 py-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#44403C]">
                    <span>目標顯示滿分：</span>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={customMaxStr}
                      onChange={(e) => setCustomMaxStr(e.target.value)}
                      className="w-20 rounded-lg border border-[#DDD3C3] px-2.5 py-1 font-mono text-xs font-extrabold text-[#1C1917] outline-none"
                    />
                  </div>
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#44403C]">
                    <span>取整：</span>
                    {(
                      [
                        { id: 'int', label: '整數' },
                        { id: 'half', label: '0.5 分' },
                        { id: 'one_decimal', label: '1 位小數' },
                      ] as const
                    ).map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setRounding(r.id)}
                        className={`rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                          rounding === r.id
                            ? 'bg-[#6C7278] text-white'
                            : 'border border-[#E7DFD1] bg-[#FAF6EE] text-[#57534E]'
                        }`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* ===================== 分頁 2：靈活分項給分器 ===================== */
            <div className="space-y-4">
              {/* 可編輯評分範本庫 + 計算模式切換 */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {templates.map((tpl) => {
                      const isActive = tpl.id === selectedTemplateId;
                      return (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => handleLoadRubricTemplate(tpl)}
                          className={`rounded-xl border px-2.5 py-1 text-[11px] font-bold transition ${
                            isActive
                              ? 'border-[#537B9C] bg-[#EBF2F7] text-[#22394D] ring-1 ring-[#537B9C]/40'
                              : 'border-[#E7DFD1] bg-[#FAF6EE] text-[#44403C] hover:border-[#CE8461] hover:bg-[#FEF6E7]'
                          }`}
                        >
                          {tpl.label}
                        </button>
                      );
                    })}
                    {(contextMode === 'prep' || editingRubricSchema) && (
                      <button
                        type="button"
                        onClick={handleStartNewTemplate}
                        className="inline-flex items-center gap-1 rounded-xl border border-dashed border-[#537B9C]/50 bg-white px-2.5 py-1 text-[11px] font-bold text-[#355570] transition hover:bg-[#EBF2F7]"
                      >
                        <Plus className="h-3 w-3" />
                        新增範本
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 text-[11px] font-bold">
                    <button
                      type="button"
                      onClick={() => setRubricUseWeights(false)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        !rubricUseWeights
                          ? 'bg-[#6C7278] text-white'
                          : 'border border-[#E7DFD1] bg-white text-[#57534E]'
                      }`}
                    >
                      直接加總
                    </button>
                    <button
                      type="button"
                      onClick={() => setRubricUseWeights(true)}
                      className={`rounded-lg px-2.5 py-1 transition ${
                        rubricUseWeights
                          ? 'bg-[#6C7278] text-white'
                          : 'border border-[#E7DFD1] bg-white text-[#57534E]'
                      }`}
                    >
                      按比重折算
                    </button>
                  </div>
                </div>

                {/* 範本儲存列：「儲存範本」只改範本庫；右下角「套用」才套用至本功課 */}
                {(contextMode === 'prep' || editingRubricSchema) && (
                  <div className="rounded-xl border border-[#E7DFD1] bg-[#FAF6EE]/80 px-3 py-2.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-bold text-[#57534E]">範本名稱</span>
                      <input
                        type="text"
                        value={templateName}
                        onChange={(e) => setTemplateName(e.target.value)}
                        placeholder="例如：DSE 命題寫作（新制）"
                        className="min-w-[150px] flex-1 rounded-lg border border-[#DDD3C3] bg-white px-2.5 py-1 text-xs font-bold text-[#1C1917] outline-none focus:border-[#537B9C]"
                      />
                      <button
                        type="button"
                        disabled={rubricItems.length === 0}
                        onClick={() => handleSaveCurrentTemplate(false)}
                        title="永久更新此評分範本（日後開新功課亦可重用）"
                        className="inline-flex items-center gap-1 rounded-lg bg-[#537B9C] px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs transition hover:bg-[#446785] disabled:opacity-40"
                      >
                        <Save className="h-3 w-3" />
                        {selectedTemplateId ? '儲存範本' : '建立範本'}
                      </button>
                      {selectedTemplateId && (
                        <button
                          type="button"
                          disabled={rubricItems.length === 0}
                          onClick={() => handleSaveCurrentTemplate(true)}
                          title="保留原範本，另存一份新範本"
                          className="inline-flex items-center gap-1 rounded-lg border border-[#DCDCD5] bg-white px-2 py-1 text-[11px] font-bold text-[#44403C] transition hover:bg-[#F4F3EF] disabled:opacity-40"
                        >
                          <CopyPlus className="h-3 w-3" />
                          另存新範本
                        </button>
                      )}
                      {activeTemplate?.isBuiltin ? (
                        <button
                          type="button"
                          onClick={handleResetBuiltinTemplate}
                          title="將此 DSE 預設範本還原為出廠配分"
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#787872] hover:bg-white hover:text-[#1C1917]"
                        >
                          <RotateCcw className="h-3 w-3" />
                          重設
                        </button>
                      ) : activeTemplate ? (
                        <button
                          type="button"
                          onClick={handleDeleteCurrentTemplate}
                          title="刪除此自訂範本"
                          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#B55647] hover:bg-rose-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          刪除
                        </button>
                      ) : null}
                    </div>
                    {templateFeedback && (
                      <p className="mt-1.5 text-[11px] font-semibold text-[#355570]">
                        {templateFeedback}
                      </p>
                    )}
                  </div>
                )}
              </div>

              {rubricUseWeights && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E7DFD1] bg-[#FAF6EE]/70 px-3.5 py-2 text-xs font-bold text-[#44403C]">
                  <span>
                    總比重合計：<span className="font-black text-[#383B38]">{totalRubricWeight}%</span>
                    （系統會自動依各項比重折算至目標滿分）
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span>目標滿分</span>
                    <input
                      type="number"
                      min={1}
                      value={rubricTargetMax}
                      onChange={(e) => setRubricTargetMax(Math.max(1, Number(e.target.value) || 100))}
                      className="w-16 rounded-lg border border-[#DDD3C3] bg-white px-2 py-0.5 text-center font-mono text-xs font-extrabold outline-none"
                    />
                  </div>
                </div>
              )}

              {/* 動態分項清單：備課模式只設「名稱／滿分／比重」；批改模式專注給分並可展開改設定 */}
              {contextMode === 'prep' ? (
                <div className="rounded-xl border border-[#D4E0EA] bg-[#EEF3F7]/70 px-3.5 py-2 text-[11px] font-semibold text-[#355570]">
                  目前為「準則設定模式」：請設定各評分項目的<strong>滿分</strong>與<strong>比重</strong>（唔會影響學生分數）；進入批改頁後即可直接用滑桿為每位學生給分。
                </div>
              ) : (
                <div className="flex items-center justify-between gap-2 rounded-xl border border-[#E7DFD1] bg-[#FAF6EE]/60 px-3 py-1.5 text-[11px]">
                  <span className="font-semibold text-[#44403C]">
                    為 <strong className="text-[#1C1917]">{studentLabel || '目前學生'}</strong> 逐項給分
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingRubricSchema((v) => !v)}
                    className="rounded-lg border border-[#DCDCD5] bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#355570] transition hover:border-[#537B9C] hover:bg-[#EBF2F7]"
                  >
                    {editingRubricSchema ? '完成設定滿分／比重' : '⚙️ 修改每項滿分／比重'}
                  </button>
                </div>
              )}

              <div className="space-y-2.5">
                {rubricItems.map((item) => {
                  const val = rubricValues[item.id] ?? 0;
                  const showSchemaFields = contextMode === 'prep' || editingRubricSchema;
                  const showGradingControls = contextMode === 'grading' && Boolean(onApplyRubricScore);
                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-3 ${
                        item.isDeduction
                          ? 'border-rose-200 bg-rose-50/45'
                          : 'border-[#EFE8DB] bg-[#FAF6EE]/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        {showSchemaFields ? (
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) =>
                              setRubricItems((prev) =>
                                prev.map((it) =>
                                  it.id === item.id ? { ...it, name: e.target.value } : it,
                                ),
                              )
                            }
                            className="min-w-0 flex-1 rounded-lg border border-[#DDD3C3] bg-white px-2.5 py-1 text-xs font-bold text-[#1C1917] outline-none focus:border-[#6C7278]"
                          />
                        ) : (
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="truncate text-xs font-bold text-[#1C1917]">
                              {item.name}
                            </span>
                            <span className="shrink-0 rounded-md bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#57534E] ring-1 ring-[#E7DFD1]">
                              {item.isDeduction ? `最高扣 ${item.maxScore}` : `滿分 ${item.maxScore}`}
                              {rubricUseWeights && !item.isDeduction ? ` · ${item.weight}%` : ''}
                            </span>
                          </div>
                        )}

                        {showSchemaFields && (
                          <div className="flex items-center gap-1 text-[11px] font-bold text-[#57534E]">
                            <span>{item.isDeduction ? '最高扣' : '滿分'}</span>
                            <input
                              type="number"
                              min={1}
                              max={200}
                              value={item.maxScore}
                              onChange={(e) => {
                                const nextMax = Math.max(1, Number(e.target.value) || 1);
                                setRubricItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id ? { ...it, maxScore: nextMax } : it,
                                  ),
                                );
                                setRubricValues((prev) => ({
                                  ...prev,
                                  [item.id]: Math.min(nextMax, prev[item.id] ?? 0),
                                }));
                              }}
                              className="w-14 rounded-lg border border-[#DDD3C3] bg-white px-1.5 py-1 text-center font-mono text-xs font-extrabold outline-none"
                            />
                          </div>
                        )}

                        {showSchemaFields && rubricUseWeights && !item.isDeduction && (
                          <div className="flex items-center gap-1 text-[11px] font-bold text-[#383B38]">
                            <span>比重</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              value={item.weight}
                              onChange={(e) =>
                                setRubricItems((prev) =>
                                  prev.map((it) =>
                                    it.id === item.id
                                      ? { ...it, weight: Math.max(0, Number(e.target.value) || 0) }
                                      : it,
                                  ),
                                )
                              }
                              className="w-12 rounded-lg border border-[#383B38]/30 bg-white px-1.5 py-1 text-center font-mono text-xs font-extrabold outline-none"
                            />
                            <span>%</span>
                          </div>
                        )}

                        {showGradingControls && (
                          <div className="flex items-center gap-1">
                            <span className="text-[11px] font-bold text-[#57534E]">
                              {item.isDeduction ? '扣' : '給分'}
                            </span>
                            <input
                              type="number"
                              min={0}
                              max={item.maxScore}
                              step={0.5}
                              value={val}
                              onChange={(e) =>
                                setRubricValues((prev) => ({
                                  ...prev,
                                  [item.id]: Math.max(
                                    0,
                                    Math.min(item.maxScore, Number(e.target.value) || 0),
                                  ),
                                }))
                              }
                              className={`w-14 rounded-lg border bg-white px-1.5 py-1 text-center font-mono text-xs font-black outline-none ${
                                item.isDeduction
                                  ? 'border-rose-300 text-[#B55647]'
                                  : 'border-[#6E8F7B]/40 text-[#4A6B57]'
                              }`}
                            />
                          </div>
                        )}

                        {showSchemaFields && (
                          <button
                            type="button"
                            onClick={() =>
                              setRubricItems((prev) => prev.filter((it) => it.id !== item.id))
                            }
                            title="刪除此分項"
                            className="rounded-lg p-1 text-[#8C7A6B] hover:bg-rose-100 hover:text-[#B55647]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>

                      {showGradingControls && (
                        <input
                          type="range"
                          min={0}
                          max={item.maxScore}
                          step={item.maxScore <= 10 ? 0.5 : 1}
                          value={val}
                          onChange={(e) =>
                            setRubricValues((prev) => ({
                              ...prev,
                              [item.id]: Number(e.target.value),
                            }))
                          }
                          className={`mt-2 w-full ${item.isDeduction ? 'accent-[#B55647]' : 'accent-[#537B9C]'}`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* 新增分項／扣分項按鈕（備課模式或展開設定時顯示） */}
              {(contextMode === 'prep' || editingRubricSchema) && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleAddRubricItem(false)}
                    className="inline-flex items-center gap-1 rounded-xl border border-dashed border-[#6C7278]/40 bg-white px-3 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-[#FAF6EE]"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新增評分分項
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddRubricItem(true)}
                    className="inline-flex items-center gap-1 rounded-xl border border-dashed border-rose-300 bg-white px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-50"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    新增扣分項（如錯別字）
                  </button>
                </div>
              )}

              {/* 總分預覽（備課模式顯示全卷滿分合計；批改模式顯示此學生實得總分） */}
              <div className="flex items-center justify-between rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE] px-4 py-3">
                <div>
                  <p className="text-xs font-extrabold text-[#1C1917]">
                    {contextMode === 'prep' ? '已設定分項滿分總計' : '分項計算總分'}
                  </p>
                  <p className="text-[10px] text-[#8C7A6B]">
                    {rubricUseWeights
                      ? `按各項比重折算至目標滿分（總比重 ${totalRubricWeight}%）`
                      : '各項分數直接相加並扣除扣分項'}
                  </p>
                </div>
                {contextMode === 'prep' ? (
                  <span className="font-mono text-2xl font-black text-[#1C1917] tabular-nums">
                    {rubricEval.effectiveMax}{' '}
                    <span className="text-xs font-bold text-[#8C7A6B]">分滿分</span>
                  </span>
                ) : (
                  <span className="font-mono text-2xl font-black text-[#1C1917] tabular-nums">
                    {rubricEval.total}{' '}
                    <span className="text-xs font-bold text-[#8C7A6B]">/ {rubricEval.effectiveMax}</span>
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 底部操作列 */}
        <div className="flex items-center justify-end gap-2 border-t border-[#EFE8DB] bg-[#FAF6EE]/70 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-[#E7DFD1] bg-white px-4 py-2 text-xs font-bold text-[#57534E] hover:bg-[#FAF6EE]"
          >
            取消
          </button>
          {tab === 'paper' ? (
            <button
              type="button"
              disabled={paperMode === 'formula' && !formulaEval.ok}
              onClick={() => {
                onSaveConfig(buildPaperConfig());
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#5B6167] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              套用計分規則至本功課
            </button>
          ) : contextMode === 'prep' || !onApplyRubricScore ? (
            <button
              type="button"
              disabled={rubricItems.length === 0}
              onClick={() => {
                onSaveConfig(buildRubricConfig());
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#5B6167] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              套用靈活分項給分至本功課（滿分 {rubricEval.effectiveMax} 分）
            </button>
          ) : (
            <button
              type="button"
              disabled={rubricItems.length === 0}
              onClick={handleApplyRubric}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-5 py-2 text-xs font-extrabold text-white shadow-xs hover:bg-[#5B6167] disabled:opacity-50"
            >
              <Check className="h-3.5 w-3.5" />
              套用 {rubricEval.total} 分至 {studentLabel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
