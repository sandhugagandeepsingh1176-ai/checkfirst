// Bundled rule packs and config defaults. Remote Config overrides these at runtime;
// the bundle keeps every check working offline and on first launch.
import { mergePacks, normName, normLicence, type RulePack, type NamedList, type EngineCtx } from './rules';

const files = import.meta.glob('../../rulepacks/*.json', { eager: true, import: 'default' }) as Record<string, RulePack>;
export const BUNDLED_PACKS: RulePack[] = mergePacks(Object.values(files), []);

// feeCapInr 35400 = ₹30,000 + 18% GST (Emigration Rules cap on recruiting-agent service charges).
import defaults from '../../config/defaults.json';
export const DEFAULT_CONFIG = defaults;
export type AppConfig = typeof defaults;

export interface OfficialList { source: string; sourceUrl: string; fetchedAt: string; sample?: boolean; items: string[] }

export function buildCtx(cfg: AppConfig, official: { rbiDla?: OfficialList; emigrateAgents?: OfficialList }): EngineCtx {
  const named = (items: string[]): NamedList => ({ kind: 'name', items: new Set(items.map(normName).filter(Boolean)) });
  return {
    config: { feeCapInr: cfg.feeCapInr, hubCities: cfg.hubCities },
    lists: {
      marketplaces: { kind: 'domain', items: new Set(cfg.marketplaces.map((d) => d.toLowerCase())) },
      remoteAccessApps: named(cfg.remoteAccessApps),
      ...(official.rbiDla ? { rbiDla: named(official.rbiDla.items) } : {}),
      ...(official.emigrateAgents ? { emigrateAgents: { kind: 'licence', items: new Set(official.emigrateAgents.items.map(normLicence)) } } : {}),
    },
  };
}
