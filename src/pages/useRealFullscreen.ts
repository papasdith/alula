import { useCallback, useEffect } from 'react';
import {
  enterRealFullscreen,
  exitRealFullscreen,
  isBrowserFullscreenActive,
  subscribeFullscreenChange,
} from '@/canvas/fullscreenHelper';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

/**
 * 結合瀏覽器真正 Fullscreen API 與 100dvh 滿版沉浸層：
 * - Mac / 電腦 / 支援的平板：進入真正作業系統全螢幕（隱藏瀏覽器分頁與網址列）
 * - 若舊版 iPad Safari 限制非影片全螢幕，自動退回 100dvh 滿版模式並提示加入主畫面
 */
export function useRealFullscreen() {
  const isZenMode = useWorkspaceStore((s) => s.isZenMode);
  const setZenMode = useWorkspaceStore((s) => s.setZenMode);
  const showToast = useWorkspaceStore((s) => s.showToast);

  useEffect(() => {
    return subscribeFullscreenChange((active) => {
      // 當用戶按 Esc 退出瀏覽器真全螢幕時同步恢復導航列
      if (!active) {
        setZenMode(false);
      }
    });
  }, [setZenMode]);

  const toggleFullscreen = useCallback(async () => {
    if (!isZenMode) {
      setZenMode(true);
      const nativeOk = await enterRealFullscreen();
      if (!nativeOk) {
        showToast(
          '已進入滿版專注模式（iPad Safari 如需隱藏網址列，可點「分享 → 加入主畫面」）',
          'info',
        );
      }
    } else {
      setZenMode(false);
      if (isBrowserFullscreenActive()) {
        await exitRealFullscreen();
      }
    }
  }, [isZenMode, setZenMode, showToast]);

  return { isFullscreen: isZenMode, toggleFullscreen };
}
