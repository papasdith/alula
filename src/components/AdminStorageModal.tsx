import { useEffect, useState } from 'react';
import {
  Check,
  Cloud,
  Eye,
  EyeOff,
  HardDrive,
  Loader2,
  Lock,
  Shield,
  X,
} from 'lucide-react';
import {
  loadAdminStorageConfig,
  normalizeAppsScriptUrl,
  pullAdminStorageConfigFromCloud,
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
 * - 連點左上角 Alula 字樣 5 下或按 Cmd/Ctrl + Shift + 9 進入
 * - 設定自動跟隨老師登入帳號雲端同步（Mac ↔ iPad ↔ 學校電腦，換機免重貼 `/exec`）
 * - 支援自訂開門密碼鎖與 `/exec` 網址預設遮罩，防止課堂投屏或借機時外洩
 */
export function AdminStorageModal({ summaries, onClose }: AdminStorageModalProps) {
  const [config, setConfig] = useState<AdminStorageConfig>(() => loadAdminStorageConfig());
  const [unlocked, setUnlocked] = useState<boolean>(() => !loadAdminStorageConfig().passcode);
  const [unlockInput, setUnlockInput] = useState('');
  const [unlockError, setUnlockError] = useState(false);

  const [showScriptUrl, setShowScriptUrl] = useState(false);
  const [passcodeDraft, setPasscodeDraft] = useState<string>(() => loadAdminStorageConfig().passcode ?? '');
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [testMsg, setTestMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);

  // 開啟時順手向帳號雲端拉取最新設定，確保跨裝置同步
  useEffect(() => {
    void pullAdminStorageConfigFromCloud().then((fresh) => {
      setConfig(fresh);
      setPasscodeDraft(fresh.passcode ?? '');
      if (fresh.passcode && !unlocked) {
        setUnlocked(false);
      }
    });
  }, []);

  const handleSave = (next: AdminStorageConfig) => {
    setConfig(next);
    saveAdminStorageConfig(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleTryUnlock = (e: React.FormEvent) => {
    e.preventDefault();
    if (unlockInput === (config.passcode ?? '')) {
      setUnlocked(true);
      setUnlockError(false);
    } else {
      setUnlockError(true);
    }
  };

  const handleTestDriveUrl = async () => {
    const rawUrl = config.schoolDriveScriptUrl.trim();
    if (!rawUrl) {
      setTestState('fail');
      setTestMsg('請先貼上 Google Apps Script 網頁應用程式網址（/exec）');
      return;
    }
    const normalized = normalizeAppsScriptUrl(rawUrl);
    if (normalized !== rawUrl) {
      handleSave({ ...config, schoolDriveScriptUrl: normalized });
    }
    setTestState('testing');
    setTestMsg('');
    try {
      const resp = await fetch(normalized, {
        method: 'GET',
        redirect: 'follow',
        credentials: 'omit',
      });
      const data = (await resp.json()) as { ok?: boolean; service?: string };
      if (data.ok) {
        setTestState('ok');
        setTestMsg(`✓ 連線成功（${data.service || 'Alula Drive Archive'}）`);
      } else {
        setTestState('fail');
        setTestMsg('網址可存取但回傳格式不正確，請確認已部署最新腳本');
      }
    } catch {
      setTestState('fail');
      setTestMsg(
        '瀏覽器未能跨網域讀取回應；可按右邊「新分頁檢查」確認見到 {"ok":true}，並確認 Apps Script 部署已設為「所有人（Anyone）」。',
      );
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
                自動跟隨你的登入帳號跨裝置同步（Mac ↔ iPad），毋須重複貼上設定
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {savedNotice && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#EDF3EF] px-2.5 py-0.5 text-[11px] font-medium text-[#3F5F4B]">
                <Check className="h-3 w-3" />
                已同步至帳號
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

        {/* 若已設定開門密碼且尚未解鎖：先顯示密碼門檻 */}
        {!unlocked ? (
          <form onSubmit={handleTryUnlock} className="space-y-4 p-6">
            <div className="mx-auto max-w-sm rounded-2xl border border-[#E6E5DF] bg-white p-5 text-center shadow-xs">
              <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EBF2F7] text-[#355570]">
                <Lock className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-medium text-[#1C1917]">請輸入 9¾ 月台開門密碼</h3>
              <p className="mt-1 text-[11px] text-[#6E6259]">
                已啟用密碼保護，防止課堂投屏或借用裝置時外洩設定。
              </p>
              <input
                type="password"
                autoFocus
                value={unlockInput}
                onChange={(e) => {
                  setUnlockInput(e.target.value);
                  setUnlockError(false);
                }}
                placeholder="輸入密碼…"
                className="mt-3 w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 text-center text-sm tracking-widest text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
              />
              {unlockError && (
                <p className="mt-1.5 text-[11px] text-[#B55647]">密碼不正確，請重試。</p>
              )}
              <button
                type="submit"
                className="mt-3 w-full rounded-xl bg-[#537B9C] py-2 text-xs font-medium text-white transition hover:bg-[#456987]"
              >
                解鎖進入
              </button>
            </div>
          </form>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto p-5">
            {/* 1. 私人 Google Drive Apps Script 網址（預設遮罩保護） */}
            <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-medium text-[#1C1917]">
                  <HardDrive className="h-4 w-4 text-[#537B9C]" />
                  <span>私人 Google Drive 歸檔腳本網址（Apps Script `/exec`）</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowScriptUrl((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] text-[#5C605C] hover:bg-[#F4F3EF]"
                >
                  {showScriptUrl ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                  <span>{showScriptUrl ? '隱藏網址' : '顯示網址'}</span>
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type={showScriptUrl ? 'url' : 'password'}
                  value={config.schoolDriveScriptUrl}
                  onChange={(e) => {
                    setTestState('idle');
                    setTestMsg('');
                    handleSave({ ...config, schoolDriveScriptUrl: e.target.value });
                  }}
                  placeholder="https://script.google.com/macros/s/.../exec"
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
                {config.schoolDriveScriptUrl.trim() && (
                  <a
                    href={normalizeAppsScriptUrl(config.schoolDriveScriptUrl)}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center rounded-xl border border-[#DCDCD5] bg-white px-2.5 py-2 text-xs font-medium text-[#4A4D4A] hover:bg-[#F4F3EF]"
                  >
                    新分頁檢查
                  </a>
                )}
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
                已預設隱藏明文並自動綁定你的老師帳號雲端同步；免費 15GB 夠放 12,000+ 段 5 分鐘錄音，校內外與免登入查簿皆可播放。
              </p>
            </div>

            {/* 2. 全站預設儲存目標 */}
            <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
              <div className="mb-2 flex items-center gap-1.5 text-xs font-medium text-[#1C1917]">
                <Cloud className="h-4 w-4 text-[#537B9C]" />
                <span>預設語音儲存位置</span>
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {(
                  [
                    {
                      id: 'supabase',
                      title: 'Supabase 雲端',
                      desc: '直接存於 Supabase Storage（1GB 免費額度）',
                    },
                    {
                      id: 'google_drive',
                      title: '私人 Google Drive（Apps Script）',
                      desc: '免費 15GB 空間，不佔 Supabase 1GB Storage，免登入可播',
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
                <span className="text-[11px] text-[#8C7A6B]">可按功課個別指定儲存位置</span>
              </div>
              {summaries.length === 0 ? (
                <div className="py-6 text-center text-xs text-[#8C7A6B]">暫未有功課紀錄。</div>
              ) : (
                <div className="max-h-48 divide-y divide-[#F0EFEA] overflow-y-auto rounded-xl border border-[#EFEFEA]">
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
                            跟隨預設（{config.defaultProvider === 'google_drive' ? '私人 Google Drive' : 'Supabase'}）
                          </option>
                          <option value="supabase">Supabase 雲端</option>
                          <option value="google_drive">私人 Google Drive（15GB）</option>
                        </select>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 4. 9¾ 月台開門密碼鎖 */}
            <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
              <div className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-[#1C1917]">
                <Lock className="h-4 w-4 text-[#537B9C]" />
                <span>9¾ 月台開門密碼鎖（選填）</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="password"
                  value={passcodeDraft}
                  onChange={(e) => setPasscodeDraft(e.target.value)}
                  placeholder={config.passcode ? '已設定密碼（留空儲存可取消）' : '輸入自訂密碼（如 4 位數字）'}
                  className="min-w-0 flex-1 rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 text-xs text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
                />
                <button
                  type="button"
                  onClick={() => handleSave({ ...config, passcode: passcodeDraft.trim() })}
                  className="rounded-xl border border-[#C2D4E3] bg-[#EBF2F7] px-3 py-2 text-xs font-medium text-[#355570] transition hover:bg-[#DFEAF2]"
                >
                  {passcodeDraft.trim() ? '儲存密碼鎖' : '取消密碼鎖'}
                </button>
              </div>
              <p className="mt-1.5 text-[11px] text-[#8C7A6B]">
                設定後，下次連點 Alula 5 下需輸入密碼才可進入（亦會隨帳號同步至你的所有裝置）。
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
