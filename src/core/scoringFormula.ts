/**
 * 彈性計分、分部比重（如 HKDSE 甲部 30%＋乙部 70%）與靈活分項評分引擎（純 TypeScript，零 DOM / 零 React / 零 eval）
 */

export type ScoringRoundingMode = 'int' | 'half' | 'one_decimal';
export type LessonScoringMode = 'standard' | 'sections' | 'formula' | 'rubric';

export interface SectionWeightItem {
  id: string;
  name: string;
  /** 屬於此分部的 AnswerZone ID 清單 */
  zoneIds: string[];
  /** 此分部佔全卷百分比比重（例如甲部 30、乙部 70） */
  weightPercent: number;
}

export interface RubricCriterionItem {
  id: string;
  name: string;
  maxScore: number;
  /** 比重（純加總模式為 1；比重折算模式為佔比 %，如 30 / 70） */
  weight: number;
  /** true 代表扣分項（如錯別字扣 0–3 分），自動從總分扣除 */
  isDeduction?: boolean;
}

export interface LessonScoringConfig {
  /** 啟用模式：standard（標準題框純加總）| sections（分部比重如甲乙部）| formula（自由算式）| rubric（靈活分項給分） */
  mode: LessonScoringMode;
  /** 向下相容舊版 boolean 旗標 */
  enabled: boolean;
  /** 自由算式字串，例如 "raw / max * 100" */
  formula: string;
  /** 目標顯示滿分（例如 100、60）；null 代表沿用原卷滿分 */
  customMaxScore: number | null;
  /** 取整方式 */
  rounding: ScoringRoundingMode;
  /** 分部比重清單（如甲部 30%＋乙部 70%） */
  sections: SectionWeightItem[];
  /** 靈活分項評分器設定（跨學生持久記憶，免逐位重設） */
  rubricItems: RubricCriterionItem[];
  /** 分項評分器是否改用「按比重折算至目標滿分」 */
  rubricUseWeights: boolean;
  /** 分項評分器目標滿分（如 100、50） */
  rubricTargetMax: number;
  /** 是否為本功課啟用「錯別字改正頁」附錄（預設 false；老師勾選後，學生端與匯出 PDF 尾頁自動附上該生錯別字改正頁） */
  includeTypoReport?: boolean;
  /** 是否為「學生自助交卷（只限 PDF）」批次功課（學生入 Class Code 後只見純 PDF 投遞箱，無畫筆工具） */
  studentSelfUploadPdf?: boolean;
}

export interface RubricTemplate {
  id: string;
  label: string;
  isBuiltin?: boolean;
  useWeights: boolean;
  targetMax: number;
  items: RubricCriterionItem[];
}

export const DSE_RUBRIC_PRESETS: Record<
  'essay_100' | 'practical_50' | 'paper2_ab_100',
  {
    label: string;
    useWeights: boolean;
    targetMax: number;
    items: RubricCriterionItem[];
  }
> = {
  essay_100: {
    label: 'DSE 命題寫作（/100）',
    useWeights: false,
    targetMax: 100,
    items: [
      { id: 'r_content', name: '內容', maxScore: 40, weight: 40 },
      { id: 'r_expr', name: '表達', maxScore: 30, weight: 30 },
      { id: 'r_struct', name: '結構', maxScore: 20, weight: 20 },
      { id: 'r_punct', name: '標點字體', maxScore: 10, weight: 10 },
      { id: 'r_typo', name: '錯別字', maxScore: 3, weight: 0, isDeduction: true },
    ],
  },
  practical_50: {
    label: 'DSE 實用寫作（/50）',
    useWeights: false,
    targetMax: 50,
    items: [
      { id: 'r_ctx', name: '語境意識', maxScore: 10, weight: 20 },
      { id: 'r_int', name: '整合拓展', maxScore: 16, weight: 32 },
      { id: 'r_arg', name: '見解論證', maxScore: 16, weight: 32 },
      { id: 'r_org', name: '表達組織', maxScore: 8, weight: 16 },
      { id: 'r_typo2', name: '錯別字', maxScore: 3, weight: 0, isDeduction: true },
    ],
  },
  paper2_ab_100: {
    label: 'DSE 卷二甲乙部（甲30%＋乙70%）',
    useWeights: true,
    targetMax: 100,
    items: [
      { id: 'r_part_a', name: '甲部：實用寫作', maxScore: 50, weight: 30 },
      { id: 'r_part_b', name: '乙部：命題寫作', maxScore: 100, weight: 70 },
    ],
  },
};

export const DEFAULT_SCORING_CONFIG: LessonScoringConfig = {
  mode: 'standard',
  enabled: false,
  formula: 'raw / max * 100',
  customMaxScore: null,
  rounding: 'half',
  sections: [
    { id: 'sec_a', name: '甲部（指定篇章）', zoneIds: [], weightPercent: 30 },
    { id: 'sec_b', name: '乙部（課外閱讀）', zoneIds: [], weightPercent: 70 },
  ],
  rubricItems: DSE_RUBRIC_PRESETS.essay_100.items,
  rubricUseWeights: false,
  rubricTargetMax: 100,
  includeTypoReport: false,
  studentSelfUploadPdf: false,
};

export interface ScoringPreset {
  id: string;
  label: string;
  formula: string;
  customMaxScore: number | null;
  rounding: ScoringRoundingMode;
}

export const HK_CHINESE_SCORING_PRESETS: readonly ScoringPreset[] = [
  {
    id: 'pct100',
    label: '百分制折算（/100）',
    formula: 'raw / max * 100',
    customMaxScore: 100,
    rounding: 'half',
  },
  {
    id: 'paper60',
    label: '閱讀卷折算（/60）',
    formula: 'raw / max * 60',
    customMaxScore: 60,
    rounding: 'half',
  },
  {
    id: 'double',
    label: '原始分 × 2',
    formula: 'raw * 2',
    customMaxScore: null,
    rounding: 'half',
  },
  {
    id: 'dse_essay_100',
    label: '寫作 100 分制（免折算）',
    formula: 'raw',
    customMaxScore: 100,
    rounding: 'int',
  },
];

// ---------------------------------------------------------------------------
// 安全遞迴下降算術解析器（完全不使用 eval / Function）
// ---------------------------------------------------------------------------

type Token =
  | { type: 'num'; value: number }
  | { type: 'ident'; name: string }
  | { type: 'op'; op: '+' | '-' | '*' | '/' }
  | { type: 'lparen' }
  | { type: 'rparen' };

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < expr.length) {
    const ch = expr[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/') {
      tokens.push({ type: 'op', op: ch });
      i += 1;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i += 1;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let end = i;
      while (end < expr.length && /[0-9.]/.test(expr[end])) end += 1;
      const num = Number(expr.slice(i, end));
      if (!Number.isFinite(num)) throw new Error(`無效數字「${expr.slice(i, end)}」`);
      tokens.push({ type: 'num', value: num });
      i = end;
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let end = i;
      while (end < expr.length && /[a-zA-Z0-9_]/.test(expr[end])) end += 1;
      tokens.push({ type: 'ident', name: expr.slice(i, end).toLowerCase() });
      i = end;
      continue;
    }
    throw new Error(`公式包含不支援字元「${ch}」`);
  }
  return tokens;
}

export function applyRounding(value: number, mode: ScoringRoundingMode): number {
  if (!Number.isFinite(value)) return 0;
  if (mode === 'int') return Math.round(value);
  if (mode === 'half') return Math.round(value * 2) / 2;
  return Math.round(value * 10) / 10;
}

export function evaluateScoringFormula(
  formula: string,
  vars: { raw: number; max: number },
  rounding: ScoringRoundingMode = 'half',
): { ok: true; value: number } | { ok: false; error: string } {
  const trimmed = formula.trim();
  if (!trimmed) return { ok: false, error: '請輸入算式，例如 raw / max * 100' };

  try {
    const tokens = tokenize(trimmed);
    if (tokens.length === 0) return { ok: false, error: '公式不可為空白' };

    let pos = 0;
    const peek = (): Token | undefined => tokens[pos];
    const consume = (): Token => tokens[pos++];

    const parseExpr = (): number => {
      let left = parseTerm();
      while (true) {
        const t = peek();
        if (t?.type === 'op' && (t.op === '+' || t.op === '-')) {
          consume();
          const right = parseTerm();
          left = t.op === '+' ? left + right : left - right;
        } else {
          break;
        }
      }
      return left;
    };

    const parseTerm = (): number => {
      let left = parseUnary();
      while (true) {
        const t = peek();
        if (t?.type === 'op' && (t.op === '*' || t.op === '/')) {
          consume();
          const right = parseUnary();
          if (t.op === '/') {
            left = right === 0 ? 0 : left / right;
          } else {
            left = left * right;
          }
        } else {
          break;
        }
      }
      return left;
    };

    const parseUnary = (): number => {
      const t = peek();
      if (t?.type === 'op' && (t.op === '+' || t.op === '-')) {
        consume();
        const val = parseUnary();
        return t.op === '-' ? -val : val;
      }
      return parsePrimary();
    };

    const parsePrimary = (): number => {
      const t = peek();
      if (!t) throw new Error('公式結尾不完整');
      if (t.type === 'num') {
        consume();
        return t.value;
      }
      if (t.type === 'ident') {
        consume();
        if (t.name === 'raw') return vars.raw;
        if (t.name === 'max') return vars.max;
        throw new Error(`未知變數「${t.name}」，請使用 raw 或 max`);
      }
      if (t.type === 'lparen') {
        consume();
        const inner = parseExpr();
        const closing = peek();
        if (closing?.type !== 'rparen') throw new Error('缺少右括號 )');
        consume();
        return inner;
      }
      throw new Error('公式語法不正確');
    };

    const result = parseExpr();
    if (pos < tokens.length) {
      throw new Error('公式包含多餘符號');
    }
    if (!Number.isFinite(result)) {
      return { ok: false, error: '計算結果無效' };
    }
    return { ok: true, value: Math.max(0, applyRounding(result, rounding)) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : '公式語法錯誤' };
  }
}

/**
 * 計算「分部比重折算」（如 DSE 卷一甲部 30% ＋ 乙部 70%）
 */
export function evaluateSectionWeightedScore(params: {
  sections: readonly SectionWeightItem[];
  zones: readonly { id: string; maxScore: number }[];
  zoneScoreMap: ReadonlyMap<string, number | null>;
  targetMaxScore: number;
  rounding: ScoringRoundingMode;
}): {
  total: number | null;
  sectionDetails: Array<{ id: string; name: string; earned: number; max: number; weightPercent: number }>;
} {
  const zoneById = new Map(params.zones.map((z) => [z.id, z]));
  const totalWeight = params.sections.reduce((acc, s) => acc + Math.max(0, s.weightPercent), 0);
  let hasAnyScored = false;
  let weightedRatioSum = 0;

  const sectionDetails = params.sections.map((sec) => {
    let earned = 0;
    let max = 0;
    for (const zid of sec.zoneIds) {
      const z = zoneById.get(zid);
      if (!z) continue;
      max += z.maxScore;
      const sc = params.zoneScoreMap.get(zid) ?? null;
      if (sc !== null) {
        earned += sc;
        hasAnyScored = true;
      }
    }
    const secRatio = max > 0 ? earned / max : 0;
    const normWeight = totalWeight > 0 ? Math.max(0, sec.weightPercent) / totalWeight : 0;
    weightedRatioSum += secRatio * normWeight;
    return {
      id: sec.id,
      name: sec.name,
      earned,
      max,
      weightPercent: sec.weightPercent,
    };
  });

  if (!hasAnyScored || totalWeight <= 0) {
    return { total: null, sectionDetails };
  }
  const scaled = weightedRatioSum * params.targetMaxScore;
  return {
    total: Math.max(0, applyRounding(scaled, params.rounding)),
    sectionDetails,
  };
}

/**
 * 計算靈活分項評分器總分（支援「直接加總」或「按比重折算至目標滿分」＋ 扣分項）
 */
export function evaluateRubricScore(params: {
  items: readonly RubricCriterionItem[];
  values: Readonly<Record<string, number>>;
  useWeights: boolean;
  targetMax: number;
  rounding: ScoringRoundingMode;
}): { total: number; effectiveMax: number } {
  const positives = params.items.filter((it) => !it.isDeduction);
  const deductions = params.items.filter((it) => it.isDeduction);
  const totalDeduction = deductions.reduce(
    (acc, it) => acc + Math.max(0, params.values[it.id] ?? 0),
    0,
  );

  if (!params.useWeights) {
    const rawSum = positives.reduce((acc, it) => acc + Math.max(0, params.values[it.id] ?? 0), 0);
    const maxSum = positives.reduce((acc, it) => acc + Math.max(0, it.maxScore), 0);
    return {
      total: Math.max(0, applyRounding(rawSum - totalDeduction, params.rounding)),
      effectiveMax: maxSum,
    };
  }

  const totalWeight = positives.reduce((acc, it) => acc + Math.max(0, it.weight), 0);
  if (totalWeight <= 0) {
    return { total: 0, effectiveMax: params.targetMax };
  }
  let weightedRatio = 0;
  for (const it of positives) {
    const val = Math.max(0, params.values[it.id] ?? 0);
    const ratio = it.maxScore > 0 ? val / it.maxScore : 0;
    weightedRatio += ratio * (Math.max(0, it.weight) / totalWeight);
  }
  const scaled = weightedRatio * params.targetMax - totalDeduction;
  return {
    total: Math.max(0, applyRounding(scaled, params.rounding)),
    effectiveMax: params.targetMax,
  };
}

/**
 * 統一計算學生在該份功課的有效總分與滿分（供批改頁、學生改正頁、唯讀查簿頁與 PDF 匯出完全一致地遵循老師備課頁之計分設定）
 */
export function computeEffectiveLessonScore(params: {
  config: LessonScoringConfig;
  rawEarned: number | null;
  rawMax: number;
  manualTotalScore: number | null;
  zones: readonly { id: string; maxScore: number }[];
  zoneScoreMap: ReadonlyMap<string, number | null>;
  rubricBreakdown?: { total: number; maxScore: number } | null;
}): { earned: number | null; max: number; showRubricBreakdown: boolean } {
  const { config, rawEarned, rawMax, manualTotalScore, zones, zoneScoreMap, rubricBreakdown } =
    params;

  if (config.mode === 'standard') {
    const appliedMax =
      rawMax > 0
        ? rawMax
        : config.customMaxScore !== null && config.customMaxScore > 0
          ? config.customMaxScore
          : 0;
    return {
      earned: rawEarned,
      max: appliedMax,
      showRubricBreakdown: false,
    };
  }

  if (config.mode === 'rubric') {
    const displayMax =
      rubricBreakdown?.maxScore ?? config.customMaxScore ?? (config.rubricTargetMax || 100);
    const earned =
      rubricBreakdown?.total ??
      (manualTotalScore !== null && manualTotalScore !== undefined ? manualTotalScore : rawEarned);
    return {
      earned,
      max: displayMax,
      showRubricBreakdown: Boolean(rubricBreakdown),
    };
  }

  const displayMax = config.customMaxScore ?? (rawMax > 0 ? rawMax : 100);
  if (manualTotalScore !== null && manualTotalScore !== undefined) {
    return { earned: manualTotalScore, max: displayMax, showRubricBreakdown: false };
  }

  if (config.mode === 'sections') {
    const sec = evaluateSectionWeightedScore({
      sections: config.sections,
      zones,
      zoneScoreMap,
      targetMaxScore: displayMax,
      rounding: config.rounding,
    });
    return { earned: sec.total, max: displayMax, showRubricBreakdown: false };
  }

  if (rawEarned === null) {
    return { earned: null, max: displayMax, showRubricBreakdown: false };
  }
  const ev = evaluateScoringFormula(config.formula, { raw: rawEarned, max: rawMax }, config.rounding);
  return {
    earned: ev.ok ? ev.value : rawEarned,
    max: displayMax,
    showRubricBreakdown: false,
  };
}

// ---------------------------------------------------------------------------
// 每份功課計分設定持久化（localStorage，零資料表改動即用）
// ---------------------------------------------------------------------------

const SCORING_STORAGE_PREFIX = 'alula_scoring_cfg_v1:';
const RUBRIC_TEMPLATES_STORAGE_KEY = 'alula_rubric_templates_v1';

export function getDefaultRubricTemplates(): RubricTemplate[] {
  return (Object.keys(DSE_RUBRIC_PRESETS) as Array<keyof typeof DSE_RUBRIC_PRESETS>).map((id) => {
    const preset = DSE_RUBRIC_PRESETS[id];
    return {
      id,
      label: preset.label,
      isBuiltin: true,
      useWeights: preset.useWeights,
      targetMax: preset.targetMax,
      items: preset.items.map((it) => ({ ...it })),
    };
  });
}

export function loadRubricTemplates(): RubricTemplate[] {
  const defaults = getDefaultRubricTemplates();
  if (typeof window === 'undefined') return defaults;
  try {
    const raw = window.localStorage.getItem(RUBRIC_TEMPLATES_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return defaults;
    const valid: RubricTemplate[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const rec = item as Partial<RubricTemplate>;
      if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
      if (typeof rec.label !== 'string' || !rec.label.trim()) continue;
      if (!Array.isArray(rec.items) || rec.items.length === 0) continue;
      valid.push({
        id: rec.id,
        label: rec.label.trim(),
        isBuiltin: Boolean(rec.isBuiltin),
        useWeights: Boolean(rec.useWeights),
        targetMax: typeof rec.targetMax === 'number' && rec.targetMax > 0 ? rec.targetMax : 100,
        items: rec.items.map((it) => ({
          id: String(it.id || `r_${Math.random().toString(36).slice(2, 7)}`),
          name: String(it.name || '分項'),
          maxScore: Math.max(1, Number(it.maxScore) || 1),
          weight: Math.max(0, Number(it.weight) || 0),
          isDeduction: Boolean(it.isDeduction),
        })),
      });
    }
    return valid.length > 0 ? valid : defaults;
  } catch {
    return defaults;
  }
}

function persistRubricTemplates(list: RubricTemplate[]): RubricTemplate[] {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RUBRIC_TEMPLATES_STORAGE_KEY, JSON.stringify(list));
    } catch {
      // 忽略
    }
  }
  return list;
}

export function saveRubricTemplate(tpl: RubricTemplate): RubricTemplate[] {
  const current = loadRubricTemplates();
  const normalized: RubricTemplate = {
    ...tpl,
    label: tpl.label.trim() || '自訂評分範本',
    targetMax: Math.max(1, Number(tpl.targetMax) || 100),
    items: tpl.items.map((it) => ({ ...it })),
  };
  const idx = current.findIndex((t) => t.id === normalized.id);
  const next =
    idx >= 0
      ? current.map((t, i) => (i === idx ? { ...normalized, isBuiltin: t.isBuiltin } : t))
      : [...current, { ...normalized, isBuiltin: false }];
  return persistRubricTemplates(next);
}

export function deleteRubricTemplate(id: string): RubricTemplate[] {
  const current = loadRubricTemplates();
  const next = current.filter((t) => t.id !== id);
  return persistRubricTemplates(next.length > 0 ? next : getDefaultRubricTemplates());
}

export function resetBuiltinRubricTemplate(id: string): RubricTemplate[] {
  const defaults = getDefaultRubricTemplates();
  const def = defaults.find((t) => t.id === id);
  if (!def) return loadRubricTemplates();
  return saveRubricTemplate(def);
}

export function normalizeLessonScoringConfig(raw: unknown): LessonScoringConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SCORING_CONFIG };
  const parsed = raw as Partial<LessonScoringConfig>;
  const mode: LessonScoringMode =
    parsed.mode === 'sections' ||
    parsed.mode === 'formula' ||
    parsed.mode === 'rubric' ||
    parsed.mode === 'standard'
      ? parsed.mode
      : parsed.enabled
        ? 'formula'
        : 'standard';
  return {
    mode,
    enabled: mode !== 'standard',
    formula:
      typeof parsed.formula === 'string' && parsed.formula.trim()
        ? parsed.formula
        : 'raw / max * 100',
    customMaxScore:
      mode === 'standard'
        ? null
        : typeof parsed.customMaxScore === 'number' && Number.isFinite(parsed.customMaxScore)
          ? parsed.customMaxScore
          : null,
    rounding:
      parsed.rounding === 'int' || parsed.rounding === 'half' || parsed.rounding === 'one_decimal'
        ? parsed.rounding
        : 'half',
    sections:
      Array.isArray(parsed.sections) && parsed.sections.length > 0
        ? parsed.sections
        : DEFAULT_SCORING_CONFIG.sections,
    rubricItems:
      Array.isArray(parsed.rubricItems) && parsed.rubricItems.length > 0
        ? parsed.rubricItems
        : DEFAULT_SCORING_CONFIG.rubricItems,
    rubricUseWeights: Boolean(parsed.rubricUseWeights),
    rubricTargetMax:
      typeof parsed.rubricTargetMax === 'number' && parsed.rubricTargetMax > 0
        ? parsed.rubricTargetMax
        : 100,
    includeTypoReport: Boolean(parsed.includeTypoReport),
    studentSelfUploadPdf: Boolean(parsed.studentSelfUploadPdf),
  };
}

export function loadLessonScoringConfig(lessonId: string): LessonScoringConfig {
  if (typeof window === 'undefined' || !lessonId) return { ...DEFAULT_SCORING_CONFIG };
  try {
    const raw = window.localStorage.getItem(`${SCORING_STORAGE_PREFIX}${lessonId}`);
    if (!raw) return { ...DEFAULT_SCORING_CONFIG };
    return normalizeLessonScoringConfig(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SCORING_CONFIG };
  }
}

/** 優先採用雲端 lessons.scoring_config（跨裝置 100% 同步），若雲端尚未寫入則退回本機快取 */
export function resolveLessonScoringConfig(
  lesson?: { id?: string; scoringConfig?: LessonScoringConfig | null } | null,
): LessonScoringConfig {
  if (lesson?.scoringConfig && typeof lesson.scoringConfig === 'object') {
    return normalizeLessonScoringConfig(lesson.scoringConfig);
  }
  return loadLessonScoringConfig(lesson?.id ?? '');
}

export function saveLessonScoringConfig(
  lessonId: string,
  config: LessonScoringConfig,
): LessonScoringConfig {
  const normalized: LessonScoringConfig = {
    ...config,
    enabled: config.mode !== 'standard',
  };
  if (typeof window !== 'undefined' && lessonId) {
    try {
      window.localStorage.setItem(`${SCORING_STORAGE_PREFIX}${lessonId}`, JSON.stringify(normalized));
    } catch {
      // 忽略
    }
  }
  return normalized;
}
