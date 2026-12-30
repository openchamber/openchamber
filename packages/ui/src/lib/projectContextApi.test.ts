import { describe, expect, test } from 'bun:test';

import { parsePlanMarkdown } from './projectContextApi';

describe('parsePlanMarkdown', () => {
  test('a heading of blank space takes the fallback title', () => {
    expect(parsePlanMarkdown('#  ', 'Untitled')).toEqual({ title: 'Untitled', body: '' });
  });

  test('a title with a very long run of spaces parses in milliseconds', () => {
    const startedAt = performance.now();
    const parsed = parsePlanMarkdown(`# a${' '.repeat(100_000)}b\n\nbody`, 'Untitled');
    expect(performance.now() - startedAt).toBeLessThan(500);
    expect(parsed.title).toHaveLength(100_002);
    expect(parsed.body).toBe('body');
  });
});
