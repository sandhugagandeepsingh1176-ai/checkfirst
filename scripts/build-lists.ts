// One-off converter: official downloads -> web/public/data/*.json (Android bundles the same files).
// CheckFirst never scrapes the portals. Download the files yourself:
//   RBI:  rbi.org.in -> Citizen's Corner -> "DLAs deployed by Regulated Entities" -> export / save as CSV
//   MEA:  emigrate.gov.in -> "List of active RA" -> save as CSV
// then run:
//   node scripts/build-lists.ts --rbi scripts/input/rbi-dla.csv --emigrate scripts/input/emigrate-agents.csv [--date 2026-11-28] [--sample]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const args = Object.fromEntries(process.argv.slice(2).reduce<string[][]>((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]]] : a), []));
const root = join(import.meta.dirname, '..');
const fetchedAt = args.date ?? new Date().toISOString().slice(0, 10);
const sample = process.argv.includes('--sample') ? { sample: true } : {}; // UI shows a 'sample data' warning

/** Minimal RFC 4180 CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => x.trim()));
}

function column(rows: string[][], patterns: RegExp[]): { idx: number; body: string[][] } {
  for (let h = 0; h < Math.min(rows.length, 10); h++) {
    const idx = rows[h].findIndex((c) => patterns.some((p) => p.test(c)));
    if (idx >= 0) return { idx, body: rows.slice(h + 1) };
  }
  throw new Error(`No column matching ${patterns.join(' / ')}`);
}

function write(name: string, data: object) {
  const body = JSON.stringify(data, null, 1);
  for (const dir of [join(root, 'web', 'public', 'data')]) { // Android copies this folder at build time
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `${name}.json`), body);
  }
  console.log(`${name}.json: ${(data as { items: unknown[] }).items.length} items, fetchedAt ${fetchedAt}`);
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

if (args.rbi) {
  const rows = parseCsv(readFileSync(args.rbi, 'utf8'));
  const { idx, body } = column(rows, [/app\s*name/i, /name of (the )?(digital lending )?app/i, /\bdla\b/i]);
  const items = [...new Set(body.map((r) => clean(r[idx] ?? '')).filter((x) => x.length > 1))].sort();
  write('rbi-dla', { source: "RBI: DLAs deployed by Regulated Entities (Citizen's Corner)", sourceUrl: 'https://www.rbi.org.in/', fetchedAt, ...sample, items });
}

if (args.emigrate) {
  const rows = parseCsv(readFileSync(args.emigrate, 'utf8'));
  const { idx, body } = column(rows, [/registration\s*(no|number)/i, /\brc\b.*(no|number)/i, /licen[cs]e/i]);
  const statusCol = rows.find((r) => r.some((c) => /status/i.test(c)))?.findIndex((c) => /status/i.test(c)) ?? -1;
  const items = [...new Set(body
    .filter((r) => statusCol < 0 || !/expired|cancel|suspend/i.test(r[statusCol] ?? ''))
    .map((r) => clean(r[idx] ?? '').toUpperCase().replace(/\s+/g, ''))
    .filter((x) => x.length > 3))].sort();
  write('emigrate-agents', { source: 'eMigrate: list of active registered recruiting agents (MEA)', sourceUrl: 'https://emigrate.gov.in/', fetchedAt, ...sample, items });
}

if (!args.rbi && !args.emigrate) console.log('Nothing to do. Pass --rbi <csv> and/or --emigrate <csv>.');
