// Deterministic, offline extraction. Runs on every input (with or without AI) so that
// regex-detectable identifiers are never missed and CheckFirst works in any browser.
import { emptyExtraction, LIST_IDENTIFIERS, BOOLEAN_SIGNALS, type Extraction, type ScamType, type BooleanSignal } from './schema';

import H from '../../config/heuristics.json';

// Patterns live in config/heuristics.json so web and Android share one tested source.
type IdKey = keyof typeof H.identifiers;
const cs = new Set<string>(H.caseSensitive);
export const RE = Object.fromEntries(Object.entries(H.identifiers).map(([k, src]) => [k, new RegExp(src, cs.has(k) ? "g" : "gi")])) as Record<IdKey, RegExp>;
const ORGS = H.organisations;
const S = Object.fromEntries(Object.entries(H.signals).map(([k, src]) => [k, new RegExp(src, "i")])) as Record<BooleanSignal, RegExp>;
const HUBS = H.hubCities;

function all(re: RegExp, text: string, group = 0): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(re)) {
    const v = (group ? m[group] : m[0]) ?? m.slice(1).find(Boolean);
    if (v) out.push(v.trim());
  }
  return out;
}
const uniq = (a: string[]) => [...new Map(a.map((x) => [x.toLowerCase().replace(/\s+/g, ''), x])).values()].slice(0, 20);

function guessType(text: string, e: Extraction): ScamType {
  const s = e.signals;
  const t = text.toLowerCase();
  const score: Partial<Record<ScamType, number>> = {
    sextortion: +s.intimateImageThreat * 5,
    digital_arrest: (+s.videoCallByOfficial + +s.impersonatesOfficial + +s.threatOfArrest + +s.asksSecrecy) * 1.5 + +/digital arrest|money laundering/.test(t) * 3,
    investment: (+s.guaranteedReturns + +s.vipGroup + +s.asksToPayToWithdraw * 0.5) * 2 + +/stock|trading|ipo|demat|crypto|share market|intraday/.test(t) * 2,
    task_job: +s.paidForSimpleTasks * 4,
    bank_kyc_card: (+s.asksOtpOrPin + +s.remoteAccessApp) * 2 + +/\bkyc\b|card blocked|account (?:will be )?(?:blocked|suspended)|\bpan\b/.test(t) * 2,
    loan_app: +/\bloan\b|cibil|emi/.test(t) * 3,
    overseas_job: (+!!s.visaType + +!!s.landingCity + +s.onwardTravelByRoad) * 1.5 + +/abroad|overseas|work permit|offer letter|visa/.test(t) * 2,
    lottery_parcel: (+s.prizeNotEntered + +s.feeToReleaseParcel) * 3,
    ecommerce: (+s.upiOnlyPayment + +s.priceTooLow) * 2 + +/order|delivery|sale\b|% off/.test(t),
  };
  let best: ScamType = 'unknown', bestScore = 1.9;
  for (const [k, v] of Object.entries(score)) if ((v ?? 0) > bestScore) { best = k as ScamType; bestScore = v!; }
  return best;
}

export function localExtract(text: string): { extraction: Extraction; sextortionSuspected: boolean } {
  const e = emptyExtraction();
  if (!text.trim()) return { extraction: e, sextortionSuspected: false };
  const t = text.normalize('NFKC');
  const emails = all(RE.email, t);
  const id = e.identifiers;
  id.emails = uniq(emails);
  id.upiIds = uniq(all(RE.upi, t).filter((u) => !emails.some((m) => m.includes(u))));
  id.phoneNumbers = uniq(all(RE.phone, t));
  const ifscs = all(RE.ifsc, t);
  const accounts = all(RE.account, t, 1).map((a) => a.replace(/[\s-]/g, ''));
  id.bankAccounts = accounts.map((account, i) => ({ account, ifsc: ifscs[i] ?? ifscs[0] ?? '' }));
  if (!accounts.length && ifscs.length) id.bankAccounts = ifscs.map((ifsc) => ({ account: '', ifsc }));
  id.urls = uniq(all(RE.url, t).map((u) => u.replace(/[.,;:!?]+$/, "")).filter((u) => !emails.some((m) => m.includes(u)) && !id.upiIds.some((m) => m.includes(u))));
  id.socialHandles = uniq(all(RE.handle, t).map((h) => h.replace(/^[\s(]*/, '')).filter((h) => !id.upiIds.some((u) => u.includes(h.replace(/^@/, '')))));
  id.agentLicenceNumbers = uniq(all(RE.licence, t).map((l) => l.replace(/^(?:RC|RA|licen[cs]e|registration)\s*(?:no\.?|number|#)\s*[:-]?\s*/i, '')));
  id.appNames = uniq([...all(RE.app, t, 1), ...all(RE.appNamed, t, 1)].filter((a) => !/^(?:The|This|Our|Your|Play|App|Google|Link)$/i.test(a)));
  id.claimedOrganisations = uniq(ORGS.filter((o) => new RegExp(`\\b${o}\\b`, o.length <= 3 ? '' : 'i').test(t)));

  for (const k of Object.keys(S) as BooleanSignal[]) e.signals[k] = S[k].test(t);
  const visa = /\b(tourist|visit|visitor|employment|work|business|student)\s+visa\b|visa on arrival/i.exec(t);
  if (visa) e.signals.visaType = (visa[1] ?? 'on arrival').toLowerCase();
  const lower = t.toLowerCase();
  e.signals.landingCity = HUBS.find((h) => lower.includes(h)) ?? '';

  let maxFee = 0;
  for (const m of t.matchAll(RE.amount)) {
    let n = Number((m[1] ?? m[3] ?? '').replace(/,/g, ''));
    const unit = (m[2] ?? '').toLowerCase();
    if (unit.startsWith('lakh') || unit.startsWith('lac')) n *= 100000;
    else if (unit === 'k') n *= 1000;
    if (Number.isFinite(n) && n > maxFee) maxFee = n;
  }
  e.signals.feeAmountInr = maxFee > 0 ? Math.round(maxFee) : null;

  e.language = /[ऀ-ॿ]/.test(t) ? 'hi' : /[ঀ-෿]/.test(t) ? 'other' : 'en';
  e.visibleText = t.slice(0, 2000);
  e.scamTypeGuess = guessType(t, e);
  return { extraction: e, sextortionSuspected: e.signals.intimateImageThreat };
}

export function isEmptyExtraction(e: Extraction): boolean {
  const ids = LIST_IDENTIFIERS.some((k) => e.identifiers[k].length) || e.identifiers.bankAccounts.length > 0;
  const sig = BOOLEAN_SIGNALS.some((k) => e.signals[k]) || !!e.signals.visaType || e.signals.feeAmountInr !== null;
  return !ids && !sig && e.scamTypeGuess === 'unknown';
}

/** Union of identifiers, OR of boolean signals. The primary (AI) scam type wins unless it is "unknown". */
export function mergeExtractions(primary: Extraction, secondary: Extraction): Extraction {
  const out = structuredClone(primary);
  for (const k of LIST_IDENTIFIERS) out.identifiers[k] = uniq([...primary.identifiers[k], ...secondary.identifiers[k]]);
  const seen = new Set<string>();
  out.identifiers.bankAccounts = [...primary.identifiers.bankAccounts, ...secondary.identifiers.bankAccounts].filter((b) => {
    const key = b.account.replace(/\D/g, '') || b.ifsc.toUpperCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  for (const k of BOOLEAN_SIGNALS) out.signals[k] = primary.signals[k] || secondary.signals[k];
  out.signals.visaType ||= secondary.signals.visaType;
  out.signals.landingCity ||= secondary.signals.landingCity;
  out.signals.feeAmountInr = Math.max(primary.signals.feeAmountInr ?? 0, secondary.signals.feeAmountInr ?? 0) || null;
  if (out.scamTypeGuess === 'unknown') out.scamTypeGuess = secondary.scamTypeGuess;
  if (out.language === 'en' && secondary.language !== 'en') out.language = secondary.language;
  out.visibleText ||= secondary.visibleText;
  return out;
}
