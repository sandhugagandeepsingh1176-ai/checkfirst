// Dev-only (never imported by the app, so not in the production bundle). Translates the English UI strings,
// rule messages, scam-type titles and action labels into another language with Gemini through Firebase AI
// Logic (cloud, ONLY_IN_CLOUD: these are public UI strings, no user data). Driven by scripts/translate-locales.ts.
import { getApps } from 'firebase/app';
import { initAI, generate } from '../ai';
import { Mode } from '../routing';
import { EN_UI, type LocaleFile } from '../i18n';
import { BUNDLED_PACKS } from '../packs';
import { langInfo } from '../langs';

type Section = keyof LocaleFile;
const SECTIONS: Section[] = ['ui', 'rules', 'packs', 'actions'];
const CHUNK = 24;

export function englishSource(): Record<Section, Record<string, string>> {
  const rules: Record<string, string> = {}, packs: Record<string, string> = {}, actions: Record<string, string> = {};
  for (const p of BUNDLED_PACKS) {
    packs[p.id] = p.title;
    for (const r of p.rules) rules[r.id] = r.message;
    for (const a of p.actions) actions[a.label] = a.label;
  }
  return { ui: { ...EN_UI }, rules, packs, actions };
}

/** Things that must survive translation unchanged: {placeholders}, numbers, URLs/domains, emails/handles. */
export function protectedTokens(s: string): string[] {
  return [...s.matchAll(/\{\w+\}|https?:\/\/\S+|[\w.-]+\.(?:gov\.in|org\.in|co\.in|com|in|org)\b|@\w+|\d[\d,.]*\d|\d/g)].map((m) => m[0]);
}

/** Helpline numbers and amounts must stay in 0-9 so people can dial/compare them: map Indic/Arabic digits to ASCII. */
const DIGIT_ZEROS = [0x0966, 0x09e6, 0x0a66, 0x0ae6, 0x0b66, 0x0be6, 0x0c66, 0x0ce6, 0x0d66, 0x0660, 0x06f0];
export function asciiDigits(s: string): string {
  return s.replace(/[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯٠-٩۰-۹]/g, (ch) => {
    const c = ch.codePointAt(0)!;
    const zero = DIGIT_ZEROS.find((z) => c >= z && c <= z + 9)!;
    return String(c - zero);
  });
}

// Free-tier Gemini allows 15 requests/minute: pace calls and honour the server's retry delay on 429.
const MIN_GAP_MS = 4500;
let lastCall = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function paced<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const wait = lastCall + MIN_GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    try { return await fn(); } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (!/\b429\b|quota/i.test(msg) || attempt >= 4) throw e;
      const secs = Number(/retry in ([\d.]+)s/i.exec(msg)?.[1] ?? 30);
      await sleep((secs + 2) * 1000);
    }
  }
}

function problems(en: string, tr: unknown): string | null {
  if (typeof tr !== 'string' || !tr.trim()) return 'empty';
  const missing = protectedTokens(en).filter((tok) => !tr.includes(tok));
  return missing.length ? `lost ${missing.join(' ')}` : null;
}

async function translateChunk(langName: string, entries: [string, string][]): Promise<Record<string, unknown>> {
  const keys = entries.map(([k]) => k);
  const schema = { type: 'object', properties: Object.fromEntries(keys.map((k) => [k, { type: 'string' }])), required: keys };
  const prompt = `Translate the values of this JSON object from English into ${langName}, for a scam-safety app used by the general public in India.
Rules:
- Natural, simple, respectful everyday ${langName} in its usual native script. Short, clear sentences.
- Keep EXACTLY unchanged: anything in curly braces like {n} {type} {id} {i}; all digits (use Western digits 0-9); ₹ amounts; URLs and domains (cybercrime.gov.in); @valid; emoji.
- Keep these names in Latin letters: CheckFirst, UPI, OTP, PIN, CVV, KYC, PAN, SEBI, RBI, I4C, MEA, CBI, ED, NBFC, GST, eMigrate, Sachet, WhatsApp, Telegram, Google, Gemini, Firebase, AnyDesk, TeamViewer, Play Store, App Store, Chrome, QR.
- Keep the meaning precise: these are safety warnings and legal facts.
Return JSON with the same keys.

${JSON.stringify(Object.fromEntries(entries), null, 1)}`;
  const res = await paced(() => generate(Mode.ONLY_IN_CLOUD, [{ text: prompt }], { jsonSchema: schema, maxOutputTokens: 8192 }));
  const parsed = JSON.parse(res.text) as Record<string, unknown>;
  for (const k of Object.keys(parsed)) if (typeof parsed[k] === 'string') parsed[k] = asciiDigits(parsed[k] as string);
  return parsed;
}

/** Translates every key missing from `existing`. Returns the merged locale plus a list of issues (fallbacks to English). */
export async function translate(code: string, existing?: Partial<LocaleFile>): Promise<{ locale: LocaleFile; issues: string[] }> {
  const app = getApps()[0];
  if (!app) throw new Error('Firebase is not initialised on this page');
  initAI(app);
  const name = langInfo(code).english;
  const src = englishSource();
  const out: LocaleFile = { ui: {}, rules: {}, packs: {}, actions: {} };
  const issues: string[] = [];
  for (const section of SECTIONS) {
    const prev = (existing?.[section] ?? {}) as Record<string, string>;
    const target = out[section] as Record<string, string>;
    const todo: [string, string][] = [];
    for (const [k, en] of Object.entries(src[section])) {
      // Kept only if it is a real translation: an English copy left over from an earlier failed run is redone.
      if (prev[k] && prev[k] !== en && !problems(en, asciiDigits(prev[k]))) target[k] = asciiDigits(prev[k]);
      else todo.push([k, en]);
    }
    for (let i = 0; i < todo.length; i += CHUNK) {
      const chunk = todo.slice(i, i + CHUNK);
      let got: Record<string, unknown> = {};
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          got = await translateChunk(name, chunk);
          if (chunk.every(([k, en]) => !problems(en, got[k]))) break;
        } catch (e) { issues.push(`${section} chunk ${i}: ${e instanceof Error ? e.message : e}`); }
      }
      for (const [k, en] of chunk) {
        const p = problems(en, got[k]);
        if (p) issues.push(`${section}.${k}: ${p} (kept English)`);
        else target[k] = (got[k] as string).trim();
      }
    }
  }
  return { locale: out, issues };
}
