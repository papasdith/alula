import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  normalizeZoneLabelKey,
  parseMarkingSchemeMarkdownOrText,
  type AnswerZone,
  type SchemeBankItem,
} from '@/core';
import { MarkdownRenderer } from './MarkdownRenderer';
import { RichSchemeEditor } from './RichSchemeEditor';

/** 一鍵複製給 ChatGPT / Gemini 的香港中文科全題型評分提示詞模板（表格＋逐點＋簡答） */
const AI_TABLE_PROMPT_TEMPLATE = `請根據我提供的中文科工作紙／閱讀理解題目，為每一題撰寫香港中學 DSE 風格評分準則及參考答案。
請按題型自動選用最適合格式：
- 長答／賞析／論述題（4分或以上）：使用 Markdown 表格（| 得分 | 評分準則 |）分層給分；
- 短答／分項題（2-3分）：使用逐點給分清單（每點標註分數）；
- 簡答／詞解／填充題：直接列出標準答案與可接受答案。

請嚴格按照以下題號格式輸出，方便我直接匯入批改系統：

## Q1（4分）
| 得分 | 評分準則 |
| --- | --- |
| 4分 | 準確分析重點，文本例證充分，闡釋深入清晰。 |
| 2-3分 | 能指出主要方向並略作說明，惟例證或闡釋稍欠深入。 |
| 1分 | 僅抄錄原文或概念模糊。 |
| 0分 | 答案錯誤或欠缺依據。 |

**參考答案：**
在此寫出精簡完整的老師參考答案。

## Q2（3分）
- 指出第一個核心要點並扣連文本（1分）
- 深入說明第二個重點及作者情感（2分）

**參考答案：**
在此寫出老師參考答案。

## Q3（2分）
- 標準答案：＿＿＿（2分）；寫出相近意思亦可接受（1分）。`;

/** 僅供預覽參考的《背影》多題型範例（同時示範 DSE 表格給分 ＋ 逐點給分，不可誤匯入） */
const SAMPLE_REFERENCE_PREVIEW = `## Q1（4分）· 表格給分題型
| 得分 | 評分準則 |
| --- | --- |
| 4分 | 準確摘錄至少兩個關鍵動詞（如「攀」、「縮」、「微傾」），深入分析父親攀爬月台之艱辛與深沉父愛。 |
| 2-3分 | 能指出相關動詞並略作說明，惟對父愛情感的闡釋稍欠深入。 |
| 1分 | 只抄錄原文詞語，欠缺分析。 |

## Q2（3分）· 逐點給分題型
- 指出作者由先前暗笑父親「迂」，轉變為突然體會父親對自己的細心關愛（1分）
- 說明作者既為父親奔波勞累感到心痛與感動，亦帶有一份內疚自責（2分）`;

export interface SchemeBankModalProps {
  initialBank: SchemeBankItem[];
  /** 全功課已框選答題區（供「全卷評分總覽」一頁直落檢視所有評分準則） */
  existingZones?: AnswerZone[];
  onSaveBank: (nextBank: SchemeBankItem[]) => Promise<void>;
  onClose: () => void;
}

/**
 * AI 評分準則庫（全卷一覽總覽 ＋ 即見即所得編輯 ＋ 單題 AI 局部更新 ＋ 撞題號警告 ＋ 覆蓋二次確認）
 */
export function SchemeBankModal({
  initialBank,
  existingZones = [],
  onSaveBank,
  onClose,
}: SchemeBankModalProps) {
  const [tab, setTab] = useState<'import' | 'edit' | 'overview'>(
    initialBank.length > 0 ? 'edit' : existingZones.length > 0 ? 'overview' : 'import',
  );
  const [isModalFullscreen, setIsModalFullscreen] = useState(false);
  const [rawText, setRawText] = useState('');
  const [items, setItems] = useState<SchemeBankItem[]>(() => {
    // 永遠把「準則庫」與「工作紙已框選答題區」統一合併，確保「2. 編輯各題」與「3. 全卷總覽」題數 100% 一致對應
    const merged: SchemeBankItem[] = [];
    const seenKeys = new Set<string>();
    for (const it of initialBank) {
      seenKeys.add(normalizeZoneLabelKey(it.label));
      merged.push({ ...it });
    }
    for (const z of existingZones) {
      const key = normalizeZoneLabelKey(z.label);
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);
      merged.push({
        id: `sb_zone_${z.id}`,
        label: z.label,
        maxScore: z.maxScore,
        text: z.markingScheme?.text?.trim() ?? '',
        ...(z.markingScheme?.modelAnswer?.trim()
          ? { modelAnswer: z.markingScheme.modelAnswer.trim() }
          : {}),
      });
    }
    return merged;
  });
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(() => new Set());
  const [batchScoreDraft, setBatchScoreDraft] = useState<string>('');
  const [aiPatchItemId, setAiPatchItemId] = useState<string | null>(null);
  const [aiPatchDraft, setAiPatchDraft] = useState('');
  const [showSampleRef, setShowSampleRef] = useState(false);
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const parsedPreview = useMemo(() => {
    if (!rawText.trim()) return null;
    return parseMarkingSchemeMarkdownOrText(rawText);
  }, [rawText]);

  // 合併全功課已框答題區與準則庫，供「全卷評分總覽」一頁直落檢視所有評分準則
  const overviewList = useMemo(() => {
    const byKey = new Map<
      string,
      { label: string; maxScore: number; text: string; modelAnswer?: string; source: 'both' | 'zone' | 'bank' }
    >();
    for (const z of existingZones) {
      byKey.set(normalizeZoneLabelKey(z.label), {
        label: z.label,
        maxScore: z.maxScore,
        text: z.markingScheme?.text?.trim() ?? '',
        modelAnswer: z.markingScheme?.modelAnswer?.trim() || undefined,
        source: 'zone',
      });
    }
    for (const it of items) {
      const k = normalizeZoneLabelKey(it.label);
      const prev = byKey.get(k);
      byKey.set(k, {
        label: it.label,
        maxScore: it.maxScore,
        text: it.text.trim() || prev?.text || '',
        modelAnswer: it.modelAnswer?.trim() || prev?.modelAnswer,
        source: prev ? 'both' : 'bank',
      });
    }
    return Array.from(byKey.values());
  }, [existingZones, items]);

  const conflictInfo = useMemo(() => {
    if (!parsedPreview || !parsedPreview.ok) {
      return { duplicateLabels: [] as string[], newOnlyCount: 0 };
    }
    const existingKeys = new Set(items.map((it) => normalizeZoneLabelKey(it.label)));
    const duplicateLabels: string[] = [];
    let newOnlyCount = 0;
    for (const entry of parsedPreview.entries) {
      if (existingKeys.has(normalizeZoneLabelKey(entry.label))) {
        duplicateLabels.push(entry.label);
      } else {
        newOnlyCount += 1;
      }
    }
    return { duplicateLabels, newOnlyCount };
  }, [parsedPreview, items]);

  const handleCopyPrompt = async () => {
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(AI_TABLE_PROMPT_TEMPLATE);
      } else {
        const ta = document.createElement('textarea');
        ta.value = AI_TABLE_PROMPT_TEMPLATE;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2200);
    } catch {
      // 忽略
    }
  };

  const buildIncomingItems = (): SchemeBankItem[] => {
    if (!parsedPreview || !parsedPreview.ok) return [];
    const now = Date.now();
    return parsedPreview.entries.map((entry, idx) => ({
      id: `sb_${now}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
      label: entry.label,
      maxScore: entry.maxScore ?? 0,
      text: entry.scheme.text,
      ...(entry.scheme.modelAnswer ? { modelAnswer: entry.scheme.modelAnswer } : {}),
    }));
  };

  const handleApplyImport = (mode: 'replace' | 'append_skip_dup' | 'append_update_dup') => {
    const incoming = buildIncomingItems();
    if (incoming.length === 0) return;

    if (mode === 'replace') {
      setItems(incoming);
      setImportNotice(`已取代為新匯入的 ${incoming.length} 題，按右下角「儲存」即套用至功課。`);
    } else if (mode === 'append_skip_dup') {
      const existingKeys = new Set(items.map((it) => normalizeZoneLabelKey(it.label)));
      const toAdd = incoming.filter((it) => !existingKeys.has(normalizeZoneLabelKey(it.label)));
      setItems((prev) => [...prev, ...toAdd]);
      setImportNotice(
        conflictInfo.duplicateLabels.length > 0
          ? `已追加 ${toAdd.length} 條新題目，並保留原有重複題號（${conflictInfo.duplicateLabels.join('、')}）。`
          : `已追加 ${toAdd.length} 條新題目。`,
      );
    } else {
      const incomingByKey = new Map(
        incoming.map((it) => [normalizeZoneLabelKey(it.label), it]),
      );
      const updated = items.map((existing) => {
        const hit = incomingByKey.get(normalizeZoneLabelKey(existing.label));
        if (!hit) return existing;
        incomingByKey.delete(normalizeZoneLabelKey(existing.label));
        return { ...hit, id: existing.id };
      });
      const remainingNew = incoming.filter((it) =>
        incomingByKey.has(normalizeZoneLabelKey(it.label)),
      );
      setItems([...updated, ...remainingNew]);
      setImportNotice(
        `已更新 ${conflictInfo.duplicateLabels.length} 條重複題目並追加 ${remainingNew.length} 條新題目。`,
      );
    }

    setConfirmReplace(false);
    setRawText('');
    setEditingItemId(null);
    setTab('edit');
  };

  const handleAddEmptyItem = () => {
    const nextNum = items.length + 1;
    const newId = `sb_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    setItems((prev) => [
      ...prev,
      {
        id: newId,
        label: `Q${nextNum}`,
        maxScore: 0,
        text: '',
        modelAnswer: '',
      },
    ]);
    setEditingItemId(newId);
    setAiPatchItemId(null);
  };

  const handleUpdateItem = (id: string, patch: Partial<SchemeBankItem>) => {
    setItems((prev) => prev.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  };

  const handleApplySingleAiPatch = (item: SchemeBankItem) => {
    const trimmed = aiPatchDraft.trim();
    if (!trimmed) return;
    const parsed = parseMarkingSchemeMarkdownOrText(trimmed);
    if (parsed.ok && parsed.entries.length > 0) {
      const first = parsed.entries[0];
      handleUpdateItem(item.id, {
        maxScore: first.maxScore ?? item.maxScore,
        text: first.scheme.text,
        ...(first.scheme.modelAnswer ? { modelAnswer: first.scheme.modelAnswer } : {}),
      });
    } else {
      handleUpdateItem(item.id, { text: trimmed });
    }
    setAiPatchDraft('');
    setAiPatchItemId(null);
    setImportNotice(`已用 AI 內容局部更新「${item.label}」，按右下角「儲存」即同步至答題區。`);
  };

  const handleDeleteItem = (id: string) => {
    setItems((prev) => prev.filter((it) => it.id !== id));
    if (editingItemId === id) setEditingItemId(null);
    if (aiPatchItemId === id) setAiPatchItemId(null);
  };

  const handleSave = async () => {
    const cleaned = items.map((it, idx) => ({
      ...it,
      label: it.label.trim() || `Q${idx + 1}`,
      maxScore: Number.isFinite(it.maxScore) && it.maxScore >= 0 ? it.maxScore : 0,
      text: it.text.trim(),
      modelAnswer: it.modelAnswer?.trim() || undefined,
    }));
    setSaving(true);
    try {
      await onSaveBank(cleaned);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center bg-[#1C2430]/50 backdrop-blur-xs ${
        isModalFullscreen ? 'p-0' : 'p-3 sm:p-5'
      }`}
    >
      <div
        className={`flex flex-col overflow-hidden border border-slate-200 bg-white shadow-2xl ${
          isModalFullscreen
            ? 'h-full w-full rounded-none'
            : 'max-h-[90dvh] w-full max-w-4xl rounded-3xl'
        }`}
      >
        {/* 頂部標題 ＋ 全螢幕切換 */}
        <div className="safe-top flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-[#FCF9F1] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4.5 w-4.5 text-[#9A5B13]" />
            <h2 className="text-sm font-extrabold text-[#383B38]">評分準則庫</h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsModalFullscreen((v) => !v)}
              title={isModalFullscreen ? '還原視窗大小' : '全螢幕檢視與編輯'}
              className="inline-flex items-center gap-1 rounded-xl border border-[#E5DEC9] bg-white px-2.5 py-1.5 text-xs font-bold text-[#383B38] hover:bg-[#F2F3F0]"
            >
              {isModalFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" />
                  還原視窗
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" />
                  全螢幕
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 順理成章三步分頁：① 貼上 AI 匯入 → ② 編輯各題 → ③ 全卷評分總覽 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white px-5 py-2.5">
          <div className="flex flex-wrap rounded-xl border border-slate-200 bg-[#F2F2F7] p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => {
                setTab('import');
                setConfirmReplace(false);
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                tab === 'import' ? 'bg-white text-[#383B38] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              1. 匯入 AI 評分
            </button>
            <button
              type="button"
              onClick={() => setTab('edit')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                tab === 'edit' ? 'bg-white text-[#383B38] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <Pencil className="h-3.5 w-3.5 text-[#4A6B57]" />
              2. 編輯各題（{items.length} 題）
            </button>
            <button
              type="button"
              onClick={() => setTab('overview')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                tab === 'overview' ? 'bg-white text-[#383B38] shadow-2xs' : 'text-slate-600'
              }`}
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#383B38]" />
              3. 全卷總覽（{overviewList.length} 題）
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {tab === 'import' && (
              <>
                <button
                  type="button"
                  onClick={() => void handleCopyPrompt()}
                  className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                    copiedPrompt
                      ? 'border-[#CFDCD4] bg-[#EDF3EF] text-[#4A6B57]'
                      : 'border-[#383B38]/25 bg-[#F2F3F0] text-[#383B38] hover:bg-[#E8EAE5]'
                  }`}
                >
                  {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedPrompt ? '已複製全題型提示詞！' : '一鍵複製 AI 全題型提示詞'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSampleRef((v) => !v)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  {showSampleRef ? '收起格式範例' : '預覽《背影》表格範例'}
                </button>
              </>
            )}
            {tab === 'edit' && (
              <button
                type="button"
                onClick={handleAddEmptyItem}
                className="inline-flex items-center gap-1 rounded-xl bg-[#F2F3F0] px-3 py-1.5 text-xs font-bold text-[#383B38] hover:bg-[#E8EAE5]"
              >
                <Plus className="h-3.5 w-3.5" />
                手動新增一題（表格）
              </button>
            )}
          </div>
        </div>

        {/* 內容區 */}
        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'overview' ? (
            overviewList.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-[#F8F9FB] p-8 text-center">
                <p className="mb-2 text-sm font-bold text-[#383B38]">本功課尚未設定任何評分準則</p>
                <p className="mb-4 text-xs text-slate-500">
                  先點「貼上 AI 內容匯入」一次拆入全卷題目，或在工作紙框選答題區。
                </p>
                <button
                  type="button"
                  onClick={() => setTab('import')}
                  className="rounded-xl bg-[#6C7278] px-4 py-2 text-xs font-bold text-white hover:bg-[#5B6167]"
                >
                  前往貼上 AI 評分表
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                {overviewList.map((entry, idx) => (
                  <div
                    key={`${entry.label}_${idx}`}
                    className="rounded-2xl border border-[#E5DEC9] bg-white p-4 shadow-2xs space-y-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-lg bg-[#6C7278] px-2.5 py-0.5 text-xs font-extrabold text-white">
                          {entry.label}
                        </span>
                        <span className="rounded-md bg-[#FEF6E7] px-2 py-0.5 text-xs font-bold text-[#9A5B13] ring-1 ring-[#F3D299]">
                          滿分 {entry.maxScore} 分
                        </span>
                      </div>
                      <span className="text-[11px] font-semibold text-slate-400">
                        {entry.source === 'both'
                          ? '已配對答題區'
                          : entry.source === 'zone'
                            ? '答題區已設準則'
                            : '待配對池'}
                      </span>
                    </div>
                    {entry.text ? (
                      <MarkdownRenderer content={entry.text} />
                    ) : (
                      <p className="text-xs italic text-slate-400">（尚未填寫評分標準）</p>
                    )}
                    {entry.modelAnswer && (
                      <div className="rounded-xl border border-[#CFDCD4]/60 bg-[#F3F7F4] p-3">
                        <p className="mb-1 text-[11px] font-extrabold text-[#4A6B57]">老師參考答案</p>
                        <MarkdownRenderer content={entry.modelAnswer} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )
          ) : tab === 'import' ? (
            <div className="space-y-3">
              {/* 僅供參考的唯讀表格範例（不會誤匯入污染正式功課） */}
              {showSampleRef && (
                <div className="rounded-2xl border border-[#E5DEC9] bg-[#FCF9F1] p-3.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#9A5B13]">
                      《背影》DSE 評分表格格式範例（僅供預覽參考，請按上方「一鍵複製 AI 表格提示詞」給 AI 生成）
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowSampleRef(false)}
                      className="text-xs font-semibold text-slate-500 hover:text-slate-700"
                    >
                      收起
                    </button>
                  </div>
                  <div className="rounded-xl bg-white p-3">
                    <MarkdownRenderer content={SAMPLE_REFERENCE_PREVIEW} />
                  </div>
                </div>
              )}

              <textarea
                rows={10}
                value={rawText}
                onChange={(e) => {
                  setRawText(e.target.value);
                  setConfirmReplace(false);
                }}
                placeholder={`先按右上角「一鍵複製 AI 表格提示詞」貼給 AI，再把 AI 產出的評分表直接貼在這裡：\n\n## Q1（4分）\n| 得分 | 評分準則 |\n| --- | --- |\n| 4分 | ... |\n\n**參考答案：** ...`}
                className="w-full rounded-2xl border border-slate-300 bg-[#F8F9FB] p-3.5 font-mono text-xs leading-relaxed text-[#1C2430] outline-none focus:border-[#383B38] focus:bg-white"
              />

              {parsedPreview && (
                <div
                  className={`rounded-2xl border p-4 text-xs space-y-3 ${
                    parsedPreview.ok
                      ? 'border-[#CFDCD4] bg-[#F3F7F4] text-[#1C2430]'
                      : 'border-[#F5B5A9] bg-[#FDECE9] text-[#9E473A]'
                  }`}
                >
                  {parsedPreview.ok ? (
                    <>
                      <span className="block font-extrabold text-[#4A6B57]">
                        已自動偵測到 {parsedPreview.entries.length} 題（
                        {parsedPreview.entries[0]?.label}
                        {parsedPreview.entries.length > 1
                          ? ` – ${parsedPreview.entries[parsedPreview.entries.length - 1]?.label}`
                          : ''}
                        ）
                      </span>

                      <div className="flex flex-wrap gap-1.5">
                        {parsedPreview.entries.map((e, i) => {
                          const isDup = conflictInfo.duplicateLabels.includes(e.label);
                          return (
                            <span
                              key={`${e.label}_${i}`}
                              className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ring-1 ${
                                isDup
                                  ? 'bg-[#FEF6E7] text-[#9A5B13] ring-[#F3D299]'
                                  : 'bg-white text-[#383B38] ring-[#CFDCD4]/70'
                              }`}
                            >
                              {e.label} · {e.maxScore ?? 0}分
                              {isDup ? '（與現有題號撞名）' : ''}
                            </span>
                          );
                        })}
                      </div>

                      {items.length > 0 && conflictInfo.duplicateLabels.length > 0 && (
                        <div className="flex items-start gap-2 rounded-xl border border-[#F3D299] bg-[#FEF6E7] px-3 py-2 text-[11px] text-[#9A5B13]">
                          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                          <div>
                            <p className="font-extrabold">
                              偵測到 {conflictInfo.duplicateLabels.length} 條題號與現有準則庫重複：
                              {conflictInfo.duplicateLabels.join('、')}
                            </p>
                            <p className="mt-0.5">
                              建議選「僅追加新題目」保護舊題；若要更新重複題請選「追加並更新重複題」。
                            </p>
                          </div>
                        </div>
                      )}

                      {items.length === 0 ? (
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => handleApplyImport('replace')}
                            className="rounded-xl bg-[#6E8F7B] px-4 py-2 text-xs font-bold text-white hover:bg-[#5B7A67]"
                          >
                            匯入這 {parsedPreview.entries.length} 題並檢視修訂
                          </button>
                        </div>
                      ) : !confirmReplace ? (
                        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                          {conflictInfo.newOnlyCount > 0 && (
                            <button
                              type="button"
                              onClick={() => handleApplyImport('append_skip_dup')}
                              className="rounded-xl bg-[#6E8F7B] px-3.5 py-1.5 text-xs font-bold text-white hover:bg-[#5B7A67]"
                            >
                              僅追加新題目（+{conflictInfo.newOnlyCount} 題，保留舊題）
                            </button>
                          )}
                          {conflictInfo.duplicateLabels.length > 0 && (
                            <button
                              type="button"
                              onClick={() => handleApplyImport('append_update_dup')}
                              className="rounded-xl border border-[#9A5B13]/40 bg-[#FEF6E7] px-3 py-1.5 text-xs font-bold text-[#9A5B13] hover:bg-[#FCECC8]"
                            >
                              追加並更新重複題（{conflictInfo.duplicateLabels.length} 題）
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setConfirmReplace(true)}
                            className="rounded-xl border border-[#F5B5A9] bg-white px-3 py-1.5 text-xs font-bold text-[#B55647] hover:bg-[#FDECE9]"
                          >
                            全部取代現有 {items.length} 題…
                          </button>
                        </div>
                      ) : (
                        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#F5B5A9] bg-[#FDECE9] px-3.5 py-2.5">
                          <span className="text-xs font-extrabold text-[#9E473A]">
                            ⚠️ 確定要清空現有的 {items.length} 題，全部覆蓋為這 {parsedPreview.entries.length} 題嗎？
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmReplace(false)}
                              className="rounded-lg bg-white px-3 py-1 text-xs font-bold text-slate-600 hover:bg-slate-100"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              onClick={() => handleApplyImport('replace')}
                              className="rounded-lg bg-[#B55647] px-3 py-1 text-xs font-bold text-white hover:bg-[#9E473A]"
                            >
                              確定全部取代
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="font-semibold">{parsedPreview.error}</p>
                  )}
                </div>
              )}
            </div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-[#F8F9FB] p-8 text-center">
              <p className="mb-2 text-sm font-bold text-[#383B38]">評分準則庫目前為空白</p>
              <p className="mb-4 text-xs text-slate-500">
                先切換至「貼上 AI 內容匯入」一鍵複製提示詞或貼上全卷評分表，亦可按右上角手動新增。
              </p>
              <button
                type="button"
                onClick={() => setTab('import')}
                className="rounded-xl bg-[#6C7278] px-4 py-2 text-xs font-bold text-white hover:bg-[#5B6167]"
              >
                前往貼上 AI 評分表
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {importNotice && (
                <div className="flex items-center justify-between rounded-xl border border-[#CFDCD4] bg-[#F3F7F4] px-3.5 py-2 text-xs font-bold text-[#4A6B57]">
                  <span>{importNotice}</span>
                  <button
                    type="button"
                    onClick={() => setImportNotice(null)}
                    className="rounded p-0.5 hover:bg-[#EDF3EF]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* 快速批量改滿分工具列（毋須打開即見即所得即可全選／勾選批量改分） */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#E5DEC9] bg-[#FCF9F1] px-3.5 py-2.5 text-xs">
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 font-extrabold text-[#383B38]">
                    <input
                      type="checkbox"
                      checked={
                        items.length > 0 && items.every((it) => selectedItemIds.has(it.id))
                      }
                      onChange={(e) => {
                        if (e.target.checked) {
                          setSelectedItemIds(new Set(items.map((it) => it.id)));
                        } else {
                          setSelectedItemIds(new Set());
                        }
                      }}
                      className="h-4 w-4 accent-[#355570]"
                    />
                    <span>全選（{selectedItemIds.size}/{items.length} 題）</span>
                  </label>
                  <span className="text-[11px] font-semibold text-[#8C7A6B]">
                    全卷合計：{items.reduce((acc, it) => acc + (Number(it.maxScore) || 0), 0)} 分
                  </span>
                </div>

                {selectedItemIds.size > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-[#57534E]">
                      批量設滿分為：
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={200}
                      step="0.5"
                      value={batchScoreDraft}
                      onChange={(e) => setBatchScoreDraft(e.target.value)}
                      placeholder="例如 2"
                      className="w-20 rounded-lg border border-[#DCDCD5] bg-white px-2 py-1 text-center text-xs font-extrabold text-[#1C1917] outline-none focus:border-[#537B9C]"
                    />
                    <span className="text-[11px] font-bold text-[#57534E]">分</span>
                    <button
                      type="button"
                      onClick={() => {
                        const n = Number(batchScoreDraft);
                        if (!Number.isFinite(n) || n < 0) return;
                        setItems((prev) =>
                          prev.map((it) =>
                            selectedItemIds.has(it.id) ? { ...it, maxScore: n } : it,
                          ),
                        );
                        setImportNotice(`已將所選 ${selectedItemIds.size} 題滿分批量設為 ${n} 分（記得按右下角「儲存並同步」）`);
                        setSelectedItemIds(new Set());
                        setBatchScoreDraft('');
                      }}
                      className="rounded-lg bg-[#355570] px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-[#294359]"
                    >
                      套用至 {selectedItemIds.size} 題
                    </button>
                  </div>
                )}
              </div>

              {items.map((item, idx) => {
                const isEditing = editingItemId === item.id;
                const isAiPatching = aiPatchItemId === item.id;
                const isChecked = selectedItemIds.has(item.id);

                return (
                  <div
                    key={item.id}
                    className={`rounded-2xl border p-3.5 space-y-2.5 transition ${
                      isChecked
                        ? 'border-[#537B9C] bg-[#F4F8FB]'
                        : 'border-slate-200 bg-[#F8F9FB]'
                    }`}
                  >
                    {/* 精簡題目標題列（支援勾選與行內直接改每題總分，免入即見即所得） */}
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            setSelectedItemIds((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(item.id);
                              else next.delete(item.id);
                              return next;
                            });
                          }}
                          aria-label={`勾選 ${item.label}`}
                          className="h-4 w-4 accent-[#355570]"
                        />
                        <span className="rounded-lg bg-[#6C7278] px-2 py-0.5 text-[11px] font-bold text-white">
                          #{idx + 1}
                        </span>
                        <span className="text-xs font-extrabold text-[#383B38]">{item.label}</span>
                        <label className="inline-flex items-center gap-1 rounded-lg bg-[#FEF6E7] px-2 py-0.5 text-[11px] font-bold text-[#9A5B13] ring-1 ring-[#F3D299]">
                          <span>滿分</span>
                          <input
                            type="number"
                            min={0}
                            max={200}
                            step="0.5"
                            value={item.maxScore}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setItems((prev) =>
                                prev.map((x) =>
                                  x.id === item.id
                                    ? { ...x, maxScore: Number.isFinite(val) && val >= 0 ? val : 0 }
                                    : x,
                                ),
                              );
                            }}
                            className="w-12 rounded bg-white px-1 py-0.2 text-center font-extrabold text-[#9A5B13] outline-none ring-1 ring-[#F3D299] focus:ring-[#9A5B13]"
                          />
                          <span>分</span>
                        </label>
                        {item.modelAnswer?.trim() && (
                          <span className="rounded-md bg-[#EDF3EF] px-2 py-0.5 text-[10px] font-bold text-[#4A6B57]">
                            含參考答案
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItemId(isEditing ? null : item.id);
                            if (!isEditing) setAiPatchItemId(null);
                          }}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                            isEditing
                              ? 'bg-[#6C7278] text-white'
                              : 'bg-white text-[#383B38] ring-1 ring-slate-200 hover:bg-[#F2F3F0]'
                          }`}
                        >
                          <Pencil className="h-3 w-3" />
                          {isEditing ? '收起編輯' : '即見即所得編輯'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setAiPatchItemId(isAiPatching ? null : item.id);
                            setAiPatchDraft('');
                            if (!isAiPatching) setEditingItemId(null);
                          }}
                          title="只叫 AI 重寫這一題時，直接貼上局部更新"
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                            isAiPatching
                              ? 'bg-[#9A5B13] text-white'
                              : 'bg-[#FEF6E7] text-[#9A5B13] ring-1 ring-[#F3D299] hover:bg-[#FCECC8]'
                          }`}
                        >
                          <Wand2 className="h-3 w-3" />
                          AI 局部更新
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.id)}
                          title="刪除此題"
                          className="rounded-lg p-1 text-slate-400 hover:bg-[#FDECE9] hover:text-[#B55647]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* 單題 AI 局部更新框 */}
                    {isAiPatching && (
                      <div className="space-y-2 rounded-xl border border-[#F3D299] bg-[#FCF9F1] p-3">
                        <p className="text-[11px] font-bold text-[#9A5B13]">
                          貼上 AI 為「{item.label}」重寫的內容（表格或點列皆可），即只更新這一題：
                        </p>
                        <textarea
                          rows={5}
                          autoFocus
                          value={aiPatchDraft}
                          onChange={(e) => setAiPatchDraft(e.target.value)}
                          placeholder="貼上 AI 重寫的單題評分準則與參考答案..."
                          className="w-full rounded-xl border border-[#E5DEC9] bg-white p-2.5 font-mono text-xs text-[#1C2430] outline-none focus:border-[#383B38]"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setAiPatchItemId(null)}
                            className="rounded-lg bg-white px-3 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-100"
                          >
                            取消
                          </button>
                          <button
                            type="button"
                            disabled={!aiPatchDraft.trim()}
                            onClick={() => handleApplySingleAiPatch(item)}
                            className="rounded-lg bg-[#9A5B13] px-3 py-1 text-xs font-bold text-white hover:bg-[#7D490E] disabled:opacity-40"
                          >
                            套用並更新 {item.label}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 展開：即見即所得迷你文字編輯器（免學 Markdown，自由切換清單／表格／粗體／字色） */}
                    {isEditing && (
                      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-3.5">
                        <div className="flex flex-wrap items-center gap-3">
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                            題號
                            <input
                              type="text"
                              value={item.label}
                              onChange={(e) => handleUpdateItem(item.id, { label: e.target.value })}
                              className="w-24 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-extrabold text-[#383B38] outline-none focus:border-[#383B38]"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-600">
                            滿分
                            <input
                              type="number"
                              min={0}
                              step={0.5}
                              value={item.maxScore}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                handleUpdateItem(item.id, {
                                  maxScore: Number.isFinite(v) && v >= 0 ? v : 0,
                                });
                              }}
                              className="w-18 rounded-lg border border-slate-300 bg-white px-2 py-1 text-right text-xs font-extrabold text-[#4A6B57] outline-none focus:border-[#383B38]"
                            />
                            分
                          </label>
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                            評分準則
                          </label>
                          <RichSchemeEditor
                            label={`${item.label} 評分準則`}
                            value={item.text}
                            onChange={(nextHtml) => handleUpdateItem(item.id, { text: nextHtml })}
                          />
                        </div>

                        <div>
                          <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                            老師參考答案（選填，留空不顯示）
                          </label>
                          <RichSchemeEditor
                            label={`${item.label} 老師參考答案`}
                            value={item.modelAnswer ?? ''}
                            placeholder="留空即可；如有需要可輸入參考答案"
                            onChange={(nextHtml) =>
                              handleUpdateItem(item.id, { modelAnswer: nextHtml })
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* 底部儲存列 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-[#F8F9FB] px-5 py-3">
          <span className="text-xs text-slate-500">
            儲存後會自動同步更新已框選的同題號答題區，新拉框亦會自動順序配對
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-200/60"
            >
              取消
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="rounded-xl bg-[#6C7278] px-4 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#5B6167] disabled:opacity-40"
            >
              {saving ? '儲存中...' : `儲存並同步（${items.length} 題）`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
