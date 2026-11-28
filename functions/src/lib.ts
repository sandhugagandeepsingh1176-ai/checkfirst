import { createHmac } from 'node:crypto';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { HttpsError, type CallableRequest } from 'firebase-functions/v2/https';
import { IDENTIFIER_TYPES, normalizeIdentifier, type IdentifierType } from './normalize.js';

if (!getApps().length) initializeApp();
export const db = getFirestore();

/** 32+ random bytes, stored only in Secret Manager: `firebase functions:secrets:set CROWD_HMAC_KEY`. */
export const HMAC_KEY = defineSecret('CROWD_HMAC_KEY');
export const REGION = 'asia-south1';

export const SCAM_TYPES = ['investment', 'digital_arrest', 'bank_kyc_card', 'sextortion', 'ecommerce', 'loan_app', 'overseas_job', 'task_job', 'lottery_parcel', 'unknown'];

/** Domain-separated HMAC-SHA256. Low-entropy IDs (phones, UPI) cannot be brute-forced without the key. */
export function hmac(purpose: 'id' | 'reporter' | 'rate' | 'ip', value: string): string {
  const key = HMAC_KEY.value();
  if (!key || key.length < 32) throw new HttpsError('failed-precondition', 'Server key not configured.');
  return createHmac('sha256', key).update(`checkfirst:v1:${purpose}:${value}`).digest('hex');
}

export function requireUser(req: CallableRequest): string {
  if (!req.auth?.uid) throw new HttpsError('unauthenticated', 'Sign-in required.');
  if (!req.app) throw new HttpsError('failed-precondition', 'App Check required.');
  return req.auth.uid;
}

export function parseItems(data: unknown, max: number): { type: IdentifierType; value: string }[] {
  const items = (data as { items?: unknown })?.items;
  if (!Array.isArray(items) || items.length === 0 || items.length > max) throw new HttpsError('invalid-argument', `Send 1-${max} items.`);
  return items.map((it) => {
    const { type, value } = (it ?? {}) as { type?: unknown; value?: unknown };
    if (typeof type !== 'string' || !(IDENTIFIER_TYPES as readonly string[]).includes(type) || typeof value !== 'string') {
      throw new HttpsError('invalid-argument', 'Bad item.');
    }
    return { type: type as IdentifierType, value };
  });
}

/** Normalises server-side too: never trust the client's normalisation. */
export const canonical = (type: IdentifierType, value: string) => normalizeIdentifier(type, value);

export const today = () => new Date().toISOString().slice(0, 10);

export function isoWeek(d = new Date()): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86_400_000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}

/** Fixed-window counter in a server-only collection. Throws resource-exhausted when over the limit. */
export async function takeQuota(key: string, limit: number, amount = 1): Promise<void> {
  const ref = db.collection('rateLimits').doc(key);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const used = snap.exists ? Number(snap.get('count')) || 0 : 0;
    if (used + amount > limit) throw new HttpsError('resource-exhausted', 'Daily limit reached. Try again tomorrow.');
    // expireAt drives a Firestore TTL policy so counters delete themselves.
    tx.set(ref, { count: used + amount, expireAt: new Date(Date.now() + 2 * 86_400_000) }, { merge: true });
  });
}
