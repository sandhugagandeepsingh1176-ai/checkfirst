// Regenerates web/src/locales/<code>.json with Gemini (through Firebase AI Logic + App Check).
// Needs: `npm run dev` running and a Chrome window on http://localhost:5173 started with
// --remote-debugging-port=9333 (Firebase configured in web/.env, App Check debug token registered).
//   node scripts/translate-locales.ts            all languages, only missing/invalid keys
//   node scripts/translate-locales.ts ta ur      just these
// Keys that already exist and pass validation are kept, so hand-corrected translations are never overwritten.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const port = process.env.CDP_PORT ?? '9333';
const langsSrc = readFileSync(join(root, 'web/src/langs.ts'), 'utf8');
const allCodes = [...langsSrc.matchAll(/code: '([a-z]+)'/g)].map((m) => m[1]).filter((c) => c !== 'en');
const codes = process.argv.slice(2).length ? process.argv.slice(2) : allCodes;

const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()) as { type: string; url: string; webSocketDebuggerUrl: string }[];
const page = pages.find((p) => p.type === 'page' && p.url.startsWith('http://localhost:5173'));
if (!page) throw new Error('Open http://localhost:5173 in the debug Chrome first.');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let seq = 0;
function evaluate(expression: string): Promise<unknown> {
  const id = ++seq;
  ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  return new Promise((resolve, reject) => {
    const on = (m: MessageEvent) => {
      const d = JSON.parse(String(m.data));
      if (d.id !== id) return;
      ws.removeEventListener('message', on);
      if (d.result?.exceptionDetails) reject(new Error(d.result.exceptionDetails.exception?.description ?? 'evaluate failed'));
      else resolve(d.result?.result?.value);
    };
    ws.addEventListener('message', on);
  });
}

// Files are written only at the end: writing into web/src while the dev server runs reloads the page,
// which would abort the next language mid-translation.
const results: [string, unknown][] = [];
for (const code of codes) {
  const file = join(root, 'web/src/locales', `${code}.json`);
  const existing = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined;
  const t0 = Date.now();
  const { locale, issues } = (await evaluate(`import('/src/dev/translate.ts').then((m) => m.translate(${JSON.stringify(code)}, ${JSON.stringify(existing ?? null)}))`)) as { locale: unknown; issues: string[] };
  results.push([file, locale]);
  const counts = Object.entries(locale as Record<string, object>).map(([k, v]) => `${k}=${Object.keys(v).length}`).join(' ');
  console.log(`${code}: ${counts} in ${((Date.now() - t0) / 1000).toFixed(0)}s${issues.length ? `, ${issues.length} issue(s):\n  ${issues.join('\n  ')}` : ''}`);
}
ws.close();
for (const [file, locale] of results) writeFileSync(file, JSON.stringify(locale, null, 1) + '\n');
console.log(`Wrote ${results.length} locale file(s).`);
