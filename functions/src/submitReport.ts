import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { HMAC_KEY, REGION, SCAM_TYPES, canonical, db, hmac, isoWeek, parseItems, requireUser, takeQuota, today } from './lib.js';

const MAX_REPORTS_PER_DAY = 20;

/**
 * Records a scam report. Stores only `reports/{hmac}` = { type, count, firstSeen, lastSeen, scamType }.
 * No raw identifiers, screenshots or user IDs. `count` grows once per distinct reporter: dedupe uses
 * `reporters/{HMAC(uid|hmac)}`, which cannot be linked back to the user or across identifiers.
 * App Check token is consumed (replay protection); 20 identifiers per user per day.
 */
export const submitReport = onCall(
  { region: REGION, enforceAppCheck: true, consumeAppCheckToken: true, secrets: [HMAC_KEY], memory: '256MiB', maxInstances: 20, timeoutSeconds: 15 },
  async (req) => {
    const uid = requireUser(req);
    const items = parseItems(req.data, 20);
    const scamType = (req.data as { scamType?: unknown }).scamType;
    if (typeof scamType !== 'string' || !SCAM_TYPES.includes(scamType)) throw new HttpsError('invalid-argument', 'Bad scamType.');

    const valid = items
      .map(({ type, value }) => ({ type, c: canonical(type, value) }))
      .filter((x): x is { type: typeof x.type; c: string } => !!x.c);
    if (!valid.length) throw new HttpsError('invalid-argument', 'No valid identifiers.');

    const day = today();
    await takeQuota(`report_u_${hmac('rate', uid)}_${day}`, MAX_REPORTS_PER_DAY, valid.length);
    if (req.rawRequest.ip) await takeQuota(`report_ip_${hmac('ip', req.rawRequest.ip)}_${day}`, 100, valid.length);

    let accepted = 0;
    for (const { type, c } of valid) {
      const id = hmac('id', `${type}:${c}`);
      const reporterRef = db.collection('reporters').doc(hmac('reporter', `${uid}|${id}`));
      const reportRef = db.collection('reports').doc(id);
      const isNew = await db.runTransaction(async (tx) => {
        const [reporter, report] = await Promise.all([tx.get(reporterRef), tx.get(reportRef)]);
        if (reporter.exists) return false;
        const now = FieldValue.serverTimestamp();
        tx.create(reporterRef, { at: now });
        tx.set(reportRef, { type, scamType, count: FieldValue.increment(1), lastSeen: now, ...(report.exists ? {} : { firstSeen: now }) }, { merge: true });
        return true;
      });
      if (isNew) accepted++;
    }
    if (accepted) {
      await db.collection('weeklyStats').doc(isoWeek()).set(
        { week: isoWeek(), total: FieldValue.increment(accepted), byType: { [scamType]: FieldValue.increment(accepted) }, updatedAt: FieldValue.serverTimestamp() },
        { merge: true },
      );
    }
    return { accepted };
  },
);
