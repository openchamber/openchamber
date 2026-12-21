import { describe, expect, test } from 'bun:test';

import { pinnedRowI18n } from './pinned-row.i18n';

const locales = ['en', 'de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'ar', 'he', 'it', 'gl'] as const;

describe('pinned row translations', () => {
  test('provides every key in every supported locale, translated', () => {
    const english: Record<string, string> = pinnedRowI18n.en;
    const keys = Object.keys(english);
    expect(keys.length).toBeGreaterThan(0);
    for (const locale of locales) {
      const translated: Record<string, string> = pinnedRowI18n[locale];
      expect(Object.keys(translated)).toEqual(keys);
      for (const key of keys) {
        const value = translated[key];
        expect(value).toBeTruthy();
        if (locale !== 'en') expect(value).not.toBe(english[key]);
      }
    }
  });

  test('every locale keeps the placeholders the English text has', () => {
    for (const [key, english] of Object.entries(pinnedRowI18n.en)) {
      const placeholders = english.match(/\{[a-z]+\}/g) ?? [];
      for (const locale of locales) {
        const translated: Record<string, string> = pinnedRowI18n[locale];
        for (const placeholder of placeholders) expect(translated[key]).toContain(placeholder);
      }
    }
  });
});
