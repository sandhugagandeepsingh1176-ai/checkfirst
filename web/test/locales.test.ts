import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { LANGS } from '../src/langs';
import { englishSource, protectedTokens, asciiDigits } from '../src/dev/translate';

const src = englishSource();
const NON_ASCII_DIGIT = /[०-९০-৯੦-੯૦-૯୦-୯௦-௯౦-౯೦-೯൦-൯٠-٩۰-۹]/;

describe('languages', () => {
  it('ships at least 15 languages besides English, with Urdu right-to-left', () => {
    expect(LANGS.length).toBeGreaterThanOrEqual(16);
    expect(new Set(LANGS.map((l) => l.code)).size).toBe(LANGS.length);
    expect(LANGS.filter((l) => l.rtl).map((l) => l.code)).toEqual(['ur']);
  });

  for (const l of LANGS.filter((x) => x.code !== 'en')) {
    describe(`${l.code} (${l.english})`, () => {
      const file = join(import.meta.dirname, '../src/locales', `${l.code}.json`);
      const loc = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;

      it('has a locale file', () => expect(loc).not.toBeNull());

      for (const section of ['ui', 'rules', 'packs', 'actions'] as const) {
        it(`translates every ${section} string`, () => {
          const missing = Object.keys(src[section]).filter((k) => typeof loc?.[section]?.[k] !== 'string' || !loc[section][k].trim());
          expect(missing, `missing ${section} keys`).toEqual([]);
        });
      }

      it('keeps every placeholder, number and URL, in 0-9 digits', () => {
        const bad: string[] = [];
        for (const section of ['ui', 'rules', 'packs', 'actions'] as const) {
          for (const [k, en] of Object.entries(src[section])) {
            const tr: string | undefined = loc?.[section]?.[k];
            if (!tr) continue;
            if (NON_ASCII_DIGIT.test(tr)) bad.push(`${section}.${k}: native digits`);
            const lost = protectedTokens(en).filter((tok) => !tr.includes(tok));
            if (lost.length) bad.push(`${section}.${k}: lost ${lost.join(' ')}`);
          }
        }
        expect(bad).toEqual([]);
      });
    });
  }

  it('asciiDigits converts every Indian script and Arabic-Indic digits', () => {
    expect(asciiDigits('১৯৩০ १९३० ૧૯૩૦ ੧੯੩੦ ୧୯୩୦ ௧௯௩௦ ౧౯౩౦ ೧೯೩೦ ൧൯൩൦ ۱۹۳۰')).toBe('1930 1930 1930 1930 1930 1930 1930 1930 1930 1930');
  });
});
