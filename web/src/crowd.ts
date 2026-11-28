// Crowd reports. Raw identifiers never reach Firestore: the device normalises the ID, an
// App Check-protected Cloud Function returns its HMAC (server secret), and only HMACs are stored.
import { httpsCallable } from 'firebase/functions';
import { doc, getDoc } from 'firebase/firestore';
import { initFirebase } from './firebase';
import { normalizeIdentifier, type IdentifierType } from '../../functions/src/normalize';
import type { Extraction } from './schema';
import type { Flag } from './rules';

export interface Ident { type: IdentifierType; value: string; display: string }

export function identifiersOf(e: Extraction): Ident[] {
  const out: Ident[] = [];
  const add = (type: IdentifierType, display: string) => {
    const value = normalizeIdentifier(type, display);
    if (value && !out.some((x) => x.type === type && x.value === value)) out.push({ type, value, display });
  };
  e.identifiers.phoneNumbers.forEach((v) => add('phone', v));
  e.identifiers.upiIds.forEach((v) => add('upi', v));
  e.identifiers.bankAccounts.forEach((b) => b.account && add('account', b.account));
  e.identifiers.emails.forEach((v) => add('email', v));
  e.identifiers.socialHandles.forEach((v) => add('handle', v));
  return out.slice(0, 20);
}

interface HmacRes { hmacs: (string | null)[] }

/** Returns flags for identifiers reported by at least `minReports` distinct users. Fails closed (no flags) offline. */
export async function crowdFlags(ids: Ident[], minReports: number): Promise<{ flags: Flag[]; hits: Map<string, number> }> {
  const hits = new Map<string, number>();
  const f = initFirebase();
  // The function requires a signed-in user, so skip the round trip when there isn't one. The crowd check is
  // a bonus signal: it is capped at 3 s so it can never hold up the verdict.
  if (!f || !ids.length || !navigator.onLine || !f.auth.currentUser) return { flags: [], hits };
  try {
    const call = httpsCallable<{ items: { type: string; value: string }[] }, HmacRes>(f.fns, 'hmacIdentifier', { timeout: 3000 });
    const { data } = await call({ items: ids.map(({ type, value }) => ({ type, value })) });
    await Promise.all(data.hmacs.map(async (h, i) => {
      if (!h) return;
      const snap = await getDoc(doc(f.db, 'reports', h));
      const count = snap.exists() ? Number(snap.data().count) || 0 : 0;
      if (count >= minReports) hits.set(ids[i].display, count);
    }));
  } catch { /* crowd check is best-effort */ }
  const flags: Flag[] = [...hits].map(([display, count]) => ({
    packId: 'universal', ruleId: 'crowd-reported', severity: 'danger',
    message: `${display} has been reported as a scam by ${count} CheckFirst users.`,
    messageHi: `${display} की शिकायत ${count} CheckFirst उपयोगकर्ता धोखाधड़ी के रूप में कर चुके हैं।`,
    source: 'CheckFirst crowd reports (anonymous, HMAC-protected)', sourceUrl: 'https://cybercrime.gov.in/',
  }));
  return { flags, hits };
}

// ---------- offline-safe report queue ----------
const QKEY = 'cf.reportQueue.v1';
interface Queued { items: { type: string; value: string }[]; scamType: string }

function readQueue(): Queued[] {
  try { return JSON.parse(localStorage.getItem(QKEY) ?? '[]') as Queued[]; } catch { return []; }
}
function writeQueue(q: Queued[]) { try { localStorage.setItem(QKEY, JSON.stringify(q.slice(-20))); } catch { /* storage blocked */ } }

/** Queues the report and returns immediately (never awaits network while offline). */
export function queueReport(ids: Ident[], scamType: string): void {
  writeQueue([...readQueue(), { items: ids.map(({ type, value }) => ({ type, value })), scamType }]);
  void flushReports();
}

let flushing = false;
export async function flushReports(): Promise<number> {
  const f = initFirebase();
  if (!f || flushing || !navigator.onLine) return 0;
  flushing = true;
  let sent = 0;
  try {
    // Limited-use App Check token: consumed server-side, so a captured request cannot be replayed.
    const call = httpsCallable<Queued, { accepted: number }>(f.fns, 'submitReport', { limitedUseAppCheckTokens: true, timeout: 10000 });
    let q = readQueue();
    while (q.length) {
      try { await call(q[0]); sent++; } catch (e) {
        const code = (e as { code?: string }).code ?? '';
        if (!/resource-exhausted|invalid-argument|failed-precondition/.test(code)) break; // retry later
      }
      q = q.slice(1);
      writeQueue(q);
    }
  } finally { flushing = false; }
  return sent;
}

if (typeof window !== 'undefined') window.addEventListener('online', () => void flushReports());
