import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckSquare,
  Cloud,
  Copy,
  Download,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  buildClassInspectPath,
  formatRosterLabel,
  loadAdminStorageConfig,
  normalizeAppsScriptUrl,
  pullAdminStorageConfigFromCloud,
  saveAdminStorageConfig,
  verifyAdminPasscode,
  type AdminStorageConfig,
  type LessonSummary,
  type RosterRegistry,
  type StorageProviderKind,
} from '@/core';
import {
  collectActiveR2KeysFromSupabase,
  deleteR2Keys,
  fetchR2StorageStats,
  formatBytesCompact,
  getSupabaseClient,
  lessonRepo,
  loadAccessWhitelists,
  saveAccessWhitelists,
  type R2StorageStats,
} from '@/core/storage';

export interface AdminStorageModalProps {
  summaries: LessonSummary[];
  rosterRegistry?: RosterRegistry;
  onRefreshSummaries?: () => Promise<void>;
  onClose: () => void;
}

type AdminTab = 'inspection' | 'whitelist' | 'storage';
type ExpiryPreset = '3d' | '7d' | '14d' | '30d' | 'never';

function generateInspectPasscode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function computeExpiryIso(preset: ExpiryPreset): string | null {
  if (preset === 'never') return null;
  const days = preset === '3d' ? 3 : preset === '7d' ? 7 : preset === '14d' ? 14 : 30;
  return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
}

function isLessonInspectActive(summary: LessonSummary): 'open' | 'expired' | 'closed' {
  const l = summary.lesson;
  if (!l.inspectEnabled || l.archived) return 'closed';
  if (l.inspectExpiresAt && new Date(l.inspectExpiresAt).getTime() <= Date.now()) {
    return 'expired';
  }
  return 'open';
}

/**
 * 🚉 9¾ 月台 — 管理員安全與進階控制台：
 * - 開門密碼由 Vercel 後端 `/api/verify-admin`（讀取伺服器 `ADMIN_PASSCODE`）驗證，前端不含明文密碼
 * - 分頁 1「查簿權限」：預設全部功課關閉查簿連結；支援按班別篩選、全選／取消全選、批量設定查簿密碼、過期日、允許下載 PDF 開關與一鍵複製交簿清單
 * - 分頁 2「儲存與連線」：私人 Google Drive Apps Script `/exec` 與個別功課儲存路由
 */
export function AdminStorageModal({
  summaries,
  rosterRegistry,
  onRefreshSummaries,
  onClose,
}: AdminStorageModalProps) {
  const [config, setConfig] = useState<AdminStorageConfig>(() => loadAdminStorageConfig());
  const [unlocked, setUnlocked] = useState<boolean>(false);
  const [unlockInput, setUnlockInput] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [securityHint, setSecurityHint] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('inspection');

  // ── 分頁 1：查簿權限批量管理狀態 ──
  const [rosterFilter, setRosterFilter] = useState<string>('all');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [batchPasscode, setBatchPasscode] = useState<string>(() => generateInspectPasscode());
  const [showBatchPasscode, setShowBatchPasscode] = useState(true);
  const [batchExpiry, setBatchExpiry] = useState<ExpiryPreset>('7d');
  const [batchAllowDownload, setBatchAllowDownload] = useState(false);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [inspectBanner, setInspectBanner] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  // ── 分頁 2：帳號白名單狀態 ──
  const [teacherWhitelistText, setTeacherWhitelistText] = useState('');
  const [studentWhitelistText, setStudentWhitelistText] = useState('');
  const [currentTeacherEmail, setCurrentTeacherEmail] = useState<string>('');
  const [whitelistLoading, setWhitelistLoading] = useState(false);
  const [whitelistSaving, setWhitelistSaving] = useState(false);
  const [whitelistBanner, setWhitelistBanner] = useState<{
    kind: 'ok' | 'err';
    text: string;
  } | null>(null);

  // ── 分頁 3：儲存與連線狀態（含 Cloudflare R2 免費額度護盾） ──
  const [showScriptUrl, setShowScriptUrl] = useState(false);
  const [testState, setTestState] = useState<'idle' | 'testing' | 'ok' | 'fail'>('idle');
  const [testMsg, setTestMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState(false);
  const [r2Stats, setR2Stats] = useState<R2StorageStats | null>(null);
  const [r2Loading, setR2Loading] = useState(false);
  const [r2Cleaning, setR2Cleaning] = useState(false);
  const [r2OrphanKeys, setR2OrphanKeys] = useState<Array<{ key: string; size: number }> | null>(null);
  const [r2Message, setR2Message] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const handleScanR2Usage = async () => {
    setR2Loading(true);
    setR2Message(null);
    try {
      const [stats, activeKeys] = await Promise.all([
        fetchR2StorageStats(),
        collectActiveR2KeysFromSupabase(),
      ]);
      setR2Stats(stats);
      if (stats.enabled) {
        const orphans = stats.objects.filter((o) => !activeKeys.has(o.key));
        setR2OrphanKeys(orphans);
        const orphanBytes = orphans.reduce((acc, o) => acc + o.size, 0);
        setR2Message({
          kind: 'ok',
          text:
            orphans.length > 0
              ? `掃描完成：發現 ${orphans.length} 個孤兒檔案（共 ${formatBytesCompact(orphanBytes)}），可一鍵清理騰出免費空間。`
              : `掃描完成：R2 檔案全部使用中，目前沒有孤兒垃圾檔！`,
        });
      } else {
        setR2OrphanKeys(null);
        setR2Message({
          kind: 'err',
          text: '尚未偵測到 Vercel R2 環境變數（設定好 R2_ACCOUNT_ID / ACCESS_KEY / SECRET / BUCKET / PUBLIC_URL 後即可即時監控）。',
        });
      }
    } catch (err) {
      setR2Message({
        kind: 'err',
        text: err instanceof Error ? err.message : '掃描 R2 用量失敗',
      });
    } finally {
      setR2Loading(false);
    }
  };

  const handlePurgeR2Orphans = async () => {
    if (!r2OrphanKeys || r2OrphanKeys.length === 0 || r2Cleaning) return;
    const orphanBytes = r2OrphanKeys.reduce((acc, o) => acc + o.size, 0);
    const ok = window.confirm(
      `確定永久清理 ${r2OrphanKeys.length} 個未被引用的 R2 孤兒檔案（釋放約 ${formatBytesCompact(orphanBytes)}）？\n\n此操作不會影響任何現存功課與學生資料。`,
    );
    if (!ok) return;
    setR2Cleaning(true);
    setR2Message(null);
    try {
      const deleted = await deleteR2Keys(r2OrphanKeys.map((o) => o.key));
      setR2Message({
        kind: 'ok',
        text: `已清理 ${deleted} 個 R2 孤兒檔案，正在重新計算空間…`,
      });
      await handleScanR2Usage();
    } catch (err) {
      setR2Message({
        kind: 'err',
        text: err instanceof Error ? err.message : '清理孤兒檔案失敗',
      });
    } finally {
      setR2Cleaning(false);
    }
  };

  useEffect(() => {
    void pullAdminStorageConfigFromCloud().then((fresh) => {
      setConfig(fresh);
    });
  }, []);

  useEffect(() => {
    if (!unlocked) return;
    let active = true;
    setWhitelistLoading(true);
    const sb = getSupabaseClient();
    if (sb) {
      void sb.auth.getUser().then(({ data }) => {
        if (active && data.user?.email) setCurrentTeacherEmail(data.user.email.toLowerCase());
      });
    }
    void loadAccessWhitelists()
      .then((wl) => {
        if (!active) return;
        setTeacherWhitelistText(wl.teacherWhitelist.join('\n'));
        setStudentWhitelistText(wl.studentWhitelist.join('\n'));
      })
      .finally(() => {
        if (active) setWhitelistLoading(false);
      });
    return () => {
      active = false;
    };
  }, [unlocked]);

  const handleSaveWhitelists = async () => {
    if (whitelistSaving) return;
    setWhitelistSaving(true);
    setWhitelistBanner(null);
    try {
      const parseLines = (raw: string) =>
        raw
          .split(/[\n,;]+/)
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean);

      const teachers = parseLines(teacherWhitelistText);
      const students = parseLines(studentWhitelistText);

      // 防鎖死保護：若老師白名單非空且遺漏了目前登入的管理員電郵，自動補回以免鎖死自己
      let autoProtected = false;
      if (teachers.length > 0 && currentTeacherEmail) {
        const covered = teachers.some((rule) =>
          rule.startsWith('@')
            ? currentTeacherEmail.endsWith(rule)
            : currentTeacherEmail === rule,
        );
        if (!covered) {
          teachers.unshift(currentTeacherEmail);
          autoProtected = true;
        }
      }

      const saved = await saveAccessWhitelists({
        teacherWhitelist: teachers,
        studentWhitelist: students,
      });
      setTeacherWhitelistText(saved.teacherWhitelist.join('\n'));
      setStudentWhitelistText(saved.studentWhitelist.join('\n'));
      setWhitelistBanner({
        kind: 'ok',
        text: autoProtected
          ? `白名單已儲存並即時生效！（系統已自動保留你目前登入的 ${currentTeacherEmail} 以防鎖死自己）`
          : `白名單已儲存並即時生效！（老師規則 ${saved.teacherWhitelist.length} 條 · 學生規則 ${saved.studentWhitelist.length} 條）`,
      });
    } catch (err) {
      setWhitelistBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : '儲存白名單失敗',
      });
    } finally {
      setWhitelistSaving(false);
    }
  };

  const handleSave = (next: AdminStorageConfig) => {
    setConfig(next);
    saveAdminStorageConfig(next);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 1800);
  };

  const handleTryUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (unlocking) return;
    setUnlocking(true);
    setUnlockError(null);
    try {
      const res = await verifyAdminPasscode(unlockInput);
      if (res.ok) {
        setUnlocked(true);
        if (res.usingLegacyEnv) {
          setSecurityHint(
            '目前仍使用舊的 VITE_ADMIN_PASSCODE，建議到 Vercel 新增不帶 VITE_ 前綴的 ADMIN_PASSCODE 並刪除舊變數，密碼就不會出現在網頁前端。',
          );
        } else if (res.usingDefault) {
          setSecurityHint(
            '目前使用預設密碼 9340，建議到 Vercel Environment Variables 設定伺服器變數 ADMIN_PASSCODE。',
          );
        } else {
          setSecurityHint(null);
        }
      } else {
        setUnlockError(res.error || '密碼不正確，請重試。');
      }
    } finally {
      setUnlocking(false);
    }
  };

  // ── 查簿列表篩選與統計 ──
  const activeRosters = useMemo(
    () => (rosterRegistry?.rosters ?? []).filter((r) => !r.archived),
    [rosterRegistry],
  );

  const rosterMap = useMemo(() => {
    const m = new Map<string, string>();
    for (const r of rosterRegistry?.rosters ?? []) {
      m.set(r.id, formatRosterLabel(r));
    }
    return m;
  }, [rosterRegistry]);

  const activeLessonSummaries = useMemo(
    () => summaries.filter((s) => !s.lesson.archived),
    [summaries],
  );

  const filteredSummaries = useMemo(() => {
    if (rosterFilter === 'all') return activeLessonSummaries;
    if (rosterFilter === 'unassigned') {
      return activeLessonSummaries.filter(
        (s) => !rosterRegistry?.lessonRosterMap[s.lesson.id],
      );
    }
    return activeLessonSummaries.filter(
      (s) => rosterRegistry?.lessonRosterMap[s.lesson.id] === rosterFilter,
    );
  }, [activeLessonSummaries, rosterFilter, rosterRegistry]);

  const openCount = useMemo(
    () => activeLessonSummaries.filter((s) => isLessonInspectActive(s) === 'open').length,
    [activeLessonSummaries],
  );

  const allFilteredSelected =
    filteredSummaries.length > 0 &&
    filteredSummaries.every((s) => selectedIds.has(s.lesson.id));

  const toggleSelectOne = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        for (const s of filteredSummaries) next.delete(s.lesson.id);
      } else {
        for (const s of filteredSummaries) next.add(s.lesson.id);
      }
      return next;
    });
  };

  const runBatchInspectionUpdate = async (
    targetIds: string[],
    opts: { enable: boolean; label: string },
  ) => {
    if (targetIds.length === 0 || inspectBusy) return;
    setInspectBusy(true);
    setInspectBanner(null);
    try {
      await lessonRepo.batchUpdateInspectionSettings(
        targetIds,
        opts.enable
          ? {
              inspectEnabled: true,
              inspectPasscode: batchPasscode.trim() || null,
              inspectExpiresAt: computeExpiryIso(batchExpiry),
              inspectAllowDownload: batchAllowDownload,
            }
          : {
              inspectEnabled: false,
            },
      );
      if (onRefreshSummaries) {
        await onRefreshSummaries();
      }
      setInspectBanner({ kind: 'ok', text: opts.label });
    } catch (err) {
      setInspectBanner({
        kind: 'err',
        text: err instanceof Error ? err.message : '更新查簿權限失敗',
      });
    } finally {
      setInspectBusy(false);
    }
  };

  const copyInspectionLinks = async (targetSummaries: LessonSummary[]) => {
    if (targetSummaries.length === 0) return;
    const origin = window.location.origin;
    const lines: string[] = ['【Alula 全班唯讀查簿連結】'];
    for (const s of targetSummaries) {
      const url = `${origin}${buildClassInspectPath(s.lesson.workCode, s.lesson.id)}`;
      const pass = s.lesson.inspectPasscode?.trim();
      const exp = s.lesson.inspectExpiresAt
        ? `（有效至 ${new Date(s.lesson.inspectExpiresAt).toLocaleDateString('zh-HK')}）`
        : '';
      lines.push(
        `• ${s.lesson.title}（${s.lesson.workCode}）${exp}\n  連結：${url}${pass ? `\n  密碼：${pass}` : ''}`,
      );
    }
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setInspectBanner({
        kind: 'ok',
        text: `已複製 ${targetSummaries.length} 份功課的查簿連結${targetSummaries.some((s) => s.lesson.inspectPasscode) ? '與密碼' : ''}！`,
      });
    } catch {
      setInspectBanner({ kind: 'err', text: '無法存取剪貼簿，請手動複製。' });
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

  const selectedSummaries = activeLessonSummaries.filter((s) => selectedIds.has(s.lesson.id));

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/50 p-3 backdrop-blur-xs sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[#E6E5DF] bg-[#F4F3EF] shadow-2xl"
      >
        {/* 頂部 9¾ 月台標題列 */}
        <div className="flex items-center justify-between border-b border-[#E6E5DF] bg-white px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#FAF0EE] text-[#B55647]">
              <Shield className="h-4 w-4" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[#1C1917]">
                🚉 9¾ 月台 · 安全與進階控制台
              </h2>
              <p className="text-[11px] text-[#6E6259]">
                查簿權限總控（預設全部關閉）與進階雲端儲存設定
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

        {/* 未解鎖：後端密碼驗證門檻 */}
        {!unlocked ? (
          <form onSubmit={(e) => void handleTryUnlock(e)} className="space-y-4 p-6">
            <div className="mx-auto max-w-sm rounded-2xl border border-[#E6E5DF] bg-white p-5 text-center shadow-xs">
              <div className="mx-auto mb-3 inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EBF2F7] text-[#355570]">
                <Lock className="h-5 w-5" />
              </div>
              <h3 className="text-sm font-bold text-[#1C1917]">請輸入系統管理員主密碼</h3>
              <p className="mt-1 text-[11px] text-[#6E6259]">
                密碼由 Vercel 伺服器端安全驗證（不會暴露於網頁原始碼）。
              </p>
              <input
                type="password"
                autoFocus
                value={unlockInput}
                onChange={(e) => {
                  setUnlockInput(e.target.value);
                  setUnlockError(null);
                }}
                placeholder="輸入密碼…"
                className="mt-3 w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-2 text-center text-sm tracking-widest text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
              />
              {unlockError && (
                <p className="mt-1.5 text-[11px] font-medium text-[#B55647]">{unlockError}</p>
              )}
              <button
                type="submit"
                disabled={unlocking}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[#537B9C] py-2 text-xs font-bold text-white transition hover:bg-[#456987] disabled:opacity-50"
              >
                {unlocking && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {unlocking ? '正在驗證…' : '解鎖進入'}
              </button>
            </div>
          </form>
        ) : (
          <>
            {/* 分頁切換列 */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6E5DF] bg-[#FAF9F6] px-5 py-2">
              <div className="inline-flex rounded-xl bg-[#ECEAE3] p-0.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setActiveTab('inspection')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    activeTab === 'inspection'
                      ? 'bg-white text-[#1C1917] shadow-2xs'
                      : 'text-[#6E6259] hover:text-[#1C1917]'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5 text-[#3F5F4B]" />
                  <span>查簿權限</span>
                  <span className="rounded-full bg-[#EDF3EF] px-1.5 py-0.2 text-[10px] text-[#3F5F4B]">
                    {openCount} 份開放中
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('whitelist')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    activeTab === 'whitelist'
                      ? 'bg-white text-[#1C1917] shadow-2xs'
                      : 'text-[#6E6259] hover:text-[#1C1917]'
                  }`}
                >
                  <Users className="h-3.5 w-3.5 text-[#B55647]" />
                  <span>帳號白名單</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('storage')}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                    activeTab === 'storage'
                      ? 'bg-white text-[#1C1917] shadow-2xs'
                      : 'text-[#6E6259] hover:text-[#1C1917]'
                  }`}
                >
                  <HardDrive className="h-3.5 w-3.5 text-[#537B9C]" />
                  <span>儲存與連線</span>
                </button>
              </div>
              {securityHint && (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1 text-[10px] font-semibold text-amber-800">
                  <ShieldAlert className="h-3 w-3 shrink-0" />
                  {securityHint}
                </span>
              )}
            </div>

            {activeTab === 'inspection' ? (
              <div className="flex-1 space-y-3.5 overflow-y-auto p-5">
                {/* 批量安全鎖參數設定卡 */}
                <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-extrabold text-[#1C1917]">
                        查簿安全鎖設定（套用至下方所選功課）
                      </h3>
                      <p className="text-[11px] text-[#6E6259]">
                        預設所有功課皆關閉查簿連結；勾選要交簿的課業後，一鍵批量開放並上鎖。
                      </p>
                    </div>
                    {openCount > 0 && (
                      <button
                        type="button"
                        disabled={inspectBusy}
                        onClick={() => {
                          if (window.confirm(`確定立即關閉目前全部 ${openCount} 份已開放的查簿連結？`)) {
                            const openIds = activeLessonSummaries
                              .filter((s) => isLessonInspectActive(s) === 'open')
                              .map((s) => s.lesson.id);
                            void runBatchInspectionUpdate(openIds, {
                              enable: false,
                              label: `已一鍵關閉全部 ${openIds.length} 份查簿連結`,
                            });
                          }
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] font-bold text-[#B55647] transition hover:bg-rose-100 disabled:opacity-50"
                      >
                        <Lock className="h-3 w-3" />
                        一鍵全部關閉（{openCount}）
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    {/* 查簿密碼 */}
                    <div>
                      <label className="mb-1 flex items-center justify-between text-[11px] font-bold text-[#57534E]">
                        <span className="inline-flex items-center gap-1">
                          <KeyRound className="h-3 w-3 text-[#537B9C]" />
                          查簿密碼（留空＝免密碼）
                        </span>
                        <button
                          type="button"
                          onClick={() => setBatchPasscode(generateInspectPasscode())}
                          className="inline-flex items-center gap-0.5 text-[10px] font-bold text-[#537B9C] hover:underline"
                        >
                          <RefreshCw className="h-2.5 w-2.5" />
                          隨機
                        </button>
                      </label>
                      <div className="relative">
                        <input
                          type={showBatchPasscode ? 'text' : 'password'}
                          value={batchPasscode}
                          onChange={(e) => setBatchPasscode(e.target.value)}
                          placeholder="例如 4829 或 CH2026"
                          className="w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] py-1.5 pr-8 pl-2.5 font-mono text-xs font-bold text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => setShowBatchPasscode((v) => !v)}
                          className="absolute top-1/2 right-2 -translate-y-1/2 text-[#8C7A6B] hover:text-[#1C1917]"
                        >
                          {showBatchPasscode ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    {/* 自動過期日 */}
                    <div>
                      <label className="mb-1 block text-[11px] font-bold text-[#57534E]">
                        自動過期期限
                      </label>
                      <select
                        value={batchExpiry}
                        onChange={(e) => setBatchExpiry(e.target.value as ExpiryPreset)}
                        className="w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-2.5 py-1.5 text-xs font-bold text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
                      >
                        <option value="3d">3 日後自動關閉</option>
                        <option value="7d">7 日後自動關閉（建議）</option>
                        <option value="14d">14 日後自動關閉</option>
                        <option value="30d">30 日後自動關閉</option>
                        <option value="never">不設過期日（手動關閉）</option>
                      </select>
                    </div>

                    {/* 下載 PDF 權限 */}
                    <div className="flex flex-col justify-end">
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-3 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-white">
                        <input
                          type="checkbox"
                          checked={batchAllowDownload}
                          onChange={(e) => setBatchAllowDownload(e.target.checked)}
                          className="h-4 w-4 accent-[#537B9C]"
                        />
                        <Download className="h-3.5 w-3.5 text-[#537B9C]" />
                        <span>允許查簿者下載 PDF</span>
                      </label>
                    </div>
                  </div>
                </div>

                {inspectBanner && (
                  <div
                    className={`rounded-xl border px-3.5 py-2 text-xs font-bold ${
                      inspectBanner.kind === 'ok'
                        ? 'border-[#C6DACB] bg-[#EDF3EF] text-[#3F5F4B]'
                        : 'border-rose-200 bg-rose-50 text-[#B55647]'
                    }`}
                  >
                    {inspectBanner.text}
                  </div>
                )}

                {/* 功課勾選清單＋全選／批量操作 */}
                <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
                  {/* 篩選與全選列 */}
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={toggleSelectAllFiltered}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] px-2.5 py-1.5 text-xs font-bold text-[#1C1917] hover:bg-[#EFECE4]"
                      >
                        {allFilteredSelected ? (
                          <CheckSquare className="h-3.5 w-3.5 text-[#537B9C]" />
                        ) : (
                          <Square className="h-3.5 w-3.5 text-[#8C7A6B]" />
                        )}
                        <span>{allFilteredSelected ? '取消全選' : '全選目前列表'}</span>
                      </button>

                      <select
                        value={rosterFilter}
                        onChange={(e) => setRosterFilter(e.target.value)}
                        className="rounded-xl border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#44403C] outline-none focus:border-[#537B9C]"
                      >
                        <option value="all">全部班別（{activeLessonSummaries.length} 份）</option>
                        {activeRosters.map((r) => (
                          <option key={r.id} value={r.id}>
                            {formatRosterLabel(r)}
                          </option>
                        ))}
                        <option value="unassigned">未分類班別</option>
                      </select>

                      <span className="text-[11px] font-semibold text-[#8C7A6B]">
                        已勾選 {selectedIds.size} 份
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={selectedIds.size === 0 || inspectBusy}
                        onClick={() =>
                          void runBatchInspectionUpdate(Array.from(selectedIds), {
                            enable: true,
                            label: `已開放 ${selectedIds.size} 份功課的查簿權限${batchPasscode.trim() ? `（密碼：${batchPasscode.trim()}）` : '（免密碼）'}`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl bg-[#3F5F4B] px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-[#324D3C] disabled:opacity-40"
                      >
                        {inspectBusy && <Loader2 className="h-3 w-3 animate-spin" />}
                        開放所選（{selectedIds.size}）
                      </button>
                      <button
                        type="button"
                        disabled={selectedIds.size === 0 || inspectBusy}
                        onClick={() =>
                          void runBatchInspectionUpdate(Array.from(selectedIds), {
                            enable: false,
                            label: `已關閉 ${selectedIds.size} 份功課的查簿連結`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-xl border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#57534E] transition hover:bg-[#F4F3EF] disabled:opacity-40"
                      >
                        關閉所選
                      </button>
                      <button
                        type="button"
                        disabled={selectedSummaries.length === 0}
                        onClick={() => void copyInspectionLinks(selectedSummaries)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#C2D4E3] bg-[#EBF2F7] px-2.5 py-1.5 text-xs font-bold text-[#355570] transition hover:bg-[#DFEAF2] disabled:opacity-40"
                      >
                        <Copy className="h-3 w-3" />
                        複製清單
                      </button>
                    </div>
                  </div>

                  {/* 功課列表 */}
                  {filteredSummaries.length === 0 ? (
                    <div className="py-8 text-center text-xs text-[#8C7A6B]">
                      此篩選條件下未有未封存功課。
                    </div>
                  ) : (
                    <div className="max-h-72 divide-y divide-[#F0EFEA] overflow-y-auto rounded-xl border border-[#EFEFEA]">
                      {filteredSummaries.map((s) => {
                        const checked = selectedIds.has(s.lesson.id);
                        const state = isLessonInspectActive(s);
                        const rid = rosterRegistry?.lessonRosterMap[s.lesson.id];
                        const rLabel = rid ? rosterMap.get(rid) : null;
                        return (
                          <div
                            key={s.lesson.id}
                            onClick={() => toggleSelectOne(s.lesson.id)}
                            className={`flex cursor-pointer flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs transition ${
                              checked ? 'bg-[#F4F8FB]' : 'hover:bg-[#FAF9F6]'
                            }`}
                          >
                            <div className="flex min-w-0 flex-1 items-center gap-2.5">
                              {checked ? (
                                <CheckSquare className="h-4 w-4 shrink-0 text-[#537B9C]" />
                              ) : (
                                <Square className="h-4 w-4 shrink-0 text-[#B8B0A6]" />
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="truncate font-bold text-[#1C1917]">
                                    {s.lesson.title}
                                  </span>
                                  {rLabel && (
                                    <span className="rounded-md bg-[#F2EFE8] px-1.5 py-0.5 text-[10px] font-semibold text-[#6E6259]">
                                      {rLabel}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10px] text-[#8C7A6B]">
                                  <span className="font-mono">{s.lesson.workCode}</span>
                                  <span>{s.studentCount} 位學生</span>
                                  {state === 'open' && s.lesson.inspectPasscode && (
                                    <span className="font-mono font-bold text-[#355570]">
                                      密碼：{s.lesson.inspectPasscode}
                                    </span>
                                  )}
                                  {state === 'open' && s.lesson.inspectExpiresAt && (
                                    <span>
                                      至 {new Date(s.lesson.inspectExpiresAt).toLocaleDateString('zh-HK')}
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div
                              className="flex items-center gap-1.5"
                              onClick={(e) => e.stopPropagation()}
                            >
                              {state === 'open' ? (
                                <>
                                  <span className="inline-flex items-center gap-1 rounded-full bg-[#EDF3EF] px-2 py-0.5 text-[10px] font-extrabold text-[#3F5F4B]">
                                    已開放
                                    {s.lesson.inspectAllowDownload ? ' · 可下載' : ' · 僅翻閱'}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => void copyInspectionLinks([s])}
                                    title="複製此功課查簿連結與密碼"
                                    className="rounded-lg border border-[#DCDCD5] bg-white p-1.5 text-[#537B9C] hover:bg-[#EBF2F7]"
                                  >
                                    <Copy className="h-3 w-3" />
                                  </button>
                                </>
                              ) : state === 'expired' ? (
                                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                                  已過期
                                </span>
                              ) : (
                                <span className="rounded-full bg-[#F4F3EF] px-2 py-0.5 text-[10px] font-bold text-[#8C7A6B]">
                                  已關閉
                                </span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            ) : activeTab === 'whitelist' ? (
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-extrabold text-[#1C1917]">
                        老師與學生 Google 帳號白名單（即時生效，毋須去 Vercel 改設定）
                      </h3>
                      <p className="mt-0.5 text-[11px] text-[#6E6259]">
                        每行輸入 1 個完整電郵（如 <code className="rounded bg-[#F4F3EF] px-1">hsslut@gc.henrietta.edu.hk</code>）或整個學校網域（如 <code className="rounded bg-[#F4F3EF] px-1">@gc.henrietta.edu.hk</code>）；留空代表不限。
                      </p>
                    </div>
                  </div>

                  {whitelistLoading ? (
                    <div className="flex items-center justify-center py-8 text-xs font-bold text-[#8C7A6B]">
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      正在讀取雲端白名單…
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-xs font-extrabold text-[#1C1917]">
                          老師白名單（限制誰可登入老師後台）
                        </label>
                        <textarea
                          rows={6}
                          value={teacherWhitelistText}
                          onChange={(e) => setTeacherWhitelistText(e.target.value)}
                          placeholder={'例如：\nhsslut@gc.henrietta.edu.hk\ncolleague@gc.henrietta.edu.hk'}
                          className="w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] p-3 font-mono text-xs text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
                        />
                        <p className="mt-1 text-[10px] text-[#8C7A6B]">
                          防鎖死保護：儲存時若漏填你目前登入的帳號（{currentTeacherEmail || '目前帳號'}），系統會自動補回。
                        </p>
                      </div>

                      <div>
                        <label className="mb-1.5 block text-xs font-extrabold text-[#1C1917]">
                          學生白名單（限制誰可登入 /student 與課堂）
                        </label>
                        <textarea
                          rows={6}
                          value={studentWhitelistText}
                          onChange={(e) => setStudentWhitelistText(e.target.value)}
                          placeholder={'例如：\n@gc.henrietta.edu.hk\ns5201@gc.henrietta.edu.hk'}
                          className="w-full rounded-xl border border-[#DCDCD5] bg-[#FAF9F6] p-3 font-mono text-xs text-[#1C1917] outline-none focus:border-[#3F5F4B] focus:bg-white"
                        />
                        <p className="mt-1 text-[10px] text-[#8C7A6B]">
                          填學校網域（如 @gc.henrietta.edu.hk）即可一次過容許全校學生 Google 帳號，擋走外部私人 Gmail。
                        </p>
                      </div>
                    </div>
                  )}

                  {whitelistBanner && (
                    <div
                      className={`mt-3 rounded-xl border px-3.5 py-2 text-xs font-bold ${
                        whitelistBanner.kind === 'ok'
                          ? 'border-[#C6DACB] bg-[#EDF3EF] text-[#3F5F4B]'
                          : 'border-rose-200 bg-rose-50 text-[#B55647]'
                      }`}
                    >
                      {whitelistBanner.text}
                    </div>
                  )}

                  <div className="mt-4 flex justify-end">
                    <button
                      type="button"
                      disabled={whitelistLoading || whitelistSaving}
                      onClick={() => void handleSaveWhitelists()}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#3F5F4B] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#324D3C] disabled:opacity-50"
                    >
                      {whitelistSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      <span>儲存老師與學生白名單</span>
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex-1 space-y-4 overflow-y-auto p-5">
                {/* 0. Cloudflare R2 免費額度護盾（10GB 免費上限＋孤兒檔自動清理） */}
                <div className="rounded-2xl border border-[#CAD8E4] bg-[#F4F8FB] p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#22394D]">
                      <ShieldCheck className="h-4 w-4 text-[#355570]" />
                      <span>Cloudflare R2 免費額度護盾（10 GB 免費上限 · 刪除功課自動清舊檔）</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={r2Loading || r2Cleaning}
                        onClick={() => void handleScanR2Usage()}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#C2D4E3] bg-white px-2.5 py-1 text-[11px] font-bold text-[#355570] transition hover:bg-[#EBF2F7] disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3 w-3 ${r2Loading ? 'animate-spin' : ''}`} />
                        <span>{r2Loading ? '掃描中…' : '掃描 R2 用量與孤兒檔'}</span>
                      </button>
                      {r2OrphanKeys && r2OrphanKeys.length > 0 && (
                        <button
                          type="button"
                          disabled={r2Cleaning}
                          onClick={() => void handlePurgeR2Orphans()}
                          className="inline-flex items-center gap-1 rounded-xl bg-[#B55647] px-2.5 py-1 text-[11px] font-bold text-white transition hover:bg-[#9D4638] disabled:opacity-50"
                        >
                          {r2Cleaning ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Trash2 className="h-3 w-3" />
                          )}
                          <span>一鍵清理 {r2OrphanKeys.length} 個孤兒檔</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {r2Stats?.enabled ? (
                    <div className="space-y-2 rounded-xl border border-[#D4E0EA] bg-white p-3">
                      <div className="flex items-center justify-between text-xs font-bold">
                        <span className="text-[#2F3330]">
                          已用空間：{formatBytesCompact(r2Stats.totalBytes)} / 10 GB（{r2Stats.objectCount} 個檔案）
                        </span>
                        <span
                          className={
                            r2Stats.usagePercent >= 85
                              ? 'text-[#B55647]'
                              : r2Stats.usagePercent >= 65
                                ? 'text-[#9A5B13]'
                                : 'text-[#3F5F4B]'
                          }
                        >
                          {r2Stats.usagePercent.toFixed(2)}%
                        </span>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-[#ECEAE3]">
                        <div
                          style={{ width: `${Math.max(1.5, Math.min(100, r2Stats.usagePercent))}%` }}
                          className={`h-full rounded-full transition-all ${
                            r2Stats.usagePercent >= 85
                              ? 'bg-[#B55647]'
                              : r2Stats.usagePercent >= 65
                                ? 'bg-[#D9913B]'
                                : 'bg-[#587865]'
                          }`}
                        />
                      </div>
                      <p className="text-[11px] text-[#6E6259]">
                        刪除任何功課時，系統會自動同步刪除 R2 上的對應圖片與 PDF；定期點「掃描」即可清除重傳殘留的孤兒檔案，長保免費額度內。
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-[#5C666F]">
                      點右上角「掃描 R2 用量與孤兒檔」即可即時檢查目前 Cloudflare R2 已用空間，並一鍵清除已刪除功課殘留的實體檔案。
                    </p>
                  )}

                  {r2Message && (
                    <p
                      className={`mt-2 text-[11px] font-semibold ${
                        r2Message.kind === 'ok' ? 'text-[#3F5F4B]' : 'text-[#B55647]'
                      }`}
                    >
                      {r2Message.text}
                    </p>
                  )}
                </div>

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
                      個別功課儲存路由（共 {activeLessonSummaries.length} 份）
                    </span>
                    <span className="text-[11px] text-[#8C7A6B]">可按功課個別指定儲存位置</span>
                  </div>
                  {activeLessonSummaries.length === 0 ? (
                    <div className="py-6 text-center text-xs text-[#8C7A6B]">暫未有功課紀錄。</div>
                  ) : (
                    <div className="max-h-48 divide-y divide-[#F0EFEA] overflow-y-auto rounded-xl border border-[#EFEFEA]">
                      {activeLessonSummaries.map((s) => {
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
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
