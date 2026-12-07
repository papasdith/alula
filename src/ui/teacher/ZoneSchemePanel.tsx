import { ClipboardList, Sparkles, SquareDashed, Trash2, X } from 'lucide-react';
import type { AnswerZone } from '@/core';
import {
  deleteAnswerZoneWithHistory,
  updateAnswerZoneDetails,
} from '@/features/masterWorkspaceFlow';
import { useTeacherStore } from '@/store/useTeacherStore';
import { useToolStore } from '@/store/useToolStore';

interface ZoneSchemePanelProps {
  pageZones: AnswerZone[];
  allLessonZonesCount: number;
  onClose: () => void;
}

export function ZoneSchemePanel({
  pageZones,
  allLessonZonesCount,
  onClose,
}: ZoneSchemePanelProps) {
  const selectedZoneId = useTeacherStore((s) => s.selectedZoneId);
  const setSelectedZoneId = useTeacherStore((s) => s.setSelectedZoneId);
  const viewingSchemeZoneId = useTeacherStore((s) => s.viewingSchemeZoneId);
  const setViewingSchemeZoneId = useTeacherStore((s) => s.setViewingSchemeZoneId);
  const setBatchSchemeModalOpen = useTeacherStore((s) => s.setBatchSchemeModalOpen);
  const setTool = useToolStore((s) => s.setTool);

  const selectedZone =
    pageZones.find((z) => z.id === selectedZoneId) ?? pageZones[0] ?? null;

  const handleSchemeTextChange = (zone: AnswerZone, text: string) => {
    const refUrl = zone.markingScheme?.referenceImageUrl ?? null;
    const isEmpty = text.trim() === '' && !refUrl;
    void updateAnswerZoneDetails(zone.id, {
      markingScheme: isEmpty ? null : { text, referenceImageUrl: refUrl },
    });
  };

  const handleRefImageChange = (zone: AnswerZone, url: string) => {
    const text = zone.markingScheme?.text ?? '';
    const trimmed = url.trim();
    const isEmpty = text.trim() === '' && trimmed === '';
    void updateAnswerZoneDetails(zone.id, {
      markingScheme: isEmpty ? null : { text, referenceImageUrl: trimmed || null },
    });
  };

  return (
    <aside className="flex h-full w-full flex-col border-l border-slate-200 bg-white lg:w-88 lg:shrink-0">
      <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900">
            本頁答題區與評分準則
          </h2>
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

      <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2.5">
        <button
          type="button"
          onClick={() => setTool('zone')}
          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-2xs transition hover:bg-indigo-700"
        >
          <SquareDashed className="h-3.5 w-3.5" />
          框選新題目
        </button>
        <button
          type="button"
          onClick={() => setBatchSchemeModalOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
        >
          <Sparkles className="h-3.5 w-3.5" />
          批次貼上 JSON
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {pageZones.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 p-6 text-center">
            <p className="mb-1.5 text-xs font-bold text-slate-700">
              此頁尚未建立答題區
            </p>
            <p className="text-xs leading-relaxed text-slate-500">
              請點擊底部工具列「🔲 框選答題區」，直接在左側工作紙拖曳畫框即可設定 Q1、Q2、滿分與 Marking Scheme。
            </p>
          </div>
        ) : (
          <>
            {/* 題號快速切換膠囊 */}
            <div className="flex flex-wrap gap-1.5">
              {pageZones.map((zone) => {
                const active = selectedZone?.id === zone.id;
                const hasScheme = Boolean(zone.markingScheme?.text?.trim());
                return (
                  <button
                    key={zone.id}
                    type="button"
                    onClick={() => setSelectedZoneId(zone.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                      active
                        ? 'bg-indigo-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    <span>{zone.label}</span>
                    <span className="opacity-75">({zone.maxScore}分)</span>
                    {hasScheme && (
                      <span
                        title="已填寫 Marking Scheme"
                        className={`h-1.5 w-1.5 rounded-full ${active ? 'bg-amber-300' : 'bg-amber-500'}`}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            {selectedZone && (
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-indigo-700">
                    編輯答題區：{selectedZone.label}
                  </span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setViewingSchemeZoneId(
                          viewingSchemeZoneId === selectedZone.id ? null : selectedZone.id,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-amber-100 px-2 py-1 text-[11px] font-bold text-amber-900 transition hover:bg-amber-200"
                    >
                      <ClipboardList className="h-3 w-3" />
                      預覽浮動卡
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteAnswerZoneWithHistory(selectedZone.id)}
                      title="刪除此答題區（支援 Undo）"
                      className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                      題號名稱
                    </label>
                    <input
                      type="text"
                      value={selectedZone.label}
                      onChange={(e) =>
                        void updateAnswerZoneDetails(selectedZone.id, { label: e.target.value })
                      }
                      placeholder="例如：Q1"
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-semibold text-slate-500">
                      該題滿分
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={0.5}
                      value={selectedZone.maxScore}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        void updateAnswerZoneDetails(selectedZone.id, {
                          maxScore: Number.isFinite(val) && val >= 0 ? val : 0,
                        });
                      }}
                      className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-sm font-bold text-slate-900 outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                    Marking Scheme（評分準則，選填）
                  </label>
                  <textarea
                    rows={6}
                    value={selectedZone.markingScheme?.text ?? ''}
                    onChange={(e) => handleSchemeTextChange(selectedZone, e.target.value)}
                    placeholder="輸入或貼上 DSE 評分要點、給分關鍵詞、扣分備註...&#10;上堂講解或批改時，點題號旁「📋 評分準則」即可一鍵彈出對照。"
                    className="w-full rounded-xl border border-slate-300 bg-white p-3 text-xs leading-relaxed text-slate-800 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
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
                    placeholder="https://...（留空則僅顯示文字）"
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-500"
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
