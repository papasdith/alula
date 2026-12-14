import {
  addRosterFolder,
  assignLessonRoster,
  loadRosterRegistry,
  saveRosterRegistry,
  type RosterRegistry,
} from '../rosterStore';
import { documentRepo } from './documentRepo';
import { lessonRepo } from './lessonRepo';
import { studentRepo } from './studentRepo';
import { zoneRepo } from './zoneRepo';

export interface DummySeedStudent {
  studentNo: string;
  name: string;
  email: string;
}

/** 模擬學校 Google Account 學生名單（同一批學生由 25-26 4A 升班至 26-27 5B） */
export const DUMMY_GOOGLE_STUDENTS: readonly DummySeedStudent[] = [
  { studentNo: '01', name: '陳子朗', email: 's202501@school.edu.hk' },
  { studentNo: '02', name: '林詠欣', email: 's202502@school.edu.hk' },
  { studentNo: '03', name: '黃浩然', email: 's202503@school.edu.hk' },
  { studentNo: '04', name: '張家敏', email: 's202504@school.edu.hk' },
  { studentNo: '05', name: '李俊傑', email: 's202505@school.edu.hk' },
];

function createWorksheetPageDataUrl(title: string, subtitle: string): string {
  const width = 1200;
  const height = 1697;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // 溫潤紙底
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // 頂部標題框
  ctx.fillStyle = '#FAF6EE';
  ctx.fillRect(72, 68, width - 144, 150);
  ctx.strokeStyle = '#D6CCBC';
  ctx.lineWidth = 2;
  ctx.strokeRect(72, 68, width - 144, 150);

  ctx.fillStyle = '#1C1917';
  ctx.font = '800 38px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
  ctx.fillText(title, 108, 132);

  ctx.fillStyle = '#6E6259';
  ctx.font = '600 22px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
  ctx.fillText(`${subtitle}    ｜    模擬測試工作紙`, 108, 182);

  // 模擬三道中文題目與作答橫線
  const blocks = [
    { q: '一、解釋文中畫線詞語的意思。（4 分）', y: 290, lines: 4 },
    { q: '二、作者如何運用借景抒情表達內心感受？試結合文本說明。（6 分）', y: 690, lines: 6 },
    { q: '三、就本文主題寫出你的個人體會與反思。（6 分）', y: 1160, lines: 6 },
  ];

  for (const b of blocks) {
    ctx.fillStyle = '#1C1917';
    ctx.font = '700 26px -apple-system, BlinkMacSystemFont, "PingFang HK", "Noto Sans TC", sans-serif';
    ctx.fillText(b.q, 80, b.y);

    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < b.lines; i++) {
      const ly = b.y + 56 + i * 54;
      ctx.beginPath();
      ctx.moveTo(80, ly);
      ctx.lineTo(width - 80, ly);
      ctx.stroke();
    }
  }

  const dataUrl = canvas.toDataURL('image/png');
  canvas.width = 0;
  canvas.height = 0;
  return dataUrl;
}

/**
 * 一鍵建立跨學年模擬功課與學生（含假 Google Account Email、姓名、學號、分數）：
 * - 25-26 4A（舊學年，預設封存示範）：2 份功課
 * - 26-27 5B（本學年，同一批學生升班）：2 份功課
 */
export async function seedCrossYearDummyData(
  onProgress?: (label: string) => void,
): Promise<{ registry: RosterRegistry; createdLessonCount: number }> {
  let reg = loadRosterRegistry();

  const r4A = addRosterFolder(reg, '25-26', '4A', { archived: true, isDummy: true });
  reg = r4A.registry;
  const r5B = addRosterFolder(reg, '26-27', '5B', { archived: false, isDummy: true });
  reg = r5B.registry;

  const specs = [
    {
      rosterId: r4A.created.id,
      rosterLabel: '25-26 4A',
      title: '【模擬】《背影》閱讀理解工作紙',
      codePrefix: 'Y25A',
      scores: [
        [4, 5, 5],
        [3, 6, 5],
        [2, 4, 4],
        [4, 6, 6],
        [3, 3, 4],
      ],
    },
    {
      rosterId: r4A.created.id,
      rosterLabel: '25-26 4A',
      title: '【模擬】中四實用文：早會演講辭',
      codePrefix: 'Y25B',
      scores: [
        [3, 5, 4],
        [4, 5, 6],
        [3, 4, 5],
        [4, 6, 5],
        [2, 3, 3],
      ],
    },
    {
      rosterId: r5B.created.id,
      rosterLabel: '26-27 5B',
      title: '【模擬】《岳陽樓記》語譯與賞析',
      codePrefix: 'Y26A',
      scores: [
        [4, 5, 6],
        [4, 6, 5],
        [3, 4, 5],
        [4, 6, 6],
        [2, 4, 3],
      ],
    },
    {
      rosterId: r5B.created.id,
      rosterLabel: '26-27 5B',
      title: '【模擬】中五議論文寫作練習',
      codePrefix: 'Y26B',
      scores: [
        [3, 6, 5],
        [4, 5, 6],
        [2, 4, 4],
        [4, 5, 6],
        [3, 4, 4],
      ],
    },
  ];

  const createdLessonIds: string[] = [];

  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    onProgress?.(`正在建立模擬功課（${i + 1}/${specs.length}）：${spec.title}`);

    const workCode = await lessonRepo.suggestUniqueWorkCode(spec.codePrefix);
    const lesson = await lessonRepo.createLesson({
      title: spec.title,
      workCode,
    });
    createdLessonIds.push(lesson.id);
    reg = assignLessonRoster(reg, lesson.id, spec.rosterId);

    const dataUrl = createWorksheetPageDataUrl(spec.title, spec.rosterLabel);
    const doc = await documentRepo.addDocument(lesson.id, '答題紙', [
      { dataUrl, width: 1200, height: 1697, sourceName: `${spec.title}.png` },
    ]);

    const ws = await lessonRepo.getLessonWorkspace(lesson.id);
    const firstPage = ws?.pages.find((p) => p.documentId === doc.id) ?? ws?.pages[0];
    if (!firstPage) continue;

    const z1 = await zoneRepo.createZone({
      pageId: firstPage.id,
      documentId: doc.id,
      label: 'Q1',
      maxScore: 4,
      rect: { x: 0.06, y: 0.19, w: 0.88, h: 0.18 },
    });
    const z2 = await zoneRepo.createZone({
      pageId: firstPage.id,
      documentId: doc.id,
      label: 'Q2',
      maxScore: 6,
      rect: { x: 0.06, y: 0.42, w: 0.88, h: 0.24 },
    });
    const z3 = await zoneRepo.createZone({
      pageId: firstPage.id,
      documentId: doc.id,
      label: 'Q3',
      maxScore: 6,
      rect: { x: 0.06, y: 0.70, w: 0.88, h: 0.24 },
    });
    const createdZones = [z1, z2, z3];

    for (let sIdx = 0; sIdx < DUMMY_GOOGLE_STUDENTS.length; sIdx++) {
      const stu = DUMMY_GOOGLE_STUDENTS[sIdx];
      const joined = await studentRepo.joinLessonByCode({
        workCode: lesson.workCode,
        studentNo: stu.studentNo,
        displayName: `${stu.name} (${stu.email})`,
      });
      const scoreTuple = spec.scores[sIdx] ?? [3, 4, 4];
      for (let zIdx = 0; zIdx < createdZones.length; zIdx++) {
        await studentRepo.saveZoneNumericScore({
          studentDocId: joined.studentDocId,
          zoneId: createdZones[zIdx].id,
          numericScore: scoreTuple[zIdx] ?? null,
        });
      }
    }
  }

  reg = saveRosterRegistry({
    ...reg,
    dummyLessonIds: [...reg.dummyLessonIds, ...createdLessonIds],
  });

  return { registry: reg, createdLessonCount: createdLessonIds.length };
}

/** 一鍵刪除所有由模擬生成器建立的跨學年功課與模擬班別資料夾 */
export async function clearCrossYearDummyData(): Promise<{
  registry: RosterRegistry;
  deletedCount: number;
}> {
  const reg = loadRosterRegistry();
  let deletedCount = 0;
  for (const lessonId of reg.dummyLessonIds) {
    try {
      await lessonRepo.deleteLesson(lessonId);
      deletedCount += 1;
    } catch {
      // 該模擬功課可能已被老師手動刪除
    }
  }

  const dummyLessonSet = new Set(reg.dummyLessonIds);
  const dummyRosterSet = new Set(reg.dummyRosterIds);
  const nextMap: Record<string, string> = {};
  for (const [lid, rid] of Object.entries(reg.lessonRosterMap)) {
    if (!dummyLessonSet.has(lid) && !dummyRosterSet.has(rid)) {
      nextMap[lid] = rid;
    }
  }

  const next = saveRosterRegistry({
    rosters: reg.rosters.filter((r) => !dummyRosterSet.has(r.id)),
    lessonRosterMap: nextMap,
    dummyLessonIds: [],
    dummyRosterIds: [],
  });

  return { registry: next, deletedCount };
}
