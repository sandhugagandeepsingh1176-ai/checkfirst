import './styles.css';
import { initFirebase, ensureAnonymousUser, firebaseConfigured } from './firebase';
import { loadAll, type Loaded } from './config';
import { BUNDLED_PACKS, DEFAULT_CONFIG, buildCtx } from './packs';
import { runExtraction, type ExtractInput, type ExtractResult } from './extract';
import { mergeExtractions } from './local';
import { evaluate, type Verdict } from './rules';
import { generate, deviceAvailability, prepareDeviceModel } from './ai';
import { route } from './routing';
import { crowdFlags, identifiersOf, queueReport, flushReports } from './crowd';
import { prepareImage, renderSample, type Prepared } from './image';
import { t, setLang, getLang, isSupported, tPack, LANGS } from './i18n';
import { langInfo } from './langs';
import { screenRecordingSupported, startScreenRecording, type RecorderHandle } from './screen';
import { $, h, toast, plain } from './ui/dom';
import { renderVerdict } from './ui/verdict';
import samples from '../../samples/samples.json';

const state: {
  loaded: Loaded;
  device: Awaited<ReturnType<typeof deviceAvailability>>;
  image: Prepared | null;
  busy: boolean;
  last: { res: ExtractResult; typed: string } | null;
  recorder: RecorderHandle | null;
  frames: Blob[];
} = {
  loaded: { cfg: DEFAULT_CONFIG, packs: BUNDLED_PACKS, official: {} },
  device: 'unsupported',
  image: null,
  busy: false,
  last: null,
  recorder: null,
  frames: [],
};

const pref = {
  get: (k: string) => { try { return localStorage.getItem(`cf.${k}`); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(`cf.${k}`, v); } catch { /* ignore */ } },
};

// ---------- preferences: language + large text ----------
async function applyLang(code: string) {
  await setLang(code);
  pref.set('lang', getLang());
  $<HTMLSelectElement>('#lang-select').value = getLang();
  renderAiChip();
  // Re-render an open verdict in the new language (no new AI call: the verdict is deterministic).
  if (state.last && !$('#result').hidden) void showResult(state.last.res, state.last.typed, false);
}

/** First visit: ?lang= wins, then the saved choice, then the browser's language if we support it. */
function initialLang(qs: URLSearchParams): string {
  const fromBrowser = navigator.languages?.map((l) => l.toLowerCase().split('-')[0]).find((l) => isSupported(l));
  return [qs.get('lang'), pref.get('lang'), fromBrowser].find((l) => isSupported(l)) ?? 'en';
}
function applyLarge(on: boolean) { document.documentElement.classList.toggle('large', on); $('#large-toggle').setAttribute('aria-pressed', String(on)); pref.set('large', on ? '1' : '0'); }

// ---------- on-device AI status ----------
function renderAiChip() {
  const chip = $('#ai-chip');
  const btn = $<HTMLButtonElement>('#btn-prepare');
  chip.className = 'ai-chip';
  chip.hidden = false;
  // Rules-only states show nothing: the checker works the same, so there is nothing for the user to act on.
  if (!firebaseConfigured) { chip.hidden = true; btn.hidden = true; return; }
  if (state.device === 'available') { chip.textContent = t('aiReady'); chip.classList.add('on'); btn.hidden = true; return; }
  if (state.device === 'downloadable' || state.device === 'downloading') { chip.textContent = t('aiDownloadable'); btn.hidden = false; return; }
  chip.hidden = true; btn.hidden = true;
}

async function onPrepare() {
  // Called directly from the click handler: Chrome requires a user gesture to download the model.
  const btn = $<HTMLButtonElement>('#btn-prepare');
  const bar = $<HTMLProgressElement>('#prepare-progress');
  btn.disabled = true; btn.textContent = t('preparing'); bar.hidden = false;
  try {
    await prepareDeviceModel((p) => { bar.value = p; });
    state.device = 'available';
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
    state.device = await deviceAvailability();
  } finally {
    btn.disabled = false; btn.textContent = t('prepare'); bar.hidden = true; renderAiChip();
  }
}

// ---------- input ----------
async function setImage(blob: Blob | null) {
  const img = $<HTMLImageElement>('#preview');
  if (!blob) { state.image = null; img.hidden = true; img.removeAttribute('src'); return; }
  try {
    state.image = await prepareImage(blob);
    img.src = state.image.previewUrl; img.hidden = false;
    if (state.image.qrText) {
      const ta = $<HTMLTextAreaElement>('#text');
      ta.value = `${ta.value ? `${ta.value}\n` : ''}${state.image.qrText}`.slice(0, 8000);
    }
  } catch { toast(t('badImage')); state.image = null; }
}

// ---------- screen recording ----------
function setRecordingUi(recording: boolean, frames = 0) {
  const btn = $<HTMLButtonElement>('#btn-record');
  btn.setAttribute('aria-pressed', String(recording));
  btn.classList.toggle('recording', recording);
  $('#record-label').textContent = recording ? t('stopRecording') : t('recordScreen');
  $('#record-status').textContent = recording ? t('recordingStatus', { n: frames }) : t('recordHint');
}

async function toggleRecording() {
  if (state.recorder) { await finishRecording(); return; }
  try {
    // getDisplayMedia must be called directly from the click: the browser then asks what to share.
    state.recorder = await startScreenRecording((n) => setRecordingUi(true, n), () => void finishRecording());
    setRecordingUi(true, 0);
  } catch {
    state.recorder = null;
    toast(t('recordCancelled'));
  }
}

async function finishRecording() {
  const rec = state.recorder;
  if (!rec) return;
  state.recorder = null;
  const { frames, video } = await rec.stop();
  setRecordingUi(false);
  state.frames = frames;
  const strip = $('#frame-strip');
  const save = $<HTMLAnchorElement>('#save-recording');
  if (save.href.startsWith('blob:')) URL.revokeObjectURL(save.href);
  if (!frames.length) { $('#frames').hidden = true; toast(t('noFrames')); return; }
  const urls = frames.map((f) => URL.createObjectURL(f));
  strip.replaceChildren(...urls.map((u, i) => h('button', {
    type: 'button', class: 'frame', role: 'listitem', 'aria-label': `${i + 1} / ${frames.length}`,
    onclick: (e: Event) => {
      strip.querySelectorAll('.frame').forEach((b) => b.classList.remove('selected'));
      (e.currentTarget as HTMLElement).classList.add('selected');
      void setImage(frames[i]);
    },
  }, h('img', { src: u, alt: '' }))));
  // Default to the last frame: what is on screen at the end is usually what matters.
  (strip.lastElementChild as HTMLElement | null)?.classList.add('selected');
  await setImage(frames[frames.length - 1]);
  if (video) { save.href = URL.createObjectURL(video); save.download = `checkfirst-recording.${video.type.includes('mp4') ? 'mp4' : 'webm'}`; save.hidden = false; }
  $('#frames').hidden = false;
}

/** Reads every captured frame (on device when available) and merges what was found into one verdict. */
async function checkAllFrames() {
  if (state.busy || !state.frames.length) return;
  state.busy = true;
  const btn = $<HTMLButtonElement>('#btn-check-frames');
  const typed = $<HTMLTextAreaElement>('#text').value.trim();
  btn.disabled = true;
  try {
    let merged: ExtractResult | null = null;
    for (let i = 0; i < state.frames.length; i++) {
      btn.textContent = t('readingFrame', { i: i + 1, n: state.frames.length });
      const img = await prepareImage(state.frames[i]);
      const res = await runExtraction({ text: i === 0 ? typed : '', image: { base64: img.base64, mimeType: img.mimeType } },
        ctxBase(), firebaseConfigured ? generate : null);
      if (!merged) merged = res;
      else {
        merged.extraction = mergeExtractions(merged.extraction, res.extraction);
        merged.sextortion ||= res.sextortion;
        if (res.source === 'on_device') merged.source = 'on_device';
        merged.offerCloud &&= res.offerCloud;
      }
      if (merged.sextortion) { merged.extraction.scamTypeGuess = 'sextortion'; merged.offerCloud = false; }
    }
    if (merged) await showResult(merged, typed);
  } catch {
    toast(t('error'));
  } finally {
    state.busy = false; btn.disabled = false; btn.textContent = t('checkAllFrames');
  }
}

function ctxBase() {
  return { deviceAvailable: state.device === 'available' && firebaseConfigured, cloudFallbackEnabled: state.loaded.cfg.cloudFallbackEnabled && firebaseConfigured && navigator.onLine };
}

async function check(useCloud = false) {
  if (state.busy) return;
  const text = $<HTMLTextAreaElement>('#text').value.trim();
  if (!text && !state.image) { toast(t('noInput')); return; }
  state.busy = true;
  const btn = $<HTMLButtonElement>('#btn-check');
  btn.disabled = true; btn.textContent = t(ctxBase().deviceAvailable && !useCloud ? 'checkingDevice' : 'checking');
  try {
    const input: ExtractInput = { text, ...(state.image ? { image: { base64: state.image.base64, mimeType: state.image.mimeType } } : {}) };
    const gen = firebaseConfigured ? generate : null;
    const res = await runExtraction(input, { ...ctxBase(), userConsentedCloud: useCloud }, gen, useCloud);
    await showResult(res, text);
  } catch {
    toast(t('error'));
  } finally {
    state.busy = false; btn.disabled = false; btn.textContent = t('check');
  }
}

async function showResult(res: ExtractResult, typed: string, scroll = true) {
  state.last = { res, typed };
  const { cfg, packs, official } = state.loaded;
  const ctx = buildCtx(cfg, official);
  const text = `${typed}\n${res.extraction.visibleText}`;
  // Crowd lookup sends only normalised IDs to the HMAC function, never the message. Skipped for sextortion.
  const ids = identifiersOf(res.extraction);
  const crowd = res.sextortion ? { flags: [], hits: new Map<string, number>() } : await crowdFlags(ids, cfg.minReportsToFlag);
  const verdict: Verdict = evaluate(packs, res.extraction, text, ctx, crowd.flags);
  const section = $('#result');
  section.replaceChildren(renderVerdict({
    res, verdict, ids, crowdHits: crowd.hits, typed,
    onCloud: () => { if (confirm(t('cloudConfirm'))) void check(true); },
    onExplain: (out) => explain(verdict, res, out),
    onOpinion: (redacted, out) => opinion(redacted, res, out),
    onReport: () => {
      if (!ids.length || !confirm(`${t('crowdConfirm')}\n\n${ids.map((i) => i.display).join('\n')}`)) return;
      queueReport(ids, res.extraction.scamTypeGuess);
      toast(t('crowdQueued'));
    },
    typeLabel: tPack(packs.find((p) => p.id === res.extraction.scamTypeGuess), res.extraction.scamTypeGuess),
    shareText: t('warnShare', { type: tPack(packs.find((p) => p.id === res.extraction.scamTypeGuess), 'scam') }),
    canReport: firebaseConfigured && ids.length > 0 && !res.sextortion,
    canAI: firebaseConfigured,
    deviceAvailable: ctxBase().deviceAvailable,
  }));
  section.hidden = false;
  if (!scroll) return;
  section.focus({ preventScroll: true });
  section.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
}

async function explain(v: Verdict, res: ExtractResult, out: HTMLElement) {
  const r = route('explain', { ...ctxBase(), sextortion: res.sextortion });
  if (!r.allowed || !r.mode) { out.textContent = r.reason; return; }
  out.textContent = t('explaining');
  // Input is the verdict and rule messages only: no identifiers, no message text.
  const prompt = `Explain to a worried person in India, in 3 short plain sentences, why this message got the verdict "${v.level}". ` +
    `Say what to do next. Rules that matched:\n${v.flags.map((f) => `- ${f.message}`).join('\n') || '- none'}`;
  try {
    const g = await generate(r.mode, [{ text: prompt }], { maxOutputTokens: 220 });
    out.replaceChildren(h('p', {}, plain(g.text)), badgeFor(g.source));
  } catch { out.textContent = t('error'); }
}

async function opinion(redacted: string, res: ExtractResult, out: HTMLElement) {
  const r = route('unknownOpinion', { ...ctxBase(), sextortion: res.sextortion, inputIsRedacted: true });
  if (!r.allowed || !r.mode) { out.textContent = r.reason; return; }
  out.textContent = t('explaining');
  const prompt = `You help people in India spot scams. Identifiers were replaced by placeholders like [PHONE]. ` +
    `In at most 4 short bullet points, say whether this message shows signs of a scam and what the person should verify. Do not claim certainty.` +
    (getLang() !== 'en' ? ` Write the answer in ${langInfo(getLang()).english}.` : '') +
    `\n\nMessage:\n"""${redacted.slice(0, 3000)}"""`;
  try {
    const g = await generate(r.mode, [{ text: prompt }], { maxOutputTokens: 300 });
    out.replaceChildren(h('p', { class: 'opinion-label' }, t('opinionLabel')), h('p', { class: 'pre' }, plain(g.text)), badgeFor(g.source));
  } catch { out.textContent = t('error'); }
}

function badgeFor(source: 'on_device' | 'in_cloud') {
  return h('p', { class: 'muted small' }, `${t('readBy')}: `, h('span', { class: `badge badge-${source}` }, h('span', { class: 'dot', 'aria-hidden': 'true' }), source === 'on_device' ? t('onDevice') : t('inCloud')));
}

// ---------- boot ----------
async function boot() {
  const qs = new URLSearchParams(location.search);
  const langSel = $<HTMLSelectElement>('#lang-select');
  langSel.replaceChildren(...LANGS.map((l) => h('option', { value: l.code, lang: l.bcp47 }, l.name)));
  langSel.addEventListener('change', () => void applyLang(langSel.value));
  await applyLang(initialLang(qs));
  applyLarge(pref.get('large') === '1');

  if (screenRecordingSupported()) {
    $('#record').hidden = false;
    $('#btn-record').addEventListener('click', () => void toggleRecording());
    $('#btn-check-frames').addEventListener('click', () => void checkAllFrames());
  }
  $('#large-toggle').addEventListener('click', () => applyLarge(!document.documentElement.classList.contains('large')));
  $('#btn-prepare').addEventListener('click', () => void onPrepare());

  const sel = $<HTMLSelectElement>('#sample-select');
  for (const s of samples.samples) sel.append(h('option', { value: s.id }, s.title));
  sel.addEventListener('change', async () => {
    const s = samples.samples.find((x) => x.id === sel.value);
    sel.value = '';
    if (!s) return;
    $<HTMLTextAreaElement>('#text').value = s.text;
    await setImage(await renderSample(s.sender, s.text));
  });

  $<HTMLInputElement>('#file').addEventListener('change', (e) => void setImage((e.target as HTMLInputElement).files?.[0] ?? null));
  const drop = $('#drop');
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); void setImage(e.dataTransfer?.files?.[0] ?? null); });
  document.addEventListener('paste', (e) => {
    const f = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'))?.getAsFile();
    if (f) { e.preventDefault(); void setImage(f); }
  });
  $('#check-form').addEventListener('submit', (e) => { e.preventDefault(); void check(); });
  $('#btn-clear').addEventListener('click', () => {
    $<HTMLTextAreaElement>('#text').value = ''; void setImage(null);
    const r = $('#result'); r.hidden = true; r.replaceChildren();
    state.last = null; state.frames = []; $('#frames').hidden = true; $('#frame-strip').replaceChildren();
    ($<HTMLInputElement>('#file')).value = '';
  });

  // Web Share Target: "Share to CheckFirst" from WhatsApp/SMS on Android lands here.
  const shared = [qs.get('title'), qs.get('text'), qs.get('url')].filter(Boolean).join('\n');
  if (shared) {
    $<HTMLTextAreaElement>('#text').value = shared.slice(0, 8000);
    history.replaceState(null, '', location.pathname + (qs.get('lang') ? `?lang=${qs.get('lang')}` : '')); // keep the message out of history
  }

  const offline = () => { $('#offline-banner').hidden = navigator.onLine; };
  window.addEventListener('online', offline); window.addEventListener('offline', offline); offline();

  if (!firebaseConfigured) {
    console.info('Firebase is not configured (copy web/.env.example to web/.env). Running rules-only checks; AI, App Check and crowd reports are off.');
  } else {
    initFirebase();
    void ensureAnonymousUser().then(() => flushReports());
  }
  state.device = await deviceAvailability();
  renderAiChip();
  state.loaded = await loadAll();
  const lists = [state.loaded.official.rbiDla, state.loaded.official.emigrateAgents].filter(Boolean);
  if (lists.length) {
    $('#lists-freshness').textContent = `${t('listsFreshness')}: ` + lists.map((l) => `${l!.source.split(':')[0]} ${l!.fetchedAt}${l!.sample ? ` (${t('sampleData')})` : ''}`).join(' · ');
  }
  if (shared) $<HTMLButtonElement>('#btn-check').focus();
}

void boot();
