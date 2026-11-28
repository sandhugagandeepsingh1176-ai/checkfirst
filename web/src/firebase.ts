// Firebase bootstrap: App Check first (so every later call is attested), then Auth, Firestore,
// Remote Config and Functions. Config comes from VITE_* env vars, never from source.
import { initializeApp, type FirebaseApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAuth, signInAnonymously, onAuthStateChanged, type Auth, type User } from 'firebase/auth';
import { initializeFirestore, persistentLocalCache, persistentMultipleTabManager, type Firestore } from 'firebase/firestore';
import { getRemoteConfig, fetchAndActivate, getAll, type RemoteConfig } from 'firebase/remote-config';
import { getFunctions, type Functions } from 'firebase/functions';
import { initAI } from './ai';

// Each variable is read statically (import.meta.env.X) so Vite inlines only what is used and
// strips the dev-only branch below from production bundles. Never alias import.meta.env.
const config = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const firebaseConfigured = Object.values(config).every((v) => typeof v === 'string' && v.length > 0) && !!import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY;

export interface FB { app: FirebaseApp; auth: Auth; db: Firestore; rc: RemoteConfig; fns: Functions }
let fb: FB | null = null;

export function initFirebase(): FB | null {
  if (fb) return fb;
  if (!firebaseConfigured) return null;
  // Debug tokens only exist in `vite dev`; this whole branch (and the token) is removed from production builds.
  if (import.meta.env.DEV && import.meta.env.VITE_APPCHECK_DEBUG === 'true') {
    (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN: boolean | string }).FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
  }
  const app = initializeApp(config);
  initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY), isTokenAutoRefreshEnabled: true });
  const auth = getAuth(app);
  const db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
  const rc = getRemoteConfig(app);
  rc.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000;
  const fns = getFunctions(app, import.meta.env.VITE_FUNCTIONS_REGION || 'asia-south1');
  initAI(app);
  fb = { app, auth, db, rc, fns };
  return fb;
}

/** Anonymous sign-in for normal users. Resolves to the current user (or null offline/unconfigured). */
export function ensureAnonymousUser(): Promise<User | null> {
  const f = initFirebase();
  if (!f) return Promise.resolve(null);
  return new Promise((resolve) => {
    const off = onAuthStateChanged(f.auth, async (u) => {
      off();
      if (u) return resolve(u);
      try { resolve((await signInAnonymously(f.auth)).user); } catch { resolve(null); }
    });
  });
}

/** Fetches Remote Config with a short timeout; returns raw string values (empty object if unavailable). */
export async function remoteValues(): Promise<Record<string, string>> {
  const f = initFirebase();
  if (!f) return {};
  try {
    await Promise.race([fetchAndActivate(f.rc), new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))]);
  } catch { /* use last activated / defaults */ }
  return Object.fromEntries(Object.entries(getAll(f.rc)).map(([k, v]) => [k, v.asString()]));
}
