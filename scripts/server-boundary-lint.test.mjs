import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

import { resolveBunExecutable } from './lib/bun-executable.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const plugin = fileURLToPath(new URL('../tools/oxlint/anti-slop/index.ts', import.meta.url));

test('server dictionary guards retain unknown fields without allowing unparsed helper contracts', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'openchamber-boundary-lint-'));
  try {
    // One run per option: starting the linter costs far more than one more file.
    const lint = async (allowInTypeGuards, sources) => {
      const configPath = path.join(directory, `lint-${allowInTypeGuards}.json`);
      await writeFile(configPath, JSON.stringify({
        categories: { correctness: 'off' },
        jsPlugins: [{ name: 'anti-slop', specifier: plugin }],
        rules: { 'anti-slop/no-unsafe-dictionary-type': ['error', { allowInTypeGuards }] },
      }));
      const files = sources.map((_, index) => path.join(directory, `boundary-${allowInTypeGuards}-${index}.ts`));
      await Promise.all(files.map((file, index) => writeFile(file, sources[index])));
      const result = spawnSync(resolveBunExecutable(), ['x', 'oxlint', '--no-ignore', '-f', 'json', '-c', configPath, ...files], {
        cwd: root,
        encoding: 'utf8',
      });
      assert.ifError(result.error);
      const { diagnostics } = JSON.parse(result.stdout);
      return files.map((file) => diagnostics.filter(({ filename }) => path.basename(filename) === path.basename(file)).map(({ code }) => code));
    };
    const guard = 'export const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === "object";';
    const rejected = [
      'export const passthrough = (value: Record<string, unknown>) => value;',
      'export function read(): Record<string, unknown> { return {}; }',
      'export const values: Record<string, unknown> = {};',
      'export const isRecord = (value: unknown): value is Record<string, any> => true;',
      'export const isRecord = (value: unknown): value is Record<string, object> => true;',
      'export const isRecord = (value: unknown): value is Record<string, {}> => true;',
    ];
    const [allowed, ...reported] = await lint(true, [guard, ...rejected]);
    assert.deepEqual(allowed, []);
    for (const [index, codes] of reported.entries()) assert.match(codes.join(), /no-unsafe-dictionary-type/, rejected[index]);
    const [withoutOption] = await lint(false, [guard]);
    assert.match(withoutOption.join(), /no-unsafe-dictionary-type/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
