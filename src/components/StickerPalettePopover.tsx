import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  STICKER_PALETTE,
  type CustomBookmarkTag,
  type CustomCommentSticker,
  type CustomScoreSticker,
} from '@/core';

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

  const symbols = STICKER_PALETTE.filter((s) => s.category === 'symbol');
  const defaultScores = STICKER_PALETTE.filter((s) => s.category === 'score');
  const defaultTags = STICKER_PALETTE.filter((s) => s.category === 'tag');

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
    <div className="pointer-events-auto max-h-[62vh] w-[min(94vw,490px)] space-y-3 overflow-y-auto rounded-3xl border border-slate-200/90 bg-white/96 p-3.5 shadow-2xl backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <span className="text-[11px] font-bold text-[#1E3A5F]">
          點選貼紙跟隨連續蓋印（再點取消）
        </span>
        {onChangeStickerBgStyle && (
          <div className="inline-flex items-center rounded-xl border border-[#E7DFD1] bg-[#F6F2EA] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => onChangeStickerBgStyle('solid')}
              className={`rounded-lg px-2.5 py-0.5 transition ${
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
              className={`rounded-lg px-2.5 py-0.5 transition ${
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

      {/* 1. 批改符號（✓、✓✓極好、△欠詳盡、✗、？、★） */}
      <div>
        <p className="mb-1 px-1 text-[10px] font-bold tracking-wider text-slate-400">
          批改符號（✓✓ 極好 · △ 尚欠詳盡）
        </p>
        <div className="flex flex-wrap gap-1.5">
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
                  borderColor: active ? '#1E3A5F' : sp.border,
                }}
                className={`min-w-10 rounded-xl border px-3 py-1.5 text-sm font-extrabold transition ${
                  active ? 'scale-105 ring-2 ring-[#1E3A5F]/40 shadow-xs' : 'hover:scale-105'
                }`}
              >
                {sp.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. 分數貼紙（支援老師自訂新增如 +0.5、+3、-1） */}
      <div>
        <div className="mb-1 flex items-center justify-between px-1">
          <span className="text-[10px] font-bold tracking-wider text-slate-400">分數貼紙</span>
          {onAddCustomScoreStamp && (
            <button
              type="button"
              onClick={() => setAddingKind(addingKind === 'score' ? null : 'score')}
              className="text-[11px] font-bold text-[#1E3A5F] hover:underline"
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
                  borderColor: active ? '#1E3A5F' : sp.border,
                }}
                className={`rounded-xl border px-3 py-1.5 text-xs font-extrabold transition ${
                  active ? 'scale-105 ring-2 ring-[#1E3A5F]/40' : 'hover:scale-105'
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
                    ? 'border-[#1E3A5F] bg-[#D9381E] text-white ring-2 ring-[#1E3A5F]/35'
                    : 'border-[#F5B5A9] bg-[#FDECE9] text-[#D9381E]'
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
              className="flex-1 rounded-xl border border-slate-300 px-2.5 py-1 text-xs outline-none focus:border-[#1E3A5F]"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#D9381E] px-3 py-1 text-xs font-bold text-white hover:bg-[#B82D16]"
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
              className="text-[11px] font-bold text-[#1E3A5F] hover:underline"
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
                  borderColor: active ? '#1E3A5F' : sp.border,
                }}
                className={`rounded-full border px-3 py-1 text-xs font-extrabold transition ${
                  active ? 'scale-105 ring-2 ring-[#1E3A5F]/40' : 'hover:scale-105'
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
                    ? 'border-[#1E3A5F] bg-[#1E3A5F] text-white'
                    : 'border-[#B8C9DF] bg-[#E8EEF5] text-[#1E3A5F]'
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
              className="flex-1 rounded-xl border border-slate-300 px-2.5 py-1 text-xs outline-none focus:border-[#1E3A5F]"
            />
            <button
              type="submit"
              className="rounded-xl bg-[#1E3A5F] px-3 py-1 text-xs font-bold text-white hover:bg-[#162C49]"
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
                      ? 'border-[#D9381E] bg-[#D9381E] text-white shadow-xs'
                      : 'border-[#1E3A5F]/25 bg-[#F8F9FB] text-[#1E3A5F] hover:border-[#1E3A5F]'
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
              className="flex-1 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs text-[#1C2430] outline-none focus:border-[#1E3A5F]"
            />
            <button
              type="submit"
              disabled={!commentDraft.trim()}
              className="inline-flex items-center gap-1 rounded-xl bg-[#1E3A5F] px-3 py-1.5 text-xs font-bold text-white hover:bg-[#162C49] disabled:opacity-40"
            >
              <Plus className="h-3.5 w-3.5" />
              加入
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
