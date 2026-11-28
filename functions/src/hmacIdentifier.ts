import { onCall } from 'firebase-functions/v2/https';
import { HMAC_KEY, REGION, canonical, hmac, parseItems, requireUser, takeQuota, today } from './lib.js';

/**
 * Returns HMAC-SHA256(identifier) so the client can look up `reports/{hmac}` by exact ID.
 * App Check is enforced and lookups are rate-limited per user and per IP, so the function
 * cannot be used as an oracle to enumerate all phone numbers.
 */
export const hmacIdentifier = onCall(
  { region: REGION, enforceAppCheck: true, secrets: [HMAC_KEY], memory: '256MiB', maxInstances: 20, timeoutSeconds: 10 },
  async (req) => {
    const uid = requireUser(req);
    const items = parseItems(req.data, 20);
    const day = today();
    await takeQuota(`lookup_u_${hmac('rate', uid)}_${day}`, 300, items.length);
    if (req.rawRequest.ip) await takeQuota(`lookup_ip_${hmac('ip', req.rawRequest.ip)}_${day}`, 1500, items.length);
    return { hmacs: items.map(({ type, value }) => { const c = canonical(type, value); return c ? hmac('id', `${type}:${c}`) : null; }) };
  },
);
