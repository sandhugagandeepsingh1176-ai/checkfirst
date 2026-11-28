// Firestore security-rules tests. Run: npm run test:rules (starts the emulator via firebase-tools).
import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, getDocs, collection, query, limit, orderBy } from 'firebase/firestore';

const H = 'a'.repeat(64);
let env;

before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-checkfirst', firestore: { rules: readFileSync('firestore.rules', 'utf8') } });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    await setDoc(doc(db, 'reports', H), { type: 'phone', count: 5, scamType: 'investment' });
    await setDoc(doc(db, 'weeklyStats', '2026-W48'), { week: '2026-W48', total: 5 });
    await setDoc(doc(db, 'rateLimits', 'x'), { count: 1 });
  });
});
after(() => env.cleanup());

const anon = () => env.authenticatedContext('u1', { firebase: { sign_in_provider: 'anonymous' } }).firestore();
const analyst = () => env.authenticatedContext('a1', { analyst: true, email_verified: true }).firestore();

test('signed-in user can get one report by exact HMAC', () => assertSucceeds(getDoc(doc(anon(), 'reports', H))));
test('unauthenticated cannot read reports', () => assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), 'reports', H))));
test('non-HMAC ids are rejected', () => assertFails(getDoc(doc(anon(), 'reports', 'not-a-hash'))));
test('normal users cannot list reports', () => assertFails(getDocs(query(collection(anon(), 'reports'), limit(10)))));
test('nobody writes reports from a client', async () => {
  await assertFails(setDoc(doc(anon(), 'reports', H), { count: 999 }));
  await assertFails(setDoc(doc(analyst(), 'reports', H), { count: 999 }));
});
test('analyst can list reports (bounded) and read weekly stats', async () => {
  await assertSucceeds(getDocs(query(collection(analyst(), 'reports'), orderBy('count', 'desc'), limit(20))));
  await assertSucceeds(getDoc(doc(analyst(), 'weeklyStats', '2026-W48')));
});
test('analyst cannot do unbounded listing', () => assertFails(getDocs(query(collection(analyst(), 'reports'), limit(1000)))));
test('non-analyst cannot read weekly stats', () => assertFails(getDoc(doc(anon(), 'weeklyStats', '2026-W48'))));
test('unverified analyst claim is not enough', () =>
  assertFails(getDoc(doc(env.authenticatedContext('a2', { analyst: true, email_verified: false }).firestore(), 'weeklyStats', '2026-W48'))));
test('server-only collections are closed', async () => {
  await assertFails(getDoc(doc(analyst(), 'rateLimits', 'x')));
  await assertFails(setDoc(doc(anon(), 'reporters', 'x'), { at: 1 }));
  await assertFails(setDoc(doc(anon(), 'anything', 'x'), { a: 1 }));
});
