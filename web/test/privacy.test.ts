import { describe, it, expect, vi } from 'vitest';
import { runExtraction } from '../src/extract';
import { route, Mode, CLOUD_CAPABLE, type Task } from '../src/routing';
import { redact } from '../src/redact';
import { localExtract, RE } from '../src/local';
import type { Generator } from '../src/ai';
import samples from '../../samples/samples.json';

const SEXTORTION = samples.samples.find((s) => s.id === 'sextortion')!.text;
const ctxAll = { deviceAvailable: true, cloudFallbackEnabled: true, userConsentedCloud: true, inputIsRedacted: true };

describe('sextortion never reaches a cloud model', () => {
  it('routing refuses every cloud-capable mode for every task', () => {
    for (const task of ['extract', 'extractCloud', 'explain', 'unknownOpinion'] as Task[]) {
      for (const deviceAvailable of [true, false]) {
        const r = route(task, { ...ctxAll, deviceAvailable, sextortion: true });
        if (r.mode) expect(CLOUD_CAPABLE, `${task}`).not.toContain(r.mode);
      }
    }
  });

  it('pipeline: sextortion text with cloud consent and no device model never calls the generator', async () => {
    const gen = vi.fn<Generator>();
    const res = await runExtraction({ text: SEXTORTION }, { deviceAvailable: false, cloudFallbackEnabled: true, userConsentedCloud: true }, gen, true);
    expect(gen).not.toHaveBeenCalled();
    expect(res.sextortion).toBe(true);
    expect(res.offerCloud).toBe(false);
  });

  it('pipeline: on-device run only ever uses ONLY_ON_DEVICE and never offers cloud after a sextortion result', async () => {
    const gen = vi.fn<Generator>(async () => ({
      source: 'on_device',
      text: JSON.stringify({ scamTypeGuess: 'sextortion', language: 'hi', summary: '', visibleText: '', identifiers: {}, signals: { intimateImageThreat: true } }),
    }));
    const res = await runExtraction({ image: { base64: 'AAAA', mimeType: 'image/jpeg' } }, { deviceAvailable: true, cloudFallbackEnabled: true }, gen);
    for (const call of gen.mock.calls) expect(call[0]).toBe(Mode.ONLY_ON_DEVICE);
    expect(res.extraction.scamTypeGuess).toBe('sextortion');
    expect(res.offerCloud).toBe(false);
  });

  it('screenshot extraction is never cloud-capable without explicit consent', () => {
    expect(route('extract', { sextortion: false, deviceAvailable: true, cloudFallbackEnabled: true }).mode).toBe(Mode.ONLY_ON_DEVICE);
    expect(route('extractCloud', { sextortion: false, deviceAvailable: false, cloudFallbackEnabled: true }).allowed).toBe(false);
    expect(route('extractCloud', { sextortion: false, deviceAvailable: false, cloudFallbackEnabled: false, userConsentedCloud: true }).allowed).toBe(false);
  });

  it('unknown-type cloud opinion requires redacted input', () => {
    expect(route('unknownOpinion', { sextortion: false, deviceAvailable: true, cloudFallbackEnabled: true, inputIsRedacted: false }).allowed).toBe(false);
    expect(route('unknownOpinion', { sextortion: false, deviceAvailable: true, cloudFallbackEnabled: true, inputIsRedacted: true }).mode).toBe(Mode.PREFER_IN_CLOUD);
  });
});

describe('redaction removes every identifier before a cloud call', () => {
  for (const s of samples.samples) {
    it(`${s.id}`, () => {
      const { extraction } = localExtract(s.text);
      const out = redact(s.text, extraction);
      const all = [
        ...Object.entries(extraction.identifiers).filter(([k]) => k !== 'bankAccounts' && k !== 'claimedOrganisations').flatMap(([, v]) => v as string[]),
        ...extraction.identifiers.bankAccounts.flatMap((b) => [b.account, b.ifsc]).filter(Boolean),
      ];
      for (const id of all) expect(out.toLowerCase(), id).not.toContain(id.toLowerCase());
      for (const re of [RE.email, RE.upi, RE.phone, RE.ifsc]) expect(out.match(re), `${re}`).toBeNull();
      expect(out).not.toMatch(/\d{8,}/);
    });
  }

  it('also catches identifiers the extractor missed (spaced numbers, emails, handles)', () => {
    const out = redact('Call 98765 43210 or mail fake.agent@example.com, pay to x.y@exampleupi, DM @scam_handle, a/c 1234 5678 9012');
    expect(out).not.toMatch(/98765|example\.com|exampleupi|scam_handle|9012/);
  });

  it('model-supplied identifiers are redacted even if regexes would miss them', () => {
    const { extraction } = localExtract('');
    extraction.identifiers.appNames = ['ShadyTrader'];
    extraction.identifiers.claimedOrganisations = ['Fake Capital Ltd'];
    expect(redact('Install ShadyTrader from Fake Capital Ltd', extraction)).toBe('Install [APP] from [ORG]');
  });
});

describe('model output validation never crashes', () => {
  it('re-asks once on invalid JSON and falls back safely', async () => {
    const gen = vi.fn<Generator>(async () => ({ source: 'on_device', text: 'Sorry, I cannot help with that.' }));
    const res = await runExtraction({ text: 'hello there' }, { deviceAvailable: true, cloudFallbackEnabled: true }, gen);
    expect(gen).toHaveBeenCalledTimes(2);
    expect(res.extraction.scamTypeGuess).toBe('unknown');
    expect(res.modelErrors.length).toBeGreaterThan(0);
  });
  it('survives a throwing model', async () => {
    const gen = vi.fn<Generator>(async () => { throw new Error('BUSY'); });
    const res = await runExtraction({ text: 'Share the OTP now' }, { deviceAvailable: true, cloudFallbackEnabled: true }, gen);
    expect(res.source).toBe('local');
    expect(res.extraction.signals.asksOtpOrPin).toBe(true);
  });
});
