// Extraction schema and validation for untrusted model output.

export const SCAM_TYPES = [
  'investment', 'digital_arrest', 'bank_kyc_card', 'sextortion', 'ecommerce',
  'loan_app', 'overseas_job', 'task_job', 'lottery_parcel', 'unknown',
] as const;
export type ScamType = (typeof SCAM_TYPES)[number];

export const BOOLEAN_SIGNALS = [
  'guaranteedReturns', 'asksToPayToWithdraw', 'videoCallByOfficial', 'impersonatesOfficial',
  'threatOfArrest', 'demandsMoney', 'asksSecrecy', 'asksOtpOrPin', 'remoteAccessApp', 'urgency',
  'prizeNotEntered', 'feeToReleaseParcel', 'intimateImageThreat', 'vipGroup', 'appInstallFromLink',
  'upiOnlyPayment', 'priceTooLow', 'lenderNamed', 'onwardTravelByRoad', 'paidForSimpleTasks',
] as const;
export type BooleanSignal = (typeof BOOLEAN_SIGNALS)[number];

export const LIST_IDENTIFIERS = [
  'upiIds', 'phoneNumbers', 'urls', 'appNames', 'emails', 'socialHandles',
  'agentLicenceNumbers', 'claimedOrganisations',
] as const;
export type ListIdentifier = (typeof LIST_IDENTIFIERS)[number];

export interface BankAccount { account: string; ifsc: string }

export interface Extraction {
  scamTypeGuess: ScamType;
  language: 'en' | 'hi' | 'other';
  visibleText: string;
  identifiers: Record<ListIdentifier, string[]> & { bankAccounts: BankAccount[] };
  signals: Record<BooleanSignal, boolean> & {
    visaType: string;
    feeAmountInr: number | null;
    landingCity: string;
  };
}

const MAX_ITEMS = 20;
const MAX_STR = 200;
const MAX_TEXT = 2000;

export function emptyExtraction(): Extraction {
  const identifiers = Object.fromEntries(LIST_IDENTIFIERS.map((k) => [k, [] as string[]])) as unknown as Extraction['identifiers'];
  identifiers.bankAccounts = [];
  const signals = Object.fromEntries(BOOLEAN_SIGNALS.map((k) => [k, false])) as unknown as Extraction['signals'];
  signals.visaType = '';
  signals.feeAmountInr = null;
  signals.landingCity = '';
  return { scamTypeGuess: 'unknown', language: 'en', visibleText: '', identifiers, signals };
}

// JSON Schema used as the on-device `responseConstraint` and the cloud `responseJsonSchema`.
// Kept flat and nullable-free: Gemini Nano is far more reliable with simple schemas.
// `feeAmountInr` uses 0 for "none"; the validator turns 0 into null.
const strArr = { type: 'array', items: { type: 'string' } };
export const EXTRACTION_JSON_SCHEMA = {
  type: 'object',
  properties: {
    scamTypeGuess: { type: 'string', enum: [...SCAM_TYPES] },
    language: { type: 'string', enum: ['en', 'hi', 'other'] },
    visibleText: { type: 'string' },
    identifiers: {
      type: 'object',
      properties: {
        ...Object.fromEntries(LIST_IDENTIFIERS.map((k) => [k, strArr])),
        bankAccounts: {
          type: 'array',
          items: { type: 'object', properties: { account: { type: 'string' }, ifsc: { type: 'string' } }, required: ['account', 'ifsc'] },
        },
      },
      required: [...LIST_IDENTIFIERS, 'bankAccounts'],
    },
    signals: {
      type: 'object',
      properties: {
        ...Object.fromEntries(BOOLEAN_SIGNALS.map((k) => [k, { type: 'boolean' }])),
        visaType: { type: 'string' },
        feeAmountInr: { type: 'number' },
        landingCity: { type: 'string' },
      },
      required: [...BOOLEAN_SIGNALS, 'visaType', 'feeAmountInr', 'landingCity'],
    },
  },
  required: ['scamTypeGuess', 'language', 'visibleText', 'identifiers', 'signals'],
} as const;

/** Same schema without the transcript: for typed text the app already has the words, and Nano answers ~30% faster. */
export const EXTRACTION_JSON_SCHEMA_TEXT = (() => {
  const { visibleText: _omit, ...properties } = EXTRACTION_JSON_SCHEMA.properties;
  return { ...EXTRACTION_JSON_SCHEMA, properties, required: EXTRACTION_JSON_SCHEMA.required.filter((k) => k !== 'visibleText') };
})();

export const EXTRACTION_PROMPT = `You check messages for scams targeting people in India.
Read the screenshot or text and return JSON only.
- scamTypeGuess: one of ${SCAM_TYPES.join(', ')}. Use "unknown" if it does not look like any of them.
- language: "en", "hi" (Hindi, including Hinglish) or "other".
- visibleText (screenshots only): the message text exactly as written, at most 600 characters.
- identifiers: copy exactly every UPI ID (name@handle), phone number, bank account with IFSC, website link, app name, email, social media handle, recruiting-agent licence/RC number and any organisation the sender claims to be (CBI, police, bank, courier, company). Empty arrays if none.
- signals: true only if the message clearly shows it. visaType: the visa named (e.g. "tourist", "employment") or "". feeAmountInr: the largest fee or payment asked for in rupees, 0 if none. landingCity: the city where the person is told to land, or "".
Do not guess. Do not add identifiers that are not visible.`;

// ---------- validation ----------
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clip = (s: string, n = MAX_STR) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n);

/** Validates untrusted model output. Always returns a safe, fully-populated value; `ok` is false if anything had to be fixed. */
export function validateExtraction(raw: unknown): { ok: boolean; value: Extraction; errors: string[] } {
  const errors: string[] = [];
  const out = emptyExtraction();
  if (!isObj(raw)) return { ok: false, value: out, errors: ['root is not an object'] };

  if (typeof raw.scamTypeGuess === 'string' && (SCAM_TYPES as readonly string[]).includes(raw.scamTypeGuess)) {
    out.scamTypeGuess = raw.scamTypeGuess as ScamType;
  } else errors.push('scamTypeGuess');

  if (raw.language === 'en' || raw.language === 'hi' || raw.language === 'other') out.language = raw.language;
  else errors.push('language');

  if (typeof raw.visibleText === 'string') out.visibleText = clip(raw.visibleText, MAX_TEXT);
  else if (raw.visibleText !== undefined) errors.push('visibleText');

  const ids = raw.identifiers;
  if (isObj(ids)) {
    for (const k of LIST_IDENTIFIERS) {
      const v = ids[k];
      if (Array.isArray(v)) {
        out.identifiers[k] = [...new Set(v.filter((x): x is string => typeof x === 'string').map((x) => clip(x)).filter(Boolean))].slice(0, MAX_ITEMS);
        if (v.some((x) => typeof x !== 'string')) errors.push(`identifiers.${k}[]`);
      } else if (v !== undefined) errors.push(`identifiers.${k}`);
    }
    if (Array.isArray(ids.bankAccounts)) {
      out.identifiers.bankAccounts = ids.bankAccounts
        .filter(isObj)
        .map((b) => ({ account: typeof b.account === 'string' ? clip(b.account, 40) : '', ifsc: typeof b.ifsc === 'string' ? clip(b.ifsc, 20) : '' }))
        .filter((b) => b.account || b.ifsc)
        .slice(0, MAX_ITEMS);
    } else if (ids.bankAccounts !== undefined) errors.push('identifiers.bankAccounts');
  } else errors.push('identifiers');

  const sig = raw.signals;
  if (isObj(sig)) {
    for (const k of BOOLEAN_SIGNALS) {
      if (typeof sig[k] === 'boolean') out.signals[k] = sig[k] as boolean;
      else if (sig[k] !== undefined) errors.push(`signals.${k}`);
    }
    for (const k of ['visaType', 'landingCity'] as const) {
      if (typeof sig[k] === 'string') out.signals[k] = clip(sig[k] as string, 60);
      else if (sig[k] !== undefined) errors.push(`signals.${k}`);
    }
    const fee = sig.feeAmountInr;
    if (typeof fee === 'number' && Number.isFinite(fee) && fee >= 0) out.signals.feeAmountInr = fee > 0 ? Math.round(fee) : null;
    else if (fee !== undefined && fee !== null) errors.push('signals.feeAmountInr');
  } else errors.push('signals');

  return { ok: errors.length === 0, value: out, errors };
}

/** Parses model text into JSON without throwing. Handles ```json fences and leading prose. */
export function parseModelJson(text: string): unknown {
  const t = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  try { return JSON.parse(t); } catch { /* fall through */ }
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(t.slice(a, b + 1)); } catch { /* ignore */ } }
  return undefined;
}

