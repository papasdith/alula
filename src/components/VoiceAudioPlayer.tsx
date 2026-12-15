import { useEffect, useRef, useState } from 'react';
import { ExternalLink, Loader2, Pause, Play } from 'lucide-react';
import { loadAdminStorageConfig, normalizeAppsScriptUrl } from '@/core/storageRouting';

export interface VoiceAudioPlayerProps {
  src: string;
  durationHintSec?: number;
  className?: string;
}

/** 記憶體快取：同一段 Google Drive 錄音只需下載解碼一次，重開氣泡即秒播 */
const driveBlobUrlCache = new Map<string, string>();
const driveBlobPending = new Map<string, Promise<string | null>>();

/**
 * 從 Google Drive 分享網址（uc?id=... 或 /file/d/...）或 Apps Script 串流網址（?action=audio&id=...）擷取 File ID。
 */
export function extractGoogleDriveFileId(url: string): string | null {
  if (!url.includes('drive.google.com') && !url.includes('script.google.com')) return null;
  const byParam = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (byParam?.[1]) return byParam[1];
  const byPath = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (byPath?.[1]) return byPath[1];
  return null;
}

function isAppsScriptAudioUrl(url: string): boolean {
  return url.includes('script.google.com') && /[?&]action=audio\b/.test(url);
}

function base64ToBlobUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'audio/webm' });
  return URL.createObjectURL(blob);
}

async function fetchDriveAudioBlobUrl(streamUrl: string, cacheKey: string): Promise<string | null> {
  const cached = driveBlobUrlCache.get(cacheKey);
  if (cached) return cached;

  const inflight = driveBlobPending.get(cacheKey);
  if (inflight) return inflight;

  const task = (async (): Promise<string | null> => {
    try {
      const resp = await fetch(streamUrl, {
        method: 'GET',
        redirect: 'follow',
        credentials: 'omit',
      });
      if (!resp.ok) return null;
      const data = (await resp.json()) as {
        ok?: boolean;
        mimeType?: string;
        base64?: string;
      };
      if (!data.ok || !data.base64) return null;
      const blobUrl = base64ToBlobUrl(data.base64, data.mimeType || 'audio/webm');
      driveBlobUrlCache.set(cacheKey, blobUrl);
      return blobUrl;
    } catch {
      return null;
    } finally {
      driveBlobPending.delete(cacheKey);
    }
  })();

  driveBlobPending.set(cacheKey, task);
  return task;
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

const SPEED_STEPS = [1, 1.25, 1.5] as const;

/**
 * Alula 專屬溫潤文具風語音評語播放器：
 * - 支援 Supabase Storage、離線 Data URL、以及 Google Apps Script 跨網域音訊串流（`?action=audio&id=...`）。
 * - 若遇到尚未升級 `doGet` 串流功能的舊版 Google Drive 錄音，自動優雅回退至等比縮放對齊的 Drive 嵌入式播放器與新分頁連結。
 */
export function VoiceAudioPlayer({
  src,
  durationHintSec,
  className = '',
}: VoiceAudioPlayerProps) {
  const driveId = extractGoogleDriveFileId(src);
  const needsDriveFetch = Boolean(driveId);

  const [resolvedSrc, setResolvedSrc] = useState<string | null>(() => {
    if (!needsDriveFetch) return src;
    return driveId ? (driveBlobUrlCache.get(driveId) ?? null) : null;
  });
  const [loadingDrive, setLoadingDrive] = useState<boolean>(
    () => needsDriveFetch && !(driveId && driveBlobUrlCache.has(driveId)),
  );
  const [fallbackToIframe, setFallbackToIframe] = useState<boolean>(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(durationHintSec ?? 0);
  const [speedIdx, setSpeedIdx] = useState<number>(0);

  useEffect(() => {
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(durationHintSec ?? 0);

    if (!needsDriveFetch || !driveId) {
      setResolvedSrc(src);
      setLoadingDrive(false);
      setFallbackToIframe(false);
      return;
    }

    const cached = driveBlobUrlCache.get(driveId);
    if (cached) {
      setResolvedSrc(cached);
      setLoadingDrive(false);
      setFallbackToIframe(false);
      return;
    }

    // 決定串流端點：優先用 URL 自帶的 Apps Script 網址；若是舊版 drive.google.com 網址則嘗試本機已設定的 Apps Script
    let streamUrl: string | null = null;
    if (isAppsScriptAudioUrl(src)) {
      streamUrl = src;
    } else {
      const cfg = loadAdminStorageConfig();
      const scriptBase = normalizeAppsScriptUrl(cfg.schoolDriveScriptUrl);
      if (scriptBase) {
        const sep = scriptBase.includes('?') ? '&' : '?';
        streamUrl = `${scriptBase}${sep}action=audio&id=${encodeURIComponent(driveId)}`;
      }
    }

    if (!streamUrl) {
      setResolvedSrc(null);
      setLoadingDrive(false);
      setFallbackToIframe(true);
      return;
    }

    let cancelled = false;
    setLoadingDrive(true);
    setFallbackToIframe(false);

    void fetchDriveAudioBlobUrl(streamUrl, driveId).then((blobUrl) => {
      if (cancelled) return;
      if (blobUrl) {
        setResolvedSrc(blobUrl);
        setFallbackToIframe(false);
      } else {
        setResolvedSrc(null);
        setFallbackToIframe(true);
      }
      setLoadingDrive(false);
    });

    return () => {
      cancelled = true;
    };
  }, [src, driveId, needsDriveFetch, durationHintSec]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      void el.play().catch(() => {
        setIsPlaying(false);
      });
    } else {
      el.pause();
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % SPEED_STEPS.length;
    setSpeedIdx(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = SPEED_STEPS[nextIdx];
    }
  };

  const handleSeek = (nextSec: number) => {
    setCurrentTime(nextSec);
    if (audioRef.current) {
      audioRef.current.currentTime = nextSec;
    }
  };

  // 載入 Google Drive 音訊中
  if (loadingDrive) {
    return (
      <div
        className={`flex items-center gap-2 rounded-xl border border-[#E6E5DF] bg-white px-3 py-2 text-[11px] font-medium text-[#5C666F] ${className}`}
      >
        <Loader2 className="h-3.5 w-3.5 animate-spin text-[#537B9C]" />
        <span>載入語音評語中…</span>
      </div>
    );
  }

  // 回退方案：Apps Script 尚未更新支援 ?action=audio 時，以精準等比縮放呈現 Drive 嵌入式播放器，絕不切頂移位
  if (fallbackToIframe && driveId) {
    const previewUrl = `https://drive.google.com/file/d/${driveId}/preview`;
    const viewUrl = `https://drive.google.com/file/d/${driveId}/view`;
    return (
      <div className={`space-y-1.5 ${className}`}>
        <div className="relative h-[90px] w-full overflow-hidden rounded-xl border border-[#E6E5DF] bg-[#202124]">
          <iframe
            src={previewUrl}
            title="老師語音評語播放器"
            allow="autoplay"
            scrolling="no"
            className="absolute top-0 left-0 h-[164px] w-[182%] origin-top-left scale-[0.55] border-0"
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className="text-[#8A8983]">升級 Apps Script 並重錄可改用原生簡約播放器</span>
          <a
            href={viewUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex shrink-0 items-center gap-1 font-medium text-[#537B9C] hover:underline"
          >
            <ExternalLink className="h-2.5 w-2.5" />
            新分頁收聽
          </a>
        </div>
      </div>
    );
  }

  const effectiveDuration = duration > 0 ? duration : durationHintSec ?? 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, (currentTime / effectiveDuration) * 100) : 0;

  return (
    <div
      className={`flex items-center gap-2.5 rounded-xl border border-[#E6E5DF] bg-white px-2.5 py-2 shadow-2xs ${className}`}
    >
      <audio
        ref={audioRef}
        src={resolvedSrc ?? undefined}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime);
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? '暫停播放' : '播放語音評語'}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#537B9C] text-white shadow-2xs transition hover:bg-[#446785] active:scale-95"
      >
        {isPlaying ? (
          <Pause className="h-3.5 w-3.5 fill-current" />
        ) : (
          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
        )}
      </button>

      <div className="min-w-0 flex-1 space-y-1">
        <div className="relative flex h-3 items-center">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E8ECEF]">
            <div
              className="h-full rounded-full bg-[#537B9C] transition-[width] duration-100"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <input
            type="range"
            min={0}
            max={effectiveDuration || 1}
            step={0.1}
            value={Math.min(currentTime, effectiveDuration || 1)}
            onChange={(e) => handleSeek(Number(e.target.value))}
            aria-label="播放進度"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>
        <div className="flex items-center justify-between text-[10px] font-semibold tabular-nums text-[#6B7278]">
          <span>{formatSec(currentTime)}</span>
          <span>{formatSec(effectiveDuration)}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={cycleSpeed}
        title="切換播放速度"
        className="shrink-0 rounded-md border border-[#D4E0EA] bg-[#EEF3F7] px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#355570] transition hover:bg-[#E2ECF3]"
      >
        {SPEED_STEPS[speedIdx]}×
      </button>
    </div>
  );
}
