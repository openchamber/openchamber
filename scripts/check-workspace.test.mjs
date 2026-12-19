import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { typeCheckEnvironment } from './check-changed.mjs';
import { workspaceCheckArgs, workspaceGroups } from './check-workspace.mjs';
import { resolveBunExecutable } from './lib/bun-executable.mjs';

test('only a local fast macOS gate caps workspace checking above six cores', () => {
  const plain = ['check', '-b'];
  const local = typeCheckEnvironment(true, 'darwin', {});
  const check = (env, parallelism = 10, args = []) => workspaceCheckArgs({ env, parallelism, args });
  assert.deepEqual(check(local), [...plain, '--threads', '6']);
  for (const cores of [2, 6]) assert.deepEqual(check(local, cores), plain);
  for (const args of [['--threads', '3'], ['--threads=8']]) assert.deepEqual(check(local, 10, args), [...plain, ...args]);
  assert.deepEqual(check({}), plain);
  assert.deepEqual(check(typeCheckEnvironment(false, 'darwin', {})), plain);
  for (const platform of ['linux', 'win32']) assert.deepEqual(check(typeCheckEnvironment(true, platform, {})), plain);
  for (const env of [{ CI: 'true' }, { GITHUB_ACTIONS: 'true' }]) {
    assert.deepEqual(check(typeCheckEnvironment(true, 'darwin', env)), plain);
  }
});

test('project groups preserve transitive references and fall back for ambiguous graphs', () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-groups-')));
  try {
    const config = path.join(root, 'tsconfig.json');
    const project = (name, refs, files = []) => writeFileSync(path.join(root, name), JSON.stringify({
      files, references: refs.map((file) => ({ path: file })),
    }));
    const roots = ['client.json', 'standalone.json', 'library.json'];
    project('tsconfig.json', roots);
    project('client.json', ['nested.json']);
    project('nested.json', ['library.json']);
    project('library.json', []);
    project('standalone.json', []);
    assert.deepEqual(workspaceGroups(config)?.map((group) => group.map((ref) => path.basename(ref.path))),
      [['client.json', 'library.json'], ['standalone.json']]);
    project('tsconfig.json', roots, ['global.d.ts']);
    assert.equal(workspaceGroups(config), null);
    project('tsconfig.json', roots);
    project('library.json', ['client.json']);
    assert.equal(workspaceGroups(config), null);
    project('library.json', ['missing.json']);
    assert.equal(workspaceGroups(config), null);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a failing referenced build still reports independent errors and global test types', () => {
  const root = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-errors-')));
  try {
    const put = (file, text) => writeFileSync(path.join(root, file), text);
    put('tsconfig.json', '{"files":[],"references":[{"path":"linked.json"},{"path":"alone.json"}]}');
    put('linked.json', '{"files":["input.test.ts","globals.d.ts"],"references":[{"path":"library.json"}]}');
    put('library.json', '{"files":["library.ts"],"compilerOptions":{"composite":true}}');
    put('alone.json', '{"files":["alone.ts"]}');
    put('library.ts', 'export const value = "text";');
    put('globals.d.ts', 'declare const globalValue: number;');
    put('input.test.ts', 'import { value } from "./library";\nconst x: number = value;\nconst y: string = globalValue;');
    put('alone.ts', 'const z: boolean = 123;');
    const script = fileURLToPath(new URL('./check-workspace.mjs', import.meta.url));
    for (const mode of ['', '1']) {
      const result = spawnSync(process.execPath, [script], {
        cwd: root, encoding: 'utf8', env: { ...process.env, OPENCHAMBER_FAST_GATE: mode },
      });
      const output = result.stdout + result.stderr;
      assert.ok(result.status > 0, output);
      const diagnostics = output.split(/\r?\n/).filter((line) => !line.startsWith('::error') && line.includes('TS2322'));
      assert.equal(diagnostics.length, 3, output);
      assert.equal(diagnostics.filter((line) => line.includes('alone.ts')).length, 1, output);
      assert.equal(diagnostics.filter((line) => line.includes('input.test.ts')).length, 2, output);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the installed Bun reports the same type error with the local thread limit', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'oc-threads-'));
  try {
    writeFileSync(path.join(root, 'tsconfig.json'), '{"compilerOptions":{"noEmit":true},"files":["input.ts"]}');
    writeFileSync(path.join(root, 'input.ts'), 'const value: number = "text";\n');
    const results = [{}, typeCheckEnvironment(true, 'darwin', {})].map((env) => {
      const args = workspaceCheckArgs({ env, parallelism: 10, args: [] });
      const result = spawnSync(resolveBunExecutable(), args, { cwd: root, encoding: 'utf8' });
      assert.ok(result.status > 0, result.stderr);
      assert.match(result.stdout + result.stderr, /TS2322/);
      return result.status;
    });
    assert.equal(results[0], results[1]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the workspace launcher preserves compiler output, exit status and signals', { skip: process.platform === 'win32' }, () => {
  const root = mkdtempSync(path.join(tmpdir(), 'oc-workspace-'));
  try {
    const bun = path.join(root, 'bun');
    const script = fileURLToPath(new URL('./check-workspace.mjs', import.meta.url));
    const run = () => spawnSync(process.execPath, [script], {
      env: { ...process.env, npm_execpath: bun, OPENCHAMBER_FAST_GATE: '' }, encoding: 'utf8',
    });
    writeFileSync(bun, '#!/bin/sh\necho "$@"\necho diagnostic >&2\nexit 7\n', { mode: 0o755 });
    const failed = run();
    assert.equal(failed.status, 7);
    assert.equal(failed.stdout.trim(), 'check -b');
    assert.match(failed.stderr, /diagnostic/);
    writeFileSync(bun, '#!/bin/sh\nkill -TERM $$\n');
    assert.equal(run().signal, 'SIGTERM');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
