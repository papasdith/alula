import {
  calculateStudentLessonScore,
  formatCleanStudentLabel,
  serializeLessonBackup,
  type AnswerZone,
  type Lesson,
  type LessonDocument,
  type Page,
  type ScoreRecord,
  type StudentDoc,
  type StudentPageData,
} from '@/core';
import { buildStudentGradedPdfBytes, type ExportGradedPdfOptions } from './exportStudentPdf';

export interface OfflineArchiveProgress {
  completed: number;
  total: number;
  currentLabel: string;
}

export interface OfflineArchiveOptions {
  includePdfs: boolean;
  includeStudentHtml: boolean;
  includeIndexHtml: boolean;
  includeBackupJson: boolean;
}

export const DEFAULT_OFFLINE_ARCHIVE_OPTIONS: OfflineArchiveOptions = {
  includePdfs: true,
  includeStudentHtml: true,
  includeIndexHtml: true,
  includeBackupJson: true,
};

export interface ExportLessonOfflineArchiveParams {
  lesson: Lesson;
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  students: StudentDoc[];
  studentPageData: StudentPageData[];
  scoreRecords: ScoreRecord[];
  options?: Partial<OfflineArchiveOptions>;
  onProgress?: (progress: OfflineArchiveProgress) => void;
}

interface ArchiveStudentSummary {
  studentLabel: string;
  scoreText: string;
  pdfRelPath: string | null;
  htmlRelPath: string | null;
  bookmarks: string[];
  pins: Array<{
    pageLabel: string;
    index: number;
    text: string;
    audioRelPath: string | null;
    durationText: string;
  }>;
}

function sanitizeArchiveName(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_');
  return cleaned.length > 0 ? cleaned.slice(0, 64) : fallback;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '';
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

async function fetchAudioBytes(audioUrl: string): Promise<{ bytes: Uint8Array; ext: string } | null> {
  try {
    if (audioUrl.startsWith('data:')) {
      const match = audioUrl.match(/^data:([^;,]+);base64,(.+)$/i);
      if (!match) return null;
      const mime = match[1].toLowerCase();
      const ext = mime.includes('mp4') || mime.includes('m4a')
        ? 'm4a'
        : mime.includes('ogg')
          ? 'ogg'
          : mime.includes('mpeg') || mime.includes('mp3')
            ? 'mp3'
            : 'webm';
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return { bytes, ext };
    }
    const resp = await fetch(audioUrl);
    if (!resp.ok) return null;
    const contentType = (resp.headers.get('content-type') || '').toLowerCase();
    const urlExt = audioUrl.split('?')[0].split('.').pop()?.toLowerCase() ?? '';
    const ext =
      urlExt && ['m4a', 'mp4', 'webm', 'ogg', 'mp3', 'wav'].includes(urlExt)
        ? urlExt
        : contentType.includes('mp4') || contentType.includes('m4a')
          ? 'm4a'
          : contentType.includes('ogg')
            ? 'ogg'
            : 'webm';
    const buf = await resp.arrayBuffer();
    return { bytes: new Uint8Array(buf), ext };
  } catch {
    return null;
  }
}

/**
 * 為每位學生生成獨立「唯讀互動查卷網頁（students/<學號_姓名>.html）」：
 * 左側直接嵌入高清已批改 PDF，右側對齊 Alula 唯讀頁 `/v/` 風格顯示總分、書籤、氣泡評語與原生語音播放器。
 */
function buildStudentStandaloneHtml(
  lesson: Lesson,
  exportedAtIso: string,
  student: ArchiveStudentSummary,
): string {
  const exportedDate = exportedAtIso.slice(0, 10);
  const pdfFromStudentDir = student.pdfRelPath ? `../${student.pdfRelPath}` : null;
  const bookmarkHtml =
    student.bookmarks.length > 0
      ? `<div class="tags">${student.bookmarks
          .map((b) => `<span class="tag">${escapeHtml(b)}</span>`)
          .join('')}</div>`
      : '';
  const pinsHtml =
    student.pins.length > 0
      ? student.pins
          .map(
            (p) => `
            <div class="pin">
              <div class="pin-head">
                <span class="pin-dot">${p.index}</span>
                <span>評語 #${p.index}（${escapeHtml(p.pageLabel)}）</span>
                ${p.durationText ? `<span class="dur">🎙️ ${escapeHtml(p.durationText)}</span>` : ''}
              </div>
              ${p.text ? `<div class="pin-text">${escapeHtml(p.text)}</div>` : ''}
              ${
                p.audioRelPath
                  ? `<audio controls preload="metadata" src="../${escapeHtml(p.audioRelPath)}"></audio>`
                  : ''
              }
            </div>`,
          )
          .join('\n')
      : '<div class="empty">本份功課未有氣泡或語音評語。</div>';

  return `<!doctype html>
<html lang="zh-HK">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(student.studentLabel)} — ${escapeHtml(lesson.title)}（Alula 唯讀查卷）</title>
  <style>
    * { box-sizing: border-box; }
    html, body { height: 100%; margin: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif; background: #F4F3EF; color: #1C1917; }
    .shell { display: flex; flex-direction: column; height: 100vh; }
    header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px; background: #FFFFFF; border-bottom: 1px solid #E6E5DF; padding: 12px 20px; }
    .head-left { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
    .badge { font-size: 11px; font-weight: 700; padding: 3px 9px; border-radius: 999px; background: #EDF3EF; color: #3F5F4B; border: 1px solid #CFDCD4; }
    .title { font-size: 16px; font-weight: 700; }
    .sub { font-size: 12px; color: #6E6259; }
    .score { font-size: 13px; font-weight: 800; padding: 4px 10px; border-radius: 8px; background: #EBF2F7; color: #355570; border: 1px solid #C2D4E3; }
    .btn { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; font-size: 12px; font-weight: 600; padding: 6px 12px; border-radius: 8px; background: #FFFFFF; color: #2F3330; border: 1px solid #DCDCD5; }
    .btn:hover { background: #F7F7F4; }
    .body { flex: 1; min-height: 0; display: flex; }
    .paper { flex: 1; min-width: 0; background: #ECEBE6; display: flex; flex-direction: column; }
    .paper iframe { flex: 1; width: 100%; height: 100%; border: 0; background: #FFFFFF; }
    .paper-empty { flex: 1; display: flex; align-items: center; justify-content: center; font-size: 13px; color: #6E6259; padding: 24px; text-align: center; }
    aside { width: 340px; max-width: 100%; flex-shrink: 0; border-left: 1px solid #E6E5DF; background: #FAF9F6; display: flex; flex-direction: column; }
    .aside-head { padding: 12px 16px; border-bottom: 1px solid #ECEBE6; font-size: 12px; font-weight: 700; color: #272A27; }
    .aside-body { flex: 1; overflow-y: auto; padding: 14px; display: flex; flex-direction: column; gap: 10px; }
    .tags { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 4px; }
    .tag { font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 6px; background: #EDF3EF; color: #3F5F4B; border: 1px solid #CFDCD4; }
    .pin { background: #FFFFFF; border: 1px solid #F0CFC8; border-left: 4px solid #B55647; border-radius: 12px; padding: 11px 12px; }
    .pin-head { display: flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 700; color: #B55647; margin-bottom: 6px; }
    .pin-dot { width: 18px; height: 18px; border-radius: 999px; background: #B55647; color: #FFF; font-size: 10px; display: inline-flex; align-items: center; justify-content: center; }
    .dur { margin-left: auto; font-size: 10px; padding: 1px 6px; border-radius: 6px; background: #EBF2F7; color: #355570; }
    .pin-text { font-size: 13px; white-space: pre-wrap; line-height: 1.55; margin-bottom: 6px; color: #1C1917; }
    audio { width: 100%; height: 34px; margin-top: 4px; }
    .empty { font-size: 12px; color: #8C7A6B; padding: 12px 4px; }
    @media (max-width: 820px) {
      .body { flex-direction: column; }
      .paper { min-height: 55vh; }
      aside { width: 100%; border-left: 0; border-top: 1px solid #E6E5DF; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header>
      <div class="head-left">
        <span class="badge">離線唯讀查卷</span>
        <span class="title">${escapeHtml(student.studentLabel)}</span>
        <span class="sub">${escapeHtml(lesson.title)}（${escapeHtml(lesson.workCode)} · 封存 ${exportedDate}）</span>
      </div>
      <div class="head-left">
        <span class="score">總分：${escapeHtml(student.scoreText)}</span>
        ${
          pdfFromStudentDir
            ? `<a class="btn" href="${escapeHtml(pdfFromStudentDir)}" target="_blank" rel="noopener">📄 單獨開啟 PDF</a>`
            : ''
        }
        <a class="btn" href="../index.html">← 返回全班封存總覽</a>
      </div>
    </header>
    <div class="body">
      <div class="paper">
        ${
          pdfFromStudentDir
            ? `<iframe src="${escapeHtml(pdfFromStudentDir)}#view=FitH" title="已批改卷面 PDF"></iframe>`
            : '<div class="paper-empty">此次封存未勾選 PDF 檔案，請於右側檢視評語與語音回饋。</div>'
        }
      </div>
      <aside>
        <div class="aside-head">老師氣泡與語音評語（${student.pins.length}）</div>
        <div class="aside-body">
          ${bookmarkHtml}
          ${pinsHtml}
        </div>
      </aside>
    </div>
  </div>
</body>
</html>`;
}

function buildOfflineIndexHtml(
  lesson: Lesson,
  exportedAtIso: string,
  summaries: ArchiveStudentSummary[],
): string {
  const exportedDate = exportedAtIso.slice(0, 10);
  const totalVoices = summaries.reduce(
    (acc, s) => acc + s.pins.filter((p) => Boolean(p.audioRelPath)).length,
    0,
  );
  const rowsHtml = summaries
    .map((s) => {
      const searchKey = escapeHtml(`${s.studentLabel} ${s.bookmarks.join(' ')}`.toLowerCase());
      const bookmarkHtml =
        s.bookmarks.length > 0
          ? `<div class="tags">${s.bookmarks
              .map((b) => `<span class="tag">${escapeHtml(b)}</span>`)
              .join('')}</div>`
          : '';
      const pinsHtml =
        s.pins.length > 0
          ? `<div class="pins">${s.pins
              .map(
                (p) => `
                <div class="pin">
                  <div class="pin-head">評語 #${p.index}（${escapeHtml(p.pageLabel)}）${
                    p.durationText ? ` · 🎙️ ${escapeHtml(p.durationText)}` : ''
                  }</div>
                  ${p.text ? `<div class="pin-text">${escapeHtml(p.text)}</div>` : ''}
                  ${
                    p.audioRelPath
                      ? `<audio controls preload="metadata" src="${escapeHtml(p.audioRelPath)}"></audio>`
                      : ''
                  }
                </div>`,
              )
              .join('')}</div>`
          : '<div class="muted">無氣泡／語音評語</div>';

      const htmlBtn = s.htmlRelPath
        ? `<a class="btn btn-primary" href="${escapeHtml(s.htmlRelPath)}" target="_blank" rel="noopener">👁 唯讀查卷頁（含語音）</a>`
        : '';
      const pdfBtn = s.pdfRelPath
        ? `<a class="btn" href="${escapeHtml(s.pdfRelPath)}" target="_blank" rel="noopener">📄 批改 PDF</a>`
        : '';

      return `
        <article class="card" data-search="${searchKey}">
          <div class="card-head">
            <div>
              <div class="stu-name">${escapeHtml(s.studentLabel)}</div>
              <div class="stu-score">分數：<strong>${escapeHtml(s.scoreText)}</strong></div>
              ${bookmarkHtml}
            </div>
            <div class="actions">${htmlBtn}${pdfBtn}</div>
          </div>
          ${pinsHtml}
        </article>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="zh-HK">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>Alula 離線封存包 — ${escapeHtml(lesson.title)}</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif; background: #F4F3EF; color: #1C1917; }
    header { position: sticky; top: 0; z-index: 10; background: #FFFFFF; border-bottom: 1px solid #E6E5DF; padding: 16px 24px; }
    .wrap { max-width: 980px; margin: 0 auto; }
    h1 { margin: 0; font-size: 20px; font-weight: 600; }
    .meta { margin-top: 4px; font-size: 12px; color: #6E6259; }
    .toolbar { margin-top: 12px; display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
    input[type="search"] { width: 260px; max-width: 100%; padding: 7px 12px; border: 1px solid #DCDCD5; border-radius: 10px; font-size: 13px; }
    main { padding: 20px 24px 48px; }
    .card { background: #FFFFFF; border: 1px solid #E6E5DF; border-radius: 14px; padding: 16px; margin-bottom: 14px; }
    .card-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 12px; }
    .stu-name { font-size: 16px; font-weight: 700; }
    .stu-score { margin-top: 4px; font-size: 13px; color: #3F5F4B; }
    .tags { margin-top: 6px; display: flex; flex-wrap: wrap; gap: 6px; }
    .tag { font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 6px; background: #EDF3EF; color: #3F5F4B; border: 1px solid #CFDCD4; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; }
    .btn { display: inline-block; text-decoration: none; font-size: 12px; font-weight: 600; padding: 7px 12px; border-radius: 8px; background: #FFFFFF; color: #2F3330; border: 1px solid #DCDCD5; }
    .btn:hover { background: #F7F7F4; }
    .btn-primary { background: #EBF2F7; color: #355570; border-color: #C2D4E3; }
    .btn-primary:hover { background: #DFEAF2; }
    .pins { margin-top: 12px; padding-top: 10px; border-top: 1px solid #F0EFEA; display: grid; gap: 8px; }
    .pin { background: #F8F9F7; border: 1px solid #E6E5DF; border-radius: 10px; padding: 10px 12px; }
    .pin-head { font-size: 11px; font-weight: 700; color: #B55647; margin-bottom: 4px; }
    .pin-text { font-size: 13px; white-space: pre-wrap; line-height: 1.5; margin-bottom: 6px; }
    audio { width: 100%; max-width: 420px; height: 34px; margin-top: 4px; }
    .muted { margin-top: 8px; font-size: 12px; color: #8C7A6B; }
  </style>
</head>
<body>
  <header>
    <div class="wrap">
      <h1>📦 ${escapeHtml(lesson.title)}（離線封存包）</h1>
      <div class="meta">功課代碼：${escapeHtml(lesson.workCode)} · 共 ${summaries.length} 位學生 · ${totalVoices} 段語音評語 · 封存日期：${exportedDate} · 完全離線可用，毋須依賴雲端</div>
      <div class="toolbar">
        <input id="q" type="search" placeholder="搜尋學號、姓名或書籤…" />
      </div>
    </div>
  </header>
  <main class="wrap" id="list">
    ${rowsHtml || '<p class="muted">此功課未有學生紀錄。</p>'}
  </main>
  <script>
    const q = document.getElementById('q');
    const cards = Array.from(document.querySelectorAll('.card'));
    q.addEventListener('input', () => {
      const kw = q.value.trim().toLowerCase();
      cards.forEach((el) => {
        el.style.display = !kw || (el.dataset.search || '').includes(kw) ? '' : 'none';
      });
    });
  </script>
</body>
</html>`;
}

/**
 * 一鍵下載「可自選內容之離線封存包（ZIP）」：
 * - pdfs/：每位學生高清已批改 PDF
 * - students/：每位學生獨立唯讀查卷網頁（.html），開出嚟即睇卷面＋即播語音
 * - audio/：全部老師語音氣泡評語音檔（永久離線播放）
 * - index.html：雙擊即開之全班離線總覽頁
 * - backup.json：Alula 完整功課備份檔（隨時可重新匯入還原）
 */
export async function exportLessonOfflineArchiveZip(
  params: ExportLessonOfflineArchiveParams,
): Promise<void> {
  const {
    lesson,
    documents,
    pages,
    zones,
    students,
    studentPageData,
    scoreRecords,
    options: rawOpts,
    onProgress,
  } = params;

  const opts: OfflineArchiveOptions = {
    ...DEFAULT_OFFLINE_ARCHIVE_OPTIONS,
    ...rawOpts,
  };

  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const pdfFolder = opts.includePdfs ? zip.folder('pdfs') : null;
  const studentHtmlFolder = opts.includeStudentHtml ? zip.folder('students') : null;
  const audioFolder =
    opts.includeStudentHtml || opts.includeIndexHtml ? zip.folder('audio') : null;

  const sortedStudents = students
    .slice()
    .sort((a, b) => a.studentKey.localeCompare(b.studentKey, 'zh-Hant'));

  const pageOrderMap = new Map<string, string>();
  const docOrder = new Map<string, number>();
  documents
    .slice()
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .forEach((d, idx) => docOrder.set(d.id, idx));
  pages
    .slice()
    .sort((a, b) => {
      const da = docOrder.get(a.documentId) ?? 999;
      const db = docOrder.get(b.documentId) ?? 999;
      if (da !== db) return da - db;
      return a.sortOrder - b.sortOrder;
    })
    .forEach((p, idx) => pageOrderMap.set(p.id, `P${idx + 1}`));

  const imageCache = new Map<string, HTMLImageElement>();
  const defaultPdfOptions: ExportGradedPdfOptions = {
    scope: 'all_docs',
    includeStudentLayer: true,
    includeFeedbackLayer: true,
    includeStickers: true,
    includeScoreBoxes: true,
    includeMasterLayer: false,
    includeHeaderSummary: true,
    includeSidePanel: true,
    anonymousMode: false,
  };

  const exportedAtIso = new Date().toISOString();
  const summaries: ArchiveStudentSummary[] = [];
  const totalSteps = Math.max(1, sortedStudents.length + 1);

  for (let idx = 0; idx < sortedStudents.length; idx++) {
    const stu = sortedStudents[idx];
    const cleanLabel = formatCleanStudentLabel(stu);
    const safeStu = sanitizeArchiveName(cleanLabel, `student_${idx + 1}`);

    onProgress?.({
      completed: idx,
      total: totalSteps,
      currentLabel: `正在封存 ${cleanLabel}（${idx + 1}/${sortedStudents.length}）…`,
    });

    const stuPd = studentPageData.filter((pd) => pd.studentDocId === stu.id);
    const stuScores = scoreRecords.filter((r) => r.studentDocId === stu.id);
    const summary = calculateStudentLessonScore({
      student: stu,
      documents,
      pages,
      zones,
      pageDataList: stuPd,
      scoreRecords: stuScores,
    });
    const zoneScoreMap = new Map<string, number | null>();
    for (const ds of summary.documentSummaries) {
      for (const zs of ds.zoneScores) {
        zoneScoreMap.set(zs.zone.id, zs.score);
      }
    }

    // 1. 生成學生高清已批改 PDF
    let pdfRelPath: string | null = null;
    if (opts.includePdfs && pages.length > 0 && pdfFolder) {
      try {
        const pdfBytes = await buildStudentGradedPdfBytes({
          lessonTitle: lesson.title,
          studentDisplayName: cleanLabel,
          documents,
          pages,
          zones,
          zoneScoreMap,
          totalEarned: summary.totalScore,
          totalMax: summary.maxScore,
          studentPageData: stuPd,
          activeDocId: documents[0]?.id ?? null,
          activePageId: pages[0]?.id ?? null,
          options: defaultPdfOptions,
          imageCache,
        });
        const pdfFileName = `${safeStu}.pdf`;
        pdfFolder.file(pdfFileName, pdfBytes);
        pdfRelPath = `pdfs/${pdfFileName}`;
      } catch (err) {
        console.warn('[Alula] Offline archive PDF skipped for', cleanLabel, err);
      }
    }

    // 2. 抽取全部書籤、氣泡文字與語音評語音檔
    const bookmarks = Array.from(
      new Set(
        stuPd.flatMap((pd) =>
          pd.stickers.filter((st) => st.category === 'tag').map((st) => st.label),
        ),
      ),
    );

    const pins: ArchiveStudentSummary['pins'] = [];
    let pinSeq = 0;
    for (const pd of stuPd) {
      const pageLabel = pageOrderMap.get(pd.pageId) ?? 'P1';
      for (const st of pd.stickers) {
        if (st.category !== 'pin') continue;
        if (!st.label.trim() && !st.audioUrl) continue;
        pinSeq += 1;
        let audioRelPath: string | null = null;
        if (st.audioUrl && audioFolder) {
          const audio = await fetchAudioBytes(st.audioUrl);
          if (audio) {
            const audioFileName = `${safeStu}_${pageLabel}_pin${pinSeq}.${audio.ext}`;
            audioFolder.file(audioFileName, audio.bytes);
            audioRelPath = `audio/${audioFileName}`;
          }
        }
        pins.push({
          pageLabel,
          index: pinSeq,
          text: st.label.trim(),
          audioRelPath,
          durationText: formatDuration(st.audioDurationSec),
        });
      }
    }

    const scoreText =
      summary.totalScore !== null
        ? `${summary.totalScore}${summary.maxScore > 0 ? ` / ${summary.maxScore}` : ' 分'}`
        : '未評分';

    const htmlFileName = `${safeStu}.html`;
    const stuSummary: ArchiveStudentSummary = {
      studentLabel: cleanLabel,
      scoreText,
      pdfRelPath,
      htmlRelPath: opts.includeStudentHtml ? `students/${htmlFileName}` : null,
      bookmarks,
      pins,
    };

    // 3. 生成每位學生獨立唯讀查卷網頁（students/<學號_姓名>.html）
    if (opts.includeStudentHtml && studentHtmlFolder) {
      studentHtmlFolder.file(
        htmlFileName,
        buildStudentStandaloneHtml(lesson, exportedAtIso, stuSummary),
      );
    }

    summaries.push(stuSummary);
  }

  onProgress?.({
    completed: sortedStudents.length,
    total: totalSteps,
    currentLabel: '正在打包離線封存包…',
  });

  if (opts.includeIndexHtml) {
    zip.file('index.html', buildOfflineIndexHtml(lesson, exportedAtIso, summaries));
  }

  if (opts.includeBackupJson) {
    const backupJson = serializeLessonBackup({
      lesson,
      documents,
      pages,
      zones,
      students,
      studentPageData,
      scoreRecords,
    });
    zip.file('backup.json', backupJson);
  }

  const zipBlob = await zip.generateAsync({ type: 'blob' });
  const safeLesson = sanitizeArchiveName(lesson.title, 'Alula功課');
  const dateTag = exportedAtIso.slice(0, 10);
  const url = URL.createObjectURL(zipBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Alula_離線封存包_${safeLesson}_${dateTag}.zip`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);

  onProgress?.({
    completed: totalSteps,
    total: totalSteps,
    currentLabel: '封存包下載完成！',
  });
}
