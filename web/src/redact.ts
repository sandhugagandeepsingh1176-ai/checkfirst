// Removes every identifier before any text is sent to a cloud model.
import { RE } from './local';
import { LIST_IDENTIFIERS, type Extraction } from './schema';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Replaces extracted identifiers and anything regex-detectable with typed placeholders. */
export function redact(text: string, e?: Extraction): string {
  let out = text.normalize('NFKC');
  const labels: Record<string, string> = {
    upiIds: '[UPI_ID]', phoneNumbers: '[PHONE]', urls: '[LINK]', appNames: '[APP]', emails: '[EMAIL]',
    socialHandles: '[HANDLE]', agentLicenceNumbers: '[LICENCE]', claimedOrganisations: '[ORG]',
  };
  if (e) {
    const items: [string, string][] = [];
    for (const k of LIST_IDENTIFIERS) for (const v of e.identifiers[k]) if (v.trim().length >= 2) items.push([v.trim(), labels[k]]);
    for (const b of e.identifiers.bankAccounts) {
      if (b.account) items.push([b.account, '[ACCOUNT]']);
      if (b.ifsc) items.push([b.ifsc, '[IFSC]']);
    }
    // Longest first so "abc@upi" is replaced before "abc".
    items.sort((a, b) => b[0].length - a[0].length);
    for (const [v, label] of items) {
      // Allow flexible whitespace/dashes inside numbers (e.g. "98765 43210").
      const pattern = /^\+?[\d\s-]+$/.test(v) ? v.replace(/[\s-]/g, '').split('').map(esc).join('[\\s-]?') : esc(v);
      out = out.replace(new RegExp(pattern, 'gi'), label);
    }
  }
  out = out
    .replace(RE.email, '[EMAIL]')
    .replace(RE.upi, '[UPI_ID]')
    .replace(RE.url, '[LINK]')
    .replace(RE.handle, ' [HANDLE]')
    .replace(RE.licence, '[LICENCE]')
    .replace(RE.ifsc, '[IFSC]')
    .replace(RE.phone, '[PHONE]')
    .replace(/\d[\d\s-]{7,}\d/g, '[NUMBER]'); // any remaining long digit run (accounts, Aadhaar, card numbers)
  return out;
}
