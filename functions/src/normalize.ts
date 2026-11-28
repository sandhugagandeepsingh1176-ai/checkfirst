// Canonical identifier normalisation. Shared by the web client (imported directly) and the
// Cloud Functions, so the same identifier always produces the same HMAC.
export const IDENTIFIER_TYPES = ['phone', 'upi', 'account', 'email', 'handle'] as const;
export type IdentifierType = (typeof IDENTIFIER_TYPES)[number];

/** Returns the canonical form, or null if the value is not a plausible identifier of that type. */
export function normalizeIdentifier(type: IdentifierType, raw: string): string | null {
  if (typeof raw !== 'string' || raw.length > 256) return null;
  const v = raw.normalize('NFKC').trim().toLowerCase();
  switch (type) {
    case 'phone': {
      let d = v.replace(/\D/g, '');
      if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
      else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
      return /^\d{10}$/.test(d) ? `+91${d}` : null;
    }
    case 'upi':
      return /^[a-z0-9][a-z0-9._-]{1,255}@[a-z][a-z0-9]{2,63}$/.test(v) ? v : null;
    case 'account': {
      const d = v.replace(/[\s-]/g, '');
      return /^\d{9,18}$/.test(d) ? d : null;
    }
    case 'email':
      return /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(v) ? v : null;
    case 'handle': {
      const h = v.replace(/^https?:\/\/(www\.)?/, '').replace(/^(t\.me|telegram\.me|instagram\.com|facebook\.com|x\.com|twitter\.com)\//, '').replace(/^@/, '').replace(/\/$/, '');
      return /^[a-z0-9_.]{3,40}$/.test(h) ? h : null;
    }
  }
  return null;
}
