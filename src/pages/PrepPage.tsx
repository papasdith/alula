import { useCallback, useEffect, useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import {
  createCommand,
  formatCleanStudentLabel,
  getSchemeBankPairingStatus,
  normalizeZoneLabelKey,
  resolveLessonScoringConfig,
  saveLessonScoringConfig,
  type LessonScoringConfig,
  type NormalizedRect,
  type ParsedSchemeEntry,
  type SchemeBankItem,
  type Stroke,
  type TextBox,
} from '@/core';
import {
  appendBatchStudentsToExistingLesson,
  attachPerStudentReportsToLesson,
  replaceStudentDocumentFile,
  broadcastLessonEvent,
  createBlankPageImage,
  documentRepo,
  enqueueLatestWrite,
  getSyncClientId,
  isLocalWriteFresh,
  lessonRepo,
  loadWorksheetFiles,
  studentRepo,
  subscribeLessonRealtime,
  zoneRepo,
  type PdfLoadProgress,
  type RealtimeConnectionState,
} from '@/core/storage';
import { WorksheetBoard } from '@/canvas/WorksheetBoard';
import { prewarmPdfPageImage } from '@/canvas/pdfPageCache';
import { BatchMarkingSchemeModal } from '@/components/BatchMarkingSchemeModal';
import { FloatingToolDock } from '@/components/FloatingToolDock';
import { LessonFilesModal } from '@/components/LessonFilesModal';
import { MarkingSchemeCard } from '@/components/MarkingSchemeCard';
import { MarkingSchemeFullscreenModal } from '@/components/MarkingSchemeFullscreenModal';
import { PageGridModal } from '@/components/PageGridModal';
import { PageOrganizerView } from '@/components/PageOrganizerView';
import { PrepTopBar, type PrepSubMode } from '@/components/PrepTopBar';
import { SchemeBankModal } from '@/components/SchemeBankModal';
import { ScoringFormulaModal } from '@/components/ScoringFormulaModal';
import { StudentJoinQrModal } from '@/components/StudentJoinQrModal';
import { ZoneSchemePanel } from '@/components/ZoneSchemePanel';
import { useToolStore } from '@/store/useToolStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import {
  runScopedRedo,
  runScopedUndo,
  syncHistoryUi,
  useCanvasKeyboardShortcuts,
  workspaceHistory,
} from './useHistoryActions';
import { useRealFullscreen } from './useRealFullscreen';

export function PrepPage() {
  const lesson = useWorkspaceStore((s) => s.activeLesson);
  const documents = useWorkspaceStore((s) => s.documents);
  const pages = useWorkspaceStore((s) => s.pages);
  const zones = useWorkspaceStore((s) => s.zones);
  const students = useWorkspaceStore((s) => s.students);
  const studentPageData = useWorkspaceStore((s) => s.studentPageData);
  const activeDocId = useWorkspaceStore((s) => s.activeDocId);
  const activePageId = useWorkspaceStore((s) => s.activePageId);
  const selectedZoneId = useWorkspaceStore((s) => s.selectedZoneId);
  const viewingSchemeZoneId = useWorkspaceStore((s) => s.viewingSchemeZoneId);
  const zoom = useWorkspaceStore((s) => s.zoom);
  const isFilesModalOpen = useWorkspaceStore((s) => s.isFilesModalOpen);
  const isPageGridOpen = useWorkspaceStore((s) => s.isPageGridOpen);
  const isBatchSchemeModalOpen = useWorkspaceStore((s) => s.isBatchSchemeModalOpen);

  const [subMode, setSubMode] = useState<PrepSubMode>(() =>
    selectedZoneId || lesson?.mode === 'batch' ? 'zones' : 'teach',
  );
  const [controlStudentId, setControlStudentId] = useState<string | null>(null);
  const [airplaySchemeZoneId, setAirplaySchemeZoneId] = useState<string | null>(null);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const [isSchemeBankOpen, setIsSchemeBankOpen] = useState(false);
  const [isScoringModalOpen, setIsScoringModalOpen] = useState(false);
  const [scoringConfig, setScoringConfig] = useState<LessonScoringConfig>(() =>
    resolveLessonScoringConfig(lesson),
  );
  useEffect(() => {
    if (lesson?.id) {
      setScoringConfig(resolveLessonScoringConfig(lesson));
    }
  }, [lesson?.id, lesson?.scoringConfig]);

  const scoringBadgeText = useMemo(() => {
    if (scoringConfig.mode === 'sections') return '分部比重';
    if (scoringConfig.mode === 'rubric') {
      return `靈活分項 ${scoringConfig.customMaxScore ?? scoringConfig.rubricTargetMax}分`;
    }
    if (scoringConfig.mode === 'formula') return '折算公式';
    return null;
  }, [scoringConfig.mode, scoringConfig.customMaxScore, scoringConfig.rubricTargetMax]);

  const totalRawMaxScore = useMemo(
    () => zones.reduce((acc, z) => acc + Math.max(0, z.maxScore), 0),
    [zones],
  );
  const emptyZoneScoreMap = useMemo(() => new Map<string, number | null>(), []);
  const [focusZoneState, setFocusZoneState] = useState<{ zoneId: string; nonce: number } | null>(
    () => (selectedZoneId ? { zoneId: selectedZoneId, nonce: Date.now() } : null),
  );
  const [realtimeState, setRealtimeState] = useState<RealtimeConnectionState>('connecting');
  const { isFullscreen, toggleFullscreen } = useRealFullscreen();

  const store = useWorkspaceStore();
  const tool = useToolStore();

  const activeDoc = useMemo(() => {
    return documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null;
  }, [documents, activeDocId]);
  const docPages = useMemo(
    () =>
      activeDoc
        ? pages.filter((p) => p.documentId === activeDoc.id).sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [pages, activeDoc],
  );
  const activePageIndex = Math.max(0, docPages.findIndex((p) => p.id === activePageId));
  const activePage = docPages[activePageIndex] ?? null;

  const pageZones = useMemo(
    () =>
      activePage
        ? zones.filter((z) => z.pageId === activePage.id).sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [zones, activePage],
  );

  // 全功課題目依文件與頁碼排序，並標註頁碼（如 P1、P2）供右側欄一鍵跨頁跳轉
  const { orderedAllZones, zonePageLabelMap } = useMemo(() => {
    const docOrder = new Map<string, number>();
    documents
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((d, idx) => docOrder.set(d.id, idx));

    const pageInfo = new Map<string, { docIdx: number; pageIdxInDoc: number; pageSort: number }>();
    const pagesByDoc = new Map<string, typeof pages>();
    pages.forEach((p) => {
      const list = pagesByDoc.get(p.documentId) ?? [];
      list.push(p);
      pagesByDoc.set(p.documentId, list);
    });
    pagesByDoc.forEach((list, docId) => {
      list
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .forEach((p, idx) => {
          pageInfo.set(p.id, {
            docIdx: docOrder.get(docId) ?? 999,
            pageIdxInDoc: idx + 1,
            pageSort: p.sortOrder,
          });
        });
    });

    const compareByLayout = (a: (typeof zones)[number], b: (typeof zones)[number]) => {
      const pa = pageInfo.get(a.pageId) ?? { docIdx: 999, pageIdxInDoc: 1, pageSort: 999 };
      const pb = pageInfo.get(b.pageId) ?? { docIdx: 999, pageIdxInDoc: 1, pageSort: 999 };
      if (pa.docIdx !== pb.docIdx) return pa.docIdx - pb.docIdx;
      if (pa.pageSort !== pb.pageSort) return pa.pageSort - pb.pageSort;
      // 同頁內依排版先後：由上至下（約 3% 視為同一橫排），再由左至右
      if (Math.abs(a.y - b.y) > 0.03) return a.y - b.y;
      return a.x - b.x;
    };

    const sorted = zones.slice().sort((a, b) => {
      if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
      return compareByLayout(a, b);
    });

    const docTitleMap = new Map(documents.map((d) => [d.id, d.title]));
    const multiDoc = documents.length > 1;
    const map = new Map<string, string>();
    sorted.forEach((z) => {
      const info = pageInfo.get(z.pageId);
      const pageObj = pages.find((p) => p.id === z.pageId);
      const docTitle = pageObj ? (docTitleMap.get(pageObj.documentId) ?? '') : '';
      const shortDoc = docTitle.length > 4 ? `${docTitle.slice(0, 4)}` : docTitle;
      if (info) {
        map.set(z.id, multiDoc && shortDoc ? `${shortDoc}·P${info.pageIdxInDoc}` : `P${info.pageIdxInDoc}`);
      }
    });
    return { orderedAllZones: sorted, zonePageLabelMap: map };
  }, [documents, pages, zones]);
  const viewingSchemeZone = useMemo(
    () => zones.find((z) => z.id === viewingSchemeZoneId) ?? null,
    [zones, viewingSchemeZoneId],
  );

  const scopeKey = `${lesson?.id ?? 'none'}:${activePage?.id ?? 'none'}:prep`;
  useCanvasKeyboardShortcuts(scopeKey);

  // 背景安全補拉（保護本地剛畫的母版筆跡不被覆蓋）
  const syncLatestPrepWorkspace = useCallback(async () => {
    const lessonId = lesson?.id;
    if (!lessonId) return;
    const fresh = await lessonRepo.getLessonWorkspace(lessonId);
    if (!fresh) return;
    const current = useWorkspaceStore.getState();
    const localPageMap = new Map(current.pages.map((p) => [p.id, p]));
    const mergedPages = fresh.pages.map((remotePage) => {
      const localPage = localPageMap.get(remotePage.id);
      if (localPage && isLocalWriteFresh(`master-layer:${remotePage.id}`)) {
        return {
          ...remotePage,
          masterStrokes: localPage.masterStrokes,
          masterTexts: localPage.masterTexts,
        };
      }
      return remotePage;
    });
    current.refreshWorkspaceBundle({
      ...fresh,
      pages: mergedPages,
    });
  }, [lesson?.id]);

  // 備課頁雙軌即時同步（例如 iPad 手寫母版解題 + 電腦投屏同步顯示，免 F5）
  useEffect(() => {
    const lessonId = lesson?.id;
    if (!lessonId) return;
    return subscribeLessonRealtime(lessonId, {
      onConnectionStateChange: setRealtimeState,
      onNeedResync: () => {
        void syncLatestPrepWorkspace();
      },
      onPageChange: (updatedPage) => {
        if (isLocalWriteFresh(`master-layer:${updatedPage.id}`)) return;
        useWorkspaceStore.setState((s) => ({
          pages: s.pages.map((p) => (p.id === updatedPage.id ? updatedPage : p)),
        }));
      },
      onMasterLayerBroadcast: ({ pageId, masterStrokes, masterTexts }) => {
        if (isLocalWriteFresh(`master-layer:${pageId}`)) return;
        useWorkspaceStore.setState((s) => ({
          pages: s.pages.map((p) =>
            p.id === pageId ? { ...p, masterStrokes, masterTexts } : p,
          ),
        }));
      },
    });
  }, [lesson?.id, syncLatestPrepWorkspace]);

  // 切回分頁／喚醒／恢復連線自動補拉
  useEffect(() => {
    if (!lesson?.id) return;
    const onFocus = () => void syncLatestPrepWorkspace();
    const onOnline = () => void syncLatestPrepWorkspace();
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void syncLatestPrepWorkspace();
    };
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [lesson?.id, syncLatestPrepWorkspace]);

  // 僅於 Realtime 斷線重連期間啟動 5 秒保底補拉
  useEffect(() => {
    if (!lesson?.id || realtimeState === 'connected') return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncLatestPrepWorkspace();
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [lesson?.id, realtimeState, syncLatestPrepWorkspace]);

  if (!lesson) return null;

  const handleChangeSubMode = (next: PrepSubMode) => {
    setSubMode(next);
    if (next === 'zones') {
      tool.forceTool('zone');
    } else if (next === 'teach' && tool.activeTool === 'zone') {
      tool.forceTool('pen');
    }
  };

  const reloadBundle = async () => {
    const bundle = await lessonRepo.getLessonWorkspace(lesson.id);
    if (bundle) store.refreshWorkspaceBundle(bundle);
    broadcastLessonEvent(lesson.id, {
      type: 'resync_needed',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      reason: 'prep_structure_changed',
    });
  };

  const applyMasterLayer = (pageId: string, strokes: Stroke[], texts: TextBox[]) => {
    useWorkspaceStore.setState((s) => ({
      pages: s.pages.map((p) =>
        p.id === pageId ? { ...p, masterStrokes: strokes, masterTexts: texts } : p,
      ),
    }));
    broadcastLessonEvent(lesson.id, {
      type: 'master_layer',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      pageId,
      masterStrokes: strokes,
      masterTexts: texts,
    });
    void enqueueLatestWrite(`master-layer:${pageId}`, async () => {
      await documentRepo.saveMasterLayer(pageId, strokes, texts);
    });
  };

  const handleCommitMasterStrokes = (
    prev: Stroke[],
    next: Stroke[],
    kind: 'stroke:add' | 'stroke:erase',
    label: string,
  ) => {
    if (!activePage) return;
    const pageId = activePage.id;
    const textsSnap = activePage.masterTexts;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind,
        label,
        scopeKey,
        execute: () => applyMasterLayer(pageId, next, textsSnap),
        undo: () => applyMasterLayer(pageId, prev, textsSnap),
      }),
    );
    syncHistoryUi(scopeKey);
  };

  const handleCommitMasterTexts = (
    prev: TextBox[],
    next: TextBox[],
    kind: 'text:add' | 'text:move' | 'text:resize' | 'text:update' | 'text:delete',
    label: string,
  ) => {
    if (!activePage) return;
    const pageId = activePage.id;
    const strokesSnap = activePage.masterStrokes;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind,
        label,
        scopeKey,
        execute: () => applyMasterLayer(pageId, strokesSnap, next),
        undo: () => applyMasterLayer(pageId, strokesSnap, prev),
      }),
    );
    syncHistoryUi(scopeKey);
  };

  const handleBatchDeleteMasterItems = (payload: {
    strokeIds: string[];
    textIds: string[];
    stickerIds: string[];
  }) => {
    if (!activePage) return;
    const strokeSet = new Set(payload.strokeIds);
    const textSet = new Set(payload.textIds);
    const nextStrokes = activePage.masterStrokes.filter((s) => !strokeSet.has(s.id));
    const nextTexts = activePage.masterTexts.filter((t) => !textSet.has(t.id));
    const total = payload.strokeIds.length + payload.textIds.length;
    if (total === 0) return;

    const pageId = activePage.id;
    const prevStrokes = activePage.masterStrokes;
    const prevTexts = activePage.masterTexts;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind: 'batch',
        label: `批次刪除 ${total} 個母版物件`,
        scopeKey,
        execute: () => applyMasterLayer(pageId, nextStrokes, nextTexts),
        undo: () => applyMasterLayer(pageId, prevStrokes, prevTexts),
      }),
    );
    syncHistoryUi(scopeKey);
  };

  const handleClearMasterPage = () => {
    if (!activePage) return;
    if (activePage.masterStrokes.length === 0 && activePage.masterTexts.length === 0) return;
    const pageId = activePage.id;
    const prevStrokes = activePage.masterStrokes;
    const prevTexts = activePage.masterTexts;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind: 'batch',
        label: '清空本頁母版筆記',
        scopeKey,
        execute: () => applyMasterLayer(pageId, [], []),
        undo: () => applyMasterLayer(pageId, prevStrokes, prevTexts),
      }),
    );
    syncHistoryUi(scopeKey);
    store.showToast('已清空本頁母版筆記（可按復原還原）', 'info');
  };

  const schemeBank = lesson.schemeBank ?? [];

  const handleSaveSchemeBank = async (nextBank: SchemeBankItem[]) => {
    const saved = await lessonRepo.saveSchemeBank(lesson.id, nextBank);
    const bankByKey = new Map(saved.map((it) => [normalizeZoneLabelKey(it.label), it]));

    // 若工作紙上已有同題號答題區，自動把最新修訂的滿分、評分標準與參考答案同步過去
    let syncedZonesCount = 0;
    const updatedZones = zones.map((z) => {
      const hit = bankByKey.get(normalizeZoneLabelKey(z.label));
      if (!hit) return z;
      syncedZonesCount += 1;
      const nextPatch = {
        maxScore: hit.maxScore,
        markingScheme: {
          text: hit.text,
          modelAnswer: hit.modelAnswer ?? null,
          referenceImageUrl: z.markingScheme?.referenceImageUrl ?? null,
        },
      };
      void zoneRepo.updateZone(z.id, nextPatch);
      return { ...z, ...nextPatch };
    });

    useWorkspaceStore.setState((s) => ({
      activeLesson: s.activeLesson ? { ...s.activeLesson, schemeBank: saved } : null,
      zones: updatedZones,
    }));

    store.showToast(
      syncedZonesCount > 0
        ? `已儲存評分準則庫（${saved.length} 題），並同步更新了 ${syncedZonesCount} 個已框選答題區`
        : `已儲存評分準則庫（共 ${saved.length} 題），拉框即自動順序配對`,
      'success',
    );
  };

  const handleAssignBankItemToZone = (zoneId: string, item: SchemeBankItem) => {
    const patch = {
      label: item.label,
      maxScore: item.maxScore,
      markingScheme: {
        text: item.text,
        modelAnswer: item.modelAnswer ?? null,
      },
    };
    useWorkspaceStore.setState((s) => ({
      zones: s.zones.map((z) => (z.id === zoneId ? { ...z, ...patch } : z)),
    }));
    void zoneRepo.updateZone(zoneId, patch);
    store.showToast(`已將此答題區配對為 ${item.label}（${item.maxScore}分）`, 'success');
  };

  const handleCreateZone = async (rect: NormalizedRect) => {
    if (!activePage || !activeDoc) return;
    // 若已匯入 AI 評分準則庫，按框題次序自動配對第一個尚未配對的題目
    const pairing = getSchemeBankPairingStatus(schemeBank, zones);
    const autoItem = pairing.nextAutoItem;
    const created = await zoneRepo.createZone({
      pageId: activePage.id,
      documentId: activeDoc.id,
      rect,
      ...(autoItem
        ? {
            label: autoItem.label,
            maxScore: autoItem.maxScore,
            markingScheme: {
              text: autoItem.text,
              modelAnswer: autoItem.modelAnswer ?? null,
            },
          }
        : {}),
    });
    const nextAllZones = [...zones, created];
    // 若未綁定 AI 評分庫且新框插在既有題目中間，自動依排版次序重排並順延後方 Q 編號
    const isStandardQ = (lbl: string) => /^Q\d+$/i.test(lbl.trim());
    if (!autoItem && zones.length > 0 && zones.every((z) => isStandardQ(z.label))) {
      const docOrder = new Map<string, number>();
      documents
        .slice()
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .forEach((d, idx) => docOrder.set(d.id, idx));
      const pageOrder = new Map<string, { docIdx: number; pageSort: number }>();
      pages.forEach((p) => {
        pageOrder.set(p.id, {
          docIdx: docOrder.get(p.documentId) ?? 999,
          pageSort: p.sortOrder,
        });
      });
      const byLayout = nextAllZones.slice().sort((a, b) => {
        const pa = pageOrder.get(a.pageId) ?? { docIdx: 999, pageSort: 999 };
        const pb = pageOrder.get(b.pageId) ?? { docIdx: 999, pageSort: 999 };
        if (pa.docIdx !== pb.docIdx) return pa.docIdx - pb.docIdx;
        if (pa.pageSort !== pb.pageSort) return pa.pageSort - pb.pageSort;
        if (Math.abs(a.y - b.y) > 0.03) return a.y - b.y;
        return a.x - b.x;
      });
      const insertedIdx = byLayout.findIndex((z) => z.id === created.id);
      if (insertedIdx >= 0 && insertedIdx < byLayout.length - 1) {
        const renumbered = byLayout.map((z, idx) => ({
          ...z,
          sortOrder: idx,
          label: `Q${idx + 1}`,
        }));
        useWorkspaceStore.setState({
          zones: renumbered,
          selectedZoneId: created.id,
        });
        void zoneRepo.reorderZones(renumbered.map((z) => z.id));
        for (const z of renumbered) {
          const orig = nextAllZones.find((o) => o.id === z.id);
          if (!orig || orig.label !== z.label) {
            void zoneRepo.updateZone(z.id, { label: z.label });
          }
        }
        store.showToast(`已插入 Q${insertedIdx + 1} 並自動順延後方題號`, 'success');
      } else {
        useWorkspaceStore.setState((s) => ({
          zones: [...s.zones, created],
          selectedZoneId: created.id,
        }));
      }
    } else {
      useWorkspaceStore.setState((s) => ({
        zones: [...s.zones, created],
        selectedZoneId: created.id,
      }));
    }
    broadcastLessonEvent(lesson.id, {
      type: 'resync_needed',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      reason: 'zone_created',
    });
    setSubMode('zones');
    if (autoItem) {
      store.showToast(`已自動配對 ${autoItem.label}（${autoItem.maxScore}分）`, 'success');
    }
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind: 'zone:add',
        label: `框選答題區 ${created.label}`,
        scopeKey,
        execute: () => {
          useWorkspaceStore.setState((s) => ({
            zones: s.zones.some((z) => z.id === created.id) ? s.zones : [...s.zones, created],
            selectedZoneId: created.id,
          }));
          void zoneRepo.restoreZone(created);
        },
        undo: () => {
          useWorkspaceStore.setState((s) => ({
            zones: s.zones.filter((z) => z.id !== created.id),
            selectedZoneId: s.selectedZoneId === created.id ? null : s.selectedZoneId,
          }));
          void zoneRepo.deleteZone(created.id);
        },
      }),
      { runExecute: false },
    );
    syncHistoryUi(scopeKey);
  };

  const handleDeleteZone = (zoneId: string) => {
    const existing = zones.find((z) => z.id === zoneId);
    if (!existing) return;
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind: 'zone:delete',
        label: `刪除答題區 ${existing.label}`,
        scopeKey,
        execute: () => {
          useWorkspaceStore.setState((s) => ({
            zones: s.zones.filter((z) => z.id !== zoneId),
            selectedZoneId: s.selectedZoneId === zoneId ? null : s.selectedZoneId,
            viewingSchemeZoneId: s.viewingSchemeZoneId === zoneId ? null : s.viewingSchemeZoneId,
          }));
          void zoneRepo.deleteZone(zoneId);
          broadcastLessonEvent(lesson.id, {
            type: 'resync_needed',
            senderId: getSyncClientId(),
            sentAt: Date.now(),
            reason: 'zone_deleted',
          });
        },
        undo: () => {
          useWorkspaceStore.setState((s) => ({
            zones: s.zones.some((z) => z.id === existing.id) ? s.zones : [...s.zones, existing],
            selectedZoneId: existing.id,
          }));
          void zoneRepo.restoreZone(existing);
        },
      }),
    );
    syncHistoryUi(scopeKey);
  };

  const handleUpdateZoneRect = (zoneId: string, rect: NormalizedRect) => {
    const existing = zones.find((z) => z.id === zoneId);
    if (!existing) return;
    const prevRect: NormalizedRect = {
      x: existing.x,
      y: existing.y,
      w: existing.w,
      h: existing.h,
    };
    const applyRect = (r: NormalizedRect) => {
      useWorkspaceStore.setState((s) => ({
        zones: s.zones.map((z) => (z.id === zoneId ? { ...z, ...r } : z)),
      }));
      void zoneRepo.updateZone(zoneId, r);
      broadcastLessonEvent(lesson.id, {
        type: 'resync_needed',
        senderId: getSyncClientId(),
        sentAt: Date.now(),
        reason: 'zone_resized',
      });
    };
    workspaceHistory.getStack(scopeKey).push(
      createCommand({
        kind: 'batch',
        label: `調整答題框 ${existing.label} 位置／大細`,
        scopeKey,
        execute: () => applyRect(rect),
        undo: () => applyRect(prevRect),
      }),
    );
    syncHistoryUi(scopeKey);
  };

  const handleReorderZones = (orderedZoneIds: string[]) => {
    const orderMap = new Map(orderedZoneIds.map((id, idx) => [id, idx]));
    useWorkspaceStore.setState((s) => ({
      zones: s.zones.map((z) => {
        const nextOrder = orderMap.get(z.id);
        return nextOrder !== undefined ? { ...z, sortOrder: nextOrder } : z;
      }),
    }));
    void zoneRepo.reorderZones(orderedZoneIds);
    broadcastLessonEvent(lesson.id, {
      type: 'resync_needed',
      senderId: getSyncClientId(),
      sentAt: Date.now(),
      reason: 'zones_reordered',
    });
  };

  const handleResetZonesToLayoutOrder = () => {
    const docOrder = new Map<string, number>();
    documents
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((d, idx) => docOrder.set(d.id, idx));
    const pageOrder = new Map<string, { docIdx: number; pageSort: number }>();
    pages.forEach((p) => {
      pageOrder.set(p.id, {
        docIdx: docOrder.get(p.documentId) ?? 999,
        pageSort: p.sortOrder,
      });
    });
    const byLayout = zones.slice().sort((a, b) => {
      const pa = pageOrder.get(a.pageId) ?? { docIdx: 999, pageSort: 999 };
      const pb = pageOrder.get(b.pageId) ?? { docIdx: 999, pageSort: 999 };
      if (pa.docIdx !== pb.docIdx) return pa.docIdx - pb.docIdx;
      if (pa.pageSort !== pb.pageSort) return pa.pageSort - pb.pageSort;
      if (Math.abs(a.y - b.y) > 0.03) return a.y - b.y;
      return a.x - b.x;
    });
    const isStandardQ = (lbl: string) => /^Q\d+$/i.test(lbl.trim());
    const shouldRenumber = byLayout.length > 0 && byLayout.every((z) => isStandardQ(z.label));
    if (shouldRenumber) {
      const renumbered = byLayout.map((z, idx) => ({
        ...z,
        sortOrder: idx,
        label: `Q${idx + 1}`,
      }));
      useWorkspaceStore.setState({ zones: renumbered });
      void zoneRepo.reorderZones(renumbered.map((z) => z.id));
      for (const z of renumbered) {
        const orig = zones.find((o) => o.id === z.id);
        if (!orig || orig.label !== z.label) {
          void zoneRepo.updateZone(z.id, { label: z.label });
        }
      }
      broadcastLessonEvent(lesson.id, {
        type: 'resync_needed',
        senderId: getSyncClientId(),
        sentAt: Date.now(),
        reason: 'zones_reordered_renumbered',
      });
      store.showToast('已按排版先後重新排序並自動重編題號（Q1…）', 'success');
    } else {
      handleReorderZones(byLayout.map((z) => z.id));
      store.showToast('已按工作紙排版先後重新排序題目', 'success');
    }
  };

  const handleUploadNewDoc = async (
    files: FileList,
    customTitle: string,
    onProgress: (p: PdfLoadProgress) => void,
  ) => {
    try {
      const fileArr = Array.from(files);
      const pdfFiles = fileArr.filter(
        (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
      );

      // 若一次過揀選多份 PDF 且未強制指定單一文件名稱，自動拆分為多份獨立文件（如《閱讀材料》、《答題紙》）
      if (pdfFiles.length > 1 && customTitle.trim() === '') {
        let lastDocId: string | null = null;
        let totalPages = 0;
        for (const pdfFile of fileArr) {
          const dt = new DataTransfer();
          dt.items.add(pdfFile);
          const imgs = await loadWorksheetFiles(dt.files, onProgress);
          if (imgs.length === 0) continue;
          const docName = pdfFile.name.replace(/\.[^.]+$/, '') || '新文件';
          const doc = await documentRepo.addDocument(lesson.id, docName, imgs);
          lastDocId = doc.id;
          totalPages += imgs.length;
        }
        if (!lastDocId) {
          store.showToast('未找到可支援的 PDF、JPG 或 PNG 檔案。', 'error');
          return false;
        }
        await reloadBundle();
        store.setActiveDocId(lastDocId);
        setSubMode('teach');
        store.showToast(
          `已自動拆分為 ${fileArr.length} 份獨立文件（共 ${totalPages} 頁）`,
          'success',
        );
        return true;
      }

      const images = await loadWorksheetFiles(files, onProgress);
      if (images.length === 0) {
        store.showToast('未找到可支援的 PDF、JPG 或 PNG 檔案。', 'error');
        return false;
      }
      const firstName = fileArr[0]?.name.replace(/\.[^.]+$/, '') ?? '新文件';
      const doc = await documentRepo.addDocument(lesson.id, customTitle.trim() || firstName, images);
      await reloadBundle();
      store.setActiveDocId(doc.id);
      setSubMode('teach');
      store.showToast(`已上載「${doc.title}」（共 ${images.length} 頁，已切換至第 1 頁）`, 'success');
      return true;
    } catch (err) {
      store.showToast(err instanceof Error ? err.message : '上載檔案失敗', 'error');
      return false;
    }
  };

  const handleAppendFiles = async (
    documentId: string,
    files: FileList,
    onProgress: (p: PdfLoadProgress) => void,
  ) => {
    try {
      const images = await loadWorksheetFiles(files, onProgress);
      if (images.length === 0) return false;
      const created = await documentRepo.appendPages(documentId, images);
      await reloadBundle();
      if (created[0]) {
        store.setActiveDocId(documentId);
        store.setActivePageId(created[0].id);
      }
      store.showToast(`已追加 ${created.length} 頁`, 'success');
      return true;
    } catch (err) {
      store.showToast(err instanceof Error ? err.message : '追加失敗', 'error');
      return false;
    }
  };

  const handleAddBlankPage = async (style: 'lined' | 'plain') => {
    if (!activeDoc) {
      const doc = await documentRepo.addDocument(lesson.id, '空白工作紙', [createBlankPageImage(style)]);
      await reloadBundle();
      store.setActiveDocId(doc.id);
      store.showToast('已建立空白工作紙', 'success');
      return;
    }
    const created = await documentRepo.appendPages(activeDoc.id, [createBlankPageImage(style)]);
    await reloadBundle();
    if (created[0]) store.setActivePageId(created[0].id);
    store.showToast('已新增空白頁', 'success');
  };

  const handleBatchApplySchemes = async (entries: readonly ParsedSchemeEntry[]) => {
    const res = await zoneRepo.batchApplyMarkingSchemes(lesson.id, entries);
    await reloadBundle();
    if (res.updatedCount === 0) {
      store.showToast('未配對到任何題號，請確認 Q1、Q2 名稱。', 'error');
      return;
    }
    store.showToast(`已套用 ${res.updatedCount} 題評分準則`, 'success');
  };

  const handleSelectAndJumpToZone = (zoneId: string) => {
    const targetZone = zones.find((z) => z.id === zoneId);
    if (targetZone && targetZone.pageId !== activePage?.id) {
      const targetPage = pages.find((p) => p.id === targetZone.pageId);
      if (targetPage && targetPage.documentId !== activeDoc?.id) {
        store.setActiveDocId(targetPage.documentId);
      }
      store.setActivePageId(targetZone.pageId);
    }
    store.setSelectedZoneId(zoneId);
    setFocusZoneState({ zoneId, nonce: Date.now() });
  };

  const controlBaseImageOverride = useMemo(() => {
    if (lesson?.mode !== 'batch' || !activePage || !controlStudentId) return null;
    const pd = studentPageData.find(
      (item) => item.studentDocId === controlStudentId && item.pageId === activePage.id,
    );
    return pd?.customBaseImageUrl ?? null;
  }, [lesson?.mode, activePage, controlStudentId, studentPageData]);

  // 備課頁背景預載相鄰前後頁底圖，翻頁即刻秒出零等待
  useEffect(() => {
    if (!activePage) return;
    const timer = window.setTimeout(() => {
      const targets = [
        docPages[activePageIndex + 1],
        docPages[activePageIndex + 2],
        docPages[activePageIndex - 1],
      ];
      for (const p of targets) {
        if (!p) continue;
        const override =
          lesson?.mode === 'batch' && controlStudentId
            ? studentPageData.find(
                (pd) => pd.studentDocId === controlStudentId && pd.pageId === p.id,
              )?.customBaseImageUrl
            : null;
        prewarmPdfPageImage(override || p.baseImageUrl, 1400);
      }
    }, 120);
    return () => window.clearTimeout(timer);
  }, [activePage?.id, activePageIndex, docPages, lesson?.mode, controlStudentId, studentPageData]);

  const showZonesSidebar = !isFullscreen && subMode === 'zones';

  return (
    <div
      className={`alula-desk-bg flex flex-col overflow-hidden ${
        isFullscreen ? 'fixed inset-0 z-40 h-[100dvh] w-screen' : 'h-[100dvh]'
      }`}
    >
      <PrepTopBar
        lesson={lesson}
        documents={documents}
        activeDocId={activeDoc?.id ?? null}
        subMode={subMode}
        activePageIndex={activePageIndex}
        pageCount={docPages.length}
        isFullscreen={isFullscreen}
        onBack={store.backToDashboard}
        onCopyLink={async () => {
          const url = `${window.location.origin}/l/${encodeURIComponent(lesson.workCode)}`;
          try {
            if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(url);
          } catch {
            /* ignore */
          }
          store.showToast(`已複製學生入座連結：${lesson.workCode}`, 'success');
        }}
        onOpenQrCode={() => setIsQrModalOpen(true)}
        onSwitchToGrading={() => store.setView('grading')}
        onSelectDoc={store.setActiveDocId}
        onChangeSubMode={handleChangeSubMode}
        onOpenFilesModal={() => store.setFilesModalOpen(true)}
        onOpenScoringModal={() => setIsScoringModalOpen(true)}
        scoringBadgeText={scoringBadgeText}
        onStepPage={(delta) => {
          if (docPages.length <= 1) return;
          const next = (activePageIndex + delta + docPages.length) % docPages.length;
          store.setActivePageId(docPages[next].id);
        }}
        onOpenPageGrid={() => store.setPageGridOpen(true)}
        onToggleFullscreen={() => void toggleFullscreen()}
      />

      {lesson.mode === 'batch' && !isFullscreen && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#E7DFD1] bg-[#F2F3F0] px-4 py-1.5 text-xs font-bold text-[#383B38]">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              📑 批次掃描卷：已匯入 <span className="font-black underline">{students.length} 位學生</span> · 共 {pages.length} 頁
            </span>
            {students.length > 0 && (
              <label className="inline-flex items-center gap-1.5 rounded-lg border border-[#383B38]/25 bg-white px-2 py-0.5 text-[11px] font-bold text-[#1C1917]">
                <span className="text-[#6E6259]">基準卷（Control 卷）：</span>
                <select
                  value={controlStudentId ?? ''}
                  onChange={(e) => setControlStudentId(e.target.value || null)}
                  className="bg-transparent font-extrabold text-[#383B38] outline-none"
                >
                  <option value="">原始基準卷</option>
                  {students
                    .slice()
                    .sort((a, b) =>
                      a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }),
                    )
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatCleanStudentLabel(s)}
                      </option>
                    ))}
                </select>
              </label>
            )}
          </div>
          <button
            type="button"
            onClick={() => store.setView('grading')}
            className="rounded-lg bg-[#6C7278] px-2.5 py-1 text-[11px] font-extrabold text-white hover:bg-[#5B6167]"
          >
            進入全班批改總覽 →
          </button>
        </div>
      )}

      {subMode === 'pages' && activeDoc ? (
        <PageOrganizerView
          documentTitle={activeDoc.title}
          pages={docPages}
          activePageId={activePage?.id ?? null}
          onJumpToPage={(pageId) => {
            store.setActivePageId(pageId);
            setSubMode('teach');
          }}
          onMovePage={(id, delta) => void documentRepo.movePageOrder(id, delta).then(reloadBundle)}
          onDeletePage={(id) => void documentRepo.deletePage(id).then(reloadBundle)}
          onAddBlankPage={(style) => void handleAddBlankPage(style)}
        />
      ) : (
        <div className="relative flex min-h-0 flex-1 overflow-hidden">
          {activePage ? (
            <WorksheetBoard
              page={activePage}
              baseImageUrlOverride={controlBaseImageOverride}
              editableLayer="master"
              activeTool={subMode === 'zones' ? 'zone' : tool.activeTool}
              color={tool.activeTool === 'highlighter' ? tool.highlighterColor : tool.color}
              penWidthRatio={tool.penWidthRatio}
              highlighterWidthRatio={tool.highlighterWidthRatio}
              activeStampId={tool.activeStampId}
              applePencilOnly={tool.applePencilOnly}
              doubleTapSwitchEnabled={tool.doubleTapSwitchEnabled}
              zones={pageZones}
              selectedZoneId={selectedZoneId}
              viewingSchemeZoneId={viewingSchemeZoneId}
              focusZoneId={focusZoneState?.zoneId ?? null}
              focusZoneNonce={focusZoneState?.nonce ?? 0}
              zoom={zoom}
              isFullscreen={isFullscreen}
              onZoomChange={store.setZoom}
              onToggleFullscreen={() => void toggleFullscreen()}
              onSelectZone={(id) => {
                store.setSelectedZoneId(id);
                setSubMode('zones');
              }}
              onToggleScheme={(id) =>
                store.setViewingSchemeZoneId(viewingSchemeZoneId === id ? null : id)
              }
              onCreateZone={(rect) => void handleCreateZone(rect)}
              onDeleteZone={handleDeleteZone}
              onUpdateZoneRect={handleUpdateZoneRect}
              onCommitStrokes={handleCommitMasterStrokes}
              onCommitTexts={handleCommitMasterTexts}
              onBatchDeleteItems={handleBatchDeleteMasterItems}
              onGestureUndo={() => runScopedUndo(scopeKey)}
              onGestureRedo={() => runScopedRedo(scopeKey)}
              onQuickSwitchPenEraser={() => {
                const nextTool = tool.quickSwitchPenEraser();
                store.showToast(nextTool === 'eraser' ? '已切換為橡皮擦' : '已切換為母版畫筆', 'info');
              }}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="max-w-md rounded-3xl border border-dashed border-slate-300 bg-white p-8 shadow-xs">
                <Upload className="mx-auto mb-3 h-8 w-8 text-[#383B38]" />
                <h2 className="mb-1 text-base font-bold text-[#383B38]">尚未上載工作紙</h2>
                <p className="mb-5 text-xs text-slate-500">
                  上載多頁 PDF / JPG / PNG 會自動拆開成獨立頁面，亦可建立空白頁開始備課。
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => store.setFilesModalOpen(true)}
                    className="rounded-2xl bg-[#6C7278] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#5B6167]"
                  >
                    📂 上載 PDF / 圖片
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAddBlankPage('lined')}
                    className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    + 新增橫線空白頁
                  </button>
                </div>
              </div>
            </div>
          )}

          {showZonesSidebar && (
            <ZoneSchemePanel
              pageZones={pageZones}
              allLessonZones={orderedAllZones}
              zonePageLabelMap={zonePageLabelMap}
              schemeBank={schemeBank}
              selectedZoneId={selectedZoneId}
              viewingSchemeZoneId={viewingSchemeZoneId}
              onSelectZone={handleSelectAndJumpToZone}
              onToggleSchemePreview={(id) =>
                store.setViewingSchemeZoneId(viewingSchemeZoneId === id ? null : id)
              }
              onStartDrawZone={() => handleChangeSubMode('zones')}
              onOpenSchemeBank={() => setIsSchemeBankOpen(true)}
              onAssignBankItemToZone={handleAssignBankItemToZone}
              onUpdateZone={(zoneId, patch) => {
                useWorkspaceStore.setState((s) => ({
                  zones: s.zones.map((z) => (z.id === zoneId ? { ...z, ...patch } : z)),
                }));
                void zoneRepo.updateZone(zoneId, patch);
              }}
              onDeleteZone={handleDeleteZone}
              onReorderZones={handleReorderZones}
              onResetZonesToLayoutOrder={handleResetZonesToLayoutOrder}
              onClose={() => handleChangeSubMode('teach')}
            />
          )}
        </div>
      )}

      {activePage && subMode !== 'pages' && (
        <FloatingToolDock
          mode="prep"
          activeTool={subMode === 'zones' ? 'zone' : tool.activeTool}
          color={tool.color}
          highlighterColor={tool.highlighterColor}
          penWidthRatio={tool.penWidthRatio}
          highlighterWidthRatio={tool.highlighterWidthRatio}
          activeStampId={tool.activeStampId}
          applePencilOnly={tool.applePencilOnly}
          doubleTapSwitchEnabled={tool.doubleTapSwitchEnabled}
          dockPosition={tool.dockPosition}
          openPopover={tool.openPopover}
          canUndo={tool.canUndo}
          canRedo={tool.canRedo}
          nextUndoLabel={tool.nextUndoLabel}
          nextRedoLabel={tool.nextRedoLabel}
          canClearPage={activePage.masterStrokes.length > 0 || activePage.masterTexts.length > 0}
          onSelectTool={(t) => {
            if (t === 'zone') {
              if (subMode === 'zones') {
                setSubMode('teach');
                tool.forceTool('hand');
              } else {
                handleChangeSubMode('zones');
              }
            } else {
              setSubMode('teach');
              tool.setTool(t);
            }
          }}
          onSelectColor={tool.setColor}
          onSelectHighlighterColor={tool.setHighlighterColor}
          onSelectPenWidth={tool.setPenWidthRatio}
          onSelectHighlighterWidth={tool.setHighlighterWidthRatio}
          onSelectStamp={tool.selectStamp}
          onToggleApplePencilOnly={tool.toggleApplePencilOnly}
          onToggleDoubleTapSwitch={tool.toggleDoubleTapSwitch}
          onChangeDockPosition={tool.setDockPosition}
          onTogglePopover={tool.setOpenPopover}
          onClearPage={handleClearMasterPage}
          onUndo={() => runScopedUndo(scopeKey)}
          onRedo={() => runScopedRedo(scopeKey)}
        />
      )}

      {viewingSchemeZone && (
        <MarkingSchemeCard
          zone={viewingSchemeZone}
          onOpenAirplayFullscreen={() => {
            setAirplaySchemeZoneId(viewingSchemeZone.id);
          }}
          onEditScheme={() => {
            store.setSelectedZoneId(viewingSchemeZone.id);
            setSubMode('zones');
            store.setViewingSchemeZoneId(null);
          }}
          onClose={() => store.setViewingSchemeZoneId(null)}
        />
      )}

      {airplaySchemeZoneId && (
        <MarkingSchemeFullscreenModal
          zones={zones}
          initialZoneId={airplaySchemeZoneId}
          onClose={(lastZoneId) => {
            setAirplaySchemeZoneId(null);
            if (lastZoneId) {
              store.setViewingSchemeZoneId(lastZoneId);
            }
          }}
        />
      )}

      {isFilesModalOpen && (
        <LessonFilesModal
          lesson={lesson}
          documents={documents}
          pages={pages}
          students={students}
          studentPageData={studentPageData}
          onSaveLessonMeta={async (patch) => {
            try {
              await lessonRepo.updateLesson(lesson.id, patch);
              await reloadBundle();
              store.showToast('已更新功課資料', 'success');
            } catch (err) {
              store.showToast(err instanceof Error ? err.message : '更新失敗', 'error');
            }
          }}
          onUploadNewDocument={handleUploadNewDoc}
          onAppendFiles={handleAppendFiles}
          onRenameDocument={async (docId, title) => {
            await documentRepo.renameDocument(docId, title);
            await reloadBundle();
            store.showToast('已更新文件名稱', 'success');
          }}
          onDeleteDocument={async (docId) => {
            await documentRepo.deleteDocument(docId);
            await reloadBundle();
            store.showToast('已刪除整份文件', 'info');
          }}
          onReorderDocuments={async (orderedDocIds) => {
            await documentRepo.reorderDocuments(lesson.id, orderedDocIds);
            await reloadBundle();
            store.showToast('已更新文件與匯出 PDF 次序', 'success');
          }}
          onDeleteStudent={async (studentDocId, label) => {
            await studentRepo.deleteStudentDoc(studentDocId);
            await reloadBundle();
            store.showToast(`已刪除學生「${label}」的答卷`, 'info');
          }}
          onAppendBatchStudents={async (files, onProgress) => {
            const res = await appendBatchStudentsToExistingLesson({
              lessonId: lesson.id,
              files,
              onProgress,
            });
            await reloadBundle();
            store.showToast(
              res.failedCount > 0
                ? `已補加 ${res.addedCount} 位學生答卷（失敗 ${res.failedCount} 份）`
                : `已成功補加 ${res.addedCount} 位學生答卷！`,
              'success',
            );
          }}
          onAttachPersonalReports={async ({ documentTitle, assignments, onProgress }) => {
            const res = await attachPerStudentReportsToLesson({
              lessonId: lesson.id,
              documentTitle,
              assignments,
              onProgress,
            });
            await reloadBundle();
            store.showToast(
              res.failedCount > 0
                ? `已附加 ${res.attachedCount} 份個人報告至《${documentTitle}》（失敗 ${res.failedCount} 份）`
                : `已成功附加 ${res.attachedCount} 份個人報告至《${documentTitle}》！可於批改頁並排檢視及合併匯出 PDF`,
              'success',
            );
          }}
          onReplaceStudentDocFile={async ({
            documentId,
            studentDocId,
            file,
            studentLabel,
            docTitle,
          }) => {
            const res = await replaceStudentDocumentFile({
              lessonId: lesson.id,
              documentId,
              studentDocId,
              file,
            });
            await reloadBundle();
            store.showToast(
              `已更新「${studentLabel}」的《${docTitle}》（${res.pageCount} 頁）`,
              'success',
            );
          }}
          onClearStudentDocFile={async ({
            studentDocId,
            pageIds,
            studentLabel,
            docTitle,
          }) => {
            await studentRepo.clearStudentDocumentBaseImages(studentDocId, pageIds);
            await reloadBundle();
            store.showToast(`已刪除「${studentLabel}」的《${docTitle}》`, 'info');
          }}
          onClose={() => store.setFilesModalOpen(false)}
        />
      )}

      {isPageGridOpen && (
        <PageGridModal
          documents={documents}
          pages={pages}
          activeDocId={activeDoc?.id ?? null}
          activePageId={activePage?.id ?? null}
          editable
          onSelectPage={(docId, pageId) => {
            store.setActiveDocId(docId);
            store.setActivePageId(pageId);
            setSubMode('teach');
          }}
          onMovePage={(id, delta) => void documentRepo.movePageOrder(id, delta).then(reloadBundle)}
          onDeletePage={(id) => void documentRepo.deletePage(id).then(reloadBundle)}
          onAddBlankPage={(style) => void handleAddBlankPage(style)}
          onClose={() => store.setPageGridOpen(false)}
        />
      )}

      {isBatchSchemeModalOpen && (
        <BatchMarkingSchemeModal
          zones={zones}
          onApply={handleBatchApplySchemes}
          onClose={() => store.setBatchSchemeModalOpen(false)}
        />
      )}

      {isSchemeBankOpen && (
        <SchemeBankModal
          initialBank={schemeBank}
          existingZones={orderedAllZones}
          onSaveBank={handleSaveSchemeBank}
          onClose={() => setIsSchemeBankOpen(false)}
        />
      )}

      {isQrModalOpen && (
        <StudentJoinQrModal
          lessonTitle={lesson.title}
          workCode={lesson.workCode}
          onCopySuccess={(code) => store.showToast(`已複製學生入座連結：${code}`, 'success')}
          onClose={() => setIsQrModalOpen(false)}
        />
      )}

      {isScoringModalOpen && (
        <ScoringFormulaModal
          contextMode="prep"
          defaultTab={scoringConfig.mode === 'rubric' ? 'rubric' : 'paper'}
          lessonTitle={lesson.title}
          zones={orderedAllZones}
          zoneScoreMap={emptyZoneScoreMap}
          rawEarned={null}
          rawMax={totalRawMaxScore}
          initialConfig={scoringConfig}
          onSaveConfig={(next) => {
            const saved = saveLessonScoringConfig(lesson.id, next);
            setScoringConfig(saved);
            void lessonRepo.saveScoringConfig(lesson.id, saved);
            const modeLabel =
              next.mode === 'rubric'
                ? `靈活分項給分（滿分 ${next.customMaxScore ?? next.rubricTargetMax} 分）`
                : next.mode === 'sections'
                  ? '分部比重折算'
                  : next.mode === 'formula'
                    ? '自由折算算式'
                    : '標準純加總';
            store.showToast(`已套用本功課計分模式：${modeLabel}`, 'success');
          }}
          onClose={() => setIsScoringModalOpen(false)}
        />
      )}
    </div>
  );
}
