import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CornerDownLeft, Hand, Users, X } from 'lucide-react';
import { formatCleanStudentLabel, type StudentDoc } from '@/core';

export interface QuickJumpStudentModalProps {
  open: boolean;
  students: StudentDoc[];
  currentStudentId: string | null;
  anonymousMode: boolean;
  totalMaxScore: number;
  scoreSumByStudentId: Map<string, number | null>;
  onSelectStudent: (studentId: string) => void;
  onClose: () => void;
}

/**
 * Shift + S 快速換學生選單：
 * 支援 ↑ / ↓ 上下選擇學生，按 Enter 即刻切換至該名學生的卷面。
 */
export function QuickJumpStudentModal({
  open,
  students,
  currentStudentId,
  anonymousMode,
  totalMaxScore,
  scoreSumByStudentId,
  onSelectStudent,
  onClose,
}: QuickJumpStudentModalProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  useEffect(() => {
    if (!open) return;
    const initialIdx = currentStudentId
      ? students.findIndex((s) => s.id === currentStudentId)
      : 0;
    setActiveIndex(initialIdx >= 0 ? initialIdx : 0);
  }, [open, currentStudentId, students]);

  useEffect(() => {
    if (!open) return;
    const el = itemRefs.current[activeIndex];
    if (el) {
      el.scrollIntoView({ block: 'nearest' });
    }
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (students.length === 0) return;

      if (e.key === 'ArrowDown' || (e.shiftKey && e.key.toLowerCase() === 's')) {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((idx) => (idx + 1) % students.length);
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        setActiveIndex((idx) => (idx - 1 + students.length) % students.length);
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        const chosen = students[activeIndex];
        if (chosen) {
          onSelectStudent(chosen.id);
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, students, activeIndex, onSelectStudent, onClose]);

  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[125] flex items-start justify-center bg-[#1C1917]/35 px-4 pt-[14vh] backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[68vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#E6E5DF] bg-[#FCFCFA] shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-[#E6E5DF] bg-white px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#EBF2F7] text-[#355570]">
              <Users className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 className="text-xs font-bold text-[#2F3330]">快速切換學生（Shift + S）</h2>
              <p className="text-[10px] text-[#787872]">按 ↑ / ↓ 選擇學生，按 Enter 切換至該生卷面</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉學生快速切換"
            className="rounded-lg p-1 text-[#787872] transition hover:bg-[#F2F2EE] hover:text-[#2F3330]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="overflow-y-auto p-2">
          {students.length === 0 ? (
            <p className="py-6 text-center text-xs text-[#787872]">目前尚未有學生加入此功課。</p>
          ) : (
            <div className="space-y-1">
              {students.map((stu, idx) => {
                const isActive = idx === activeIndex;
                const isCurrent = stu.id === currentStudentId;
                const label = anonymousMode
                  ? `匿名學生 #${idx + 1}`
                  : formatCleanStudentLabel(stu);
                const sum = scoreSumByStudentId.get(stu.id);
                const hasScore = sum !== null && sum !== undefined;
                return (
                  <button
                    key={stu.id}
                    ref={(el) => {
                      itemRefs.current[idx] = el;
                    }}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      onSelectStudent(stu.id);
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs transition ${
                      isActive
                        ? 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#22394D] shadow-2xs'
                        : 'border border-transparent bg-transparent text-[#2F3330] hover:bg-[#F3F3EE]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`truncate font-semibold ${
                          isActive ? 'text-[#22394D]' : 'text-[#2F3330]'
                        }`}
                      >
                        {label}
                      </span>
                      {isCurrent && (
                        <span className="shrink-0 rounded bg-[#EBF2F7] px-1.5 py-0.5 text-[10px] font-semibold text-[#355570]">
                          目前
                        </span>
                      )}
                      {stu.needHelp && (
                        <span
                          title="學生已舉手"
                          className="inline-flex shrink-0 items-center gap-0.5 rounded bg-[#FCF6F5] px-1.5 py-0.5 text-[10px] font-semibold text-[#B55647]"
                        >
                          <Hand className="h-2.5 w-2.5" />
                          舉手
                        </span>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      {totalMaxScore > 0 && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                            hasScore
                              ? 'bg-[#E8F5EE] text-[#2D6A4F]'
                              : 'bg-[#F3F3EE] text-[#787872]'
                          }`}
                        >
                          {hasScore ? `${sum} / ${totalMaxScore}` : `-- / ${totalMaxScore}`}
                        </span>
                      )}
                      {isActive && (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-[#355570]">
                          <CornerDownLeft className="h-3 w-3" />
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#E6E5DF] bg-white px-4 py-2 text-[10px] text-[#787872]">
          <span>共 {students.length} 位學生</span>
          <span className="flex items-center gap-2">
            <span>
              <kbd className="rounded border border-[#DCDCD5] bg-[#F7F7F3] px-1 font-mono">↑↓</kbd> 選擇
            </span>
            <span>
              <kbd className="rounded border border-[#DCDCD5] bg-[#F7F7F3] px-1 font-mono">Enter</kbd> 切換
            </span>
            <span>
              <kbd className="rounded border border-[#DCDCD5] bg-[#F7F7F3] px-1 font-mono">Esc</kbd> 取消
            </span>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
