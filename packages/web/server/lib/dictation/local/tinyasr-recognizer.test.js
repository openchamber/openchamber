import { describe, expect, it } from 'vitest';

import {
  joinTinyAsrWords,
  matchTinyAsrLanguage,
  normalizeTinyAsrLanguageCode,
  parseTinyAsrWords,
} from './tinyasr-recognizer.js';

describe('TinyASR language selection', () => {
  it('normalizes model codes and hints', () => {
    expect(normalizeTinyAsrLanguageCode(' EN_us ')).toBe('en-us');
    expect(normalizeTinyAsrLanguageCode('sr_latn')).toBe('sr-latn');
  });

  it('prefers an exact model code, then the first variant of the same language', () => {
    const languages = ['zh-Hans', 'zh-Hant', 'sr_latn', 'en'];
    expect(matchTinyAsrLanguage(languages, 'zh-Hant')).toBe('zh-Hant');
    expect(matchTinyAsrLanguage(languages, 'zh')).toBe('zh-Hans');
    expect(matchTinyAsrLanguage(languages, 'zh-Hans-CN')).toBe('zh-Hans');
    expect(matchTinyAsrLanguage(languages, 'sr-Latn')).toBe('sr_latn');
    expect(matchTinyAsrLanguage(languages, 'en-US')).toBe('en');
  });

  it('leaves the language to detection when no hint matches', () => {
    const languages = ['bg', 'sr', 'hr'];
    expect(matchTinyAsrLanguage(languages, '')).toBeUndefined();
    expect(matchTinyAsrLanguage(languages, undefined)).toBeUndefined();
    expect(matchTinyAsrLanguage(languages, 'auto')).toBeUndefined();
    expect(matchTinyAsrLanguage(languages, 'uk')).toBeUndefined();
  });
});

describe('TinyASR transcript joining', () => {
  it('reads word pieces and joins words without a join flag with spaces', () => {
    const words = parseTinyAsrWords('[{"text":"Hello,","start":0,"end":0.4},{"text":"world","start":0.5,"end":0.9}]');
    expect(joinTinyAsrWords(words)).toBe('Hello, world');
  });

  it('keeps words flagged join together and collapses control characters', () => {
    const words = parseTinyAsrWords('[{"text":"你","join":true},{"text":"好","join":true},{"text":"\\n\\n","join":true},{"text":"next","join":false}]');
    expect(joinTinyAsrWords(words)).toBe('你好 next');
  });

  it('ignores malformed word entries', () => {
    expect(parseTinyAsrWords('{}')).toEqual([]);
    expect(parseTinyAsrWords('[{"start":1},null,{"text":7},{"text":"ok"}]')).toEqual([{ text: 'ok', join: false }]);
  });
});
