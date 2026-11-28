import { onSchedule } from 'firebase-functions/v2/scheduler';
import { db, isoWeek, REGION } from './lib.js';

/**
 * Every Monday 06:00 IST: freezes last week's anonymous aggregate (counts by scam type and the
 * most-reported HMACs as counts only) into weeklyStats/{week}. The analyst dashboard turns this
 * into a plain-language summary with Firebase AI Logic in ONLY_IN_CLOUD mode; no personal data is involved.
 */
export const weeklySummary = onSchedule(
  { region: REGION, schedule: '0 6 * * 1', timeZone: 'Asia/Kolkata', memory: '256MiB', maxInstances: 1 },
  async () => {
    const lastWeek = isoWeek(new Date(Date.now() - 7 * 86_400_000));
    const top = await db.collection('reports').orderBy('count', 'desc').limit(20).get();
    await db.collection('weeklyStats').doc(lastWeek).set(
      {
        week: lastWeek,
        closed: true,
        topReported: top.docs.map((d) => ({ id: d.id.slice(0, 12), type: d.get('type'), scamType: d.get('scamType'), count: d.get('count') })),
        closedAt: new Date(),
      },
      { merge: true },
    );
  },
);
