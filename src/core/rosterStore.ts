/**
 * 學年／班別資料夾（Rosters）管理（純 TypeScript，零 React 依賴）：
 * - 讓老師將功課歸類至不同學年與班別（例如「25-26 4A」、「26-27 5B」）
 * - 支援封存舊學年資料夾，確保同一批學生年年升班時，跨功課成績總表依然清爽不變長
 */

import { getSupabaseClient, isSupabaseConfigured } from './storage/supabaseClient';

export interface RosterFolder {
  id: string;
  /** 學年，例如 '25-26'、'26-27' */
  academicYear: string;
  /** 班別名稱，例如 '4A'、'5B' */
  className: string;
  /** 是否已封存（舊學年可一鍵封存收起，隨時可展開翻查） */
  archived: boolean;
  createdAt: string;
}

export interface RosterRegistry {
  rosters: RosterFolder[];
  /** lessonId -> rosterId */
  lessonRosterMap: Record<string, string>;
  /** 由「模擬跨學年資料生成器」建立的功課 ID 清單，方便一鍵清除 */
  dummyLessonIds: string[];
  /** 由「模擬跨學年資料生成器」建立的 Roster ID 清單 */
  dummyRosterIds: string[];
}

const STORAGE_KEY = 'alula_roster_registry_v1';

const EMPTY_REGISTRY: RosterRegistry = {
  rosters: [],
  lessonRosterMap: {},
  dummyLessonIds: [],
  dummyRosterIds: [],
};

export function formatRosterLabel(roster: Pick<RosterFolder, 'academicYear' | 'className'>): string {
  const yr = roster.academicYear.trim();
  const cls = roster.className.trim();
  return yr && cls ? `${yr} ${cls}` : yr || cls || '未命名班別';
}

export function loadRosterRegistry(): RosterRegistry {
  if (typeof window === 'undefined') return { ...EMPTY_REGISTRY };
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...EMPTY_REGISTRY };
    const parsed = JSON.parse(raw) as Partial<RosterRegistry>;
    return {
      rosters: Array.isArray(parsed.rosters) ? parsed.rosters : [],
      lessonRosterMap:
        parsed.lessonRosterMap && typeof parsed.lessonRosterMap === 'object'
          ? parsed.lessonRosterMap
          : {},
      dummyLessonIds: Array.isArray(parsed.dummyLessonIds) ? parsed.dummyLessonIds : [],
      dummyRosterIds: Array.isArray(parsed.dummyRosterIds) ? parsed.dummyRosterIds : [],
    };
  } catch {
    return { ...EMPTY_REGISTRY };
  }
}

let cloudSyncTimer: number | null = null;

function scheduleCloudRosterSync(registry: RosterRegistry): void {
  if (!isSupabaseConfigured() || typeof window === 'undefined') return;
  if (cloudSyncTimer) window.clearTimeout(cloudSyncTimer);
  cloudSyncTimer = window.setTimeout(() => {
    cloudSyncTimer = null;
    const sb = getSupabaseClient();
    if (!sb) return;
    void sb.auth
      .updateUser({
        data: {
          alula_rosters_v1: {
            rosters: registry.rosters,
            lessonRosterMap: registry.lessonRosterMap,
            updatedAt: new Date().toISOString(),
          },
        },
      })
      .catch(() => {
        // 離線或未登入時靜默忽略，本機 localStorage 仍完整保留
      });
  }, 450);
}

const ROSTER_OWNER_UID_KEY = 'alula_roster_owner_uid_v1';

/** 從老師 Supabase 帳號 user_metadata 拉取雲端班別設定（嚴格按 userId 隔離，同機換帳號絕不混用班別） */
export async function pullRosterRegistryFromCloud(): Promise<RosterRegistry> {
  const local = loadRosterRegistry();
  if (!isSupabaseConfigured()) return local;
  const sb = getSupabaseClient();
  if (!sb) return local;
  try {
    const { data } = await sb.auth.getUser();
    const uid = data.user?.id ?? '';
    if (!uid) return local;

    const prevUid =
      typeof window !== 'undefined' ? (window.localStorage.getItem(ROSTER_OWNER_UID_KEY) ?? '') : '';
    const isDifferentAccount = Boolean(prevUid && prevUid !== uid);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(ROSTER_OWNER_UID_KEY, uid);
    }

    const remote = data.user?.user_metadata?.alula_rosters_v1 as
      | { rosters?: RosterFolder[]; lessonRosterMap?: Record<string, string> }
      | undefined;
    if (!remote || !Array.isArray(remote.rosters)) {
      if (isDifferentAccount) {
        const empty: RosterRegistry = {
          rosters: [],
          lessonRosterMap: {},
          dummyLessonIds: [],
          dummyRosterIds: [],
        };
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(STORAGE_KEY, JSON.stringify(empty));
        }
        return empty;
      }
      if (local.rosters.length > 0) scheduleCloudRosterSync(local);
      return local;
    }

    // 同一帳號才合併本機與雲端；若是切換了另一個帳號，完全以新帳號雲端為準，絕不混入前一位老師的班別
    const byId = new Map<string, RosterFolder>();
    if (!isDifferentAccount) {
      for (const r of local.rosters) byId.set(r.id, r);
    }
    for (const r of remote.rosters) byId.set(r.id, r);

    const merged: RosterRegistry = {
      rosters: Array.from(byId.values()),
      lessonRosterMap: isDifferentAccount
        ? { ...(remote.lessonRosterMap ?? {}) }
        : {
            ...local.lessonRosterMap,
            ...(remote.lessonRosterMap ?? {}),
          },
      dummyLessonIds: isDifferentAccount ? [] : local.dummyLessonIds,
      dummyRosterIds: isDifferentAccount ? [] : local.dummyRosterIds,
    };
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
      } catch {
        // 忽略
      }
    }
    return merged;
  } catch {
    return local;
  }
}

export function saveRosterRegistry(registry: RosterRegistry): RosterRegistry {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(registry));
    } catch {
      // 忽略私密瀏覽配額限制
    }
  }
  scheduleCloudRosterSync(registry);
  return registry;
}

export function addRosterFolder(
  registry: RosterRegistry,
  academicYear: string,
  className: string,
  options?: { archived?: boolean; isDummy?: boolean },
): { registry: RosterRegistry; created: RosterFolder } {
  const cleanYear = academicYear.trim();
  const cleanClass = className.trim();
  const existing = registry.rosters.find(
    (r) =>
      r.academicYear.trim().toLowerCase() === cleanYear.toLowerCase() &&
      r.className.trim().toLowerCase() === cleanClass.toLowerCase(),
  );
  if (existing) {
    return { registry, created: existing };
  }

  const created: RosterFolder = {
    id: `roster_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    academicYear: cleanYear || '26-27',
    className: cleanClass || '5B',
    archived: Boolean(options?.archived),
    createdAt: new Date().toISOString(),
  };

  const next: RosterRegistry = {
    ...registry,
    rosters: [...registry.rosters, created],
    dummyRosterIds: options?.isDummy
      ? [...registry.dummyRosterIds, created.id]
      : registry.dummyRosterIds,
  };
  return { registry: saveRosterRegistry(next), created };
}

export function toggleRosterArchived(registry: RosterRegistry, rosterId: string): RosterRegistry {
  const next: RosterRegistry = {
    ...registry,
    rosters: registry.rosters.map((r) =>
      r.id === rosterId ? { ...r, archived: !r.archived } : r,
    ),
  };
  return saveRosterRegistry(next);
}

export function renameRosterFolder(
  registry: RosterRegistry,
  rosterId: string,
  academicYear: string,
  className: string,
): RosterRegistry {
  const cleanYear = academicYear.trim();
  const cleanClass = className.trim();
  if (!cleanYear && !cleanClass) return registry;
  const next: RosterRegistry = {
    ...registry,
    rosters: registry.rosters.map((r) =>
      r.id === rosterId
        ? {
            ...r,
            academicYear: cleanYear || r.academicYear,
            className: cleanClass || r.className,
          }
        : r,
    ),
  };
  return saveRosterRegistry(next);
}

export function removeRosterFolder(registry: RosterRegistry, rosterId: string): RosterRegistry {
  const nextMap: Record<string, string> = {};
  for (const [lid, rid] of Object.entries(registry.lessonRosterMap)) {
    if (rid !== rosterId) nextMap[lid] = rid;
  }
  const next: RosterRegistry = {
    ...registry,
    rosters: registry.rosters.filter((r) => r.id !== rosterId),
    lessonRosterMap: nextMap,
    dummyRosterIds: registry.dummyRosterIds.filter((id) => id !== rosterId),
  };
  return saveRosterRegistry(next);
}

export function assignLessonRoster(
  registry: RosterRegistry,
  lessonId: string,
  rosterId: string | null,
): RosterRegistry {
  const nextMap = { ...registry.lessonRosterMap };
  if (rosterId) {
    nextMap[lessonId] = rosterId;
  } else {
    delete nextMap[lessonId];
  }
  return saveRosterRegistry({
    ...registry,
    lessonRosterMap: nextMap,
  });
}
