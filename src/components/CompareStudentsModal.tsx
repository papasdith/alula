import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, Columns2, Eye, EyeOff, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import {
  formatCleanStudentLabel,
  type AnswerZone,
  type Page,
  type StudentDoc,
  type StudentPageData,
} from '@/core';
import { LivePageThumbnail } from '@/canvas/LivePageThumbnail';

export interface CompareStudentsModalProps {
  students: StudentDoc[];
  orderedPages: Array<{ page: Page; shortLabel: string }>;
  orderedZones?: AnswerZone[];
  studentPageData: StudentPageData[];
  initialPageId?: string | null;
  /** 若從「按題總覽」開啟，預設裁切聚焦該題答題框，並允許隨時切換整頁或跳題 */
  initialCropZone?: AnswerZone | null;
  defaultAnonymous?: boolean;
  onClose: () => void;
}

const ANON_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

/**
 * 課堂匿名多生並排對比講評視窗（支援 2–6 位同學同場對照）：
 * - 2 位：左右並排；3–4 位：2×2 四宮格；5–6 位：3×2 六宮格
 * - 支援長按 ‹ / › 快速連跳頁／跳題，點擊頁碼或「聚焦 Qx」可即時彈出快速跳轉選單
 */
export function CompareStudentsModal({
  students,
  orderedPages,
  orderedZones = [],
  studentPageData,
  initialPageId,
  initialCropZone = null,
  defaultAnonymous = true,
  onClose,
}: CompareStudentsModalProps) {
  const [anonymous, setAnonymous] = useState(defaultAnonymous);
  const [activeZoneId, setActiveZoneId] = useState<string | null>(initialCropZone?.id ?? null);
  const [focusCropZone, setFocusCropZone] = useState(Boolean(initialCropZone));
  const [pageIdx, setPageIdx] = useState(() => {
    if (!initialPageId) return 0;
    const found = orderedPages.findIndex((item) => item.page.id === initialPageId);
    return found >= 0 ? found : 0;
  });
  const [pageMenuOpen, setPageMenuOpen] = useState(false);
  const [zoneMenuOpen, setZoneMenuOpen] = useState(false);
  const [zoomByStu, setZoomByStu] = useState<Record<string, number>>({});
  const pinchStateRef = useRef<{
    stuId: string;
    startDist: number;
    startZoom: number;
  } | null>(null);

  const getStuZoom = (stuId: string) => zoomByStu[stuId] ?? 1;
  const setStuZoom = (stuId: string, next: number) => {
    const clamped = Math.max(0.75, Math.min(3, Math.round(next * 100) / 100));
    setZoomByStu((prev) => ({ ...prev, [stuId]: clamped }));
  };

  const holdTimerRef = useRef<number | null>(null);
  const holdIntervalRef = useRef<number | null>(null);

  const stopHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdIntervalRef.current !== null) {
      window.clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
  };

  useEffect(() => () => stopHold(), []);

  const stepPage = (delta: -1 | 1) => {
    setPageIdx((i) => Math.max(0, Math.min(orderedPages.length - 1, i + delta)));
  };

  const startHoldStepPage = (delta: -1 | 1) => {
    stopHold();
    holdTimerRef.current = window.setTimeout(() => {
      holdIntervalRef.current = window.setInterval(() => {
        stepPage(delta);
      }, 140);
    }, 320);
  };

  const activeZone = useMemo(
    () => orderedZones.find((z) => z.id === activeZoneId) ?? initialCropZone ?? null,
    [orderedZones, activeZoneId, initialCropZone],
  );

  const selectZone = (zone: AnswerZone) => {
    setActiveZoneId(zone.id);
    setFocusCropZone(true);
    const pIdx = orderedPages.findIndex((item) => item.page.id === zone.pageId);
    if (pIdx >= 0) setPageIdx(pIdx);
    setZoneMenuOpen(false);
  };

  const currentEntry = orderedPages[pageIdx] ?? orderedPages[0] ?? null;

  const gridClass =
    students.length >= 5
      ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
      : 'grid-cols-1 md:grid-cols-2';

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#F4F3EF]">
      {/* 頂部投屏講評控制列 */}
      <header className="safe-top flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E6E5DF] bg-white px-4 py-2.5 shadow-2xs">
        <div className="flex items-center gap-2">
          <Columns2 className="h-4 w-4 text-[#537B9C]" />
          <h2 className="text-sm font-bold text-[#272A27]">
            課堂並排對比講評（{students.length} 位）
          </h2>
          {currentEntry && (
            <span className="rounded-[6px] border border-[#E6E5DF] bg-[#F8F9F7] px-2 py-0.5 text-xs font-bold text-[#4A4D4A]">
              {currentEntry.shortLabel}
            </span>
          )}
        </div>

        {/* 中間：同步翻頁（支援長按快速連跳 ＋ 點擊中間彈出跳頁清單） */}
        {orderedPages.length > 1 && (
          <div className="relative flex items-center gap-1.5">
            <button
              type="button"
              disabled={pageIdx <= 0}
              onClick={() => stepPage(-1)}
              onPointerDown={() => startHoldStepPage(-1)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
              title="上一頁（長按快速連跳）"
              className="rounded-[7px] border border-[#DCDCD5] bg-white p-1.5 text-[#272A27] hover:bg-[#F4F3EF] disabled:opacity-35"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setPageMenuOpen((v) => !v);
                setZoneMenuOpen(false);
              }}
              title="點擊展開快速跳頁選單"
              className="rounded-[7px] border border-[#E6E5DF] bg-[#F8F9F7] px-2.5 py-1 text-xs font-bold tabular-nums text-[#272A27] hover:border-[#537B9C] hover:bg-white"
            >
              第 {pageIdx + 1} / {orderedPages.length} 頁 ▾
            </button>
            <button
              type="button"
              disabled={pageIdx >= orderedPages.length - 1}
              onClick={() => stepPage(1)}
              onPointerDown={() => startHoldStepPage(1)}
              onPointerUp={stopHold}
              onPointerLeave={stopHold}
              onPointerCancel={stopHold}
              title="下一頁（長按快速連跳）"
              className="rounded-[7px] border border-[#DCDCD5] bg-white p-1.5 text-[#272A27] hover:bg-[#F4F3EF] disabled:opacity-35"
            >
              <ChevronRight className="h-4 w-4" />
            </button>

            {pageMenuOpen && (
              <div className="absolute top-full left-1/2 z-50 mt-1.5 max-h-64 w-44 -translate-x-1/2 overflow-y-auto rounded-xl border border-[#E6E5DF] bg-white p-1.5 shadow-xl">
                {orderedPages.map((item, idx) => (
                  <button
                    key={item.page.id}
                    type="button"
                    onClick={() => {
                      setPageIdx(idx);
                      setPageMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold ${
                      idx === pageIdx
                        ? 'bg-[#EEF3F7] text-[#355570]'
                        : 'text-[#272A27] hover:bg-[#F4F3EF]'
                    }`}
                  >
                    <span>{item.shortLabel}</span>
                    <span className="text-[10px] opacity-70">#{idx + 1}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 右側：快速跳題／聚焦題目 ＋ 匿名開關 ＋ 關閉 */}
        <div className="flex flex-wrap items-center gap-2">
          {orderedZones.length > 0 && (
            <div className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  setZoneMenuOpen((v) => !v);
                  setPageMenuOpen(false);
                }}
                title="點擊快速切換題目或切換整頁模式"
                className={`inline-flex items-center gap-1 rounded-[8px] border px-3 py-1.5 text-xs font-bold transition ${
                  focusCropZone && activeZone
                    ? 'border-[#537B9C] bg-[#EEF3F7] text-[#355570]'
                    : 'border-[#DCDCD5] bg-white text-[#272A27] hover:bg-[#F7F7F4]'
                }`}
              >
                {focusCropZone && activeZone ? `聚焦 ${activeZone.label} ▾` : '整頁模式 ▾'}
              </button>

              {zoneMenuOpen && (
                <div className="absolute top-full right-0 z-50 mt-1.5 max-h-72 w-48 overflow-y-auto rounded-xl border border-[#E6E5DF] bg-white p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setFocusCropZone(false);
                      setZoneMenuOpen(false);
                    }}
                    className={`mb-1 flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold ${
                      !focusCropZone
                        ? 'bg-[#EEF3F7] text-[#355570]'
                        : 'text-[#272A27] hover:bg-[#F4F3EF]'
                    }`}
                  >
                    <span>📄 顯示完整頁面</span>
                  </button>
                  <div className="my-1 border-t border-dashed border-[#E6E5DF]" />
                  {orderedZones.map((z) => (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => selectZone(z)}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs font-bold ${
                        focusCropZone && activeZone?.id === z.id
                          ? 'bg-[#EEF3F7] text-[#355570]'
                          : 'text-[#272A27] hover:bg-[#F4F3EF]'
                      }`}
                    >
                      <span>🎯 聚焦 {z.label}</span>
                      <span className="text-[10px] opacity-70">{z.maxScore}分</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setAnonymous((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1.5 text-xs font-bold transition ${
              anonymous
                ? 'border-[#537B9C] bg-[#EEF3F7] text-[#355570]'
                : 'border-[#DCDCD5] bg-white text-[#272A27] hover:bg-[#F7F7F4]'
            }`}
          >
            {anonymous ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            {anonymous ? '匿名保護中' : '顯示真實姓名'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-[8px] bg-[#6C7278] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#5B6167]"
          >
            <X className="h-3.5 w-3.5" />
            結束講評
          </button>
        </div>
      </header>

      {/* 多生並排主舞台（2–6 格自動排版） */}
      <div className={`grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 ${gridClass}`}>
        {students.map((stu, idx) => {
          const pd = currentEntry
            ? (studentPageData.find(
                (item) => item.studentDocId === stu.id && item.pageId === currentEntry.page.id,
              ) ?? null)
            : null;
          const letter = ANON_LETTERS[idx] ?? `#${idx + 1}`;
          const title = anonymous ? `匿名同學 ${letter}` : formatCleanStudentLabel(stu);
          const hasWork = Boolean(
            pd && (pd.studentStrokes.length > 0 || pd.studentTexts.length > 0),
          );
          const stuZoom = getStuZoom(stu.id);
          return (
            <section
              key={stu.id}
              className="flex min-h-[420px] flex-col overflow-hidden rounded-xl border border-[#E6E5DF] bg-white shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#ECEBE6] bg-[#F8F9F7] px-3 py-2">
                <div className="flex items-center gap-2">
                  <span
                    className={`rounded-[5px] px-2 py-0.5 text-[11px] font-bold ${
                      idx % 2 === 0
                        ? 'bg-[#EEF3F7] text-[#355570]'
                        : 'bg-[#EDF3EF] text-[#4A6B57]'
                    }`}
                  >
                    卷 {letter}
                  </span>
                  <span className="text-sm font-bold text-[#272A27]">{title}</span>
                  <span className={`text-[11px] ${hasWork ? 'font-medium text-[#4A6B57]' : 'text-[#7C7E79]'}`}>
                    {hasWork ? '已作答' : '本頁尚未動筆'}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    title="縮小此卷"
                    onClick={() => setStuZoom(stu.id, stuZoom - 0.25)}
                    className="rounded-md border border-[#DCDCD5] bg-white p-1 text-[#383B38] hover:bg-[#F4F3EF]"
                  >
                    <ZoomOut className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    title="還原 100%"
                    onClick={() => setStuZoom(stu.id, 1)}
                    className="min-w-10 rounded-md border border-[#E6E5DF] bg-white px-1.5 py-0.5 text-[10px] font-bold tabular-nums text-[#355570] hover:bg-[#EBF2F7]"
                  >
                    {Math.round(stuZoom * 100)}%
                  </button>
                  <button
                    type="button"
                    title="放大此卷（亦可雙指捏合放大）"
                    onClick={() => setStuZoom(stu.id, stuZoom + 0.25)}
                    className="rounded-md border border-[#DCDCD5] bg-white p-1 text-[#383B38] hover:bg-[#F4F3EF]"
                  >
                    <ZoomIn className="h-3 w-3" />
                  </button>
                  {stuZoom !== 1 && (
                    <button
                      type="button"
                      title="重設縮放"
                      onClick={() => setStuZoom(stu.id, 1)}
                      className="rounded-md p-1 text-[#787872] hover:bg-[#EAE9E3]"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
              <div
                onTouchStart={(e) => {
                  if (e.touches.length === 2) {
                    const dx = e.touches[0].clientX - e.touches[1].clientX;
                    const dy = e.touches[0].clientY - e.touches[1].clientY;
                    pinchStateRef.current = {
                      stuId: stu.id,
                      startDist: Math.hypot(dx, dy) || 1,
                      startZoom: stuZoom,
                    };
                  }
                }}
                onTouchMove={(e) => {
                  const p = pinchStateRef.current;
                  if (e.touches.length === 2 && p && p.stuId === stu.id) {
                    e.preventDefault();
                    const dx = e.touches[0].clientX - e.touches[1].clientX;
                    const dy = e.touches[0].clientY - e.touches[1].clientY;
                    const dist = Math.hypot(dx, dy);
                    setStuZoom(stu.id, p.startZoom * (dist / p.startDist));
                  }
                }}
                onTouchEnd={(e) => {
                  if (e.touches.length < 2) {
                    pinchStateRef.current = null;
                  }
                }}
                onWheel={(e) => {
                  if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    setStuZoom(stu.id, stuZoom + (e.deltaY < 0 ? 0.15 : -0.15));
                  }
                }}
                className="min-h-0 flex-1 overflow-auto bg-[#F4F3EF]/60 p-3"
              >
                {currentEntry ? (
                  <div
                    style={{ width: `${stuZoom * 100}%`, minWidth: '100%' }}
                    className="mx-auto max-w-none overflow-hidden rounded-lg border border-[#E6E5DF] bg-white shadow-sm transition-[width] duration-75"
                  >
                    <LivePageThumbnail
                      page={currentEntry.page}
                      baseImageUrlOverride={pd?.customBaseImageUrl}
                      studentStrokes={pd?.studentStrokes}
                      feedbackStrokes={pd?.feedbackStrokes}
                      correctionStrokes={pd?.correctionStrokes}
                      stickers={pd?.stickers}
                      cropZone={
                        focusCropZone && activeZone?.pageId === currentEntry.page.id
                          ? activeZone
                          : null
                      }
                      highRes
                      className="w-full"
                    />
                  </div>
                ) : (
                  <p className="py-16 text-center text-sm text-[#4A4D4A]">此功課尚未有頁面。</p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
}
