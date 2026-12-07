import type {
  AnswerZone,
  Lesson,
  LessonDocument,
  Page,
  StudentDoc,
} from '@/core';

export interface LocalWorkspaceStoreData {
  lessons: Lesson[];
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  studentDocs: StudentDoc[];
}

/** 繪製高解像度中文科示範底圖（A4 比例 1240x1754） */
function createSampleWorksheetImage(kind: 'reading' | 'worksheet', pageNum: number): string {
  const w = 1240;
  const h = 1754;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, w - 72, h - 72);

  if (kind === 'reading') {
    ctx.fillStyle = '#eef2ff';
    ctx.fillRect(72, 70, w - 144, 118);
    ctx.fillStyle = '#312e81';
    ctx.font = 'bold 38px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText('中三級中國語文科 · 閱讀材料', 100, 124);
    ctx.fillStyle = '#4f46e5';
    ctx.font = '24px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText(`篇目：《背影》朱自清（節錄）　　第 ${pageNum} 頁`, 100, 168);

    const paragraphs =
      pageNum === 1
        ? [
            '　　我說道：「爸爸，你走吧。」他往車外看了看說：「我買幾個橘子去。',
            '你就在此地，不要走動。」我看那邊月台的柵欄外有幾個賣東西的等著顧客。',
            '走到那邊月台，須穿過鐵道，須跳下去又爬上去。父親是一個胖子，走過去',
            '自然要費事些。我本來要去的，他不肯，只好讓他去。',
            '',
            '　　我看見他戴著黑布小帽，穿著黑布大馬褂，深青布棉袍，蹣跚地走到鐵',
            '道邊，慢慢探身下去，尚不大難。可是他穿過鐵道，要爬上那邊月台，就不',
            '容易了。他用兩手攀著上面，兩腳再向上縮；他肥胖的身子向左微傾，顯出',
            '努力的樣子。這時我看見他的背影，我的淚很快地流下來了。',
          ]
        : [
            '　　過鐵道時，他先將橘子散放在地上，自己慢慢爬下，再抱起橘子走。到',
            '這邊時，我趕緊去攙他。他和我走到車上，將橘子一股腦兒放在我的皮大衣',
            '上。於是撲撲衣上的泥土，心裏很輕鬆似的。過一會說：「我走了，到那邊',
            '來信！」我望著他走出去。他走了幾步，回過頭看見我，說：「進去吧，裏',
            '邊沒人。」等他的背影混入來來往往的人裏，再找不著了，我便進來坐下，',
            '我的眼淚又來了。',
          ];

    ctx.fillStyle = '#1e293b';
    ctx.font = '30px "PingFang TC", "Noto Sans TC", sans-serif';
    let y = 268;
    for (const line of paragraphs) {
      ctx.fillText(line, 96, y);
      y += 66;
    }
  } else {
    ctx.fillStyle = '#ecfdf5';
    ctx.fillRect(72, 70, w - 144, 118);
    ctx.fillStyle = '#065f46';
    ctx.font = 'bold 38px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText('中三級中國語文科 · 閱讀理解答題紙', 100, 124);
    ctx.fillStyle = '#059669';
    ctx.font = '24px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText(`單元二：《背影》人物描寫分析　　第 ${pageNum} 頁`, 100, 168);

    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 28px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText('1. 試分析作者如何運用「動作描寫」刻畫父親攀爬月台的艱辛。（4分）', 92, 260);
    drawAnswerLines(ctx, 92, 330, w - 92, 5, 72);

    ctx.fillText('2. 承上題，為何作者看見父親的背影便「淚很快地流下來」？（6分）', 92, 820);
    drawAnswerLines(ctx, 92, 890, w - 92, 7, 72);
  }

  ctx.fillStyle = '#94a3b8';
  ctx.font = '20px sans-serif';
  ctx.fillText(`第 ${pageNum} 頁`, w - 150, h - 64);

  const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

function drawAnswerLines(
  ctx: CanvasRenderingContext2D,
  x1: number,
  startY: number,
  x2: number,
  count: number,
  gap: number,
): void {
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 2;
  for (let i = 0; i < count; i++) {
    const y = startY + i * gap;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
  }
}

export function buildInitialDemoStoreData(): LocalWorkspaceStoreData {
  const now = new Date().toISOString();
  const lesson1Id = 'lesson_demo_chi842';
  const lesson2Id = 'lesson_demo_dse305';

  const doc1Reading = 'doc_demo_reading';
  const doc1Worksheet = 'doc_demo_worksheet';
  const doc2Worksheet = 'doc_demo_dse_q';

  const pageR1 = 'page_demo_r1';
  const pageR2 = 'page_demo_r2';
  const pageW1 = 'page_demo_w1';
  const pageDse1 = 'page_demo_dse1';

  return {
    lessons: [
      {
        id: lesson1Id,
        teacherId: 'local_teacher',
        workCode: 'CHI-842',
        title: '中三級《背影》閱讀理解與人物描寫',
        archived: false,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: lesson2Id,
        teacherId: 'local_teacher',
        workCode: 'DSE-305',
        title: '中五級白話文閱讀卷（模擬練習一）',
        archived: false,
        createdAt: now,
        updatedAt: now,
      },
    ],
    documents: [
      { id: doc1Reading, lessonId: lesson1Id, title: '閱讀材料《背影》', sortOrder: 0, createdAt: now },
      { id: doc1Worksheet, lessonId: lesson1Id, title: '答題紙（人物描寫）', sortOrder: 1, createdAt: now },
      { id: doc2Worksheet, lessonId: lesson2Id, title: 'DSE 閱讀理解答題簿', sortOrder: 0, createdAt: now },
    ],
    pages: [
      {
        id: pageR1,
        documentId: doc1Reading,
        sortOrder: 0,
        baseImageUrl: createSampleWorksheetImage('reading', 1),
        width: 1240,
        height: 1754,
        masterStrokes: [],
        masterTexts: [],
      },
      {
        id: pageR2,
        documentId: doc1Reading,
        sortOrder: 1,
        baseImageUrl: createSampleWorksheetImage('reading', 2),
        width: 1240,
        height: 1754,
        masterStrokes: [],
        masterTexts: [],
      },
      {
        id: pageW1,
        documentId: doc1Worksheet,
        sortOrder: 0,
        baseImageUrl: createSampleWorksheetImage('worksheet', 1),
        width: 1240,
        height: 1754,
        masterStrokes: [],
        masterTexts: [],
      },
      {
        id: pageDse1,
        documentId: doc2Worksheet,
        sortOrder: 0,
        baseImageUrl: createSampleWorksheetImage('worksheet', 1),
        width: 1240,
        height: 1754,
        masterStrokes: [],
        masterTexts: [],
      },
    ],
    zones: [
      {
        id: 'zone_demo_q1',
        pageId: pageW1,
        documentId: doc1Worksheet,
        label: 'Q1',
        maxScore: 4,
        x: 0.06,
        y: 0.16,
        w: 0.88,
        h: 0.25,
        sortOrder: 0,
        markingScheme: {
          text: '【評分準則（4分）】\n1. 準確引用動詞「攀」、「縮」、「微傾」（2分；只舉一例給1分）\n2. 具體說明父親身軀肥胖、行動不便卻仍竭力攀爬月台，突顯其愛子心切（2分）。',
        },
      },
      {
        id: 'zone_demo_q2',
        pageId: pageW1,
        documentId: doc1Worksheet,
        label: 'Q2',
        maxScore: 6,
        x: 0.06,
        y: 0.48,
        w: 0.88,
        h: 0.34,
        sortOrder: 1,
        markingScheme: {
          text: '【評分準則（6分）】\n1. 愧疚之情：此前暗笑父親「迂」、自以為聰明，此刻深感自責（2分）。\n2. 感動之情：目睹父親不辭勞苦為自己買橘子，體會深沉父愛（2分）。\n3. 擔憂／心酸：見父親年邁肥胖、步履蹣跚，擔心其身體狀況（2分）。',
        },
      },
    ],
    studentDocs: [
      { id: 'stu_01', lessonId: lesson1Id, studentKey: '01 陳小明', studentNo: '01', displayName: '陳小明', needHelp: false, updatedAt: now },
      { id: 'stu_02', lessonId: lesson1Id, studentKey: '02 林詩雅', studentNo: '02', displayName: '林詩雅', needHelp: false, updatedAt: now },
      { id: 'stu_03', lessonId: lesson1Id, studentKey: '03 張志豪', studentNo: '03', displayName: '張志豪', needHelp: true, updatedAt: now },
      { id: 'stu_04', lessonId: lesson1Id, studentKey: '04 黃家欣', studentNo: '04', displayName: '黃家欣', needHelp: false, updatedAt: now },
    ],
  };
}
