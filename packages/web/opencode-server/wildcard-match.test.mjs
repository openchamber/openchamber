import assert from 'node:assert/strict';
import test from 'node:test';
import { matchWildcard } from './wildcard-match.mjs';

test('matches permission patterns the way OpenCode does', () => {
  for (const [input, pattern, ignoreCase, expected] of [
    ['git status', 'git *', false, true],
    ['git', 'git *', false, true],
    ['gitk', 'git *', false, false],
    ['git', '* *', false, true],
    ['', '*', false, true],
    ['', '', false, true],
    ['a.b', 'a?b', false, true],
    ['axb', 'a.b', false, false],
    ['(x)+[y]', '(x)+[*]', false, true],
    ['src\\a\nb.ts', 'src/*.ts', false, true],
    ['abcbd', 'a*b?', false, true],
    ['abc', 'a*b*c*d', false, false],
    ['GIT x', 'git *', true, true],
    ['GIT x', 'git *', false, false],
    ['É', 'é', true, true],
    ['ſ', 's', true, false],
    ['ß', 'SS', true, false],
  ]) {
    assert.equal(matchWildcard(input, pattern, ignoreCase), expected, JSON.stringify({ input, pattern, ignoreCase }));
  }
});

test('a here-string full of asterisks that does not match its own pattern returns at once', () => {
  const text = `@'\n${'- **one** area = width * height * depth\n'.repeat(200)}'@.Replace`;
  const started = performance.now();
  assert.equal(matchWildcard(`${text}('one','1')`, `${text} *`, true), false);
  assert.ok(performance.now() - started < 1000);
});
