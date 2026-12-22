import { useRef, useState } from 'react';
import { Calendar, Plus, Trash2 } from 'lucide-react';
import {
  BUILTIN_PRAISE_STICKERS,
  prepareCanvasImageUpload,
  STICKER_PALETTE,
  type CustomBookmarkTag,
  type CustomCommentSticker,
  type CustomScoreSticker,
} from '@/core';
import { useToolStore } from '@/store/useToolStore';

const TYPO_BOX_PRESETS = [
  { label: '小格', ratio: 0.036 },
  { label: '中格', ratio: 0.052 },
  { label: '大格', ratio: 0.068 },
] as const;

interface StickerPalettePopoverProps {
  activeStampId: string;
  isStampToolActive: boolean;
  stickerBgStyle?: 'solid' | 'transparent';
  onChangeStickerBgStyle?: (style: 'solid' | 'transparent') => void;
  customComments: CustomCommentSticker[];
  customScoreStamps: CustomScoreSticker[];
  customBookmarkTags: CustomBookmarkTag[];
  onSelectStamp: (presetId: string) => void;
  onAddCustomComment?: (text: string) => Promise<void>;
  onRemoveCustomComment?: (commentId: string) => Promise<void>;
  onAddCustomScoreStamp?: (label: string, points: number) => Promise<void>;
  onRemoveCustomScoreStamp?: (stampId: string) => Promise<void>;
  onAddCustomBookmarkTag?: (label: string) => Promise<void>;
  onRemoveCustomBookmarkTag?: (tagId: string) => Promise<void>;
}

/**
 * 方式 B 底部「🏷️ 貼紙」抽屜：
 * - 在此點選任何貼紙（符號／分數／書籤／自訂貼紙），會進入跟隨手指或 Apple Pencil 的連續蓋印模式
 * - 符號內含中文老師常用：✓、✓✓（極好）、△（欠詳盡）、✗、？、★
 * - 分數貼紙、🔖 書籤 Tag 與 自訂文字貼紙全部支援老師自訂新增與刪除
 */
export function StickerPalettePopover({
  activeStampId,
  isStampToolActive,
  stickerBgStyle = 'solid',
  onChangeStickerBgStyle,
  customComments,
  customScoreStamps,
  customBookmarkTags,
  onSelectStamp,
  onAddCustomComment,
  onRemoveCustomComment,
  onAddCustomScoreStamp,
  onRemoveCustomScoreStamp,
  onAddCustomBookmarkTag,
  onRemoveCustomBookmarkTag,
}: StickerPalettePopoverProps) {
  const [scoreDraft, setScoreDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [commentDraft, setCommentDraft] = useState('');
  const [addingKind, setAddingKind] = useState<'score' | 'tag' | null>(null);
  const [popoverTab, setPopoverTab] = useState<'grading' | 'praise'>(() =>
    activeStampId.startsWith('praise_') || activeStampId.startsWith('cust_img_')
      ? 'praise'
      : 'grading',
  );
  const [uploadingCustomSticker, setUploadingCustomSticker] = useState(false);
  const customStickerInputRef = useRef<HTMLInputElement>(null);

  const stampDate = useToolStore((s) => s.stampDate);
  const setStampDate = useToolStore((s) => s.setStampDate);
  const typoBoxSizeRatio = useToolStore((s) => s.typoBoxSizeRatio);
  const setTypoBoxSizeRatio = useToolStore((s) => s.setTypoBoxSizeRatio);
  const customImageStickers = useToolStore((s) => s.customImageStickers);
  const addCustomImageSticker = useToolStore((s) => s.addCustomImageSticker);
  const removeCustomImageSticker = useToolStore((s) => s.removeCustomImageSticker);

  const symbols = STICKER_PALETTE.filter(
    (s) =>
      s.category === 'symbol' &&
      s.id !== 'sym_typo_box' &&
      s.id !== 'sym_date_stamp' &&
      !s.id.startsWith('praise_'),
  );
  const defaultScores = STICKER_PALETTE.filter((s) => s.category === 'score');
  const defaultTags = STICKER_PALETTE.filter((s) => s.category === 'tag');

  const handleUploadCustomSticker = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingCustomSticker(true);
    try {
      const prepared = await prepareCanvasImageUpload(file, {
        maxDimPx: 360,
        preserveAlpha: true,
      });
      const created = addCustomImageSticker({
        label: prepared.label,
        imageUrl: prepared.dataUrl,
        aspectRatio: prepared.aspectRatio,
      });
      onSelectStamp(created.id);
    } finally {
      setUploadingCustomSticker(false);
    }
  };

  const handleAddScore = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = scoreDraft.trim();
    if (!raw || !onAddCustomScoreStamp) return;
    const numericMatch = /[+-]?\d+(?:\.\d+)?/.exec(raw);
    const pts = numericMatch ? Number(numericMatch[0]) : 0;
    const label = /^\d/.test(raw) ? `+${raw}` : raw;
    await onAddCustomScoreStamp(label, Number.isFinite(pts) ? pts : 0);
    setScoreDraft('');
    setAddingKind(null);
  };

  const handleAddTag = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = tagDraft.trim();
    if (!raw || !onAddCustomBookmarkTag) return;
    await onAddCustomBookmarkTag(raw);
    setTagDraft('');
    setAddingKind(null);
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = commentDraft.trim();
    if (!raw || !onAddCustomComment) return;
    await onAddCustomComment(raw);
    setCommentDraft('');
  };

  return (
    <div className="pointer-events-auto max-h-[64vh] w-[min(94vw,490px)] space-y-3 overflow-y-auto rounded-3xl border border-slate-200/90 bg-white/96 p-3.5 shadow-2xl backdrop-blur-xl">
      {/* 頂部分頁：將「批改印章」同「讚賞貼紙＆圖片」完全分開，唔會撈亂 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] pb-2">
        <div className="inline-flex items-center rounded-xl border border-[#E6E5DF] bg-[#F3F2EE] p-0.5 text-xs font-extrabold">
          <button
            type="button"
            onClick={() => setPopoverTab('grading')}
            className={`rounded-lg px-3 py-1 transition ${
              popoverTab === 'grading'
                ? 'bg-white text-[#1C1917] shadow-2xs'
                : 'text-[#6E6259] hover:text-[#1C1917]'
            }`}
          >
            🏷️ 批改印章
          </button>
          <button
            type="button"
            onClick={() => setPopoverTab('praise')}
            className={`rounded-lg px-3 py-1 transition ${
              popoverTab === 'praise'
                ? 'bg-white text-[#1C1917] shadow-2xs'
                : 'text-[#6E6259] hover:text-[#1C1917]'
            }`}
          >
            🌟 讚賞圖像貼紙
          </button>
        </div>

        {popoverTab === 'grading' && onChangeStickerBgStyle && (
          <div className="inline-flex items-center rounded-xl border border-[#E7DFD1] bg-[#F6F2EA] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => onChangeStickerBgStyle('solid')}
              className={`rounded-lg px-2 py-0.5 transition ${
                stickerBgStyle === 'solid'
                  ? 'bg-white text-[#1C1917] shadow-2xs'
                  : 'text-[#8C7A6B] hover:text-[#1C1917]'
              }`}
            >
              實色底
            </button>
            <button
              type="button"
              onClick={() => onChangeStickerBgStyle('transparent')}
              className={`rounded-lg px-2 py-0.5 transition ${
                stickerBgStyle === 'transparent'
                  ? 'bg-white text-[#1C1917] shadow-2xs'
                  : 'text-[#8C7A6B] hover:text-[#1C1917]'
              }`}
            >
              透明底
            </button>
          </div>
        )}
      </div>

      {popoverTab === 'praise' ? (
        <div className="space-y-3">
          {/* 靚靚圖像版讚賞貼紙（6 款插畫示範＋老師自訂上載 PNG 貼紙庫） */}
          <div>
            <div className="mb-2 flex items-center justify-between px-1">
              <span className="text-[11px] font-bold text-[#57534E]">
                圖像版讚賞貼紙（貼上後可直接拖曳移位／拉右下角放大縮細）
              </span>
              <button
                type="button"
                disabled={uploadingCustomSticker}
                onClick={() => customStickerInputRef.current?.click()}
                className="inline-flex items-center gap-0.5 rounded-lg bg-[#EBF2F7] px-2.5 py-1 text-[11px] font-extrabold text-[#355570] hover:bg-[#DFEAF2] disabled:opacity-50"
              >
                <Plus className="h-3 w-3" />
                {uploadingCustomSticker ? '處理中…' : '上載自訂貼紙'}
              </button>
              <input
                ref={customStickerInputRef}
                type="file"
                accept="image/*"
                onChange={handleUploadCustomSticker}
                className="hidden"
              />
            </div>
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
              {BUILTIN_PRAISE_STICKERS.map((art) => {
                const active = isStampToolActive && activeStampId === art.id;
                return (
                  <button
                    key={art.id}
                    type="button"
                    onClick={() => onSelectStamp(art.id)}
                    title={art.label}
                    className={`flex flex-col items-center gap-1 rounded-2xl border bg-white p-1.5 transition ${
                      active
                        ? 'scale-105 border-[#383B38] ring-2 ring-[#383B38]/35 shadow-sm'
                        : 'border-[#ECEAE3] hover:scale-105 hover:border-[#C2D4E3]'
                    }`}
                  >
                    <img
                      src={art.imageUrl}
                      alt={art.label}
                      className="h-12 w-12 object-contain"
                    />
                    <span className="w-full truncate text-center text-[10px] font-bold text-[#57534E]">
                      {art.label.split('・')[1] ?? art.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {customImageStickers.length > 0 && (
            <div>
              <p className="mb-1.5 px-1 text-[10px] font-bold tracking-wider text-slate-400">
                我上載的自訂讚賞貼紙（跨功課自動保存）
              </p>
              <div className="flex flex-wrap gap-2.5 pt-1">
                {customImageStickers.map((ci) => {
                  const active = isStampToolActive && activeStampId === ci.id;
                  return (
                    <div key={ci.id} className="relative inline-flex">
                      <button
                        type="button"
                        onClick={() => onSelectStamp(ci.id)}
                        title={ci.label}
                        className={`flex h-14 w-14 items-center justify-center overflow-hidden rounded-2xl border bg-white p-1.5 transition ${
                          active
                            ? 'scale-105 border-[#383B38] ring-2 ring-[#383B38]/40 shadow-xs'
                            : 'border-slate-200 hover:scale-105'
                        }`}
                      >
                        <img src={ci.imageUrl} alt={ci.label} className="max-h-full max-w-full object-contain" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          removeCustomImageSticker(ci.id);
                        }}
                        title="刪除自訂貼紙"
                        aria-label="刪除自訂貼紙"
                        className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-rose-600 text-white shadow-sm ring-2 ring-white transition hover:bg-rose-700 active:scale-95"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
      <>
      {/* 1. 批改符號（✓、✓✓、△、✗、？、★、□ 錯別字框、日期戳） */}
      <div>
        <p className="mb-1 px-1 text-[10px] font-bold tracking-wider text-slate-400">
          批改符號（✓✓ 極好 · △ 尚欠詳盡 · □ 錯別字框）
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          {symbols.map((sp) => {
            const active = isStampToolActive && activeStampId === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => onSelectStamp(sp.id)}
                style={{
                  color: sp.color,
                  backgroundColor: sp.bg,
                  borderColor: active ? '#383B38' : sp.border,
                }}
                className={`min-w-10 rounded-xl border px-3 py-1.5 text-sm font-extrabold transition ${
                  active ? 'scale-105 ring-2 ring-[#383B38]/40 shadow-xs' : 'hover:scale-105'
                }`}
              >
                {sp.label}
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => onSelectStamp('sym_typo_box')}
            title="錯別字正方框（貼上後可自由移位與調整大細）"
            className={`inline-flex min-w-10 items-center justify-center rounded-xl border px-3 py-1.5 text-sm font-extrabold transition ${
              isStampToolActive && activeStampId === 'sym_typo_box'
                ? 'scale-105 border-[#383B38] bg-[#FDECE9] text-[#D9381E] ring-2 ring-[#383B38]/40 shadow-xs'
                : 'border-[#F5B5A9] bg-[#FDECE9]/70 text-[#D9381E] hover:scale-105'
            }`}
          >
            <span className="inline-block h-4 w-4 rounded-[2px] border-2 border-[#D9381E]" />
          </button>

          <button
            type="button"
            onClick={() => onSelectStamp('sym_date_stamp')}
            title="日期戳（點選可修改日期）"
            className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 font-mono text-xs font-extrabold transition ${
              isStampToolActive && activeStampId === 'sym_date_stamp'
                ? 'scale-105 border-[#383B38] bg-[#FDECE9] text-[#D9381E] ring-2 ring-[#383B38]/40 shadow-xs'
                : 'border-[#F5B5A9] bg-[#FDECE9]/70 text-[#D9381E] hover:scale-105'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>{stampDate}</span>
          </button>
        </div>

        {/* 僅在選中「□ 錯別字框」或「日期戳」時於下方顯示對應小微調列，平時零多餘佔位 */}
        {isStampToolActive && activeStampId === 'sym_typo_box' && (
          <div className="mt-1.5 flex items-center gap-1.5 px-1">
            <span className="text-[10px] font-bold text-slate-400">方框預設大細</span>
            <div className="inline-flex items-center rounded-lg border border-[#E6E5DF] bg-[#FAF9F6] p-0.5 text-[10px] font-bold">
              {TYPO_BOX_PRESETS.map((p) => {
                const selected = Math.abs(typoBoxSizeRatio - p.ratio) < 0.004;
                return (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setTypoBoxSizeRatio(p.ratio)}
                    className={`rounded-md px-2 py-0.5 transition ${
                      selected ? 'bg-[#D9381E] text-white' : 'text-[#57534E] hover:bg-white'
                    }`}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {isStampToolActive && activeStampId === 'sym_date_stamp' && (
          <div className="mt-1.5 flex items-center gap-1.5 px-1">
            <span className="text-[10px] font-bold text-slate-400">修改日期</span>
            <input
              type="date"
              value={stampDate}
              onChange={(e) => {
                if (e.target.value) setStampDate(e.target.value);
              }}
              className="rounded-lg border border-[#DCDCD5] bg-white px-2 py-0.5 text-[11px] font-bold text-[#1C1917] outline-none focus:border-[#355570]"
            />
          </div>
        )}
      </div>

      {/* 2. 分數貼紙（支援老師自訂新增如 +0.5、+3、-1） */}
      <div>
        <div className="mb-1 flex items-center justify-between px-1">
          <span className="text-[10px] font-bold tracking-wider text-slate-400">分數貼紙</span>
          {onAddCustomScoreStamp && (
            <button
              type="button"
              onClick={() => setAddingKind(addingKind === 'score' ? null : 'score')}
              className="text-[11px] font-bold text-[#383B38] hover:underline"
            >
              + 自訂分數
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {defaultScores.map((sp) => {
            const active = isStampToolActive && activeStampId === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => onSelectStamp(sp.id)}
                style={{
                  color: sp.color,
                  backgroundColor: sp.bg,
                  borderColor: active ? '#383B38' : sp.border,
                }}
                className={`rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
                  active ? 'scale-105 ring-2 ring-[#383B38]/40' : 'hover:scale-105'
                }`}
              >
                {sp.label}
              </button>
            );
          })}
          {customScoreStamps.map((cs) => {
            const active = isStampToolActive && activeStampId === cs.id;
            return (
              <div
                key={cs.id}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-extrabold transition ${
                  active
                    ? 'border-[#383B38] bg-[#B55647] text-white ring-2 ring-[#383B38]/35'
                    : 'border-[#F5B5A9] bg-[#FDECE9] text-[#B55647]'
                }`}
              >
                <button type="button" onClick={() => onSelectStamp(cs.id)}>
                  {cs.label}
                </button>
                {onRemoveCustomScoreStamp && (
                  <button
                    type="button"
                    onClick={() => void onRemoveCustomScoreStamp(cs.id)}
                    className="opacity-65 hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {addingKind === 'score' && (
          <form onSubmit={handleAddScore} className="mt-1.5 flex gap-1.5">
            <input
              type="text"
              autoFocus
              value={scoreDraft}
              onChange={(e) => setScoreDraft(e.target.value)}
              placeholder="輸入如 +0.5、+3、+4、-1..."
              className="flex-1 rounded-xl border border-slate-300 px-2.5 py-1 text-xs outline-none focus:border-[#383B38]"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#B55647] px-3 py-1 text-xs font-bold text-white hover:bg-[#9E473A]"
            >
              建立
            </button>
          </form>
        )}
      </div>

      {/* 3. 🔖 書籤 Tag（支援老師自訂新增，獨立於分數） */}
      <div>
        <div className="mb-1 flex items-center justify-between px-1">
          <span className="text-[10px] font-bold tracking-wider text-slate-400">
            書籤標籤（可於全班視圖篩選與跳轉）
          </span>
          {onAddCustomBookmarkTag && (
            <button
              type="button"
              onClick={() => setAddingKind(addingKind === 'tag' ? null : 'tag')}
              className="text-[11px] font-bold text-[#383B38] hover:underline"
            >
              + 自訂書籤
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {defaultTags.map((sp) => {
            const active = isStampToolActive && activeStampId === sp.id;
            return (
              <button
                key={sp.id}
                type="button"
                onClick={() => onSelectStamp(sp.id)}
                style={{
                  color: sp.color,
                  backgroundColor: sp.bg,
                  borderColor: active ? '#383B38' : sp.border,
                }}
                className={`rounded-full border px-3 py-1 text-xs font-extrabold transition ${
                  active ? 'scale-105 ring-2 ring-[#383B38]/40' : 'hover:scale-105'
                }`}
              >
                {sp.label}
              </button>
            );
          })}
          {customBookmarkTags.map((ct) => {
            const active = isStampToolActive && activeStampId === ct.id;
            return (
              <div
                key={ct.id}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-extrabold transition ${
                  active
                    ? 'border-[#383B38] bg-[#6C7278] text-white'
                    : 'border-[#B8C9DF] bg-[#F2F3F0] text-[#383B38]'
                }`}
              >
                <button type="button" onClick={() => onSelectStamp(ct.id)}>
                  {ct.label}
                </button>
                {onRemoveCustomBookmarkTag && (
                  <button
                    type="button"
                    onClick={() => void onRemoveCustomBookmarkTag(ct.id)}
                    className="opacity-65 hover:opacity-100"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {addingKind === 'tag' && (
          <form onSubmit={handleAddTag} className="mt-1.5 flex gap-1.5">
            <input
              type="text"
              autoFocus
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              placeholder="輸入自訂書籤（如：離題、欠例子、結構清晰）..."
              className="flex-1 rounded-xl border border-slate-300 px-2.5 py-1 text-xs outline-none focus:border-[#383B38]"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#6C7278] px-3 py-1 text-xs font-bold text-white hover:bg-[#5B6167]"
            >
              建立
            </button>
          </form>
        )}
      </div>

      {/* 4. 方式 B：文字貼紙（與評分卡「💬 評語」全班互通；在此點選進入隨處蓋印模式） */}
      <div className="border-t border-slate-100 pt-2">
        <p className="mb-1.5 px-1 text-[10px] font-bold tracking-wider text-slate-400">
          文字貼紙（與評分卡評語互通 · 在此點選跟隨手指／Apple Pencil 隨處蓋印）
        </p>

        {customComments.length > 0 && (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {customComments.map((c) => {
              const active = isStampToolActive && activeStampId === c.id;
              return (
                <div
                  key={c.id}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-bold transition ${
                    active
                      ? 'border-[#B55647] bg-[#B55647] text-white shadow-xs'
                      : 'border-[#383B38]/25 bg-[#F8F9FB] text-[#383B38] hover:border-[#383B38]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectStamp(c.id)}
                    className="max-w-44 truncate"
                  >
                    {c.text}
                  </button>
                  {onRemoveCustomComment && (
                    <button
                      type="button"
                      onClick={() => void onRemoveCustomComment(c.id)}
                      title="移除"
                      className="rounded-full p-0.5 opacity-60 hover:opacity-100"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {onAddCustomComment && (
          <form onSubmit={handleAddComment} className="flex gap-1.5">
            <input
              type="text"
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value)}
              placeholder="新增簡潔文字貼紙（同步至評分卡評語）..."
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#1C2430] outline-none focus:border-[#383B38]"
            />
            <button
              type="submit"
              disabled={!commentDraft.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-[#6C7278] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#5B6167] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              加入
            </button>
          </form>
        )}
      </div>
      </>
      )}
    </div>
  );
}
