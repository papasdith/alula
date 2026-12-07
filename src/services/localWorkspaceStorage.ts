import { buildInitialDemoStoreData, type LocalWorkspaceStoreData } from './demoSeed';
import { idbGet, idbSet } from './localDb';

const STORAGE_KEY = 'workspace_v1';
let cache: LocalWorkspaceStoreData | null = null;

export function createLocalId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export async function loadLocalWorkspaceData(): Promise<LocalWorkspaceStoreData> {
  if (cache) return cache;
  const stored = await idbGet<LocalWorkspaceStoreData>(STORAGE_KEY);
  if (stored && Array.isArray(stored.lessons)) {
    cache = stored;
    return cache;
  }
  cache = buildInitialDemoStoreData();
  await idbSet(STORAGE_KEY, cache);
  return cache;
}

export async function saveLocalWorkspaceData(data: LocalWorkspaceStoreData): Promise<void> {
  cache = data;
  await idbSet(STORAGE_KEY, data);
}
