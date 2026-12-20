/**
 * Alula 本機 IndexedDB 永久檔案快取（PDF 與工作紙底圖）：
 * - 同一份雲端 PDF 或頁面底圖，每部電腦／iPad 只從 Supabase 下載第 1 次
 * - 之後無論刷新頁面、關開瀏覽器、或 30 人批次切卷，皆直接由本機 IndexedDB 零流量讀取（0 KB Supabase Egress）
 * - 自動 LRU 清理（最多保留 160 個檔案），避免無限佔用 iPad 儲存空間
 */

const DB_NAME = 'alula_asset_blob_cache_v1';
const STORE_NAME = 'blobs';
const MAX_CACHED_ASSETS = 160;

interface CachedBlobRecord {
  url: string;
  blob: Blob;
  lastAccessedAt: number;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
const memoryObjectUrlCache = new Map<string, string>();
const inflightBlobFetches = new Map<string, Promise<Blob | null>>();

function openAssetCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  if (!dbPromise) {
    dbPromise = new Promise<IDBDatabase | null>((resolve) => {
      try {
        const req = indexedDB.open(DB_NAME, 1);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_NAME)) {
            const store = db.createObjectStore(STORE_NAME, { keyPath: 'url' });
            store.createIndex('lastAccessedAt', 'lastAccessedAt', { unique: false });
          }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }
  return dbPromise;
}

async function readBlobFromIdb(url: string): Promise<Blob | null> {
  const db = await openAssetCacheDb();
  if (!db) return null;
  return new Promise<Blob | null>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const getReq = store.get(url);
      getReq.onsuccess = () => {
        const rec = getReq.result as CachedBlobRecord | undefined;
        if (rec?.blob instanceof Blob) {
          // 更新最後讀取時間供 LRU 排序
          try {
            store.put({ url, blob: rec.blob, lastAccessedAt: Date.now() } satisfies CachedBlobRecord);
          } catch {
            // 忽略
          }
          resolve(rec.blob);
        } else {
          resolve(null);
        }
      };
      getReq.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeBlobToIdb(url: string, blob: Blob): Promise<void> {
  const db = await openAssetCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({ url, blob, lastAccessedAt: Date.now() } satisfies CachedBlobRecord);

      const countReq = store.count();
      countReq.onsuccess = () => {
        const total = countReq.result;
        if (total > MAX_CACHED_ASSETS) {
          let toDelete = total - MAX_CACHED_ASSETS;
          const idx = store.index('lastAccessedAt');
          const cursorReq = idx.openCursor();
          cursorReq.onsuccess = () => {
            const cursor = cursorReq.result;
            if (cursor && toDelete > 0) {
              cursor.delete();
              toDelete -= 1;
              cursor.continue();
            }
          };
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/** 判斷是否為值得永久快取的雲端不可變資產網址（涵蓋 Supabase Storage 與 Cloudflare R2 公開檔案） */
export function isCacheableRemoteAssetUrl(url: string | null | undefined): boolean {
  if (!url || !/^https?:\/\//i.test(url)) return false;
  if (url.includes('/storage/v1/object/')) return true;
  if (url.includes('.r2.dev/')) return true;
  return /\.(?:png|jpe?g|webp|pdf)(?:[?#]|$)/i.test(url);
}

/**
 * 優先從本機 IndexedDB 讀取二進位 Blob；未命中時才經網路下載並自動寫入本機永久快取。
 * 同時間多個元件請求同一份 PDF／底圖時，自動合併為單一次網路下載。
 */
export async function getOrFetchCachedBlob(url: string): Promise<Blob | null> {
  if (!/^https?:\/\//i.test(url)) return null;

  const inflight = inflightBlobFetches.get(url);
  if (inflight) return inflight;

  const task = (async (): Promise<Blob | null> => {
    const localBlob = await readBlobFromIdb(url);
    if (localBlob) return localBlob;

    try {
      const resp = await fetch(url, { mode: 'cors', credentials: 'omit' });
      if (!resp.ok) return null;
      const blob = await resp.blob();
      if (blob.size > 0) {
        void writeBlobToIdb(url, blob);
      }
      return blob;
    } catch {
      return null;
    } finally {
      inflightBlobFetches.delete(url);
    }
  })();

  inflightBlobFetches.set(url, task);
  return task;
}

/** 同步檢查記憶體內是否已有 Object URL（0ms 零閃爍） */
export function peekCachedAssetObjectUrl(url: string): string | null {
  return memoryObjectUrlCache.get(url) ?? null;
}

/** 取得本機快取之 Object URL（若快取或 fetch 失敗則自動安全回退原網址） */
export async function getOrFetchCachedObjectUrl(url: string): Promise<string> {
  const existing = memoryObjectUrlCache.get(url);
  if (existing) return existing;
  const blob = await getOrFetchCachedBlob(url);
  if (!blob) return url;
  const objUrl = URL.createObjectURL(blob);
  memoryObjectUrlCache.set(url, objUrl);
  return objUrl;
}
