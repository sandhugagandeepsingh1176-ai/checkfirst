// Deterministic rules engine. No AI, no eval: rule packs are data (from Remote Config or bundled JSON)
// evaluated by a small, validated condition language. Every flag carries its rule, source and link.
import type { Extraction } from './schema';

export type Severity = 'danger' | 'warn';
export type Op =
  | 'truthy' | 'falsy' | 'nonEmpty' | 'empty' | 'eq' | 'neq' | 'in' | 'gt' | 'gte' | 'lt' | 'lte'
  | 'anyMatch' | 'anyNotMatch' | 'anyInList' | 'anyNotInList' | 'textMatches';
export type Value = string | number | boolean | string[] | { config: string };
export type Cond =
  | { all: Cond[] } | { any: Cond[] } | { not: Cond } | { count: Cond[]; min: number }
  | { signal: string } | { field: string; op: Op; value?: Value };

export interface Rule { id: string; when: Cond; severity: Severity; message: string; messageHi?: string; source: string; sourceUrl: string }
export interface PackAction { type: 'copyAndOpen' | 'open' | 'call'; label: string; labelHi?: string; url?: string; number?: string; copyField?: string }
export interface RulePack {
  id: string; version: number; title: string; titleHi?: string; onDeviceOnly?: boolean;
  triggers: { always?: boolean; scamTypes?: string[]; keywords?: string[] };
  rules: Rule[]; actions: PackAction[];
}

export interface Flag { packId: string; ruleId: string; severity: Severity; message: string; messageHi?: string; source: string; sourceUrl: string }
export type Level = 'safe' | 'check' | 'danger';
export interface Verdict { level: Level; flags: Flag[]; packsApplied: string[]; actions: PackAction[]; noPackMatched: boolean }

/** Name lists are matched on normalised names; domain lists on host suffix. */
export interface NamedList { kind: 'name' | 'domain' | 'licence'; items: Set<string> }
export interface EngineCtx {
  config: Record<string, unknown>;      // feeCapInr, hubCities, ...
  lists: Record<string, NamedList>;    // rbiDla, emigrateAgents, marketplaces, remoteAccessApps
}

const OPS = new Set<Op>(['truthy', 'falsy', 'nonEmpty', 'empty', 'eq', 'neq', 'in', 'gt', 'gte', 'lt', 'lte', 'anyMatch', 'anyNotMatch', 'anyInList', 'anyNotInList', 'textMatches']);
const ROOTS = new Set(['scamTypeGuess', 'language', 'signals', 'identifiers', 'text']);
const MAX_DEPTH = 8;
const MAX_REGEX = 200;

export const normName = (s: string) => s.toLowerCase().normalize('NFKC').replace(/\b(?:app|apk|application|loan app)\b/g, '').replace(/[^a-z0-9ऀ-ॿ]/g, '');
export const normLicence = (s: string) => s.toUpperCase().replace(/\s+/g, '');
export function hostOf(u: string): string {
  try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).hostname.toLowerCase().replace(/^www\./, ''); }
  catch { return u.toLowerCase(); }
}

function resolve(path: string, e: Extraction, text: string): unknown {
  const parts = path.split('.');
  if (!ROOTS.has(parts[0]) || parts.some((p) => p === '__proto__' || p === 'constructor' || p === 'prototype')) return undefined;
  if (parts[0] === 'text') return text;
  let cur: unknown = e;
  for (const p of parts) {
    if (cur === null || typeof cur !== 'object' || !Object.prototype.hasOwnProperty.call(cur, p)) return undefined;
    cur = (cur as Record<string, unknown>)[p];
  }
  // bankAccounts → flatten to account numbers so list ops work on them
  if (path === 'identifiers.bankAccounts' && Array.isArray(cur)) return (cur as { account: string; ifsc: string }[]).map((b) => b.account || b.ifsc);
  return cur;
}

const asArray = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v === undefined || v === null || v === '' ? [] : [String(v)]);
const regexCache = new Map<string, RegExp>();
function rx(src: string): RegExp {
  let r = regexCache.get(src);
  if (!r) { r = new RegExp(src, 'iu'); regexCache.set(src, r); }
  return r;
}

function inList(v: string, list: NamedList | undefined): boolean {
  if (!list) return false;
  if (list.kind === 'domain') {
    const h = hostOf(v);
    for (const d of list.items) if (h === d || h.endsWith(`.${d}`)) return true;
    return false;
  }
  return list.items.has(list.kind === 'licence' ? normLicence(v) : normName(v));
}

function value(v: Value | undefined, ctx: EngineCtx): unknown {
  if (v && typeof v === 'object' && !Array.isArray(v) && 'config' in v) return ctx.config[v.config];
  return v;
}

export function evalCond(c: Cond, e: Extraction, text: string, ctx: EngineCtx, depth = 0): boolean {
  if (depth > MAX_DEPTH) return false;
  if ('all' in c) return c.all.length > 0 && c.all.every((x) => evalCond(x, e, text, ctx, depth + 1));
  if ('any' in c) return c.any.some((x) => evalCond(x, e, text, ctx, depth + 1));
  if ('not' in c) return !evalCond(c.not, e, text, ctx, depth + 1);
  if ('count' in c) return c.count.filter((x) => evalCond(x, e, text, ctx, depth + 1)).length >= c.min;
  if ('signal' in c) return resolve(`signals.${c.signal}`, e, text) === true;

  const got = resolve(c.field, e, text);
  const want = value(c.value, ctx);
  const arr = asArray(got);
  switch (c.op) {
    case 'truthy': return !!got && (!Array.isArray(got) || got.length > 0);
    case 'falsy': return !got || (Array.isArray(got) && got.length === 0);
    case 'nonEmpty': return arr.length > 0;
    case 'empty': return arr.length === 0;
    case 'eq': return String(got ?? '').toLowerCase() === String(want ?? '').toLowerCase();
    case 'neq': return String(got ?? '').toLowerCase() !== String(want ?? '').toLowerCase();
    case 'in': {
      const s = String(got ?? '').toLowerCase().trim();
      return !!s && asArray(want).some((w) => w.toLowerCase() === s);
    }
    case 'gt': case 'gte': case 'lt': case 'lte': {
      if (typeof got !== 'number' || typeof want !== 'number') return false;
      return c.op === 'gt' ? got > want : c.op === 'gte' ? got >= want : c.op === 'lt' ? got < want : got <= want;
    }
    case 'anyMatch': return typeof want === 'string' && arr.some((x) => rx(want).test(x));
    case 'anyNotMatch': return typeof want === 'string' && arr.some((x) => !rx(want).test(x));
    case 'anyInList': return typeof want === 'string' && arr.some((x) => inList(x, ctx.lists[want]));
    // Only meaningful when the list is loaded: an empty/missing list never produces a "not in list" flag.
    case 'anyNotInList': {
      const list = typeof want === 'string' ? ctx.lists[want] : undefined;
      return !!list && list.items.size > 0 && arr.some((x) => !inList(x, list));
    }
    case 'textMatches': return typeof want === 'string' && rx(want).test(String(got ?? ''));
  }
}

export function packApplies(p: RulePack, e: Extraction, text: string): boolean {
  if (p.triggers.always) return true;
  if (p.triggers.scamTypes?.includes(e.scamTypeGuess)) return true;
  const hay = `${text}\n${e.visibleText}`;
  return (p.triggers.keywords ?? []).some((k) => rx(k).test(hay));
}

/**
 * Evaluates all packs. Danger if any danger flag or a crowd-reported identifier with danger,
 * Check more if any warning / crowd hit / scam-shaped message with no rule broken, else Safe.
 */
export function evaluate(packs: RulePack[], e: Extraction, text: string, ctx: EngineCtx, extraFlags: Flag[] = []): Verdict {
  const flags: Flag[] = [];
  const applied: string[] = [];
  const actions: PackAction[] = [];
  const seen = new Set<string>();
  for (const p of packs) {
    if (!packApplies(p, e, text)) continue;
    applied.push(p.id);
    actions.push(...p.actions);
    for (const r of p.rules) {
      let hit = false;
      try { hit = evalCond(r.when, e, text, ctx); } catch { hit = false; }
      if (hit && !seen.has(r.message)) {
        seen.add(r.message);
        flags.push({ packId: p.id, ruleId: r.id, severity: r.severity, message: r.message, messageHi: r.messageHi, source: r.source, sourceUrl: r.sourceUrl });
      }
    }
  }
  flags.push(...extraFlags);
  const specific = applied.filter((id) => id !== 'universal');
  const level: Level = flags.some((f) => f.severity === 'danger') ? 'danger'
    : flags.length > 0 || (e.scamTypeGuess !== 'unknown' && specific.length > 0) ? 'check' : 'safe';
  flags.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'danger' ? -1 : 1));
  return { level, flags, packsApplied: applied, actions, noPackMatched: specific.length === 0 };
}

// ---------- pack validation (Remote Config content is checked before it is trusted) ----------
function validCond(c: unknown, depth = 0): boolean {
  if (depth > MAX_DEPTH || !c || typeof c !== 'object' || Array.isArray(c)) return false;
  const o = c as Record<string, unknown>;
  if (Array.isArray(o.all)) return o.all.length > 0 && o.all.every((x) => validCond(x, depth + 1));
  if (Array.isArray(o.any)) return o.any.length > 0 && o.any.every((x) => validCond(x, depth + 1));
  if ('not' in o) return validCond(o.not, depth + 1);
  if (Array.isArray(o.count)) return typeof o.min === 'number' && o.count.every((x) => validCond(x, depth + 1));
  if (typeof o.signal === 'string') return /^[a-zA-Z]{2,40}$/.test(o.signal);
  if (typeof o.field !== 'string' || !OPS.has(o.op as Op)) return false;
  if (!ROOTS.has(o.field.split('.')[0])) return false;
  if (['anyMatch', 'anyNotMatch', 'textMatches'].includes(o.op as string)) {
    if (typeof o.value !== 'string' || o.value.length > MAX_REGEX) return false;
    try { new RegExp(o.value, 'iu'); } catch { return false; }
  }
  return true;
}

const isHttps = (u: unknown) => typeof u === 'string' && /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(?:\/[^\s]*)?$/i.test(u);

export function validatePack(p: unknown): p is RulePack {
  if (!p || typeof p !== 'object') return false;
  const o = p as RulePack;
  if (typeof o.id !== 'string' || !/^[a-z_]{2,40}$/.test(o.id) || typeof o.version !== 'number' || typeof o.title !== 'string') return false;
  if (!o.triggers || typeof o.triggers !== 'object') return false;
  for (const k of o.triggers.keywords ?? []) {
    if (typeof k !== 'string' || k.length > MAX_REGEX) return false;
    try { new RegExp(k, 'iu'); } catch { return false; }
  }
  if (!Array.isArray(o.rules) || !Array.isArray(o.actions)) return false;
  for (const r of o.rules) {
    if (typeof r.id !== 'string' || (r.severity !== 'danger' && r.severity !== 'warn') || typeof r.message !== 'string' || typeof r.source !== 'string' || !isHttps(r.sourceUrl) || !validCond(r.when)) return false;
  }
  for (const a of o.actions) {
    if (!['copyAndOpen', 'open', 'call'].includes(a.type) || typeof a.label !== 'string') return false;
    if (a.type !== 'call' && !isHttps(a.url)) return false;
    if (a.type === 'call' && !/^\d{3,12}$/.test(a.number ?? '')) return false;
  }
  return true;
}

/** Keeps valid packs from Remote Config, falling back per-pack to the bundled version. */
export function mergePacks(bundled: RulePack[], remote: unknown): RulePack[] {
  const byId = new Map(bundled.map((p) => [p.id, p]));
  if (Array.isArray(remote)) {
    for (const p of remote) {
      if (validatePack(p) && (!byId.has(p.id) || p.version >= byId.get(p.id)!.version)) byId.set(p.id, p);
    }
  }
  // Universal pack last so specific flags come first.
  return [...byId.values()].sort((a, b) => (a.id === 'universal' ? 1 : b.id === 'universal' ? -1 : 0));
}
