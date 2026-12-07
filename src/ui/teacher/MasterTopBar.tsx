import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  LayoutGrid,
  Link2,
  PanelRight,
} from 'lucide-react';
import type { Lesson, LessonDocument } from '@/core';

interface MasterTopBarProps {
  lesson: Lesson;
  documents: LessonDocument[];
  activeDocId: string | null;
  activePageIndex: number;
  pageCount: number;
  isRightInspectorOpen: boolean;
  onBack: () => void;
  onCopyLink: () => void;
  onSelectDoc: (docId: string) => void;
  onOpenFilesModal: () => void;
  onStepPage: (delta: -1 | 1) => void;
  onOpenPageGrid: () => void;
  onToggleInspector: () => void;
}

export function MasterTopBar({
  lesson,
  documents,
  activeDocId,
  activePageIndex,
  pageCount,
  isRightInspectorOpen,
  onBack,
  onCopyLink,
  onSelectDoc,
  onOpenFilesModal,
  onStepPage,
  onOpenPageGrid,
  onToggleInspector,
}: MasterTopBarProps) {
  return (
    <header className="z-20 flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 py-2.5 backdrop-blur-md">
      <div className="flex min-w-0 items-center gap-2.5">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          返回總表
        </button>

        <div className="flex min-w-0 items-center gap-2">
          <h1 className="truncate text-sm font-extrabold text-slate-900">
            {lesson.title}
          </h1>
          <button
            type="button"
            onClick={onCopyLink}
            title="點擊複製學生入座連結"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-indigo-50 px-2 py-0.5 font-mono text-xs font-extrabold text-indigo-700 ring-1 ring-indigo-200 transition hover:bg-indigo-100"
          >
            {lesson.workCode}
            <Link2 className="h-3 w-3" />
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {documents.map((doc) => {
          const active = activeDocId === doc.id;
          return (
            <button
              key={doc.id}
              type="button"
              onClick={() => onSelectDoc(doc.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                active
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              {doc.title}
            </button>
          );
        })}
        <button
          type="button"
          onClick={onOpenFilesModal}
          className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100"
        >
          <FolderOpen className="h-3.5 w-3.5" />
          文件管理
        </button>
      </div>

      <div className="flex items-center gap-2">
        {pageCount > 0 && (
          <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 px-1 py-0.5 text-xs font-bold text-slate-700">
            <button
              type="button"
              disabled={activePageIndex <= 0}
              onClick={() => onStepPage(-1)}
              className="rounded-lg p-1 hover:bg-white disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="px-2 tabular-nums">
              {activePageIndex + 1} / {pageCount}
            </span>
            <button
              type="button"
              disabled={activePageIndex >= pageCount - 1}
              onClick={() => onStepPage(1)}
              className="rounded-lg p-1 hover:bg-white disabled:opacity-30"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={onOpenPageGrid}
          title="頁面總覽、排序與加空白頁"
          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          <LayoutGrid className="h-3.5 w-3.5" />
          頁面總覽
        </button>

        <button
          type="button"
          onClick={onToggleInspector}
          title="展開／收合答題區與評分準則欄"
          className={`rounded-xl border p-1.5 transition ${
            isRightInspectorOpen
              ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
          }`}
        >
          <PanelRight className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
