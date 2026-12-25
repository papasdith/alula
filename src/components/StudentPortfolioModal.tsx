import { useMemo, useState } from 'react';
import {
  Bookmark,
  Download,
  ExternalLink,
  Loader2,
  MessageSquareText,
  PenTool,
  Printer,
  TrendingUp,
  Volume2,
  X,
} from 'lucide-react';
import {
  buildStudentPreviewPath,
  calculateStudentLessonScore,
  computeEffectiveLessonScore,
  extractStudentRubricBreakdown,
  getStickerDefinition,
  isRubricMetaSticker,
  resolveCanonicalStudentIdentity,
  resolveLessonScoringConfig,
  stripEmailFromName,
  type StickerItem,
} from '@/core';
import type { LessonWorkspaceBundle } from '@/core/storage';
import {
  exportStudentTermPortfolioPdf,
  exportStudentTypoWallPdf,
} from '@/canvas/exportStudentPdf';
import { LivePageThumbnail } from '@/canvas/LivePageThumbnail';
import { VoiceAudioPlayer } from './VoiceAudioPlayer';

export interface StudentPortfolioModalProps {
  /** 跨功課統一身分鍵（優先 4 位學號 id:5201），自動合併甲部／乙部／無姓名批次卷 */
  canonicalId?: string;
  studentKey: string;
  studentNo: string;
  displayName: string;
  bundles: LessonWorkspaceBundle[];
  onClose: () => void;
  onOpenStudentInLesson: (bundle: LessonWorkspaceBundle, studentId: string) => void;
}

type PortfolioFilter = 'all' | 'bookmarked' | 'commented' | 'exemplar';

function formatShortDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

function formatVoiceDuration(sec?: number): string {
  if (!sec || !Number.isFinite(sec)) return '';
  const safe = Math.max(0, Math.round(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Phase 8.5 學生全學期成長檔案（Student Portfolio）：
 * - 單一時間軸檢視該生全學期所有功課得分走勢、書籤標籤、文字／語音氣泡評語與歷次唯讀卷面
 * - 適合家長日展示、班主任面談及科主任查簿
 */
export function StudentPortfolioModal({
  canonicalId,
  studentKey,
  studentNo,
  displayName,
  bundles,
  onClose,
  onOpenStudentInLesson,
}: StudentPortfolioModalProps) {
  const [filter, setFilter] = useState<PortfolioFilter>('all');
  const [hoveredChartIdx, setHoveredChartIdx] = useState<number | null>(null);
  const [exportingPdfMsg, setExportingPdfMsg] = useState<string | null>(null);
  const [exportingTypoWallMsg, setExportingTypoWallMsg] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);

  const targetCanonicalId = useMemo(
    () =>
      canonicalId ||
      resolveCanonicalStudentIdentity({ studentKey, studentNo, displayName }).canonicalId,
    [canonicalId, studentKey, studentNo, displayName],
  );

  const cleanName = stripEmailFromName(displayName) || displayName;
  const fullStudentTitle =
    studentNo && cleanName && cleanName !== studentNo
      ? `${studentNo} ${cleanName}`
      : studentNo || cleanName;

  // 依功課建立時間由舊到新整理該生全學期歷次功課紀錄（以 4 位學號為唯一身分證，自動合併甲／乙部與無姓名卷）
  const timeline = useMemo(() => {
    const sortedBundles = bundles
      .slice()
      .sort((a, b) => a.lesson.createdAt.localeCompare(b.lesson.createdAt));

    return sortedBundles.map((bundle) => {
      const stu =
        bundle.students.find(
          (s) => resolveCanonicalStudentIdentity(s).canonicalId === targetCanonicalId,
        ) ??
        bundle.students.find((s) => s.studentKey === studentKey) ??
        null;
      const maxScore = bundle.zones.reduce((acc, z) => acc + z.maxScore, 0);
      if (!stu) {
        return {
          bundle,
          student: null,
          stuPd: [] as LessonWorkspaceBundle['studentPageData'],
          zoneScoreMap: new Map<string, number | null>(),
          submitted: false,
          score: null as number | null,
          maxScore,
          pct: null as number | null,
          bookmarks: [] as StickerItem[],
          commentStickers: [] as StickerItem[],
          typoCount: 0,
          typoCrops: [] as Array<{
            id: string;
            lessonTitle: string;
            lessonDate: string;
            bundle: LessonWorkspaceBundle;
            studentId: string;
            page: LessonWorkspaceBundle['pages'][number];
            pd: LessonWorkspaceBundle['studentPageData'][number];
            cropZone: LessonWorkspaceBundle['zones'][number];
          }>,
          pins: [] as StickerItem[],
          voiceCount: 0,
          previewUrl: null as string | null,
        };
      }

      const stuPd = bundle.studentPageData.filter((pd) => pd.studentDocId === stu.id);
      const stuScores = bundle.scoreRecords.filter((r) => r.studentDocId === stu.id);
      const summary = calculateStudentLessonScore({
        student: stu,
        documents: bundle.documents,
        pages: bundle.pages,
        zones: bundle.zones,
        pageDataList: stuPd,
        scoreRecords: stuScores,
      });

      const zoneScoreMap = new Map<string, number | null>();
      for (const ds of summary.documentSummaries) {
        for (const zs of ds.zoneScores) {
          zoneScoreMap.set(zs.zone.id, zs.score);
        }
      }
      const scoringConfig = resolveLessonScoringConfig(bundle.lesson);
      const rawRubric = extractStudentRubricBreakdown(stuPd, stu.id);
      const eff = computeEffectiveLessonScore({
        config: scoringConfig,
        rawEarned: summary.totalScore,
        rawMax: summary.maxScore,
        manualTotalScore: stu.manualTotalScore ?? null,
        zones: bundle.zones,
        zoneScoreMap,
        rubricBreakdown: rawRubric,
      });

      const hasWork = stuPd.some(
        (pd) =>
          pd.studentStrokes.length > 0 ||
          pd.studentTexts.length > 0 ||
          (pd.correctionStrokes?.length ?? 0) > 0 ||
          (pd.correctionTexts?.length ?? 0) > 0,
      );
      const effectiveMax = eff.max > 0 ? eff.max : maxScore;
      const effectiveScore = eff.earned !== null && eff.earned > 0 ? eff.earned : null;
      const pct =
        effectiveScore !== null && effectiveMax > 0
          ? Math.round((effectiveScore / effectiveMax) * 100)
          : null;

      const allStickers = stuPd.flatMap((pd) => pd.stickers).filter((st) => !isRubricMetaSticker(st));
      const bookmarks = allStickers.filter((st) => st.category === 'tag');
      const commentStickers = allStickers.filter(
        (st) => st.category === 'comment' && st.label.trim() !== '',
      );
      const typoCount = allStickers.filter(
        (st) =>
          st.presetId === 'sym_typo_box' ||
          st.presetId === 'typo_box' ||
          st.presetId === 'tag_typo' ||
          st.label.includes('錯別字') ||
          st.label.trim() === '□',
      ).length;

      // 收集每個「□ 錯別字框」的實體頁面與座標，供「全學期手寫錯字牆」自動裁切出原字小格仔
      const pageById = new Map(bundle.pages.map((p) => [p.id, p]));
      const typoCrops: Array<{
        id: string;
        lessonTitle: string;
        lessonDate: string;
        bundle: LessonWorkspaceBundle;
        studentId: string;
        page: LessonWorkspaceBundle['pages'][number];
        pd: LessonWorkspaceBundle['studentPageData'][number];
        cropZone: LessonWorkspaceBundle['zones'][number];
      }> = [];
      for (const pd of stuPd) {
        const page = pageById.get(pd.pageId);
        if (!page) continue;
        for (const st of pd.stickers) {
          const isTypoBox =
            st.presetId === 'sym_typo_box' ||
            st.presetId === 'typo_box' ||
            st.label.trim() === '□' ||
            st.label.includes('錯別字框');
          if (!isTypoBox) continue;
          const wRatio = st.widthRatio ?? 0.036;
          const aspect = Math.max(0.3, page.width / Math.max(1, page.height));
          const hRatio = wRatio * aspect;
          // 裁切範圍比紅框略大 2.4 倍，方便一眼睇清錯字連帶前後文脈
          const cropW = Math.min(0.32, Math.max(0.085, wRatio * 2.4));
          const cropH = Math.min(0.32, Math.max(0.065, hRatio * 2.4));
          const cropX = Math.max(0, Math.min(1 - cropW, st.x - cropW / 2));
          const cropY = Math.max(0, Math.min(1 - cropH, st.y - cropH / 2));
          typoCrops.push({
            id: `${bundle.lesson.id}:${pd.pageId}:${st.id}`,
            lessonTitle: bundle.lesson.title,
            lessonDate: formatShortDate(bundle.lesson.createdAt),
            bundle,
            studentId: stu.id,
            page,
            pd,
            cropZone: {
              id: `typo_${st.id}`,
              pageId: page.id,
              documentId: page.documentId,
              label: '錯別字',
              maxScore: 0,
              x: cropX,
              y: cropY,
              w: cropW,
              h: cropH,
              sortOrder: 0,
              markingScheme: null,
            },
          });
        }
      }
      const pins = allStickers.filter(
        (st) => st.category === 'pin' && (st.label.trim() !== '' || Boolean(st.audioUrl)),
      );
      const voiceCount = pins.filter((p) => Boolean(p.audioUrl)).length;

      return {
        bundle,
        student: stu,
        stuPd,
        zoneScoreMap,
        submitted: hasWork || effectiveScore !== null || allStickers.length > 0,
        score: effectiveScore,
        maxScore: effectiveMax,
        pct,
        bookmarks,
        commentStickers,
        typoCount,
        typoCrops,
        pins,
        voiceCount,
        previewUrl: buildStudentPreviewPath(bundle.lesson.workCode, stu.studentKey),
      };
    });
  }, [bundles, studentKey, targetCanonicalId]);

  const stats = useMemo(() => {
    const submittedCount = timeline.filter((t) => t.submitted).length;
    const pctPoints = timeline.filter((t) => t.pct !== null);
    const avgPct =
      pctPoints.length > 0
        ? Math.round(pctPoints.reduce((acc, t) => acc + (t.pct ?? 0), 0) / pctPoints.length)
        : null;
    const bookmarkCounts = new Map<string, number>();
    const commentCounts = new Map<string, number>();
    let totalVoice = 0;
    let totalTypos = 0;
    for (const item of timeline) {
      totalVoice += item.voiceCount;
      totalTypos += item.typoCount;
      for (const b of item.bookmarks) {
        bookmarkCounts.set(b.label, (bookmarkCounts.get(b.label) ?? 0) + 1);
      }
      for (const c of item.commentStickers) {
        const clean = c.label.trim();
        if (clean) commentCounts.set(clean, (commentCounts.get(clean) ?? 0) + 1);
      }
    }
    const allTypoCrops = timeline.slice().reverse().flatMap((item) => item.typoCrops);
    return {
      submittedCount,
      totalCount: timeline.length,
      avgPct,
      bookmarkCounts: Array.from(bookmarkCounts.entries()).sort((a, b) => b[1] - a[1]),
      topComments: Array.from(commentCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8),
      totalTypos,
      allTypoCrops,
      totalVoice,
    };
  }, [timeline]);

  const handleExportTermPdf = async () => {
    if (exportingPdfMsg) return;
    const submittedItems = timeline.filter((t) => t.submitted && t.student && t.bundle.pages.length > 0);
    if (submittedItems.length === 0) {
      setExportError('該學生暫未有已繳交的功課可供匯出。');
      return;
    }
    setExportError(null);
    setExportingPdfMsg(`正在準備打包 ${submittedItems.length} 份功課…`);
    try {
      await exportStudentTermPortfolioPdf({
        studentDisplayName: fullStudentTitle,
        lessons: submittedItems.map((item) => ({
          lessonTitle: item.bundle.lesson.title,
          documents: item.bundle.documents,
          pages: item.bundle.pages,
          zones: item.bundle.zones,
          zoneScoreMap: item.zoneScoreMap,
          totalEarned: item.score,
          totalMax: item.maxScore,
          studentPageData: item.stuPd,
        })),
        onProgress: (idx, total, title) => {
          setExportingPdfMsg(`正在打包第 ${idx}/${total} 份：${title}`);
        },
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '匯出全學期作品集 PDF 失敗');
    } finally {
      setExportingPdfMsg(null);
    }
  };

  const handleExportTypoWallPdf = async () => {
    if (exportingTypoWallMsg || stats.allTypoCrops.length === 0) return;
    setExportError(null);
    setExportingTypoWallMsg(`正在製作錯字牆（共 ${stats.allTypoCrops.length} 字）…`);
    try {
      await exportStudentTypoWallPdf({
        studentDisplayName: fullStudentTitle,
        items: stats.allTypoCrops.map((tc) => ({
          lessonTitle: tc.lessonTitle,
          lessonDate: tc.lessonDate,
          page: tc.page,
          pd: tc.pd,
          cropZone: tc.cropZone,
        })),
        onProgress: (done, total) => {
          setExportingTypoWallMsg(`正在裁切錯字 ${done}/${total}…`);
        },
      });
    } catch (err) {
      setExportError(err instanceof Error ? err.message : '匯出錯別字牆 PDF 失敗');
    } finally {
      setExportingTypoWallMsg(null);
    }
  };

  // 走勢圖資料點（僅含已評分且有滿分的功課）
  const chartPoints = useMemo(
    () =>
      timeline
        .filter((t) => t.pct !== null)
        .map((t) => ({
          id: t.bundle.lesson.id,
          title: t.bundle.lesson.title,
          date: formatShortDate(t.bundle.lesson.createdAt),
          score: t.score ?? 0,
          maxScore: t.maxScore,
          pct: Math.max(0, Math.min(100, t.pct ?? 0)),
        })),
    [timeline],
  );

  // 篩選後時間軸（由最新到最舊展示，方便老師與家長先看近況）
  const filteredTimeline = useMemo(() => {
    return timeline
      .slice()
      .reverse()
      .filter((item) => {
        if (filter === 'bookmarked') return item.bookmarks.length > 0;
        if (filter === 'commented') return item.pins.length > 0;
        if (filter === 'exemplar') {
          return item.bookmarks.some(
            (b) => b.presetId === 'tag_exemplar' || b.label.includes('佳作'),
          );
        }
        return true;
      });
  }, [timeline, filter]);

  // SVG 走勢圖幾何座標
  const chartW = 680;
  const chartH = 156;
  const padL = 36;
  const padR = 24;
  const padT = 18;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;

  const svgCoords = chartPoints.map((pt, idx) => {
    const x =
      chartPoints.length <= 1
        ? padL + plotW / 2
        : padL + (idx / (chartPoints.length - 1)) * plotW;
    const y = padT + plotH - (pt.pct / 100) * plotH;
    return { ...pt, x, y };
  });

  const polylinePoints = svgCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    svgCoords.length >= 2
      ? `M ${svgCoords[0].x.toFixed(1)},${(padT + plotH).toFixed(1)} ` +
        svgCoords.map((c) => `L ${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ') +
        ` L ${svgCoords[svgCoords.length - 1].x.toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : '';

  const handlePrintSummary = () => {
    const esc = (s: string) =>
      s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    const rowsHtml = timeline
      .slice()
      .reverse()
      .map((item) => {
        const scoreText =
          item.score !== null
            ? `${item.score}${item.maxScore > 0 ? ` / ${item.maxScore}` : ' 分'}`
            : item.submitted
              ? '已交（未評分）'
              : '未交';
        const pctText = item.pct !== null ? `${item.pct}%` : '--';
        const notes: string[] = [];
        if (item.typoCount > 0) notes.push(`錯別字 ×${item.typoCount}`);
        for (const b of item.bookmarks.slice(0, 3)) notes.push(b.label);
        for (const c of item.commentStickers.slice(0, 2)) notes.push(c.label);
        for (const p of item.pins.slice(0, 2)) {
          if (p.label.trim()) notes.push(p.label.trim());
        }
        return `<tr>
          <td><strong>${esc(item.bundle.lesson.title)}</strong><div class="sub">${esc(item.bundle.lesson.workCode)} · ${esc(formatShortDate(item.bundle.lesson.createdAt))}</div></td>
          <td class="num">${esc(scoreText)}</td>
          <td class="num">${esc(pctText)}</td>
          <td>${notes.length > 0 ? esc(notes.join('；')) : '<span class="muted">—</span>'}</td>
        </tr>`;
      })
      .join('');

    const bookmarkSummary =
      stats.bookmarkCounts.length > 0
        ? stats.bookmarkCounts.map(([k, v]) => `${k} ×${v}`).join('　｜　')
        : '暫無';
    const commentSummary =
      stats.topComments.length > 0
        ? stats.topComments.map(([k, v]) => `${k} ×${v}`).join('　｜　')
        : '暫無';

    const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8" />
<title>${esc(fullStudentTitle)} · 全學期成長檔案摘要</title>
<style>
  @page { size: A4; margin: 14mm; }
  body { font-family: -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif; color: #1C1917; margin: 0; padding: 12px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { font-size: 12px; color: #6E6259; margin-bottom: 16px; }
  .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
  .kpi { border: 1px solid #DDD6C8; border-radius: 10px; padding: 10px 12px; background: #FAF8F4; }
  .kpi .lbl { font-size: 11px; color: #6E6259; font-weight: 700; }
  .kpi .val { font-size: 18px; font-weight: 800; margin-top: 4px; }
  .box { border: 1px solid #E5DFD3; border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; font-size: 12px; line-height: 1.6; }
  table { width: 100%; border-collapse: collapse; font-size: 12px; }
  th, td { border-bottom: 1px solid #E5DFD3; padding: 8px 6px; text-align: left; vertical-align: top; }
  th { background: #F4F1EA; font-weight: 800; font-size: 11px; color: #57534E; }
  .num { text-align: right; white-space: nowrap; font-weight: 700; }
  .sub { font-size: 10px; color: #8C7A6B; margin-top: 2px; }
  .muted { color: #A8A29E; }
</style>
</head>
<body>
  <h1>${esc(fullStudentTitle)} — 全學期中文科成長檔案</h1>
  <div class="meta">列印日期：${esc(new Date().toLocaleDateString('zh-HK'))}　·　Alula 中文科互動批改平台</div>
  <div class="kpis">
    <div class="kpi"><div class="lbl">繳交進度</div><div class="val">${stats.submittedCount} / ${stats.totalCount} 份</div></div>
    <div class="kpi"><div class="lbl">平均得分率</div><div class="val">${stats.avgPct !== null ? `${stats.avgPct}%` : '--'}</div></div>
    <div class="kpi"><div class="lbl">錯別字標記</div><div class="val">${stats.totalTypos} 次</div></div>
    <div class="kpi"><div class="lbl">語音點評</div><div class="val">${stats.totalVoice} 段</div></div>
  </div>
  <div class="box">
    <div><strong>全學期書籤統計：</strong>${esc(bookmarkSummary)}</div>
    <div><strong>高頻評語貼紙：</strong>${esc(commentSummary)}</div>
  </div>
  <table>
    <thead><tr><th style="width:36%">功課名稱</th><th class="num" style="width:16%">得分</th><th class="num" style="width:12%">得分率</th><th>錯別字／書籤與評語摘要</th></tr></thead>
    <tbody>${rowsHtml}</tbody>
  </table>
</body>
</html>`;

    const win = window.open('', '_blank', 'width=900,height=720');
    if (!win) {
      setExportError('瀏覽器封鎖了列印視窗，請允許彈出視窗或改用「一鍵匯出全學期作品集 PDF」。');
      return;
    }
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.focus();
    window.setTimeout(() => {
      win.print();
    }, 250);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1917]/45 p-3 backdrop-blur-xs sm:p-6"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[#E6E5DF] bg-[#F4F3EF] shadow-2xl"
      >
        {/* 頂部學生檔案抬頭 */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6E5DF] bg-white px-5 py-4">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-[#EBF2F7] text-[#355570]">
                <TrendingUp className="h-4 w-4" />
              </span>
              <h2 className="font-editorial truncate text-xl font-bold text-[#1C1917]">
                {fullStudentTitle}
              </h2>
              <span className="rounded-full border border-[#E6E5DF] bg-[#F8F9F7] px-2.5 py-0.5 text-[11px] font-bold text-[#5C605C]">
                全學期成長檔案
              </span>
            </div>
            <p className="mt-1 text-xs text-[#6E6259]">
              已繳交 {stats.submittedCount} / {stats.totalCount} 份功課
              {stats.avgPct !== null ? ` · 平均得分率 ${stats.avgPct}%` : ''}
              {stats.totalVoice > 0 ? ` · 語音評語 ${stats.totalVoice} 段` : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={Boolean(exportingPdfMsg) || stats.submittedCount === 0}
              onClick={() => void handleExportTermPdf()}
              title="將該生全學期所有已繳交／已批改功課合併為單一高清 PDF（家長日／科主任查簿專用）"
              className="inline-flex items-center gap-1.5 rounded-[8px] bg-[#537B9C] px-3 py-1.5 text-xs font-bold text-white shadow-2xs transition hover:bg-[#446785] disabled:opacity-50"
            >
              {exportingPdfMsg ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="h-3.5 w-3.5" />
              )}
              <span>{exportingPdfMsg ? exportingPdfMsg : '一鍵匯出全學期作品集 PDF'}</span>
            </button>
            <button
              type="button"
              onClick={handlePrintSummary}
              title="產生乾淨 A4 列印版摘要（適合家長日展示，不含背景視窗）"
              className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#DCDCD5] bg-white px-3 py-1.5 text-xs font-bold text-[#2F3330] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4]"
            >
              <Printer className="h-3.5 w-3.5 text-[#537B9C]" />
              <span>列印 A4 摘要</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="關閉成長檔案"
              className="rounded-lg p-1.5 text-[#5C605C] transition hover:bg-[#F4F3EF] hover:text-[#1C1917]"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
        {exportError && (
          <div className="border-b border-rose-200 bg-rose-50 px-5 py-2 text-xs font-semibold text-rose-700">
            {exportError}
          </div>
        )}

        {/* 主體捲動區 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* 1. 關鍵統計卡片列 */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#E6E5DF] bg-white p-3.5">
              <div className="text-[11px] font-bold text-[#6E6259]">繳交進度</div>
              <div className="mt-1 text-xl font-black tabular-nums text-[#1C1917]">
                {stats.submittedCount}
                <span className="ml-1 text-xs font-bold text-[#8C7A6B]">/ {stats.totalCount} 份</span>
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E5DF] bg-white p-3.5">
              <div className="text-[11px] font-bold text-[#6E6259]">平均得分率</div>
              <div className="mt-1 text-xl font-black tabular-nums text-[#355570]">
                {stats.avgPct !== null ? `${stats.avgPct}%` : '--'}
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E5DF] bg-white p-3.5">
              <div className="text-[11px] font-bold text-[#6E6259]">書籤累計</div>
              <div className="mt-1 text-xl font-black tabular-nums text-[#4A6B57]">
                {stats.bookmarkCounts.reduce((acc, [, n]) => acc + n, 0)}
                <span className="ml-1 text-xs font-bold text-[#8C7A6B]">個</span>
              </div>
            </div>
            <div className="rounded-xl border border-[#E6E5DF] bg-white p-3.5">
              <div className="text-[11px] font-bold text-[#6E6259]">語音點評</div>
              <div className="mt-1 text-xl font-black tabular-nums text-[#B55647]">
                {stats.totalVoice}
                <span className="ml-1 text-xs font-bold text-[#8C7A6B]">段</span>
              </div>
            </div>
          </div>

          {/* 書籤、錯別字與高頻評語統計（常駐顯示，方便家長日／科主任一眼查看） */}
          <div className="space-y-2 rounded-xl border border-[#E6E5DF] bg-white px-4 py-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-extrabold text-[#4A4D4A]">
                <Bookmark className="h-3.5 w-3.5 text-[#537B9C]" />
                錯別字與書籤統計：
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded-[7px] border px-2.5 py-0.5 text-xs font-bold ${
                  stats.totalTypos > 0
                    ? 'border-[#E8C5BE] bg-[#FCF6F5] text-[#B55647]'
                    : 'border-[#E6E5DF] bg-[#FAF9F6] text-[#8C7A6B]'
                }`}
                title="自動統計老師於批改頁貼上的「□ 錯別字框」及「錯別字」書籤次數"
              >
                <span>□ 錯別字標記</span>
                <span className="rounded bg-white/80 px-1.5 py-0.2 text-[10px] font-black">
                  ×{stats.totalTypos}
                </span>
              </span>
              {stats.bookmarkCounts.map(([label, count]) => (
                <span
                  key={label}
                  className="inline-flex items-center gap-1 rounded-[7px] border border-[#E6E5DF] bg-[#F8F9F7] px-2.5 py-0.5 text-xs font-bold text-[#2F3330]"
                >
                  <span>{label}</span>
                  <span className="rounded bg-[#EBF2F7] px-1.5 py-0.2 text-[10px] font-black text-[#355570]">
                    ×{count}
                  </span>
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-extrabold text-[#4A4D4A]">
                <MessageSquareText className="h-3.5 w-3.5 text-[#4A6B57]" />
                高頻評語貼紙：
              </span>
              {stats.topComments.length > 0 ? (
                stats.topComments.map(([label, count]) => (
                  <span
                    key={label}
                    className="inline-flex items-center gap-1 rounded-[7px] border border-[#CFDCD4] bg-[#EDF3EF] px-2.5 py-0.5 text-xs font-bold text-[#2F4A39]"
                  >
                    <span>{label}</span>
                    <span className="rounded bg-white/80 px-1.5 py-0.2 text-[10px] font-black text-[#4A6B57]">
                      ×{count}
                    </span>
                  </span>
                ))
              ) : (
                <span className="text-[11px] font-medium text-[#8C7A6B]">
                  暫未有文字評語貼紙紀錄（於批改頁貼上評語貼紙或「□ 錯別字框」後會自動累計）
                </span>
              )}
            </div>
          </div>

          {/* 1.5 全學期手寫錯字牆（自動從每個 □ 錯別字框裁切出學生手寫原字，零 AI、零成本） */}
          {stats.allTypoCrops.length > 0 && (
            <div className="rounded-2xl border border-[#E8C5BE] bg-[#FCF8F7] p-4">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex h-5 w-5 items-center justify-center rounded border-2 border-[#C83E2B] text-[10px] font-black text-[#C83E2B]">
                    □
                  </span>
                  <h3 className="text-xs font-extrabold text-[#7F291D]">
                    全學期手寫錯字牆（共 {stats.allTypoCrops.length} 個 · 點擊可跳回原卷）
                  </h3>
                </div>
                <button
                  type="button"
                  disabled={Boolean(exportingTypoWallMsg)}
                  onClick={() => void handleExportTypoWallPdf()}
                  title="匯出 A4 個人錯別字檢討牆 PDF（每格附「正字：＿＿＿」練習線，適合派給學生重溫或家長日展示）"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#B55647] px-2.5 py-1 text-[11px] font-bold text-white shadow-2xs transition hover:bg-[#9D4638] disabled:opacity-50"
                >
                  {exportingTypoWallMsg ? (
                    <Loader2 className="h-3 w-3 animate-spin" />
                  ) : (
                    <Download className="h-3 w-3" />
                  )}
                  <span>{exportingTypoWallMsg || '匯出錯字牆 PDF（附正字練習線）'}</span>
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-5 md:grid-cols-6">
                {stats.allTypoCrops.slice(0, 24).map((tc) => (
                  <button
                    key={tc.id}
                    type="button"
                    onClick={() => onOpenStudentInLesson(tc.bundle, tc.studentId)}
                    title={`點擊打開《${tc.lessonTitle}》查看原句`}
                    className="group flex flex-col overflow-hidden rounded-xl border border-[#E8C5BE] bg-white p-1 text-left shadow-2xs transition hover:-translate-y-0.5 hover:border-[#C83E2B] hover:shadow-sm"
                  >
                    <div className="relative w-full overflow-hidden rounded-lg bg-white">
                      <LivePageThumbnail
                        page={tc.page}
                        baseImageUrlOverride={tc.pd.customBaseImageUrl}
                        studentStrokes={tc.pd.studentStrokes}
                        feedbackStrokes={tc.pd.feedbackStrokes}
                        correctionStrokes={tc.pd.correctionStrokes}
                        cropZone={tc.cropZone}
                        highRes
                        className="w-full"
                      />
                      {/* 中央淡紅指示框提示被框住的錯字位置 */}
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute top-1/2 left-1/2 h-[44%] w-[44%] -translate-x-1/2 -translate-y-1/2 rounded-[3px] border border-[#C83E2B]/70"
                      />
                    </div>
                    <div className="mt-1 truncate px-0.5 text-[10px] font-bold text-[#57534E] group-hover:text-[#B55647]">
                      {tc.lessonTitle}
                    </div>
                  </button>
                ))}
              </div>
              {stats.allTypoCrops.length > 24 && (
                <p className="mt-2 text-right text-[10px] font-semibold text-[#9C5B52]">
                  顯示最近 24 個錯字截圖（全學期共 {stats.allTypoCrops.length} 個）
                </p>
              )}
            </div>
          )}

          {/* 2. 全學期分數走勢圖（純輕量 SVG） */}
          <div className="rounded-2xl border border-[#E6E5DF] bg-white p-4">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-[#272A27]">📈 歷次功課得分率走勢（%）</h3>
              {hoveredChartIdx !== null && svgCoords[hoveredChartIdx] && (
                <span className="rounded-lg bg-[#EBF2F7] px-2.5 py-0.5 text-[11px] font-bold text-[#355570]">
                  {svgCoords[hoveredChartIdx].title}：{svgCoords[hoveredChartIdx].score}/
                  {svgCoords[hoveredChartIdx].maxScore}（{svgCoords[hoveredChartIdx].pct}%）
                </span>
              )}
            </div>

            {svgCoords.length === 0 ? (
              <div className="py-8 text-center text-xs font-semibold text-[#8C7A6B]">
                暫未有已計分的功課，老師評分後將自動繪製成績走勢圖。
              </div>
            ) : (
              <div className="w-full overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chartW} ${chartH}`}
                  className="h-40 w-full min-w-[420px]"
                  role="img"
                  aria-label="學生歷次功課得分率走勢圖"
                >
                  {/* 0% / 50% / 100% 輔助線 */}
                  {[0, 50, 100].map((val) => {
                    const y = padT + plotH - (val / 100) * plotH;
                    return (
                      <g key={val}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={chartW - padR}
                          y2={y}
                          stroke="#E6E5DF"
                          strokeDasharray={val === 50 ? '4 4' : undefined}
                          strokeWidth="1"
                        />
                        <text
                          x={padL - 6}
                          y={y + 3}
                          textAnchor="end"
                          fontSize="10"
                          fill="#8C7A6B"
                          fontWeight="600"
                        >
                          {val}%
                        </text>
                      </g>
                    );
                  })}

                  {/* 淡霧藍面積填充與折線 */}
                  {areaPath && <path d={areaPath} fill="#537B9C" fillOpacity="0.10" />}
                  {svgCoords.length >= 2 && (
                    <polyline
                      fill="none"
                      stroke="#537B9C"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={polylinePoints}
                    />
                  )}

                  {/* 各功課節點與標籤 */}
                  {svgCoords.map((pt, idx) => {
                    const isHovered = hoveredChartIdx === idx;
                    const shortTitle =
                      pt.title.length > 7 ? `${pt.title.slice(0, 7)}…` : pt.title;
                    return (
                      <g
                        key={pt.id}
                        onMouseEnter={() => setHoveredChartIdx(idx)}
                        onMouseLeave={() => setHoveredChartIdx(null)}
                        className="cursor-pointer"
                      >
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={isHovered ? 6 : 4.5}
                          fill={pt.pct >= 75 ? '#6E8F7B' : pt.pct >= 50 ? '#537B9C' : '#B55647'}
                          stroke="#FFFFFF"
                          strokeWidth="2"
                        />
                        <text
                          x={pt.x}
                          y={pt.y - 9}
                          textAnchor="middle"
                          fontSize="10"
                          fontWeight="700"
                          fill="#2F3330"
                        >
                          {pt.pct}%
                        </text>
                        <text
                          x={pt.x}
                          y={chartH - 8}
                          textAnchor="middle"
                          fontSize="10"
                          fill="#6E6259"
                        >
                          {shortTitle}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            )}
          </div>

          {/* 3. 時間軸篩選列 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-extrabold text-[#272A27]">
              歷次功課與批改紀錄（共 {filteredTimeline.length} 份）
            </h3>
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: '全部功課' },
                  { id: 'exemplar', label: '⭐ 佳作參考' },
                  { id: 'bookmarked', label: '有書籤' },
                  { id: 'commented', label: '有評語／語音' },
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
                        ? 'border border-[#C2D4E3] bg-[#EBF2F7] text-[#355570]'
                        : 'border border-[#E6E5DF] bg-white text-[#57534E] hover:bg-[#F8F9F7]'
                    }`}
                  >
                    {chip.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. 歷次功課時間軸卡片 */}
          {filteredTimeline.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#DCDCD5] bg-white/80 py-10 text-center text-xs font-semibold text-[#8C7A6B]">
              此篩選條件下未有相關功課紀錄。
            </div>
          ) : (
            <div className="space-y-3">
              {filteredTimeline.map((item) => (
                <div
                  key={item.bundle.lesson.id}
                  className="rounded-2xl border border-[#E6E5DF] bg-white p-4 shadow-2xs transition hover:border-[#C2D4E3]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold text-[#1C1917]">
                          {item.bundle.lesson.title}
                        </span>
                        <span className="rounded-md bg-[#F4F3EF] px-2 py-0.5 font-mono text-[10px] font-bold text-[#5C605C]">
                          {item.bundle.lesson.workCode}
                        </span>
                        <span className="text-[11px] font-medium text-[#8C7A6B]">
                          {formatShortDate(item.bundle.lesson.createdAt)}
                        </span>
                      </div>

                      {/* 分數條與狀態 */}
                      <div className="mt-2 flex flex-wrap items-center gap-2.5">
                        {item.score !== null ? (
                          <span className="inline-flex items-center gap-1 rounded-lg bg-[#EDF3EF] px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-[#3F5F4B] ring-1 ring-[#CFDCD4]">
                            {item.score}
                            {item.maxScore > 0 ? ` / ${item.maxScore}` : ' 分'}
                            {item.pct !== null ? `（${item.pct}%）` : ''}
                          </span>
                        ) : item.submitted ? (
                          <span className="rounded-lg bg-[#F4F3EF] px-2.5 py-0.5 text-xs font-bold text-[#5C605C]">
                            已繳交 · 未評分
                          </span>
                        ) : (
                          <span className="rounded-lg bg-[#FCF6F5] px-2.5 py-0.5 text-xs font-bold text-[#B55647]">
                            尚未繳交
                          </span>
                        )}

                        {item.bookmarks.map((bk) => {
                          const def = getStickerDefinition(bk.presetId);
                          return (
                            <span
                              key={bk.id}
                              style={{
                                color: def?.color ?? '#355570',
                                backgroundColor: def?.bg ?? '#EEF3F7',
                                borderColor: def?.border ?? '#CAD8E4',
                              }}
                              className="rounded-[6px] border px-2 py-0.5 text-[11px] font-extrabold"
                            >
                              {bk.label}
                            </span>
                          );
                        })}
                      </div>
                    </div>

                    {/* 快捷動作：唯讀查卷 ／ 進入批改 */}
                    {item.student && (
                      <div className="flex shrink-0 items-center gap-1.5">
                        {item.previewUrl && (
                          <a
                            href={item.previewUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-[8px] border border-[#DCDCD5] bg-white px-2.5 py-1.5 text-xs font-bold text-[#2F3330] transition hover:border-[#BDBDB4] hover:bg-[#F7F7F4]"
                          >
                            <ExternalLink className="h-3.5 w-3.5 text-[#537B9C]" />
                            唯讀查卷
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenStudentInLesson(item.bundle, item.student!.id);
                          }}
                          className="inline-flex items-center gap-1 rounded-[8px] border border-[#C2D4E3] bg-[#EBF2F7] px-2.5 py-1.5 text-xs font-bold text-[#355570] transition hover:bg-[#DFEAF2]"
                        >
                          <PenTool className="h-3.5 w-3.5" />
                          進入批改
                        </button>
                      </div>
                    )}
                  </div>

                  {/* 氣泡評語與語音播放器列表 */}
                  {item.pins.length > 0 && (
                    <div className="mt-3 space-y-2 border-t border-[#F0EFEA] pt-3">
                      {item.pins.map((pin, pIdx) => (
                        <div
                          key={pin.id}
                          className="rounded-xl border border-[#E6E5DF] bg-[#F8F9F7] px-3 py-2"
                        >
                          <div className="flex items-center gap-1.5 text-[11px] font-extrabold text-[#B55647]">
                            <MessageSquareText className="h-3.5 w-3.5" />
                            <span>老師評語 #{pIdx + 1}</span>
                            {pin.audioUrl && (
                              <span className="inline-flex items-center gap-1 rounded bg-[#EBF2F7] px-1.5 py-0.5 text-[10px] font-bold text-[#355570]">
                                <Volume2 className="h-3 w-3" />
                                語音 {formatVoiceDuration(pin.audioDurationSec)}
                              </span>
                            )}
                          </div>
                          {pin.label.trim() && (
                            <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-[#272A27]">
                              {pin.label}
                            </p>
                          )}
                          {pin.audioUrl && (
                            <VoiceAudioPlayer src={pin.audioUrl} className="mt-1.5 max-w-md" />
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
