import { describe, expect, test } from 'bun:test';

import { compactionSettingsI18n } from './compaction-settings.i18n';

const locales = ['en', 'de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'ar', 'he', 'it', 'gl'] as const;
// "{count} tokens" is the word those languages use too.
const SHARED_WITH_ENGLISH = new Set(['settings.openchamber.defaults.compaction.tokens']);

describe('compaction settings translations', () => {
  test('every locale has every key, translated', () => {
    const english = Object.entries(compactionSettingsI18n.en);
    for (const locale of locales) {
      const dictionary = new Map<string, string>(Object.entries(compactionSettingsI18n[locale]));
      expect([...dictionary.keys()].sort()).toEqual(english.map(([key]) => key).sort());
      for (const [key, englishText] of english) {
        expect(dictionary.get(key)?.trim()).toBeTruthy();
        if (locale !== 'en' && !SHARED_WITH_ENGLISH.has(key)) {
          expect(`${locale} ${key}: ${dictionary.get(key)}`).not.toBe(`${locale} ${key}: ${englishText}`);
        }
      }
    }
  });
});
