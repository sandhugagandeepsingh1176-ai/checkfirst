// Internationalisation. English lives here as the source of truth; every other language is a JSON file in
// ./locales (UI strings + rule messages + scam-type titles + action labels), loaded on demand so each
// language is its own small cached chunk. Missing keys always fall back to English.
import { LANGS, LANG_CODES, langInfo } from './langs';
import type { Flag, RulePack, PackAction } from './rules';

export const EN_UI = {
  skip: 'Skip to the checker',
  tagline: 'Got a message asking for money? Check first.',
  heroSub: 'Share a screenshot, chat, link, QR code or a screen recording. CheckFirst reads it on your device and checks it against India\'s official anti-scam rules and registries.',
  dropTitle: 'Add a screenshot or QR code',
  dropHint: 'Tap to choose, or drop / paste an image here',
  recordScreen: 'Record screen',
  recordHint: 'Open the chat (for example WhatsApp Web), start recording and scroll slowly. CheckFirst keeps the clearest frames. The recording never leaves your device.',
  stopRecording: 'Stop recording',
  recordingStatus: 'Recording… {n} frames captured',
  recordCancelled: 'Screen sharing was cancelled.',
  framesTitle: 'Frames from your recording. Tap one to check it.',
  checkAllFrames: 'Check all frames',
  readingFrame: 'Reading frame {i} of {n}…',
  saveRecording: 'Save recording',
  noFrames: 'No frames were captured. Record a little longer and scroll slowly.',
  textLabel: 'Or paste the message, link or app name',
  textPlaceholder: 'Paste the WhatsApp/SMS text, a link, a UPI ID or an offer letter…',
  check: 'Check now',
  checking: 'Checking…',
  checkingDevice: 'Reading privately on your device… (about 15 s)',
  sample: 'Try a fictional sample',
  clear: 'Clear',
  prepare: 'Prepare on-device AI',
  preparing: 'Downloading on-device AI…',
  aiReady: 'On-device AI ready',
  aiDownloadable: 'On-device AI not downloaded',
  verdict_safe: 'No red flags found',
  verdict_check: 'Check more before you pay',
  verdict_danger: 'Danger: this looks like a scam',
  verdict_safe_sub: 'No rule was broken. This is not a guarantee: if anyone asks for money, OTP or secrecy, stop and check.',
  verdict_check_sub: 'Some warning signs. Verify every ID below on the official portal before sending money.',
  verdict_danger_sub: 'Do not pay, do not share OTPs, and do not install apps they send.',
  readBy: 'Read by',
  onDevice: 'on device',
  inCloud: 'cloud',
  rulesOnly: 'rules only',
  flagsTitle: 'Why',
  source: 'Source',
  idsTitle: 'What CheckFirst found',
  idsNone: 'No phone numbers, UPI IDs, accounts or links were found.',
  checkI4C: 'Check on I4C',
  checkSEBI: 'Check on SEBI',
  copied: 'Copied. Paste it on the page that just opened.',
  explain: 'Explain in simple words',
  explaining: 'Writing explanation…',
  cloudOfferTitle: 'Couldn\'t read everything on the device',
  cloudOfferBody: 'On-device AI is validated for English. To read Hindi or regional text, CheckFirst can send this message to Google\'s Gemini model in the cloud (through Firebase). Do not use this for private photos.',
  cloudOfferBtn: 'Read with cloud',
  cloudConfirm: 'Send this message to the cloud model to read it?',
  opinionTitle: 'No rule pack matched',
  opinionBody: 'You can ask a cloud AI for a general opinion. Every number, ID and link is removed first. This is the exact text that will be sent:',
  opinionBtn: 'Get AI opinion (redacted)',
  opinionLabel: 'AI opinion, not an official check',
  actTitle: 'Act now',
  report1930: 'Call 1930 (cyber fraud helpline)',
  reportPortal: 'Report on cybercrime.gov.in',
  warnFamily: 'Warn family on WhatsApp',
  crowdReport: 'Report these IDs to CheckFirst',
  crowdConfirm: 'Report these IDs as a scam? Only a keyed hash of each ID is stored: no screenshot, no message, no account details.',
  crowdQueued: 'Thank you. Your report will be sent (it waits for a connection if you are offline).',
  crowdReported: '{id} has been reported as a scam by {n} CheckFirst users.',
  sextortionNote: 'Private by design: this check ran only on your device and nothing was uploaded.',
  sampleData: 'Sample data: replace with the official download',
  listsFreshness: 'Official lists cached on',
  disclaimer: 'CheckFirst gives a risk level with reasons, not a guarantee. It is not affiliated with I4C, SEBI, RBI or MEA. Always verify on the official portal.',
  emergency: 'Emergency: call 1930 or visit cybercrime.gov.in',
  largeText: 'Large text',
  languageLabel: 'Language',
  offline: 'You are offline. Checks still work with cached rules and lists.',
  error: 'Something went wrong. The rules-only check is shown instead.',
  noInput: 'Add a screenshot or paste a message first.',
  badImage: 'Use a PNG or JPEG screenshot.',
  sevDanger: 'DANGER',
  sevCheck: 'CHECK',
  warnShare: '⚠️ Scam alert from CheckFirst: I received a message that looks like a "{type}" scam. Never pay, share an OTP or install an app because of a message like this. Check any number or UPI ID on cybercrime.gov.in, or call 1930.',
  faqTitle: 'Questions people ask',
  faq1q: 'Is "digital arrest" legal in India?',
  faq1a: 'No. Digital arrest is not a legal procedure in India. The CBI, ED, police, customs or a judge never arrest anyone over a video call or ask for money to "verify" you. Hang up and call 1930.',
  faq2q: 'How do I know if a stock broker\'s UPI ID is genuine?',
  faq2a: 'SEBI-registered brokers and mutual funds collect money through validated UPI IDs that use an @valid handle, for example name.brk@validbank. Verify the UPI ID or bank account on SEBI Check before paying.',
  faq3q: 'How much can an overseas recruiting agent charge?',
  faq3a: 'At most ₹30,000 plus 18% GST (₹35,400), with a receipt, and the agent must be registered on eMigrate. A job offered on a tourist or visit visa is illegal.',
  faq4q: 'Where can I check if a number or UPI ID is linked to fraud?',
  faq4a: 'The I4C Suspect Registry on cybercrime.gov.in (Report & Check Suspect). CheckFirst copies each ID for you and opens the official page.',
  faq5q: 'Does CheckFirst upload my screenshots or recordings?',
  faq5a: 'No. Screenshots and screen recordings are read on your device. Cloud reading happens only if you tap "Read with cloud", and never for sextortion cases. Crowd reports store only a keyed hash of an ID, never the message.',
};
export type Key = keyof typeof EN_UI;

/** Shape of every locale file in ./locales. */
export interface LocaleFile { ui: Partial<Record<Key, string>>; rules: Record<string, string>; packs: Record<string, string>; actions: Record<string, string> }

const loaders = import.meta.glob<LocaleFile>('./locales/*.json', { import: 'default' });
let lang = 'en';
let dict: LocaleFile = { ui: {}, rules: {}, packs: {}, actions: {} };

export const getLang = () => lang;
export const isSupported = (code: string | null | undefined): code is string => !!code && LANG_CODES.includes(code);

export async function setLang(code: string): Promise<void> {
  const next = isSupported(code) ? code : 'en';
  let loaded: LocaleFile = { ui: {}, rules: {}, packs: {}, actions: {} };
  if (next !== 'en') {
    try { loaded = await loaders[`./locales/${next}.json`](); } catch { /* offline and not cached: English */ }
  }
  lang = next; dict = loaded;
  const info = langInfo(next);
  document.documentElement.lang = info.bcp47;
  document.documentElement.dir = info.rtl ? 'rtl' : 'ltr';
  document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n as Key); });
  document.querySelectorAll<HTMLElement>('[data-i18n-placeholder]').forEach((el) => el.setAttribute('placeholder', t(el.dataset.i18nPlaceholder as Key)));
  document.querySelectorAll<HTMLElement>('[data-i18n-label]').forEach((el) => el.setAttribute('aria-label', t(el.dataset.i18nLabel as Key)));
}

/** UI string with optional {placeholder} substitution. */
export function t(k: Key, vars?: Record<string, string | number>): string {
  let s = dict.ui[k] || EN_UI[k];
  if (vars) for (const [name, v] of Object.entries(vars)) s = s.split(`{${name}}`).join(String(v));
  return s;
}

/** Rule message in the current language; Remote Config packs that are not translated yet fall back to English. */
export const tRule = (f: Pick<Flag, 'ruleId' | 'message' | 'messageHi'>) =>
  dict.rules[f.ruleId] || (lang === 'hi' && f.messageHi) || f.message;
export const tPack = (p: Pick<RulePack, 'id' | 'title'> | undefined, fallback: string) => (p && (dict.packs[p.id] || p.title)) || fallback;
export const tAction = (a: Pick<PackAction, 'label'>) => dict.actions[a.label] || a.label;

export { LANGS };
