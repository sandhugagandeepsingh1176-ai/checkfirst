// Image handling: everything stays in the browser. Resize to <=1024px JPEG (on-device limit), decode QR codes.
import jsQR from 'jsqr';

export interface Prepared { base64: string; mimeType: 'image/jpeg'; previewUrl: string; qrText: string | null }

const MAX = 1024;
const MAX_BYTES = 15 * 1024 * 1024;

export async function prepareImage(blob: Blob): Promise<Prepared> {
  if (!/^image\/(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(blob.type) || blob.size > MAX_BYTES) throw new Error('Unsupported image');
  const bmp = await createImageBitmap(blob);
  const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
  const w = Math.max(1, Math.round(bmp.width * scale)), h = Math.max(1, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(bmp, 0, 0, w, h);
  bmp.close();
  let qrText: string | null = null;
  try { qrText = jsQR(ctx.getImageData(0, 0, w, h).data, w, h)?.data ?? null; } catch { qrText = null; }
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85); // re-encoding also strips EXIF/location metadata
  return { base64: dataUrl.split(',')[1], mimeType: 'image/jpeg', previewUrl: dataUrl, qrText };
}

/** Renders a fictional sample as a chat screenshot, so the demo exercises the image path. */
export async function renderSample(sender: string, text: string): Promise<Blob> {
  const W = 720, pad = 32, lh = 34;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d')!;
  ctx.font = '26px "Segoe UI", Roboto, "Noto Sans", sans-serif';
  const lines: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > W - pad * 4) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  const bubbleH = lines.length * lh + pad * 1.5;
  c.width = W; c.height = 120 + bubbleH + 80;
  ctx.fillStyle = '#e5ddd5'; ctx.fillRect(0, 0, W, c.height);
  ctx.fillStyle = '#075e54'; ctx.fillRect(0, 0, W, 96);
  ctx.fillStyle = '#fff'; ctx.font = 'bold 28px "Segoe UI", Roboto, sans-serif'; ctx.fillText(sender, pad + 64, 58);
  ctx.beginPath(); ctx.arc(pad + 22, 48, 22, 0, Math.PI * 2); ctx.fillStyle = '#cfd8dc'; ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.beginPath(); ctx.roundRect(pad, 120, W - pad * 2, bubbleH, 18); ctx.fill();
  ctx.fillStyle = '#111'; ctx.font = '26px "Segoe UI", Roboto, "Noto Sans", sans-serif';
  lines.forEach((l, i) => ctx.fillText(l, pad * 2, 120 + pad + i * lh + 10));
  ctx.fillStyle = '#667'; ctx.font = '18px sans-serif'; ctx.fillText('FICTIONAL SAMPLE · CheckFirst demo', pad, c.height - 28);
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('render failed'))), 'image/png'));
}
