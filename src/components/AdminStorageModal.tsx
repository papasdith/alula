import { useState } from 'react';
import { Check, Cloud, HardDrive, Loader2, Shield, X } from 'lucide-react';
import {
  loadAdminStorageConfig,
  saveAdminStorageConfig,
  type AdminStorageConfig,
  type LessonSummary,
  type StorageProviderKind,
} from '@/core';

export interface AdminStorageModalProps {
  summaries: LessonSummary[];
  onClose: () => void;
}

/**
 * 🚉 9¾ 月台 — 管理員進階儲存路由模式：
 * - 連點左上角 Alula 雀仔 Logo 5 下或按 Cmd/Ctrl + Shift + 9 進入
 * - 可設定學校 Google Drive Apps Script 網址，並逐份功課指定使用 Supabase（校外補習通用）或學校 Google Drive（無限空間）
 */
export function AdminStorageModal({ summaries, onClose }: AdminStorageModalProps) {
  const [config, setConfig] = useState<AdminStorageConfig>(() => loadAdminStorageConfig());
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [testMsg, setTestMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSave = (next: AdminStorageConfig) => {
    setConfig(next);
    saveAdminStorageConfig(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleTestDriveUrl = async () => {
    const url = config.schoolDriveScriptUrl.trim();
    if (!url) {
      setTestState('fail');
      setTestMsg('請先貼上 Google Apps Script 網頁應用程式網址（/exec）');
      return;
    }
    setTestState('testing');
    setTestMsg('');
    try {
      const resp = await fetch(url);
      const data = (await resp.json()) as { ok?: boolean; service?: string };
      if (data.ok) {
        setTestState('ok');
        setTestMsg(`連線成功（${data.service || 'Alula Drive Archive'}）`);
      } else {
        setTestState('fail');
        setTestMsg('網址可存取但回傳格式不正確，請確認已部署最新腳本');
      }
    } catch {
      setTestState('fail');
      setTestMsg('未能直接連線：若屬學校網域限定腳本，請確保本瀏覽器已登入學校 Google 帳號');
    }
  };

  const setLessonOverride = (lessonId: string, value: 'default' | StorageProviderKind) => {
    const nextOverrides = { ...config.lessonOverrides };
    if (value === 'default') delete nextOverrides[lessonId];
    else nextOverrides[lessonId] = value;
    handleSave({ ...config, lessonOverrides: nextOverrides });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E6E5DF] bg-[#F4F3EF] shadow-2xl"
      >
        {/* 頂部 9¾ 月台標題列 */}
        <div className="flex items-center justify-between border-b border-[#E6E5DF] bg-white px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#FAF0EE] text-[#B55647]">
              <Shield className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-medium text-[#1C1917]">
                🚉 9¾ 月台 · 管理員儲存路由模式
              </h2>
              <p className="text-[11px] text-[#6E6259]">
                自由分配每份功課嘅錄音與檔案存於 Supabase（補習／校外通用）或學校 Google Drive（無限容量）
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {savedNotice && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EDF3EF] px-2.5 py-0.5 text-[11px] font-medium text-[#3F5F4B]">
                <Check className="h-3 w-3" />
                已儲存
              </span>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-[#6E6259] hover:bg-[#F4F3EF]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {/* 1. 學校 Google Drive Apps Script 網址 */}
          <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
            <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#1C1917]">
              <HardDrive className="h-4 w-4 text-[#537B9C]" />
              <span>學校 Google Drive 歸檔腳本網址（Apps Script Web App `/exec`）</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="url"
                value={config.schoolDriveScriptUrl}
                onChange={(e) =>
                  handleSave({ ...config, schoolDriveScriptUrl: e.target.value })
                }
                placeholder="https://script.google.com/a/macros/.../exec"
                className="min-w-0 flex-1 rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 font-mono text-xs text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
              />
              <button
                type="button"
                disabled={testState === 'testing'}
                onClick={() => void handleTestDriveUrl()}
                className="inline-flex items-center gap-1 rounded-xl border border-[#C2D4E3] bg-[#EBF2F7] px-3 py-2 text-xs font-medium text-[#355570] transition hover:bg-[#DFEAF2] disabled:opacity-50"
              >
                {testState === 'testing' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                測試連線
              </button>
            </div>
            {testMsg && (
              <p
                className={`mt-1.5 text-[11px] ${
                  testState === 'ok' ? 'text-[#3F5F4B]' : 'text-[#B55647]'
                }`}
              >
                {testMsg}
              </p>
            )}
            <p className="mt-2 text-[11px] text-[#8C7A6B]">
              提示：若補習學生使用私人 Gmail，學校網域 Google Drive 連結對方可能無法開啟，請為補習功課選擇「Supabase」。
            </p>
          </div>

          {/* 2. 全站預設儲存目標 */}
          <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
            <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#1C1917]">
              <Cloud className="h-4 w-4 text-[#537B9C]" />
              <span>預設語音／檔案儲存位置</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  {
                    id: 'supabase',
                    title: 'Supabase 雲端（預設）',
                    desc: '校內外通用，私人補習學生亦可暢順播放',
                  },
                  {
                    id: 'google_drive',
                    title: '學校 Google Drive（Apps Script）',
                    desc: '學校無限空間，不佔 Supabase 1GB Storage',
                  },
                ] as const
              ).map((opt) => {
                const active = config.defaultProvider === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleSave({ ...config, defaultProvider: opt.id })}
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-[#537B9C] bg-[#F4F8FB]'
                        : 'border-[#E6E5DF] bg-white hover:bg-[#FAF9F6]'
                    }`}
                  >
                    <div className="text-xs font-medium text-[#1C1917]">{opt.title}</div>
                    <div className="mt-0.5 text-[11px] text-[#6E6259]">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. 逐份功課獨立指定儲存位置 */}
          <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
            <div className="mb-2.5 flex items-center justify-between">
              <span className="text-xs font-medium text-[#1C1917]">
                個別功課儲存路由（共 {summaries.length} 份）
              </span>
              <span className="text-[11px] text-[#8C7A6B]">可獨立把補習功課鎖定喺 Supabase</span>
            </div>
            {summaries.length === 0 ? (
              <div className="py-6 text-center text-xs text-[#8C7A6B]">暫未有功課紀錄。</div>
            ) : (
              <div className="max-h-56 divide-y divide-[#F0EFEA] overflow-y-auto rounded-xl border border-[#EFEFEA]">
                {summaries.map((s) => {
                  const currentVal = config.lessonOverrides[s.lesson.id] ?? 'default';
                  return (
                    <div
                      key={s.lesson.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[#1C1917]">{s.lesson.title}</div>
                        <div className="font-mono text-[10px] text-[#8C7A6B]">
                          {s.lesson.workCode} · {s.lesson.mode === 'batch' ? 'Batch' : 'Live'}
                        </div>
                      </div>
                      <select
                        aria-label={`${s.lesson.title} 儲存位置`}
                        value={currentVal}
                        onChange={(e) =>
                          setLessonOverride(
                            s.lesson.id,
                            e.target.value as 'default' | StorageProviderKind,
                          )
                        }
                        className="rounded-lg border border-[#DCDCD5] bg-[#FAF9F6] px-2.5 py-1 text-xs text-[#2F3330] outline-none focus:border-[#537B9C]"
                      >
                        <option value="default">
                          跟隨預設（{config.defaultProvider === 'google_drive' ? '學校 Drive' : 'Supabase'}）
                        </option>
                        <option value="supabase">Supabase（補習／校外通用）</option>
                        <option value="google_drive">學校 Google Drive（無限空間）</option>
                      </select>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
