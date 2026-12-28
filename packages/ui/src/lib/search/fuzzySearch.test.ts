import { describe, expect, test } from 'bun:test';

import { matchesRankQuery, rankByQuery, SIDEBAR_SEARCH } from './fuzzySearch';

const rank = (items: string[], query: string) => rankByQuery(items, query, (item) => [item]);

describe('rankByQuery', () => {
  test('orders word-boundary matches above mid-word matches, earlier positions first', () => {
    const items = ['prefixed-thing', 'workspace-fix', 'feat/fix-scroll'];
    expect(rank(items, 'fix')).toEqual(['feat/fix-scroll', 'workspace-fix', 'prefixed-thing']);
  });

  test('exact prefix comes first, ties keep original order', () => {
    const items = ['main', 'feat/main-menu', 'maintenance', 'release/main'];
    const ranked = rank(items, 'main');
    expect(ranked[0]).toBe('main');
    expect(ranked[1]).toBe('maintenance');
    expect(ranked.slice(2)).toEqual(['feat/main-menu', 'release/main']);
  });

  test('multi-token queries match in any order and all tokens are required', () => {
    const items = ['feat/scroll-anchored-chat', 'fix/chat-header', 'feat/scroll-perf'];
    expect(rank(items, 'chat scroll')).toEqual(['feat/scroll-anchored-chat']);
  });

  test('punctuation-only tokens match nothing instead of everything', () => {
    const items = ['alpha', 'beta'];
    expect(rankByQuery(items, '...', (item) => [item], { fuzzy: false })).toEqual([]);
    expect(rank(items, '--')).toEqual([]);
  });

  test('letters outside a-z count as letters, not as punctuation', () => {
    const items = ['Release 2', 'План 2', 'Задача 2'];
    expect(rankByQuery(items, 'задача-2', (item) => [item], { fuzzy: false })).toEqual(['Задача 2']);
    expect(rank(['Префикс', 'Мой новый фикс'], 'фикс')).toEqual(['Мой новый фикс', 'Префикс']);
  });

  test('a match after a vowel sign ranks as mid-word', () => {
    expect(rank(['हिन्दी', 'abc न्दी'], 'न्दी')).toEqual(['abc न्दी', 'हिन्दी']);
  });

  test('single-token queries tolerate typos via fuzzy fallback', () => {
    const items = ['workspace-rail-layout', 'unrelated'];
    expect(rank(items, 'worskpace')).toEqual(['workspace-rail-layout']);
  });

  test('fuzzy fallback can be disabled', () => {
    const items = ['workspace-rail-layout'];
    expect(rankByQuery(items, 'worskpace', (item) => [item], { fuzzy: false })).toEqual([]);
  });

  test('empty query returns items unchanged within the limit', () => {
    expect(rank(['b', 'a'], '  ')).toEqual(['b', 'a']);
    expect(rankByQuery(['a', 'b', 'c'], '', (item) => [item], { limit: 2 })).toEqual(['a', 'b']);
  });
});

describe('matchesRankQuery', () => {
  test('requires every token across the fields', () => {
    expect(matchesRankQuery(['GLM-5.3', 'Zhipu'], 'zhipu glm')).toBe(true);
    expect(matchesRankQuery(['GLM-5.3', 'Zhipu'], 'zhipu gpt')).toBe(false);
  });

  test('is punctuation-insensitive and skips empty fields', () => {
    expect(matchesRankQuery([null, 'claude-sonnet-5', undefined], 'sonnet5')).toBe(true);
    expect(matchesRankQuery([''], 'a')).toBe(false);
  });

  test('rejects a punctuation-only query instead of matching everything', () => {
    expect(matchesRankQuery(['alpha'], '...')).toBe(false);
    expect(matchesRankQuery(['alpha'], '... alpha')).toBe(false);
  });

  test('the sidebar matches each word from the start of a word, in any script', () => {
    expect(matchesRankQuery(['Fix login'], 'fix', SIDEBAR_SEARCH)).toBe(true);
    expect(matchesRankQuery(['bugfix/fix-relay'], 'relay fix', SIDEBAR_SEARCH)).toBe(true);
    expect(matchesRankQuery(['Prefix cleanup'], 'fix', SIDEBAR_SEARCH)).toBe(false);
    expect(matchesRankQuery(['Prefix cleanup'], 'fix')).toBe(true);
    expect(matchesRankQuery(['Розбір бенчу'], 'бенч', SIDEBAR_SEARCH)).toBe(true);
    expect(matchesRankQuery(['Перебір'], 'бір', SIDEBAR_SEARCH)).toBe(false);
  });

  test('a combining mark is part of the word, an emoji is not', () => {
    expect(matchesRankQuery(['हिन्दी'], 'न्दी', SIDEBAR_SEARCH)).toBe(false);
    expect(matchesRankQuery(['مُحَمَّد'], 'حَمَّد', SIDEBAR_SEARCH)).toBe(false);
    expect(matchesRankQuery(['שָׁלוֹם'], 'לוֹם', SIDEBAR_SEARCH)).toBe(false);
    expect(matchesRankQuery(['re\u0301sume\u0301'], 'sume', SIDEBAR_SEARCH)).toBe(false);
    expect(matchesRankQuery(['⚡\uFE0Ffix'], 'fix', SIDEBAR_SEARCH)).toBe(true);
    expect(matchesRankQuery(['1\uFE0F\u20E3fix'], 'fix', SIDEBAR_SEARCH)).toBe(true);
  });

  test('a word and number in any script does not match on the number alone', () => {
    for (const options of [undefined, SIDEBAR_SEARCH]) {
      expect(matchesRankQuery(['Реліз 2'], 'реліз2', options)).toBe(true);
      expect(matchesRankQuery(['Fix login 2'], 'реліз2', options)).toBe(false);
      expect(matchesRankQuery(['Чат-бот'], 'чатбот', options)).toBe(true);
    }
  });

  test('an emoji query does not match on its variation selector', () => {
    expect(matchesRankQuery(['⚡\uFE0F perf'], '❤\uFE0F')).toBe(false);
  });

  test('an accented letter matches its other Unicode form', () => {
    expect(matchesRankQuery(['cafe\u0301'], 'caf\u00E9')).toBe(true);
    expect(matchesRankQuery(['caf\u00E9'], 'cafe\u0301')).toBe(true);
    expect(matchesRankQuery(['İstanbul'], 'istanbul')).toBe(true);
  });

  test('the sidebar still lets punctuation go from a word start on', () => {
    expect(matchesRankQuery(['openchamber/sidebar-custom-sections'], 'sidebarcustom', SIDEBAR_SEARCH)).toBe(true);
    expect(matchesRankQuery(['openchamber/sidebar-custom-sections'], 'barcustom', SIDEBAR_SEARCH)).toBe(false);
  });
});
