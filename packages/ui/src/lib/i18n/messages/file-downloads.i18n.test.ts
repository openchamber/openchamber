import { describe, expect, test } from 'bun:test';

import { LOCALES } from '../runtime';
import { fileDownloadsI18n } from './file-downloads.i18n';

describe('file download translations', () => {
  test('provides every key in every supported locale, translated and preserving placeholders', () => {
    const englishEntries = Object.entries(fileDownloadsI18n.en);
    const englishKeys = englishEntries.map(([key]) => key).sort();
    expect(englishEntries.length).toBeGreaterThan(0);

    for (const locale of LOCALES) {
      const entries = new Map<string, string>(Object.entries(fileDownloadsI18n[locale]));
      expect([...entries.keys()].sort()).toEqual(englishKeys);
      for (const [key, englishValue] of englishEntries) {
        const value = entries.get(key) ?? '';
        expect(value).toBeTruthy();
        if (locale !== 'en') {
          expect(value).not.toBe(englishValue);
        }
        const expectedPlaceholders = (englishValue.match(/\{\w+\}/g) ?? []).sort();
        const actualPlaceholders = (value.match(/\{\w+\}/g) ?? []).sort();
        expect(actualPlaceholders).toEqual(expectedPlaceholders);
      }
    }
  });
});
