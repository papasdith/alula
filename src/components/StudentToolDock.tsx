import { useRef, useState } from 'react';
import {
  Eraser,
  Hand,
  Highlighter,
  ImagePlus,
  PenTool,
  Redo2,
  Shield,
  Trash2,
  Type,
  Undo2,
} from 'lucide-react';
import {
  STUDENT_HIGHLIGHTER_COLORS,
  STUDENT_INK_COLORS,
  type ToolType,
} from '@/core';

export { STUDENT_HIGHLIGHTER_COLORS, STUDENT_INK_COLORS };

const PEN_WIDTH_PRESETS = [
  { label: '幼', ratio: 0.0024, dotPx: 5 },
  { label: '中', ratio: 0.0034, dotPx: 8 },
  { label: '粗', ratio: 0.0052, dotPx: 12 },
] as const;

const HIGHLIGHTER_WIDTH_PRESETS = [
  { label: '幼', ratio: 0.014, dotPx: 8 },
  { label: '中', ratio: 0.02, dotPx: 11 },
  { label: '粗', ratio: 0.028, dotPx: 14 },
] as const;

export interface StudentToolDockProps {
  activeTool: ToolType;
  color: string;
  highlighterColor: string;
  penWidthRatio: number;
  highlighterWidthRatio: number;
  applePencilOnly: boolean;
  canUndo: boolean;
  canRedo: boolean;
  canClearPage?: boolean;
  onSelectTool: (tool: ToolType) => void;
  onChangeColor: (hex: string) => void;
  onChangeHighlighterColor: (hex: string) => void;
  onChangePenWidth: (ratio: number) => void;
  onChangeHighlighterWidth: (ratio: number) => void;
  onToggleApplePencilOnly: () => void;
  onUploadImage?: (file: File) => Promise<void>;
  onClearPage?: () => void;
  onUndo: () => void;
  onRedo: () => void;
}

/**
 * 學生端精簡作答工具列（純作答、零批改字眼）：
 * 保留書寫筆、螢光筆、橡皮擦、復原、重做、捲動瀏覽與防誤觸，減少中學生平板誤觸。
 */
export function StudentToolDock({
  activeTool,
  color,
  highlighterColor,
  penWidthRatio,
  highlighterWidthRatio,
  applePencilOnly,
  canUndo,
  canRedo,
  canClearPage = false,
  onSelectTool,
  onChangeColor,
  onChangeHighlighterColor,
  onChangePenWidth,
  onChangeHighlighterWidth,
  onToggleApplePencilOnly,
  onUploadImage,
  onClearPage,
  onUndo,
  onRedo,
}: StudentToolDockProps) {
  const [openMenu, setOpenMenu] = useState<'pen' | 'highlighter' | null>(null);
  const [uploadingImg, setUploadingImg] = useState(false);
  const imgInputRef = useRef<HTMLInputElement>(null);

  const handlePenClick = () => {
    if (activeTool === 'pen') {
      setOpenMenu((v) => (v === 'pen' ? null : 'pen'));
    } else {
      onSelectTool('pen');
      setOpenMenu(null);
    }
  };

  const handleHighlighterClick = () => {
    if (activeTool === 'highlighter') {
      setOpenMenu((v) => (v === 'highlighter' ? null : 'highlighter'));
    } else {
      onSelectTool('highlighter');
      setOpenMenu(null);
    }
  };

  const handleToolClick = (tool: ToolType) => {
    setOpenMenu(null);
    onSelectTool(tool);
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-4 z-30 flex flex-col items-center gap-2 px-3 pb-[env(safe-area-inset-bottom)]">
      {openMenu === 'pen' && activeTool === 'pen' && (
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-slate-200/90 bg-white/95 px-3.5 py-2 shadow-xl backdrop-blur-xl">
          <div className="flex items-center gap-1.5">
            {STUDENT_INK_COLORS.map((c) => {
              const selected = color.toLowerCase() === c.hex.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  onClick={() => onChangeColor(c.hex)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                    selected ? 'ring-2 ring-[#383B38] ring-offset-2' : 'hover:scale-105'
                  }`}
                >
                  <span
                    className="h-5 w-5 rounded-full border border-black/10"
                    style={{ backgroundColor: c.hex }}
                  />
                </button>
              );
            })}
            {/* 學生自訂筆色調色盤 */}
            <label
              title="自訂顏色（開啟調色盤）"
              className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-2 border-white shadow-xs transition hover:scale-105"
              style={{
                background:
                  'conic-gradient(#EF4444, #F59E0B, #EAB308, #22C55E, #06B6D4, #3B82F6, #A855F7, #EC4899, #EF4444)',
              }}
            >
              <span className="h-2.5 w-2.5 rounded-full border border-white/80 bg-white/90" />
              <input
                type="color"
                aria-label="自訂書寫筆顏色"
                value={color}
                onChange={(e) => onChangeColor(e.target.value)}
                className="sr-only"
              />
            </label>
          </div>

          <div className="h-5 w-px bg-slate-200" />

          <div className="flex items-center gap-1">
            {PEN_WIDTH_PRESETS.map((preset) => {
              const active = Math.abs(penWidthRatio - preset.ratio) < 0.0004;
              return (
                <button
                  key={preset.label}
                  type="button"
                  title={`筆尖${preset.label}`}
                  onClick={() => onChangePenWidth(preset.ratio)}
                  className={`flex h-7 w-7 items-center justify-center rounded-xl transition ${
                    active ? 'bg-[#F2F3F0] text-[#383B38]' : 'text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className="rounded-full"
                    style={{
                      width: `${preset.dotPx}px`,
                      height: `${preset.dotPx}px`,
                      backgroundColor: color,
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {openMenu === 'highlighter' && activeTool === 'highlighter' && (
        <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border border-slate-200/90 bg-white/95 px-3.5 py-2 shadow-xl backdrop-blur-xl">
          <div className="flex items-center gap-1.5">
            {STUDENT_HIGHLIGHTER_COLORS.map((c) => {
              const selected = highlighterColor.toLowerCase() === c.hex.toLowerCase();
              return (
                <button
                  key={c.hex}
                  type="button"
                  title={c.name}
                  onClick={() => onChangeHighlighterColor(c.hex)}
                  className={`flex h-7 w-7 items-center justify-center rounded-full transition ${
                    selected ? 'ring-2 ring-[#383B38] ring-offset-2' : 'hover:scale-105'
                  }`}
                >
                  <span
                    className="h-5 w-5 rounded-full border border-black/10"
                    style={{ backgroundColor: c.hex }}
                  />
                </button>
              );
            })}
            {/* 學生自訂螢光筆調色盤 */}
            <label
              title="自訂顏色（開啟調色盤）"
              className="relative flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-2 border-white shadow-xs transition hover:scale-105"
              style={{
                background:
                  'conic-gradient(#EF4444, #F59E0B, #EAB308, #22C55E, #06B6D4, #3B82F6, #A855F7, #EC4899, #EF4444)',
              }}
            >
              <span className="h-2.5 w-2.5 rounded-full border border-white/80 bg-white/90" />
              <input
                type="color"
                aria-label="自訂螢光筆顏色"
                value={highlighterColor}
                onChange={(e) => onChangeHighlighterColor(e.target.value)}
                className="sr-only"
              />
            </label>
          </div>

          <div className="h-5 w-px bg-slate-200" />

          <div className="flex items-center gap-1">
            {HIGHLIGHTER_WIDTH_PRESETS.map((preset) => {
              const active = Math.abs(highlighterWidthRatio - preset.ratio) < 0.002;
              return (
                <button
                  key={preset.label}
                  type="button"
                  title={`螢光筆${preset.label}`}
                  onClick={() => onChangeHighlighterWidth(preset.ratio)}
                  className={`flex h-7 w-7 items-center justify-center rounded-xl transition ${
                    active ? 'bg-[#F2F3F0] text-[#383B38]' : 'text-slate-500 hover:bg-slate-100'
                  }`}
                >
                  <span
                    className="rounded-full opacity-75"
                    style={{
                      width: `${preset.dotPx}px`,
                      height: `${preset.dotPx}px`,
                      backgroundColor: highlighterColor,
                    }}
                  />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 橡皮擦上下文條：提供一鍵清空本頁（支援復原救回） */}
      {activeTool === 'eraser' && onClearPage && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/95 px-3 py-1.5 shadow-lg backdrop-blur-xl">
          <span className="text-[11px] font-semibold text-[#6E6259]">點劃即可逐筆擦除</span>
          <div className="h-4 w-px bg-[#E7DFD1]" />
          <button
            type="button"
            disabled={!canClearPage}
            onClick={onClearPage}
            title="一鍵清空本頁所有手寫筆跡與文字（可按復原救回）"
            className="inline-flex items-center gap-1 rounded-xl bg-rose-50 px-2.5 py-1 text-[11px] font-bold text-[#B55647] ring-1 ring-rose-200 transition hover:bg-[#B55647] hover:text-white disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" />
            清空本頁
          </button>
        </div>
      )}

      <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-[#E7DFD1] bg-[#FAF6EE]/95 px-2 py-1.5 shadow-[0_10px_30px_rgba(28,25,23,0.12)] backdrop-blur-xl">
        {/* 書寫筆 */}
        <button
          type="button"
          onClick={handlePenClick}
          title="書寫筆（再點可調筆色與粗幼）"
          className={`relative flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
            activeTool === 'pen'
              ? 'bg-[#6C7278] text-white shadow-xs'
              : 'text-[#44403C] hover:bg-[#EFE8DB]'
          }`}
        >
          <PenTool className="h-4 w-4" />
          <span className="hidden sm:inline">書寫筆</span>
          <span
            className="h-2.5 w-2.5 rounded-full border border-white/70"
            style={{ backgroundColor: color }}
          />
        </button>

        {/* 螢光筆 */}
        <button
          type="button"
          onClick={handleHighlighterClick}
          title="螢光筆（再點可調顏色與粗幼）"
          className={`relative flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
            activeTool === 'highlighter'
              ? 'bg-[#6C7278] text-white shadow-xs'
              : 'text-[#44403C] hover:bg-[#EFE8DB]'
          }`}
        >
          <Highlighter className="h-4 w-4" />
          <span className="hidden sm:inline">螢光筆</span>
          <span
            className="h-2.5 w-2.5 rounded-full border border-white/70"
            style={{ backgroundColor: highlighterColor }}
          />
        </button>

        {/* 打字文字框（照顧未帶觸控筆的學生） */}
        <button
          type="button"
          onClick={() => handleToolClick('text')}
          title="文字輸入（點紙張即可打字作答）"
          className={`flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
            activeTool === 'text'
              ? 'bg-[#6C7278] text-white shadow-xs'
              : 'text-[#44403C] hover:bg-[#EFE8DB]'
          }`}
        >
          <Type className="h-4 w-4" />
          <span className="hidden sm:inline">文字</span>
        </button>

        {/* 上載圖片貼紙（學生可拍功課照或貼圖作答，並自由移位與放大縮細） */}
        {onUploadImage && (
          <>
            <button
              type="button"
              disabled={uploadingImg}
              onClick={() => imgInputRef.current?.click()}
              title="上載圖片貼上紙面（貼上後可拖曳移位及放大縮細）"
              className="flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-bold text-[#44403C] transition hover:bg-[#EFE8DB] disabled:opacity-50"
            >
              <ImagePlus className="h-4 w-4" />
              <span className="hidden sm:inline">{uploadingImg ? '上載中…' : '貼圖'}</span>
            </button>
            <input
              ref={imgInputRef}
              type="file"
              accept="image/*"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (!file) return;
                setUploadingImg(true);
                try {
                  await onUploadImage(file);
                } finally {
                  setUploadingImg(false);
                }
              }}
              className="hidden"
            />
          </>
        )}

        {/* 橡皮擦 */}
        <button
          type="button"
          onClick={() => handleToolClick('eraser')}
          title="橡皮擦"
          className={`flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
            activeTool === 'eraser'
              ? 'bg-[#6C7278] text-white shadow-xs'
              : 'text-[#44403C] hover:bg-[#EFE8DB]'
          }`}
        >
          <Eraser className="h-4 w-4" />
          <span className="hidden sm:inline">橡皮擦</span>
        </button>

        {/* 瀏覽／捲動 */}
        <button
          type="button"
          onClick={() => handleToolClick('hand')}
          title="捲動與縮放頁面（免誤觸寫字）"
          className={`flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition ${
            activeTool === 'hand'
              ? 'bg-[#6C7278] text-white shadow-xs'
              : 'text-[#44403C] hover:bg-[#EFE8DB]'
          }`}
        >
          <Hand className="h-4 w-4" />
          <span className="hidden sm:inline">捲動</span>
        </button>

        <div className="mx-1 h-5 w-px bg-slate-200" />

        {/* 復原 / 重做 */}
        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="復原（雙指輕點）"
          className="flex h-10 w-10 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 disabled:opacity-30"
        >
          <Undo2 className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onRedo}
          disabled={!canRedo}
          title="重做（三指輕點）"
          className="flex h-10 w-10 items-center justify-center rounded-full text-slate-700 transition hover:bg-slate-100 disabled:opacity-30"
        >
          <Redo2 className="h-4 w-4" />
        </button>

        <div className="mx-1 h-5 w-px bg-slate-200" />

        {/* 防誤觸（僅接受觸控筆） */}
        <button
          type="button"
          onClick={onToggleApplePencilOnly}
          title={applePencilOnly ? '已開啟防誤觸（僅觸控筆書寫，手指負責捲動）' : '點擊開啟防誤觸模式'}
          className={`flex h-10 items-center gap-1 rounded-full px-2.5 text-xs font-bold transition ${
            applePencilOnly
              ? 'bg-[#EDF3EF] text-[#4A6B57] ring-1 ring-[#CFDCD4]'
              : 'text-slate-500 hover:bg-slate-100'
          }`}
        >
          <Shield className="h-4 w-4" />
          <span className="hidden md:inline">{applePencilOnly ? '防誤觸開' : '防誤觸'}</span>
        </button>
      </div>
    </div>
  );
}
