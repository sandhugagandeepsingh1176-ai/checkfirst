import './styles.css';
import { signInWithEmailAndPassword, onAuthStateChanged, signOut } from 'firebase/auth';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { initFirebase } from './firebase';
import { generate } from './ai';
import { route } from './routing';
import { $, h, plain } from './ui/dom';

const status = (msg: string) => { const s = $('#status'); s.hidden = !msg; s.textContent = msg; };

function bars(el: HTMLElement, rows: [string, number][]) {
  const max = Math.max(1, ...rows.map(([, n]) => n));
  el.replaceChildren(...(rows.length ? rows.map(([label, n]) => {
    const fill = h('div', { class: 'bar-fill' });
    fill.style.width = `${(n / max) * 100}%`; // CSSOM, allowed by the CSP
    return h('div', { class: 'bar' }, h('span', {}, label), h('div', { class: 'bar-track', role: 'img', 'aria-label': `${label}: ${n}` }, fill), h('b', {}, String(n)));
  }) : [h('p', { class: 'muted' }, 'No reports yet.')]));
}

interface Week { week: string; total?: number; byType?: Record<string, number> }

async function load() {
  const fb = initFirebase()!;
  const [weeksSnap, topSnap] = await Promise.all([
    getDocs(query(collection(fb.db, 'weeklyStats'), orderBy('week', 'desc'), limit(8))),
    getDocs(query(collection(fb.db, 'reports'), orderBy('count', 'desc'), limit(20))),
  ]);
  const weeks = weeksSnap.docs.map((d) => d.data() as Week);
  const current = weeks[0];
  const byType = Object.entries(current?.byType ?? {}).sort((a, b) => b[1] - a[1]);
  $('#kpis').replaceChildren(
    h('div', { class: 'kpi' }, h('b', {}, String(current?.total ?? 0)), 'reports this week'),
    h('div', { class: 'kpi' }, h('b', {}, String(weeks.reduce((s, w) => s + (w.total ?? 0), 0))), 'reports, last 8 weeks'),
    h('div', { class: 'kpi' }, h('b', {}, byType[0]?.[0].replace(/_/g, ' ') ?? '—'), 'top scam type'),
  );
  bars($('#by-type'), byType.map(([k, n]) => [k.replace(/_/g, ' '), n]));
  bars($('#by-week'), weeks.slice().reverse().map((w) => [w.week, w.total ?? 0]));
  bars($('#top'), topSnap.docs.map((d) => [`${String(d.get('type'))} ${d.id.slice(0, 8)}…`, Number(d.get('count')) || 0]));

  $('#summary-btn').onclick = async () => {
    const r = route('weeklySummary', { sextortion: false, deviceAvailable: false, cloudFallbackEnabled: true });
    const out = $('#summary');
    out.textContent = 'Writing summary…';
    const counts = { weeks: weeks.map((w) => ({ week: w.week, total: w.total ?? 0, byType: w.byType ?? {} })) };
    try {
      const g = await generate(r.mode!, [{ text: `You brief Indian cyber-crime police. From these anonymous weekly scam-report counts, write a 5-bullet summary: trends, the fastest-growing scam type, and one public-awareness message. Counts only; do not invent numbers.\n${JSON.stringify(counts)}` }], { maxOutputTokens: 400 });
      out.replaceChildren(h('p', { class: 'pre' }, plain(g.text)), h('p', { class: 'muted small' }, 'Read by: ', h('span', { class: `badge badge-${g.source}` }, h('span', { class: 'dot' }), g.source === 'on_device' ? 'on device' : 'cloud')));
    } catch (e) { out.textContent = `Could not generate: ${e instanceof Error ? e.message : e}`; }
  };
}

function boot() {
  const fb = initFirebase();
  if (!fb) { status('Firebase is not configured.'); return; }
  onAuthStateChanged(fb.auth, async (user) => {
    $('#signout').hidden = !user || user.isAnonymous;
    if (!user || user.isAnonymous) { $('#login').hidden = false; $('#dash').hidden = true; return; }
    const token = await user.getIdTokenResult(true);
    if (token.claims.analyst !== true) { status('This account does not have analyst access.'); $('#login').hidden = true; return; }
    $('#login').hidden = true; $('#dash').hidden = false; status('');
    try { await load(); } catch (e) { status(`Could not load data: ${e instanceof Error ? e.message : e}`); }
  });
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await signInWithEmailAndPassword(fb.auth, $<HTMLInputElement>('#email').value.trim(), $<HTMLInputElement>('#password').value);
      $('#login-error').textContent = '';
    } catch { $('#login-error').textContent = 'Sign-in failed.'; } // generic: no account enumeration
  });
  $('#signout').addEventListener('click', () => void signOut(fb.auth));
}
boot();
