import { useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  FileText,
  Hand,
  Loader2,
  RefreshCw,
  Search,
  TrendingUp,
} from 'lucide-react';
import { calculateStudentLessonScore, stripEmailFromName } from '@/core';
import type { LessonWorkspaceBundle } from '@/core/storage';
import { StudentPortfolioModal } from './StudentPortfolioModal';

export interface CourseworkGradebookViewProps {
  bundles: LessonWorkspaceBundle[];
  loading: boolean;
  onRefresh: () => void;
  onExportExcel: (selectedBundles: LessonWorkspaceBundle[]) => void;
  onExportInspectionPdf?: (selectedBundles: LessonWorkspaceBundle[]) => void;
  onExportInspectionDocx?: (selectedBundles: LessonWorkspaceBundle[]) => void;
  onOpenStudentInLesson: (bundle: LessonWorkspaceBundle, studentId: string) => void;
  onOpenLessonMatrix: (bundle: LessonWorkspaceBundle) => void;
}

/**
 * 跨功課全學期成績總表（Coursework Gradebook）：
 * - 縱軸：全班學生；橫軸：所有功課（Coursework）
 * - 一眼望晒邊位學生欠交邊份功課、各份得分、舉手求助及平均分；撳任何一格即跳入該份功課批改
 */
export function CourseworkGradebookView({
  bundles,
  loading,
  onRefresh,
  onExportExcel,
  onExportInspectionPdf,
  onExportInspectionDocx,
  onOpenStudentInLesson,
  onOpenLessonMatrix,
}: CourseworkGradebookViewProps) {
  const [search, setSearch] = useState('');
  const [excludedLessonIds, setExcludedLessonIds] = useState<Set<string>>(() => new Set());
  const [portfolioStudent, setPortfolioStudent] = useState<{
    studentKey: string;
    studentNo: string;
    displayName: string;
  } | null>(null);

  const activeBundles = useMemo(
    () => bundles.filter((b) => !excludedLessonIds.has(b.lesson.id)),
    [bundles, excludedLessonIds],
  );

  const toggleLessonIncluded = (lessonId: string) => {
    setExcludedLessonIds((prev) => {
      const next = new Set(prev);
      if (next.has(lessonId)) next.delete(lessonId);
      else next.add(lessonId);
      return next;
    });
  };

  const { lessonColumns, studentRows } = useMemo(() => {
    const cols = activeBundles.map((bundle) => {
      const maxScore = bundle.zones.reduce((acc, z) => acc + z.maxScore, 0);
      return { bundle, maxScore };
    });

    const studentMap = new Map<
      string,
      {
        studentKey: string;
        studentNo: string;
        displayName: string;
        cells: Map<
          string,
          {
            studentId: string;
            score: number | null;
            maxScore: number;
            needHelp: boolean;
            hasWork: boolean;
          }
        >;
      }
    >();

    for (const { bundle, maxScore } of cols) {
      for (const stu of bundle.students) {
        let entry = studentMap.get(stu.studentKey);
        if (!entry) {
          entry = {
            studentKey: stu.studentKey,
            studentNo: stu.studentNo ?? '',
            displayName: stu.displayName,
            cells: new Map(),
          };
          studentMap.set(stu.studentKey, entry);
        }
        const stuPd = bundle.studentPageData.filter((pd) => pd.studentDocId === stu.id);
        const hasWork = stuPd.some(
          (pd) => pd.studentStrokes.length > 0 || pd.studentTexts.length > 0,
        );
        const summary = calculateStudentLessonScore({
          student: stu,
          documents: bundle.documents,
          pages: bundle.pages,
          zones: bundle.zones,
          pageDataList: stuPd,
          scoreRecords: bundle.scoreRecords.filter((r) => r.studentDocId === stu.id),
        });
        entry.cells.set(bundle.lesson.id, {
          studentId: stu.id,
          score: summary.totalScore,
          maxScore,
          needHelp: stu.needHelp,
          hasWork,
        });
      }
    }

    const q = search.trim().toLowerCase();
    const rows = Array.from(studentMap.values())
      .filter((r) => {
        if (!q) return true;
        return `${r.studentNo} ${r.displayName} ${r.studentKey}`.toLowerCase().includes(q);
      })
      .sort((a, b) => a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }))
      .map((r) => {
        let submitted = 0;
        let ratioSum = 0;
        let ratioCount = 0;
        for (const { bundle } of cols) {
          const cell = r.cells.get(bundle.lesson.id);
          if (cell) {
            submitted += 1;
            if (cell.score !== null && cell.maxScore > 0) {
              ratioSum += Math.min(1, cell.score / cell.maxScore);
              ratioCount += 1;
            }
          }
        }
        return {
          ...r,
          submitted,
          avgPct: ratioCount > 0 ? Math.round((ratioSum / ratioCount) * 100) : null,
        };
      });

    return { lessonColumns: cols, studentRows: rows };
  }, [activeBundles, search]);

  return (
    <div className="space-y-4">
      {/* 頂部操作列 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8C7A6B]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜尋學生姓名或學號…"
            className="w-full rounded-xl border border-[#E7DFD1] bg-white py-2 pr-3 pl-9 text-xs font-medium text-[#1C1917] outline-none focus:border-[#CE8461]"
          />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#E6E5DF] bg-white px-3 py-2 text-xs font-bold text-[#4E524E] transition hover:bg-[#F3F2EE] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            重新整理
          </button>
          {onExportInspectionPdf && (
            <button
              type="button"
              onClick={() => onExportInspectionPdf(activeBundles)}
              disabled={activeBundles.length === 0 || studentRows.length === 0}
              title="匯出查簿用唯讀連結清單（PDF，含可點擊超連結）"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7DFD1] bg-white px-3 py-2 text-xs font-bold text-[#1C1917] transition hover:bg-[#FAF6EE] disabled:opacity-40"
            >
              <FileText className="h-3.5 w-3.5 text-[#B55647]" />
              查簿 PDF
            </button>
          )}
          {onExportInspectionDocx && (
            <button
              type="button"
              onClick={() => onExportInspectionDocx(activeBundles)}
              disabled={activeBundles.length === 0 || studentRows.length === 0}
              title="匯出查簿用唯讀連結清單（Word .docx，含可點擊超連結）"
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#E7DFD1] bg-white px-3 py-2 text-xs font-bold text-[#1C1917] transition hover:bg-[#FAF6EE] disabled:opacity-40"
            >
              <FileText className="h-3.5 w-3.5 text-[#383B38]" />
              查簿 Word
            </button>
          )}
          <button
            type="button"
            onClick={() => onExportExcel(activeBundles)}
            disabled={activeBundles.length === 0 || studentRows.length === 0}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#6E8F7B] px-3.5 py-2 text-xs font-bold text-white shadow-2xs transition hover:bg-[#5B7A67] disabled:opacity-40"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            匯出已選功課 Excel（{activeBundles.length} 份）
          </button>
        </div>
      </div>

      {/* 功課勾選列：自由勾選要納入統計、平均分與匯出的課業 */}
      {bundles.length > 0 && (
        <div className="rounded-2xl border border-[#E7DFD1] bg-[#FAF6EE]/80 px-3.5 py-2.5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-[#1C1917]">
              勾選納入總表與平均分之功課（已選 {activeBundles.length} / {bundles.length} 份）
            </span>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setExcludedLessonIds(new Set())}
                className="text-[#4A6B57] hover:underline"
              >
                全選
              </button>
              <span className="text-[#D6CCBC]">｜</span>
              <button
                type="button"
                onClick={() => setExcludedLessonIds(new Set(bundles.map((b) => b.lesson.id)))}
                className="text-[#8C7A6B] hover:text-[#1C1917] hover:underline"
              >
                全不選
              </button>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {bundles.map((b) => {
              const checked = !excludedLessonIds.has(b.lesson.id);
              return (
                <label
                  key={b.lesson.id}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl border px-2.5 py-1 text-xs font-bold transition ${
                    checked
                      ? 'border-[#6C7278]/30 bg-white text-[#1C1917] shadow-2xs'
                      : 'border-[#E7DFD1] bg-transparent text-[#8C7A6B] opacity-70 hover:bg-white/60'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleLessonIncluded(b.lesson.id)}
                    className="h-3.5 w-3.5 accent-[#1C1917]"
                  />
                  <span className="max-w-44 truncate">{b.lesson.title}</span>
                  <span className="font-mono text-[10px] text-[#8C7A6B]">{b.lesson.workCode}</span>
                </label>
              );
            })}
          </div>
        </div>
      )}

      {loading && bundles.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-3xl border border-[#E7DFD1] bg-white py-16 text-[#6E6259]">
          <Loader2 className="mb-2.5 h-6 w-6 animate-spin text-[#1C1917]" />
          <p className="text-xs font-bold">正在彙整全部功課與學生成績…</p>
        </div>
      ) : studentRows.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-[#D6CBB8] bg-white/80 p-12 text-center">
          <p className="text-sm font-bold text-[#1C1917]">暫時未有學生作答紀錄</p>
          <p className="mt-1 text-xs text-[#8C7A6B]">
            學生掃碼或輸入 Work Code 入座後，此處會自動彙整全班跨功課成績總表。
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[#E7DFD1] bg-white shadow-2xs">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="border-b border-[#E7DFD1] bg-[#FAF6EE]">
                <th className="sticky left-0 z-20 min-w-44 border-r border-[#E7DFD1] bg-[#FAF6EE] px-4 py-3 text-xs font-extrabold text-[#1C1917]">
                  學生名單（{studentRows.length} 位）
                </th>
                {lessonColumns.map(({ bundle, maxScore }) => (
                  <th
                    key={bundle.lesson.id}
                    className="min-w-36 border-r border-[#F0E9DC] px-3 py-2.5 text-center"
                  >
                    <button
                      type="button"
                      onClick={() => onOpenLessonMatrix(bundle)}
                      className="block w-full text-center transition hover:text-[#CE8461]"
                      title="點擊開啟此功課「全班總覽矩陣」"
                    >
                      <div className="truncate text-xs font-extrabold text-[#1C1917]">
                        {bundle.lesson.title}
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] font-bold text-[#8C7A6B]">
                        {bundle.lesson.workCode}
                        {maxScore > 0 ? ` · 滿分 ${maxScore}` : ''}
                      </div>
                    </button>
                  </th>
                ))}
                <th className="min-w-24 px-3 py-3 text-center text-xs font-extrabold text-[#1C1917]">
                  平均得分率
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0E9DC]">
              {studentRows.map((row) => (
                <tr key={row.studentKey} className="transition hover:bg-[#FCF9F2]">
                  <td className="sticky left-0 z-10 border-r border-[#E7DFD1] bg-white px-4 py-2.5 text-xs font-extrabold text-[#1C1917]">
                    <button
                      type="button"
                      onClick={() =>
                        setPortfolioStudent({
                          studentKey: row.studentKey,
                          studentNo: row.studentNo,
                          displayName: row.displayName,
                        })
                      }
                      title="點擊開啟此學生的「全學期成長檔案」（成績走勢、書籤、語音評語與歷次卷面）"
                      className="group flex items-center gap-1.5 text-left transition hover:text-[#537B9C]"
                    >
                      <span>{stripEmailFromName(row.studentKey)}</span>
                      <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#537B9C] opacity-45 transition group-hover:opacity-100" />
                    </button>
                    <div className="text-[10px] font-semibold text-[#8C7A6B]">
                      已入座 {row.submitted} / {lessonColumns.length} 份
                    </div>
                  </td>
                  {lessonColumns.map(({ bundle }) => {
                    const cell = row.cells.get(bundle.lesson.id);
                    if (!cell) {
                      return (
                        <td
                          key={bundle.lesson.id}
                          className="border-r border-[#F0E9DC] px-3 py-2.5 text-center text-[11px] font-semibold text-stone-300"
                        >
                          未交
                        </td>
                      );
                    }
                    const ratio =
                      cell.score !== null && cell.maxScore > 0
                        ? cell.score / cell.maxScore
                        : null;
                    const badgeClass = cell.needHelp
                      ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'
                      : cell.score === null
                        ? cell.hasWork
                          ? 'bg-[#FAF6EE] text-[#6E6259] ring-1 ring-[#E7DFD1]'
                          : 'bg-stone-100 text-stone-500'
                        : ratio !== null && ratio >= 0.7
                          ? 'bg-[#EDF3EF] text-[#4A6B57] ring-1 ring-[#CFDCD4]'
                          : cell.score > 0
                            ? 'bg-orange-50 text-orange-700 ring-1 ring-orange-200'
                            : 'bg-rose-50 text-rose-700 ring-1 ring-rose-200';

                    return (
                      <td
                        key={bundle.lesson.id}
                        className="border-r border-[#F0E9DC] px-2.5 py-2 text-center"
                      >
                        <button
                          type="button"
                          onClick={() => onOpenStudentInLesson(bundle, cell.studentId)}
                          title="點擊跳入此學生該份功課批改"
                          className={`inline-flex items-center justify-center gap-1 rounded-xl px-2.5 py-1 text-xs font-extrabold tabular-nums transition hover:scale-105 ${badgeClass}`}
                        >
                          {cell.needHelp && <Hand className="h-3 w-3" />}
                          {cell.score !== null
                            ? `${cell.score}${cell.maxScore > 0 ? ` / ${cell.maxScore}` : ' 分'}`
                            : cell.hasWork
                              ? '待批改'
                              : '已入座'}
                        </button>
                      </td>
                    );
                  })}
                  <td className="px-3 py-2.5 text-center text-xs font-black tabular-nums text-[#1C1917]">
                    {row.avgPct !== null ? `${row.avgPct}%` : '--'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {portfolioStudent && (
        <StudentPortfolioModal
          studentKey={portfolioStudent.studentKey}
          studentNo={portfolioStudent.studentNo}
          displayName={portfolioStudent.displayName}
          bundles={activeBundles}
          onClose={() => setPortfolioStudent(null)}
          onOpenStudentInLesson={onOpenStudentInLesson}
        />
      )}
    </div>
  );
}
