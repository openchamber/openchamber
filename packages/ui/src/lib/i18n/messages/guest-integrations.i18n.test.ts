import { describe, expect, test } from 'bun:test';

import { guestIntegrationsI18n } from './guest-integrations.i18n';

const locales = ['en', 'de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'it', 'gl'] as const;

const allowEnglishLoanword = new Set([
  'settings.integrations.guests.field.clientId',
]);

describe('guest integrations translations', () => {
  test('provides every required key in every locale', () => {
    const english: Record<string, string> = guestIntegrationsI18n.en;
    const keys = Object.keys(english);
    expect(keys.length).toBeGreaterThan(0);
    for (const locale of locales) {
      const translated: Record<string, string> = guestIntegrationsI18n[locale];
      for (const key of keys) {
        const value = translated[key];
        expect(value).toBeTruthy();
        if (locale !== 'en' && !allowEnglishLoanword.has(key)) {
          expect(value).not.toBe(english[key]);
        }
      }
    }
  });
});
