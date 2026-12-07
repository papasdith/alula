import type { AnswerZone, NormalizedRect } from '@/core';
import { ClipboardList } from 'lucide-react';

interface AnswerZoneOverlayProps {
  zones: AnswerZone[];
  selectedZoneId: string | null;
  viewingSchemeZoneId: string | null;
  isZoneMode: boolean;
  draftZoneRect: NormalizedRect | null;
  onSelectZone: (zoneId: string) => void;
  onToggleScheme: (zoneId: string) => void;
}

export function AnswerZoneOverlay({
  zones,
  selectedZoneId,
  viewingSchemeZoneId,
  isZoneMode,
  draftZoneRect,
  onSelectZone,
  onToggleScheme,
}: AnswerZoneOverlayProps) {
  return (
    <div className="pointer-events-none absolute inset-0 z-20">
      {zones.map((zone) => {
        const isSelected = selectedZoneId === zone.id;
        const isSchemeOpen = viewingSchemeZoneId === zone.id;
        const hasScheme = Boolean(zone.markingScheme?.text?.trim());

        return (
          <div
            key={zone.id}
            style={{
              left: `${zone.x * 100}%`,
              top: `${zone.y * 100}%`,
              width: `${zone.w * 100}%`,
              height: `${zone.h * 100}%`,
            }}
            className={`absolute rounded-xl border-2 transition ${
              isSelected
                ? 'border-indigo-600 bg-indigo-500/10'
                : isZoneMode
                  ? 'border-indigo-400 bg-indigo-500/5'
                  : 'border-dashed border-indigo-300/80'
            }`}
          >
            <div className="pointer-events-auto absolute -top-3.5 left-2 flex items-center gap-1">
              <button
                type="button"
                onClick={() => onSelectZone(zone.id)}
                className="rounded-lg bg-indigo-600 px-2 py-0.5 text-[11px] font-extrabold text-white shadow-sm transition hover:bg-indigo-700"
              >
                {zone.label} · {zone.maxScore}分
              </button>

              <button
                type="button"
                onClick={() => onToggleScheme(zone.id)}
                title="開啟／收起此題評分準則（Marking Scheme）"
                className={`inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-bold shadow-sm transition ${
                  isSchemeOpen
                    ? 'bg-amber-600 text-white'
                    : hasScheme
                      ? 'bg-amber-100 text-amber-900 ring-1 ring-amber-300 hover:bg-amber-200'
                      : 'bg-white/95 text-slate-600 ring-1 ring-slate-300 hover:bg-slate-100'
                }`}
              >
                <ClipboardList className="h-3 w-3" />
                評分準則
              </button>
            </div>
          </div>
        );
      })}

      {draftZoneRect && (
        <div
          style={{
            left: `${draftZoneRect.x * 100}%`,
            top: `${draftZoneRect.y * 100}%`,
            width: `${draftZoneRect.w * 100}%`,
            height: `${draftZoneRect.h * 100}%`,
          }}
          className="absolute rounded-xl border-2 border-indigo-600 bg-indigo-500/15"
        />
      )}
    </div>
  );
}
