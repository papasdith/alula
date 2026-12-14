import { describe, expect, it } from 'vitest';
import {
  DSE_RUBRIC_PRESETS,
  evaluateRubricScore,
  evaluateScoringFormula,
  evaluateSectionWeightedScore,
} from './scoringFormula';

describe('evaluateScoringFormula', () => {
  it('converts raw score to percentage with half rounding', () => {
    const res = evaluateScoringFormula('raw / max * 100', { raw: 12, max: 16 }, 'half');
    expect(res).toEqual({ ok: true, value: 75 });
  });

  it('respects operator precedence and parentheses', () => {
    const res = evaluateScoringFormula('(raw + 2) * 1.5 - 3', { raw: 10, max: 20 }, 'int');
    expect(res).toEqual({ ok: true, value: 15 });
  });

  it('handles division by zero safely without NaN', () => {
    const res = evaluateScoringFormula('raw / max * 100', { raw: 5, max: 0 }, 'one_decimal');
    expect(res).toEqual({ ok: true, value: 0 });
  });

  it('rejects unknown variables or invalid characters', () => {
    const res = evaluateScoringFormula('raw + alert(1)', { raw: 5, max: 10 });
    expect(res.ok).toBe(false);
  });
});

describe('evaluateSectionWeightedScore (DSE Paper 1 Part A 30% + Part B 70%)', () => {
  it('weights Part A (30%) and Part B (70%) accurately to 100', () => {
    const zones = [
      { id: 'q1', maxScore: 10 },
      { id: 'q2', maxScore: 20 },
    ];
    const scoreMap = new Map<string, number | null>([
      ['q1', 8], // 80% * 30 = 24
      ['q2', 10], // 50% * 70 = 35
    ]);
    const res = evaluateSectionWeightedScore({
      sections: [
        { id: 'a', name: '甲部', zoneIds: ['q1'], weightPercent: 30 },
        { id: 'b', name: '乙部', zoneIds: ['q2'], weightPercent: 70 },
      ],
      zones,
      zoneScoreMap: scoreMap,
      targetMaxScore: 100,
      rounding: 'half',
    });
    expect(res.total).toBe(59);
  });
});

describe('evaluateRubricScore (dynamic DSE essay / practical / Paper 2 A+B)', () => {
  it('sums positive criteria and subtracts typo deduction', () => {
    const res = evaluateRubricScore({
      items: DSE_RUBRIC_PRESETS.essay_100.items,
      values: { r_content: 30, r_expr: 22, r_struct: 15, r_punct: 8, r_typo: 2 },
      useWeights: false,
      targetMax: 100,
      rounding: 'int',
    });
    expect(res).toEqual({ total: 73, effectiveMax: 100 });
  });

  it('computes weighted Paper 2 Part A (30%) + Part B (70%)', () => {
    const res = evaluateRubricScore({
      items: DSE_RUBRIC_PRESETS.paper2_ab_100.items,
      values: { r_part_a: 40, r_part_b: 70 }, // 80%*30 + 70%*70 = 24 + 49 = 73
      useWeights: true,
      targetMax: 100,
      rounding: 'half',
    });
    expect(res).toEqual({ total: 73, effectiveMax: 100 });
  });
});
