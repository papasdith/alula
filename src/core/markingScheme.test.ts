import { describe, expect, it } from 'vitest';
import {
  getSchemeBankPairingStatus,
  parseMarkingSchemeMarkdownOrText,
} from './markingScheme';
import type { AnswerZone, SchemeBankItem } from './types';

describe('AI 評分準則庫解析與自動順序配對', () => {
  it('能準確解析 DSE Markdown 表格、0.5 分與老師參考答案', () => {
    const raw = `## Q1（4分）
| 得分 | 評分準則 |
| --- | --- |
| 4分 | 深入分析動作描寫與父愛。 |
| 1分 | 僅抄錄原文。 |

**參考答案：**
父親攀爬月台體現深沉父愛。

## Q2（2.5分）
- 指出「反語」修辭（0.5分）
- 說明自責語氣（2分）

**參考答案：**
明讚實貶，表達懊悔自責。`;

    const res = parseMarkingSchemeMarkdownOrText(raw);
    expect(res.ok).toBe(true);
    expect(res.entries).toHaveLength(2);

    expect(res.entries[0].label).toBe('Q1');
    expect(res.entries[0].maxScore).toBe(4);
    expect(res.entries[0].scheme.text).toContain('| 得分 | 評分準則 |');
    expect(res.entries[0].scheme.modelAnswer).toBe('父親攀爬月台體現深沉父愛。');

    expect(res.entries[1].label).toBe('Q2');
    expect(res.entries[1].maxScore).toBe(2.5);
    expect(res.entries[1].scheme.modelAnswer).toBe('明讚實貶，表達懊悔自責。');
  });

  it('支援「第 1 題」與數字編號格式並自動正規化為 Q1、Q2', () => {
    const raw = `第 1 題（滿分 6 分）
評分重點：論點清晰。

### 2. 寫作手法分析（3分）
指出對比手法。`;

    const res = parseMarkingSchemeMarkdownOrText(raw);
    expect(res.ok).toBe(true);
    expect(res.entries.map((e) => [e.label, e.maxScore])).toEqual([
      ['Q1', 6],
      ['Q2', 3],
    ]);
  });

  it('正確計算配對進度、待配對池與下一框自動配對目標', () => {
    const bank: SchemeBankItem[] = [
      { id: 'b1', label: 'Q1', maxScore: 4, text: '準則1' },
      { id: 'b2', label: 'Q2', maxScore: 3, text: '準則2' },
      { id: 'b3', label: 'Q3', maxScore: 2.5, text: '準則3' },
    ];
    const zones: AnswerZone[] = [
      {
        id: 'z1',
        pageId: 'p1',
        label: 'Q1',
        maxScore: 4,
        sortOrder: 0,
        x: 0.1,
        y: 0.1,
        w: 0.8,
        h: 0.2,
      },
    ];

    const status = getSchemeBankPairingStatus(bank, zones);
    expect(status.pairedCount).toBe(1);
    expect(status.totalCount).toBe(3);
    expect(status.nextAutoItem?.label).toBe('Q2');
    expect(status.unpairedItems.map((i) => i.label)).toEqual(['Q2', 'Q3']);
  });

  it('貼上無題號標題＋Tab 分隔表格時，自動編號為 Q1 並轉為標準 Markdown 表格', () => {
    const raw = `### DSE 動作描寫評分準則（滿分 4 分）

得分\t評分準則
4 分\t準確引用動詞並深入分析父愛。
1 分\t僅抄錄原文句子。`;

    const res = parseMarkingSchemeMarkdownOrText(raw);
    expect(res.ok).toBe(true);
    expect(res.entries).toHaveLength(1);
    expect(res.entries[0].label).toBe('Q1');
    expect(res.entries[0].maxScore).toBe(4);
    expect(res.entries[0].scheme.text).toContain('| 得分 | 評分準則 |');
  });
});
