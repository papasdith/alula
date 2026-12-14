import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpDown,
  ClipboardList,
  GripVertical,
  Link2,
  Sparkles,
  SquareDashed,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  getSchemeBankPairingStatus,
  normalizeZoneLabelKey,
  parseMarkingSchemeMarkdownOrText,
  type AnswerZone,
  type SchemeBankItem,
} from '@/core';
import { RichSchemeEditor } from './RichSchemeEditor';

export interface ZoneSchemePanelProps {
  pageZones: AnswerZone[];
  allLessonZones: AnswerZone[];
  /** 每題所屬頁碼（供全功課題目按鈕顯示 P1 / P2 並一按即自動跳頁對準該格） */
  zonePageLabelMap?: ReadonlyMap<string, string>;
  schemeBank: SchemeBankItem[];
  selectedZoneId: string | null;
  viewingSchemeZoneId: string | null;
  onSelectZone: (zoneId: string) => void;
  onToggleSchemePreview: (zoneId: string) => void;
  onStartDrawZone: () => void;
  onOpenSchemeBank: () => void;
  onAssignBankItemToZone: (zoneId: string, item: SchemeBankItem) => void;
  onUpdateZone: (
    zoneId: string,
    patch: Partial<Pick<AnswerZone, 'label' | 'maxScore' | 'markingScheme'>>,
  ) => void;
  onDeleteZone: (zoneId: string) => void;
  onReorderZones?: (orderedZoneIds: string[]) => void;
  onResetZonesToLayoutOrder?: () => void;
  onClose: () => void;
}

export function ZoneSchemePanel({
  pageZones,
  allLessonZones,
  zonePageLabelMap,
  schemeBank,
  selectedZoneId,
  viewingSchemeZoneId,
  onSelectZone,
  onToggleSchemePreview,
  onStartDrawZone,
  onOpenSchemeBank,
  onAssignBankItemToZone,
  onUpdateZone,
  onDeleteZone,
  onReorderZones,
  onResetZonesToLayoutOrder,
  onClose,
}: ZoneSchemePanelProps) {
  const selectedZone =
    allLessonZones.find((z) => z.id === selectedZoneId) ??
    pageZones[0] ??
    allLessonZones[0] ??
    null;

  const [showMdPatch, setShowMdPatch] = useState(false);
  const [mdPatchDraft, setMdPatchDraft] = useState('');
  const [draggingZoneId, setDraggingZoneId] = useState<string | null>(null);
  const [dragOverZoneId, setDragOverZoneId] = useState<string | null>(null);

  const moveZoneOrder = (fromId: string, toId: string) => {
    if (!onReorderZones || fromId === toId) return;
    const ids = allLessonZones.map((z) => z.id);
    const fromIdx = ids.indexOf(fromId);
    const toIdx = ids.indexOf(toId);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...ids];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onReorderZones(next);
  };

  const nudgeZoneOrder = (zoneId: string, delta: -1 | 1) => {
    if (!onReorderZones) return;
    const ids = allLessonZones.map((z) => z.id);
    const idx = ids.indexOf(zoneId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= ids.length) return;
    const next = [...ids];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    onReorderZones(next);
  };

  const handleApplyMdPatch = (zone: AnswerZone) => {
    const trimmed = mdPatchDraft.trim();
    if (!trimmed) return;
    const parsed = parseMarkingSchemeMarkdownOrText(trimmed);
    const refUrl = zone.markingScheme?.referenceImageUrl ?? null;
    if (parsed.ok && parsed.entries.length > 0) {
      const first = parsed.entries[0];
      onUpdateZone(zone.id, {
        ...(first.maxScore !== undefined ? { maxScore: first.maxScore } : {}),
        markingScheme: {
          text: first.scheme.text,
          modelAnswer: first.scheme.modelAnswer ?? zone.markingScheme?.modelAnswer ?? null,
          referenceImageUrl: refUrl,
        },
      });
    } else {
      onUpdateZone(zone.id, {
        markingScheme: {
          text: trimmed,
          modelAnswer: zone.markingScheme?.modelAnswer ?? null,
          referenceImageUrl: refUrl,
        },
      });
    }
    setMdPatchDraft('');
    setShowMdPatch(false);
  };

  const pairing = useMemo(
    () => getSchemeBankPairingStatus(schemeBank, allLessonZones),
    [schemeBank, allLessonZones],
  );

  const handleSchemeTextChange = (zone: AnswerZone, text: string) => {
    const refUrl = zone.markingScheme?.referenceImageUrl ?? null;
    const modelAnswer = zone.markingScheme?.modelAnswer ?? null;
    const isEmpty = text.trim() === '' && !refUrl && !modelAnswer;
    onUpdateZone(zone.id, {
      markingScheme: isEmpty ? null : { text, modelAnswer, referenceImageUrl: refUrl },
    });
  };

  const handleModelAnswerChange = (zone: AnswerZone, modelAnswer: string) => {
    const text = zone.markingScheme?.text ?? '';
    const refUrl = zone.markingScheme?.referenceImageUrl ?? null;
    const isEmpty = text.trim() === '' && !refUrl && modelAnswer.trim() === '';
    onUpdateZone(zone.id, {
      markingScheme: isEmpty ? null : { text, modelAnswer, referenceImageUrl: refUrl },
    });
  };

  const handleRefImageChange = (zone: AnswerZone, url: string) => {
    const text = zone.markingScheme?.text ?? '';
    const modelAnswer = zone.markingScheme?.modelAnswer ?? null;
    const trimmed = url.trim();
    const isEmpty = text.trim() === '' && trimmed === '' && !modelAnswer;
    onUpdateZone(zone.id, {
      markingScheme: isEmpty ? null : { text, modelAnswer, referenceImageUrl: trimmed || null },
    });
  };

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-200 bg-white lg:w-84 lg:shrink-0">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="text-sm font-bold text-[#383B38]">本頁答題區與評分準則</h2>
          <p className="text-[11px] text-slate-500">
            本頁 {pageZones.length} 題 · 全功課 {allLessonZones.length} 題
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          title="收合右側欄"
          className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 頂部核心行動列：先匯入 AI 評分準則庫 → 框選自動順序配對 */}
      <div className="space-y-2 border-b border-slate-100 bg-[#F2F2F7]/60 px-4 py-2.5">
        <button
          type="button"
          onClick={onOpenSchemeBank}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#F3D299] bg-[#FEF6E7] px-3 py-2 text-xs font-extrabold text-[#9A5B13] shadow-2xs transition hover:bg-[#FCECC8]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {schemeBank.length > 0
            ? `管理 AI 評分準則庫（已匯入 ${schemeBank.length} 題）`
            : '匯入 AI 評分準則庫（Markdown／文字）'}
        </button>

        <button
          type="button"
          onClick={onStartDrawZone}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#666B70] px-3 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#555A5F]"
        >
          <SquareDashed className="h-3.5 w-3.5" />
          {pairing.nextAutoItem
            ? `框選新題目（自動配對 ${pairing.nextAutoItem.label} · ${pairing.nextAutoItem.maxScore}分）`
            : '框選新題目'}
        </button>

        {/* 配對進度條 ＋ 待配對池 */}
        {schemeBank.length > 0 && (
          <div className="rounded-xl border border-slate-200/90 bg-white p-2.5 space-y-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="font-extrabold text-[#383B38]">
                配對進度：{pairing.pairedCount} / {pairing.totalCount} 題
              </span>
              <span
                className={`font-bold ${
                  pairing.unpairedItems.length === 0 ? 'text-[#2D6A4F]' : 'text-[#9A5B13]'
                }`}
              >
                {pairing.unpairedItems.length === 0
                  ? '全部已配對 ✓'
                  : `尚餘 ${pairing.unpairedItems.length} 題待配對`}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#2D6A4F] transition-all"
                style={{
                  width: `${
                    pairing.totalCount > 0
                      ? Math.round((pairing.pairedCount / pairing.totalCount) * 100)
                      : 0
                  }%`,
                }}
              />
            </div>

            {pairing.unpairedItems.length > 0 && (
              <div className="space-y-1">
                <p className="text-[10px] font-semibold text-slate-400">
                  待配對池（拉框自動順序配對，或點一下配給目前答題區）：
                </p>
                <div className="flex flex-wrap gap-1">
                  {pairing.unpairedItems.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      disabled={!selectedZone}
                      onClick={() => {
                        if (selectedZone) onAssignBankItemToZone(selectedZone.id, item);
                      }}
                      title={
                        selectedZone
                          ? `將 ${item.label}（${item.maxScore}分）配對給目前答題區 ${selectedZone.label}`
                          : '直接在工作紙拖曳拉框即可自動配對'
                      }
                      className={`rounded-lg px-2 py-0.5 text-[11px] font-bold transition disabled:cursor-default ${
                        idx === 0
                          ? 'bg-[#B55647] text-white shadow-2xs hover:bg-[#9E473A] disabled:opacity-90'
                          : 'bg-[#FEF6E7] text-[#9A5B13] ring-1 ring-[#F3D299] hover:bg-[#FCECC8] disabled:opacity-80'
                      }`}
                    >
                      {item.label} ({item.maxScore}分)
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {allLessonZones.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-[#F2F2F7]/70 p-6 text-center">
            <p className="mb-1.5 text-xs font-bold text-[#383B38]">尚未建立任何答題區</p>
            <p className="text-xs leading-relaxed text-slate-500">
              點擊「🔲 框選新題目」後，直接在紙張上拖曳框選即可設定 Q1、Q2、滿分與評分準則。
            </p>
          </div>
        ) : (
          <>
            {/* 全功課所有已框題目一覽：預設按排版先後，支援手動拖曳或左右微調改變順序 */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-bold text-slate-400">
                  全功課已框題目（點擊跳頁對準 · 可拖曳排序）：
                </p>
                {onResetZonesToLayoutOrder && allLessonZones.length > 1 && (
                  <button
                    type="button"
                    onClick={onResetZonesToLayoutOrder}
                    title="依文件、頁碼、由上至下排版重新排序"
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#F6F2EA] px-1.5 py-0.5 text-[10px] font-bold text-[#6E6259] ring-1 ring-[#E7DFD1] transition hover:bg-[#EFE7DA] hover:text-[#1C1917]"
                  >
                    <ArrowUpDown className="h-2.5 w-2.5" />
                    按排版重排
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {allLessonZones.map((zone, idx) => {
                  const active = selectedZone?.id === zone.id;
                  const hasScheme = Boolean(zone.markingScheme?.text?.trim());
                  const pageTag = zonePageLabelMap?.get(zone.id);
                  const isDragOver = dragOverZoneId === zone.id && draggingZoneId !== zone.id;
                  return (
                    <div
                      key={zone.id}
                      draggable={Boolean(onReorderZones)}
                      onDragStart={(e) => {
                        setDraggingZoneId(zone.id);
                        e.dataTransfer.effectAllowed = 'move';
                        e.dataTransfer.setData('text/plain', zone.id);
                      }}
                      onDragOver={(e) => {
                        if (!onReorderZones) return;
                        e.preventDefault();
                        e.dataTransfer.dropEffect = 'move';
                        if (dragOverZoneId !== zone.id) setDragOverZoneId(zone.id);
                      }}
                      onDragLeave={() => {
                        if (dragOverZoneId === zone.id) setDragOverZoneId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        const fromId = draggingZoneId || e.dataTransfer.getData('text/plain');
                        setDraggingZoneId(null);
                        setDragOverZoneId(null);
                        if (fromId) moveZoneOrder(fromId, zone.id);
                      }}
                      onDragEnd={() => {
                        setDraggingZoneId(null);
                        setDragOverZoneId(null);
                      }}
                      className={`inline-flex items-center rounded-xl transition ${
                        isDragOver ? 'ring-2 ring-[#CE8461] ring-offset-1' : ''
                      } ${draggingZoneId === zone.id ? 'opacity-50' : ''}`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelectZone(zone.id)}
                        className={`inline-flex items-center gap-1 rounded-xl px-2 py-1.5 text-xs font-bold transition ${
                          active
                            ? 'bg-[#666B70] text-white shadow-xs'
                            : 'bg-[#F2F2F7] text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {onReorderZones && (
                          <GripVertical className="h-3 w-3 shrink-0 cursor-grab opacity-55" />
                        )}
                        <span>{zone.label}</span>
                        <span className="opacity-75">({zone.maxScore}分)</span>
                        {pageTag && (
                          <span
                            className={`rounded px-1 py-0 text-[10px] font-semibold ${
                              active ? 'bg-white/20 text-white' : 'bg-white text-slate-500'
                            }`}
                          >
                            {pageTag}
                          </span>
                        )}
                        {hasScheme && (
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-[#F3D299]' : 'bg-[#9A5B13]'}`}
                          />
                        )}
                      </button>
                      {active && onReorderZones && allLessonZones.length > 1 && (
                        <span className="ml-0.5 inline-flex items-center gap-0.5">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => nudgeZoneOrder(zone.id, -1)}
                            title="向前移一位"
                            className="rounded-md bg-slate-100 p-1 text-slate-600 transition hover:bg-slate-200 disabled:opacity-30"
                          >
                            <ArrowLeft className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === allLessonZones.length - 1}
                            onClick={() => nudgeZoneOrder(zone.id, 1)}
                            title="向後移一位"
                            className="rounded-md bg-slate-100 p-1 text-slate-600 transition hover:bg-slate-200 disabled:opacity-30"
                          >
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {selectedZone && (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-[#F8F9FB] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#383B38]">
                    編輯答題區：{selectedZone.label}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleSchemePreview(selectedZone.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                        viewingSchemeZoneId === selectedZone.id
                          ? 'bg-[#B55647] text-white'
                          : 'bg-[#FEF6E7] text-[#9A5B13] hover:bg-[#FCECC8]'
                      }`}
                    >
                      <ClipboardList className="h-3 w-3" />
                      預覽浮動卡
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteZone(selectedZone.id)}
                      title="刪除此答題區（支援 Undo）"
                      className="rounded-lg p-1 text-slate-400 transition hover:bg-[#FDECE9] hover:text-[#B55647]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* 從準則庫隨時下拉改號／重新人手配對 */}
                {schemeBank.length > 0 && (
                  <div className="rounded-xl border border-[#E5DEC9] bg-[#FCF9F1] p-2.5">
                    <label className="mb-1 flex items-center gap-1 text-[11px] font-bold text-[#9A5B13]">
                      <Link2 className="h-3 w-3" />
                      從評分準則庫改配題號
                    </label>
                    <select
                      value={
                        schemeBank.find(
                          (item) =>
                            normalizeZoneLabelKey(item.label) ===
                            normalizeZoneLabelKey(selectedZone.label),
                        )?.id ?? ''
                      }
                      onChange={(e) => {
                        const hit = schemeBank.find((item) => item.id === e.target.value);
                        if (hit) onAssignBankItemToZone(selectedZone.id, hit);
                      }}
                      className="w-full rounded-lg border border-[#E5DEC9] bg-white px-2.5 py-1.5 text-xs font-bold text-[#383B38] outline-none focus:border-[#383B38]"
                    >
                      <option value="">-- 選擇準則庫題目重新配對 --</option>
                      {schemeBank.map((item) => {
                        const isPaired = pairing.pairedItemIds.has(item.id);
                        return (
                          <option key={item.id} value={item.id}>
                            {item.label}（{item.maxScore}分）{isPaired ? ' · 已配對' : ' · 待配對'}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">題號</label>
                    <input
                      type="text"
                      value={selectedZone.label}
                      onChange={(e) => onUpdateZone(selectedZone.id, { label: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-[#1C2430] outline-none focus:border-[#383B38]"
                    />
                    {allLessonZones.some(
                      (z) =>
                        z.id !== selectedZone.id &&
                        normalizeZoneLabelKey(z.label) ===
                          normalizeZoneLabelKey(selectedZone.label),
                    ) && (
                      <p className="mt-1 text-[10px] font-bold text-[#B55647]">
                        ⚠️ 全功課已有同名題號，請改用不同編號
                      </p>
                    )}
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">滿分</label>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={selectedZone.maxScore}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        onUpdateZone(selectedZone.id, {
                          maxScore: Number.isFinite(val) && val >= 0 ? val : 0,
                        });
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-[#1C2430] outline-none focus:border-[#383B38]"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-slate-600">
                      評分準則
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setShowMdPatch((v) => !v);
                        setMdPatchDraft('');
                      }}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold transition ${
                        showMdPatch
                          ? 'bg-[#9A5B13] text-white'
                          : 'bg-[#FEF6E7] text-[#9A5B13] ring-1 ring-[#F3D299] hover:bg-[#FCECC8]'
                      }`}
                    >
                      <Wand2 className="h-3 w-3" />
                      {showMdPatch ? '收起' : '貼上 Markdown 局部更新'}
                    </button>
                  </div>

                  {showMdPatch && (
                    <div className="mb-2 space-y-1.5 rounded-xl border border-[#F3D299] bg-[#FCF9F1] p-2.5">
                      <textarea
                        rows={4}
                        autoFocus
                        value={mdPatchDraft}
                        onChange={(e) => setMdPatchDraft(e.target.value)}
                        placeholder={`直接貼上 AI 重寫的 ${selectedZone.label} Markdown（含表格／滿分／參考答案）...`}
                        className="w-full rounded-lg border border-[#E5DEC9] bg-white p-2 font-mono text-[11px] text-[#1C2430] outline-none focus:border-[#383B38]"
                      />
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => setShowMdPatch(false)}
                          className="rounded-lg bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          disabled={!mdPatchDraft.trim()}
                          onClick={() => handleApplyMdPatch(selectedZone)}
                          className="rounded-lg bg-[#9A5B13] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#7D490E] disabled:opacity-40"
                        >
                          套用更新 {selectedZone.label}
                        </button>
                      </div>
                    </div>
                  )}

                  <RichSchemeEditor
                    key={`scheme_${selectedZone.id}`}
                    label={`${selectedZone.label} 評分準則`}
                    value={selectedZone.markingScheme?.text ?? ''}
                    onChange={(html) => handleSchemeTextChange(selectedZone, html)}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    老師參考答案（選填，留空不顯示）
                  </label>
                  <RichSchemeEditor
                    key={`ans_${selectedZone.id}`}
                    label={`${selectedZone.label} 老師參考答案`}
                    value={selectedZone.markingScheme?.modelAnswer ?? ''}
                    placeholder="留空即可"
                    onChange={(html) => handleModelAnswerChange(selectedZone, html)}
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                    評分參考圖連結（選填）
                  </label>
                  <input
                    type="url"
                    value={selectedZone.markingScheme?.referenceImageUrl ?? ''}
                    onChange={(e) => handleRefImageChange(selectedZone, e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#383B38]"
                  />
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
