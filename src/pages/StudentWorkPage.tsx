import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Hand,
  Link2,
  Loader2,
  Lock,
  Timer,
  Upload,
} from 'lucide-react';
import {
  buildStudentPreviewPath,
  calculateStudentLessonScore,
  computeEffectiveLessonScore,
  createCommand,
  type Stroke,
  extractStudentRubricBreakdown,
  filterVisibleStudentPages,
  resolveLessonScoringConfig,
  prepareCanvasImageUpload,
  type StudentDoc,
  type StudentPageData,
  type TextBox,
  type ToolType,
} from '@/core';
import {
  broadcastLessonEvent,
  clearStudentLocalDraftIfUnchanged,
  enqueueLatestWrite,
  flushAllPendingWrites,
  getSyncClientId,
  isLocalWriteFresh,
  isRemoteBroadcastFresh,
  loadPendingStudentLocalDrafts,
  markRemoteBroadcastReceived,
  saveStudentLocalDraft,
  studentRepo,
  subscribeLessonRealtime,
  uploadStudentSelfSubmittedPdf,
  type ClassroomControlState,
  type LessonWorkspaceBundle,
  type RealtimeConnectionState,
} from '@/core/storage';
import { LivePageThumbnail } from '@/canvas/LivePageThumbnail';
import { WorksheetBoard } from '@/canvas/WorksheetBoard';
import { exportStudentPdf } from '@/canvas/exportStudentPdf';
import { formatRemainingSeconds } from '@/components/ClassroomControlPopover';
import {
  PageViewModeToggle,
  ScrollPagesStack,
  usePageViewMode,
} from '@/components/ScrollPagesStack';
import {
  STUDENT_HIGHLIGHTER_COLORS,
  STUDENT_INK_COLORS,
  StudentToolDock,
} from '@/components/StudentToolDock';
import { useToolStore } from '@/store/useToolStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import {
  runScopedRedo,
  runScopedUndo,
  syncHistoryUi,
  useCanvasKeyboardShortcuts,
  workspaceHistory,
} from './useHistoryActions';

export interface StudentWorkPageProps {
  workCode: string;
  studentKey: string;
  mode?: 'work' | 'correction';
  onRedirectToJoin: (workCode: string) => void;
}

/**
 * 學生個人專屬作答／改正工作台（/l/:workCode/:studentKey 或 /c/:workCode/:studentKey）：
 * - 依老師設定階段自動切換：「做功課」（原卷可寫）／「做改正」（原卷與老師紅筆鎖死，僅可書寫獨立改正層）／「已鎖定唯讀」
 * - 支援多份文件切換、頁碼切換、連續捲動、舉手求助與自行匯出個人 PDF
 */
export function StudentWorkPage({
  workCode,
  studentKey,
  mode = 'work',
  onRedirectToJoin,
}: StudentWorkPageProps) {
  const [bundle, setBundle] = useState<LessonWorkspaceBundle | null>(null);
  const [student, setStudent] = useState<StudentDoc | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [activePageId, setActivePageId] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pageViewMode, setPageViewMode] = usePageViewMode('alula_student_view_mode_v1');
  const [scrollToPageNonce, setScrollToPageNonce] = useState(0);

  // 學生端獨立工具狀態（避免染紅老師端預設硃砂紅）
  const [activeTool, setActiveTool] = useState<ToolType>('pen');
  const [inkColor, setInkColor] = useState<string>(
    mode === 'correction' ? '#15803D' : STUDENT_INK_COLORS[0].hex,
  );
  const [highlighterColor, setHighlighterColor] = useState<string>(STUDENT_HIGHLIGHTER_COLORS[0].hex);
  const [penWidthRatio, setPenWidthRatio] = useState(0.0034);
  const [highlighterWidthRatio, setHighlighterWidthRatio] = useState(0.02);
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [pendingOfflineCount, setPendingOfflineCount] = useState<number>(0);
  const [realtimeState, setRealtimeState] = useState<RealtimeConnectionState>('connecting');
  const [dismissedQuickStampIds, setDismissedQuickStampIds] = useState<string[]>([]);
  const [classroomControl, setClassroomControl] = useState<ClassroomControlState>({
    frozen: false,
    timerEndsAt: null,
  });
  const [timerNowMs, setTimerNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!classroomControl.timerEndsAt) return;
    const id = window.setInterval(() => setTimerNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [classroomControl.timerEndsAt]);

  const studentTimerPaused =
    typeof classroomControl.timerPausedRemainingSec === 'number' &&
    classroomControl.timerPausedRemainingSec >= 0;
  const studentTimerText = formatRemainingSeconds(
    classroomControl.timerEndsAt,
    timerNowMs,
    classroomControl.timerPausedRemainingSec,
  );
  const studentTimerUrgent = Boolean(
    !studentTimerPaused &&
      classroomControl.timerEndsAt &&
      classroomControl.timerEndsAt - timerNowMs <= 30_000 &&
      classroomControl.timerEndsAt > timerNowMs,
  );
  const studentTimerEnded = Boolean(
    !studentTimerPaused &&
      classroomControl.timerEndsAt &&
      classroomControl.timerEndsAt <= timerNowMs,
  );
  const [copiedLink, setCopiedLink] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ done: number; total: number } | null>(null);
  const [selfPdfUploadingMsg, setSelfPdfUploadingMsg] = useState<string | null>(null);
  const [selfPdfError, setSelfPdfError] = useState<string | null>(null);
  const selfPdfInputRef = useRef<HTMLInputElement | null>(null);
  const [showScoreBreakdown, setShowScoreBreakdown] = useState(false);

  const applePencilOnly = useToolStore((s) => s.applePencilOnly);
  const doubleTapSwitchEnabled = useToolStore((s) => s.doubleTapSwitchEnabled);
  const canUndo = useToolStore((s) => s.canUndo);
  const canRedo = useToolStore((s) => s.canRedo);
  const toggleApplePencilOnly = useToolStore((s) => s.toggleApplePencilOnly);
  const showToast = useWorkspaceStore((s) => s.showToast);

  useEffect(() => {
    let active = true;
    setLoading(true);

    void (async () => {
      const result = await studentRepo.loadStudentWorkspace(workCode, studentKey);
      if (!active) return;
      if (!result) {
        onRedirectToJoin(workCode);
        return;
      }

      const { bundle: loaded, student: foundStudent } = result;

      // /l/:workCode/:studentKey（書寫連結）一律容許學生作答／改正；唯讀查卷請用 /v/:workCode/:studentKey
      setBundle(loaded);
      setStudent(foundStudent);

      // 優先定位至首份含頁面的文件
      const firstDoc = loaded.documents[0] ?? null;
      const firstPage = firstDoc
        ? loaded.pages
            .filter((p) => p.documentId === firstDoc.id)
            .sort((a, b) => a.sortOrder - b.sortOrder)[0] ?? null
        : loaded.pages[0] ?? null;

      setActiveDocId(firstDoc?.id ?? null);
      setActivePageId(firstPage?.id ?? null);
      setLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [workCode, studentKey, onRedirectToJoin]);

  // 背景安全補拉（切回分頁、恢復連線、斷線重連、或定期低頻保底時呼叫，絕不覆蓋本地剛畫的新筆跡）
  const syncLatestStudentWorkspace = useCallback(async () => {
    const result = await studentRepo.loadStudentWorkspace(workCode, studentKey);
    if (!result) return;
    const { bundle: fresh, student: freshStudent } = result;
    setStudent((prev) => {
      if (!prev) return freshStudent;
      const helpKey = `student-doc:${freshStudent.id}`;
      return isLocalWriteFresh(helpKey)
        ? { ...freshStudent, needHelp: prev.needHelp }
        : freshStudent;
    });
    setBundle((prev) => {
      if (!prev) return fresh;
      const prevByPage = new Map(
        prev.studentPageData
          .filter((pd) => pd.studentDocId === freshStudent.id)
          .map((pd) => [pd.pageId, pd]),
      );
      const mergedPageData = fresh.studentPageData.map((remotePd) => {
        if (remotePd.studentDocId !== freshStudent.id) return remotePd;
        const localPd = prevByPage.get(remotePd.pageId);
        if (!localPd) return remotePd;
        const keepStudent =
          isLocalWriteFresh(`student-layer:${freshStudent.id}:${remotePd.pageId}`) ||
          isRemoteBroadcastFresh(`student-layer:${freshStudent.id}:${remotePd.pageId}`);
        const keepFeedback = isRemoteBroadcastFresh(
          `feedback-layer:${freshStudent.id}:${remotePd.pageId}`,
        );
        const candidate =
          !keepStudent && !keepFeedback
            ? remotePd
            : {
                ...remotePd,
                ...(keepStudent
                  ? {
                      studentStrokes: localPd.studentStrokes,
                      studentTexts: localPd.studentTexts,
                    }
                  : {}),
                ...(keepFeedback
                  ? {
                      feedbackStrokes: localPd.feedbackStrokes,
                      feedbackTexts: localPd.feedbackTexts,
                      stickers: localPd.stickers,
                    }
                  : {}),
              };
        return JSON.stringify(localPd) === JSON.stringify(candidate) ? localPd : candidate;
      });
      // 若本地剛在新頁落筆但雲端尚未有該頁紀錄，保留本地紀錄
      for (const localPd of prev.studentPageData) {
        if (
          localPd.studentDocId === freshStudent.id &&
          !mergedPageData.some((pd) => pd.pageId === localPd.pageId) &&
          (isLocalWriteFresh(`student-layer:${freshStudent.id}:${localPd.pageId}`) ||
            isRemoteBroadcastFresh(`feedback-layer:${freshStudent.id}:${localPd.pageId}`))
        ) {
          mergedPageData.push(localPd);
        }
      }
      const prevPagesById = new Map(prev.pages.map((p) => [p.id, p]));
      const mergedPages = fresh.pages.map((rp) => {
        const lp = prevPagesById.get(rp.id);
        if (lp && isRemoteBroadcastFresh(`master-layer:${rp.id}`)) {
          return lp;
        }
        return lp && JSON.stringify(lp) === JSON.stringify(rp) ? lp : rp;
      });
      return {
        ...fresh,
        pages: mergedPages,
        studentPageData: mergedPageData,
      };
    });
  }, [workCode, studentKey]);

  // 切回分頁／iPad 喚醒／恢復網路時補拉一次（節流 12 秒防切換視窗頻繁重拉造成閃爍）
  useEffect(() => {
    if (!bundle?.lesson.id || !student?.id) return;
    let lastSyncAt = Date.now();
    const onVisibility = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastSyncAt >= 12000) {
        lastSyncAt = Date.now();
        void syncLatestStudentWorkspace();
      }
    };
    const refreshPendingDraftCount = () => {
      if (!student?.id) return;
      setPendingOfflineCount(loadPendingStudentLocalDrafts(student.id).length);
    };
    const onOffline = () => {
      setIsOnline(false);
      refreshPendingDraftCount();
    };
    const onOnline = () => {
      setIsOnline(true);
      lastSyncAt = Date.now();
      flushAllPendingWrites();
      // 斷網恢復後自動補傳本機暫存草稿，確保課室 Wi-Fi 閃斷零筆跡流失
      if (student?.id) {
        const drafts = loadPendingStudentLocalDrafts(student.id);
        setPendingOfflineCount(drafts.length);
        if (drafts.length > 0) {
          showToast(`Wi-Fi 已恢復，正在自動補傳 ${drafts.length} 頁暫存筆跡…`, 'info');
          void Promise.all(
            drafts.map(async (draft) => {
              try {
                await studentRepo.saveStudentLayer({
                  studentDocId: student.id,
                  pageId: draft.pageId,
                  studentStrokes: draft.studentStrokes,
                  studentTexts: draft.studentTexts,
                });
                clearStudentLocalDraftIfUnchanged(student.id, draft.pageId, draft.updatedAt);
              } catch {
                // 保留草稿待下次重試
              }
            }),
          ).finally(() => {
            const left = loadPendingStudentLocalDrafts(student.id).length;
            setPendingOfflineCount(left);
            if (left === 0) {
              showToast('所有離線暫存筆跡已自動同步至雲端', 'success');
            }
          });
        }
      }
      void syncLatestStudentWorkspace();
    };
    window.addEventListener('offline', onOffline);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    const pendingPoll = window.setInterval(refreshPendingDraftCount, 5000);
    return () => {
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
      window.clearInterval(pendingPoll);
    };
  }, [bundle?.lesson.id, student?.id, syncLatestStudentWorkspace]);

  // 切換頁面或切換文件時立即沖刷前頁尚未落盤的防抖快照，確保跨頁零漏存
  useEffect(() => {
    return () => {
      flushAllPendingWrites();
    };
  }, [activePageId, activeDocId]);

  // 學生開啟頁面或斷線重開時，自動檢查 iPad 本機 localStorage 是否有尚未成功寫入雲端的草稿並自動補傳
  useEffect(() => {
    if (!bundle?.lesson.id || !student?.id) return;
    const drafts = loadPendingStudentLocalDrafts(student.id);
    if (drafts.length === 0) return;

    const toRecover = drafts.filter((draft) => {
      const serverPd = bundle.studentPageData.find(
        (pd) => pd.studentDocId === student.id && pd.pageId === draft.pageId,
      );
      const serverMs = serverPd?.updatedAt ? Date.parse(serverPd.updatedAt) || 0 : 0;
      return draft.updatedAt > serverMs + 1000;
    });
    if (toRecover.length === 0) return;

    setBundle((prev) => {
      if (!prev) return prev;
      const nextList = [...prev.studentPageData];
      for (const draft of toRecover) {
        const idx = nextList.findIndex(
          (pd) => pd.studentDocId === student.id && pd.pageId === draft.pageId,
        );
        if (idx >= 0) {
          nextList[idx] = {
            ...nextList[idx],
            studentStrokes: draft.studentStrokes,
            studentTexts: draft.studentTexts,
            updatedAt: new Date(draft.updatedAt).toISOString(),
          };
        } else {
          nextList.push({
            id: `spd_${student.id}_${draft.pageId}`,
            studentDocId: student.id,
            pageId: draft.pageId,
            studentStrokes: draft.studentStrokes,
            studentTexts: draft.studentTexts,
            feedbackStrokes: [],
            feedbackTexts: [],
            stickers: [],
            pageThumbUrl: null,
            updatedAt: new Date(draft.updatedAt).toISOString(),
          });
        }
      }
      return { ...prev, studentPageData: nextList };
    });

    for (const draft of toRecover) {
      broadcastLessonEvent(bundle.lesson.id, {
        type: 'student_layer',
        senderId: getSyncClientId(),
        sentAt: Date.now(),
        studentDocId: student.id,
        pageId: draft.pageId,
        studentStrokes: draft.studentStrokes,
        studentTexts: draft.studentTexts,
      });
      void enqueueLatestWrite(`student-layer:${student.id}:${draft.pageId}`, async () => {
        await studentRepo.saveStudentLayer({
          studentDocId: student.id,
          pageId: draft.pageId,
          studentStrokes: draft.studentStrokes,
          studentTexts: draft.studentTexts,
        });
      }).then(() => {
        clearStudentLocalDraftIfUnchanged(student.id, draft.pageId, draft.updatedAt);
      });
    }
    showToast(`已從本機自動恢復並補傳 ${toRecover.length} 頁未同步筆跡`, 'info');
  }, [bundle?.lesson.id, student?.id]);

  // 僅於 Realtime 斷線重連期間啟動 15 秒保底補拉（降低 Supabase Disk IO；連線穩定時完全交由雙軌 Realtime）
  useEffect(() => {
    if (!bundle?.lesson.id || !student?.id) return;
    if (realtimeState === 'connected') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncLatestStudentWorkspace();
      }
    }, 15000);
    return () => window.clearInterval(timer);
  }, [bundle?.lesson.id, student?.id, realtimeState, syncLatestStudentWorkspace]);

  // Supabase 雙軌 Realtime（Broadcast 毫秒級直送 + Postgres Changes 雙保險）
  useEffect(() => {
    const lessonId = bundle?.lesson.id;
    const studentId = student?.id;
    if (!lessonId || !studentId) return;

    return subscribeLessonRealtime(lessonId, {
      role: 'student',
      onConnectionStateChange: (next) => {
        setRealtimeState(next);
        if (next === 'connected') {
          broadcastLessonEvent(lessonId, {
            type: 'classroom_state_request',
            senderId: getSyncClientId(),
            sentAt: Date.now(),
          });
        }
      },
      onClassroomControlBroadcast: (nextState) => {
        setTimerNowMs(Date.now());
        setClassroomControl(nextState);
      },
      onNeedResync: () => {
        void syncLatestStudentWorkspace();
      },
      onPageChange: (updatedPage) => {
        if (isRemoteBroadcastFresh(`master-layer:${updatedPage.id}`)) return;
        setBundle((prev) => {
          if (!prev) return prev;
          const exists = prev.pages.some((p) => p.id === updatedPage.id);
          return {
            ...prev,
            pages: exists
              ? prev.pages.map((p) => (p.id === updatedPage.id ? updatedPage : p))
              : [...prev.pages, updatedPage],
          };
        });
      },
      onMasterLayerBroadcast: ({ pageId, masterStrokes, masterTexts }) => {
        markRemoteBroadcastReceived(`master-layer:${pageId}`);
        setBundle((prev) => {
          if (!prev) return prev;
          return {
            ...prev,
            pages: prev.pages.map((p) =>
              p.id === pageId ? { ...p, masterStrokes, masterTexts } : p,
            ),
          };
        });
      },
      onStudentDocChange: (updatedStu) => {
        if (updatedStu.id !== studentId) return;
        const helpKey = `student-doc:${studentId}`;
        setStudent((prev) =>
          prev && (isLocalWriteFresh(helpKey) || isRemoteBroadcastFresh(helpKey))
            ? { ...updatedStu, needHelp: prev.needHelp }
            : updatedStu,
        );
      },
      onStudentDocPatchBroadcast: ({ studentDocId, patch }) => {
        if (studentDocId !== studentId) return;
        markRemoteBroadcastReceived(`student-doc:${studentDocId}`);
        setStudent((prev) => (prev ? { ...prev, ...patch } : prev));
      },
      onFeedbackLayerBroadcast: ({
        studentDocId,
        pageId,
        feedbackStrokes,
        feedbackTexts,
        stickers,
      }) => {
        if (studentDocId !== studentId) return;
        markRemoteBroadcastReceived(`feedback-layer:${studentDocId}:${pageId}`);
        setBundle((prev) => {
          if (!prev) return prev;
          const idx = prev.studentPageData.findIndex(
            (pd) => pd.studentDocId === studentDocId && pd.pageId === pageId,
          );
          if (idx >= 0) {
            return {
              ...prev,
              studentPageData: prev.studentPageData.map((pd, i) =>
                i === idx ? { ...pd, feedbackStrokes, feedbackTexts, stickers } : pd,
              ),
            };
          }
          return {
            ...prev,
            studentPageData: [
              ...prev.studentPageData,
              {
                id: `live_${studentDocId}_${pageId}`,
                studentDocId,
                pageId,
                studentStrokes: [],
                studentTexts: [],
                feedbackStrokes,
                feedbackTexts,
                stickers,
                pageThumbUrl: null,
                updatedAt: new Date().toISOString(),
              },
            ],
          };
        });
      },
      onStudentLayerBroadcast: ({ studentDocId, pageId, studentStrokes, studentTexts }) => {
        if (studentDocId !== studentId) return;
        // 支援學生同時開兩部機續寫，但絕不覆蓋正在本機書寫中的筆跡
        if (isLocalWriteFresh(`student-layer:${studentDocId}:${pageId}`)) return;
        markRemoteBroadcastReceived(`student-layer:${studentDocId}:${pageId}`);
        setBundle((prev) => {
          if (!prev) return prev;
          const idx = prev.studentPageData.findIndex(
            (pd) => pd.studentDocId === studentDocId && pd.pageId === pageId,
          );
          if (idx >= 0) {
            return {
              ...prev,
              studentPageData: prev.studentPageData.map((pd, i) =>
                i === idx ? { ...pd, studentStrokes, studentTexts } : pd,
              ),
            };
          }
          return {
            ...prev,
            studentPageData: [
              ...prev.studentPageData,
              {
                id: `live_${studentDocId}_${pageId}`,
                studentDocId,
                pageId,
                studentStrokes,
                studentTexts,
                feedbackStrokes: [],
                feedbackTexts: [],
                stickers: [],
                pageThumbUrl: null,
                updatedAt: new Date().toISOString(),
              },
            ],
          };
        });
      },
      onStudentPageDataChange: (updatedPd) => {
        if (updatedPd.studentDocId !== studentId) return;
        const studentKey = `student-layer:${studentId}:${updatedPd.pageId}`;
        const feedbackKey = `feedback-layer:${studentId}:${updatedPd.pageId}`;
        const keepStudent = isLocalWriteFresh(studentKey) || isRemoteBroadcastFresh(studentKey);
        const keepFeedback = isRemoteBroadcastFresh(feedbackKey);
        if (keepStudent && keepFeedback) return;
        setBundle((prev) => {
          if (!prev) return prev;
          const idx = prev.studentPageData.findIndex(
            (pd) => pd.studentDocId === updatedPd.studentDocId && pd.pageId === updatedPd.pageId,
          );
          if (idx >= 0) {
            return {
              ...prev,
              studentPageData: prev.studentPageData.map((pd, i) =>
                i === idx
                  ? {
                      ...pd,
                      ...(keepStudent
                        ? {}
                        : {
                            studentStrokes: updatedPd.studentStrokes,
                            studentTexts: updatedPd.studentTexts,
                          }),
                      ...(keepFeedback
                        ? {}
                        : {
                            feedbackStrokes: updatedPd.feedbackStrokes,
                            feedbackTexts: updatedPd.feedbackTexts,
                            stickers: updatedPd.stickers,
                          }),
                      customBaseImageUrl: updatedPd.customBaseImageUrl,
                    }
                  : pd,
              ),
            };
          }
          return { ...prev, studentPageData: [...prev.studentPageData, updatedPd] };
        });
      },
      onScoreRecordChange: (updatedScore) => {
        if (updatedScore.studentDocId !== studentId) return;
        setBundle((prev) => {
          if (!prev) return prev;
          const idx = prev.scoreRecords.findIndex(
            (r) => r.studentDocId === updatedScore.studentDocId && r.zoneId === updatedScore.zoneId,
          );
          if (idx >= 0) {
            return {
              ...prev,
              scoreRecords: prev.scoreRecords.map((r, i) => (i === idx ? updatedScore : r)),
            };
          }
          return { ...prev, scoreRecords: [...prev.scoreRecords, updatedScore] };
        });
      },
    });
  }, [bundle?.lesson.id, student?.id, syncLatestStudentWorkspace]);

  const docPages = useMemo(() => {
    if (!bundle || !activeDocId) return [];
    const raw = bundle.pages
      .filter((p) => p.documentId === activeDocId)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    if (!student) return raw;
    const stuPageData = bundle.studentPageData.filter((pd) => pd.studentDocId === student.id);
    return filterVisibleStudentPages(raw, stuPageData, { lessonMode: bundle.lesson.mode });
  }, [bundle, activeDocId, student]);

  const activePage = useMemo(() => {
    if (!docPages.length) return null;
    return docPages.find((p) => p.id === activePageId) ?? docPages[0] ?? null;
  }, [docPages, activePageId]);

  const activePageIndex = useMemo(
    () => docPages.findIndex((p) => p.id === activePageId),
    [docPages, activePageId],
  );

  const activeStudentPageData = useMemo(() => {
    if (!bundle || !student || !activePage) return null;
    return (
      bundle.studentPageData.find(
        (pd) => pd.studentDocId === student.id && pd.pageId === activePage.id,
      ) ?? null
    );
  }, [bundle, student, activePage]);

  const pageZones = useMemo(() => {
    if (!bundle || !activePage) return [];
    return bundle.zones
      .filter((z) => z.pageId === activePage.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
  }, [bundle, activePage]);

  const studentScoreSummary = useMemo(() => {
    if (!bundle || !student) return null;
    return calculateStudentLessonScore({
      student,
      documents: bundle.documents,
      pages: bundle.pages,
      zones: bundle.zones,
      pageDataList: bundle.studentPageData.filter((pd) => pd.studentDocId === student.id),
      scoreRecords: bundle.scoreRecords.filter((r) => r.studentDocId === student.id),
    });
  }, [bundle, student]);

  const allStudentZoneScores = useMemo(() => {
    if (!studentScoreSummary) return [];
    return studentScoreSummary.documentSummaries.flatMap((ds) => ds.zoneScores);
  }, [studentScoreSummary]);

  const studentZoneScoreMap = useMemo(() => {
    const map = new Map<string, number | null>();
    allStudentZoneScores.forEach((zs) => map.set(zs.zone.id, zs.score));
    return map;
  }, [allStudentZoneScores]);

  const rawRubricBreakdown = useMemo(
    () =>
      bundle && student
        ? extractStudentRubricBreakdown(bundle.studentPageData, student.id)
        : null,
    [bundle, student],
  );

  const lessonScoringConfig = useMemo(
    () => resolveLessonScoringConfig(bundle?.lesson),
    [bundle?.lesson],
  );

  const effectiveStudentScore = useMemo(
    () =>
      computeEffectiveLessonScore({
        config: lessonScoringConfig,
        rawEarned: studentScoreSummary?.totalScore ?? null,
        rawMax: studentScoreSummary?.maxScore ?? 0,
        manualTotalScore: student?.manualTotalScore ?? null,
        zones: bundle?.zones ?? [],
        zoneScoreMap: studentZoneScoreMap,
        rubricBreakdown: rawRubricBreakdown,
      }),
    [
      lessonScoringConfig,
      studentScoreSummary,
      student?.manualTotalScore,
      bundle?.zones,
      studentZoneScoreMap,
      rawRubricBreakdown,
    ],
  );

  const rubricBreakdown = effectiveStudentScore.showRubricBreakdown ? rawRubricBreakdown : null;

  const hasAnyGradedScore = useMemo(
    () => effectiveStudentScore.earned !== null && effectiveStudentScore.earned > 0,
    [effectiveStudentScore.earned],
  );

  const historyScopeKey =
    student && activePage ? `student:${student.id}:${activePage.id}` : 'student:none';

  useCanvasKeyboardShortcuts(historyScopeKey);

  const applyStudentPagePatch = useCallback(
    (pageId: string, nextStrokes: Stroke[], nextTexts: TextBox[]) => {
      if (!student) return;
      const now = new Date().toISOString();

      setBundle((prev) => {
        if (!prev) return prev;
        const idx = prev.studentPageData.findIndex(
          (pd) => pd.studentDocId === student.id && pd.pageId === pageId,
        );
        let nextList: StudentPageData[];
        if (idx >= 0) {
          nextList = prev.studentPageData.map((pd, i) =>
            i === idx
              ? { ...pd, studentStrokes: nextStrokes, studentTexts: nextTexts, updatedAt: now }
              : pd,
          );
        } else {
          nextList = [
            ...prev.studentPageData,
            {
              id: `temp_${student.id}_${pageId}`,
              studentDocId: student.id,
              pageId,
              studentStrokes: nextStrokes,
              studentTexts: nextTexts,
              feedbackStrokes: [],
              feedbackTexts: [],
              stickers: [],
              pageThumbUrl: null,
              updatedAt: now,
            },
          ];
        }
        return { ...prev, studentPageData: nextList };
      });

      // 0. 立即寫入本機 localStorage 雙重暫存（防 iPad Safari 背景休眠或斷線遺失筆跡）
      const draftTs = saveStudentLocalDraft({
        studentDocId: student.id,
        pageId,
        studentStrokes: nextStrokes,
        studentTexts: nextTexts,
      });

      // 1. 立即透過 Realtime Broadcast 毫秒級直送老師端（0 DB 寫入、無需等 WAL）
      broadcastLessonEvent(bundle?.lesson.id, {
        type: 'student_layer',
        senderId: getSyncClientId(),
        sentAt: Date.now(),
        studentDocId: student.id,
        pageId,
        studentStrokes: nextStrokes,
        studentTexts: nextTexts,
      });

      // 2. 經由 15 秒 ± 4 秒隨機錯峰防抖（最長 45 秒必存一次）合併寫入 Postgres，
      //    確保 35 人同時書寫時不撞秒、不爆 Disk IO／WAL；換頁／鎖屏／離頁時會自動立即沖刷
      setSaveState('saving');
      const writeKey = `student-layer:${student.id}:${pageId}`;
      void enqueueLatestWrite(
        writeKey,
        async () => {
          await studentRepo.saveStudentLayer({
            studentDocId: student.id,
            pageId,
            studentStrokes: nextStrokes,
            studentTexts: nextTexts,
          });
        },
        { debounceMs: 15000, jitterMs: 4000, maxWaitMs: 45000 },
      )
        .then(() => {
          clearStudentLocalDraftIfUnchanged(student.id, pageId, draftTs);
          setSaveState('saved');
        })
        .catch(() => {
          showToast('雲端暫存稍後將自動重試，本機已安全保留你的作答。', 'info');
        });
    },
    [student, bundle?.lesson.id, showToast],
  );

  const isLockedReadOnly = Boolean(
    bundle?.lesson.submissionLocked && !bundle?.lesson.correctionEnabled,
  );
  const isCorrectionMode =
    mode === 'correction' ||
    Boolean(bundle?.lesson.submissionLocked && bundle?.lesson.correctionEnabled);

  useEffect(() => {
    if (isCorrectionMode) {
      setInkColor('#15803D');
    }
  }, [isCorrectionMode]);

  const applyCorrectionPagePatch = useCallback(
    (pageId: string, nextStrokes: Stroke[], nextTexts: TextBox[]) => {
      if (!student) return;
      const now = new Date().toISOString();
      setBundle((prev) => {
        if (!prev) return prev;
        const idx = prev.studentPageData.findIndex(
          (pd) => pd.studentDocId === student.id && pd.pageId === pageId,
        );
        let nextList: StudentPageData[];
        if (idx >= 0) {
          nextList = prev.studentPageData.map((pd, i) =>
            i === idx
              ? { ...pd, correctionStrokes: nextStrokes, correctionTexts: nextTexts, updatedAt: now }
              : pd,
          );
        } else {
          nextList = [
            ...prev.studentPageData,
            {
              id: `local_${student.id}_${pageId}`,
              studentDocId: student.id,
              pageId,
              studentStrokes: [],
              studentTexts: [],
              feedbackStrokes: [],
              feedbackTexts: [],
              correctionStrokes: nextStrokes,
              correctionTexts: nextTexts,
              stickers: [],
              pageThumbUrl: null,
              updatedAt: now,
            },
          ];
        }
        return { ...prev, studentPageData: nextList };
      });
      setSaveState('saving');
      const writeKey = `student-correction:${student.id}:${pageId}`;
      void enqueueLatestWrite(
        writeKey,
        async () => {
          await studentRepo.saveStudentCorrectionLayer({
            studentDocId: student.id,
            pageId,
            correctionStrokes: nextStrokes,
            correctionTexts: nextTexts,
          });
        },
        { debounceMs: 1200, jitterMs: 400, maxWaitMs: 5000 },
      )
        .then(() => setSaveState('saved'))
        .catch(() => {
          showToast('改正雲端儲存稍後重試，請確認老師已開放改正模式。', 'info');
        });
    },
    [student, showToast],
  );

  const handleCommitStrokes = useCallback(
    (
      prev: Stroke[],
      next: Stroke[],
      kind: 'stroke:add' | 'stroke:erase',
      label: string,
    ) => {
      if (!activePage || isLockedReadOnly) return;
      const pageId = activePage.id;
      const prevSnap = [...prev];
      const nextSnap = [...next];
      if (isCorrectionMode) {
        const curTexts = activeStudentPageData?.correctionTexts ?? [];
        const cmd = createCommand({
          kind,
          label,
          scopeKey: historyScopeKey,
          execute: () => applyCorrectionPagePatch(pageId, nextSnap, curTexts),
          undo: () => applyCorrectionPagePatch(pageId, prevSnap, curTexts),
        });
        workspaceHistory.getStack(historyScopeKey).push(cmd);
        syncHistoryUi(historyScopeKey);
        return;
      }
      const currentTexts = activeStudentPageData?.studentTexts ?? [];

      const cmd = createCommand({
        kind,
        label,
        scopeKey: historyScopeKey,
        execute: () => applyStudentPagePatch(pageId, nextSnap, currentTexts),
        undo: () => applyStudentPagePatch(pageId, prevSnap, currentTexts),
      });
      workspaceHistory.getStack(historyScopeKey).push(cmd);
      syncHistoryUi(historyScopeKey);
    },
    [
      activePage,
      activeStudentPageData,
      historyScopeKey,
      applyStudentPagePatch,
      applyCorrectionPagePatch,
      isCorrectionMode,
      isLockedReadOnly,
    ],
  );

  const handleCommitTexts = useCallback(
    (
      prev: TextBox[],
      next: TextBox[],
      kind: 'text:add' | 'text:move' | 'text:resize' | 'text:update' | 'text:delete',
      label: string,
    ) => {
      if (!activePage || isLockedReadOnly) return;
      const pageId = activePage.id;
      const prevSnap = [...prev];
      const nextSnap = [...next];
      if (isCorrectionMode) {
        const curStrokes = activeStudentPageData?.correctionStrokes ?? [];
        const cmd = createCommand({
          kind,
          label,
          scopeKey: historyScopeKey,
          execute: () => applyCorrectionPagePatch(pageId, curStrokes, nextSnap),
          undo: () => applyCorrectionPagePatch(pageId, curStrokes, prevSnap),
        });
        workspaceHistory.getStack(historyScopeKey).push(cmd);
        syncHistoryUi(historyScopeKey);
        return;
      }
      const currentStrokes = activeStudentPageData?.studentStrokes ?? [];

      const cmd = createCommand({
        kind,
        label,
        scopeKey: historyScopeKey,
        execute: () => applyStudentPagePatch(pageId, currentStrokes, nextSnap),
        undo: () => applyStudentPagePatch(pageId, currentStrokes, prevSnap),
      });
      workspaceHistory.getStack(historyScopeKey).push(cmd);
      syncHistoryUi(historyScopeKey);
    },
    [
      activePage,
      activeStudentPageData,
      historyScopeKey,
      applyStudentPagePatch,
      applyCorrectionPagePatch,
      isCorrectionMode,
      isLockedReadOnly,
    ],
  );

  const handleClearStudentPage = useCallback(() => {
    if (!activePage) return;
    const prevStrokes = activeStudentPageData?.studentStrokes ?? [];
    const prevTexts = activeStudentPageData?.studentTexts ?? [];
    if (prevStrokes.length === 0 && prevTexts.length === 0) return;

    const pageId = activePage.id;
    const cmd = createCommand({
      kind: 'batch',
      label: '清空本頁作答',
      scopeKey: historyScopeKey,
      execute: () => applyStudentPagePatch(pageId, [], []),
      undo: () => applyStudentPagePatch(pageId, prevStrokes, prevTexts),
    });
    workspaceHistory.getStack(historyScopeKey).push(cmd);
    syncHistoryUi(historyScopeKey);
    showToast('已清空本頁作答（可按復原還原）', 'info');
  }, [activePage, activeStudentPageData, historyScopeKey, applyStudentPagePatch, showToast]);

  const handleSelectTool = (tool: ToolType) => {
    setActiveTool((curr) => (curr === tool && tool !== 'hand' ? 'hand' : tool));
  };

  const handleQuickSwitchPenEraser = useCallback(() => {
    setActiveTool((curr) => (curr === 'pen' || curr === 'highlighter' ? 'eraser' : 'pen'));
  }, []);

  const handleSwitchDoc = (docId: string) => {
    if (!bundle) return;
    setActiveDocId(docId);
    const first = bundle.pages
      .filter((p) => p.documentId === docId)
      .sort((a, b) => a.sortOrder - b.sortOrder)[0];
    setActivePageId(first?.id ?? null);
  };

  const handleStepPage = (delta: number) => {
    const nextIdx = activePageIndex + delta;
    if (nextIdx >= 0 && nextIdx < docPages.length) {
      setActivePageId(docPages[nextIdx].id);
    }
  };

  const handleToggleNeedHelp = async () => {
    if (!student) return;
    const nextHelp = !student.needHelp;
    setStudent({ ...student, needHelp: nextHelp });
    broadcastLessonEvent(bundle?.lesson.id, {
      type: 'student_doc',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      studentDocId: student.id,
      patch: { needHelp: nextHelp },
    });
    void enqueueLatestWrite(`student-doc:${student.id}`, async () => {
      await studentRepo.toggleStudentNeedHelp(student.id, nextHelp);
    });
    showToast(nextHelp ? '已舉手向老師求助' : '已取消舉手', 'info');
  };

  const handleCopyPersonalLink = async () => {
    if (!student) return;
    const previewUrl = `${window.location.origin}${buildStudentPreviewPath(
      bundle?.lesson.workCode ?? workCode,
      student.studentKey,
    )}`;
    try {
      if (navigator.clipboard?.writeText && window.isSecureContext) {
        await navigator.clipboard.writeText(previewUrl);
      } else {
        const ta = document.createElement('textarea');
        ta.value = previewUrl;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedLink(true);
      showToast('已複製純預覽唯讀連結（交卷／查閱安全防誤改）', 'success');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      showToast(`唯讀連結：${previewUrl}`, 'info');
    }
  };

  const handleExportPdf = async () => {
    if (!bundle || !student || exportProgress) return;
    const myPageData = bundle.studentPageData.filter((pd) => pd.studentDocId === student.id);
    setExportProgress({ done: 0, total: bundle.pages.length });
    try {
      await exportStudentPdf({
        lessonTitle: bundle.lesson.title,
        studentDisplayName: student.studentKey,
        documents: bundle.documents,
        pages: bundle.pages,
        zones: bundle.zones,
        zoneScoreMap: studentZoneScoreMap,
        totalEarned: effectiveStudentScore.earned,
        totalMax: effectiveStudentScore.max,
        studentPageData: myPageData,
        includeTypoWallAppendix: Boolean(lessonScoringConfig.includeTypoReport),
        onProgress: (done, total) => setExportProgress({ done, total }),
      });
      showToast('已匯出個人工作紙 PDF，可直接交上 Google Classroom', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '匯出 PDF 失敗，請重試', 'error');
    } finally {
      setExportProgress(null);
    }
  };

  if (loading || !bundle || !student) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#F2F2F7] text-slate-500">
        <Loader2 className="mb-3 h-7 w-7 animate-spin text-[#383B38]" />
        <p className="text-sm font-semibold">正在開啟個人工作紙…</p>
      </div>
    );
  }

  // ── 學生自助交卷模式（Batch · Strict PDF Only）：無畫筆與其他多餘掣，純 PDF 投遞箱＋即時預覽 ──
  if (
    mode === 'work' &&
    bundle.lesson.mode === 'batch' &&
    lessonScoringConfig.studentSelfUploadPdf
  ) {
    const primaryDoc = bundle.documents[0] ?? null;
    const primaryDocPages = primaryDoc
      ? bundle.pages
          .filter((p) => p.documentId === primaryDoc.id)
          .sort((a, b) => a.sortOrder - b.sortOrder)
      : [];
    const submittedPageEntries = primaryDocPages
      .map((page, idx) => {
        const pd =
          bundle.studentPageData.find(
            (item) => item.studentDocId === student.id && item.pageId === page.id,
          ) ?? null;
        return { page, pd, pageNum: idx + 1 };
      })
      .filter((entry) => Boolean(entry.pd?.customBaseImageUrl));
    const hasSubmittedPdf = submittedPageEntries.length > 0;
    const isSubmissionClosed = Boolean(bundle.lesson.submissionLocked);

    const handleStudentPickPdf = async (file: File | null) => {
      if (!file || !primaryDoc || selfPdfUploadingMsg || isSubmissionClosed) return;
      setSelfPdfError(null);
      setSelfPdfUploadingMsg('正在驗證 PDF 檔案…');
      try {
        const res = await uploadStudentSelfSubmittedPdf({
          lessonId: bundle.lesson.id,
          documentId: primaryDoc.id,
          studentDocId: student.id,
          existingDocPages: primaryDocPages,
          file,
          onProgress: (detail) => setSelfPdfUploadingMsg(detail),
        });
        await syncLatestStudentWorkspace();
        showToast(`已成功提交答卷（共 ${res.pageCount} 頁）`, 'success');
      } catch (err) {
        setSelfPdfError(err instanceof Error ? err.message : '上載 PDF 失敗，請重試。');
      } finally {
        setSelfPdfUploadingMsg(null);
      }
    };

    return (
      <div className="flex min-h-dvh w-screen flex-col bg-[#F6F2EA]">
        <header className="z-20 shrink-0 border-b border-[#E7DFD1] bg-[#FAF6EE]/95 pt-[env(safe-area-inset-top)] shadow-2xs backdrop-blur-md">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <img
                src="/alula-logo.jpg"
                alt="Alula"
                className="h-7 w-7 shrink-0 rounded-lg border border-[#E7DFD1] object-cover"
              />
              <span className="inline-flex shrink-0 items-center rounded-xl bg-[#6C7278] px-2.5 py-1 text-xs font-extrabold text-white">
                {student.studentKey}
              </span>
              <h1 className="truncate text-sm font-extrabold text-[#1C1917]">
                {bundle.lesson.title}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => {
                window.history.pushState(null, '', '/student');
                window.dispatchEvent(new Event('alula:routechange'));
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[#DCDCD5] bg-white px-3 py-1.5 text-xs font-bold text-[#44403C] hover:bg-[#FAF6EE]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>返回功課一覽</span>
            </button>
          </div>
        </header>

        <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-6">
          <input
            ref={selfPdfInputRef}
            type="file"
            accept="application/pdf,.pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              e.target.value = '';
              void handleStudentPickPdf(f);
            }}
          />

          {/* 狀態卡片 + 純 PDF 投遞箱 */}
          <div className="rounded-3xl border border-[#E7DFD1] bg-white p-6 shadow-sm">
            {isSubmissionClosed ? (
              <div className="flex flex-col items-center gap-2 py-4 text-center">
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-slate-600">
                  <Lock className="h-6 w-6" />
                </span>
                <h2 className="text-base font-extrabold text-[#1C1917]">老師已截止收卷</h2>
                <p className="text-xs text-[#6E6259]">
                  {hasSubmittedPdf
                    ? `你已提交共 ${submittedPageEntries.length} 頁 PDF，目前無法更改；老師批改完畢後可於功課一覽查看批改結果。`
                    : '此功課已鎖定截止，未能再上載檔案；如有需要請聯絡任課老師。'}
                </p>
              </div>
            ) : hasSubmittedPdf ? (
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#EDF3EF] text-[#3F5F4B]">
                    <CheckCircle2 className="h-6 w-6" />
                  </span>
                  <div>
                    <h2 className="text-base font-extrabold text-[#1C1917]">
                      已成功提交答卷（共 {submittedPageEntries.length} 頁 PDF）
                    </h2>
                    <p className="mt-0.5 text-xs text-[#6E6259]">
                      請檢查下方每頁縮圖有否倒轉或漏頁；老師未截止前可隨時重新上載覆蓋。
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={Boolean(selfPdfUploadingMsg)}
                  onClick={() => selfPdfInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#C2D4E3] bg-[#EBF2F7] px-4 py-2 text-xs font-extrabold text-[#355570] transition hover:bg-[#DFEAF2] disabled:opacity-50"
                >
                  {selfPdfUploadingMsg ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  <span>{selfPdfUploadingMsg || '重新上載 PDF（覆蓋舊檔）'}</span>
                </button>
              </div>
            ) : (
              <div className="flex flex-col items-center py-6 text-center">
                <span className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#EBF2F7] text-[#355570]">
                  {selfPdfUploadingMsg ? (
                    <Loader2 className="h-7 w-7 animate-spin" />
                  ) : (
                    <Upload className="h-7 w-7" />
                  )}
                </span>
                <h2 className="text-lg font-extrabold text-[#1C1917]">上載我的答卷（只限 PDF）</h2>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-[#6E6259]">
                  系統會自動綁定你的學號與姓名（<strong>{student.studentKey}</strong>），毋須擔心檔名格式。嚴格只接受 <code className="rounded bg-[#FAF6EE] px-1">.pdf</code> 檔案（上限 20 頁 / 25MB）。
                </p>
                <button
                  type="button"
                  disabled={Boolean(selfPdfUploadingMsg)}
                  onClick={() => selfPdfInputRef.current?.click()}
                  className="mt-5 inline-flex items-center gap-2 rounded-2xl bg-[#537B9C] px-6 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#446785] active:scale-[0.99] disabled:opacity-60"
                >
                  {selfPdfUploadingMsg ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>{selfPdfUploadingMsg}</span>
                    </>
                  ) : (
                    <>
                      <Upload className="h-4 w-4" />
                      <span>選擇 PDF 檔案並提交</span>
                    </>
                  )}
                </button>
              </div>
            )}

            {selfPdfError && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700">
                {selfPdfError}
              </div>
            )}
          </div>

          {/* 已提交頁面即時縮圖預覽（確保冇倒轉／冇漏頁） */}
          {hasSubmittedPdf && (
            <div className="rounded-3xl border border-[#E7DFD1] bg-white p-5 shadow-sm">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-xs font-extrabold text-[#1C1917]">
                  已提交頁面預覽（共 {submittedPageEntries.length} 頁）
                </h3>
                <span className="text-[11px] font-semibold text-[#8C7A6B]">
                  老師批改工作台會即時同步顯示此版本
                </span>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                {submittedPageEntries.map(({ page, pd, pageNum }) => (
                  <div
                    key={page.id}
                    className="overflow-hidden rounded-xl border border-[#E7DFD1] bg-[#FAF6EE]/50 p-1.5"
                  >
                    <LivePageThumbnail
                      page={page}
                      baseImageUrlOverride={pd?.customBaseImageUrl}
                      studentStrokes={pd?.studentStrokes}
                      feedbackStrokes={pd?.feedbackStrokes}
                      correctionStrokes={pd?.correctionStrokes}
                      className="w-full"
                    />
                    <div className="mt-1 text-center text-[10px] font-bold text-[#6E6259]">
                      第 {pageNum} 頁
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </main>
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-screen flex-col overflow-hidden bg-[#F6F2EA]">
      {/* 學生端頂部導覽列（Alula 宣紙風格，保留安全區邊距） */}
      <header className="z-20 shrink-0 border-b border-[#E7DFD1] bg-[#FAF6EE]/95 pt-[env(safe-area-inset-top)] shadow-2xs backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
          {/* 左側：Alula 標誌、學生身份與功課名稱 */}
          <div className="flex min-w-0 items-center gap-2">
            <img
              src="/alula-logo.jpg"
              alt="Alula"
              className="hidden h-7 w-7 shrink-0 rounded-lg border border-[#E7DFD1] object-cover sm:block"
            />
            <span className="inline-flex shrink-0 items-center rounded-xl bg-[#6C7278] px-2.5 py-1 text-xs font-extrabold text-white">
              {student.studentKey}
            </span>
            <h1 className="truncate text-sm font-extrabold text-[#1C1917]">
              {bundle.lesson.title}
            </h1>
            {!isOnline ? (
              <span
                title="目前 Wi-Fi 暫時中斷，你的筆跡已安全暫存在本機，恢復連線後會自動補傳"
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-800"
              >
                <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-500" />
                離線暫存中{pendingOfflineCount > 0 ? `（待補傳 ${pendingOfflineCount} 頁）` : ''}
              </span>
            ) : pendingOfflineCount > 0 ? (
              <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#C2D4E3] bg-[#EBF2F7] px-2 py-0.5 text-[11px] font-bold text-[#355570]">
                補傳中（{pendingOfflineCount}）…
              </span>
            ) : saveState === 'saving' ? (
              <span className="hidden text-[11px] font-semibold text-[#8C7A6B] sm:inline">
                儲存中…
              </span>
            ) : saveState === 'saved' ? (
              <span className="hidden text-[11px] font-semibold text-[#4A6B57] sm:inline">
                已自動儲存
              </span>
            ) : null}
          </div>

          {/* 右側：已批改總分、頁碼、舉手、個人連結、匯出 PDF */}
          <div className="flex items-center gap-1.5">
            {hasAnyGradedScore && studentScoreSummary && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowScoreBreakdown((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-xl border border-[#CFDCD4] bg-[#EDF3EF] px-2.5 py-1.5 text-xs font-extrabold text-[#365141] transition hover:bg-[#E2ECE6]"
                  title="點擊檢視每題得分"
                >
                  <Award className="h-3.5 w-3.5 text-[#587865]" />
                  <span>
                    {`${effectiveStudentScore.earned ?? 0}${
                      effectiveStudentScore.max > 0 ? ` / ${effectiveStudentScore.max}` : ' 分'
                    }`}
                  </span>
                </button>
                {showScoreBreakdown && (
                  <div className="absolute top-full right-0 z-40 mt-2 w-64 rounded-2xl border border-[#E7DFD1] bg-white p-3 shadow-xl">
                    <div className="mb-2 flex items-center justify-between border-b border-[#F2EBE0] pb-1.5">
                      <span className="text-xs font-extrabold text-[#1C1917]">分項與總分明細</span>
                      <span className="text-xs font-black text-[#4A6B57]">
                        {`${effectiveStudentScore.earned ?? 0}${
                          effectiveStudentScore.max > 0 ? ` / ${effectiveStudentScore.max}` : ' 分'
                        }`}
                      </span>
                    </div>
                    <div className="max-h-64 space-y-1.5 overflow-y-auto">
                      {rubricBreakdown &&
                        rubricBreakdown.items.map((it) => (
                          <div key={it.id} className="flex items-center justify-between text-xs">
                            <span className="font-bold text-[#44403C]">{it.name}</span>
                            <span
                              className={`rounded-md px-2 py-0.5 font-extrabold ${
                                it.isDeduction
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-[#E2ECE6] text-[#365141]'
                              }`}
                            >
                              {it.isDeduction ? `−${it.score}` : `${it.score} / ${it.maxScore}`}
                            </span>
                          </div>
                        ))}
                      {allStudentZoneScores.map((zs) => {
                        const badgeClass =
                          zs.score === null
                            ? 'bg-slate-100 text-slate-500'
                            : zs.maxScore > 0 && zs.score >= zs.maxScore
                              ? 'bg-[#E2ECE6] text-[#365141]'
                              : zs.score > 0
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-rose-100 text-rose-700';
                        return (
                          <div
                            key={zs.zone.id}
                            className="flex items-center justify-between text-xs"
                          >
                            <span className="font-bold text-[#44403C]">{zs.zone.label}</span>
                            <span className={`rounded-md px-2 py-0.5 font-extrabold ${badgeClass}`}>
                              {zs.score === null ? '待批改' : `${zs.score} / ${zs.maxScore}`}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}
            {docPages.length > 1 && (
              <>
                <PageViewModeToggle mode={pageViewMode} onChange={setPageViewMode} compact />
                <div className="flex items-center rounded-xl border border-slate-200 bg-[#F2F2F7]/70 p-0.5 text-xs font-bold text-[#383B38]">
                  <button
                    type="button"
                    onClick={() => {
                      handleStepPage(-1);
                      setScrollToPageNonce((n) => n + 1);
                    }}
                    disabled={activePageIndex <= 0}
                    title="上一頁"
                    className="rounded-lg p-1 transition hover:bg-white disabled:opacity-30"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="min-w-12 px-1.5 text-center tabular-nums">
                    {activePageIndex + 1} / {docPages.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      handleStepPage(1);
                      setScrollToPageNonce((n) => n + 1);
                    }}
                    disabled={activePageIndex < 0 || activePageIndex >= docPages.length - 1}
                    title="下一頁"
                    className="rounded-lg p-1 transition hover:bg-white disabled:opacity-30"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              </>
            )}

            <button
              type="button"
              onClick={() => void handleToggleNeedHelp()}
              title={student.needHelp ? '點擊取消舉手' : '舉手向老師求助'}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                student.needHelp
                  ? 'bg-amber-500 text-white shadow-xs hover:bg-amber-600'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-amber-50 hover:text-amber-700'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">
                {student.needHelp ? '已舉手求助' : '舉手'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPersonalLink()}
              title="複製純預覽唯讀連結（供繳交或查閱，鎖死防誤改）"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 transition hover:bg-slate-50"
            >
              {copiedLink ? (
                <Check className="h-3.5 w-3.5 text-[#587865]" />
              ) : (
                <Link2 className="h-3.5 w-3.5 text-[#383B38]" />
              )}
              <span className="hidden md:inline">{copiedLink ? '已複製' : '唯讀連結'}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleExportPdf()}
              disabled={Boolean(exportProgress)}
              title="匯出個人工作紙 PDF（供上載至 Google Classroom）"
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#6C7278] px-3 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#5B6167] disabled:opacity-60"
            >
              {exportProgress ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    匯出 {exportProgress.done}/{exportProgress.total}
                  </span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span>匯出 PDF</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* 永遠可見的分項與總分條（有分項或各題得分時，學生即時一眼睇齊分項＋總分） */}
        {rubricBreakdown && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-[#E6E5DF] bg-[#F4F8F5] px-3 py-1.5 text-[11px] sm:px-4">
            <span className="inline-flex items-center gap-1 rounded-md bg-[#6E8F7B] px-2 py-0.5 font-bold text-white">
              總分 {rubricBreakdown.total} / {rubricBreakdown.maxScore}
            </span>
            {rubricBreakdown.items.map((it) => (
              <span
                key={it.id}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-semibold tabular-nums ${
                  it.isDeduction
                    ? 'border-[#E8C5BE] bg-[#FCF6F5] text-[#B55647]'
                    : 'border-[#D4E2D9] bg-white text-[#2F4A39]'
                }`}
              >
                <span>{it.name}</span>
                <span className="font-bold">
                  {it.isDeduction ? `−${it.score}` : `${it.score}/${it.maxScore}`}
                </span>
              </span>
            ))}
          </div>
        )}

        {/* 多份文件切換列（如《閱讀材料》、《答題紙》） */}
        {bundle.documents.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto border-t border-slate-100 bg-[#FCF9F1]/70 px-3 py-1.5 sm:px-4">
            {bundle.documents.map((doc) => {
              const isCurrent = doc.id === activeDocId;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => handleSwitchDoc(doc.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1 text-xs font-bold transition ${
                    isCurrent
                      ? 'bg-[#6C7278] text-white shadow-xs'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-[#F2F3F0] hover:text-[#383B38]'
                  }`}
                >
                  <FileText className="h-3.5 w-3.5" />
                  {doc.title}
                </button>
              );
            })}
          </div>
        )}
      </header>

      {/* 課堂同步倒數計時膠囊（老師啟動計時時顯示） */}
      {studentTimerText && (
        <div
          className={`flex shrink-0 items-center justify-center gap-2 border-b px-4 py-1.5 text-xs font-bold transition ${
            studentTimerEnded
              ? 'border-[#E6C5BE] bg-[#FCF6F5] text-[#B55647]'
              : studentTimerUrgent
                ? 'border-amber-200 bg-amber-50 text-amber-800'
                : 'border-[#CAD8E4] bg-[#EEF3F7] text-[#355570]'
          }`}
        >
          <Timer className="h-3.5 w-3.5" />
          <span>
            {studentTimerPaused
              ? `計時暫停中 · 剩餘 ${studentTimerText}`
              : studentTimerEnded
                ? '計時結束！請停筆並留意老師指示'
                : `課堂倒數計時：${studentTimerText}`}
          </span>
        </div>
      )}

      {/* 本頁老師即時快捷回饋印章（放大常駐於 Header 下方，捲動寫字亦清晰可見，學生閱後可按「已知悉」） */}
      {(() => {
        const activeQuickStamps = (activeStudentPageData?.stickers ?? []).filter(
          (s) => s.id.startsWith('stk_q_') && !dismissedQuickStampIds.includes(s.id),
        );
        if (activeQuickStamps.length === 0) return null;
        return (
          <div className="flex shrink-0 flex-wrap items-center justify-center gap-2 border-b border-[#E6E5DF] bg-white px-4 py-2 shadow-2xs">
            <span className="text-xs font-bold text-[#4A4D4A]">老師即時回饋：</span>
            {activeQuickStamps.map((st) => {
              const isWarn = st.label.includes('偏離') || st.label.includes('⚠️');
              return (
                <span
                  key={st.id}
                  className={`inline-flex items-center gap-1.5 rounded-[8px] border px-3 py-1 text-sm font-bold shadow-2xs ${
                    isWarn
                      ? 'border-[#E6C5BE] bg-[#FCF6F5] text-[#B55647]'
                      : 'border-[#CAD8E4] bg-[#EEF3F7] text-[#355570]'
                  }`}
                >
                  <span>{st.label}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setDismissedQuickStampIds((prev) => [...prev, st.id])
                    }
                    title="已知悉並收起提示"
                    className="ml-0.5 rounded px-1 text-[11px] font-medium opacity-70 hover:bg-black/5 hover:opacity-100"
                  >
                    已知悉
                  </button>
                </span>
              );
            })}
          </div>
        );
      })()}

      {/* 鎖定交卷／改正模式狀態橫幅 */}
      {isLockedReadOnly ? (
        <div className="flex shrink-0 items-center justify-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-extrabold text-amber-800">
          <Lock className="h-3.5 w-3.5" />
          <span>老師已鎖定交卷（目前為唯讀狀態，不可再改動原卷作答）</span>
        </div>
      ) : isCorrectionMode ? (
        <div className="flex shrink-0 items-center justify-center gap-2 border-b border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-extrabold text-emerald-800">
          <span>🟢 改正模式：原卷作答與老師紅筆已鎖定，請使用綠色改正筆書寫改正</span>
        </div>
      ) : null}

      {/* 主紙張作答畫布 */}
      {docPages.length > 0 && pageViewMode === 'scroll' ? (
        <ScrollPagesStack
          pages={docPages}
          activePageId={activePage?.id ?? null}
          zoom={zoom}
          onZoomChange={setZoom}
          scrollToActiveNonce={scrollToPageNonce}
          onVisiblePageChange={(pid) => setActivePageId(pid)}
          renderPage={(p) => {
            const pd = bundle.studentPageData.find(
              (item) => item.studentDocId === student.id && item.pageId === p.id,
            ) ?? null;
            const pZones = bundle.zones
              .filter((z) => z.pageId === p.id)
              .sort((a, b) => a.sortOrder - b.sortOrder);
            const pScopeKey = `${bundle.lesson.id}:${student.id}:${p.id}:${isCorrectionMode ? 'correction' : 'student'}`;
            return (
              <WorksheetBoard
                page={p}
                embeddedInScrollStack
                baseImageUrlOverride={pd?.customBaseImageUrl}
                editableLayer={isCorrectionMode ? 'correction' : 'student'}
                activeTool={isLockedReadOnly ? 'hand' : activeTool}
                color={activeTool === 'highlighter' ? highlighterColor : inkColor}
                penWidthRatio={penWidthRatio}
                highlighterWidthRatio={highlighterWidthRatio}
                activeStampId=""
                applePencilOnly={applePencilOnly}
                doubleTapSwitchEnabled={doubleTapSwitchEnabled}
                studentStrokes={pd?.studentStrokes ?? []}
                studentTexts={pd?.studentTexts ?? []}
                feedbackStrokes={pd?.feedbackStrokes ?? []}
                feedbackTexts={pd?.feedbackTexts ?? []}
                correctionStrokes={pd?.correctionStrokes ?? []}
                correctionTexts={pd?.correctionTexts ?? []}
                stickers={pd?.stickers ?? []}
                zones={pZones}
                zoneScoreMap={studentZoneScoreMap}
                selectedZoneId={null}
                viewingSchemeZoneId={null}
                zoom={zoom}
                onZoomChange={setZoom}
                onSelectZone={() => {}}
                onToggleScheme={() => {}}
                onCommitStrokes={(prev, next, kind, label) => {
                  if (isLockedReadOnly) return;
                  if (isCorrectionMode) {
                    const curTexts = pd?.correctionTexts ?? [];
                    const cmd = createCommand({
                      kind,
                      label,
                      scopeKey: pScopeKey,
                      execute: () => applyCorrectionPagePatch(p.id, [...next], curTexts),
                      undo: () => applyCorrectionPagePatch(p.id, [...prev], curTexts),
                    });
                    workspaceHistory.getStack(pScopeKey).push(cmd);
                    setActivePageId(p.id);
                    syncHistoryUi(pScopeKey);
                    return;
                  }
                  const curTexts = pd?.studentTexts ?? [];
                  const cmd = createCommand({
                    kind,
                    label,
                    scopeKey: pScopeKey,
                    execute: () => applyStudentPagePatch(p.id, [...next], curTexts),
                    undo: () => applyStudentPagePatch(p.id, [...prev], curTexts),
                  });
                  workspaceHistory.getStack(pScopeKey).push(cmd);
                  setActivePageId(p.id);
                  syncHistoryUi(pScopeKey);
                }}
                onCommitTexts={(prev, next, kind, label) => {
                  if (isLockedReadOnly) return;
                  if (isCorrectionMode) {
                    const curStrokes = pd?.correctionStrokes ?? [];
                    const cmd = createCommand({
                      kind,
                      label,
                      scopeKey: pScopeKey,
                      execute: () => applyCorrectionPagePatch(p.id, curStrokes, [...next]),
                      undo: () => applyCorrectionPagePatch(p.id, curStrokes, [...prev]),
                    });
                    workspaceHistory.getStack(pScopeKey).push(cmd);
                    setActivePageId(p.id);
                    syncHistoryUi(pScopeKey);
                    return;
                  }
                  const curStrokes = pd?.studentStrokes ?? [];
                  const cmd = createCommand({
                    kind,
                    label,
                    scopeKey: pScopeKey,
                    execute: () => applyStudentPagePatch(p.id, curStrokes, [...next]),
                    undo: () => applyStudentPagePatch(p.id, curStrokes, [...prev]),
                  });
                  workspaceHistory.getStack(pScopeKey).push(cmd);
                  setActivePageId(p.id);
                  syncHistoryUi(pScopeKey);
                }}
                onGestureUndo={() => runScopedUndo(pScopeKey)}
                onGestureRedo={() => runScopedRedo(pScopeKey)}
                onQuickSwitchPenEraser={handleQuickSwitchPenEraser}
              />
            );
          }}
        />
      ) : activePage ? (
        <WorksheetBoard
          page={activePage}
          baseImageUrlOverride={activeStudentPageData?.customBaseImageUrl}
          editableLayer={isCorrectionMode ? 'correction' : 'student'}
          activeTool={isLockedReadOnly ? 'hand' : activeTool}
          color={activeTool === 'highlighter' ? highlighterColor : inkColor}
          penWidthRatio={penWidthRatio}
          highlighterWidthRatio={highlighterWidthRatio}
          activeStampId=""
          applePencilOnly={applePencilOnly}
          doubleTapSwitchEnabled={doubleTapSwitchEnabled}
          studentStrokes={activeStudentPageData?.studentStrokes ?? []}
          studentTexts={activeStudentPageData?.studentTexts ?? []}
          feedbackStrokes={activeStudentPageData?.feedbackStrokes ?? []}
          feedbackTexts={activeStudentPageData?.feedbackTexts ?? []}
          correctionStrokes={activeStudentPageData?.correctionStrokes ?? []}
          correctionTexts={activeStudentPageData?.correctionTexts ?? []}
          stickers={activeStudentPageData?.stickers ?? []}
          zones={pageZones}
          zoneScoreMap={studentZoneScoreMap}
          selectedZoneId={null}
          viewingSchemeZoneId={null}
          zoom={zoom}
          onZoomChange={setZoom}
          onSelectZone={() => {}}
          onToggleScheme={() => {}}
          onCommitStrokes={handleCommitStrokes}
          onCommitTexts={handleCommitTexts}
          onGestureUndo={() => runScopedUndo(historyScopeKey)}
          onGestureRedo={() => runScopedRedo(historyScopeKey)}
          onQuickSwitchPenEraser={handleQuickSwitchPenEraser}
        />
      ) : (
        <div className="flex flex-1 items-center justify-center text-sm font-semibold text-slate-500">
          此功課尚未加入工作紙頁面。
        </div>
      )}

      {/* 學生端精簡懸浮工具列（鎖定唯讀時隱藏防書寫） */}
      {!isLockedReadOnly && (
      <StudentToolDock
        activeTool={activeTool}
        color={inkColor}
        highlighterColor={highlighterColor}
        penWidthRatio={penWidthRatio}
        highlighterWidthRatio={highlighterWidthRatio}
        applePencilOnly={applePencilOnly}
        canUndo={canUndo}
        canRedo={canRedo}
        canClearPage={
          (activeStudentPageData?.studentStrokes.length ?? 0) > 0 ||
          (activeStudentPageData?.studentTexts.length ?? 0) > 0
        }
        onSelectTool={handleSelectTool}
        onChangeColor={setInkColor}
        onChangeHighlighterColor={setHighlighterColor}
        onChangePenWidth={setPenWidthRatio}
        onChangeHighlighterWidth={setHighlighterWidthRatio}
        onToggleApplePencilOnly={toggleApplePencilOnly}
        onUploadImage={async (file) => {
          if (!activePage) return;
          try {
            const prepared = await prepareCanvasImageUpload(file, { maxDimPx: 960 });
            const now = Date.now();
            const prevTexts = activeStudentPageData?.studentTexts ?? [];
            const imgBox: TextBox = {
              id: `stu_img_${now}_${Math.random().toString(36).slice(2, 6)}`,
              x: 0.25,
              y: 0.25,
              w: 0.42,
              text: '',
              fontSizeRatio: 0.02,
              color: '#111827',
              imageUrl: prepared.dataUrl,
              aspectRatio: prepared.aspectRatio,
              createdAt: now,
              updatedAt: now,
            };
            handleCommitTexts(prevTexts, [...prevTexts, imgBox], 'text:add', '貼上作答圖片');
            setActiveTool('text');
            showToast('已貼上圖片（可拖曳移位或拉右下角放大縮細）', 'success');
          } catch (err) {
            showToast(err instanceof Error ? err.message : '上載圖片失敗', 'error');
          }
        }}
        onClearPage={handleClearStudentPage}
        onUndo={() => runScopedUndo(historyScopeKey)}
        onRedo={() => runScopedRedo(historyScopeKey)}
      />
      )}
      {/* 老師鎖筆（Freeze Screen）柔和磨砂遮罩 */}
      {classroomControl.frozen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#F4F3EF]/85 p-6 backdrop-blur-md">
          <div className="alula-card max-w-sm rounded-2xl p-7 text-center">
            <div className="mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl bg-[#FCF6F5] text-[#B55647]">
              <Lock className="h-6 w-6" />
            </div>
            <h2 className="text-lg font-bold text-[#272A27]">暫停作答中</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#4A4D4A]">
              {classroomControl.freezeMessage || '老師暫停作答中，請抬頭聆聽講解。'}
            </p>
            {studentTimerText && !studentTimerEnded && (
              <div className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[#CAD8E4] bg-[#EEF3F7] px-3 py-1.5 font-mono text-xs font-bold text-[#355570]">
                <Timer className="h-3.5 w-3.5" />
                倒數 {studentTimerText}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
