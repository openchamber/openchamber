import { describe, expect, test } from 'bun:test';

import type { Part } from '@/lib/opencode/model';

import { filterPromptEntries } from './promptNavigatorSearch';

const sessionId = 'session-1';

const textPart = (messageID: string, text: string, ordinal = 0): Part => ({
  id: `part-${messageID}-${ordinal}`,
  sessionID: sessionId,
  messageID,
  type: 'text',
  text,
});

const entry = (turnId: string) => ({ turnId, preview: turnId });

const previews = (entries: Record<string, Part[]>) => new Map(Object.entries(entries));

describe('filterPromptEntries', () => {
  test('returns the same array reference for a blank query', () => {
    const entries = [entry('t1'), entry('t2')];
    const map = previews({ t1: [textPart('t1', 'alpha')], t2: [textPart('t2', 'beta')] });

    expect(filterPromptEntries(entries, map, '')).toBe(entries);
    expect(filterPromptEntries(entries, map, '   ')).toBe(entries);
    expect(filterPromptEntries(entries, map, '\n')).toBe(entries);
  });

  test('matches a case-insensitive substring', () => {
    const entries = [entry('t1'), entry('t2')];
    const map = previews({
      t1: [textPart('t1', 'the needle lies here')],
      t2: [textPart('t2', 'haystack')],
    });

    expect(filterPromptEntries(entries, map, 'NEEDLE').map((item) => item.turnId)).toEqual(['t1']);
    expect(filterPromptEntries(entries, map, 'needle').map((item) => item.turnId)).toEqual(['t1']);
  });

  test('matches past the preview truncation point because it reads the full text', () => {
    const tail = `end-${'x'.repeat(230)}-needle`;
    const entries = [entry('t1')];
    const map = previews({ t1: [textPart('t1', tail)] });

    expect(filterPromptEntries(entries, map, 'needle').map((item) => item.turnId)).toEqual(['t1']);
  });

  test('matches text in a later part of a multi-part prompt', () => {
    const entries = [entry('t1')];
    const map = previews({
      t1: [textPart('t1', 'first part', 0), textPart('t1', 'second part carries the needle', 1)],
    });

    expect(filterPromptEntries(entries, map, 'needle')).toHaveLength(1);
  });

  test('a prompt with no text parts never matches a non-empty query', () => {
    const entries = [entry('t1'), entry('t2')];
    const map = previews({ t1: [], t2: [textPart('t2', 'needle')] });

    expect(filterPromptEntries(entries, map, 'needle').map((item) => item.turnId)).toEqual(['t2']);
    expect(filterPromptEntries(entries, map, 'anything')).toEqual([]);
  });

  test('a turn missing from the map never matches a non-empty query', () => {
    const entries = [entry('t1')];
    const map = previews({ other: [textPart('other', 'needle')] });

    expect(filterPromptEntries(entries, map, 'needle')).toEqual([]);
  });

  test('a non-matching query returns an empty list', () => {
    const entries = [entry('t1')];
    const map = previews({ t1: [textPart('t1', 'alpha beta')] });

    expect(filterPromptEntries(entries, map, 'gamma')).toEqual([]);
  });
});
