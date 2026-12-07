import { useMemo, useState } from 'react';
import { Sparkles, X, CheckCircle2, AlertTriangle } from 'lucide-react';
import {
  parseMarkingSchemeBatchJson,
  previewMarkingSchemeMatches,
  type AnswerZone,
} from '@/core';
import { applyBatchMarkingSchemes } from '@/features/masterWorkspaceFlow';

interface BatchMarkingSchemeModalProps {
  zones: AnswerZone[];
  onClose: () => void;
}

const SAMPLE_JSON = `{
  "Q1": {
    "maxScore": 4,
    "text": "1. 準確指出動詞『攀』、『縮』、『微傾』（2分）。\\n2. 說明動作描寫如何突顯父愛與艱辛（2分）。"
  },
  "Q2": "1. 愧疚自責（2分）；2. 體會父愛感動（2分）；3. 心酸擔憂（2分）。"
}`;

export function BatchMarkingSchemeModal({ zones, onClose }: BatchMarkingSchemeModalProps) {
  const [rawJson, setRawJson] = useState('');
  const [applying, setApplying] = useState(false);

  const parsed = useMemo(() => {
    if (!rawJson.trim()) return null;
    return parseMarkingSchemeBatchJson(rawJson);
  }, [rawJson]);

  const preview = useMemo(() => {
    if (!parsed || !parsed.ok) return null;
    return previewMarkingSchemeMatches(zones, parsed.entries);
  }, [parsed, zones]);

  const handleApply = async () => {
    if (!parsed?.ok || !preview || preview.matched.length === 0) return;
    setApplying(true);
    try {
      await applyBatchMarkingSchemes(parsed.entries);
      onClose();
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-xs">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <Sparkles className="h-5 w-5 text-amber-500" />
            <div>
              <h2 className="text-base font-bold text-slate-900">
                批次貼上 Marking Scheme（JSON 自動配對）
              </h2>
              <p className="text-xs text-slate-500">
                由外部 AI 整理好各題評分準則後一次貼上，系統自動按題號（Q1, Q2...）配對寫入
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-6">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-slate-600">
              貼上 JSON 內容（支援 <code className="rounded bg-slate-100 px-1">{'{"Q1": "..."}'}</code> 或包含 <code className="rounded bg-slate-100 px-1">maxScore</code>）
            </span>
            <button
              type="button"
              onClick={() => setRawJson(SAMPLE_JSON)}
              className="rounded-lg bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
            >
              填入範例格式試試
            </button>
          </div>

          <textarea
            rows={8}
            value={rawJson}
            onChange={(e) => setRawJson(e.target.value)}
            placeholder={SAMPLE_JSON}
            className="w-full rounded-2xl border border-slate-300 bg-slate-50/70 p-3.5 font-mono text-xs leading-relaxed text-slate-800 outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
          />

          {parsed && !parsed.ok && (
            <div className="flex items-center gap-2 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{parsed.error}</span>
            </div>
          )}

          {preview && (
            <div className="space-y-2 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs">
              <div className="flex items-center gap-1.5 font-bold text-emerald-700">
                <CheckCircle2 className="h-4 w-4" />
                成功配對 {preview.matched.length} 個答題區：
                {preview.matched.map((m) => m.zone.label).join('、') || '（無）'}
              </div>
              {preview.unmatchedLabels.length > 0 && (
                <div className="flex items-center gap-1.5 text-amber-700">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  以下題號尚未在工作紙上框選，將略過：{preview.unmatchedLabels.join('、')}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50/70 px-6 py-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-4 py-2 text-sm font-semibold text-slate-600 transition hover:bg-slate-200/70"
          >
            取消
          </button>
          <button
            type="button"
            disabled={applying || !preview || preview.matched.length === 0}
            onClick={handleApply}
            className="rounded-xl bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700 disabled:opacity-40"
          >
            {applying
              ? '套用中...'
              : `確認套用（${preview?.matched.length ?? 0} 題）`}
          </button>
        </div>
      </div>
    </div>
  );
}
