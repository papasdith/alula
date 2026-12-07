import { ClipboardList, Sparkles, SquareDashed, Trash2, X } from 'lucide-react';
import type { AnswerZone } from '@/core';

export interface ZoneSchemePanelProps {
  pageZones: AnswerZone[];
  allLessonZonesCount: number;
  selectedZoneId: string | null;
  viewingSchemeZoneId: string | null;
  onSelectZone: (zoneId: string) => void;
  onToggleSchemePreview: (zoneId: string) => void;
  onStartDrawZone: () => void;
  onOpenBatchJson: () => void;
  onUpdateZone: (
    zoneId: string,
    patch: Partial<Pick<AnswerZone, 'label' | 'maxScore' | 'markingScheme'>>,
  ) => void;
  onDeleteZone: (zoneId: string) => void;
  onClose: () => void;
}

export function ZoneSchemePanel({
  pageZones,
  allLessonZonesCount,
  selectedZoneId,
  viewingSchemeZoneId,
  onSelectZone,
  onToggleSchemePreview,
  onStartDrawZone,
  onOpenBatchJson,
  onUpdateZone,
  onDeleteZone,
  onClose,
}: ZoneSchemePanelProps) {
  const selectedZone =
    pageZones.find((z) => z.id === selectedZoneId) ?? pageZones[0] ?? null;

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
          <h2 className="text-sm font-bold text-[#1E3A5F]">本頁答題區與評分準則</h2>
          <p className="text-[11px] text-slate-500">
            本頁 {pageZones.length} 題 · 全功課 {allLessonZonesCount} 題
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

      <div className="flex items-center gap-2 border-b border-slate-100 bg-[#F2F2F7]/60 px-4 py-2.5">
        <button
          type="button"
          onClick={onStartDrawZone}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#1E3A5F] px-3 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#162C49]"
        >
          <SquareDashed className="h-3.5 w-3.5" />
          框選新題目
        </button>
        <button
          type="button"
          onClick={onOpenBatchJson}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[#F3D299] bg-[#FEF6E7] px-3 py-2 text-xs font-bold text-[#9A5B13] transition hover:bg-[#FCECC8]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          批次 JSON
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {pageZones.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-[#F2F2F7]/70 p-6 text-center">
            <p className="mb-1.5 text-xs font-bold text-[#1E3A5F]">此頁尚未建立答題區</p>
            <p className="text-xs leading-relaxed text-slate-500">
              點擊「🔲 框選答題區」後，直接在紙張上拖曳框選即可設定 Q1、Q2、滿分與評分準則。
            </p>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-1.5">
              {pageZones.map((zone) => {
                const active = selectedZone?.id === zone.id;
                const hasScheme = Boolean(zone.markingScheme?.text?.trim());
                return (
                  <button
                    key={zone.id}
                    type="button"
                    onClick={() => onSelectZone(zone.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-[#1E3A5F] text-white shadow-xs'
                        : 'bg-[#F2F2F7] text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span>{zone.label}</span>
                    <span className="opacity-75">({zone.maxScore}分)</span>
                    {hasScheme && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-[#F3D299]' : 'bg-[#9A5B13]'}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {selectedZone && (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-[#F8F9FB] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-[#1E3A5F]">
                    編輯答題區：{selectedZone.label}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onToggleSchemePreview(selectedZone.id)}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                        viewingSchemeZoneId === selectedZone.id
                          ? 'bg-[#D9381E] text-white'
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
                      className="rounded-lg p-1 text-slate-400 transition hover:bg-[#FDECE9] hover:text-[#D9381E]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">題號</label>
                    <input
                      type="text"
                      value={selectedZone.label}
                      onChange={(e) => onUpdateZone(selectedZone.id, { label: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-[#1C2430] outline-none focus:border-[#1E3A5F]"
                    />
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
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-[#1C2430] outline-none focus:border-[#1E3A5F]"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Marking Scheme（支援 Markdown 與 DSE 給分表格）
                  </label>
                  <textarea
                    rows={6}
                    value={selectedZone.markingScheme?.text ?? ''}
                    onChange={(e) => handleSchemeTextChange(selectedZone, e.target.value)}
                    placeholder="可直接貼上 Markdown 表格，如：&#10;| 得分 | 評分準則 |&#10;| --- | --- |&#10;| 4分 | 準確分析... |"
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 font-mono text-xs leading-relaxed text-[#1C2430] outline-none focus:border-[#1E3A5F]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    老師參考答案（選填，供 AirPlay 全螢幕切換講解）
                  </label>
                  <textarea
                    rows={3}
                    value={selectedZone.markingScheme?.modelAnswer ?? ''}
                    onChange={(e) => handleModelAnswerChange(selectedZone, e.target.value)}
                    placeholder="輸入參考答案（支援 Markdown 粗體與項目符號）..."
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs leading-relaxed text-[#1C2430] outline-none focus:border-[#1E3A5F]"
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
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-[#1E3A5F]"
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
