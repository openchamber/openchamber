import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_ROOT = fileURLToPath(new URL('..', import.meta.url));

test('no highlight rule is scoped, so the browser styles a highlight once and not for every element', () => {
  const selectors = readdirSync(SOURCE_ROOT, { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.css'))
    .flatMap((file) => [...readFileSync(join(SOURCE_ROOT, file), 'utf8').matchAll(/^.*::highlight\([^)]*\).*$/gm)])
    .map((match) => match[0].trim());

  expect(selectors.length).toBeGreaterThan(0);
  expect(selectors.filter((selector) => !/^::highlight\([\w-]+\) \{$/.test(selector))).toEqual([]);
});
