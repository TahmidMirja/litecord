// Reliable cross-runtime Copy Image helper for Windows Tauri WebView2 + browsers.
// On Tauri Windows, encodes the decoded image as a 32-bit bottom-up BITMAPINFOHEADER
// CF_DIB payload and writes it directly to the native Win32 clipboard via Rust!
import { invoke } from '@tauri-apps/api/core';
import { isTauri } from './tauri';

const MAX_COPY_PIXELS = 4096 * 4096;

function encodeRgbaToDib(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const headerSize = 40; // BITMAPINFOHEADER
  const rowBytes = width * 4;
  const pixelBytes = rowBytes * height;
  const buf = new ArrayBuffer(headerSize + pixelBytes);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);

  view.setUint32(0, headerSize, true); // biSize
  view.setInt32(4, width, true); // biWidth
  view.setInt32(8, height, true); // biHeight (> 0 = bottom-up DIB)
  view.setUint16(12, 1, true); // biPlanes
  view.setUint16(14, 32, true); // biBitCount (BGRA)
  view.setUint32(16, 0, true); // biCompression = BI_RGB
  view.setUint32(20, pixelBytes, true); // biSizeImage
  view.setInt32(24, 2835, true); // biXPelsPerMeter (~72 DPI)
  view.setInt32(28, 2835, true); // biYPelsPerMeter (~72 DPI)
  view.setUint32(32, 0, true); // biClrUsed
  view.setUint32(36, 0, true); // biClrImportant

  // Convert top-down RGBA -> bottom-up BGRA
  for (let y = 0; y < height; y++) {
    const srcRow = (height - 1 - y) * rowBytes;
    const dstRow = headerSize + y * rowBytes;
    for (let x = 0; x < width; x++) {
      const s = srcRow + x * 4;
      const d = dstRow + x * 4;
      out[d] = rgba[s + 2]; // B
      out[d + 1] = rgba[s + 1]; // G
      out[d + 2] = rgba[s]; // R
      out[d + 3] = rgba[s + 3]; // A
    }
  }
  return out;
}

export async function copyImageUrlToClipboard(url: string): Promise<'image' | 'link'> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rawBlob = await res.blob();

  const bmp = await createImageBitmap(rawBlob);
  try {
    let w = bmp.width;
    let h = bmp.height;
    if (w * h > MAX_COPY_PIXELS) {
      const scale = Math.sqrt(MAX_COPY_PIXELS / (w * h));
      w = Math.max(1, Math.floor(w * scale));
      h = Math.max(1, Math.floor(h * scale));
    }
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(bmp, 0, 0, w, h);

    if (isTauri) {
      try {
        const imgData = ctx.getImageData(0, 0, w, h);
        const dib = encodeRgbaToDib(imgData.data, w, h);
        await invoke('copy_image_dib_to_clipboard', { dibBytes: Array.from(dib) });
        return 'image';
      } catch {
        // Fall through to WebView ClipboardItem attempt below
      }
    }

    const pngBlob = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'),
    );
    const ClipboardItemCtor = (window as unknown as { ClipboardItem?: typeof ClipboardItem }).ClipboardItem;
    if (ClipboardItemCtor && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItemCtor({ 'image/png': pngBlob })]);
      return 'image';
    }
    await navigator.clipboard.writeText(url);
    return 'link';
  } finally {
    bmp.close();
  }
}
