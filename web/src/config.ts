// Loads Remote Config, validates every value, and falls back to bundled defaults.
import { remoteValues } from './firebase';
import { BUNDLED_PACKS, DEFAULT_CONFIG, type AppConfig, type OfficialList } from './packs';
import { mergePacks, type RulePack } from './rules';
import { setCloudModel } from './ai';

export interface Loaded { cfg: AppConfig; packs: RulePack[]; official: { rbiDla?: OfficialList; emigrateAgents?: OfficialList } }

function json(s: string | undefined): unknown {
  if (!s) return undefined;
  try { return JSON.parse(s); } catch { return undefined; }
}
const strList = (v: unknown, max = 200): string[] | undefined =>
  Array.isArray(v) && v.every((x) => typeof x === 'string' && x.length < 100) ? (v as string[]).slice(0, max) : undefined;

export function applyRemote(raw: Record<string, string>): { cfg: AppConfig; packs: RulePack[] } {
  const cfg = structuredClone(DEFAULT_CONFIG);
  const fee = Number(raw.feeCapInr);
  if (Number.isFinite(fee) && fee > 0 && fee < 10_000_000) cfg.feeCapInr = fee;
  const min = Number(raw.minReportsToFlag);
  if (Number.isInteger(min) && min >= 2 && min <= 1000) cfg.minReportsToFlag = min;
  if (raw.cloudFallbackEnabled === 'true' || raw.cloudFallbackEnabled === 'false') cfg.cloudFallbackEnabled = raw.cloudFallbackEnabled === 'true';
  cfg.hubCities = strList(json(raw.hubCities))?.map((c) => c.toLowerCase()) ?? cfg.hubCities;
  cfg.marketplaces = strList(json(raw.marketplaces)) ?? cfg.marketplaces;
  cfg.remoteAccessApps = strList(json(raw.remoteAccessApps)) ?? cfg.remoteAccessApps;
  if (raw.cloudModel) cfg.cloudModel = raw.cloudModel;
  setCloudModel(cfg.cloudModel); // always apply: the default in config/defaults.json is the source of truth
  return { cfg, packs: mergePacks(BUNDLED_PACKS, json(raw.rulePacks)) };
}

async function list(name: string): Promise<OfficialList | undefined> {
  try {
    const r = await fetch(`/data/${name}.json`, { cache: 'no-cache' });
    if (!r.ok) return undefined;
    const d = (await r.json()) as OfficialList;
    return Array.isArray(d.items) && typeof d.fetchedAt === 'string' ? d : undefined;
  } catch { return undefined; }
}

export async function loadAll(): Promise<Loaded> {
  const [raw, rbiDla, emigrateAgents] = await Promise.all([remoteValues(), list('rbi-dla'), list('emigrate-agents')]);
  return { ...applyRemote(raw), official: { rbiDla, emigrateAgents } };
}
