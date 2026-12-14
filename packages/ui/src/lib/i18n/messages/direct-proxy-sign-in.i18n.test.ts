import { describe, expect, test } from 'bun:test';

import { dict as enDict } from './en';
import { directProxySignInI18n } from './direct-proxy-sign-in.i18n';

const english = new Map(Object.entries(directProxySignInI18n.en));
const englishKeys = [...english.keys()].sort();
const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();

describe('direct proxy sign-in messages', () => {
  test('every locale translates every English key', () => {
    for (const [locale, dictionary] of Object.entries(directProxySignInI18n)) {
      const translated = new Map(Object.entries(dictionary));
      expect(`${locale}: ${[...translated.keys()].sort().join()}`).toBe(`${locale}: ${englishKeys.join()}`);
      for (const [key, text] of translated) {
        expect(`${locale} ${key}: ${Boolean(text.trim())}`).toBe(`${locale} ${key}: true`);
      }
    }
  });

  test('non-English locales carry a real translation, not the English text', () => {
    for (const [locale, dictionary] of Object.entries(directProxySignInI18n)) {
      if (locale === 'en') continue;
      for (const [key, text] of new Map(Object.entries(dictionary))) {
        expect(`${locale} ${key}: ${text === english.get(key)}`).toBe(`${locale} ${key}: false`);
      }
    }
  });

  test('placeholders survive translation', () => {
    for (const [locale, dictionary] of Object.entries(directProxySignInI18n)) {
      for (const [key, text] of new Map(Object.entries(dictionary))) {
        expect(`${locale} ${key}: ${placeholders(text).join()}`)
          .toBe(`${locale} ${key}: ${placeholders(english.get(key) ?? '').join()}`);
      }
    }
  });

  test('the English dictionary carries the feature keys', () => {
    const assembled = new Map(Object.entries(enDict));
    for (const [key, text] of english) {
      expect(assembled.get(key)).toBe(text);
    }
  });
});
