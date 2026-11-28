// Grants the `analyst` custom claim to a police/NGO dashboard user.
// Needs Application Default Credentials for the project (gcloud auth application-default login),
// never a key file committed to the repo.
//   node scripts/set-analyst.ts analyst@example.org          (grant)
//   node scripts/set-analyst.ts analyst@example.org --revoke (revoke)
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';

const [email, flag] = process.argv.slice(2);
if (!email) { console.error('Usage: node scripts/set-analyst.ts <email> [--revoke]'); process.exit(1); }
initializeApp({ credential: applicationDefault() });
const auth = getAuth();
const user = await auth.getUserByEmail(email);
const revoke = flag === '--revoke';
await auth.setCustomUserClaims(user.uid, revoke ? { analyst: null } : { ...(user.customClaims ?? {}), analyst: true });
if (!revoke && !user.emailVerified) console.warn('Note: Firestore rules also require email_verified. Verify the address (or set emailVerified in the console).');
await auth.revokeRefreshTokens(user.uid); // force a fresh ID token with the new claim
console.log(`${revoke ? 'Revoked' : 'Granted'} analyst for ${email}.`);
