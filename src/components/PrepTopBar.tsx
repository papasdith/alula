import {
  ArrowLeft,
  Calculator,
  ChevronLeft,
  ChevronRight,
  FolderOpen,
  LayoutGrid,
  Link2,
  Maximize2,
  Minimize2,
  PenTool,
  QrCode,
} from 'lucide-react';
import type { Lesson, LessonDocument } from '@/core';
import { UiFontScalePicker } from './UiFontScalePicker';

export type PrepSubMode = 'teach' | 'zones' | 'pages';

export interface PrepTopBarProps {
  lesson: Lesson;
  documents: LessonDocument[];
  activeDocId: string | null;
  subMode: PrepSubMode;
  activePageIndex: number;
  pageCount: number;
  isFullscreen: boolean;
  onBack: () => void;
  onCopyLink: () => void;
  onOpenQrCode?: () => void;
  onSwitchToGrading: () => void;
  onSelectDoc: (docId: string) => void;
  onChangeSubMode: (mode: PrepSubMode) => void;
  onOpenFilesModal: () => void;
  onOpenScoringModal?: () => void;
  scoringBadgeText?: string | null;
  onStepPage: (delta: -1 | 1) => void;
  onOpenPageGrid: () => void;
  onToggleFullscreen: () => void;
}

/**
 * 備課頂欄（還原雛形極佳的清爽 3 子模式：✏️ 母版解題 ｜ 🔲 框選答題區 ｜ 📑 頁面整理）
 * 並把「真全螢幕」與「精簡換頁」放在順手位置，iPad 橫直屏皆不擁擠。
 */
export function PrepTopBar({
  lesson,
  documents,
  activeDocId,
  subMode,
  activePageIndex,
  pageCount,
  isFullscreen,
  onBack,
  onCopyLink,
  onOpenQrCode,
  onSwitchToGrading,
  onSelectDoc,
  onChangeSubMode,
  onOpenFilesModal,
  onOpenScoringModal,
  scoringBadgeText,
  onStepPage,
  onOpenPageGrid,
  onToggleFullscreen,
}: PrepTopBarProps) {
  if (isFullscreen) {
    return (
      <div className="safe-top-offset fixed right-3 z-40 flex items-center gap-1.5 rounded-full border border-slate-200/80 bg-white/95 px-3 py-1.5 text-xs font-bold text-[#383B38] shadow-xl backdrop-blur-xl">
        {lesson.mode !== 'batch' && documents.length > 1 && (
          <>
            <select
              aria-label="切換文件"
              value={activeDocId ?? ''}
              onChange={(e) => onSelectDoc(e.target.value)}
              className="max-w-36 truncate rounded-full border border-slate-200 bg-[#F2F2F7] px-2 py-0.5 text-[11px] font-bold text-[#383B38] outline-none"
            >
              {documents.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.title}
                </option>
              ))}
            </select>
            <div className="mx-0.5 h-3.5 w-px bg-slate-200" />
          </>
        )}
        {pageCount > 1 && (
          <>
            <button
              type="button"
              disabled={pageCount <= 1}
              onClick={() => onStepPage(-1)}
              className="rounded-full p-1 hover:bg-slate-100 disabled:opacity-30"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="tabular-nums">
              {activePageIndex + 1}/{pageCount}
            </span>
            <button
              type="button"
              disabled={pageCount <= 1}
              onClick={() => onStepPage(1)}
              className="rounded-full p-1 hover:bg-slate-100 disabled:opacity-30"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
            <div className="mx-0.5 h-3.5 w-px bg-slate-200" />
          </>
        )}
        <button
          type="button"
          onClick={onToggleFullscreen}
          className="inline-flex items-center gap-1 rounded-full bg-[#6C7278] px-2.5 py-1 text-[11px] text-white hover:bg-[#5B6167]"
        >
          <Minimize2 className="h-3 w-3" />
          退出全螢幕
        </button>
      </div>
    );
  }

  return (
    <div className="safe-top z-20 border-b border-[#E6E5DF] bg-white/95 backdrop-blur-md">
      {/* 第 1 行：功課標題、功課管理、切換批改、真全螢幕 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F0EFEA] px-3 py-2 sm:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#44403C] hover:bg-[#FAF6EE]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            總表
          </button>
          <img
            src="/alula-mark.png"
            alt="Alula"
            className="hidden h-8 w-auto shrink-0 object-contain sm:block"
          />
          <h1 className="truncate text-sm font-extrabold text-[#1C1917]">{lesson.title}</h1>
          <button
            type="button"
            onClick={onCopyLink}
            title="點擊複製學生入座連結"
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#EFE8DB] px-2 py-0.5 font-mono text-xs font-extrabold text-[#1C1917] hover:bg-[#E5DAC8]"
          >
            {lesson.workCode}
            <Link2 className="h-3 w-3 text-[#9A5B3E]" />
          </button>
          {onOpenQrCode && (
            <button
              type="button"
              onClick={onOpenQrCode}
              title="顯示學生掃碼入座 QR Code"
              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#E7DFD1] bg-white px-2 py-0.5 text-xs font-bold text-[#1C1917] hover:bg-[#EFE8DB]"
            >
              <QrCode className="h-3.5 w-3.5 text-[#CE8461]" />
              <span className="hidden sm:inline">QR Code</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {onOpenScoringModal && (
            <button
              type="button"
              onClick={onOpenScoringModal}
              title="設定全卷計分規則（純加總／DSE 甲乙部比重／折算公式）與分項給分模板"
              className={`inline-flex items-center gap-1 rounded-[8px] border px-3 py-1.5 text-xs font-bold shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition active:scale-[0.99] ${
                scoringBadgeText
                  ? 'border-[#537B9C] bg-[#EEF3F7] text-[#355570]'
                  : 'border-[#DCDCD5] bg-white text-[#2F3330] hover:border-[#BDBDB4] hover:bg-[#F7F7F4]'
              }`}
            >
              <Calculator className="h-3.5 w-3.5 text-[#537B9C]" />
              <span>計分規則</span>
              {scoringBadgeText && (
                <span className="hidden rounded-[4px] bg-[#537B9C]/15 px-1.5 py-0.5 text-[10px] font-bold sm:inline">
                  {scoringBadgeText}
                </span>
              )}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenFilesModal}
            className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-3 py-1.5 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
          >
            <FolderOpen className="h-3.5 w-3.5 text-[#537B9C]" />
            文件管理
          </button>
          <button
            type="button"
            onClick={onToggleFullscreen}
            title="進入真全螢幕書寫"
            className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
          >
            <Maximize2 className="h-3.5 w-3.5 text-[#383B38]" />
            <span className="hidden sm:inline">全螢幕</span>
          </button>
          <span className="mx-0.5 hidden h-5 w-px bg-[#E6E5DF] sm:inline-block" aria-hidden="true" />
          <button
            type="button"
            onClick={onSwitchToGrading}
            className="inline-flex items-center gap-1 rounded-[8px] bg-[#B55647] px-3 py-1.5 text-xs font-bold text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition hover:bg-[#9E493B] active:scale-[0.99]"
          >
            <PenTool className="h-3.5 w-3.5" />
            批改工作台
          </button>
          <UiFontScalePicker variant="compact" />
        </div>
      </div>

      {/* 第 2 行：文件分頁（批次模式僅顯示 Control 卷徽章）＋ 子模式 ＋ 精簡頁碼 */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-5">
        <div className="flex flex-wrap items-center gap-1.5">
          {lesson.mode === 'batch' && documents.length <= 1 ? (
            <span className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#C2D4E3] bg-[#EBF2F7] px-3 py-1.5 text-xs font-bold text-[#355570]">
              📑 Control 卷（基準框題範本）
            </span>
          ) : (
            documents.map((doc, idx) => {
              const active = activeDocId === doc.id;
              return (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onSelectDoc(doc.id)}
                  className={`rounded-[8px] px-3 py-1.5 text-xs font-bold transition ${
                    active
                      ? 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                      : 'border border-[#E4E3DD] bg-[#F4F3EF] text-[#383B38] hover:bg-[#EAE9E3]'
                  }`}
                >
                  {lesson.mode === 'batch' && idx === 0 ? `📑 ${doc.title}（學生卷）` : doc.title}
                </button>
              );
            })
          )}
        </div>

        {/* 備課子模式：批次模式僅需「框選答題區／頁面整理」，隱藏「母版解題」防誤畫至全班 */}
        <div className="flex items-center rounded-xl border border-[#E6E5DF] bg-[#F3F2EE] p-1">
          {(lesson.mode === 'batch'
            ? ([
                { id: 'zones', label: '🔲 框選答題區' },
                { id: 'pages', label: '📑 頁面整理' },
              ] as const)
            : ([
                { id: 'teach', label: '✏️ 母版解題' },
                { id: 'zones', label: '🔲 框選答題區' },
                { id: 'pages', label: '📑 頁面整理' },
              ] as const)
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeSubMode(item.id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${
                subMode === item.id
                  ? 'bg-white text-[#383B38] shadow-xs'
                  : 'text-slate-600 hover:text-[#383B38]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* 精簡分頁切換 + 總覽 */}
        <div className="flex items-center gap-1">
          {pageCount > 0 && (
            <>
              <button
                type="button"
                disabled={pageCount <= 1}
                onClick={() => onStepPage(-1)}
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F2F2F7] text-slate-700 hover:bg-slate-200 disabled:opacity-30"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="px-1.5 text-xs font-bold tabular-nums text-[#383B38]">
                第 {activePageIndex + 1} / {pageCount} 頁
              </span>
              <button
                type="button"
                disabled={pageCount <= 1}
                onClick={() => onStepPage(1)}
                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#F2F2F7] text-slate-700 hover:bg-slate-200 disabled:opacity-30"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onOpenPageGrid}
            className="ml-1 inline-flex items-center gap-1 rounded-lg bg-[#6C7278] px-2.5 py-1.5 text-xs font-bold text-white hover:bg-[#5B6167]"
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            總覽
          </button>
        </div>
      </div>
    </div>
  );
}
