import { useMemo, useState } from 'react';
import {
  Bookmark,
  Check,
  ClipboardList,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Hand,
  Link2,
  Search,
} from 'lucide-react';
import {
  calculateStudentLessonScore,
  type AnswerZone,
  type LessonDocument,
  type Page,
  type ScoreRecord,
  type StudentDoc,
  type StudentPageData,
} from '@/core';
import { LivePageThumbnail } from '@/canvas/LivePageThumbnail';
import { MarkdownRenderer } from './MarkdownRenderer';

export type ClassGradingViewMode = 'matrix' | 'by_page' | 'by_question';
type StudentFilterKind = 'all' | 'need_help' | 'ungraded' | 'graded' | 'bookmarked';
type StudentSortKind = 'key' | 'score_desc' | 'updated_desc';

export interface ClassViewWorkMatrixProps {
  initialSubView?: ClassGradingViewMode;
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  orderedZones: AnswerZone[];
  students: StudentDoc[];
  studentPageData: StudentPageData[];
  scoreRecords: ScoreRecord[];
  activePageId: string | null;
  activeZoneId: string | null;
  anonymousMode: boolean;
  onSelectPageId: (pageId: string) => void;
  onSelectZoneId: (zoneId: string) => void;
  onJumpToStudentPage: (studentId: string, pageId: string, zoneId?: string | null) => void;
  onZoneScoreChangeForStudent: (
    studentId: string,
    zoneId: string,
    score: number | null,
  ) => void;
  onClearHandForStudent: (studentId: string) => void;
  onExportStudentPdf: (studentId: string) => void;
  onExportLessonExcel?: () => void;
  onExportInspectionPdf?: () => void;
  onExportInspectionDocx?: () => void;
  onCopyClassInspectLink?: () => void;
  onCopyStudentPreviewLink: (student: StudentDoc) => void;
  onCopyStudentWorkLink?: (student: StudentDoc) => void;
}

/**
 * Classkick 風格全班批改總覽（`VIEW WORK` 矩陣 ＋ 全班逐頁 ＋ 全班逐題）：
 * - 全部縮圖直接從即時作答資料渲染，學生 iPad 一落筆，全班格仔即時同步
 * - 支援篩選（全部／舉手／未批改／已批改／有書籤）、搜尋、每行直接匯出 PDF 與複製連結
 */
export function ClassViewWorkMatrix({
  initialSubView = 'matrix',
  documents,
  pages,
  zones,
  orderedZones,
  students,
  studentPageData,
  scoreRecords,
  activePageId,
  activeZoneId,
  anonymousMode,
  onSelectPageId,
  onSelectZoneId,
  onJumpToStudentPage,
  onZoneScoreChangeForStudent,
  onClearHandForStudent,
  onExportStudentPdf,
  onExportLessonExcel,
  onExportInspectionPdf,
  onExportInspectionDocx,
  onCopyClassInspectLink,
  onCopyStudentPreviewLink,
  onCopyStudentWorkLink,
}: ClassViewWorkMatrixProps) {
  const [subView, setSubView] = useState<ClassGradingViewMode>(initialSubView);
  const mode = subView;
  const [filter, setFilter] = useState<StudentFilterKind>('all');
  const [sortBy, setSortBy] = useState<StudentSortKind>('key');
  const [query, setQuery] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showSchemeInQuestionMode, setShowSchemeInQuestionMode] = useState(false);

  // 依文件次序 → 頁碼次序排列全功課所有頁面
  const orderedPages = useMemo(() => {
    const docOrder = new Map<string, number>();
    const docTitleMap = new Map<string, string>();
    documents
      .slice()
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .forEach((d, idx) => {
        docOrder.set(d.id, idx);
        docTitleMap.set(d.id, d.title);
      });

    const sorted = pages.slice().sort((a, b) => {
      const da = docOrder.get(a.documentId) ?? 999;
      const db = docOrder.get(b.documentId) ?? 999;
      if (da !== db) return da - db;
      return a.sortOrder - b.sortOrder;
    });

    const pageIdxInDoc = new Map<string, number>();
    return sorted.map((p) => {
      const nextNum = (pageIdxInDoc.get(p.documentId) ?? 0) + 1;
      pageIdxInDoc.set(p.documentId, nextNum);
      const docTitle = docTitleMap.get(p.documentId) ?? '';
      const shortDoc = docTitle.length > 5 ? docTitle.slice(0, 5) : docTitle;
      return {
        page: p,
        label: documents.length > 1 && shortDoc ? `${shortDoc}·P${nextNum}` : `第 ${nextNum} 頁`,
        shortLabel: documents.length > 1 && shortDoc ? `${shortDoc} P${nextNum}` : `P${nextNum}`,
      };
    });
  }, [documents, pages]);

  // 快速索引：studentDocId:pageId -> StudentPageData
  const pageDataMap = useMemo(() => {
    const map = new Map<string, StudentPageData>();
    for (const pd of studentPageData) {
      map.set(`${pd.studentDocId}:${pd.pageId}`, pd);
    }
    return map;
  }, [studentPageData]);

  // 每位學生的總分、各題分數與書籤狀態
  const studentMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        totalScore: number | null;
        maxScore: number;
        zoneScoreMap: Map<string, number | null>;
        hasBookmark: boolean;
        hasGradedAny: boolean;
      }
    >();

    for (const stu of students) {
      const stuPageData = studentPageData.filter((pd) => pd.studentDocId === stu.id);
      const stuScores = scoreRecords.filter((r) => r.studentDocId === stu.id);
      const summary = calculateStudentLessonScore({
        student: stu,
        documents,
        pages,
        zones,
        pageDataList: stuPageData,
        scoreRecords: stuScores,
      });
      const zMap = new Map<string, number | null>();
      let hasGradedAny = summary.totalScore !== null;
      for (const ds of summary.documentSummaries) {
        for (const zs of ds.zoneScores) {
          zMap.set(zs.zone.id, zs.score);
          if (zs.score !== null) hasGradedAny = true;
        }
      }
      const hasBookmark = stuPageData.some((pd) =>
        pd.stickers.some((st) => st.category === 'tag'),
      );
      if (!hasGradedAny) {
        hasGradedAny = stuPageData.some(
          (pd) =>
            pd.feedbackStrokes.length > 0 ||
            pd.feedbackTexts.length > 0 ||
            pd.stickers.length > 0,
        );
      }
      map.set(stu.id, {
        totalScore: summary.totalScore,
        maxScore: summary.maxScore,
        zoneScoreMap: zMap,
        hasBookmark,
        hasGradedAny,
      });
    }
    return map;
  }, [students, documents, pages, zones, studentPageData, scoreRecords]);

  // 篩選與排序後的學生列表
  const filteredStudents = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = students.filter((stu) => {
      if (q) {
        const hay = `${stu.studentNo ?? ''} ${stu.displayName} ${stu.studentKey}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      const meta = studentMetaMap.get(stu.id);
      if (filter === 'need_help') return stu.needHelp;
      if (filter === 'graded') return Boolean(meta?.hasGradedAny);
      if (filter === 'ungraded') return !meta?.hasGradedAny;
      if (filter === 'bookmarked') return Boolean(meta?.hasBookmark);
      return true;
    });

    return list.slice().sort((a, b) => {
      if (sortBy === 'score_desc') {
        const sa = studentMetaMap.get(a.id)?.totalScore ?? -1;
        const sb = studentMetaMap.get(b.id)?.totalScore ?? -1;
        if (sa !== sb) return sb - sa;
      } else if (sortBy === 'updated_desc') {
        if (a.updatedAt !== b.updatedAt) return b.updatedAt.localeCompare(a.updatedAt);
      }
      return a.studentKey.localeCompare(b.studentKey, 'zh-Hant');
    });
  }, [students, query, filter, sortBy, studentMetaMap]);

  // 每頁的全班作答率／平均得分率（顯示於矩陣表頭色條）
  const pageStatsMap = useMemo(() => {
    const map = new Map<
      string,
      { workedCount: number; avgRatio: number | null; pageMax: number }
    >();
    const totalStudents = Math.max(1, students.length);
    for (const { page } of orderedPages) {
      const pZones = zones.filter((z) => z.pageId === page.id);
      const pageMax = pZones.reduce((acc, z) => acc + z.maxScore, 0);
      let workedCount = 0;
      let ratioSum = 0;
      let ratioCount = 0;

      for (const stu of students) {
        const pd = pageDataMap.get(`${stu.id}:${page.id}`);
        if (pd && (pd.studentStrokes.length > 0 || pd.studentTexts.length > 0)) {
          workedCount += 1;
        }
        if (pageMax > 0) {
          const meta = studentMetaMap.get(stu.id);
          let earned = 0;
          let scoredAny = false;
          for (const z of pZones) {
            const sc = meta?.zoneScoreMap.get(z.id) ?? null;
            if (sc !== null) {
              earned += sc;
              scoredAny = true;
            }
          }
          if (scoredAny) {
            ratioSum += Math.min(1, earned / pageMax);
            ratioCount += 1;
          }
        }
      }

      map.set(page.id, {
        workedCount,
        avgRatio: ratioCount > 0 ? ratioSum / ratioCount : workedCount / totalStudents,
        pageMax,
      });
    }
    return map;
  }, [orderedPages, zones, students, pageDataMap, studentMetaMap]);

  const needHelpCount = useMemo(
    () => students.filter((s) => s.needHelp).length,
    [students],
  );

  const selectedPageEntry =
    orderedPages.find((item) => item.page.id === activePageId) ?? orderedPages[0] ?? null;

  const selectedZone =
    orderedZones.find((z) => z.id === activeZoneId) ?? orderedZones[0] ?? null;
  const selectedZonePage = selectedZone
    ? pages.find((p) => p.id === selectedZone.pageId) ?? null
    : null;

  const handleCopy = (stu: StudentDoc, kind: 'preview' | 'work') => {
    if (kind === 'work') onCopyStudentWorkLink?.(stu);
    else onCopyStudentPreviewLink(stu);
    const key = `${stu.id}:${kind}`;
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1500);
  };

  const formatName = (stu: StudentDoc, idx: number) =>
    anonymousMode
      ? `匿名學生 #${idx + 1}`
      : `${stu.studentNo ? `${stu.studentNo} ` : ''}${stu.displayName}`.trim();

  const quickScoreOptions = useMemo(() => {
    if (!selectedZone) return [];
    const max = selectedZone.maxScore;
    if (max <= 0 || max > 12 || !Number.isInteger(max)) return [];
    const arr: number[] = [];
    for (let i = 0; i <= max; i++) arr.push(i);
    return arr;
  }, [selectedZone]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[#F3F2EE]">
      {/* 頂部篩選、搜尋與子模式切換列 */}
      <div className="shrink-0 border-b border-[#E6E5DF] bg-white px-4 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* 左：總覽視角切換（學生×頁矩陣／按頁總覽／按題總覽）＋ 篩選膠囊 */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-xl border border-[#E6E5DF] bg-[#F3F2EE] p-0.5 text-xs font-extrabold">
              {(
                [
                  { id: 'matrix', label: '學生×頁矩陣' },
                  { id: 'by_page', label: '按頁總覽' },
                  { id: 'by_question', label: '按題總覽' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSubView(tab.id)}
                  className={`rounded-lg px-2.5 py-1 transition ${
                    subView === tab.id
                      ? 'bg-white text-[#1C1917] shadow-2xs'
                      : 'text-[#6E6259] hover:text-[#1C1917]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: `全班 (${students.length})` },
                { id: 'need_help', label: `✋ 求助 (${needHelpCount})` },
                { id: 'ungraded', label: '未批改' },
                { id: 'graded', label: '已批改' },
                { id: 'bookmarked', label: '有書籤' },
              ] as const
            ).map((chip) => {
              const active = filter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setFilter(chip.id)}
                  className={`rounded-xl px-2.5 py-1 text-xs font-bold transition ${
                    active
                      ? chip.id === 'need_help'
                        ? 'bg-amber-500 text-white shadow-2xs'
                        : 'bg-[#666B70] text-white shadow-2xs'
                      : 'border border-[#E7DFD1] bg-white text-[#57534E] hover:bg-[#F1E8D8]'
                  }`}
                >
                  {chip.label}
                </button>
              );
            })}
            </div>
          </div>

          {/* 右：搜尋與排序 */}
          <div className="flex items-center gap-2">
            {!anonymousMode && (
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[#8C7A6B]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜尋學號／姓名…"
                  className="w-40 rounded-xl border border-[#E7DFD1] bg-white py-1 pr-2.5 pl-8 text-xs font-medium text-[#1C1917] outline-none focus:border-[#CE8461] sm:w-48"
                />
              </div>
            )}
            <select
              aria-label="學生排序"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as StudentSortKind)}
              className="rounded-xl border border-[#E7DFD1] bg-white px-2.5 py-1 text-xs font-bold text-[#44403C] outline-none"
            >
              <option value="key">學號順序</option>
              <option value="score_desc">總分由高至低</option>
              <option value="updated_desc">最近作答</option>
            </select>
            {onCopyClassInspectLink && (
              <button
                type="button"
                onClick={onCopyClassInspectLink}
                title="複製全班一條唯讀查簿專頁連結（/inspect/…），直接發給科主任／副主任即可免登入翻閱全班卷面"
                className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-2.5 py-1 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
              >
                <Link2 className="h-3.5 w-3.5 text-[#5F87A8]" />
                <span>全班查簿連結</span>
              </button>
            )}
            {onExportInspectionPdf && (
              <button
                type="button"
                onClick={onExportInspectionPdf}
                title="匯出全班查簿用唯讀連結清單（PDF，含可點擊超連結）"
                className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-2.5 py-1 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
              >
                <Download className="h-3.5 w-3.5 text-[#B55647]" />
                <span>查簿 PDF</span>
              </button>
            )}
            {onExportInspectionDocx && (
              <button
                type="button"
                onClick={onExportInspectionDocx}
                title="匯出全班查簿用唯讀連結清單（Word .docx，含可點擊超連結）"
                className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-2.5 py-1 text-xs font-bold text-[#2F3330] shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4] active:scale-[0.99]"
              >
                <Download className="h-3.5 w-3.5 text-[#5F87A8]" />
                <span>查簿 Word</span>
              </button>
            )}
            {onExportLessonExcel && (
              <button
                type="button"
                onClick={onExportLessonExcel}
                title="匯出此功課多工作表 Excel 成績表（含每題分數、總分與唯讀查簿連結）"
                className="inline-flex items-center gap-1 rounded-[8px] bg-[#5F87A8] px-3 py-1 text-xs font-bold text-white shadow-[0_1px_2px_rgba(0,0,0,0.08)] transition hover:bg-[#4F7595] active:scale-[0.99]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                <span>匯出 Excel</span>
              </button>
            )}
          </div>
        </div>

        {/* 全班逐頁：頁碼選擇列 */}
        {mode === 'by_page' && orderedPages.length > 0 && (
          <div className="mt-2 flex items-center gap-1.5 overflow-x-auto pt-1">
            <span className="shrink-0 text-[11px] font-bold text-[#8C7A6B]">選擇頁面（← / →）：</span>
            {orderedPages.map((entry) => {
              const active = selectedPageEntry?.page.id === entry.page.id;
              return (
                <button
                  key={entry.page.id}
                  type="button"
                  onClick={() => onSelectPageId(entry.page.id)}
                  className={`shrink-0 rounded-xl px-3 py-1 text-xs font-extrabold transition ${
                    active
                      ? 'bg-[#666B70] text-white shadow-2xs'
                      : 'border border-[#E7DFD1] bg-white text-[#44403C] hover:bg-[#EFE7DA]'
                  }`}
                >
                  {entry.label}
                </button>
              );
            })}
          </div>
        )}

        {/* 全班逐題：題目選擇列 ＋ 評分標準展開掣 */}
        {mode === 'by_question' && orderedZones.length > 0 && (
          <div className="mt-2 space-y-2 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-bold text-[#8C7A6B]">選擇題目（← / →）：</span>
                {orderedZones.map((z) => {
                  const active = selectedZone?.id === z.id;
                  return (
                    <button
                      key={z.id}
                      type="button"
                      onClick={() => onSelectZoneId(z.id)}
                      className={`rounded-xl px-3 py-1 text-xs font-extrabold transition ${
                        active
                          ? 'bg-[#B55647] text-white shadow-2xs'
                          : 'border border-[#E7DFD1] bg-white text-[#44403C] hover:bg-[#EFE7DA]'
                      }`}
                    >
                      {z.label}（{z.maxScore}分）
                    </button>
                  );
                })}
              </div>
              {selectedZone?.markingScheme?.text?.trim() && (
                <button
                  type="button"
                  onClick={() => setShowSchemeInQuestionMode((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-xs font-bold transition ${
                    showSchemeInQuestionMode
                      ? 'bg-[#9A5B13] text-white'
                      : 'border border-[#F3D299] bg-[#FEF6E7] text-[#9A5B13] hover:bg-[#FCECC8]'
                  }`}
                >
                  <ClipboardList className="h-3.5 w-3.5" />
                  {showSchemeInQuestionMode ? '收起評分標準' : '對照評分標準'}
                </button>
              )}
            </div>
            {showSchemeInQuestionMode && selectedZone?.markingScheme?.text?.trim() && (
              <div className="max-h-44 overflow-y-auto rounded-2xl border border-[#F3D299] bg-white p-3 text-xs shadow-2xs">
                <MarkdownRenderer content={selectedZone.markingScheme.text} />
              </div>
            )}
          </div>
        )}
      </div>

      {/* 主內容區 */}
      <div className="min-h-0 flex-1 overflow-auto p-4">
        {filteredStudents.length === 0 ? (
          <div className="mx-auto mt-12 max-w-md rounded-3xl border border-dashed border-[#D6CBB8] bg-white/80 p-8 text-center">
            <p className="text-sm font-bold text-[#1C1917]">未有符合篩選條件的學生</p>
            <p className="mt-1 text-xs text-[#8C7A6B]">可嘗試切換「全班」檢視或清除搜尋關鍵字。</p>
          </div>
        ) : mode === 'matrix' ? (
          /* ===================== 模式 A：Classkick VIEW WORK 矩陣 ===================== */
          <div className="overflow-x-auto rounded-2xl border border-[#E6E5DF] bg-white shadow-xs">
            <table className="w-max min-w-full table-fixed border-collapse text-left">
              <thead>
                <tr className="border-b border-[#E6E5DF] bg-[#F8F9F7]">
                  <th className="sticky left-0 z-20 w-56 min-w-52 max-w-60 border-r border-[#E6E5DF] bg-[#F8F9F7] px-4 py-3 text-xs font-extrabold text-[#383B38]">
                    學生名單（共 {filteredStudents.length} 位）
                  </th>
                  {orderedPages.map(({ page, shortLabel }) => {
                    const stat = pageStatsMap.get(page.id);
                    const pct = Math.round((stat?.avgRatio ?? 0) * 100);
                    const barColor =
                      pct >= 70 ? 'bg-emerald-500' : pct >= 35 ? 'bg-amber-500' : 'bg-stone-300';
                    return (
                      <th
                        key={page.id}
                        className="w-48 min-w-44 max-w-52 border-r border-[#F0E9DC] px-3 py-2.5 text-center align-bottom"
                      >
                        <div className="text-xs font-extrabold text-[#1C1917]">{shortLabel}</div>
                        <div className="mt-1 text-[10px] font-semibold text-[#8C7A6B]">
                          已作答 {stat?.workedCount ?? 0}/{students.length}
                          {stat && stat.pageMax > 0 ? ` · ${pct}%` : ''}
                        </div>
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[#E6E5DF]">
                          <div
                            className={`h-full rounded-full transition-all ${barColor}`}
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </th>
                    );
                  })}
                  {/* 當頁數較少時補上空白彈性欄，防止學生名單欄與第一頁被撐到全螢幕闊 */}
                  <th className="w-auto bg-[#F8F9F7]" aria-hidden="true" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0E9DC]">
                {filteredStudents.map((stu, idx) => {
                  const meta = studentMetaMap.get(stu.id);
                  return (
                    <tr
                      key={stu.id}
                      className={`transition hover:bg-[#FCF9F2] ${
                        stu.needHelp ? 'bg-amber-50/40' : ''
                      }`}
                    >
                      {/* 左側固定欄：學生姓名、舉手、總分與單生快捷鍵 */}
                      <td className="sticky left-0 z-10 w-56 min-w-52 max-w-60 border-r border-[#E7DFD1] bg-white px-4 py-3 align-middle">
                        <div className="flex flex-col gap-1.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                const firstP = orderedPages[0]?.page.id;
                                if (firstP) onJumpToStudentPage(stu.id, firstP);
                              }}
                              className="truncate text-left text-xs font-extrabold text-[#1C1917] hover:text-[#CE8461]"
                            >
                              {formatName(stu, idx)}
                            </button>
                            {meta?.hasBookmark && (
                              <Bookmark className="h-3.5 w-3.5 shrink-0 text-[#383B38]" />
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded-lg px-2 py-0.5 text-[11px] font-extrabold tabular-nums ${
                                meta && meta.totalScore !== null
                                  ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
                                  : 'bg-stone-100 text-stone-500'
                              }`}
                            >
                              {meta && meta.totalScore !== null
                                ? `${meta.totalScore}${meta.maxScore > 0 ? ` / ${meta.maxScore}` : ' 分'}`
                                : '未評分'}
                            </span>

                            {stu.needHelp && (
                              <button
                                type="button"
                                onClick={() => onClearHandForStudent(stu.id)}
                                title="點擊消除舉手"
                                className="inline-flex items-center gap-0.5 rounded-lg bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white hover:bg-amber-600"
                              >
                                <Hand className="h-3 w-3" />
                                求助
                              </button>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1 pt-0.5">
                            <button
                              type="button"
                              onClick={() => onExportStudentPdf(stu.id)}
                              title="匯出此學生已批改 PDF"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] bg-[#FAF6EE] px-2 py-0.5 text-[10px] font-bold text-[#44403C] transition hover:bg-[#EFE7DA]"
                            >
                              <Download className="h-3 w-3" />
                              PDF
                            </button>
                            <button
                              type="button"
                              onClick={() => handleCopy(stu, 'preview')}
                              title="複製純預覽唯讀查簿連結（/v/…，鎖死防誤改）"
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] bg-[#FAF6EE] px-2 py-0.5 text-[10px] font-bold text-[#383B38] transition hover:bg-[#F2F3F0]"
                            >
                              {copiedKey === `${stu.id}:preview` ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-600" />
                                  已複製
                                </>
                              ) : (
                                <>
                                  <Link2 className="h-3 w-3" />
                                  唯讀
                                </>
                              )}
                            </button>
                            {onCopyStudentWorkLink && (
                              <button
                                type="button"
                                onClick={() => handleCopy(stu, 'work')}
                                title="老師後備救援：複製此學生可書寫作答連結（/l/…），萬一學生登入不到可直接發給他續寫"
                                className="inline-flex items-center gap-1 rounded-lg border border-[#E7DFD1] bg-white px-2 py-0.5 text-[10px] font-bold text-[#9A5B13] transition hover:bg-[#FEF6E7]"
                              >
                                {copiedKey === `${stu.id}:work` ? (
                                  <>
                                    <Check className="h-3 w-3 text-emerald-600" />
                                    已複製
                                  </>
                                ) : (
                                  <>
                                    <Link2 className="h-3 w-3" />
                                    書寫連結
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* 每頁即時縮圖格仔 */}
                      {orderedPages.map(({ page }) => {
                        const pd = pageDataMap.get(`${stu.id}:${page.id}`);
                        const hasStudentWork = Boolean(
                          pd && (pd.studentStrokes.length > 0 || pd.studentTexts.length > 0),
                        );
                        const hasFeedback = Boolean(
                          pd &&
                            (pd.feedbackStrokes.length > 0 ||
                              pd.feedbackTexts.length > 0 ||
                              pd.stickers.length > 0),
                        );
                        return (
                          <td
                            key={page.id}
                            className="w-48 min-w-44 max-w-52 border-r border-[#F0E9DC] p-2.5 align-top"
                          >
                            <button
                              type="button"
                              onClick={() => onJumpToStudentPage(stu.id, page.id)}
                              className={`group block w-40 rounded-xl p-1 text-left transition hover:-translate-y-0.5 hover:shadow-md ${
                                hasFeedback
                                  ? 'bg-emerald-50/70 ring-1 ring-emerald-200'
                                  : hasStudentWork
                                    ? 'bg-[#FAF6EE] ring-1 ring-[#E7DFD1]'
                                    : 'bg-stone-50/70 ring-1 ring-stone-200/70 opacity-75 hover:opacity-100'
                              }`}
                            >
                              <LivePageThumbnail
                                page={page}
                                baseImageUrlOverride={pd?.customBaseImageUrl}
                                studentStrokes={pd?.studentStrokes}
                                feedbackStrokes={pd?.feedbackStrokes}
                                stickers={pd?.stickers}
                              />
                              <div className="mt-1 flex items-center justify-between px-1 text-[10px] font-bold">
                                <span
                                  className={
                                    hasFeedback
                                      ? 'text-emerald-700'
                                      : hasStudentWork
                                        ? 'text-[#CE8461]'
                                        : 'text-stone-400'
                                  }
                                >
                                  {hasFeedback
                                    ? '✓ 已批改'
                                    : hasStudentWork
                                      ? '● 作答中'
                                      : '尚未動筆'}
                                </span>
                                <ExternalLink className="h-3 w-3 text-stone-400 opacity-0 transition group-hover:opacity-100" />
                              </div>
                            </button>
                          </td>
                        );
                      })}
                      <td className="w-auto" aria-hidden="true" />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : mode === 'by_page' && selectedPageEntry ? (
          /* ===================== 模式 B：全班逐頁 ===================== */
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {filteredStudents.map((stu, idx) => {
              const pd = pageDataMap.get(`${stu.id}:${selectedPageEntry.page.id}`);
              const meta = studentMetaMap.get(stu.id);
              return (
                <div
                  key={stu.id}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-white p-3 shadow-2xs transition hover:shadow-md ${
                    stu.needHelp ? 'border-amber-400 ring-2 ring-amber-200' : 'border-[#E7DFD1]'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="truncate text-xs font-extrabold text-[#1C1917]">
                      {formatName(stu, idx)}
                    </span>
                    <div className="flex items-center gap-1">
                      {stu.needHelp && (
                        <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          ✋
                        </span>
                      )}
                      <span className="rounded-md bg-[#FAF6EE] px-2 py-0.5 text-[11px] font-extrabold text-[#2D6A4F] ring-1 ring-[#E7DFD1]">
                        {meta && meta.totalScore !== null
                          ? `${meta.totalScore}/${meta.maxScore}`
                          : '--'}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onJumpToStudentPage(stu.id, selectedPageEntry.page.id)}
                    className="block w-full text-left"
                  >
                    <LivePageThumbnail
                      page={selectedPageEntry.page}
                      studentStrokes={pd?.studentStrokes}
                      feedbackStrokes={pd?.feedbackStrokes}
                      stickers={pd?.stickers}
                    />
                  </button>
                  <div className="mt-2 flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-[#8C7A6B]">
                      {pd && (pd.studentStrokes.length > 0 || pd.studentTexts.length > 0)
                        ? `筆跡 ${pd.studentStrokes.length} 筆`
                        : '尚未作答'}
                    </span>
                    <button
                      type="button"
                      onClick={() => onJumpToStudentPage(stu.id, selectedPageEntry.page.id)}
                      className="rounded-lg bg-[#666B70] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#555A5F]"
                    >
                      紅筆批改 →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : mode === 'by_question' && selectedZone && selectedZonePage ? (
          /* ===================== 模式 C：全班逐題速改 ===================== */
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {filteredStudents.map((stu, idx) => {
              const pd = pageDataMap.get(`${stu.id}:${selectedZonePage.id}`);
              const meta = studentMetaMap.get(stu.id);
              const score = meta?.zoneScoreMap.get(selectedZone.id) ?? null;
              return (
                <div
                  key={stu.id}
                  className={`flex flex-col overflow-hidden rounded-2xl border bg-white p-3.5 shadow-2xs transition hover:shadow-md ${
                    stu.needHelp ? 'border-amber-400 ring-2 ring-amber-200' : 'border-[#E7DFD1]'
                  }`}
                >
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="truncate text-sm font-extrabold text-[#1C1917]">
                        {formatName(stu, idx)}
                      </span>
                      {stu.needHelp && (
                        <span className="rounded-md bg-amber-500 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                          ✋求助
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={selectedZone.maxScore > 0 ? selectedZone.maxScore * 2 : 100}
                        step={0.5}
                        value={score ?? ''}
                        placeholder="--"
                        onChange={(e) => {
                          const raw = e.target.value.trim();
                          if (raw === '') {
                            onZoneScoreChangeForStudent(stu.id, selectedZone.id, null);
                          } else {
                            const n = Number(raw);
                            if (Number.isFinite(n) && n >= 0) {
                              onZoneScoreChangeForStudent(stu.id, selectedZone.id, n);
                            }
                          }
                        }}
                        className="w-14 rounded-lg border border-[#95D5B2] bg-[#E8F5EE] px-2 py-0.5 text-center text-xs font-extrabold text-[#2D6A4F] outline-none focus:border-[#383B38]"
                      />
                      <span className="text-xs font-bold text-[#8C7A6B]">
                        / {selectedZone.maxScore}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onJumpToStudentPage(stu.id, selectedZonePage.id, selectedZone.id)
                    }
                    className="block w-full text-left"
                    title="點擊進入全頁紅筆批改"
                  >
                    <LivePageThumbnail
                      page={selectedZonePage}
                      studentStrokes={pd?.studentStrokes}
                      feedbackStrokes={pd?.feedbackStrokes}
                      stickers={pd?.stickers}
                      cropZone={selectedZone}
                    />
                  </button>

                  {/* 卡片底部一鍵給分按鈕 + 進入紅筆批改 */}
                  <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1">
                      {quickScoreOptions.map((val) => {
                        const active = score === val;
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              onZoneScoreChangeForStudent(stu.id, selectedZone.id, val)
                            }
                            className={`min-w-7 rounded-lg px-2 py-0.5 text-xs font-extrabold tabular-nums transition ${
                              active
                                ? 'bg-[#2D6A4F] text-white shadow-2xs'
                                : 'border border-[#E7DFD1] bg-[#FAF6EE] text-[#44403C] hover:border-[#383B38] hover:text-[#383B38]'
                            }`}
                          >
                            {val}
                          </button>
                        );
                      })}
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onJumpToStudentPage(stu.id, selectedZonePage.id, selectedZone.id)
                      }
                      className="rounded-lg bg-[#666B70] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#555A5F]"
                    >
                      紅筆批改 →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mx-auto mt-12 max-w-md rounded-3xl border border-dashed border-[#D6CBB8] bg-white/80 p-8 text-center">
            <p className="text-sm font-bold text-[#1C1917]">此功課尚未框選答題區</p>
            <p className="mt-1 text-xs text-[#8C7A6B]">
              請先到「備課頁」框選題目，即可啟用「全班逐題速改」視角。
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
