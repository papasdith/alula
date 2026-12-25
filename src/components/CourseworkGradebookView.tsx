import { useMemo, useState } from 'react';
import {
  ChevronDown,
  FileSpreadsheet,
  FileText,
  Hand,
  Loader2,
  RefreshCw,
  Search,
  TrendingUp,
} from 'lucide-react';
import {
  calculateStudentLessonScore,
  formatRosterLabel,
  pickPreferredStudentName,
  resolveCanonicalStudentIdentity,
  type RosterRegistry,
} from '@/core';
import type { LessonWorkspaceBundle } from '@/core/storage';
import { StudentPortfolioModal } from './StudentPortfolioModal';

export interface CourseworkGradebookViewProps {
  bundles: LessonWorkspaceBundle[];
  rosterRegistry?: RosterRegistry;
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
  rosterRegistry,
  loading,
  onRefresh,
  onExportExcel,
  onExportInspectionPdf,
  onExportInspectionDocx,
  onOpenStudentInLesson,
  onOpenLessonMatrix,
}: CourseworkGradebookViewProps) {
  const [search, setSearch] = useState('');
  const [modeFilter, setModeFilter] = useState<'all' | 'live' | 'batch'>('all');
  const [rosterFilter, setRosterFilter] = useState<string>('all');
  const [isLessonListOpen, setIsLessonListOpen] = useState(true);
  const [excludedLessonIds, setExcludedLessonIds] = useState<Set<string>>(() => new Set());
  const [portfolioStudent, setPortfolioStudent] = useState<{
    canonicalId: string;
    studentKey: string;
    studentNo: string;
    displayName: string;
  } | null>(null);

  // 統計目前清單內出現的 Roster（學年／班別），供頂部按 Roster 一鍵篩選
  const rosterOptions = useMemo(() => {
    if (!rosterRegistry) return { items: [] as Array<{ id: string; label: string; count: number }>, unassignedCount: 0 };
    const counts = new Map<string, number>();
    let unassignedCount = 0;
    for (const b of bundles) {
      const rid = rosterRegistry.lessonRosterMap[b.lesson.id];
      if (rid && rosterRegistry.rosters.some((r) => r.id === rid)) {
        counts.set(rid, (counts.get(rid) ?? 0) + 1);
      } else {
        unassignedCount += 1;
      }
    }
    const items = rosterRegistry.rosters
      .filter((r) => (counts.get(r.id) ?? 0) > 0)
      .map((r) => ({ id: r.id, label: formatRosterLabel(r), count: counts.get(r.id) ?? 0 }));
    return { items, unassignedCount };
  }, [bundles, rosterRegistry]);

  const rosterFilteredBundles = useMemo(() => {
    if (rosterFilter === 'all' || !rosterRegistry) return bundles;
    if (rosterFilter === '__unassigned__') {
      return bundles.filter((b) => {
        const rid = rosterRegistry.lessonRosterMap[b.lesson.id];
        return !rid || !rosterRegistry.rosters.some((r) => r.id === rid);
      });
    }
    return bundles.filter((b) => rosterRegistry.lessonRosterMap[b.lesson.id] === rosterFilter);
  }, [bundles, rosterFilter, rosterRegistry]);

  const liveBundles = useMemo(
    () => rosterFilteredBundles.filter((b) => b.lesson.mode !== 'batch'),
    [rosterFilteredBundles],
  );
  const batchBundles = useMemo(
    () => rosterFilteredBundles.filter((b) => b.lesson.mode === 'batch'),
    [rosterFilteredBundles],
  );

  const modeFilteredBundles = useMemo(() => {
    if (modeFilter === 'live') return liveBundles;
    if (modeFilter === 'batch') return batchBundles;
    return rosterFilteredBundles;
  }, [rosterFilteredBundles, liveBundles, batchBundles, modeFilter]);

  const activeBundles = useMemo(
    () => modeFilteredBundles.filter((b) => !excludedLessonIds.has(b.lesson.id)),
    [modeFilteredBundles, excludedLessonIds],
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
        canonicalId: string;
        studentKey: string;
        studentNo: string;
        displayName: string;
        displayLabel: string;
        rosterIds: Set<string>;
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
      const lessonRosterId = rosterRegistry?.lessonRosterMap[bundle.lesson.id] ?? null;
      for (const stu of bundle.students) {
        const identity = resolveCanonicalStudentIdentity(stu);
        let entry = studentMap.get(identity.canonicalId);
        if (!entry) {
          entry = {
            canonicalId: identity.canonicalId,
            studentKey: stu.studentKey,
            studentNo: identity.studentNo,
            displayName: identity.cleanName,
            displayLabel: identity.displayLabel,
            rosterIds: new Set<string>(),
            cells: new Map(),
          };
          studentMap.set(identity.canonicalId, entry);
        } else {
          // 合併同一 4 位學號學生時，自動補全最乾淨完整嘅中文姓名（例如一份寫「5201」，另一份寫「5201 陳一心_甲部」→ 自動顯示「5201 陳一心」）
          const bestName = pickPreferredStudentName(entry.displayName, identity.cleanName);
          entry.displayName = bestName;
          if (!entry.studentNo && identity.studentNo) {
            entry.studentNo = identity.studentNo;
          }
          entry.displayLabel = entry.studentNo
            ? bestName && bestName !== entry.studentNo
              ? `${entry.studentNo} ${bestName}`
              : entry.studentNo
            : bestName || entry.studentKey;
        }
        if (lessonRosterId) {
          entry.rosterIds.add(lessonRosterId);
        }
        const stuPd = bundle.studentPageData.filter((pd) => pd.studentDocId === stu.id);
        const hasWork = stuPd.some(
          (pd) =>
            pd.studentStrokes.length > 0 ||
            pd.studentTexts.length > 0 ||
            (pd.correctionStrokes?.length ?? 0) > 0 ||
            (pd.correctionTexts?.length ?? 0) > 0,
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
        return `${r.studentNo} ${r.displayName} ${r.displayLabel} ${r.studentKey}`
          .toLowerCase()
          .includes(q);
      })
      .sort((a, b) => a.displayLabel.localeCompare(b.displayLabel, 'zh-Hant', { numeric: true }))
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
        <div className="rounded-2xl border border-[#E6E5DF] bg-white px-4 py-3 shadow-2xs">
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-extrabold text-[#1C1917]">
                勾選納入總表與平均分之功課（已選 {activeBundles.length} / {modeFilteredBundles.length} 份）
              </span>
              <div className="inline-flex items-center rounded-xl border border-[#E6E5DF] bg-[#F4F3EF] p-0.5 text-[11px] font-bold">
                {(
                  [
                    { id: 'all', label: `全部 (${rosterFilteredBundles.length})` },
                    { id: 'live', label: `互動課堂 Live (${liveBundles.length})` },
                    { id: 'batch', label: `批次批改 Batch (${batchBundles.length})` },
                  ] as const
                ).map((tab) => {
                  const active = modeFilter === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setModeFilter(tab.id)}
                      className={`rounded-lg px-2 py-0.5 transition ${
                        active
                          ? tab.id === 'batch'
                            ? 'bg-white text-[#3E4347] shadow-2xs'
                            : 'bg-white text-[#355570] shadow-2xs'
                          : 'text-[#6E6259] hover:text-[#1C1917]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
              {rosterOptions.items.length > 0 && (
                <select
                  aria-label="按學年或班別（Roster）篩選功課"
                  value={rosterFilter}
                  onChange={(e) => setRosterFilter(e.target.value)}
                  className="rounded-xl border border-[#E6E5DF] bg-[#FAF9F6] px-2.5 py-1 text-[11px] font-bold text-[#383B38] outline-none focus:border-[#537B9C]"
                >
                  <option value="all">全部學年／班別（{bundles.length}）</option>
                  {rosterOptions.items.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.label}（{r.count}）
                    </option>
                  ))}
                  {rosterOptions.unassignedCount > 0 && (
                    <option value="__unassigned__">
                      未歸類班別（{rosterOptions.unassignedCount}）
                    </option>
                  )}
                </select>
              )}
            </div>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <button
                type="button"
                onClick={() =>
                  setExcludedLessonIds((prev) => {
                    const next = new Set(prev);
                    for (const b of modeFilteredBundles) next.delete(b.lesson.id);
                    return next;
                  })
                }
                className="text-[#4A6B57] hover:underline"
              >
                全選
              </button>
              <span className="text-[#D6CCBC]">｜</span>
              <button
                type="button"
                onClick={() =>
                  setExcludedLessonIds((prev) => {
                    const next = new Set(prev);
                    for (const b of modeFilteredBundles) next.add(b.lesson.id);
                    return next;
                  })
                }
                className="text-[#8C7A6B] hover:text-[#1C1917] hover:underline"
              >
                全不選
              </button>
              <span className="text-[#D6CCBC]">｜</span>
              <button
                type="button"
                onClick={() => setIsLessonListOpen((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[#355570] hover:underline"
              >
                <span>{isLessonListOpen ? '收合清單' : '展開清單'}</span>
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-transform ${
                    isLessonListOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
            </div>
          </div>

          {isLessonListOpen &&
            (modeFilteredBundles.length === 0 ? (
              <div className="py-2 text-xs font-semibold text-[#8C7A6B]">
                此分類暫未有功課。
              </div>
            ) : (
              <div className="max-h-56 overflow-y-auto rounded-xl border border-[#EFEFEA] bg-[#FCFBF9]">
                {(modeFilter === 'all' && liveBundles.length > 0 && batchBundles.length > 0
                  ? [
                      { key: 'live', title: '互動課堂（Live）', items: liveBundles },
                      { key: 'batch', title: '批次批改（Batch）', items: batchBundles },
                    ]
                  : [{ key: modeFilter, title: '', items: modeFilteredBundles }]
                ).map((group) => (
                  <div key={group.key}>
                    {group.title && (
                      <div className="sticky top-0 z-10 border-b border-[#EFEFEA] bg-[#F4F3EF]/95 px-3 py-1 text-[10px] font-extrabold tracking-wide text-[#5C605C] backdrop-blur-xs">
                        {group.title}（{group.items.length}）
                      </div>
                    )}
                    <div className="divide-y divide-[#F0EFEA]">
                      {group.items.map((b) => {
                        const checked = !excludedLessonIds.has(b.lesson.id);
                        const isBatch = b.lesson.mode === 'batch';
                        const assignedRosterId = rosterRegistry?.lessonRosterMap[b.lesson.id];
                        const assignedRoster = assignedRosterId
                          ? rosterRegistry?.rosters.find((r) => r.id === assignedRosterId) ?? null
                          : null;
                        return (
                          <label
                            key={b.lesson.id}
                            className={`flex cursor-pointer items-center justify-between gap-3 px-3 py-1.5 text-xs transition ${
                              checked
                                ? 'bg-white text-[#1C1917] hover:bg-[#F8FAFC]'
                                : 'bg-transparent text-[#8C7A6B] opacity-70 hover:bg-white/70 hover:opacity-100'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleLessonIncluded(b.lesson.id)}
                                className={`h-3.5 w-3.5 shrink-0 ${
                                  isBatch ? 'accent-[#6C7278]' : 'accent-[#537B9C]'
                                }`}
                              />
                              <span
                                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black uppercase ${
                                  isBatch
                                    ? 'bg-[#E3E7EA] text-[#4E5459]'
                                    : 'bg-[#E1ECF4] text-[#355570]'
                                }`}
                              >
                                {isBatch ? 'Batch' : 'Live'}
                              </span>
                              <span className="truncate font-bold">{b.lesson.title}</span>
                            </div>
                            <div className="flex shrink-0 items-center gap-3 text-[11px] font-semibold text-[#8C7A6B]">
                              <div className="hidden w-36 justify-end sm:flex">
                                {assignedRoster ? (
                                  <span className="inline-flex max-w-full items-center gap-1 truncate rounded-full border border-[#E6E5DF] bg-[#F8F6F1] px-2 py-0.5 text-[10px] font-bold text-[#5C605C]">
                                    <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#CE8461]" />
                                    <span className="truncate">{formatRosterLabel(assignedRoster)}</span>
                                  </span>
                                ) : (
                                  <span className="text-[10px] text-[#C5BEB2]">—</span>
                                )}
                              </div>
                              <div className="flex w-28 items-center justify-end gap-1.5">
                                <span className="font-mono text-[10px]">{b.lesson.workCode}</span>
                                <span className="hidden sm:inline">
                                  · {b.students.length} 人
                                </span>
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ))}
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
                <tr key={row.canonicalId} className="transition hover:bg-[#FCF9F2]">
                  <td className="sticky left-0 z-10 border-r border-[#E7DFD1] bg-white px-4 py-2.5 text-xs font-extrabold text-[#1C1917]">
                    <button
                      type="button"
                      onClick={() =>
                        setPortfolioStudent({
                          canonicalId: row.canonicalId,
                          studentKey: row.studentKey,
                          studentNo: row.studentNo,
                          displayName: row.displayName,
                        })
                      }
                      title="點擊開啟此學生的「全學期成長檔案」（成績走勢、錯別字牆、書籤、語音評語與歷次卷面）"
                      className="group flex items-center gap-1.5 text-left transition hover:text-[#537B9C]"
                    >
                      <span>{row.displayLabel}</span>
                      <TrendingUp className="h-3.5 w-3.5 shrink-0 text-[#537B9C] opacity-45 transition group-hover:opacity-100" />
                    </button>
                    <div className="text-[10px] font-semibold text-[#8C7A6B]">
                      已入座 {row.submitted} / {lessonColumns.length} 份
                    </div>
                  </td>
                  {lessonColumns.map(({ bundle }) => {
                    const cell = row.cells.get(bundle.lesson.id);
                    if (!cell) {
                      const colRosterId = rosterRegistry?.lessonRosterMap[bundle.lesson.id];
                      const isDifferentRoster =
                        Boolean(colRosterId) &&
                        row.rosterIds.size > 0 &&
                        !row.rosterIds.has(colRosterId!);
                      return (
                        <td
                          key={bundle.lesson.id}
                          title={isDifferentRoster ? '此功課屬於其他班別／學年' : '尚未入座或繳交'}
                          className="border-r border-[#F0E9DC] px-3 py-2.5 text-center text-[11px] font-semibold text-stone-300"
                        >
                          {isDifferentRoster ? '—' : '未交'}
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
          canonicalId={portfolioStudent.canonicalId}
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
