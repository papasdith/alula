import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { BookOpen, Rows3, ZoomIn, ZoomOut } from 'lucide-react';
import type { Page } from '@/core';

function clampZoom(z: number): number {
  return Math.min(3, Math.max(0.5, Number(z.toFixed(2))));
}

export type PageViewMode = 'single' | 'scroll';

/** 記住使用者偏好的翻頁／連續捲動模式（跨功課自動保存） */
export function usePageViewMode(
  storageKey = 'alula_page_view_mode_v1',
): [PageViewMode, (next: PageViewMode) => void] {
  const [mode, setModeState] = useState<PageViewMode>(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved === 'scroll' ? 'scroll' : 'single';
    } catch {
      return 'single';
    }
  });

  const setMode = useCallback(
    (next: PageViewMode) => {
      setModeState(next);
      try {
        window.localStorage.setItem(storageKey, next);
      } catch {
        // 忽略無痕模式儲存限制
      }
    },
    [storageKey],
  );

  return [mode, setMode];
}

export interface PageViewModeToggleProps {
  mode: PageViewMode;
  onChange: (next: PageViewMode) => void;
  compact?: boolean;
}

/** 精簡切換膠囊：[單頁 | 捲動] */
export function PageViewModeToggle({ mode, onChange, compact = false }: PageViewModeToggleProps) {
  return (
    <div
      className="inline-flex shrink-0 items-center rounded-xl border border-[#E7DFD1] bg-white p-0.5 text-[11px] font-bold"
      title="切換單頁翻頁或連續垂直捲動閱讀／批改"
    >
      <button
        type="button"
        onClick={() => onChange('single')}
        className={`inline-flex items-center gap-1 rounded-lg transition ${
          compact ? 'px-1.5 py-0.5' : 'px-2 py-1'
        } ${
          mode === 'single'
            ? 'bg-[#6C7278] text-white shadow-2xs'
            : 'text-[#8C7A6B] hover:bg-[#F6F2EA] hover:text-[#1C1917]'
        }`}
      >
        <BookOpen className="h-3 w-3" />
        <span>單頁</span>
      </button>
      <button
        type="button"
        onClick={() => onChange('scroll')}
        className={`inline-flex items-center gap-1 rounded-lg transition ${
          compact ? 'px-1.5 py-0.5' : 'px-2 py-1'
        } ${
          mode === 'scroll'
            ? 'bg-[#6C7278] text-white shadow-2xs'
            : 'text-[#8C7A6B] hover:bg-[#F6F2EA] hover:text-[#1C1917]'
        }`}
      >
        <Rows3 className="h-3 w-3" />
        <span>捲動</span>
      </button>
    </div>
  );
}

interface ScrollPageSlotProps {
  page: Page;
  pageIndex: number;
  totalPages: number;
  isCurrent: boolean;
  rootEl: HTMLDivElement | null;
  onBecomeVisible: (pageId: string) => void;
  registerSlotRef: (pageId: string, el: HTMLDivElement | null) => void;
  children: ReactNode;
}

/**
 * 單頁懶加載容器：
 * - 畫面附近（上下 900px 緩衝）自動掛載完整 WorksheetBoard 畫布（可書寫、貼紙、評分）
 * - 遠離畫面時自動卸載成輕量紙張佔位框，12 頁長卷於 iPad 上亦維持流暢低記憶體
 */
function ScrollPageSlot({
  page,
  pageIndex,
  totalPages,
  isCurrent,
  rootEl,
  onBecomeVisible,
  registerSlotRef,
  children,
}: ScrollPageSlotProps) {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const [mounted, setMounted] = useState(pageIndex <= 1 || isCurrent);

  // 當外部跳頁／跳題指定此頁為目前頁時，立即掛載畫布以便精準對準題目框
  useEffect(() => {
    if (isCurrent) setMounted(true);
  }, [isCurrent]);

  const setRef = useCallback(
    (el: HTMLDivElement | null) => {
      slotRef.current = el;
      registerSlotRef(page.id, el);
    },
    [page.id, registerSlotRef],
  );

  // 掛載區間偵測（提前 900px 預載，捲動零閃爍）
  useEffect(() => {
    const el = slotRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setMounted(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setMounted(true);
          } else {
            setMounted(false);
          }
        }
      },
      { root: rootEl, rootMargin: '900px 0px', threshold: 0.01 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootEl]);

  // 追蹤目前視窗焦點頁（更新頂部頁碼指示器）
  useEffect(() => {
    const el = slotRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.35) {
            onBecomeVisible(page.id);
          }
        }
      },
      { root: rootEl, threshold: [0.35, 0.6] },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [rootEl, page.id, onBecomeVisible]);

  return (
    <div ref={setRef} className="w-full scroll-mt-3">
      <div className="mb-1 flex items-center justify-center">
        <span
          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold tabular-nums transition ${
            isCurrent
              ? 'bg-[#6C7278] text-white'
              : 'bg-[#EBE4D6]/85 text-[#6E6259]'
          }`}
        >
          第 {pageIndex + 1} / {totalPages} 頁
        </span>
      </div>
      {mounted ? (
        children
      ) : (
        <div className="mx-auto w-full max-w-[920px] px-2">
          <div
            style={{ aspectRatio: `${Math.max(1, page.width)} / ${Math.max(1, page.height)}` }}
            className="flex w-full items-center justify-center rounded-xl bg-white/85 text-xs font-bold text-[#8C7A6B] shadow-xs ring-1 ring-slate-200/80"
          >
            第 {pageIndex + 1} 頁
          </div>
        </div>
      )}
    </div>
  );
}

export interface ScrollPagesStackProps {
  pages: Page[];
  activePageId: string | null;
  zoom: number;
  onZoomChange: (nextZoom: number) => void;
  zoomPillSide?: 'left' | 'right';
  isFullscreen?: boolean;
  /** 當外部點擊頂部頁碼切換時，傳遞遞增數字觸發平滑捲動至 activePageId */
  scrollToActiveNonce?: number;
  onVisiblePageChange?: (pageId: string) => void;
  renderPage: (page: Page, pageIndex: number) => ReactNode;
}

/**
 * 連續垂直捲動多頁容器（支援批改模式、唯讀查簿頁與學生作答頁共用）
 */
export function ScrollPagesStack({
  pages,
  activePageId,
  zoom,
  onZoomChange,
  zoomPillSide = 'right',
  isFullscreen = false,
  scrollToActiveNonce = 0,
  onVisiblePageChange,
  renderPage,
}: ScrollPagesStackProps) {
  const [scrollerEl, setScrollerEl] = useState<HTMLDivElement | null>(null);
  const slotMapRef = useRef<Map<string, HTMLDivElement>>(new Map());
  const suppressVisibleUntilRef = useRef<number>(0);

  const registerSlotRef = useCallback((pageId: string, el: HTMLDivElement | null) => {
    if (el) slotMapRef.current.set(pageId, el);
    else slotMapRef.current.delete(pageId);
  }, []);

  const handleBecomeVisible = useCallback(
    (pageId: string) => {
      if (Date.now() < suppressVisibleUntilRef.current) return;
      onVisiblePageChange?.(pageId);
    },
    [onVisiblePageChange],
  );

  const hasInitialScrolledRef = useRef(false);

  // 初次掛載（例如從 Matrix 點擊某學生第 6 頁進入批改頁）時，直接定位到該目標頁，避免停留在第 1 頁
  useEffect(() => {
    if (hasInitialScrolledRef.current || !activePageId || pages.length <= 1) return;
    hasInitialScrolledRef.current = true;
    if (pages[0]?.id === activePageId) return;
    suppressVisibleUntilRef.current = Date.now() + 800;
    const raf = window.requestAnimationFrame(() => {
      const target = slotMapRef.current.get(activePageId);
      if (target) {
        target.scrollIntoView({ behavior: 'auto', block: 'start' });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [activePageId, pages]);

  // 外部點擊「上一頁／下一頁」、新增筆記頁或跳題時平滑捲動到目標頁
  useEffect(() => {
    if (!scrollToActiveNonce || !activePageId) return;
    suppressVisibleUntilRef.current = Date.now() + 750;
    const raf = window.requestAnimationFrame(() => {
      const target = slotMapRef.current.get(activePageId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [scrollToActiveNonce, activePageId]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F6F2EA]">
      <div
        ref={setScrollerEl}
        className={`flex-1 overflow-auto overscroll-none [-webkit-overflow-scrolling:touch] ${
          isFullscreen ? 'px-1 pt-2 pb-28' : 'px-2 pt-3 pb-36'
        }`}
      >
        <div className="flex flex-col gap-5">
          {pages.map((page, idx) => (
            <ScrollPageSlot
              key={page.id}
              page={page}
              pageIndex={idx}
              totalPages={pages.length}
              isCurrent={page.id === activePageId}
              rootEl={scrollerEl}
              onBecomeVisible={handleBecomeVisible}
              registerSlotRef={registerSlotRef}
            >
              {renderPage(page, idx)}
            </ScrollPageSlot>
          ))}
        </div>
      </div>

      {/* 共用懸浮縮放膠囊（iPad 窄屏自動移至右上角避開底部工具箱，寬屏貼底左右角，絕不重疊） */}
      <div
        className={`absolute top-2.5 right-2.5 z-25 flex items-center gap-0.5 rounded-full border border-[#E6E5DF] bg-white/92 px-1 py-0.5 text-[11px] font-bold text-[#2F3330] shadow-md backdrop-blur-md xl:top-auto xl:bottom-2.5 ${
          zoomPillSide === 'left' ? 'xl:right-auto xl:left-2.5' : 'xl:right-2.5'
        }`}
      >
        <button
          type="button"
          onClick={() => onZoomChange(clampZoom(zoom - 0.25))}
          title="縮小紙張"
          className="rounded-full p-1 transition hover:bg-slate-200/70"
        >
          <ZoomOut className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(1)}
          title="一鍵還原 100% 適應寬度"
          className="min-w-10 rounded-full px-1 py-0.5 text-center tabular-nums transition hover:bg-[#EBF2F7]"
        >
          {Math.round(zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => onZoomChange(clampZoom(zoom + 0.25))}
          title="放大紙張"
          className="rounded-full p-1 transition hover:bg-slate-200/70"
        >
          <ZoomIn className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
