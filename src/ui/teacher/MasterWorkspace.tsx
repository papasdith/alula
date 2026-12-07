import { useEffect, useMemo } from 'react';
import { Upload } from 'lucide-react';
import { copyStudentJoinLink } from '@/features/dashboardFlow';
import {
  addBlankPageToActiveDoc,
  deleteWorkspacePage,
  performMasterRedo,
  performMasterUndo,
  reorderWorkspacePage,
  syncActiveHistorySnapshot,
} from '@/features/masterWorkspaceFlow';
import { useTeacherStore } from '@/store/useTeacherStore';
import { PageGridModal } from '@/ui/shared/PageGridModal';
import { BatchMarkingSchemeModal } from './BatchMarkingSchemeModal';
import { LessonFilesModal } from './LessonFilesModal';
import { MarkingSchemePopover } from './MarkingSchemePopover';
import { MasterCanvasStage } from './MasterCanvasStage';
import { MasterFloatingDock } from './MasterFloatingDock';
import { MasterTopBar } from './MasterTopBar';
import { ZoneSchemePanel } from './ZoneSchemePanel';

export function MasterWorkspace() {
  const lesson = useTeacherStore((s) => s.activeLesson);
  const documents = useTeacherStore((s) => s.documents);
  const pages = useTeacherStore((s) => s.pages);
  const zones = useTeacherStore((s) => s.zones);
  const activeDocId = useTeacherStore((s) => s.activeDocId);
  const activePageId = useTeacherStore((s) => s.activePageId);
  const viewingSchemeZoneId = useTeacherStore((s) => s.viewingSchemeZoneId);
  const isFilesModalOpen = useTeacherStore((s) => s.isFilesModalOpen);
  const isPageGridOpen = useTeacherStore((s) => s.isPageGridOpen);
  const isBatchSchemeModalOpen = useTeacherStore((s) => s.isBatchSchemeModalOpen);
  const isRightInspectorOpen = useTeacherStore((s) => s.isRightInspectorOpen);

  const backToDashboard = useTeacherStore((s) => s.backToDashboard);
  const setActiveDocId = useTeacherStore((s) => s.setActiveDocId);
  const setActivePageId = useTeacherStore((s) => s.setActivePageId);
  const setSelectedZoneId = useTeacherStore((s) => s.setSelectedZoneId);
  const setViewingSchemeZoneId = useTeacherStore((s) => s.setViewingSchemeZoneId);
  const setFilesModalOpen = useTeacherStore((s) => s.setFilesModalOpen);
  const setPageGridOpen = useTeacherStore((s) => s.setPageGridOpen);
  const setBatchSchemeModalOpen = useTeacherStore((s) => s.setBatchSchemeModalOpen);
  const setRightInspectorOpen = useTeacherStore((s) => s.setRightInspectorOpen);

  const activeDoc = useMemo(
    () => documents.find((d) => d.id === activeDocId) ?? documents[0] ?? null,
    [documents, activeDocId],
  );

  const docPages = useMemo(
    () =>
      activeDoc
        ? pages
            .filter((p) => p.documentId === activeDoc.id)
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [pages, activeDoc],
  );

  const activePageIndex = Math.max(0, docPages.findIndex((p) => p.id === activePageId));
  const activePage = docPages[activePageIndex] ?? null;

  const pageZones = useMemo(
    () =>
      activePage
        ? zones
            .filter((z) => z.pageId === activePage.id)
            .sort((a, b) => a.sortOrder - b.sortOrder)
        : [],
    [zones, activePage],
  );

  const viewingSchemeZone = useMemo(
    () => zones.find((z) => z.id === viewingSchemeZoneId) ?? null,
    [zones, viewingSchemeZoneId],
  );

  useEffect(() => {
    syncActiveHistorySnapshot();
  }, [activePage?.id]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;

      const isMod = e.metaKey || e.ctrlKey;
      if (!isMod || e.key.toLowerCase() !== 'z') return;
      e.preventDefault();
      if (e.shiftKey) performMasterRedo();
      else performMasterUndo();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  if (!lesson) return null;

  const goRelativePage = (delta: -1 | 1) => {
    if (docPages.length === 0) return;
    const nextIdx = Math.max(0, Math.min(docPages.length - 1, activePageIndex + delta));
    setActivePageId(docPages[nextIdx].id);
  };

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-slate-100">
      <MasterTopBar
        lesson={lesson}
        documents={documents}
        activeDocId={activeDoc?.id ?? null}
        activePageIndex={activePageIndex}
        pageCount={docPages.length}
        isRightInspectorOpen={isRightInspectorOpen}
        onBack={backToDashboard}
        onCopyLink={() => void copyStudentJoinLink(lesson.workCode)}
        onSelectDoc={setActiveDocId}
        onOpenFilesModal={() => setFilesModalOpen(true)}
        onStepPage={goRelativePage}
        onOpenPageGrid={() => setPageGridOpen(true)}
        onToggleInspector={() => setRightInspectorOpen(!isRightInspectorOpen)}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {activePage ? (
          <MasterCanvasStage page={activePage} pageZones={pageZones} />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
            <div className="max-w-md rounded-3xl border border-dashed border-slate-300 bg-white p-8 shadow-xs">
              <Upload className="mx-auto mb-3 h-8 w-8 text-indigo-500" />
              <h2 className="mb-1 text-base font-bold text-slate-900">
                此功課尚未上載工作紙
              </h2>
              <p className="mb-5 text-xs leading-relaxed text-slate-500">
                點擊下方按鈕即可一次上載 PDF、JPG 或 PNG 成為多份文件，亦可直接建立空白頁開始板書解題。
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setFilesModalOpen(true)}
                  className="rounded-2xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                >
                  📂 上載 PDF / 圖片
                </button>
                <button
                  type="button"
                  onClick={() => void addBlankPageToActiveDoc('lined')}
                  className="rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  + 新增橫線空白頁
                </button>
              </div>
            </div>
          </div>
        )}

        {isRightInspectorOpen && (
          <ZoneSchemePanel
            pageZones={pageZones}
            allLessonZonesCount={zones.length}
            onClose={() => setRightInspectorOpen(false)}
          />
        )}
      </div>

      {activePage && <MasterFloatingDock />}

      {viewingSchemeZone && (
        <MarkingSchemePopover
          zone={viewingSchemeZone}
          onEdit={() => {
            setSelectedZoneId(viewingSchemeZone.id);
            setRightInspectorOpen(true);
            setViewingSchemeZoneId(null);
          }}
          onClose={() => setViewingSchemeZoneId(null)}
        />
      )}

      {isFilesModalOpen && (
        <LessonFilesModal
          lesson={lesson}
          documents={documents}
          pages={pages}
          onClose={() => setFilesModalOpen(false)}
        />
      )}

      {isPageGridOpen && (
        <PageGridModal
          documentTitle={activeDoc?.title ?? lesson.title}
          pages={docPages}
          activePageId={activePage?.id ?? null}
          editable
          onSelectPage={setActivePageId}
          onMovePage={(id, delta) => void reorderWorkspacePage(id, delta)}
          onDeletePage={(id) => void deleteWorkspacePage(id)}
          onAddBlankPage={(style) => void addBlankPageToActiveDoc(style)}
          onClose={() => setPageGridOpen(false)}
        />
      )}

      {isBatchSchemeModalOpen && (
        <BatchMarkingSchemeModal
          zones={zones}
          onClose={() => setBatchSchemeModalOpen(false)}
        />
      )}
    </div>
  );
}
