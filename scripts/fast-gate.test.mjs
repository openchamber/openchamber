import assert from 'node:assert/strict';
import { execFile, execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { resolveBunExecutable } from './lib/bun-executable.mjs';

test('the local fast gate rechecks consumers, changed lint inputs and warnings after success', {
  skip: process.platform === 'win32',
}, async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(process.platform === 'darwin' ? '/private/tmp' : tmpdir(), 'oc-fast-test-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const repo = path.resolve(import.meta.dirname, '..');
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  for (const file of ['scripts/check-changed.mjs', 'scripts/lib/bun-executable.mjs', 'scripts/lib/fast-gate.mjs', 'scripts/lib/gate-lint.mjs',
    'scripts/lib/fast-queue.mjs', 'scripts/lib/mac-check-coordination.mjs',
    'packages/web/scripts/check-server-types.mjs', 'packages/web/scripts/server-program-boundary.mjs']) {
    fs.cpSync(path.join(repo, file), path.join(root, file));
  }
  const bun = execFileSync(resolveBunExecutable(), ['-p', 'process.execPath'], { encoding: 'utf8' }).trim();
  put('.gitignore', 'cache/\nnode_modules/\n');
  put('scripts/check-i18n-keys.mjs', '');
  put('bun.lock', '');
  put('package.json', JSON.stringify({ type: 'module', workspaces: ['packages/*'], scripts: {
    'check:changed': 'node scripts/check-changed.mjs', lint: "bun run --filter '*' lint",
    'type-check': 'node packages/web/scripts/check-server-types.mjs',
  } }));
  put('packages/ui/package.json', JSON.stringify({ name: '@openchamber/ui', scripts: {
    lint: 'oxlint -c ../../oxlint.config.ts --report-unused-disable-directives src',
  } }));
  put('packages/web/package.json', '{"name":"web","type":"module","scripts":{"lint":"node scripts/check-server-types.mjs --lint"}}');
  put('packages/web/tsconfig.server.json', '{"include":["server"],"compilerOptions":{"noEmit":true,"types":[]}}');
  put('packages/web/tsconfig.server-check.json', '{"extends":"./tsconfig.server.json","compilerOptions":{"strict":true}}');
  put('packages/web/server/dep.ts', 'export const value = "ok";');
  put('packages/web/server/use.ts', 'import { value } from "./dep.js"; export const label: string = value;');
  put('packages/ui/src/a.tsx', 'export const a = 1;');
  put('packages/ui/src/warn.ts', 'debugger;');
  put('oxlint.anti-slop.config.ts', 'export default { categories: { correctness: "off" } };');
  put('oxlint.config.ts', 'export default { rules: { "no-debugger": "warn", "no-alert": "error" } };');
  for (const dir of ['cache', 'packages/web/bin', 'tools/oxlint', 'node_modules/.bin', 'node_modules/@oxlint']) {
    fs.mkdirSync(path.join(root, dir), { recursive: true });
  }
  for (const dep of ['.bin/oxlint', 'oxlint', '@oxlint/plugins', 'typescript']) {
    fs.symlinkSync(fs.realpathSync(path.join(repo, 'node_modules', dep)), path.join(root, 'node_modules', dep));
  }
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  git('init', '-q');
  git('add', '.');
  const base = git('write-tree');
  // On a Mac the check queues behind whatever else runs there. Give it a quiet one.
  put('cache/quiet.mjs', `
    import cp from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const run = cp.execFileSync;
    const answers = { '/usr/bin/getconf': ${JSON.stringify(path.join(root, 'cache'))}, '/usr/sbin/sysctl': '1', '/bin/ps': '' };
    cp.execFileSync = (file, ...args) => answers[file] ?? run(file, ...args);
    syncBuiltinESMExports();
  `);
  // Changed files keep their warnings in the output.
  put('packages/ui/src/warn.ts', 'debugger;\n');
  const options = {
    cwd: root, encoding: 'utf8', env: {
      ...process.env, TMPDIR: path.join(root, 'cache'), CI: '', GITHUB_ACTIONS: '',
      NODE_OPTIONS: `--import=${path.join(root, 'cache/quiet.mjs')}`,
    },
  };
  const args = ['run', 'check:changed', '--', '--fast', '--base', base];
  const run = (expected = 0) => {
    const result = spawnSync(bun, args, options);
    const output = result.stdout + result.stderr;
    assert.equal(result.status, expected, output);
    return output;
  };
  const cold = run();
  assert.match(cold, /no-debugger/);
  const cache = fs.globSync('node_modules/.cache/oc-gate/*.json', { cwd: root });
  assert.ok(cache.some((file) => file.endsWith('/server.json')), cache.join(', '));
  assert.ok(cache.some((file) => file.endsWith('/ui.json')), cold);
  for (const file of cache) put(file, '{');
  const concurrent = await Promise.all([promisify(execFile)(bun, args, options), promisify(execFile)(bun, args, options)]);
  for (const result of concurrent) assert.match(result.stdout, /no-debugger/);
  assert.match(run(), /no-debugger/);
  put('packages/web/server/dep.ts', 'export const value = 123;');
  assert.match(run(1), /use\.ts.*TS2322/);
  assert.match(run(1), /use\.ts.*TS2322/);
  fs.unlinkSync(path.join(root, 'packages/web/server/dep.ts'));
  assert.match(run(1), /TS2307/);
  put('packages/web/server/dep.ts', 'export const value = "ok";');
  put('packages/ui/src/a.tsx', 'alert(1);');
  assert.match(run(1), /no-alert/);
  put('packages/ui/src/a.tsx', 'console.log(2);');
  put('packages/ui/src/warn.ts', 'export const b = 1;');
  assert.doesNotMatch(run(), /no-debugger/);
  put('oxlint.config.ts', 'export default { rules: { "no-console": "error" } };');
  assert.match(run(1), /no-console/);
  put('packages/ui/src/a.tsx', 'export const a = 2;');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  for (const hook of ['prelint', 'postlint']) {
    put('package.json', JSON.stringify({ ...manifest, scripts: { ...manifest.scripts, [hook]: `echo ${hook}-ran && exit 1` } }));
    assert.match(run(1), new RegExp(`${hook}-ran`));
  }
});
