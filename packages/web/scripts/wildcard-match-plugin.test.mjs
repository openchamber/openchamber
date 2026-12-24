import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { replaceWildcardMatch } from './wildcard-match-plugin.mjs';

describe('replaceWildcardMatch', () => {
  test('replaces the wildcard regex of the installed OpenCode once', () => {
    const server = fs.realpathSync(path.resolve(import.meta.dirname, '../node_modules/@opencode/server'));
    const chunks = path.join(server, '..', 'core', 'dist', 'chunks');
    const rewritten = fs.readdirSync(chunks)
      .filter((name) => name.endsWith('.js'))
      .map((name) => replaceWildcardMatch(fs.readFileSync(path.join(chunks, name), 'utf8')))
      .filter((code) => code !== undefined);
    expect(rewritten).toHaveLength(1);
    expect(rewritten[0]).toContain('return __ocMatchWildcard(input, pattern, ignoreCase);');
    expect(rewritten[0]).not.toContain('new RegExp("^" + escaped');
  });

  test('refuses a wildcard function that changed, and leaves other code alone', () => {
    expect(() => replaceWildcardMatch('// src/util/wildcard.ts\nfunction match(input, pattern) {}')).toThrow('Cannot find the OpenCode wildcard regex');
    expect(replaceWildcardMatch('const a = 1;')).toBeUndefined();
  });
});
