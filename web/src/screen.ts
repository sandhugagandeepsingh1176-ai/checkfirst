// Screen recording: the user shares a screen/window/tab (e.g. WhatsApp Web) and scrolls through a chat.
// CheckFirst keeps the distinct frames (near-duplicates while scrolling are skipped) so each can be read
// like a screenshot. The recording and frames never leave the device; the video is only saved if the
// user taps "Save recording".

export interface Recording { frames: Blob[]; video: Blob | null; durationMs: number }
export interface RecorderHandle { stop: () => Promise<Recording>; stream: MediaStream; startedAt: number }

const MAX_FRAMES = 12;
const FRAME_EVERY_MS = 1200;
const MAX_WIDTH = 1280;
const DIFF_THRESHOLD = 10; // mean grey-level change (0-255) on a 32x18 thumbnail that counts as "new content"

export const screenRecordingSupported = () =>
  typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getDisplayMedia && typeof MediaRecorder !== 'undefined';

function pickMime(): string | undefined {
  return ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find((m) => MediaRecorder.isTypeSupported(m));
}

/** Tiny grey-scale fingerprint used to drop near-identical frames. */
function fingerprint(src: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = 32; c.height = 18;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(src, 0, 0, w, h, 0, 0, 32, 18);
  const d = ctx.getImageData(0, 0, 32, 18).data;
  const g = new Uint8ClampedArray(32 * 18);
  for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] * 299 + d[i * 4 + 1] * 587 + d[i * 4 + 2] * 114) / 1000;
  return g;
}
export function frameDiff(a: Uint8ClampedArray, b: Uint8ClampedArray): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
}

/** Must be called from a click: the browser asks the user what to share. Rejects if the user cancels. */
export async function startScreenRecording(onFrame: (count: number) => void, onEnded: () => void): Promise<RecorderHandle> {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 5, max: 10 } }, audio: false });
  const video = document.createElement('video');
  video.muted = true; video.playsInline = true; video.srcObject = stream;
  await video.play();

  const mimeType = pickMime();
  const chunks: Blob[] = [];
  const rec = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 1_500_000 } : undefined);
  rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  rec.start(1000);

  const frames: Blob[] = [];
  let last: Uint8ClampedArray | null = null;
  const canvas = document.createElement('canvas');
  const grab = async () => {
    const w = video.videoWidth, h = video.videoHeight;
    if (!w || !h || frames.length >= MAX_FRAMES) return;
    const fp = fingerprint(video, w, h);
    if (last && frameDiff(fp, last) < DIFF_THRESHOLD) return;
    last = fp;
    const scale = Math.min(1, MAX_WIDTH / w);
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    canvas.getContext('2d')!.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
    if (blob) { frames.push(blob); onFrame(frames.length); }
  };
  const timer = window.setInterval(() => void grab(), FRAME_EVERY_MS);
  window.setTimeout(() => void grab(), 400);

  const startedAt = Date.now();
  let stopping: Promise<Recording> | null = null;
  const stop = () => stopping ??= (async () => {
    window.clearInterval(timer);
    await grab(); // the last thing on screen is usually what matters most
    if (rec.state !== 'inactive') await new Promise<void>((r) => { rec.onstop = () => r(); rec.stop(); });
    stream.getTracks().forEach((tr) => tr.stop());
    video.srcObject = null;
    return { frames, video: chunks.length ? new Blob(chunks, { type: rec.mimeType || 'video/webm' }) : null, durationMs: Date.now() - startedAt };
  })();
  // User pressed the browser's own "Stop sharing" button.
  stream.getVideoTracks()[0]?.addEventListener('ended', () => { void stop().then(onEnded); });
  return { stop, stream, startedAt };
}
