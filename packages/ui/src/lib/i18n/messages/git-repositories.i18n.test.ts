import { describe, expect, test } from 'bun:test';

import { gitRepositoriesI18n } from './git-repositories.i18n';

const locales = ['en', 'de', 'fr', 'nl', 'es', 'ja', 'pt-BR', 'uk', 'ko', 'pl', 'zh-CN', 'zh-TW', 'tr', 'ar', 'he', 'it', 'gl'] as const;

describe('Git panel repository list translations', () => {
  test('provides every key in every supported locale, translated', () => {
    const english: Record<string, string> = gitRepositoriesI18n.en;
    const keys = Object.keys(english);
    expect(keys.length).toBeGreaterThan(0);
    for (const locale of locales) {
      const translated: Record<string, string> = gitRepositoriesI18n[locale];
      expect(Object.keys(translated)).toEqual(keys);
      for (const key of keys) {
        const value = translated[key];
        expect(value).toBeTruthy();
        if (locale !== 'en') expect(value).not.toBe(english[key]);
      }
    }
  });

  test('a repository name and a count of several stay in every locale', () => {
    const english: Record<string, string> = gitRepositoriesI18n.en;
    for (const locale of locales) {
      const translated: Record<string, string> = gitRepositoriesI18n[locale];
      for (const [key, value] of Object.entries(english)) {
        if (value.includes('{name}')) expect(`${locale} ${key} ${translated[key]}`).toContain('{name}');
        if (value.includes('{count}') && !key.endsWith('Single')) expect(`${locale} ${key} ${translated[key]}`).toContain('{count}');
      }
    }
  });
});
