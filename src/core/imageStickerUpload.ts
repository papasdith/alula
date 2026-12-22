/**
 * 將老師／學生選擇的圖片檔壓縮成輕量高清 DataURL，同時保留透明 PNG 通道（供讚賞貼紙使用），
 * 並計算自然高寬比 aspectRatio（height / width），方便精準排版與匯出 PDF。
 */
export async function prepareCanvasImageUpload(
  file: File,
  options?: { maxDimPx?: number; preserveAlpha?: boolean },
): Promise<{ dataUrl: string; aspectRatio: number; label: string }> {
  const maxDim = options?.maxDimPx ?? 1200;
  const preserveAlpha = options?.preserveAlpha ?? /png|webp|svg|gif/i.test(file.type || file.name);

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('無法讀取圖片檔案'));
      el.src = objectUrl;
    });

    const natW = Math.max(1, img.naturalWidth);
    const natH = Math.max(1, img.naturalHeight);
    const aspectRatio = natH / natW;

    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const targetW = Math.max(1, Math.round(natW * scale));
    const targetH = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('無法建立圖片處理畫布');

    if (!preserveAlpha) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, targetW, targetH);
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const mime = preserveAlpha ? 'image/png' : 'image/jpeg';
    const quality = preserveAlpha ? undefined : 0.84;
    const dataUrl = canvas.toDataURL(mime, quality);
    canvas.width = 0;
    canvas.height = 0;

    const label = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 20) || '自訂貼紙';
    return { dataUrl, aspectRatio, label };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
