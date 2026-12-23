import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import type { StudentDoc } from '../types';
import {
  extractReportFilesFromUpload,
  matchReportFilesToStudents,
} from './batchImport';

async function makeDummyPdfBytes(pageCount: number): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  for (let i = 0; i < pageCount; i++) {
    doc.addPage([595, 842]);
  }
  return doc.save();
}

describe('TheFullCup ZIP → Alula per-student personal report matcher', () => {
  it('extracts individual student PDFs from a TheFullCup ZIP and skips merged booklets / __MACOSX', async () => {
    const zip = new JSZip();
    const pdf2p = await makeDummyPdfBytes(2);
    const pdf1p = await makeDummyPdfBytes(1);

    // 模擬呼吸片語 ZIP 工坊標準輸出結構
    zip.file('個別學生報告卡/5A_01號_陳憫華_寫作評估.pdf', pdf2p);
    zip.file('個別學生報告卡/5A_02號_林詩雅_寫作評估.pdf', pdf2p);
    zip.file('個別學生報告卡/5203_張志豪_寫作評估.pdf', pdf1p);
    zip.file('個別學生報告卡/5A_04號_未知別名_寫作評估.pdf', pdf1p);
    zip.file('個別學生報告卡/5A_99號_外校插班生_寫作評估.pdf', pdf1p);
    // 應自動略過的雜檔與合訂本
    zip.file('全班評估合訂本_每頁一位（5人）.pdf', pdf2p);
    zip.file('__MACOSX/個別學生報告卡/._5A_01號_陳憫華_寫作評估.pdf', pdf1p);
    zip.file('成績表.xlsx', new Uint8Array([1, 2, 3]));

    const zipBlob = await zip.generateAsync({ type: 'blob' });
    const zipFile = new File([zipBlob], '呼吸片語_5A寫作評估_20261224.zip', {
      type: 'application/zip',
    });

    const extracted = await extractReportFilesFromUpload([zipFile]);
    expect(extracted.map((f) => f.name)).toEqual([
      '5A_01號_陳憫華_寫作評估.pdf',
      '5A_02號_林詩雅_寫作評估.pdf',
      '5A_04號_未知別名_寫作評估.pdf',
      '5A_99號_外校插班生_寫作評估.pdf',
      '5203_張志豪_寫作評估.pdf',
    ]);

    // 模擬 Alula 批次功課內的現有學生（含 4 位學號、2 位班號、中文名、_乙部後綴）
    const now = new Date().toISOString();
    const alulaStudents: StudentDoc[] = [
      {
        id: 'stu_1',
        lessonId: 'les_1',
        studentKey: '01 5201 陳憫華_乙部',
        studentNo: '5201',
        displayName: '陳憫華_乙部',
        needHelp: false,
        updatedAt: now,
      },
      {
        id: 'stu_2',
        lessonId: 'les_1',
        studentKey: '02 5202 林詩雅_乙部',
        studentNo: '5202',
        displayName: '林詩雅_乙部',
        needHelp: false,
        updatedAt: now,
      },
      {
        id: 'stu_3',
        lessonId: 'les_1',
        studentKey: '03 5203 張志豪_乙部',
        studentNo: '5203',
        displayName: '張志豪_乙部',
        needHelp: false,
        updatedAt: now,
      },
      {
        id: 'stu_4',
        lessonId: 'les_1',
        studentKey: '04 5204 黃家欣_乙部',
        studentNo: '5204',
        displayName: '黃家欣_乙部',
        needHelp: false,
        updatedAt: now,
      },
    ];

    const matched = matchReportFilesToStudents(extracted, alulaStudents);

    const byName = new Map(matched.map((m) => [m.fileName, m]));

    // 1. 4 位學號精準配對
    expect(byName.get('5203_張志豪_寫作評估.pdf')).toMatchObject({
      matchedStudentId: 'stu_3',
      matchReason: '4位學號配對',
    });

    // 2. 呼吸片語用 2 位「01號」，Alula 用 4 位「5201 陳憫華_乙部」→ 靠中文姓名精準配對！
    expect(byName.get('5A_01號_陳憫華_寫作評估.pdf')).toMatchObject({
      matchedStudentId: 'stu_1',
      matchReason: '姓名配對',
    });
    expect(byName.get('5A_02號_林詩雅_寫作評估.pdf')).toMatchObject({
      matchedStudentId: 'stu_2',
      matchReason: '姓名配對',
    });

    // 3. 姓名唔同但 04號 對上 5204 尾兩位（唯一命中）→ 靠班號後備配對！
    expect(byName.get('5A_04號_未知別名_寫作評估.pdf')).toMatchObject({
      matchedStudentId: 'stu_4',
      matchReason: '班號配對',
    });

    // 4. 班內冇呢位學生 → 標示「未配對」（唔會亂配錯人！）
    expect(byName.get('5A_99號_外校插班生_寫作評估.pdf')).toMatchObject({
      matchedStudentId: null,
      matchReason: '未配對',
    });
  });
});
