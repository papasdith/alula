import QRCode from 'qrcode';

/**
 * 標準 ISO/IEC 18004 QR Code 編碼器（由 battle-tested `qrcode` 套件驅動，100% 離線可用）：
 * - 確保所有 iPhone / iPad / Android 相機皆可一掃即讀
 */

export interface QrMatrix {
  version: number;
  size: number;
  /** modules[row][col] === true 代表深色格 */
  modules: boolean[][];
}

/** 將任意網址或字串編碼為標準可掃描 QR Code 矩陣 */
export function encodeQrMatrix(text: string): QrMatrix {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const size = qr.modules.size;
  const data = qr.modules.data;
  const modules: boolean[][] = [];
  for (let r = 0; r < size; r++) {
    const row: boolean[] = [];
    for (let c = 0; c < size; c++) {
      row.push(Boolean(data[r * size + c]));
    }
    modules.push(row);
  }
  return {
    version: qr.version,
    size,
    modules,
  };
}

/**
 * 直接產生標準高對比 PNG Data URL（含標準 4 格靜音邊白 Quiet Zone），
 * 避免瀏覽器 SVG 反鋸齒造成的細縫，確保所有 iOS / iPadOS / Android 相機一掃即讀。
 */
export async function encodeQrDataUrl(text: string, width = 512): Promise<string> {
  return QRCode.toDataURL(text, {
    errorCorrectionLevel: 'M',
    margin: 4,
    width,
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  });
}
