import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { parse } from 'yaml';

import { testCommands } from '../packages/web/scripts/run-tests.mjs';

const repo = path.resolve(import.meta.dirname, '..');
const read = (file) => readFileSync(path.join(repo, file), 'utf8');
const scriptOf = (file, name) => JSON.parse(read(file)).scripts[name].split(' && ');
const workflow = (file) => parse(read(`.github/workflows/${file}`));
const everyPart = (parts) => Array.from({ length: parts }, (_, index) => index + 1);

/** For each command in the lines: the parts it runs in, or null when it runs whole. */
const partsByCommand = (lines) => {
  const found = new Map();
  for (const line of lines) {
    const [, command, part, parts] = /^(?:cd packages\/web && )?(?:bunx )?(.*?)(?: --shard[ =](\d+)\/(\d+))?$/.exec(line);
    if (!part) found.set(command, null);
    else found.set(command, [...found.get(command) ?? [], { part: Number(part), parts: Number(parts) }]);
  }
  return found;
};

/** What `bun run --cwd packages/web test` runs with no names, written as a workflow writes it. */
const webSuites = () => {
  assert.deepEqual(scriptOf('packages/web/package.json', 'test'), ['node scripts/run-tests.mjs']);
  return testCommands([]).map((args) => `node ${args.join(' ')}`
    .replace(/^node node_modules\/vitest\/vitest\.mjs /, 'vitest ')
    .replace(/^node --test(?: opencode-server\/[\w-]+\.test\.mjs)+$/, 'node --test opencode-server/*.test.mjs'));
};

test('a pull request runs every suite of `bun run test`, each split suite in all its parts', () => {
  const lines = workflow('oc-review.yml').jobs.tests.strategy.matrix.include.flatMap(({ run }) => run.trim().split('\n'));
  const ran = partsByCommand(lines);
  const suites = scriptOf('package.json', 'test')
    .flatMap((command) => (command === 'bun run --cwd packages/web test' ? webSuites() : command));
  for (const suite of suites) {
    assert.ok(ran.has(suite), `no tests job runs: ${suite}`);
    const parts = ran.get(suite);
    if (parts) assert.deepEqual(parts, everyPart(parts.length).map((part) => ({ part, parts: parts.length })), suite);
  }
});

test('the parts of the behavior net add up to the whole selection', () => {
  for (const [file, job] of [['oc-review.yml', 'behavior-net'], ['behavior-net.yml', 'net']]) {
    const { strategy, steps } = workflow(file).jobs[job];
    const { part } = strategy.matrix;
    assert.deepEqual(part, everyPart(part.length), file);
    const play = steps.map(({ run }) => run ?? '').join('\n');
    assert.deepEqual([...play.matchAll(/--shard \$\{\{ matrix\.part \}\}\/(\d+)/g)].map(([, parts]) => Number(parts)), [part.length], file);
  }
});
