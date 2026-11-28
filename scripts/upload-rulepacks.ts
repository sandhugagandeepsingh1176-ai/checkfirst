// Builds remoteconfig.template.json from rulepacks/*.json + config/defaults.json.
// Deploy with:  node scripts/upload-rulepacks.ts && firebase deploy --only remoteconfig
// New scam types ship by adding a pack file here: no app update needed.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const packs = readdirSync(join(root, 'rulepacks')).filter((f) => f.endsWith('.json')).sort()
  .map((f) => JSON.parse(readFileSync(join(root, 'rulepacks', f), 'utf8')));
const d = JSON.parse(readFileSync(join(root, 'config', 'defaults.json'), 'utf8'));

for (const p of packs) {
  if (!p.id || !Array.isArray(p.rules) || p.rules.some((r: { sourceUrl?: string }) => !r.sourceUrl?.startsWith('https://'))) {
    throw new Error(`Invalid pack ${p.id}`);
  }
}

const json = (v: unknown, description: string) => ({ defaultValue: { value: JSON.stringify(v) }, valueType: 'JSON', description });
const template = {
  parameters: {
    rulePacks: json(packs, 'All CheckFirst rule packs (validated on device before use).'),
    hubCities: json(d.hubCities, 'Transit hub cities used to move victims into scam compounds.'),
    marketplaces: json(d.marketplaces, 'Known marketplace domains for the e-commerce pack.'),
    remoteAccessApps: json(d.remoteAccessApps, 'Remote-access apps scammers ask victims to install.'),
    feeCapInr: { defaultValue: { value: String(d.feeCapInr) }, valueType: 'NUMBER', description: 'Recruiting agent fee cap: ₹30,000 + 18% GST.' },
    minReportsToFlag: { defaultValue: { value: String(d.minReportsToFlag) }, valueType: 'NUMBER', description: 'Distinct reporters before an identifier is flagged.' },
    cloudFallbackEnabled: { defaultValue: { value: String(d.cloudFallbackEnabled) }, valueType: 'BOOLEAN', description: 'Show the "Read with cloud" option.' },
    cloudModel: { defaultValue: { value: d.cloudModel }, valueType: 'STRING', description: 'Gemini model for cloud inference.' },
  },
};
const size = JSON.stringify(template).length;
writeFileSync(join(root, 'remoteconfig.template.json'), JSON.stringify(template, null, 2));
console.log(`Wrote remoteconfig.template.json with ${packs.length} packs (${(size / 1024).toFixed(1)} KB).`);
