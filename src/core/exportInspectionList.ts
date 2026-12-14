import { calculateStudentLessonScore } from './scoreCalculator';
import { buildStudentPreviewPath } from './studentRoute';
import type { LessonWorkspaceBundle } from './storage/lessonRepo';

export interface InspectionLessonCol {
  lessonId: string;
  title: string;
  workCode: string;
  maxScore: number;
}

export interface InspectionStudentCell {
  scoreText: string;
  previewUrl: string;
  hasWork: boolean;
}

export interface InspectionStudentRow {
  studentKey: string;
  studentNo: string;
  displayName: string;
  cells: Map<string, InspectionStudentCell>;
  avgPct: number | null;
}

export interface InspectionListData {
  reportTitle: string;
  subtitle: string;
  generatedAtText: string;
  lessons: InspectionLessonCol[];
  rows: InspectionStudentRow[];
}

function sanitizeFileName(raw: string, fallback: string): string {
  return raw.replace(/[\\/:*?"<>|]/g, '_').trim() || fallback;
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function formatNowDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

/**
 * 彙整單份功課或多份跨功課之查簿清單資料（所有連結一律使用純預覽唯讀 `/v/` 連結）
 */
export function buildInspectionListData(
  bundles: readonly LessonWorkspaceBundle[],
  origin: string,
  customTitle?: string,
): InspectionListData {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const lessons: InspectionLessonCol[] = bundles.map((b) => ({
    lessonId: b.lesson.id,
    title: b.lesson.title,
    workCode: b.lesson.workCode,
    maxScore: b.zones.reduce((acc, z) => acc + z.maxScore, 0),
  }));

  const rowMap = new Map<
    string,
    {
      studentKey: string;
      studentNo: string;
      displayName: string;
      cells: Map<string, InspectionStudentCell>;
      ratioSum: number;
      ratioCount: number;
    }
  >();

  for (let i = 0; i < bundles.length; i++) {
    const bundle = bundles[i];
    const maxScore = lessons[i].maxScore;
    for (const stu of bundle.students) {
      let row = rowMap.get(stu.studentKey);
      if (!row) {
        row = {
          studentKey: stu.studentKey,
          studentNo: stu.studentNo ?? '',
          displayName: stu.displayName,
          cells: new Map(),
          ratioSum: 0,
          ratioCount: 0,
        };
        rowMap.set(stu.studentKey, row);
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

      const scoreText =
        summary.totalScore !== null
          ? maxScore > 0
            ? `${summary.totalScore} / ${maxScore}`
            : `${summary.totalScore} 分`
          : hasWork
            ? '待批改'
            : '未動筆';

      if (summary.totalScore !== null && maxScore > 0) {
        row.ratioSum += Math.min(1, summary.totalScore / maxScore);
        row.ratioCount += 1;
      }

      const previewUrl = `${cleanOrigin}${buildStudentPreviewPath(
        bundle.lesson.workCode,
        stu.studentKey,
      )}`;
      row.cells.set(bundle.lesson.id, { scoreText, previewUrl, hasWork });
    }
  }

  const rows: InspectionStudentRow[] = Array.from(rowMap.values())
    .sort((a, b) => a.studentKey.localeCompare(b.studentKey, 'zh-Hant', { numeric: true }))
    .map((r) => ({
      studentKey: r.studentKey,
      studentNo: r.studentNo,
      displayName: r.displayName,
      cells: r.cells,
      avgPct: r.ratioCount > 0 ? Math.round((r.ratioSum / r.ratioCount) * 100) : null,
    }));

  const reportTitle =
    customTitle ||
    (bundles.length === 1
      ? `${bundles[0].lesson.title} — 查簿唯讀連結清單`
      : `Alula 跨功課查簿唯讀連結清單（共 ${bundles.length} 份功課）`);

  const subtitle =
    bundles.length === 1
      ? `Work Code：${bundles[0].lesson.workCode}  ｜  學生人數：${rows.length} 位  ｜  所有連結均為純預覽唯讀（不可誤改）`
      : `涵蓋功課：${lessons.map((l) => l.title).join('、')}  ｜  學生人數：${rows.length} 位`;

  return {
    reportTitle,
    subtitle,
    generatedAtText: formatNowDate(),
    lessons,
    rows,
  };
}

// ---------------------------------------------------------------------------
// 1. Word (.docx) 匯出：原生 OpenXML + 真正可點擊外部超連結（Word / Google Docs / Pages 通用）
// ---------------------------------------------------------------------------

export async function exportInspectionListDocx(
  bundles: readonly LessonWorkspaceBundle[],
  origin: string,
  customTitle?: string,
): Promise<void> {
  if (bundles.length === 0) throw new Error('請先選擇至少一份功課。');
  const data = buildInspectionListData(bundles, origin, customTitle);
  if (data.rows.length === 0) throw new Error('目前未有學生資料可匯出。');

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();

  const rels: { id: string; url: string }[] = [];
  let relSeq = 10;
  const registerHyperlink = (url: string): string => {
    const id = `rId${relSeq++}`;
    rels.push({ id, url });
    return id;
  };

  const isSingle = data.lessons.length === 1;
  const headerCells = isSingle
    ? ['學號', '學生姓名', '得分', '唯讀查簿連結（點擊開啟）']
    : ['學號', '學生姓名', ...data.lessons.map((l) => `${l.title}（${l.workCode}）`), '平均'];

  const renderCell = (contentXml: string, opts?: { shading?: string; widthDxa?: number }) => {
    const shd = opts?.shading
      ? `<w:shd w:val="clear" w:color="auto" w:fill="${opts.shading}"/>`
      : '';
    const tcW = opts?.widthDxa ? `<w:tcW w:w="${opts.widthDxa}" w:type="dxa"/>` : '';
    return `<w:tc><w:tcPr>${tcW}${shd}<w:tcMar><w:top w:w="90" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar></w:tcPr>${contentXml}</w:tc>`;
  };

  const renderTextP = (text: string, opts?: { bold?: boolean; color?: string; sizeHalfPt?: number }) => {
    const rPr = [
      '<w:rFonts w:ascii="PingFang HK" w:hAnsi="PingFang HK" w:eastAsia="PingFang HK"/>',
      opts?.bold ? '<w:b/>' : '',
      opts?.color ? `<w:color w:val="${opts.color}"/>` : '',
      opts?.sizeHalfPt ? `<w:sz w:val="${opts.sizeHalfPt}"/><w:szCs w:val="${opts.sizeHalfPt}"/>` : '<w:sz w:val="20"/><w:szCs w:val="20"/>',
    ].join('');
    return `<w:p><w:r><w:rPr>${rPr}</w:rPr><w:t xml:space="preserve">${escapeXml(text)}</w:t></w:r></w:p>`;
  };

  const renderLinkP = (label: string, url: string, prefix?: string) => {
    const rId = registerHyperlink(url);
    const prefixRun = prefix
      ? `<w:r><w:rPr><w:rFonts w:ascii="PingFang HK" w:hAnsi="PingFang HK" w:eastAsia="PingFang HK"/><w:b/><w:sz w:val="20"/></w:rPr><w:t xml:space="preserve">${escapeXml(prefix)}</w:t></w:r>`
      : '';
    return `<w:p>${prefixRun}<w:hyperlink r:id="${rId}" w:history="1"><w:r><w:rPr><w:rStyle w:val="Hyperlink"/><w:rFonts w:ascii="PingFang HK" w:hAnsi="PingFang HK" w:eastAsia="PingFang HK"/><w:color w:val="1D4ED8"/><w:u w:val="single"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${escapeXml(label)}</w:t></w:r></w:hyperlink></w:p>`;
  };

  const headerRowXml = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headerCells
    .map((h) => renderCell(renderTextP(h, { bold: true, color: '1C1917', sizeHalfPt: 20 }), { shading: 'FAF6EE' }))
    .join('')}</w:tr>`;

  const bodyRowsXml = data.rows
    .map((row, idx) => {
      const shade = idx % 2 === 1 ? 'FCFBF8' : undefined;
      if (isSingle) {
        const lesson = data.lessons[0];
        const cell = row.cells.get(lesson.lessonId);
        return `<w:tr>${[
          renderCell(renderTextP(row.studentNo || '—', { bold: true }), { shading: shade, widthDxa: 900 }),
          renderCell(renderTextP(row.displayName, { bold: true }), { shading: shade, widthDxa: 2600 }),
          renderCell(renderTextP(cell?.scoreText ?? '缺交', { bold: true, color: '2D6A4F' }), {
            shading: shade,
            widthDxa: 1500,
          }),
          renderCell(
            cell ? renderLinkP(cell.previewUrl, cell.previewUrl) : renderTextP('—', { color: '94A3B8' }),
            { shading: shade, widthDxa: 4600 },
          ),
        ].join('')}</w:tr>`;
      }

      return `<w:tr>${[
        renderCell(renderTextP(row.studentNo || '—', { bold: true }), { shading: shade }),
        renderCell(renderTextP(row.displayName, { bold: true }), { shading: shade }),
        ...data.lessons.map((l) => {
          const cell = row.cells.get(l.lessonId);
          return renderCell(
            cell
              ? renderLinkP('查簿 ↗', cell.previewUrl, `${cell.scoreText}  `)
              : renderTextP('缺交', { color: '94A3B8' }),
            { shading: shade },
          );
        }),
        renderCell(
          renderTextP(row.avgPct !== null ? `${row.avgPct}%` : '—', { bold: true, color: '1E3A5F' }),
          { shading: shade },
        ),
      ].join('')}</w:tr>`;
    })
    .join('');

  const pageOrient =
    !isSingle && data.lessons.length >= 3
      ? '<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>'
      : '<w:pgSz w:w="11906" w:h="16838"/>';

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <w:body>
    ${renderTextP(data.reportTitle, { bold: true, color: '1C1917', sizeHalfPt: 30 })}
    ${renderTextP(`${data.subtitle}  ｜  匯出時間：${data.generatedAtText}`, { color: '6E6259', sizeHalfPt: 18 })}
    <w:p/>
    <w:tbl>
      <w:tblPr>
        <w:tblW w:w="0" w:type="auto"/>
        <w:tblBorders>
          <w:top w:val="single" w:sz="6" w:space="0" w:color="D6CCBC"/>
          <w:left w:val="single" w:sz="4" w:space="0" w:color="E7DFD1"/>
          <w:bottom w:val="single" w:sz="6" w:space="0" w:color="D6CCBC"/>
          <w:right w:val="single" w:sz="4" w:space="0" w:color="E7DFD1"/>
          <w:insideH w:val="single" w:sz="4" w:space="0" w:color="EFE8DB"/>
          <w:insideV w:val="single" w:sz="4" w:space="0" w:color="EFE8DB"/>
        </w:tblBorders>
      </w:tblPr>
      ${headerRowXml}
      ${bodyRowsXml}
    </w:tbl>
    <w:sectPr>
      ${pageOrient}
      <w:pgMar w:top="850" w:right="850" w:bottom="850" w:left="850"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const docRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  ${rels
    .map(
      (r) =>
        `<Relationship Id="${r.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escapeXml(r.url)}" TargetMode="External"/>`,
    )
    .join('\n  ')}
</Relationships>`;

  const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="character" w:styleId="Hyperlink">
    <w:name w:val="Hyperlink"/>
    <w:rPr><w:color w:val="1D4ED8"/><w:u w:val="single"/></w:rPr>
  </w:style>
</w:styles>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
</Types>`;

  zip.file('[Content_Types].xml', contentTypesXml);
  zip.file('_rels/.rels', rootRelsXml);
  zip.file('word/document.xml', documentXml);
  zip.file('word/_rels/document.xml.rels', docRelsXml);
  zip.file('word/styles.xml', stylesXml);

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  });
  const baseName = sanitizeFileName(data.reportTitle, 'Alula查簿清單');
  triggerBlobDownload(blob, `${baseName}.docx`);
}

// ---------------------------------------------------------------------------
// 2. PDF 匯出：高清中文 A4 報表 + pdf-lib 原生可點擊 URI Link Annotations
// ---------------------------------------------------------------------------

interface LinkHitRect {
  /** Canvas 座標系 (0..canvasW, 0..canvasH) */
  x: number;
  y: number;
  w: number;
  h: number;
  url: string;
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) {
    s = s.slice(0, -1);
  }
  return `${s}…`;
}

export async function exportInspectionListPdf(
  bundles: readonly LessonWorkspaceBundle[],
  origin: string,
  customTitle?: string,
): Promise<void> {
  if (bundles.length === 0) throw new Error('請先選擇至少一份功課。');
  const data = buildInspectionListData(bundles, origin, customTitle);
  if (data.rows.length === 0) throw new Error('目前未有學生資料可匯出。');

  const { PDFDocument, PDFName, PDFString } = await import('pdf-lib');
  const pdfDoc = await PDFDocument.create();

  const isSingle = data.lessons.length === 1;
  const isLandscape = !isSingle && data.lessons.length >= 3;
  // A4 點數尺寸
  const pdfW = isLandscape ? 841.89 : 595.28;
  const pdfH = isLandscape ? 595.28 : 841.89;
  // 2x 高清畫布尺寸
  const scale = 2.2;
  const canvasW = Math.round(pdfW * scale);
  const canvasH = Math.round(pdfH * scale);

  const padX = Math.round(40 * scale);
  const topY = Math.round(38 * scale);
  const headerBlockH = Math.round(68 * scale);
  const tableHeaderH = Math.round(30 * scale);
  const rowH = Math.round(28 * scale);
  const bottomMargin = Math.round(36 * scale);

  const maxRowsPerPage = Math.max(
    1,
    Math.floor((canvasH - topY - headerBlockH - tableHeaderH - bottomMargin) / rowH),
  );
  const totalPages = Math.ceil(data.rows.length / maxRowsPerPage);
  const tableW = canvasW - padX * 2;

  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    const slice = data.rows.slice(pIdx * maxRowsPerPage, (pIdx + 1) * maxRowsPerPage);
    const canvas = document.createElement('canvas');
    canvas.width = canvasW;
    canvas.height = canvasH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法建立 PDF 繪圖畫布。');

    const linkHits: LinkHitRect[] = [];

    try {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvasW, canvasH);

      // 頁首宣紙橫幅
      ctx.fillStyle = '#FAF6EE';
      ctx.fillRect(padX, topY, tableW, headerBlockH);
      ctx.strokeStyle = '#E7DFD1';
      ctx.lineWidth = 2;
      ctx.strokeRect(padX, topY, tableW, headerBlockH);

      const fontSans =
        '-apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
      ctx.fillStyle = '#1C1917';
      ctx.font = `800 ${Math.round(15 * scale)}px ${fontSans}`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(
        truncateText(ctx, data.reportTitle, tableW - 36 * scale),
        padX + 16 * scale,
        topY + 14 * scale,
      );

      ctx.fillStyle = '#6E6259';
      ctx.font = `600 ${Math.round(9.5 * scale)}px ${fontSans}`;
      ctx.fillText(
        truncateText(
          ctx,
          `${data.subtitle}  ｜  匯出時間：${data.generatedAtText}`,
          tableW - 90 * scale,
        ),
        padX + 16 * scale,
        topY + 40 * scale,
      );

      ctx.textAlign = 'right';
      ctx.fillStyle = '#8C7A6B';
      ctx.fillText(
        `第 ${pIdx + 1} / ${totalPages} 頁`,
        padX + tableW - 14 * scale,
        topY + 40 * scale,
      );

      // 計算欄寬
      const colWidths: number[] = [];
      const colLabels: string[] = [];
      if (isSingle) {
        colWidths.push(
          Math.round(tableW * 0.09),
          Math.round(tableW * 0.31),
          Math.round(tableW * 0.16),
          tableW - Math.round(tableW * 0.56),
        );
        colLabels.push('學號', '學生姓名', '得分', '唯讀查簿連結（點擊直接開啟）');
      } else {
        const noW = Math.round(tableW * 0.07);
        const nameW = Math.round(tableW * 0.22);
        const avgW = Math.round(tableW * 0.09);
        const remain = tableW - noW - nameW - avgW;
        const perLessonW = Math.floor(remain / data.lessons.length);
        colWidths.push(noW, nameW, ...data.lessons.map(() => perLessonW), avgW);
        colLabels.push('學號', '學生姓名', ...data.lessons.map((l) => l.title), '平均');
      }

      // 表頭列
      const tableY = topY + headerBlockH + 10 * scale;
      ctx.fillStyle = '#F3EDE2';
      ctx.fillRect(padX, tableY, tableW, tableHeaderH);
      ctx.strokeStyle = '#D6CCBC';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(padX, tableY, tableW, tableHeaderH);

      ctx.font = `800 ${Math.round(10 * scale)}px ${fontSans}`;
      ctx.fillStyle = '#1C1917';
      ctx.textBaseline = 'middle';

      let cx = padX;
      colLabels.forEach((lbl, ci) => {
        const w = colWidths[ci];
        ctx.textAlign = ci >= 2 ? 'center' : 'left';
        const tx = ci >= 2 ? cx + w / 2 : cx + 10 * scale;
        ctx.fillText(truncateText(ctx, lbl, w - 16 * scale), tx, tableY + tableHeaderH / 2);
        if (ci > 0) {
          ctx.beginPath();
          ctx.moveTo(cx, tableY);
          ctx.lineTo(cx, tableY + tableHeaderH);
          ctx.stroke();
        }
        cx += w;
      });

      // 資料列
      slice.forEach((row, rIdx) => {
        const ry = tableY + tableHeaderH + rIdx * rowH;
        if (rIdx % 2 === 1) {
          ctx.fillStyle = '#FCFBF8';
          ctx.fillRect(padX, ry, tableW, rowH);
        }
        ctx.strokeStyle = '#EFE8DB';
        ctx.lineWidth = 1;
        ctx.strokeRect(padX, ry, tableW, rowH);

        let rx = padX;
        const midY = ry + rowH / 2;

        // 學號
        ctx.font = `700 ${Math.round(9.5 * scale)}px ${fontSans}`;
        ctx.fillStyle = '#57534E';
        ctx.textAlign = 'left';
        ctx.fillText(row.studentNo || '—', rx + 10 * scale, midY);
        rx += colWidths[0];

        // 姓名
        ctx.font = `700 ${Math.round(9.5 * scale)}px ${fontSans}`;
        ctx.fillStyle = '#1C1917';
        ctx.fillText(truncateText(ctx, row.displayName, colWidths[1] - 16 * scale), rx + 10 * scale, midY);
        rx += colWidths[1];

        if (isSingle) {
          const cell = row.cells.get(data.lessons[0].lessonId);
          // 得分
          ctx.textAlign = 'center';
          ctx.font = `800 ${Math.round(10 * scale)}px ${fontSans}`;
          ctx.fillStyle = cell ? '#2D6A4F' : '#94A3B8';
          ctx.fillText(cell?.scoreText ?? '缺交', rx + colWidths[2] / 2, midY);
          rx += colWidths[2];

          // 可點擊連結
          if (cell) {
            ctx.textAlign = 'left';
            ctx.font = `600 ${Math.round(8.5 * scale)}px ${fontSans}`;
            ctx.fillStyle = '#1D4ED8';
            const displayLink = truncateText(ctx, `開啟唯讀卷面 ↗  ${cell.previewUrl}`, colWidths[3] - 16 * scale);
            ctx.fillText(displayLink, rx + 10 * scale, midY);
            // 底線
            const tw = Math.min(colWidths[3] - 20 * scale, ctx.measureText(displayLink).width);
            ctx.strokeStyle = '#1D4ED8';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(rx + 10 * scale, midY + 6 * scale);
            ctx.lineTo(rx + 10 * scale + tw, midY + 6 * scale);
            ctx.stroke();

            linkHits.push({
              x: rx + 6 * scale,
              y: ry + 2 * scale,
              w: colWidths[3] - 12 * scale,
              h: rowH - 4 * scale,
              url: cell.previewUrl,
            });
          }
        } else {
          data.lessons.forEach((l, li) => {
            const w = colWidths[2 + li];
            const cell = row.cells.get(l.lessonId);
            ctx.textAlign = 'center';
            if (cell) {
              ctx.font = `700 ${Math.round(9 * scale)}px ${fontSans}`;
              ctx.fillStyle = '#1D4ED8';
              const txt = `${cell.scoreText} ↗`;
              ctx.fillText(truncateText(ctx, txt, w - 10 * scale), rx + w / 2, midY);
              linkHits.push({
                x: rx + 4 * scale,
                y: ry + 2 * scale,
                w: w - 8 * scale,
                h: rowH - 4 * scale,
                url: cell.previewUrl,
              });
            } else {
              ctx.font = `600 ${Math.round(9 * scale)}px ${fontSans}`;
              ctx.fillStyle = '#94A3B8';
              ctx.fillText('缺交', rx + w / 2, midY);
            }
            rx += w;
          });

          // 平均
          const avgW = colWidths[colWidths.length - 1];
          ctx.textAlign = 'center';
          ctx.font = `800 ${Math.round(9.5 * scale)}px ${fontSans}`;
          ctx.fillStyle = '#1E3A5F';
          ctx.fillText(row.avgPct !== null ? `${row.avgPct}%` : '—', rx + avgW / 2, midY);
        }
      });

      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      const base64 = dataUrl.split(',')[1] ?? '';
      const binary = atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let b = 0; b < binary.length; b++) bytes[b] = binary.charCodeAt(b);

      const embedded = await pdfDoc.embedJpg(bytes);
      const pdfPage = pdfDoc.addPage([pdfW, pdfH]);
      pdfPage.drawImage(embedded, { x: 0, y: 0, width: pdfW, height: pdfH });

      // 為每一行連結掛載標準 PDF URI Link Annotation（Chrome / Safari / Preview / Acrobat 皆可一按即開）
      if (linkHits.length > 0) {
        const annots = linkHits.map((hit) => {
          const x1 = (hit.x / canvasW) * pdfW;
          const x2 = ((hit.x + hit.w) / canvasW) * pdfW;
          const y2 = pdfH - (hit.y / canvasH) * pdfH;
          const y1 = pdfH - ((hit.y + hit.h) / canvasH) * pdfH;
          return pdfDoc.context.register(
            pdfDoc.context.obj({
              Type: 'Annot',
              Subtype: 'Link',
              Rect: [x1, y1, x2, y2],
              Border: [0, 0, 0],
              A: {
                Type: 'Action',
                S: 'URI',
                URI: PDFString.of(hit.url),
              },
            }),
          );
        });
        pdfPage.node.set(PDFName.of('Annots'), pdfDoc.context.obj(annots));
      }
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  const pdfBytes = await pdfDoc.save();
  const blob = new Blob([pdfBytes as unknown as BlobPart], { type: 'application/pdf' });
  const baseName = sanitizeFileName(data.reportTitle, 'Alula查簿清單');
  triggerBlobDownload(blob, `${baseName}.pdf`);
}
