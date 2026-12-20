import { describe, expect, test } from 'bun:test';

import { openCodeVoiceI18n } from './opencode-voice.i18n';

const locales = ['en', 'de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'ar', 'he', 'it', 'gl'] as const;
const PRODUCT_NAME_KEY = 'settings.voice.page.provider.opencode';

describe('OpenCode voice translations', () => {
  test('every locale has every key, translated', () => {
    const english = Object.entries(openCodeVoiceI18n.en);
    for (const locale of locales) {
      const dictionary = new Map<string, string>(Object.entries(openCodeVoiceI18n[locale]));
      expect([...dictionary.keys()].sort()).toEqual(english.map(([key]) => key).sort());
      for (const [key, englishText] of english) {
        expect(dictionary.get(key)?.trim()).toBeTruthy();
        if (locale !== 'en' && key !== PRODUCT_NAME_KEY) {
          expect(`${locale} ${key}: ${dictionary.get(key)}`).not.toBe(`${locale} ${key}: ${englishText}`);
        }
      }
    }
  });
});
