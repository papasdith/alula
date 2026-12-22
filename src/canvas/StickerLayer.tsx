import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, MessageSquareText, Mic, Square, Trash2, Volume2, X } from 'lucide-react';
import { clamp01, getStickerDefinition, isRubricMetaSticker, type StickerItem } from '@/core';
import { VoiceAudioPlayer } from '@/components/VoiceAudioPlayer';
import { useToolStore } from '@/store/useToolStore';

const MAX_VOICE_NOTE_SECONDS = 300; // 最長 5 分鐘（零 AI 成本原生壓縮錄音）

function formatVoiceDuration(sec: number): string {
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function pickSupportedAudioMime(): { mimeType: string; ext: string } {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return { mimeType: '', ext: 'webm' };
  }
  const candidates = [
    { mimeType: 'audio/mp4', ext: 'm4a' }, // Safari / iPad / iPhone 原生最穩陣
    { mimeType: 'audio/webm;codecs=opus', ext: 'webm' },
    { mimeType: 'audio/webm', ext: 'webm' },
    { mimeType: 'audio/ogg;codecs=opus', ext: 'ogg' },
  ];
  for (const c of candidates) {
    if (MediaRecorder.isTypeSupported(c.mimeType)) return c;
  }
  return { mimeType: '', ext: 'webm' };
}

interface StickerLayerProps {
  stickers: StickerItem[];
  editable: boolean;
  allowDrag: boolean;
  selectedStickerId: string | null;
  selectedStickerIds?: readonly string[];
  /** 剛釘下但尚未輸入完成的氣泡註解 ID（僅本機編輯，確認後才同步） */
  editingPinId?: string | null;
  onStartEditPin?: (id: string | null) => void;
  onUpdatePinComment?: (
    stickerId: string,
    nextText: string,
    audio?: { audioUrl?: string; audioDurationSec?: number },
  ) => void;
  /** 上載老師語音氣泡評語（最長 5 分鐘）並回傳可播放網址 */
  onUploadVoiceNote?: (blob: Blob, ext: string) => Promise<string>;
  onSelect: (id: string | null) => void;
  onMoveCommit: (prev: StickerItem[], next: StickerItem[]) => void;
  onDeleteSticker: (stickerId: string) => void;
  getPaperRect: () => DOMRect | null;
  paperWidthPx?: number;
}

/**
 * 貼紙與常用評語圖層：
 * - 選取模式下點一下即顯示清晰「× 刪除按鈕」並可拖曳搬移
 * - 支援符號（含 ✓✓ / △）、分數貼紙（含自訂）、書籤 Tag（含自訂）與常用評語
 * - 仍保留雙擊／雙點快速刪除（支援 Undo 還原）
 */
export function StickerLayer({
  stickers,
  editable,
  allowDrag,
  selectedStickerId,
  selectedStickerIds = [],
  editingPinId = null,
  onStartEditPin,
  onUpdatePinComment,
  onUploadVoiceNote,
  onSelect,
  onMoveCommit,
  onDeleteSticker,
  getPaperRect,
  paperWidthPx = 800,
}: StickerLayerProps) {
  const [draggingItem, setDraggingItem] = useState<StickerItem | null>(null);
  const [openReadPinId, setOpenReadPinId] = useState<string | null>(null);
  const [pinDraftText, setPinDraftText] = useState('');
  const [pinDraftAudioUrl, setPinDraftAudioUrl] = useState<string | undefined>(undefined);
  const [pinDraftAudioDuration, setPinDraftAudioDuration] = useState<number | undefined>(undefined);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);
  const [recordingSec, setRecordingSec] = useState(0);
  const [isUploadingVoice, setIsUploadingVoice] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const pinTextareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const voiceChunksRef = useRef<BlobPart[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const recordStartMsRef = useRef<number>(0);

  const cleanupVoiceRecorder = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      try {
        mr.onstop = null;
        mr.stop();
      } catch {
        // 忽略
      }
    }
    mediaRecorderRef.current = null;
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsRecordingVoice(false);
  };

  useEffect(() => {
    return () => cleanupVoiceRecorder();
  }, []);

  const stopVoiceRecording = () => {
    if (recordTimerRef.current !== null) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    const mr = mediaRecorderRef.current;
    if (mr && mr.state !== 'inactive') {
      try {
        mr.stop();
      } catch {
        cleanupVoiceRecorder();
      }
    }
  };

  const startVoiceRecording = async () => {
    setVoiceError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setVoiceError('此瀏覽器不支援原生麥克風錄音。');
      return;
    }
    if (!onUploadVoiceNote) {
      setVoiceError('目前模式未啟用語音上載。');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const { mimeType, ext } = pickSupportedAudioMime();
      const options: MediaRecorderOptions = { audioBitsPerSecond: 32_000 };
      if (mimeType) options.mimeType = mimeType;
      const recorder = new MediaRecorder(stream, options);
      mediaRecorderRef.current = recorder;
      voiceChunksRef.current = [];
      recordStartMsRef.current = Date.now();
      setRecordingSec(0);
      setIsRecordingVoice(true);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          voiceChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        const elapsed = Math.max(
          1,
          Math.min(MAX_VOICE_NOTE_SECONDS, Math.round((Date.now() - recordStartMsRef.current) / 1000)),
        );
        if (mediaStreamRef.current) {
          mediaStreamRef.current.getTracks().forEach((t) => t.stop());
          mediaStreamRef.current = null;
        }
        mediaRecorderRef.current = null;
        setIsRecordingVoice(false);

        const blob = new Blob(voiceChunksRef.current, {
          type: mimeType || recorder.mimeType || 'audio/webm',
        });
        voiceChunksRef.current = [];
        if (blob.size < 200) {
          setVoiceError('錄音時間過短，請再試一次。');
          return;
        }
        setIsUploadingVoice(true);
        try {
          const url = await onUploadVoiceNote(blob, ext);
          setPinDraftAudioUrl(url);
          setPinDraftAudioDuration(elapsed);
        } catch (err) {
          setVoiceError(err instanceof Error ? err.message : '上載語音失敗，請重試。');
        } finally {
          setIsUploadingVoice(false);
        }
      };

      recorder.start(500);
      recordTimerRef.current = window.setInterval(() => {
        const sec = Math.floor((Date.now() - recordStartMsRef.current) / 1000);
        setRecordingSec(sec);
        if (sec >= MAX_VOICE_NOTE_SECONDS) {
          stopVoiceRecording();
        }
      }, 250);
    } catch {
      cleanupVoiceRecorder();
      setVoiceError('未能存取麥克風，請於瀏覽器允許麥克風權限。');
    }
  };

  // 為本頁所有氣泡註解（pin）依建立順序編配 ①、②、③ 編號
  const pinNumberMap = useMemo(() => {
    const map = new Map<string, number>();
    let n = 0;
    for (const s of stickers) {
      if (s.category === 'pin') {
        n += 1;
        map.set(s.id, n);
      }
    }
    return map;
  }, [stickers]);

  useEffect(() => {
    cleanupVoiceRecorder();
    setVoiceError(null);
    setIsUploadingVoice(false);
    if (!editingPinId) return;
    const target = stickers.find((s) => s.id === editingPinId);
    if (!target) return;
    setPinDraftText(target.label);
    setPinDraftAudioUrl(target.audioUrl);
    setPinDraftAudioDuration(target.audioDurationSec);
    const raf = window.requestAnimationFrame(() => {
      const el = pinTextareaRef.current;
      if (el) {
        el.focus();
        const len = el.value.length;
        el.setSelectionRange(len, len);
      }
    });
    return () => window.cancelAnimationFrame(raf);
  }, [editingPinId]);

  // 氣泡評語／錄音編輯中：按 Enter = 停止錄音或直接確定完成（Shift+Enter 於文字框內保留換行）
  useEffect(() => {
    if (!editable || !editingPinId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key !== 'Enter' || e.shiftKey) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      // 文字框內的 Enter 已由 textarea 自身處理，避免重複觸發
      if (target?.tagName === 'TEXTAREA') return;
      e.preventDefault();
      e.stopPropagation();
      if (isRecordingVoice) {
        stopVoiceRecording();
      } else if (!isUploadingVoice) {
        onUpdatePinComment?.(editingPinId, pinDraftText, {
          audioUrl: pinDraftAudioUrl,
          audioDurationSec: pinDraftAudioDuration,
        });
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    editable,
    editingPinId,
    isRecordingVoice,
    isUploadingVoice,
    pinDraftText,
    pinDraftAudioUrl,
    pinDraftAudioDuration,
    onUpdatePinComment,
  ]);
  const dragRef = useRef<{
    mode: 'move' | 'resize';
    origin: StickerItem;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const lastTapRef = useRef<{ id: string; time: number; x: number; y: number } | null>(null);
  const recentlyDeletedRef = useRef<{ id: string; time: number } | null>(null);
  const suppressPinClickRef = useRef<string | null>(null);

  const deleteOnce = (id: string) => {
    const now = Date.now();
    if (
      recentlyDeletedRef.current &&
      recentlyDeletedRef.current.id === id &&
      now - recentlyDeletedRef.current.time < 500
    ) {
      return;
    }
    recentlyDeletedRef.current = { id, time: now };
    dragRef.current = null;
    setDraggingItem(null);
    onDeleteSticker(id);
  };

  const handlePointerDown = (e: React.PointerEvent, item: StickerItem) => {
    if (!editable) return;
    if ((e.target as HTMLElement).closest('button, input')) return;
    e.stopPropagation();

    const now = Date.now();
    const prev = lastTapRef.current;
    if (
      prev &&
      prev.id === item.id &&
      now - prev.time < 450 &&
      Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 36
    ) {
      lastTapRef.current = null;
      deleteOnce(item.id);
      return;
    }
    lastTapRef.current = { id: item.id, time: now, x: e.clientX, y: e.clientY };

    if (!allowDrag) return;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelect(item.id);
    dragRef.current = {
      mode: 'move',
      origin: { ...item },
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    setDraggingItem({ ...item });
  };

  const handleResizePointerDown = (e: React.PointerEvent, item: StickerItem) => {
    if (!editable) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    onSelect(item.id);
    dragRef.current = {
      mode: 'resize',
      origin: { ...item },
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    setDraggingItem({ ...item });
  };

  const handlePinPointerDown = (e: React.PointerEvent, item: StickerItem) => {
    if (!editable) return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      mode: 'move',
      origin: { ...item },
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    setDraggingItem({ ...item });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    const rect = getPaperRect();
    if (!rect || rect.width <= 0 || rect.height <= 0) return;
    e.stopPropagation();

    if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 3) {
      drag.moved = true;
    }

    if (drag.mode === 'resize') {
      const dxPx = e.clientX - drag.startX;
      const dyPx = e.clientY - drag.startY;
      const deltaPx = (dxPx + dyPx) * 0.5;
      if (drag.origin.presetId === 'sym_typo_box' || drag.origin.imageUrl) {
        const baseRatio =
          drag.origin.widthRatio ?? (drag.origin.presetId === 'sym_typo_box' ? 0.036 : 0.14);
        const minR = drag.origin.presetId === 'sym_typo_box' ? 0.015 : 0.05;
        const maxR = drag.origin.presetId === 'sym_typo_box' ? 0.25 : 0.75;
        const nextW = Math.max(minR, Math.min(maxR, baseRatio + (deltaPx * 2) / rect.width));
        setDraggingItem({ ...drag.origin, widthRatio: nextW });
      } else {
        const baseScale = drag.origin.scale ?? 1;
        const nextScale = Math.max(0.55, Math.min(2.8, Math.round((baseScale + deltaPx / 90) * 100) / 100));
        setDraggingItem({ ...drag.origin, scale: nextScale });
      }
      return;
    }

    const dx = (e.clientX - drag.startX) / rect.width;
    const dy = (e.clientY - drag.startY) / rect.height;
    setDraggingItem({
      ...drag.origin,
      x: clamp01(drag.origin.x + dx),
      y: clamp01(drag.origin.y + dy),
    });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    dragRef.current = null;
    const finalItem = draggingItem;
    setDraggingItem(null);

    if (drag.moved && finalItem) {
      if (finalItem.category === 'pin') {
        suppressPinClickRef.current = finalItem.id;
      }
      // 手動拉大／縮細錯別字正方框後，自動記住呢個精準大細俾下一個錯別字框直接沿用
      if (drag.mode === 'resize' && finalItem.presetId === 'sym_typo_box' && finalItem.widthRatio) {
        useToolStore.getState().setTypoBoxSizeRatio(finalItem.widthRatio);
      }
      const next = stickers.map((s) => (s.id === finalItem.id ? finalItem : s));
      onMoveCommit(stickers, next);
    } else if (!drag.moved && drag.origin.category === 'pin' && editable) {
      // 因為外層容器使用了 setPointerCapture 以支援拖曳，瀏覽器未必觸發內層 button 的 onClick；
      // 這裡直接於未移動放手時開啟／關閉編輯卡片，確保滑鼠與 iPad 輕點 100% 可編輯！
      suppressPinClickRef.current = drag.origin.id;
      onSelect(drag.origin.id);
      onStartEditPin?.(editingPinId === drag.origin.id ? null : drag.origin.id);
    }
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-25">
      {stickers.map((raw) => {
        if (isRubricMetaSticker(raw)) return null;
        const item = draggingItem && draggingItem.id === raw.id ? draggingItem : raw;
        const isSingleSelected = editable && selectedStickerId === item.id;
        const isMultiSelected = editable && selectedStickerIds.includes(item.id);
        const isSelected = isSingleSelected || isMultiSelected;

        // 獨立渲染：氣泡註解（Pin Comment ① ② ③），零遮字且支援長評語展開與編輯
        if (item.category === 'pin') {
          const pinNo = pinNumberMap.get(item.id) ?? 1;
          const isEditingPin = editable && editingPinId === item.id;
          const isReadOpen = !editable && openReadPinId === item.id;
          // 若氣泡靠右半邊，展開卡片自動向左靠齊以免超出紙張右邊界
          const alignRight = item.x > 0.58;
          // 唯讀端（學生）絕不顯示未輸入完成的空白氣泡（但純語音氣泡需正常顯示）
          if (!editable && item.label.trim() === '' && !item.audioUrl) return null;

          return (
            <div
              key={item.id}
              data-sticker-id={item.id}
              style={{
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
              }}
              className="pointer-events-auto absolute z-28 -translate-x-1/2 -translate-y-1/2"
              onPointerDown={(e) => {
                e.stopPropagation();
                if (editable && !isEditingPin) {
                  handlePinPointerDown(e, item);
                }
              }}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
            >
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (suppressPinClickRef.current === item.id) {
                    suppressPinClickRef.current = null;
                    return;
                  }
                  if (editable) {
                    onSelect(item.id);
                    onStartEditPin?.(isEditingPin ? null : item.id);
                  } else {
                    setOpenReadPinId((curr) => (curr === item.id ? null : item.id));
                  }
                }}
                title={
                  editable
                    ? `氣泡註解 #${pinNo}${item.audioUrl ? '（含語音評語）' : ''}：點擊編輯評語，拖曳可移位`
                    : `老師評語 #${pinNo}${item.audioUrl ? '（含語音評語）' : ''}：點擊展開閱讀`
                }
                className={`no-touch-select relative flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-[#D9381E] text-[11px] font-black text-white shadow-md transition hover:scale-110 ${
                  editable && !isEditingPin ? 'cursor-grab active:cursor-grabbing' : ''
                } ${
                  isSelected || isEditingPin || isReadOpen
                    ? 'scale-110 ring-2 ring-[#537B9C] ring-offset-1'
                    : ''
                }`}
              >
                {pinNo}
                {item.audioUrl && (
                  <span
                    aria-label="含語音評語"
                    className="absolute -right-1 -bottom-1 flex h-3.5 w-3.5 items-center justify-center rounded-full border border-white bg-[#537B9C] text-white shadow-xs"
                  >
                    <Mic className="h-2 w-2" />
                  </span>
                )}
              </button>

              {/* 老師編輯氣泡評語彈卡（支援文字 ＋ 最長 5 分鐘原生語音評語） */}
              {isEditingPin && (
                <div
                  data-pin-editor-open="true"
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute top-full z-40 mt-2 w-80 rounded-2xl border border-[#E6E5DF] bg-white p-3 shadow-2xl ${
                    alignRight ? 'right-0' : 'left-0'
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-xs font-extrabold text-[#D9381E]">
                      <MessageSquareText className="h-3.5 w-3.5" />
                      氣泡註解 #{pinNo}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        cleanupVoiceRecorder();
                        onStartEditPin?.(null);
                        deleteOnce(item.id);
                      }}
                      title="刪除此氣泡註解"
                      className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-[#D9381E]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <textarea
                    ref={pinTextareaRef}
                    rows={3}
                    value={pinDraftText}
                    onChange={(e) => setPinDraftText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.nativeEvent.isComposing) return;
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        e.stopPropagation();
                        if (isRecordingVoice) {
                          stopVoiceRecording();
                        } else if (!isUploadingVoice) {
                          onUpdatePinComment?.(item.id, pinDraftText, {
                            audioUrl: pinDraftAudioUrl,
                            audioDurationSec: pinDraftAudioDuration,
                          });
                        }
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        cleanupVoiceRecorder();
                        onStartEditPin?.(null);
                        if (item.label.trim() === '' && !item.audioUrl) deleteOnce(item.id);
                      }
                    }}
                    placeholder="輸入批改評語，或錄製語音（Enter 確定，Shift+Enter 換行）…"
                    className="w-full resize-y rounded-xl border border-[#E6E5DF] bg-[#F8F9F7] p-2 text-xs leading-relaxed text-[#1C1917] outline-none focus:border-[#537B9C] focus:bg-white"
                  />

                  {/* 語音評語錄音／播放區（最長 5 分鐘，零 AI 成本） */}
                  <div className="mt-2 rounded-xl border border-[#E6E5DF] bg-[#F8F9F7] p-2">
                    {isRecordingVoice ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold">
                          <span className="inline-flex items-center gap-1.5 text-[#B55647]">
                            <span className="h-2 w-2 animate-pulse rounded-full bg-[#B55647]" />
                            錄音中 {formatVoiceDuration(recordingSec)} / 05:00
                          </span>
                          <button
                            type="button"
                            onClick={stopVoiceRecording}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#B55647] px-2 py-0.5 text-[11px] font-bold text-white hover:bg-[#9E493B]"
                          >
                            <Square className="h-2.5 w-2.5 fill-current" />
                            停止並儲存
                          </button>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#E6E5DF]">
                          <div
                            className="h-full rounded-full bg-[#B55647] transition-all"
                            style={{
                              width: `${Math.min(100, (recordingSec / MAX_VOICE_NOTE_SECONDS) * 100)}%`,
                            }}
                          />
                        </div>
                      </div>
                    ) : isUploadingVoice ? (
                      <div className="flex items-center justify-center gap-1.5 py-1 text-[11px] font-bold text-[#537B9C]">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        上載語音評語中…
                      </div>
                    ) : pinDraftAudioUrl ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] font-bold text-[#355570]">
                          <span className="inline-flex items-center gap-1">
                            <Volume2 className="h-3.5 w-3.5 text-[#537B9C]" />
                            語音評語
                            {pinDraftAudioDuration
                              ? `（${formatVoiceDuration(pinDraftAudioDuration)}）`
                              : ''}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => void startVoiceRecording()}
                              className="rounded px-1.5 py-0.5 text-[10px] font-bold text-[#537B9C] hover:bg-[#EEF3F7]"
                            >
                              重錄
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setPinDraftAudioUrl(undefined);
                                setPinDraftAudioDuration(undefined);
                              }}
                              className="rounded px-1.5 py-0.5 text-[10px] font-bold text-[#B55647] hover:bg-[#FCF6F5]"
                            >
                              刪除
                            </button>
                          </div>
                        </div>
                        <VoiceAudioPlayer
                          src={pinDraftAudioUrl}
                          durationHintSec={pinDraftAudioDuration}
                        />
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void startVoiceRecording()}
                        className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-[11px] font-bold text-[#2F3330] transition hover:border-[#537B9C] hover:bg-[#EEF3F7] hover:text-[#355570]"
                      >
                        <Mic className="h-3.5 w-3.5 text-[#B55647]" />
                        <span>錄製語音評語（最長 5 分鐘）</span>
                      </button>
                    )}
                    {voiceError && (
                      <p className="mt-1 text-[10px] font-semibold text-[#B55647]">{voiceError}</p>
                    )}
                  </div>

                  <div className="mt-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        cleanupVoiceRecorder();
                        onStartEditPin?.(null);
                        if (item.label.trim() === '' && !item.audioUrl) deleteOnce(item.id);
                      }}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-50"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={isRecordingVoice || isUploadingVoice}
                      onClick={() =>
                        onUpdatePinComment?.(item.id, pinDraftText, {
                          audioUrl: pinDraftAudioUrl,
                          audioDurationSec: pinDraftAudioDuration,
                        })
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#C2D4E3] bg-[#EBF2F7] px-2.5 py-1 text-[11px] font-bold text-[#355570] shadow-2xs hover:bg-[#DFEAF2] disabled:opacity-50"
                    >
                      <Check className="h-3 w-3" />
                      完成
                    </button>
                  </div>
                </div>
              )}

              {/* 學生端唯讀展開評語卡（含語音播放器） */}
              {isReadOpen && (
                <div
                  onPointerDown={(e) => e.stopPropagation()}
                  className={`absolute top-full z-40 mt-2 w-80 rounded-2xl border border-[#E6E5DF] bg-white p-3 shadow-xl ${
                    alignRight ? 'right-0' : 'left-0'
                  }`}
                >
                  <div className="mb-1 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1 text-[11px] font-extrabold text-[#D9381E]">
                      <MessageSquareText className="h-3.5 w-3.5" />
                      老師評語 #{pinNo}
                    </span>
                    <button
                      type="button"
                      onClick={() => setOpenReadPinId(null)}
                      className="rounded-md p-0.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {item.label.trim() && (
                    <p className="whitespace-pre-wrap text-xs leading-relaxed font-medium text-[#1C1917]">
                      {item.label}
                    </p>
                  )}
                  {item.audioUrl && (
                    <div className="mt-2 rounded-xl border border-[#E6E5DF] bg-[#F8F9F7] p-2">
                      <div className="mb-1 inline-flex items-center gap-1 text-[10px] font-bold text-[#355570]">
                        <Volume2 className="h-3 w-3 text-[#537B9C]" />
                        老師語音評語
                        {item.audioDurationSec
                          ? `（${formatVoiceDuration(item.audioDurationSec)}）`
                          : ''}
                      </div>
                      <VoiceAudioPlayer
                        src={item.audioUrl}
                        durationHintSec={item.audioDurationSec}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        }

        // 特殊貼紙 1：錯別字正方框（精準 1:1 紅框，內部透明不遮字，可自由移位與右下角放大縮細）
        if (item.presetId === 'sym_typo_box') {
          const boxPx = Math.max(14, Math.round((item.widthRatio ?? 0.036) * paperWidthPx));
          return (
            <div
              key={item.id}
              data-sticker-id={item.id}
              onPointerDown={(e) => handlePointerDown(e, item)}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onDoubleClick={(e) => {
                if (!editable) return;
                e.stopPropagation();
                deleteOnce(item.id);
              }}
              title={editable ? '錯別字正方框（點選可移位／右下角調整大小 · 雙擊即刪）' : '錯別字框'}
              style={{
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
                width: `${boxPx}px`,
                height: `${boxPx}px`,
              }}
              className={`no-touch-select absolute -translate-x-1/2 -translate-y-1/2 rounded-[2px] border-[2.5px] border-[#D9381E] bg-transparent ${
                editable && allowDrag
                  ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
                  : 'pointer-events-none'
              } ${isSelected ? 'z-30 ring-2 ring-[#1E3A5F] ring-offset-1' : ''}`}
            >
              {isSingleSelected && (
                <>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteOnce(item.id);
                    }}
                    title="刪除此正方框"
                    className="pointer-events-auto absolute -top-3 -right-3 flex h-5 w-5 items-center justify-center rounded-full bg-[#D9381E] text-white shadow-md hover:bg-[#B82D16]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <div
                    onPointerDown={(e) => handleResizePointerDown(e, item)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    title="拖曳調整正方框大小（保持 1:1 正方形）"
                    className="pointer-events-auto absolute -right-2.5 -bottom-2.5 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-full border border-white bg-[#1E3A5F] text-[9px] font-bold text-white shadow-md"
                  >
                    ⤢
                  </div>
                </>
              )}
            </div>
          );
        }

        // 特殊貼紙 2：查簿日期戳（純紅字日期、無框無底色，支援即時修改日期、自由移位與縮放）
        if (item.presetId === 'sym_date_stamp') {
          const dateStr = item.customDate || item.label.replace(/^已閱\s*/, '').trim() || new Date().toISOString().slice(0, 10);
          const scale = item.scale ?? 1;
          return (
            <div
              key={item.id}
              data-sticker-id={item.id}
              onPointerDown={(e) => handlePointerDown(e, item)}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onDoubleClick={(e) => {
                if (!editable) return;
                e.stopPropagation();
                deleteOnce(item.id);
              }}
              title={editable ? `查簿日期（${dateStr}）· 點選可改日期／移位／縮放` : dateStr}
              style={{
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
                transform: `translate(-50%, -50%) scale(${scale})`,
                textShadow: '0 0 3px rgba(255,255,255,0.92), 0 0 1px rgba(255,255,255,0.95)',
              }}
              className={`no-touch-select absolute rounded px-1 py-0.5 text-center font-mono text-sm font-black tracking-tight tabular-nums whitespace-nowrap text-[#D9381E] ${
                editable && allowDrag
                  ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
                  : 'pointer-events-none'
              } ${isSelected ? 'z-30 ring-2 ring-[#1E3A5F] ring-offset-1' : ''}`}
            >
              {dateStr}
              {isSingleSelected && (
                <>
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    className="pointer-events-auto absolute bottom-full left-1/2 z-40 mb-2 flex -translate-x-1/2 items-center gap-1 rounded-xl border border-[#E6E5DF] bg-white px-2 py-1 shadow-lg"
                    style={{ transform: `translateX(-50%) scale(${1 / scale})`, transformOrigin: 'bottom center' }}
                  >
                    <span className="text-[10px] font-bold text-[#57534E] whitespace-nowrap">改日期</span>
                    <input
                      type="date"
                      value={/^\d{4}-\d{2}-\d{2}$/.test(dateStr) ? dateStr : ''}
                      onChange={(e) => {
                        const nextDate = e.target.value;
                        if (!nextDate) return;
                        const next = stickers.map((s) =>
                          s.id === item.id ? { ...s, customDate: nextDate, label: nextDate } : s,
                        );
                        onMoveCommit(stickers, next);
                      }}
                      className="rounded border border-[#DCDCD5] px-1 py-0.5 text-[11px] font-bold text-[#1C1917] outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteOnce(item.id);
                    }}
                    title="刪除此日期戳"
                    className="pointer-events-auto absolute -top-2.5 -right-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#D9381E] text-white shadow-md hover:bg-[#B82D16]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <div
                    onPointerDown={(e) => handleResizePointerDown(e, item)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    title="拖曳放大／縮細日期戳"
                    className="pointer-events-auto absolute -right-2.5 -bottom-2.5 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-full border border-white bg-[#1E3A5F] text-[9px] font-bold text-white shadow-md"
                  >
                    ⤢
                  </div>
                </>
              )}
            </div>
          );
        }

        // 特殊貼紙 3：老師自訂上載讚賞圖片貼紙（保留 PNG 透明底，支援自由移位與等比縮放）
        if (item.imageUrl) {
          const imgW = Math.max(36, Math.round((item.widthRatio ?? 0.14) * paperWidthPx));
          return (
            <div
              key={item.id}
              data-sticker-id={item.id}
              onPointerDown={(e) => handlePointerDown(e, item)}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onDoubleClick={(e) => {
                if (!editable) return;
                e.stopPropagation();
                deleteOnce(item.id);
              }}
              title={editable ? `${item.label}（點選可移位／右下角放大縮細 · 雙擊即刪）` : item.label}
              style={{
                left: `${item.x * 100}%`,
                top: `${item.y * 100}%`,
                width: `${imgW}px`,
              }}
              className={`no-touch-select absolute -translate-x-1/2 -translate-y-1/2 rounded-lg ${
                editable && allowDrag
                  ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
                  : 'pointer-events-none'
              } ${isSelected ? 'z-30 ring-2 ring-[#1E3A5F] ring-offset-1' : ''}`}
            >
              <img
                src={item.imageUrl}
                alt={item.label}
                draggable={false}
                className="pointer-events-none block h-auto w-full rounded-md select-none"
              />
              {isSingleSelected && (
                <>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteOnce(item.id);
                    }}
                    title="刪除此貼紙"
                    className="pointer-events-auto absolute -top-2.5 -right-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#D9381E] text-white shadow-md hover:bg-[#B82D16]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <div
                    onPointerDown={(e) => handleResizePointerDown(e, item)}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    title="拖曳放大／縮細貼紙"
                    className="pointer-events-auto absolute -right-2.5 -bottom-2.5 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-full border border-white bg-[#1E3A5F] text-[9px] font-bold text-white shadow-md"
                  >
                    ⤢
                  </div>
                </>
              )}
            </div>
          );
        }

        const def = getStickerDefinition(item.presetId);
        const isPraise = item.presetId.startsWith('praise_');
        const isTag = item.category === 'tag';
        const isComment = item.category === 'comment';
        const isScore = item.category === 'score';
        const itemScale = item.scale ?? 1;

        // 紙面四類貼紙視覺明確區分（Paper & Ink 風格）：
        // 1. 書籤標籤（tag）：圓角膠囊＋按語意分色（佳句綠／錯別字紅／需跟進琥珀／自訂墨藍）＋小圓點
        // 2. 文字評語（comment）：85% 柔白紙＋淺灰框＋左硃砂紅細邊＋硃砂紅字（老師紅筆批語）
        // 3. 分數貼紙（score）：淡紅底＋紅框＋粗體印章
        // 4. 符號貼紙（symbol）：對應語意色印章（綠剔、紅叉、琥珀三角等）
        const isTransparent = item.bgStyle === 'transparent';
        const color = isComment
          ? '#D9381E'
          : isTag
            ? (def?.color ?? '#1E3A5F')
            : isScore
              ? (def?.color ?? '#D9381E')
              : (def?.color ?? '#2D6A4F');
        const bg = isTransparent
          ? 'transparent'
          : isComment
            ? 'rgba(255, 255, 255, 0.86)'
            : isTag
              ? (def?.bg ?? '#E8EEF5')
              : isScore
                ? (def?.bg ?? '#FDECE9')
                : (def?.bg ?? '#E8F5EE');
        const border = isTransparent
          ? 'transparent'
          : isComment
            ? '#CBD5E1'
            : isTag
              ? (def?.border ?? '#B8C9DF')
              : isScore
                ? (def?.border ?? '#F5B5A9')
                : (def?.border ?? '#95D5B2');
        const isLongComment = isComment && item.label.length > 16;

        return (
          <div
            key={item.id}
            data-sticker-id={item.id}
            onPointerDown={(e) => handlePointerDown(e, item)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onDoubleClick={(e) => {
              if (!editable) return;
              e.stopPropagation();
              deleteOnce(item.id);
            }}
            title={editable ? '點選可拖曳或刪除 · 雙擊即刪' : item.label}
            style={{
              left: `${item.x * 100}%`,
              top: `${item.y * 100}%`,
              color,
              backgroundColor: bg,
              borderColor: border,
              ...(isComment && !isTransparent
                ? { borderLeftColor: '#D9381E', borderLeftWidth: '2.5px' }
                : {}),
              ...(isTransparent
                ? { textShadow: '0 0 3px rgba(255,255,255,0.92), 0 0 1px rgba(255,255,255,0.95)' }
                : {}),
              ...(itemScale !== 1
                ? {
                    transform: `${
                      item.anchor === 'bottom-right'
                        ? 'translate(-100%, -100%)'
                        : 'translate(-50%, -50%)'
                    } scale(${itemScale})`,
                  }
                : {}),
            }}
            className={`no-touch-select absolute border transition-transform ${
              isTransparent
                ? isComment || isTag
                  ? 'font-bold'
                  : 'font-extrabold'
                : isComment || isTag
                  ? 'font-semibold shadow-xs'
                  : 'font-bold shadow-md'
            } ${
              itemScale === 1
                ? item.anchor === 'bottom-right'
                  ? '-translate-x-full -translate-y-full'
                  : '-translate-x-1/2 -translate-y-1/2'
                : ''
            } ${
              editable && allowDrag
                ? 'pointer-events-auto cursor-grab active:cursor-grabbing'
                : 'pointer-events-none'
            } ${
              isPraise
                ? 'inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-extrabold tracking-wide whitespace-nowrap shadow-md'
                : isComment
                  ? `rounded-md px-2 py-0.5 text-left text-[11px] leading-snug ${
                      isLongComment ? 'max-w-[200px] whitespace-normal' : 'whitespace-nowrap'
                    }`
                  : isTag
                    ? 'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] tracking-wide whitespace-nowrap'
                    : isScore
                      ? 'flex min-w-9 items-center justify-center rounded-lg px-2 py-0.5 text-sm font-extrabold leading-none'
                      : 'flex min-w-8 items-center justify-center rounded-xl px-2 py-1 text-base font-extrabold leading-none'
            } ${isSelected ? 'z-30 ring-2 ring-[#1E3A5F] ring-offset-1' : ''}`}
          >
            {isTag && (
              <span
                className="h-1.5 w-1.5 shrink-0 rounded-full"
                style={{ backgroundColor: color }}
              />
            )}
            {item.label}

            {/* 單選狀態顯示明確「× 刪除」掣與右下角「⤢ 縮放」把手 */}
            {isSingleSelected && (
              <>
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    deleteOnce(item.id);
                  }}
                  title="刪除此貼紙"
                  className="pointer-events-auto absolute -top-2.5 -right-2.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#D9381E] text-white shadow-md hover:bg-[#B82D16]"
                >
                  <X className="h-3 w-3" />
                </button>
                <div
                  onPointerDown={(e) => handleResizePointerDown(e, item)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  title="拖曳放大／縮細貼紙"
                  className="pointer-events-auto absolute -right-2.5 -bottom-2.5 flex h-5 w-5 cursor-nwse-resize items-center justify-center rounded-full border border-white bg-[#1E3A5F] text-[9px] font-bold text-white shadow-md"
                >
                  ⤢
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
