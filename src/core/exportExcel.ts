import { buildClassScoreReport } from './classReport';
import { calculateStudentLessonScore } from './scoreCalculator';
import { buildStudentPreviewPath } from './studentRoute';
import type { LessonWorkspaceBundle } from './storage/lessonRepo';

function safeSheetName(raw: string, fallback: string): string {
  const cleaned = raw.replace(/[\\/?*[\]:]/g, '').trim();
  return (cleaned || fallback).slice(0, 28);
}

/**
 * 匯出單份功課多工作表 Excel（.xlsx）成績分析表：
 * - 工作表 1「全班成績總覽」：總分、得分率、各文件小計、書籤統計 ＋ 每位學生可點擊之「純預覽唯讀查簿連結（/v/...）」
 * - 工作表 2+「各文件題目明細」：每題（Q1、Q2…）逐題得分
 */
async function buildLessonWorkbook(
  bundle: LessonWorkspaceBundle,
  origin: string,
) {
  const XLSX = await import('xlsx');
  const report = buildClassScoreReport({
    students: bundle.students,
    documents: bundle.documents,
    pages: bundle.pages,
    zones: bundle.zones,
    scoreRecords: bundle.scoreRecords,
    pageDataList: bundle.studentPageData,
  });

  const wb = XLSX.utils.book_new();

  // Sheet 1: 全班成績總覽
  const overviewHeaders = [
    '學號',
    '姓名',
    '總分',
    '滿分',
    '得分率',
    ...report.documents.map((d) => `${d.title}得分`),
    ...report.allBookmarkTagLabels.map((t) => `書籤：${t}`),
    '唯讀查簿連結（點擊檢視）',
  ];

  const overviewRows: Array<Array<string | number>> = [overviewHeaders];
  const linkColIdx = overviewHeaders.length - 1;

  for (const row of report.studentRows) {
    const pct =
      row.totalScore !== null && row.maxScore > 0
        ? `${Math.round((row.totalScore / row.maxScore) * 100)}%`
        : '';
    const previewUrl = `${origin}${buildStudentPreviewPath(
      bundle.lesson.workCode,
      row.student.studentKey,
    )}`;
    overviewRows.push([
      row.student.studentNo ?? '',
      row.student.displayName,
      row.totalScore ?? '',
      row.maxScore || '',
      pct,
      ...row.documentSummaries.map((ds) => ds.earnedScore ?? ''),
      ...report.allBookmarkTagLabels.map((t) => row.totalBookmarkTagCounts[t] ?? 0),
      previewUrl,
    ]);
  }

  // 底部平均分統計列
  overviewRows.push([]);
  overviewRows.push([
    '全班統計',
    `共 ${report.totalStudents} 人（已評分 ${report.scoredStudentCount} 人）`,
    report.averageScore ?? '',
    report.lessonMaxScore || '',
    report.averageScore !== null && report.lessonMaxScore > 0
      ? `${Math.round((report.averageScore / report.lessonMaxScore) * 100)}%`
      : '',
  ]);

  const wsOverview = XLSX.utils.aoa_to_sheet(overviewRows);
  // 將唯讀查簿連結欄設為 Excel 原生可點擊超連結
  for (let r = 1; r <= report.studentRows.length; r++) {
    const cellRef = XLSX.utils.encode_cell({ r, c: linkColIdx });
    const cell = wsOverview[cellRef];
    if (cell && typeof cell.v === 'string' && cell.v.startsWith('http')) {
      cell.l = { Target: cell.v, Tooltip: '點擊開啟純預覽唯讀卷面（查簿用）' };
    }
  }
  wsOverview['!cols'] = [
    { wch: 8 },
    { wch: 14 },
    { wch: 9 },
    { wch: 9 },
    { wch: 10 },
    ...report.documents.map(() => ({ wch: 14 })),
    ...report.allBookmarkTagLabels.map(() => ({ wch: 11 })),
    { wch: 46 },
  ];
  XLSX.utils.book_append_sheet(wb, wsOverview, '全班成績總覽');

  // Sheet 2+: 每份文件逐題明細
  for (let di = 0; di < report.documents.length; di++) {
    const doc = report.documents[di];
    const docPages = bundle.pages
      .filter((p) => p.documentId === doc.id)
      .sort((a, b) => a.sortOrder - b.sortOrder);
    const pageOrder = new Map(docPages.map((p, idx) => [p.id, idx]));
    const docZones = bundle.zones
      .filter((z) => pageOrder.has(z.pageId))
      .sort((a, b) => {
        if (a.sortOrder !== b.sortOrder) return a.sortOrder - b.sortOrder;
        return (pageOrder.get(a.pageId) ?? 999) - (pageOrder.get(b.pageId) ?? 999);
      });

    if (docZones.length === 0) continue;

    const header = [
      '學號',
      '姓名',
      ...docZones.map((z) => `${z.label} (/${z.maxScore})`),
      '文件總分',
    ];
    const rows: Array<Array<string | number>> = [header];

    for (const stuRow of report.studentRows) {
      const ds = stuRow.documentSummaries.find((d) => d.document.id === doc.id);
      const zMap = new Map((ds?.zoneScores ?? []).map((zs) => [zs.zone.id, zs.score]));
      rows.push([
        stuRow.student.studentNo ?? '',
        stuRow.student.displayName,
        ...docZones.map((z) => zMap.get(z.id) ?? ''),
        ds?.earnedScore ?? '',
      ]);
    }

    const wsDoc = XLSX.utils.aoa_to_sheet(rows);
    wsDoc['!cols'] = [
      { wch: 8 },
      { wch: 14 },
      ...docZones.map(() => ({ wch: 12 })),
      { wch: 11 },
    ];
    XLSX.utils.book_append_sheet(wb, wsDoc, safeSheetName(doc.title, `文件${di + 1}`));
  }

  return { XLSX, wb };
}

export async function exportLessonExcelReport(
  bundle: LessonWorkspaceBundle,
  origin: string,
): Promise<void> {
  const { XLSX, wb } = await buildLessonWorkbook(bundle, origin);
  const fileName = `${bundle.lesson.title}_${bundle.lesson.workCode}_成績分析表.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/**
 * 將多份已勾選功課各自產出獨立多工作表 Excel（含每題分數與唯讀連結），打包成單一 ZIP 下載
 */
export async function exportLessonsExcelZip(
  bundles: readonly LessonWorkspaceBundle[],
  origin: string,
): Promise<void> {
  const [{ default: JSZip }] = await Promise.all([import('jszip')]);
  const zip = new JSZip();

  for (const bundle of bundles) {
    const { XLSX, wb } = await buildLessonWorkbook(bundle, origin);
    const arrayBuf = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const safeTitle = bundle.lesson.title.replace(/[\\/:*?"<>|]/g, '_');
    zip.file(`${safeTitle}_${bundle.lesson.workCode}_成績表.xlsx`, arrayBuf);
  }

  const blob = await zip.generateAsync({ type: 'blob' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Alula_功課成績表打包_${bundles.length}份.zip`;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

/**
 * 匯出跨功課全學期成績總表（Coursework Gradebook .xlsx）：
 * - 工作表 1「跨功課成績總表」：每位學生 × 所有功課得分、完成份數、平均得分率
 * - 工作表 2「查簿唯讀連結清單」：每位學生對應每份功課的可點擊 `/v/` 查簿連結
 */
export async function exportCrossLessonGradebookExcel(
  bundles: readonly LessonWorkspaceBundle[],
  origin: string,
): Promise<void> {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  // 收集全部出現過的學生鍵
  const studentIndex = new Map<
    string,
    { studentKey: string; studentNo: string; displayName: string }
  >();
  for (const b of bundles) {
    for (const stu of b.students) {
      if (!studentIndex.has(stu.studentKey)) {
        studentIndex.set(stu.studentKey, {
          studentKey: stu.studentKey,
          studentNo: stu.studentNo ?? '',
          displayName: stu.displayName,
        });
      }
    }
  }
  const allStudents = Array.from(studentIndex.values()).sort((a, b) =>
    a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }),
  );

  const lessonMeta = bundles.map((b) => ({
    bundle: b,
    maxScore: b.zones.reduce((acc, z) => acc + z.maxScore, 0),
  }));

  const gradeHeaders = [
    '學號',
    '姓名',
    ...lessonMeta.map(
      ({ bundle, maxScore }) =>
        `${bundle.lesson.title}${maxScore > 0 ? ` (/${maxScore})` : ''}`,
    ),
    '已交份數',
    '平均得分率',
  ];
  const gradeRows: Array<Array<string | number>> = [gradeHeaders];

  const linkRows: Array<Array<string | number>> = [
    ['學號', '姓名', '功課名稱', 'Work Code', '得分', '唯讀查簿連結（點擊檢視）'],
  ];

  for (const stuInfo of allStudents) {
    let submittedCount = 0;
    let ratioSum = 0;
    let ratioCount = 0;
    const perLessonVals: Array<string | number> = [];

    for (const { bundle, maxScore } of lessonMeta) {
      const stu = bundle.students.find((s) => s.studentKey === stuInfo.studentKey);
      if (!stu) {
        perLessonVals.push('未交');
        continue;
      }
      submittedCount += 1;
      const summary = calculateStudentLessonScore({
        student: stu,
        documents: bundle.documents,
        pages: bundle.pages,
        zones: bundle.zones,
        pageDataList: bundle.studentPageData.filter((pd) => pd.studentDocId === stu.id),
        scoreRecords: bundle.scoreRecords.filter((r) => r.studentDocId === stu.id),
      });
      if (summary.totalScore !== null) {
        perLessonVals.push(summary.totalScore);
        if (maxScore > 0) {
          ratioSum += Math.min(1, summary.totalScore / maxScore);
          ratioCount += 1;
        }
      } else {
        perLessonVals.push('已交(未評)');
      }

      const previewUrl = `${origin}${buildStudentPreviewPath(
        bundle.lesson.workCode,
        stu.studentKey,
      )}`;
      linkRows.push([
        stuInfo.studentNo,
        stuInfo.displayName,
        bundle.lesson.title,
        bundle.lesson.workCode,
        summary.totalScore !== null
          ? `${summary.totalScore}${maxScore > 0 ? ` / ${maxScore}` : ''}`
          : '未評分',
        previewUrl,
      ]);
    }

    gradeRows.push([
      stuInfo.studentNo,
      stuInfo.displayName,
      ...perLessonVals,
      `${submittedCount}/${bundles.length}`,
      ratioCount > 0 ? `${Math.round((ratioSum / ratioCount) * 100)}%` : '',
    ]);
  }

  const wsGrade = XLSX.utils.aoa_to_sheet(gradeRows);
  wsGrade['!cols'] = [
    { wch: 8 },
    { wch: 14 },
    ...lessonMeta.map(() => ({ wch: 18 })),
    { wch: 10 },
    { wch: 11 },
  ];
  XLSX.utils.book_append_sheet(wb, wsGrade, '跨功課成績總表');

  const wsLinks = XLSX.utils.aoa_to_sheet(linkRows);
  for (let r = 1; r < linkRows.length; r++) {
    const ref = XLSX.utils.encode_cell({ r, c: 5 });
    const cell = wsLinks[ref];
    if (cell && typeof cell.v === 'string' && cell.v.startsWith('http')) {
      cell.l = { Target: cell.v, Tooltip: '點擊開啟純預覽唯讀卷面（查簿用）' };
    }
  }
  wsLinks['!cols'] = [
    { wch: 8 },
    { wch: 14 },
    { wch: 24 },
    { wch: 12 },
    { wch: 12 },
    { wch: 48 },
  ];
  XLSX.utils.book_append_sheet(wb, wsLinks, '查簿唯讀連結清單');

  XLSX.writeFile(wb, `Alula_全班跨功課成績與查簿總表.xlsx`);
}
