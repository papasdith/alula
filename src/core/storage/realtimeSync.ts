import type { RealtimeChannel } from '@supabase/supabase-js';
import type {
  Page,
  ScoreRecord,
  StickerItem,
  Stroke,
  StudentDoc,
  StudentPageData,
  TextBox,
} from '../types';
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient';

// ---------------------------------------------------------------------------
// 1. 裝置識別碼（防止自己收到自己的 Broadcast 回音）
// ---------------------------------------------------------------------------

const SYNC_CLIENT_ID = `cli_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

export function getSyncClientId(): string {
  return SYNC_CLIENT_ID;
}

// ---------------------------------------------------------------------------
// 2. Latest-Wins 序列化寫入佇列（杜絕快速連筆時舊請求覆蓋新筆跡）
// ---------------------------------------------------------------------------

interface QueueSlot {
  inFlight: boolean;
  pendingTask: (() => Promise<void>) | null;
  pendingResolvers: Array<{ resolve: () => void; reject: (err: unknown) => void }>;
  lastWriteAt: number;
  debounceTimer: ReturnType<typeof setTimeout> | null;
  firstPendingAt: number | null;
}

const writeQueues = new Map<string, QueueSlot>();

/**
 * 針對同一 key（例如 `student-layer:${studentDocId}:${pageId}`）保證最多只有 1 個進行中的雲端寫入：
 * - 支援選填 `debounceMs`、`jitterMs`（隨機錯峰防 35 人同時撞秒）與 `maxWaitMs`（連寫不斷時仍保證定期落盤）：
 *   Broadcast 維持毫秒級同步，但將連筆合併成單次 Postgres UPDATE，大幅降低 Supabase Disk IO 與 WAL 膨脹
 * - 若寫入進行中又有新筆跡，只保留最新一份快照，待當前請求完成後立刻送出
 * - 徹底解決慢速 Wi-Fi 下「先發後至」導致舊快照覆蓋新筆跡的問題
 */
export function enqueueLatestWrite(
  key: string,
  task: () => Promise<void>,
  options?: { debounceMs?: number; jitterMs?: number; maxWaitMs?: number },
): Promise<void> {
  let slot = writeQueues.get(key);
  if (!slot) {
    slot = {
      inFlight: false,
      pendingTask: null,
      pendingResolvers: [],
      lastWriteAt: 0,
      debounceTimer: null,
      firstPendingAt: null,
    };
    writeQueues.set(key, slot);
  }
  const now = Date.now();
  slot.lastWriteAt = now;
  const debounceMs = Math.max(0, options?.debounceMs ?? 0);
  const jitterMs = Math.max(0, options?.jitterMs ?? 0);
  const maxWaitMs = Math.max(0, options?.maxWaitMs ?? 0);

  return new Promise<void>((resolve, reject) => {
    slot!.pendingTask = task;
    slot!.pendingResolvers.push({ resolve, reject });
    if (slot!.firstPendingAt === null) {
      slot!.firstPendingAt = now;
    }
    if (slot!.inFlight) return;

    if (slot!.debounceTimer !== null) {
      clearTimeout(slot!.debounceTimer);
      slot!.debounceTimer = null;
    }

    // 若已達最大等待上限（例如學生連寫 45 秒未停筆），立即落盤一次確保安全
    if (maxWaitMs > 0 && now - slot!.firstPendingAt >= maxWaitMs) {
      void drainQueueSlot(key, slot!);
      return;
    }

    if (debounceMs > 0) {
      const jitterOffset =
        jitterMs > 0 ? Math.round((Math.random() * 2 - 1) * jitterMs) : 0;
      let delay = Math.max(250, debounceMs + jitterOffset);
      if (maxWaitMs > 0) {
        const remaining = maxWaitMs - (now - slot!.firstPendingAt);
        delay = Math.max(250, Math.min(delay, remaining));
      }
      slot!.debounceTimer = setTimeout(() => {
        slot!.debounceTimer = null;
        if (!slot!.inFlight && slot!.pendingTask) {
          void drainQueueSlot(key, slot!);
        }
      }, delay);
    } else {
      void drainQueueSlot(key, slot!);
    }
  });
}

/** 立即沖刷所有排隊防抖中的雲端寫入（切頁／切分頁／鎖屏／離開頁面前呼叫，確保絕不漏存最後一筆） */
export function flushAllPendingWrites(): void {
  for (const [key, slot] of writeQueues.entries()) {
    if (slot.debounceTimer !== null) {
      clearTimeout(slot.debounceTimer);
      slot.debounceTimer = null;
    }
    if (!slot.inFlight && slot.pendingTask) {
      void drainQueueSlot(key, slot);
    }
  }
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const onFlushSignal = () => {
    if (document.visibilityState === 'hidden') {
      flushAllPendingWrites();
    }
  };
  document.addEventListener('visibilitychange', onFlushSignal);
  window.addEventListener('pagehide', flushAllPendingWrites);
}

async function drainQueueSlot(key: string, slot: QueueSlot): Promise<void> {
  slot.inFlight = true;
  while (slot.pendingTask) {
    const currentTask = slot.pendingTask;
    const resolvers = slot.pendingResolvers;
    slot.pendingTask = null;
    slot.pendingResolvers = [];
    slot.firstPendingAt = null;
    slot.lastWriteAt = Date.now();
    try {
      await currentTask();
      slot.lastWriteAt = Date.now();
      for (const r of resolvers) r.resolve();
    } catch (err) {
      for (const r of resolvers) r.reject(err);
    }
  }
  slot.inFlight = false;
  // 保留 lastWriteAt 供短時間內的回音保護使用，不立即刪除 slot
  if (!writeQueues.has(key)) {
    writeQueues.set(key, slot);
  }
}

/**
 * 檢查指定 key 是否正在寫入、防抖等待中、或剛於 graceMs 內寫入過。
 * 用於保護本地剛畫的新筆跡不被延遲到達的 DB `postgres_changes` 舊快照覆蓋。
 */
export function isLocalWriteFresh(key: string, graceMs = 4500): boolean {
  const slot = writeQueues.get(key);
  if (!slot) return false;
  if (slot.inFlight || slot.pendingTask !== null || slot.debounceTimer !== null) return true;
  return Date.now() - slot.lastWriteAt < graceMs;
}

// 記錄最近透過即時 Broadcast 收到他機更新的時間，防止「對方剛寫的筆跡被延遲到達的 DB 舊快照洗走」
const remoteBroadcastAt = new Map<string, number>();

export function markRemoteBroadcastReceived(key: string): void {
  remoteBroadcastAt.set(key, Date.now());
}

export function isRemoteBroadcastFresh(key: string, graceMs = 4500): boolean {
  const ts = remoteBroadcastAt.get(key);
  if (!ts) return false;
  return Date.now() - ts < graceMs;
}

/** 供單元測試重置佇列狀態 */
export function resetWriteQueueForTest(): void {
  writeQueues.clear();
  remoteBroadcastAt.clear();
}

// ---------------------------------------------------------------------------
// 3. 跨裝置超低延遲 Broadcast 訊息協定（繞過 Postgres WAL，~30–80ms 送達）
// ---------------------------------------------------------------------------

export interface ClassroomControlState {
  frozen: boolean;
  freezeMessage?: string;
  timerEndsAt: number | null;
  timerDurationSec?: number;
  /** 計時器暫停時的剩餘秒數（非 null 表示目前暫停中） */
  timerPausedRemainingSec?: number | null;
}

export type LessonBroadcastPayload =
  | {
      type: 'student_layer';
      senderId: string;
      sentAt: number;
      studentDocId: string;
      pageId: string;
      studentStrokes: Stroke[];
      studentTexts: TextBox[];
    }
  | {
      type: 'feedback_layer';
      senderId: string;
      sentAt: number;
      studentDocId: string;
      pageId: string;
      feedbackStrokes: Stroke[];
      feedbackTexts: TextBox[];
      stickers: StickerItem[];
    }
  | {
      type: 'master_layer';
      senderId: string;
      sentAt: number;
      pageId: string;
      masterStrokes: Stroke[];
      masterTexts: TextBox[];
    }
  | {
      type: 'score_record';
      senderId: string;
      sentAt: number;
      record: ScoreRecord;
    }
  | {
      type: 'student_doc';
      senderId: string;
      sentAt: number;
      studentDocId: string;
      patch: Partial<Pick<StudentDoc, 'needHelp' | 'manualTotalScore' | 'displayName'>>;
    }
  | {
      type: 'classroom_control';
      senderId: string;
      sentAt: number;
      state: ClassroomControlState;
    }
  | {
      type: 'classroom_state_request';
      senderId: string;
      sentAt: number;
    }
  | {
      type: 'resync_needed';
      senderId: string;
      sentAt: number;
      reason: string;
    };

export type RealtimeConnectionState = 'connecting' | 'connected' | 'reconnecting';

export interface LessonRealtimeHandlers {
  /** 訂閱身分：'student' 只聽老師廣播、學生筆跡經老師專收房 httpSend（省 97% Broadcast 額度）；預設 'teacher' */
  role?: 'teacher' | 'student';
  onPageChange?: (page: Page) => void;
  onMasterLayerBroadcast?: (msg: {
    pageId: string;
    masterStrokes: Stroke[];
    masterTexts: TextBox[];
  }) => void;
  onStudentDocChange?: (student: StudentDoc) => void;
  onStudentDocPatchBroadcast?: (msg: {
    studentDocId: string;
    patch: Partial<Pick<StudentDoc, 'needHelp' | 'manualTotalScore' | 'displayName'>>;
  }) => void;
  onStudentPageDataChange?: (pageData: StudentPageData) => void;
  onStudentLayerBroadcast?: (msg: {
    studentDocId: string;
    pageId: string;
    studentStrokes: Stroke[];
    studentTexts: TextBox[];
  }) => void;
  onFeedbackLayerBroadcast?: (msg: {
    studentDocId: string;
    pageId: string;
    feedbackStrokes: Stroke[];
    feedbackTexts: TextBox[];
    stickers: StickerItem[];
  }) => void;
  onScoreRecordChange?: (record: ScoreRecord) => void;
  /** 當斷線重連成功，或收到其他裝置的 resync_needed（例如新增答題區／大筆跡頁）時觸發 */
  onNeedResync?: () => void;
  onClassroomControlBroadcast?: (state: ClassroomControlState) => void;
  onClassroomStateRequestBroadcast?: () => void;
  onConnectionStateChange?: (state: RealtimeConnectionState) => void;
}

// 每個 lessonId 分流雙房：
// 1. `alula-live:<lessonId>`：老師 → 全班廣播（母版提示、鎖筆／計時、批改同步），全班訂閱
// 2. `alula-inbox:<lessonId>`：學生 → 老師專收信箱（只有老師訂閱，學生以 httpSend 單向投遞，
//    35 人同時寫字唔會廣播俾另外 34 個同學，Realtime Broadcast 計費量直接激減 97%）
interface BroadcastRoom {
  channel: RealtimeChannel;
  inboxChannel: RealtimeChannel;
  inboxSubscribed: boolean;
  isTeacher: boolean;
  ready: boolean;
  refCount: number;
  listeners: Set<(payload: LessonBroadcastPayload) => void>;
}

const activeBroadcastRooms = new Map<string, BroadcastRoom>();
const MAX_BROADCAST_BYTES = 120_000;

function acquireBroadcastRoom(
  lessonId: string,
  role: 'teacher' | 'student',
  onMessage: (payload: LessonBroadcastPayload) => void,
  onReconnect: () => void,
): () => void {
  const sb = getSupabaseClient();
  if (!sb) return () => {};

  const wantTeacherInbox = role !== 'student';
  let room = activeBroadcastRooms.get(lessonId);
  if (!room) {
    let hasConnectedOnce = false;
    const channel = sb.channel(`alula-live:${lessonId}`, {
      config: {
        broadcast: { self: false, ack: false },
      },
    });
    const inboxChannel = sb.channel(`alula-inbox:${lessonId}`, {
      config: {
        broadcast: { self: false, ack: false },
      },
    });

    const newRoom: BroadcastRoom = {
      channel,
      inboxChannel,
      inboxSubscribed: false,
      isTeacher: wantTeacherInbox,
      ready: false,
      refCount: 0,
      listeners: new Set(),
    };
    activeBroadcastRooms.set(lessonId, newRoom);
    room = newRoom;

    const dispatchIncoming = (envelope: { payload?: unknown }) => {
      const msg = envelope.payload as LessonBroadcastPayload | undefined;
      if (!msg || typeof msg !== 'object' || msg.senderId === SYNC_CLIENT_ID) return;
      newRoom.listeners.forEach((fn) => fn(msg));
    };

    channel
      .on('broadcast', { event: 'sync' }, dispatchIncoming)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          newRoom.ready = true;
          if (hasConnectedOnce) {
            onReconnect();
          }
          hasConnectedOnce = true;
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          newRoom.ready = false;
        }
      });

    if (wantTeacherInbox) {
      newRoom.inboxSubscribed = true;
      inboxChannel.on('broadcast', { event: 'sync' }, dispatchIncoming).subscribe();
    }
  } else if (wantTeacherInbox && !room.inboxSubscribed) {
    room.isTeacher = true;
    room.inboxSubscribed = true;
    const targetRoom = room;
    room.inboxChannel
      .on('broadcast', { event: 'sync' }, (envelope) => {
        const msg = envelope.payload as LessonBroadcastPayload | undefined;
        if (!msg || typeof msg !== 'object' || msg.senderId === SYNC_CLIENT_ID) return;
        targetRoom.listeners.forEach((fn) => fn(msg));
      })
      .subscribe();
  }

  room.refCount += 1;
  room.listeners.add(onMessage);

  return () => {
    const current = activeBroadcastRooms.get(lessonId);
    if (!current) return;
    current.listeners.delete(onMessage);
    current.refCount -= 1;
    if (current.refCount <= 0) {
      activeBroadcastRooms.delete(lessonId);
      void sb.removeChannel(current.channel);
      void sb.removeChannel(current.inboxChannel);
    }
  };
}

/**
 * 透過 Supabase Realtime Broadcast 即時推送更新至同功課的其他裝置（~30–80ms）。
 * - 學生筆跡／舉手／課堂狀態請求：以 httpSend 單向投遞至老師專收房 `alula-inbox:<lessonId>`（省 97% 廣播量）
 * - 老師廣播（母版／鎖筆／批改）：經全班房 `alula-live:<lessonId>` 送達
 * - 若單次資料過大（>120KB）則自動改發輕量 `resync_needed` 訊號，通知對方即時補拉。
 */
export function broadcastLessonEvent(
  lessonId: string | null | undefined,
  payload: LessonBroadcastPayload,
): void {
  if (!lessonId || !isSupabaseConfigured()) return;
  const room = activeBroadcastRooms.get(lessonId);
  if (!room) return;

  let outgoing: LessonBroadcastPayload = payload;
  try {
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_BROADCAST_BYTES) {
      outgoing = {
        type: 'resync_needed',
        senderId: SYNC_CLIENT_ID,
        sentAt: Date.now(),
        reason: payload.type,
      };
    }
  } catch {
    return;
  }

  const isStudentToTeacherEvent =
    outgoing.type === 'student_layer' ||
    outgoing.type === 'classroom_state_request' ||
    (!room.isTeacher && outgoing.type === 'student_doc');

  if (isStudentToTeacherEvent && !room.isTeacher) {
    // 學生端未訂閱 inboxChannel，使用官方 REST httpSend 單向直送老師，完全避免 35× 扇出浪費
    void room.inboxChannel.httpSend('sync', outgoing).catch(() => {
      // 忽略暫時性網路錯誤，15 秒快照落盤會作最終兜底
    });
    return;
  }

  if (!room.ready) return;
  void room.channel.send({
    type: 'broadcast',
    event: 'sync',
    payload: outgoing,
  });
}

/**
 * 雙軌即時同步訂閱器：
 * - 軌道 1：Supabase Broadcast（毫秒級直達其他裝置，免等資料庫 WAL）
 * - 軌道 2：Supabase Postgres Changes（資料庫持久化最終一致性，並內建斷線自動重連與補拉）
 */
export function createDualTrackLessonSubscription(
  lessonId: string,
  handlers: LessonRealtimeHandlers,
  mappers: {
    mapPage: (row: Record<string, unknown>) => Page;
    mapStudentDoc: (row: Record<string, unknown>) => StudentDoc;
    mapStudentPageData: (row: Record<string, unknown>) => StudentPageData;
    mapScoreRecord: (row: Record<string, unknown>) => ScoreRecord;
  },
): () => void {
  if (!isSupabaseConfigured()) return () => {};
  const sb = getSupabaseClient();
  if (!sb) return () => {};

  let disposed = false;
  let dbChannel: RealtimeChannel | null = null;
  let reconnectTimer: number | null = null;
  let reconnectAttempt = 0;
  let hasSubscribedDbOnce = false;

  const handleBroadcast = (msg: LessonBroadcastPayload) => {
    if (disposed) return;
    switch (msg.type) {
      case 'student_layer':
        handlers.onStudentLayerBroadcast?.({
          studentDocId: msg.studentDocId,
          pageId: msg.pageId,
          studentStrokes: msg.studentStrokes,
          studentTexts: msg.studentTexts,
        });
        break;
      case 'feedback_layer':
        handlers.onFeedbackLayerBroadcast?.({
          studentDocId: msg.studentDocId,
          pageId: msg.pageId,
          feedbackStrokes: msg.feedbackStrokes,
          feedbackTexts: msg.feedbackTexts,
          stickers: msg.stickers,
        });
        break;
      case 'master_layer':
        handlers.onMasterLayerBroadcast?.({
          pageId: msg.pageId,
          masterStrokes: msg.masterStrokes,
          masterTexts: msg.masterTexts,
        });
        break;
      case 'score_record':
        handlers.onScoreRecordChange?.(msg.record);
        break;
      case 'student_doc':
        handlers.onStudentDocPatchBroadcast?.({
          studentDocId: msg.studentDocId,
          patch: msg.patch,
        });
        break;
      case 'classroom_control':
        handlers.onClassroomControlBroadcast?.(msg.state);
        break;
      case 'classroom_state_request':
        handlers.onClassroomStateRequestBroadcast?.();
        break;
      case 'resync_needed':
        handlers.onNeedResync?.();
        break;
    }
  };

  const releaseBroadcast = acquireBroadcastRoom(
    lessonId,
    handlers.role ?? 'teacher',
    handleBroadcast,
    () => {
    if (!disposed) handlers.onNeedResync?.();
  });

  const connectDbChannel = () => {
    if (disposed) return;
    if (dbChannel) {
      void sb.removeChannel(dbChannel);
      dbChannel = null;
    }

    handlers.onConnectionStateChange?.(hasSubscribedDbOnce ? 'reconnecting' : 'connecting');

    const ch = sb
      .channel(`lesson-db-${lessonId}-${Math.random().toString(36).slice(2, 8)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'pages', filter: `lesson_id=eq.${lessonId}` },
        (payload) => {
          if (!payload.new || typeof payload.new !== 'object' || !('id' in payload.new)) return;
          const row = payload.new as Record<string, unknown>;
          // PostgreSQL 對超過 ~2KB 的未修改 JSONB 欄位會以 TOAST 省略（非陣列），絕不可誤當 [] 洗走筆跡
          const hasToasted =
            !Array.isArray(row.master_strokes) || !Array.isArray(row.master_texts);
          if (hasToasted && typeof row.id === 'string') {
            void sb
              .from('pages')
              .select('*')
              .eq('id', row.id)
              .single()
              .then(({ data }) => {
                if (!disposed && data) {
                  handlers.onPageChange?.(mappers.mapPage(data as Record<string, unknown>));
                }
              });
            return;
          }
          handlers.onPageChange?.(mappers.mapPage(row));
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'student_docs', filter: `lesson_id=eq.${lessonId}` },
        (payload) => {
          if (payload.new && typeof payload.new === 'object' && 'id' in payload.new) {
            handlers.onStudentDocChange?.(
              mappers.mapStudentDoc(payload.new as Record<string, unknown>),
            );
          }
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'student_page_data',
          filter: `lesson_id=eq.${lessonId}`,
        },
        (payload) => {
          if (!payload.new || typeof payload.new !== 'object' || !('id' in payload.new)) return;
          const row = payload.new as Record<string, unknown>;
          // 關鍵修復：PostgreSQL WAL 對未修改的 TOAST JSONB 欄位會省略成非陣列；
          // 若任一陣列欄位缺漏，立即向 DB 單列補讀完整資料，徹底杜絕「貼貼紙／改分時洗走整頁筆跡」
          const hasToasted =
            !Array.isArray(row.student_strokes) ||
            !Array.isArray(row.student_texts) ||
            !Array.isArray(row.feedback_strokes) ||
            !Array.isArray(row.feedback_texts) ||
            !Array.isArray(row.stickers);
          if (hasToasted && typeof row.id === 'string') {
            void sb
              .from('student_page_data')
              .select('*')
              .eq('id', row.id)
              .single()
              .then(({ data }) => {
                if (!disposed && data) {
                  handlers.onStudentPageDataChange?.(
                    mappers.mapStudentPageData(data as Record<string, unknown>),
                  );
                }
              });
            return;
          }
          handlers.onStudentPageDataChange?.(mappers.mapStudentPageData(row));
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'student_zone_scores',
          filter: `lesson_id=eq.${lessonId}`,
        },
        (payload) => {
          if (payload.new && typeof payload.new === 'object' && 'id' in payload.new) {
            handlers.onScoreRecordChange?.(
              mappers.mapScoreRecord(payload.new as Record<string, unknown>),
            );
          }
        },
      )
      .subscribe((status) => {
        if (disposed) return;
        if (status === 'SUBSCRIBED') {
          reconnectAttempt = 0;
          handlers.onConnectionStateChange?.('connected');
          if (hasSubscribedDbOnce) {
            handlers.onNeedResync?.();
          }
          hasSubscribedDbOnce = true;
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          handlers.onConnectionStateChange?.('reconnecting');
          if (reconnectTimer === null) {
            const delay = Math.min(8000, 1200 * Math.pow(1.6, reconnectAttempt));
            reconnectAttempt += 1;
            reconnectTimer = window.setTimeout(() => {
              reconnectTimer = null;
              connectDbChannel();
            }, delay);
          }
        }
      });

    dbChannel = ch;
  };

  connectDbChannel();

  return () => {
    disposed = true;
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    releaseBroadcast();
    if (dbChannel) {
      void sb.removeChannel(dbChannel);
      dbChannel = null;
    }
  };
}
