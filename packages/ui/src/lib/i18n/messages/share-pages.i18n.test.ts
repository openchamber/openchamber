import { describe, expect, test } from 'bun:test';

import { sharePagesI18n } from './share-pages.i18n';

const locales = ['en', 'de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'ar', 'he', 'it', 'gl'] as const;

describe('shared page translations', () => {
  test('every locale has every key, translated', () => {
    const english = Object.entries(sharePagesI18n.en);
    for (const locale of locales) {
      const dictionary = new Map<string, string>(Object.entries(sharePagesI18n[locale]));
      expect([...dictionary.keys()].sort()).toEqual(english.map(([key]) => key).sort());
      for (const [key, englishText] of english) {
        expect(dictionary.get(key)?.trim()).toBeTruthy();
        if (locale !== 'en') {
          expect(`${locale} ${key}: ${dictionary.get(key)}`).not.toBe(`${locale} ${key}: ${englishText}`);
        }
      }
    }
  });

  test('every locale keeps the English placeholders', () => {
    for (const locale of locales) {
      const dictionary = new Map<string, string>(Object.entries(sharePagesI18n[locale]));
      for (const [key, englishText] of Object.entries(sharePagesI18n.en)) {
        const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
        expect(`${locale} ${key}: ${placeholders(dictionary.get(key) ?? '')}`)
          .toBe(`${locale} ${key}: ${placeholders(englishText)}`);
      }
    }
  });
});
