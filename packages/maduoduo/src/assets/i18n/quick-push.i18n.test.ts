import { describe, expect, test } from 'bun:test';

import { quickPushI18n } from './quick-push.i18n';

const chineseLocales = ['zh-CN', 'zh-TW'] as const;

const placeholders = (text: string): string[] => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();

describe('quick push translations', () => {
  test('Chinese locales translate every key', () => {
    const englishKeys = Object.keys(quickPushI18n.en);
    expect(englishKeys.length).toBeGreaterThan(0);
    for (const locale of chineseLocales) {
      const dictionary = quickPushI18n[locale];
      expect(Object.keys(dictionary).sort()).toEqual([...englishKeys].sort());
      for (const [key, text] of Object.entries(dictionary)) {
        expect(`${locale} ${key}: ${text.trim()}`).not.toBe(`${locale} ${key}:`);
        expect(`${locale} ${key}: ${/[\u4e00-\u9fff]/.test(text)}`).toBe(`${locale} ${key}: true`);
      }
    }
  });

  test('Chinese locales keep the English placeholders', () => {
    for (const locale of chineseLocales) {
      const dictionary = quickPushI18n[locale];
      for (const [key, englishText] of Object.entries(quickPushI18n.en)) {
        const text = dictionary[key as keyof typeof dictionary];
        expect(`${locale} ${key}: ${placeholders(text).join(',')}`)
          .toBe(`${locale} ${key}: ${placeholders(englishText).join(',')}`);
      }
    }
  });
});
