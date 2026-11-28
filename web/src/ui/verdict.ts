// Verdict + Act screens.
import { h, extLink, copy, toast, badge } from './dom';
import { t, getLang } from '../i18n';
import { redact } from '../redact';
import type { ExtractResult } from '../extract';
import type { Verdict, PackAction } from '../rules';
import type { Ident } from '../crowd';

const I4C = 'https://cybercrime.gov.in/';
const SEBI = 'https://siportal.sebi.gov.in/intermediary/sebi-check';
const SAFE_BROWSING = 'https://transparencyreport.google.com/safe-browsing/search';
const EMIGRATE = 'https://emigrate.gov.in/';

interface Props {
  res: ExtractResult;
  verdict: Verdict;
  ids: Ident[];
  crowdHits: Map<string, number>;
  typed: string;
  onCloud: () => void;
  onExplain: (out: HTMLElement) => void;
  onOpinion: (redacted: string, out: HTMLElement) => void;
  onReport: () => void;
  shareText: string;
  typeLabel: string;
  canReport: boolean;
  canAI: boolean;
  deviceAvailable: boolean;
}

const labels = () => ({ onDevice: t('onDevice'), inCloud: t('inCloud'), rulesOnly: t('rulesOnly') });

function copyOpen(value: string, url: string, label: string, hint = '') {
  return h('button', {
    type: 'button', class: 'btn btn-small',
    'aria-label': `${label}: ${value}`,
    onclick: async () => {
      const ok = await copy(value);
      window.open(url, '_blank', 'noopener,noreferrer');
      toast(ok ? `${t('copied')}${hint ? ` ${hint}` : ''}` : value);
    },
  }, label);
}

function idRow(kind: string, value: string, buttons: HTMLElement[], hits?: number) {
  return h('li', { class: `id-row${hits ? ' hit' : ''}` },
    h('span', { class: 'id-kind' }, kind),
    h('code', { class: 'id-value' }, value),
    hits ? h('span', { class: 'pill pill-danger' }, `${hits}× reported`) : null,
    h('span', { class: 'id-actions' }, ...buttons));
}

export function renderVerdict(p: Props): HTMLElement {
  const { res, verdict: v, ids } = p;
  const hi = getLang() === 'hi';
  const wrap = h('div', { class: 'stack' });

  // ----- verdict card -----
  const icon = v.level === 'danger' ? '!' : v.level === 'check' ? '?' : '✓';
  wrap.append(h('article', { class: `card verdict verdict-${v.level}`, 'aria-labelledby': 'verdict-title' },
    h('div', { class: 'verdict-head' },
      h('span', { class: 'verdict-icon', 'aria-hidden': 'true' }, icon),
      h('div', {},
        h('h2', { id: 'verdict-title' }, t(`verdict_${v.level}`)),
        h('p', {}, t(`verdict_${v.level}_sub`)))),
    h('p', { class: 'verdict-meta' },
      `${t('readBy')}: `, badge(res.source, labels()),
      res.extraction.scamTypeGuess !== 'unknown' ? h('span', { class: 'pill' }, p.typeLabel) : null),
    res.sextortion ? h('p', { class: 'privacy-note' }, t('sextortionNote')) : null,
  ));

  // ----- flags -----
  if (v.flags.length) {
    wrap.append(h('section', { class: 'card', 'aria-labelledby': 'flags-title' },
      h('h3', { id: 'flags-title' }, t('flagsTitle')),
      h('ul', { class: 'flags' }, ...v.flags.map((f) => h('li', { class: `flag flag-${f.severity}` },
        h('span', { class: 'flag-sev' }, f.severity === 'danger' ? t('sevDanger') : t('sevCheck')),
        h('p', {}, hi && f.messageHi ? f.messageHi : f.message),
        h('p', { class: 'flag-src' }, `${t('source')}: `, extLink(f.sourceUrl, f.source))))),
    ));
  }

  // ----- explanation -----
  if (p.canAI && v.flags.length) {
    const out = h('div', { class: 'explain-out' });
    const btn = h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { btn.remove(); p.onExplain(out); } }, t('explain'));
    wrap.append(h('section', { class: 'card' }, btn, out));
  }

  // ----- cloud offer (never for sextortion; routing also enforces this) -----
  if (p.res.offerCloud && !res.sextortion) {
    wrap.append(h('section', { class: 'card cloud-offer' },
      h('h3', {}, t('cloudOfferTitle')),
      h('p', {}, t('cloudOfferBody')),
      h('button', { type: 'button', class: 'btn', onclick: p.onCloud }, t('cloudOfferBtn'))));
  }

  // ----- unknown type: redacted AI opinion -----
  if (p.canAI && v.noPackMatched && !res.sextortion && navigator.onLine) {
    const source = (res.extraction.visibleText || p.typed).trim();
    if (source.length > 20) {
      const redacted = redact(source, res.extraction);
      const out = h('div', { class: 'explain-out' });
      const btn = h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { btn.remove(); p.onOpinion(redacted, out); } }, t('opinionBtn'));
      wrap.append(h('section', { class: 'card' },
        h('h3', {}, t('opinionTitle')), h('p', {}, t('opinionBody')),
        h('pre', { class: 'redacted' }, redacted.slice(0, 1200)), btn, out));
    }
  }

  // ----- identifiers -----
  const e = res.extraction.identifiers;
  const rows: HTMLElement[] = [];
  const hint = '(Report & Check Suspect → Check Suspect)';
  for (const id of ids) {
    const btns = [copyOpen(id.display, I4C, t('checkI4C'), hint)];
    if (id.type === 'upi' || id.type === 'account') btns.push(copyOpen(id.display, SEBI, t('checkSEBI')));
    rows.push(idRow(id.type.toUpperCase(), id.display, btns, p.crowdHits.get(id.display)));
  }
  e.bankAccounts.filter((b) => b.ifsc).forEach((b) => rows.push(idRow('IFSC', b.ifsc, [])));
  e.urls.forEach((u) => rows.push(idRow('LINK', u, [copyOpen(u, SAFE_BROWSING, 'Safe Browsing')])));
  e.agentLicenceNumbers.forEach((l) => rows.push(idRow('AGENT RC', l, [copyOpen(l, EMIGRATE, 'eMigrate')])));
  e.appNames.forEach((a) => rows.push(idRow('APP', a, [])));
  e.claimedOrganisations.forEach((o) => rows.push(idRow('CLAIMS TO BE', o, [])));
  wrap.append(h('section', { class: 'card', 'aria-labelledby': 'ids-title' },
    h('h3', { id: 'ids-title' }, t('idsTitle')),
    rows.length ? h('ul', { class: 'ids' }, ...rows) : h('p', { class: 'muted' }, t('idsNone'))));

  // ----- act -----
  const packActions = dedupe(v.actions).filter((a) => a.type !== 'call').map((a) => {
    const label = hi && a.labelHi ? a.labelHi : a.label;
    if (a.type === 'copyAndOpen') {
      const val = firstValue(res, a.copyField);
      return val ? copyOpen(val, a.url!, label) : null;
    }
    return extLink(a.url!, label, 'btn');
  }).filter((x): x is HTMLButtonElement | HTMLAnchorElement => !!x);

  wrap.append(h('section', { class: 'card act', 'aria-labelledby': 'act-title' },
    h('h3', { id: 'act-title' }, t('actTitle')),
    h('div', { class: 'act-grid' },
      h('a', { href: 'tel:1930', class: 'btn btn-danger' }, t('report1930')),
      extLink('https://cybercrime.gov.in/', t('reportPortal'), 'btn'),
      extLink(`https://wa.me/?text=${encodeURIComponent(p.shareText)}`, t('warnFamily'), 'btn btn-wa'),
      ...packActions,
      p.canReport ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: p.onReport }, t('crowdReport')) : null)));

  return wrap;
}

function dedupe(a: PackAction[]): PackAction[] {
  const seen = new Set<string>();
  return a.filter((x) => { const k = `${x.type}|${x.url}|${x.copyField}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

function firstValue(res: ExtractResult, field?: string): string | null {
  if (!field?.startsWith('identifiers.')) return null;
  const k = field.split('.')[1] as keyof ExtractResult['extraction']['identifiers'];
  const v = res.extraction.identifiers[k];
  if (!Array.isArray(v) || !v.length) return null;
  const first = v[0] as unknown;
  return typeof first === 'string' ? first : (first as { account: string }).account || null;
}
