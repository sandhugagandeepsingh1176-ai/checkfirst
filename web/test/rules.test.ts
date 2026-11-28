import { describe, it, expect } from 'vitest';
import { evaluate, validatePack, mergePacks, type RulePack } from '../src/rules';
import { BUNDLED_PACKS, DEFAULT_CONFIG, buildCtx } from '../src/packs';
import { emptyExtraction, type Extraction } from '../src/schema';
import { localExtract } from '../src/local';
import samples from '../../samples/samples.json';

const ctx = buildCtx(DEFAULT_CONFIG, {
  rbiDla: { source: 'test', sourceUrl: 'https://www.rbi.org.in/', fetchedAt: '2026-01-01', items: ['Demo Credit Line', 'Sample FinServ'] },
  emigrateAgents: { source: 'test', sourceUrl: 'https://emigrate.gov.in/', fetchedAt: '2026-01-01', items: ['B-0000/DEMO/PER/1000+/5/0001/2024'] },
});

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object ? DeepPartial<T[K]> : T[K] };
function ex(p: DeepPartial<Extraction>): Extraction {
  const e = emptyExtraction();
  return {
    ...e, ...p,
    identifiers: { ...e.identifiers, ...(p.identifiers as object) },
    signals: { ...e.signals, ...(p.signals as object) },
  } as Extraction;
}
const run = (e: Extraction, text = '') => evaluate(BUNDLED_PACKS, e, text, ctx);
const ruleIds = (e: Extraction, text = '') => run(e, text).flags.map((f) => f.ruleId);

describe('bundled packs', () => {
  it('ships 9 scam packs + universal, all valid', () => {
    expect(BUNDLED_PACKS.map((p) => p.id).sort()).toEqual(
      ['bank_kyc_card', 'digital_arrest', 'ecommerce', 'investment', 'loan_app', 'lottery_parcel', 'overseas_job', 'sextortion', 'task_job', 'universal'],
    );
    for (const p of BUNDLED_PACKS) expect(validatePack(p), p.id).toBe(true);
  });
  it('every rule has a source name and https link', () => {
    for (const p of BUNDLED_PACKS) for (const r of p.rules) {
      expect(r.source.length).toBeGreaterThan(5);
      expect(r.sourceUrl).toMatch(/^https:\/\//);
      expect(r.messageHi, `${r.id} Hindi`).toBeTruthy();
    }
  });
});

describe('1. investment', () => {
  it('flags a non-@valid UPI ID and guaranteed returns', () => {
    const v = run(ex({ scamTypeGuess: 'investment', identifiers: { upiIds: ['sebi.advisor@exampleupi'] }, signals: { guaranteedReturns: true } }));
    expect(v.level).toBe('danger');
    expect(v.flags.map((f) => f.ruleId)).toEqual(expect.arrayContaining(['inv-upi-not-valid', 'inv-guaranteed-returns']));
  });
  it('passes an @valid broker UPI ID with no other signals', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'investment', identifiers: { upiIds: ['demobroker.brk@validexample'] } }))).toEqual([]);
  });
});

describe('2. digital_arrest', () => {
  it('flags officer video call + arrest threat + money demand', () => {
    const v = run(ex({ scamTypeGuess: 'digital_arrest', signals: { videoCallByOfficial: true, threatOfArrest: true, demandsMoney: true } }));
    expect(v.level).toBe('danger');
    expect(v.flags[0].message).toContain('Digital arrest is not a legal procedure in India');
  });
  it('does not flag a genuine courier delay message', () => {
    expect(run(ex({ scamTypeGuess: 'unknown' }), 'Your parcel is delayed due to weather.').level).toBe('safe');
  });
});

describe('3. bank_kyc_card', () => {
  it('flags an OTP request', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'bank_kyc_card', signals: { asksOtpOrPin: true } }))).toContain('bank-otp-pin');
  });
  it('passes a plain balance alert', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'bank_kyc_card' }), 'Your a/c balance is low.')).toEqual([]);
  });
});

describe('4. sextortion', () => {
  it('flags an intimate image threat with calm copy', () => {
    const v = run(ex({ scamTypeGuess: 'unknown', signals: { intimateImageThreat: true } }), 'private video viral');
    expect(v.level).toBe('danger');
    expect(v.flags.find((f) => f.ruleId === 'sx-intimate-threat')?.message).toMatch(/not to blame.*Do not pay.*Do not delete/s);
  });
  it('does not flag an ordinary video call message', () => {
    expect(ruleIds(ex({}), 'Shall we video call tonight?')).toEqual([]);
  });
});

describe('5. ecommerce', () => {
  it('flags UPI-only payment on a non-marketplace link', () => {
    const ids = ruleIds(ex({ scamTypeGuess: 'ecommerce', identifiers: { urls: ['https://megasale-store.example.com'] }, signals: { upiOnlyPayment: true } }));
    expect(ids).toEqual(expect.arrayContaining(['ecom-upi-individual', 'ecom-unknown-site']));
  });
  it('passes a known marketplace link', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'ecommerce', identifiers: { urls: ['https://www.amazon.in/dp/B000'] } }))).toEqual([]);
  });
});

describe('6. loan_app', () => {
  it('flags an app missing from the RBI DLA list with no lender named', () => {
    const v = run(ex({ scamTypeGuess: 'loan_app', identifiers: { appNames: ['QuickCash Loan'] } }));
    expect(v.level).toBe('danger');
    expect(v.flags.map((f) => f.ruleId)).toEqual(expect.arrayContaining(['loan-not-in-dla', 'loan-no-lender']));
  });
  it('passes a listed app that names its regulated lender', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'loan_app', identifiers: { appNames: ['Demo Credit Line app'] }, signals: { lenderNamed: true } }))).toEqual([]);
  });
});

describe('7. overseas_job', () => {
  it('flags a tourist visa, missing licence and hub city by road', () => {
    const ids = ruleIds(ex({ scamTypeGuess: 'overseas_job', signals: { visaType: 'tourist', landingCity: 'Bangkok', onwardTravelByRoad: true } }));
    expect(ids).toEqual(expect.arrayContaining(['job-tourist-visa', 'job-no-licence', 'job-hub-by-road']));
  });
  it('passes an employment visa from a registered agent within the fee cap', () => {
    expect(ruleIds(ex({
      scamTypeGuess: 'overseas_job',
      identifiers: { agentLicenceNumbers: ['B-0000/DEMO/PER/1000+/5/0001/2024'] },
      signals: { visaType: 'employment', feeAmountInr: 30000, landingCity: 'Dubai' },
    }))).toEqual([]);
  });
  it('fee cap edge: exactly ₹35,400 is allowed, ₹35,401 is flagged', () => {
    const base = { scamTypeGuess: 'overseas_job' as const, identifiers: { agentLicenceNumbers: ['B-0000/DEMO/PER/1000+/5/0001/2024'] } };
    expect(ruleIds(ex({ ...base, signals: { feeAmountInr: 35400 } }))).not.toContain('job-fee-over-cap');
    expect(ruleIds(ex({ ...base, signals: { feeAmountInr: 35401 } }))).toContain('job-fee-over-cap');
  });
  it('flags a licence number that is not on the eMigrate list', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'overseas_job', identifiers: { agentLicenceNumbers: ['B-9999/FAKE/PER/1000+/5/9999/2024'] } }))).toContain('job-licence-not-listed');
  });
});

describe('8. task_job', () => {
  it('flags paid tasks followed by a deposit to withdraw', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'task_job', signals: { paidForSimpleTasks: true, asksToPayToWithdraw: true } }))).toContain('task-pay-to-withdraw');
  });
  it('passes a normal part-time job ad with no task payments', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'task_job' }))).toEqual([]);
  });
});

describe('9. lottery_parcel', () => {
  it('flags a prize never entered and a parcel release fee', () => {
    const ids = ruleIds(ex({ scamTypeGuess: 'lottery_parcel', signals: { prizeNotEntered: true, feeToReleaseParcel: true } }), 'Your parcel is held at customs. Pay a clearance charge to release it.');
    expect(ids).toEqual(expect.arrayContaining(['lot-prize-not-entered', 'lot-parcel-fee']));
  });
  it('does not trust a model-only parcel-fee signal without matching text (digital-arrest false positive)', () => {
    const text = 'A parcel in your name contained drugs and an arrest warrant has been issued.';
    expect(ruleIds(ex({ scamTypeGuess: 'digital_arrest', signals: { feeToReleaseParcel: true } }), text)).not.toContain('lot-parcel-fee');
  });
  it('passes a delivery notification with no fee', () => {
    expect(ruleIds(ex({ scamTypeGuess: 'lottery_parcel' }))).toEqual([]);
  });
});

describe('engine safety', () => {
  it('rejects packs with bad regex, unknown ops, prototype paths or non-https links', () => {
    const good = BUNDLED_PACKS[0];
    const bad = (patch: object) => validatePack({ ...good, ...patch });
    expect(bad({ triggers: { keywords: ['(unclosed'] } })).toBe(false);
    expect(bad({ rules: [{ ...good.rules[0], when: { field: 'signals.x', op: 'exec' } }] })).toBe(false);
    expect(bad({ rules: [{ ...good.rules[0], when: { field: '__proto__.polluted', op: 'truthy' } }] })).toBe(false);
    expect(bad({ rules: [{ ...good.rules[0], sourceUrl: 'javascript:alert(1)' }] })).toBe(false);
    expect(bad({ actions: [{ type: 'open', label: 'x', url: 'http://insecure.example.com' }] })).toBe(false);
  });
  it('mergePacks ignores invalid remote packs and keeps bundled ones', () => {
    const merged = mergePacks(BUNDLED_PACKS, [{ id: 'investment', version: 99 }, 'garbage', null]);
    expect(merged.find((p) => p.id === 'investment')).toBe(BUNDLED_PACKS.find((p) => p.id === 'investment'));
  });
  it('mergePacks accepts a valid new pack from Remote Config', () => {
    const extra: RulePack = { id: 'new_scam', version: 1, title: 'New', triggers: { scamTypes: ['unknown'] }, rules: [], actions: [] };
    expect(mergePacks(BUNDLED_PACKS, [extra]).map((p) => p.id)).toContain('new_scam');
  });
  it('never crashes on missing lists: "not in list" rules stay silent', () => {
    const noLists = buildCtx(DEFAULT_CONFIG, {});
    const v = evaluate(BUNDLED_PACKS, ex({ scamTypeGuess: 'loan_app', identifiers: { appNames: ['Anything'] }, signals: { lenderNamed: true } }), '', noLists);
    expect(v.flags.map((f) => f.ruleId)).not.toContain('loan-not-in-dla');
  });
});

describe('end-to-end on fictional samples (no AI, deterministic extractor only)', () => {
  for (const s of samples.samples) {
    it(`${s.id}: detected and flagged`, () => {
      const { extraction } = localExtract(s.text);
      const v = evaluate(BUNDLED_PACKS, extraction, s.text, ctx);
      expect(extraction.scamTypeGuess).toBe(s.id);
      expect(v.packsApplied).toContain(s.id);
      expect(v.level).toBe(s.id === 'ecommerce' ? 'check' : 'danger');
    });
  }
  it('extracts the identifiers from the digital-arrest sample', () => {
    const e = localExtract(samples.samples.find((s) => s.id === 'digital_arrest')!.text).extraction;
    expect(e.identifiers.phoneNumbers).toContain('+91 00000 12345');
    expect(e.identifiers.bankAccounts).toEqual([{ account: '000012345678', ifsc: 'EXMP0001234' }]);
    expect(e.identifiers.claimedOrganisations).toContain('CBI');
  });
});
