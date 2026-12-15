import { useEffect, useRef, useState } from 'react';
import { Lock, Pause, Play, RotateCcw, Timer, Unlock } from 'lucide-react';
import type { ClassroomControlState } from '@/core/storage';

export interface ClassroomControlPopoverProps {
  state: ClassroomControlState;
  onChangeState: (next: ClassroomControlState) => void;
}

const PRESET_MINUTES = [1, 3, 5, 10] as const;

export function formatSecondsClock(totalSec: number): string {
  const safe = Math.max(0, Math.ceil(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function formatRemainingSeconds(
  endsAt: number | null,
  nowMs: number,
  pausedRemainingSec?: number | null,
): string | null {
  if (typeof pausedRemainingSec === 'number' && pausedRemainingSec >= 0) {
    return formatSecondsClock(pausedRemainingSec);
  }
  if (!endsAt) return null;
  const sec = Math.max(0, Math.ceil((endsAt - nowMs) / 1000));
  return formatSecondsClock(sec);
}

/**
 * 老師課堂節奏控制（互動課堂專用）：
 * - 一鍵暫停全班作答（Freeze Screen 鎖筆），並可自選「鎖屏時是否同時暫停倒數計時」
 * - 全班同步倒數計時器（支援隨時暫停 Pause / 繼續 Resume / 重設）
 */
export function ClassroomControlPopover({
  state,
  onChangeState,
}: ClassroomControlPopoverProps) {
  const [open, setOpen] = useState(false);
  const [customMin, setCustomMin] = useState('2');
  const [pauseTimerOnFreeze, setPauseTimerOnFreeze] = useState(true);
  const [freezeMsg, setFreezeMsg] = useState(
    state.freezeMessage || '老師暫停作答中，請抬頭聆聽講解。',
  );
  const [nowMs, setNowMs] = useState(() => Date.now());
  const boxRef = useRef<HTMLDivElement>(null);

  const isPaused =
    typeof state.timerPausedRemainingSec === 'number' && state.timerPausedRemainingSec >= 0;
  const timerRunning = Boolean(!isPaused && state.timerEndsAt && state.timerEndsAt > nowMs);
  const hasAnyTimer = isPaused || Boolean(state.timerEndsAt);

  useEffect(() => {
    if (!state.timerEndsAt || isPaused) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [state.timerEndsAt, isPaused]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  const remainingText = formatRemainingSeconds(
    state.timerEndsAt,
    nowMs,
    state.timerPausedRemainingSec,
  );

  const toggleFreeze = () => {
    const nextFrozen = !state.frozen;
    const now = Date.now();
    let nextEndsAt = state.timerEndsAt;
    let nextPaused = state.timerPausedRemainingSec ?? null;

    if (nextFrozen && pauseTimerOnFreeze && state.timerEndsAt && state.timerEndsAt > now) {
      // 鎖屏時同時暫停倒數
      nextPaused = Math.max(0, Math.ceil((state.timerEndsAt - now) / 1000));
      nextEndsAt = null;
    } else if (!nextFrozen && pauseTimerOnFreeze && typeof nextPaused === 'number' && nextPaused > 0) {
      // 解鎖時自動恢復剛剛暫停的倒數
      nextEndsAt = now + nextPaused * 1000;
      nextPaused = null;
    }

    setNowMs(now);
    onChangeState({
      ...state,
      frozen: nextFrozen,
      freezeMessage: freezeMsg.trim() || '老師暫停作答中，請抬頭聆聽講解。',
      timerEndsAt: nextEndsAt,
      timerPausedRemainingSec: nextPaused,
    });
  };

  const startTimerMinutes = (minutes: number) => {
    if (!Number.isFinite(minutes) || minutes <= 0) return;
    const sec = Math.round(minutes * 60);
    const now = Date.now();
    setNowMs(now);
    onChangeState({
      ...state,
      timerEndsAt: now + sec * 1000,
      timerDurationSec: sec,
      timerPausedRemainingSec: null,
    });
  };

  const togglePauseTimer = () => {
    const now = Date.now();
    setNowMs(now);
    if (isPaused) {
      const rem = state.timerPausedRemainingSec ?? 0;
      if (rem <= 0) {
        onChangeState({ ...state, timerEndsAt: null, timerPausedRemainingSec: null });
        return;
      }
      onChangeState({
        ...state,
        timerEndsAt: now + rem * 1000,
        timerPausedRemainingSec: null,
      });
    } else if (state.timerEndsAt) {
      const rem = Math.max(0, Math.ceil((state.timerEndsAt - now) / 1000));
      onChangeState({
        ...state,
        timerEndsAt: null,
        timerPausedRemainingSec: rem,
      });
    }
  };

  const clearTimer = () => {
    onChangeState({
      ...state,
      timerEndsAt: null,
      timerDurationSec: undefined,
      timerPausedRemainingSec: null,
    });
  };

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="課堂節奏控制：一鍵鎖筆暫停作答與全班倒數計時器"
        className={`inline-flex items-center gap-1.5 rounded-[8px] border px-2.5 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition active:scale-[0.99] ${
          state.frozen
            ? 'border-[#B55647] bg-[#B55647] text-white'
            : timerRunning || isPaused
              ? 'border-[#537B9C] bg-[#EEF3F7] text-[#355570]'
              : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:border-[#BDBDB4] hover:bg-[#F7F7F4]'
        }`}
      >
        {state.frozen ? (
          <Lock className="h-3.5 w-3.5" />
        ) : isPaused ? (
          <Pause className="h-3.5 w-3.5 text-[#537B9C]" />
        ) : (
          <Timer className="h-3.5 w-3.5 text-[#537B9C]" />
        )}
        <span className="hidden sm:inline">
          {state.frozen
            ? '全班已鎖筆'
            : isPaused && remainingText
              ? `暫停 ${remainingText}`
              : remainingText
                ? remainingText
                : '鎖筆／計時'}
        </span>
        {state.frozen && remainingText && (
          <span className="font-mono text-[11px] opacity-90">
            {isPaused ? `⏸ ${remainingText}` : remainingText}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute top-full right-0 z-50 mt-1.5 w-76 rounded-xl border border-[#E6E5DF] bg-white p-3.5 shadow-xl">
          {/* 1. 一鍵鎖筆 */}
          <div className="border-b border-dashed border-[#E6E5DF] pb-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-[#272A27]">一鍵暫停全班作答（鎖筆）</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                  state.frozen
                    ? 'bg-[#FCF6F5] text-[#B55647]'
                    : 'bg-[#EDF3EF] text-[#4A6B57]'
                }`}
              >
                {state.frozen ? '鎖定中' : '自由作答中'}
              </span>
            </div>
            <input
              type="text"
              value={freezeMsg}
              onChange={(e) => setFreezeMsg(e.target.value)}
              placeholder="輸入學生畫面提示語…"
              className="mb-2 w-full rounded-[7px] border border-[#DCDCD5] bg-[#F8F9F7] px-2.5 py-1.5 text-xs text-[#272A27] outline-none focus:border-[#537B9C] focus:bg-white"
            />
            <label className="mb-2.5 flex cursor-pointer items-center gap-2 text-[11px] font-medium text-[#4A4D4A]">
              <input
                type="checkbox"
                checked={pauseTimerOnFreeze}
                onChange={(e) => setPauseTimerOnFreeze(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#537B9C]"
              />
              <span>鎖屏時同時暫停倒數計時（解鎖後自動繼續）</span>
            </label>
            <button
              type="button"
              onClick={toggleFreeze}
              className={`inline-flex w-full items-center justify-center gap-1.5 rounded-[8px] px-3 py-2 text-xs font-bold text-white shadow-2xs transition ${
                state.frozen
                  ? 'bg-[#6E8F7B] hover:bg-[#5B7A67]'
                  : 'bg-[#B55647] hover:bg-[#9E473A]'
              }`}
            >
              {state.frozen ? (
                <>
                  <Unlock className="h-3.5 w-3.5" />
                  恢復全班作答（解鎖）
                </>
              ) : (
                <>
                  <Lock className="h-3.5 w-3.5" />
                  立即鎖定全班畫布
                </>
              )}
            </button>
          </div>

          {/* 2. 全班同步倒數計時（含暫停／繼續） */}
          <div className="pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold text-[#272A27]">全班同步倒數計時</span>
              {remainingText && (
                <span className="font-mono text-xs font-bold text-[#537B9C]">
                  {isPaused ? `⏸ 暫停 ${remainingText}` : `剩餘 ${remainingText}`}
                </span>
              )}
            </div>

            {hasAnyTimer && (
              <div className="mb-2 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={togglePauseTimer}
                  className={`inline-flex flex-1 items-center justify-center gap-1 rounded-[7px] px-3 py-1.5 text-xs font-bold text-white transition ${
                    isPaused
                      ? 'bg-[#6E8F7B] hover:bg-[#5B7A67]'
                      : 'bg-[#6C7278] hover:bg-[#5B6167]'
                  }`}
                >
                  {isPaused ? (
                    <>
                      <Play className="h-3.5 w-3.5" />
                      繼續倒數
                    </>
                  ) : (
                    <>
                      <Pause className="h-3.5 w-3.5" />
                      暫停計時
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={clearTimer}
                  title="清除計時器"
                  className="inline-flex items-center gap-1 rounded-[7px] border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#4A4D4A] hover:bg-[#FCF6F5] hover:text-[#B55647]"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  清除
                </button>
              </div>
            )}

            <div className="grid grid-cols-4 gap-1.5">
              {PRESET_MINUTES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => startTimerMinutes(m)}
                  className="rounded-[7px] border border-[#DCDCD5] bg-[#F8F9F7] py-1.5 text-xs font-bold text-[#272A27] transition hover:border-[#537B9C] hover:bg-white"
                >
                  {m} 分鐘
                </button>
              ))}
            </div>

            <div className="mt-2 flex items-center gap-1.5">
              <input
                type="number"
                min={0.5}
                max={90}
                step={0.5}
                value={customMin}
                onChange={(e) => setCustomMin(e.target.value)}
                className="w-16 rounded-[7px] border border-[#DCDCD5] bg-white px-2 py-1.5 text-center font-mono text-xs font-bold text-[#272A27] outline-none focus:border-[#537B9C]"
              />
              <span className="text-xs text-[#4A4D4A]">分鐘</span>
              <button
                type="button"
                onClick={() => startTimerMinutes(Number(customMin))}
                className="inline-flex flex-1 items-center justify-center gap-1 rounded-[7px] bg-[#537B9C] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#456987]"
              >
                <Play className="h-3 w-3" />
                開始新計時
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
