import type {
  AnswerZone,
  Lesson,
  LessonDocument,
  Page,
  ScoreRecord,
  Stroke,
  StudentDoc,
  StudentPageData,
} from '../types';

export interface LocalWorkspaceStoreData {
  lessons: Lesson[];
  documents: LessonDocument[];
  pages: Page[];
  zones: AnswerZone[];
  studentDocs: StudentDoc[];
  studentPageData: StudentPageData[];
  scoreRecords: ScoreRecord[];
}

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

  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 3;
  ctx.strokeRect(36, 36, w - 72, h - 72);

  if (kind === 'reading') {
    ctx.fillStyle = '#E8EEF5';
    ctx.fillRect(72, 70, w - 144, 118);
    ctx.fillStyle = '#1E3A5F';
    ctx.font = 'bold 38px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText('中三級中國語文科 · 閱讀材料', 100, 124);
    ctx.fillStyle = '#335780';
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

    ctx.fillStyle = '#1c2430';
    ctx.font = '30px "PingFang TC", "Noto Sans TC", sans-serif';
    let y = 268;
    for (const line of paragraphs) {
      ctx.fillText(line, 96, y);
      y += 66;
    }
  } else {
    ctx.fillStyle = '#EEF5F0';
    ctx.fillRect(72, 70, w - 144, 118);
    ctx.fillStyle = '#1E3A5F';
    ctx.font = 'bold 38px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText('中三級中國語文科 · 閱讀理解答題紙', 100, 124);
    ctx.fillStyle = '#2D6A4F';
    ctx.font = '24px "PingFang TC", "Noto Sans TC", sans-serif';
    ctx.fillText(`單元二：《背影》人物描寫分析　　第 ${pageNum} 頁`, 100, 168);

    ctx.fillStyle = '#1c2430';
    ctx.font = 'bold 28px "PingFang TC", "Noto Sans TC", sans-serif';
    if (pageNum === 1) {
      ctx.fillText('1. 試分析作者如何運用「動作描寫」刻畫父親攀爬月台的艱辛。（4分）', 92, 260);
      drawAnswerLines(ctx, 92, 330, w - 92, 5, 72);
      ctx.fillText('2. 承上題，為何作者看見父親的背影便「淚很快地流下來」？（6分）', 92, 820);
      drawAnswerLines(ctx, 92, 890, w - 92, 7, 72);
    } else {
      ctx.fillText('3. 結合全文，談談你對「父愛往往藏於細微處」的體會。（5分）', 92, 260);
      drawAnswerLines(ctx, 92, 330, w - 92, 12, 84);
    }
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
  ctx.strokeStyle = '#d1d5db';
  ctx.lineWidth = 2;
  for (let i = 0; i < count; i++) {
    const y = startY + i * gap;
    ctx.beginPath();
    ctx.moveTo(x1, y);
    ctx.lineTo(x2, y);
    ctx.stroke();
  }
}

function makeWaveStroke(
  id: string,
  x1: number,
  x2: number,
  y: number,
  color = '#1E3A5F',
  widthRatio = 0.0028,
): Stroke {
  const steps = 14;
  const points = Array.from({ length: steps }, (_, i) => {
    const t = i / (steps - 1);
    return {
      x: x1 + (x2 - x1) * t,
      y: y + Math.sin(t * Math.PI * 3) * 0.0024,
      pressure: 0.65,
    };
  });
  return { id, kind: 'pen', color, widthRatio, opacity: 0.92, points, createdAt: Date.now() };
}

export function buildDemoStudentWork(
  pageW1 = 'page_demo_w1',
  pageW2 = 'page_demo_w2',
  pageR1 = 'page_demo_r1',
): { studentPageData: StudentPageData[]; scoreRecords: ScoreRecord[] } {
  const now = new Date().toISOString();
  const ts = Date.now();

  const studentPageData: StudentPageData[] = [
    // 01 陳小明：已有部分老師紅筆劃線＋佳句＋✓·，方便即場試「選取筆跡刪除／改分」
    {
      id: 'spd_01_w1',
      studentDocId: 'stu_01',
      pageId: pageW1,
      studentStrokes: [
        makeWaveStroke('stu01_s1', 0.1, 0.36, 0.242, '#1E3A5F'),
        makeWaveStroke('stu01_s2', 0.1, 0.44, 0.568, '#1E3A5F'),
      ],
      studentTexts: [
        {
          id: 'stu01_t1',
          x: 0.09,
          y: 0.19,
          w: 0.78,
          text: '作者用了「攀」、「縮」和「微傾」三個動詞，寫出父親身體肥胖、爬月台十分吃力，表現出父親不顧辛勞為兒子買橘子的父愛。',
          fontSizeRatio: 0.021,
          color: '#1E3A5F',
          createdAt: ts,
          updatedAt: ts,
        },
        {
          id: 'stu01_t2',
          x: 0.09,
          y: 0.52,
          w: 0.78,
          text: '因為作者之前覺得爸爸很「迂」，但看見爸爸吃力地爬過月台替自己買橘子，心裏既感動又感到十分愧疚，所以很快流下眼淚。',
          fontSizeRatio: 0.021,
          color: '#1E3A5F',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      feedbackStrokes: [
        makeWaveStroke('fb01_s1', 0.18, 0.43, 0.228, '#D9381E', 0.0034),
      ],
      feedbackTexts: [],
      stickers: [
        { id: 'stk_01_tick', presetId: 'sym_tick', category: 'symbol', label: '✓', x: 0.87, y: 0.22, createdAt: ts },
        { id: 'stk_01_good', presetId: 'tag_exemplar', category: 'tag', label: '⭐ 佳作參考', x: 0.8, y: 0.56, createdAt: ts },
      ],
      pageThumbUrl: null,
      updatedAt: now,
    },
    {
      id: 'spd_01_w2',
      studentDocId: 'stu_01',
      pageId: pageW2,
      studentStrokes: [],
      studentTexts: [
        {
          id: 'stu01_t3',
          x: 0.09,
          y: 0.2,
          w: 0.8,
          text: '父親嘴上不多言，卻細心替兒子買橘子、叮囑茶房，讓我也想起爸爸每天清晨默默準備早餐的背影。',
          fontSizeRatio: 0.021,
          color: '#1E3A5F',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      feedbackStrokes: [],
      feedbackTexts: [],
      stickers: [],
      pageThumbUrl: null,
      updatedAt: now,
    },
    {
      id: 'spd_01_r1',
      studentDocId: 'stu_01',
      pageId: pageR1,
      studentStrokes: [
        {
          id: 'stu01_hl1',
          kind: 'highlighter',
          color: '#EAB308',
          widthRatio: 0.018,
          opacity: 0.35,
          points: [{ x: 0.18, y: 0.42 }, { x: 0.72, y: 0.42 }],
          createdAt: ts,
        },
      ],
      studentTexts: [],
      feedbackStrokes: [],
      feedbackTexts: [],
      stickers: [],
      pageThumbUrl: null,
      updatedAt: now,
    },
    // 02 林詩雅：高分佳作示範（✓✓ + 滿分）
    {
      id: 'spd_02_w1',
      studentDocId: 'stu_02',
      pageId: pageW1,
      studentStrokes: [makeWaveStroke('stu02_s1', 0.1, 0.5, 0.28, '#1C2430')],
      studentTexts: [
        {
          id: 'stu02_t1',
          x: 0.09,
          y: 0.19,
          w: 0.78,
          text: '作者細緻運用「攀」、「縮」、「向左微傾」等連串動作描寫，具體呈現父親年邁肥胖、攀爬月台時費盡氣力的神態，突出深沉而含蓄的父愛。',
          fontSizeRatio: 0.021,
          color: '#1C2430',
          createdAt: ts,
          updatedAt: ts,
        },
        {
          id: 'stu02_t2',
          x: 0.09,
          y: 0.52,
          w: 0.78,
          text: '第一，作者深感愧疚，後悔早前暗笑父親迂腐；第二，體會父親無私關愛而感動；第三，見父親背影衰老蹣跚，油然而生心酸與擔憂。',
          fontSizeRatio: 0.021,
          color: '#1C2430',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      feedbackStrokes: [makeWaveStroke('fb02_s1', 0.12, 0.55, 0.255, '#D9381E', 0.0034)],
      feedbackTexts: [],
      stickers: [
        { id: 'stk_02_dtick', presetId: 'sym_double_tick', category: 'symbol', label: '✓✓', x: 0.87, y: 0.21, createdAt: ts },
        { id: 'stk_02_good', presetId: 'tag_exemplar', category: 'tag', label: '⭐ 佳作參考', x: 0.82, y: 0.55, createdAt: ts },
      ],
      pageThumbUrl: null,
      updatedAt: now,
    },
    // 03 張志豪：舉手求助中，答題未完整（△ + 需跟進）
    {
      id: 'spd_03_w1',
      studentDocId: 'stu_03',
      pageId: pageW1,
      studentStrokes: [makeWaveStroke('stu03_s1', 0.1, 0.31, 0.24, '#1E3A5F')],
      studentTexts: [
        {
          id: 'stu03_t1',
          x: 0.09,
          y: 0.19,
          w: 0.78,
          text: '父親爬上月台的時候很辛苦，因為他是一個胖子，要買橘子給作者。',
          fontSizeRatio: 0.021,
          color: '#1E3A5F',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      feedbackStrokes: [],
      feedbackTexts: [],
      stickers: [
        { id: 'stk_03_tri', presetId: 'sym_triangle', category: 'symbol', label: '△', x: 0.87, y: 0.22, createdAt: ts },
        { id: 'stk_03_help', presetId: 'tag_reexplain', category: 'tag', label: '🔍 需再講解', x: 0.79, y: 0.29, createdAt: ts },
      ],
      pageThumbUrl: null,
      updatedAt: now,
    },
    // 04 陳大文：含錯別字標籤示例（✓· + 錯別字）
    {
      id: 'spd_04_w1',
      studentDocId: 'stu_04',
      pageId: pageW1,
      studentStrokes: [makeWaveStroke('stu04_s1', 0.1, 0.42, 0.56, '#1C2430')],
      studentTexts: [
        {
          id: 'stu04_t1',
          x: 0.09,
          y: 0.19,
          w: 0.78,
          text: '文中使用「攀著」、「向上縮」、「微傾」描寫父親爬月台的過程，反映父親行動不便卻依然努力為兒子買桔子。',
          fontSizeRatio: 0.021,
          color: '#1C2430',
          createdAt: ts,
          updatedAt: ts,
        },
        {
          id: 'stu04_t2',
          x: 0.09,
          y: 0.52,
          w: 0.78,
          text: '作者被父親默默付出的愛感動，同時反思自己之前自以為聰明的態度，感到自責和心酸。',
          fontSizeRatio: 0.021,
          color: '#1C2430',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      feedbackStrokes: [],
      feedbackTexts: [],
      stickers: [
        { id: 'stk_04_tri', presetId: 'sym_triangle', category: 'symbol', label: '△', x: 0.87, y: 0.21, createdAt: ts },
        { id: 'stk_04_typo', presetId: 'tag_common_err', category: 'tag', label: '📌 常見錯誤', x: 0.69, y: 0.25, createdAt: ts },
      ],
      pageThumbUrl: null,
      updatedAt: now,
    },
    // 05 黃家欣：尚未批改（方便老師親手由零試批改）
    {
      id: 'spd_05_w1',
      studentDocId: 'stu_05',
      pageId: pageW1,
      studentStrokes: [],
      studentTexts: [
        {
          id: 'stu05_t1',
          x: 0.09,
          y: 0.19,
          w: 0.78,
          text: '朱自清以「攀」、「縮」、「微傾」三個精準動詞，勾勒出父親笨拙卻拼盡全力的背影，深化父愛主題。',
          fontSizeRatio: 0.021,
          color: '#1E3A5F',
          createdAt: ts,
          updatedAt: ts,
        },
        {
          id: 'stu05_t2',
          x: 0.09,
          y: 0.52,
          w: 0.78,
          text: '作者既為父親不辭勞苦而感動，也因昔日嫌棄父親「迂」而深感愧疚，並流露對父親年老體衰的憂慮。',
          fontSizeRatio: 0.021,
          color: '#1E3A5F',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      feedbackStrokes: [],
      feedbackTexts: [],
      stickers: [],
      pageThumbUrl: null,
      updatedAt: now,
    },
    // 06 李浩然：舉手求助中、未作答 Q2（供 Phase 4 篩選「求助中 / 未作答」）
    {
      id: 'spd_06_w1',
      studentDocId: 'stu_06',
      pageId: pageW1,
      studentStrokes: [makeWaveStroke('stu06_s1', 0.1, 0.28, 0.23, '#1E3A5F')],
      studentTexts: [
        {
          id: 'stu06_t1',
          x: 0.09,
          y: 0.19,
          w: 0.78,
          text: '父親用兩手攀著上面、兩腳向上縮，顯出很努力的樣子。',
          fontSizeRatio: 0.021,
          color: '#1E3A5F',
          createdAt: ts,
          updatedAt: ts,
        },
      ],
      feedbackStrokes: [],
      feedbackTexts: [],
      stickers: [],
      pageThumbUrl: null,
      updatedAt: now,
    },
  ];

  const scoreRecords: ScoreRecord[] = [
    { id: 'scr_01_q1', studentDocId: 'stu_01', zoneId: 'zone_demo_q1', numericScore: 3, zoneThumbUrl: null, status: 'confirmed', updatedAt: now },
    { id: 'scr_01_q2', studentDocId: 'stu_01', zoneId: 'zone_demo_q2', numericScore: 4, zoneThumbUrl: null, status: 'confirmed', updatedAt: now },
    { id: 'scr_02_q1', studentDocId: 'stu_02', zoneId: 'zone_demo_q1', numericScore: 4, zoneThumbUrl: null, status: 'confirmed', updatedAt: now },
    { id: 'scr_02_q2', studentDocId: 'stu_02', zoneId: 'zone_demo_q2', numericScore: 6, zoneThumbUrl: null, status: 'confirmed', updatedAt: now },
    { id: 'scr_04_q1', studentDocId: 'stu_04', zoneId: 'zone_demo_q1', numericScore: 3.5, zoneThumbUrl: null, status: 'confirmed', updatedAt: now },
  ];

  return { studentPageData, scoreRecords };
}

/** 集中單一豐富示範功課（CHI-842），內含完整 DSE Markdown 評分表、參考答案與 6 位學生模擬卷面 */
export function buildInitialDemoStoreData(): LocalWorkspaceStoreData {
  const now = new Date().toISOString();
  const lesson1Id = 'lesson_demo_chi842';

  const doc1Reading = 'doc_demo_reading';
  const doc1Worksheet = 'doc_demo_worksheet';

  const pageR1 = 'page_demo_r1';
  const pageR2 = 'page_demo_r2';
  const pageW1 = 'page_demo_w1';
  const pageW2 = 'page_demo_w2';

  const demoWork = buildDemoStudentWork(pageW1, pageW2, pageR1);

  return {
    lessons: [
      {
        id: lesson1Id,
        teacherId: 'local_teacher',
        workCode: 'CHI-842',
        title: '中三級《背影》閱讀理解與人物描寫',
        archived: false,
        customComments: [],
        customScoreStamps: [],
        customBookmarkTags: [],
        createdAt: now,
        updatedAt: now,
      },
    ],
    documents: [
      { id: doc1Reading, lessonId: lesson1Id, title: '閱讀材料《背影》', sortOrder: 0, createdAt: now },
      { id: doc1Worksheet, lessonId: lesson1Id, title: '答題紙（人物描寫）', sortOrder: 1, createdAt: now },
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
        id: pageW2,
        documentId: doc1Worksheet,
        sortOrder: 1,
        baseImageUrl: createSampleWorksheetImage('worksheet', 2),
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
        h: 0.24,
        sortOrder: 0,
        markingScheme: {
          text: '### DSE 動作描寫評分準則（滿分 4 分）\n\n| 得分 | 評分準則 |\n| --- | --- |\n| **4 分** | 準確引用 **「攀」、「縮」、「微傾」** 等動詞，並深入闡釋父親行動不便仍竭力買橘的深沉父愛。 |\n| **2–3 分** | 能引用相關動詞，並略為說明父親爬月台的艱辛，惟分析尚欠深入。 |\n| **1 分** | 僅抄錄原文句子或泛泛而談「父親很辛苦」，未點出動作描寫手法。 |\n| **0 分** | 錯誤理解或未有作答。 |',
          modelAnswer: '作者細緻選用「**攀**」、「**縮**」、「**向左微傾**」等精準動詞，生動刻畫父親身軀肥胖、行動不便卻仍竭力翻越月台的吃力情態，以克制白描的動作描寫，深刻突顯父親無微不至的愛子之情。',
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
          text: '### 情感分析評分準則（滿分 6 分）\n\n| 情感層次 | 給分要點 | 滿分 |\n| --- | --- | --- |\n| **愧疚自責** | 回想早前暗笑父親「迂」、自以為聰明，此刻深感懊悔 | 2 分 |\n| **深受感動** | 目睹父親不辭勞苦為自己買橘子，體會深沉父愛 | 2 分 |\n| **心酸擔憂** | 見父親年邁肥胖、步履蹣跚，擔心其日後身體狀況 | 2 分 |',
          modelAnswer: '作者流淚蘊含三重情感：\n- **愧疚**：反省自己先前嫌棄父親「迂腐」、自以為聰明的幼稚。\n- **感動**：親眼看見父親冒著困難為自己奔波買橘，感受到深厚無私的父愛。\n- **心酸與擔憂**：目睹父親年邁肥胖的背影步履艱難，對父親的衰老與離別倍感傷感。',
        },
      },
      {
        id: 'zone_demo_q3',
        pageId: pageW2,
        documentId: doc1Worksheet,
        label: 'Q3',
        maxScore: 5,
        x: 0.06,
        y: 0.16,
        w: 0.88,
        h: 0.52,
        sortOrder: 2,
        markingScheme: {
          text: '### 深層體會與個人反思（滿分 5 分）\n\n| 得分 | 評分準則 |\n| --- | --- |\n| **4–5 分** | 緊扣原文細微舉動（如買橘、囑咐茶房），並結合具體生活經歷，體會真摯深刻。 |\n| **2–3 分** | 能略提原文細節並分享生活例子，惟扣連稍欠緊密。 |\n| **1 分** | 僅空泛抒情，未結合文章內容。 |',
          modelAnswer: '《背影》中父親並無華麗言辭，只是默默揀選座位、囑咐茶房、翻越月台買橘子，正反映中國傳統父愛含蓄深沉、藏於日常細微處的特質。',
        },
      },
    ],
    studentDocs: [
      { id: 'stu_01', lessonId: lesson1Id, studentKey: '01 陳小明', studentNo: '01', displayName: '陳小明', needHelp: false, updatedAt: now },
      { id: 'stu_02', lessonId: lesson1Id, studentKey: '02 林詩雅', studentNo: '02', displayName: '林詩雅', needHelp: false, updatedAt: now },
      { id: 'stu_03', lessonId: lesson1Id, studentKey: '03 張志豪', studentNo: '03', displayName: '張志豪', needHelp: true, updatedAt: now },
      { id: 'stu_04', lessonId: lesson1Id, studentKey: '04 陳大文', studentNo: '04', displayName: '陳大文', needHelp: false, updatedAt: now },
      { id: 'stu_05', lessonId: lesson1Id, studentKey: '05 黃家欣', studentNo: '05', displayName: '黃家欣', needHelp: false, updatedAt: now },
      { id: 'stu_06', lessonId: lesson1Id, studentKey: '06 李浩然', studentNo: '06', displayName: '李浩然', needHelp: true, updatedAt: now },
    ],
    studentPageData: demoWork.studentPageData,
    scoreRecords: demoWork.scoreRecords,
  };
}
