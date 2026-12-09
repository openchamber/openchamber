import { describe, expect, test } from 'bun:test';

import { machineUpdateI18n } from './machine-update.i18n';

const locales = ['en', 'de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'ar', 'he', 'it', 'gl'] as const;

describe('machine update translations', () => {
  test('provides every key in every supported locale, translated, with the same placeholders', () => {
    const english: Record<string, string> = machineUpdateI18n.en;
    const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const locale of locales) {
      const translated: Record<string, string> = machineUpdateI18n[locale];
      expect(Object.keys(translated)).toEqual(Object.keys(english));
      for (const [key, text] of Object.entries(english)) {
        if (locale !== 'en') expect(translated[key]).not.toBe(text);
        expect([key, placeholders(translated[key])]).toEqual([key, placeholders(text)]);
      }
    }
  });
});
