import { ClipboardList } from 'lucide-react';
import { clampRect01, type AnswerZone, type NormalizedRect } from '@/core';

interface AnswerZoneOverlayProps {
  zones: AnswerZone[];
  selectedZoneId: string | null;
  viewingSchemeZoneId: string | null;
  isZoneMode: boolean;
  /** 批改模式下顯示各題即時分數徽章，且支援直接於左上角輸入數字分數 */
  zoneScoreMap?: ReadonlyMap<string, number | null>;
  onZoneScoreChange?: (zoneId: string, score: number | null) => void;
  /** 學生端唯讀得分呈現（只顯示老師已給分之題框與分色得分標籤，零評分操作） */
  studentReadOnly?: boolean;
  draftZoneRect: NormalizedRect | null;
  onSelectZone: (zoneId: string) => void;
  onToggleScheme: (zoneId: string) => void;
}

/**
 * 答題框選座標層（嚴格綁定在 Paper Container 內部 0%–100%，絕不外凸漂移）：
 * - 每個答題區座標先經 clampRect01 鎖定於紙張範圍內
 * - 題號、直接分數輸入框與「評分準則」膠囊精巧貼於框內左上緣（top-1 left-1.5），絕不遮擋框外上方印刷題目
 */
export function AnswerZoneOverlay({
  zones,
  selectedZoneId,
  viewingSchemeZoneId,
  isZoneMode,
  zoneScoreMap,
  onZoneScoreChange,
  studentReadOnly = false,
  draftZoneRect,
  onSelectZone,
  onToggleScheme,
}: AnswerZoneOverlayProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {zones.map((zone) => {
        const safe = clampRect01(zone);
        const isSelected = selectedZoneId === zone.id;
        const isSchemeOpen = viewingSchemeZoneId === zone.id;
        const hasScheme = Boolean(zone.markingScheme?.text?.trim());
        const earnedScore = zoneScoreMap?.get(zone.id) ?? null;

        if (studentReadOnly) {
          // 學生端未給分前保持 100% 乾淨紙張；已給分只顯示清爽分色小徽章（不畫礙眼大框，零遮字）
          if (earnedScore === null) return null;
          const tone =
            zone.maxScore > 0 && earnedScore >= zone.maxScore
              ? {
                  pill: 'bg-[#F0FDF4]/95 border-[#86EFAC] text-[#15803D]',
                  dot: 'bg-[#16A34A]',
                }
              : earnedScore > 0
                ? {
                    pill: 'bg-[#FFF7ED]/95 border-[#FDBA74] text-[#C2410C]',
                    dot: 'bg-[#EA580C]',
                  }
                : {
                    pill: 'bg-[#FEF2F2]/95 border-[#FCA5A5] text-[#B91C1C]',
                    dot: 'bg-[#D9381E]',
                  };

          return (
            <div
              key={zone.id}
              data-zone-id={zone.id}
              style={{
                left: `${safe.x * 100}%`,
                top: `${safe.y * 100}%`,
                width: `${safe.w * 100}%`,
                height: `${safe.h * 100}%`,
              }}
              className="pointer-events-none absolute"
            >
              <span
                className={`absolute -top-3.5 right-0 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-extrabold shadow-xs backdrop-blur-xs ${tone.pill}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${tone.dot}`} />
                {zone.label} · {earnedScore}/{zone.maxScore}
              </span>
            </div>
          );
        }

        return (
          <div
            key={zone.id}
            data-zone-id={zone.id}
            style={{
              left: `${safe.x * 100}%`,
              top: `${safe.y * 100}%`,
              width: `${safe.w * 100}%`,
              height: `${safe.h * 100}%`,
            }}
            className={`absolute rounded-lg border-2 transition ${
              isSelected || isSchemeOpen
                ? 'border-[#1E3A5F] bg-[#1E3A5F]/5'
                : isZoneMode
                  ? 'border-[#1E3A5F]/65 bg-[#1E3A5F]/4'
                  : 'border-dashed border-[#1E3A5F]/35'
            }`}
          >
            {/* 精巧貼於答題框內左上緣，永不遮蓋上方印刷題幹文字 */}
            <div
              onPointerDown={(e) => e.stopPropagation()}
              onMouseDown={(e) => e.stopPropagation()}
              className="pointer-events-auto absolute top-1 left-1.5 flex flex-wrap items-center gap-1 rounded-lg bg-white/88 px-1 py-0.5 shadow-xs backdrop-blur-sm"
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectZone(zone.id);
                }}
                className="inline-flex items-center gap-1 rounded-md bg-[#1E3A5F] px-1.5 py-0.5 text-[11px] font-bold text-white transition hover:bg-[#162C49]"
              >
                <span>{zone.label}</span>
                {!onZoneScoreChange && <span className="opacity-80">· {zone.maxScore}分</span>}
              </button>

              {/* 批改模式：答題框左上角可直接文字輸入數字分數 */}
              {onZoneScoreChange ? (
                <div
                  className="inline-flex items-center gap-0.5 rounded-md border border-[#95D5B2] bg-[#E8F5EE] px-1.5 py-0.5 text-[11px] font-extrabold text-[#2D6A4F]"
                  title={`直接輸入 ${zone.label} 分數（滿分 ${zone.maxScore} 分）`}
                >
                  <input
                    type="number"
                    min={0}
                    max={zone.maxScore > 0 ? zone.maxScore * 2 : 100}
                    step={0.5}
                    value={earnedScore ?? ''}
                    placeholder="--"
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => {
                      const raw = e.target.value.trim();
                      if (raw === '') {
                        onZoneScoreChange(zone.id, null);
                      } else {
                        const num = Number(raw);
                        if (Number.isFinite(num) && num >= 0) {
                          onZoneScoreChange(zone.id, num);
                        }
                      }
                    }}
                    className="w-9 rounded bg-white/95 px-1 py-0 text-center text-[11px] font-extrabold text-[#2D6A4F] outline-none ring-1 ring-[#95D5B2]/80 focus:ring-[#1E3A5F]"
                  />
                  <span>/{zone.maxScore}</span>
                </div>
              ) : (
                earnedScore !== null && (
                  <span className="rounded-md bg-[#E8F5EE] px-1.5 py-0.5 text-[11px] font-extrabold text-[#2D6A4F] ring-1 ring-[#95D5B2]">
                    {earnedScore}/{zone.maxScore}
                  </span>
                )
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleScheme(zone.id);
                }}
                title="開啟／切換此題評分準則（Marking Scheme）"
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-bold transition ${
                  isSchemeOpen
                    ? 'bg-[#D9381E] text-white'
                    : hasScheme
                      ? 'bg-[#FEF6E7] text-[#9A5B13] ring-1 ring-[#F3D299] hover:bg-[#FCECC8]'
                      : 'bg-white text-slate-600 ring-1 ring-slate-300 hover:bg-slate-100'
                }`}
              >
                <ClipboardList className="h-3 w-3" />
                評分
              </button>
            </div>
          </div>
        );
      })}

      {draftZoneRect && (() => {
        const safeDraft = clampRect01(draftZoneRect);
        return (
          <div
            style={{
              left: `${safeDraft.x * 100}%`,
              top: `${safeDraft.y * 100}%`,
              width: `${safeDraft.w * 100}%`,
              height: `${safeDraft.h * 100}%`,
            }}
            className="absolute rounded-lg border-2 border-[#1E3A5F] bg-[#1E3A5F]/12"
          />
        );
      })()}
    </div>
  );
}
