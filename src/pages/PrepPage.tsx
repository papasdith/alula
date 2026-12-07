import { useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import {
  createCommand,
  type NormalizedRect,
  type ParsedSchemeEntry,
  type Stroke,
  type TextBox,
} from '@/core';
import {
  createBlankPageImage,
  documentRepo,
  lessonRepo,
  loadWorksheetFiles,
  zoneRepo,
  type PdfLoadProgress,
} from '@/core/storage';
import { WorksheetBoard } from '@/canvas/WorksheetBoard';
import { BatchMarkingSchemeModal } from '@/components/BatchMarkingSchemeModal';
import { FloatingToolDock } from '@/components/FloatingToolDock';
import { LessonFilesModal } from '@/components/LessonFilesModal';
import { MarkingSchemeCard } from '@/components/MarkingSchemeCard';
import { MarkingSchemeFullscreenModal } from '@/components/MarkingSchemeFullscreenModal';
import { PageGridModal } from '@/components/PageGridModal';
import { PageOrganizerView } from '@/components/PageOrganizerView';
import { PrepTopBar, type PrepSubMode } from '@/components/PrepTopBar';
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
  const activeDocId = useWorkspaceStore((s) => s.activeDocId);
  const activePageId = useWorkspaceStore((s) => s.activePageId);
  const selectedZoneId = useWorkspaceStore((s) => s.selectedZoneId);
  const viewingSchemeZoneId = useWorkspaceStore((s) => s.viewingSchemeZoneId);
  const zoom = useWorkspaceStore((s) => s.zoom);
  const isFilesModalOpen = useWorkspaceStore((s) => s.isFilesModalOpen);
  const isPageGridOpen = useWorkspaceStore((s) => s.isPageGridOpen);
  const isBatchSchemeModalOpen = useWorkspaceStore((s) => s.isBatchSchemeModalOpen);

  const [subMode, setSubMode] = useState<PrepSubMode>('teach');
  const [airplaySchemeZoneId, setAirplaySchemeZoneId] = useState<string | null>(null);
  const [isQrModalOpen, setIsQrModalOpen] = useState(false);
  const { isFullscreen, toggleFullscreen } = useRealFullscreen();

  const store = useWorkspaceStore();
  const tool = useToolStore();

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null,
    [documents, activeDocId],
  );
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
  const viewingSchemeZone = useMemo(
    () => zones.find((z) => z.id === viewingSchemeZoneId) ?? null,
    [zones, viewingSchemeZoneId],
  );

  const scopeKey = `${lesson?.id ?? 'none'}:${activePage?.id ?? 'none'}:prep`;
  useCanvasKeyboardShortcuts(scopeKey);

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
  };

  const applyMasterLayer = (pageId: string, strokes: Stroke[], texts: TextBox[]) => {
    useWorkspaceStore.setState((s) => ({
      pages: s.pages.map((p) =>
        p.id === pageId ? { ...p, masterStrokes: strokes, masterTexts: texts } : p,
      ),
    }));
    void documentRepo.saveMasterLayer(pageId, strokes, texts);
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

  const handleCreateZone = async (rect: NormalizedRect) => {
    if (!activePage || !activeDoc) return;
    const created = await zoneRepo.createZone({
      pageId: activePage.id,
      documentId: activeDoc.id,
      rect,
    });
    useWorkspaceStore.setState((s) => ({
      zones: [...s.zones, created],
      selectedZoneId: created.id,
    }));
    setSubMode('zones');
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

  const handleUploadNewDoc = async (
    files: FileList,
    customTitle: string,
    onProgress: (p: PdfLoadProgress) => void,
  ) => {
    try {
      const images = await loadWorksheetFiles(files, onProgress);
      if (images.length === 0) {
        store.showToast('未找到可支援的 PDF、JPG 或 PNG 檔案。', 'error');
        return false;
      }
      const firstName = Array.from(files)[0]?.name.replace(/\.[^.]+$/, '') ?? '新文件';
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

  const showZonesSidebar = !isFullscreen && subMode === 'zones';

  return (
    <div
      className={`flex flex-col overflow-hidden bg-[#F2F2F7] ${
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
        onStepPage={(delta) => {
          if (docPages.length === 0) return;
          const next = Math.max(0, Math.min(docPages.length - 1, activePageIndex + delta));
          store.setActivePageId(docPages[next].id);
        }}
        onOpenPageGrid={() => store.setPageGridOpen(true)}
        onToggleFullscreen={() => void toggleFullscreen()}
      />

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
              editableLayer="master"
              activeTool={subMode === 'zones' ? 'zone' : tool.activeTool}
              color={tool.color}
              penWidthRatio={tool.penWidthRatio}
              highlighterWidthRatio={tool.highlighterWidthRatio}
              activeStampId={tool.activeStampId}
              applePencilOnly={tool.applePencilOnly}
              zones={pageZones}
              selectedZoneId={selectedZoneId}
              viewingSchemeZoneId={viewingSchemeZoneId}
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
              onCommitStrokes={handleCommitMasterStrokes}
              onCommitTexts={handleCommitMasterTexts}
              onBatchDeleteItems={handleBatchDeleteMasterItems}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <div className="max-w-md rounded-3xl border border-dashed border-slate-300 bg-white p-8 shadow-xs">
                <Upload className="mx-auto mb-3 h-8 w-8 text-[#1E3A5F]" />
                <h2 className="mb-1 text-base font-bold text-[#1E3A5F]">尚未上載工作紙</h2>
                <p className="mb-5 text-xs text-slate-500">
                  上載多頁 PDF / JPG / PNG 會自動拆開成獨立頁面，亦可建立空白頁開始備課。
                </p>
                <div className="flex flex-wrap justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => store.setFilesModalOpen(true)}
                    className="rounded-2xl bg-[#1E3A5F] px-4 py-2.5 text-sm font-bold text-white hover:bg-[#162C49]"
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
              allLessonZonesCount={zones.length}
              selectedZoneId={selectedZoneId}
              viewingSchemeZoneId={viewingSchemeZoneId}
              onSelectZone={store.setSelectedZoneId}
              onToggleSchemePreview={(id) =>
                store.setViewingSchemeZoneId(viewingSchemeZoneId === id ? null : id)
              }
              onStartDrawZone={() => handleChangeSubMode('zones')}
              onOpenBatchJson={() => store.setBatchSchemeModalOpen(true)}
              onUpdateZone={(zoneId, patch) => {
                useWorkspaceStore.setState((s) => ({
                  zones: s.zones.map((z) => (z.id === zoneId ? { ...z, ...patch } : z)),
                }));
                void zoneRepo.updateZone(zoneId, patch);
              }}
              onDeleteZone={handleDeleteZone}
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
          penWidthRatio={tool.penWidthRatio}
          activeStampId={tool.activeStampId}
          applePencilOnly={tool.applePencilOnly}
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
                tool.forceTool('select');
              } else {
                handleChangeSubMode('zones');
              }
            } else {
              setSubMode('teach');
              tool.setTool(t);
            }
          }}
          onSelectColor={tool.setColor}
          onSelectPenWidth={tool.setPenWidthRatio}
          onSelectStamp={tool.selectStamp}
          onToggleApplePencilOnly={tool.toggleApplePencilOnly}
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
            store.setViewingSchemeZoneId(null);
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
          onClose={() => setAirplaySchemeZoneId(null)}
        />
      )}

      {isFilesModalOpen && (
        <LessonFilesModal
          lesson={lesson}
          documents={documents}
          pages={pages}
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

      {isQrModalOpen && (
        <StudentJoinQrModal
          lessonTitle={lesson.title}
          workCode={lesson.workCode}
          onCopySuccess={(code) => store.showToast(`已複製學生入座連結：${code}`, 'success')}
          onClose={() => setIsQrModalOpen(false)}
        />
      )}
    </div>
  );
}
