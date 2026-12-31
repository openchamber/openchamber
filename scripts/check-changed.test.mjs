import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

import { findOversizedGrowth, findRatchetViolations, parseOxlintReport, parseRenames, withKnipSnapshot } from './check-changed.mjs';
import { resolveBunExecutable } from './lib/bun-executable.mjs';

const counts = (entries) => new Map(entries.map(([file, rule, count]) => [`${file}\0${rule}`, count]));
const testTempRoot = process.platform === 'win32' ? tmpdir() : '/tmp';

test('old findings may stay or shrink', () => {
  const base = counts([['a.ts', 'anti-slop(no-runtime-typeof)', 3]]);
  assert.deepEqual(findRatchetViolations(base, counts([['a.ts', 'anti-slop(no-runtime-typeof)', 3]])), []);
  assert.deepEqual(findRatchetViolations(base, counts([['a.ts', 'anti-slop(no-runtime-typeof)', 1]])), []);
});

test('code moved into a new shared file is not new', () => {
  const base = counts([['a.js', 'anti-slop(no-runtime-typeof)', 2], ['b.js', 'anti-slop(no-runtime-typeof)', 2]]);
  const current = counts([['shared.js', 'anti-slop(no-runtime-typeof)', 3]]);
  assert.deepEqual(findRatchetViolations(base, current), []);
});

test('a rule that grows across the change is a violation, naming the files it grew in', () => {
  const base = counts([['a.ts', 'anti-slop(no-runtime-typeof)', 3], ['a.ts', 'anti-slop(no-unknown-returns)', 2]]);
  const current = counts([
    ['a.ts', 'anti-slop(no-runtime-typeof)', 1],
    ['a.ts', 'anti-slop(no-unknown-returns)', 2],
    ['new.ts', 'anti-slop(no-unknown-returns)', 1],
  ]);
  assert.deepEqual(findRatchetViolations(base, current), [
    { rule: 'anti-slop(no-unknown-returns)', base: 2, current: 3, files: ['new.ts'] },
  ]);
});

test('a report with no files to lint is no findings, not a broken gate', () => {
  assert.deepEqual(parseOxlintReport('No files found to lint. Please check your paths and ignore patterns.\n'), []);
  const empty = '{\n  "diagnostics": [],\n  "number_of_files": 0\n}\n';
  assert.deepEqual(parseOxlintReport(`No files found to lint.\n${empty}`), []);
  assert.deepEqual(parseOxlintReport(empty), []);
  assert.throws(() => parseOxlintReport(''), /oxlint produced no report/);
});

test('both lint commands report findings when bare Bun commands cannot run', { skip: process.platform === 'win32' }, () => {
  const root = realpathSync(mkdtempSync(path.join(testTempRoot, 'oc lint-')));
  try {
    const bin = path.join(root, 'bin');
    mkdirSync(bin);
    for (const command of ['bun', 'bunx']) {
      writeFileSync(path.join(bin, command), '#!/bin/sh\nexit 127\n', { mode: 0o755 });
    }
    const repo = path.resolve(import.meta.dirname, '..');
    const tools = path.join(repo, 'node_modules/.bin');
    const bun = path.join(root, 'bun');
    symlinkSync(execFileSync(resolveBunExecutable(), ['-p', 'process.execPath'], { encoding: 'utf8' }).trim(), bun);
    for (const file of ['check-changed.mjs', 'anti-slop.mjs', 'lib/bun-executable.mjs', 'lib/fast-gate.mjs', 'lib/batch-claims.mjs']) {
      const target = path.join(root, 'scripts', file);
      mkdirSync(path.dirname(target), { recursive: true });
      cpSync(path.join(repo, 'scripts', file), target);
    }
    mkdirSync(path.join(root, 'packages/web'), { recursive: true });
    writeFileSync(path.join(root, 'packages/web/package.json'), JSON.stringify({ scripts: { 'lint:server': 'echo server-lint-ran' } }));
    writeFileSync(path.join(root, 'oxlint.anti-slop.config.ts'), 'export default { rules: { "no-debugger": "error" } };\n');
    const first = path.join(root, 'packages/web/мій файл.ts');
    const large = path.join(root, 'packages/web/large.ts');
    writeFileSync(first, '// ї\n');
    writeFileSync(large, '// line\n'.repeat(801));
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    execFileSync('git', ['add', '.'], { cwd: root });
    const base = execFileSync('git', ['write-tree'], { cwd: root, encoding: 'utf8' }).trim();
    writeFileSync(first, 'debugger;\n');
    writeFileSync(large, '// line\n'.repeat(802));
    writeFileSync(path.join(root, 'probe.js'), 'debugger;\n');

    const run = (script, args) => spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], {
      cwd: root,
      encoding: 'utf8',
      env: { ...process.env, PATH: [bin, tools, process.env.PATH].join(path.delimiter), npm_execpath: bun },
    });
    const check = run('check-changed.mjs', ['--base', base, '--ratchet-only']);
    assert.equal(check.status, 1, check.stderr);
    assert.match(check.stdout, /server-lint-ran/);
    assert.match(check.stdout, /packages\/web\/large\.ts: 801 → 802 lines/);
    assert.match(check.stdout, /no-debugger\): 0 → 2 \(grew in packages\/web\/мій файл\.ts, probe\.js\)/);
    const deslop = run('anti-slop.mjs', ['file', 'probe.js', '--claims-dir', path.join(root, 'claims')]);
    assert.equal(deslop.status, 0, deslop.stderr);
    assert.match(deslop.stdout, /1 findings[\s\S]+no-debugger/);

    rmSync(path.join(root, 'packages/web'), { recursive: true });
    rmSync(path.join(root, 'probe.js'));
    writeFileSync(path.join(root, 'scripts/check-i18n-keys.mjs'), '');
    writeFileSync(path.join(root, 'oxlint.config.ts'), 'export default { rules: { "no-console": "error" } };\n');
    const shared = path.join(root, 'packages/host-shared/lib');
    mkdirSync(shared, { recursive: true });
    writeFileSync(path.join(shared, 'host.ts'), 'export const port = 1;\n');
    execFileSync('git', ['config', 'diff.renameLimit', '1'], { cwd: root });
    const relocated = path.join(shared, 'relocated.ts');
    writeFileSync(relocated, `${'// line\n'.repeat(800)}export const version = 1;\n`);
    execFileSync('git', ['add', '-A', 'packages'], { cwd: root });
    const checkShared = () => run('check-changed.mjs', ['--base', base, '--ratchet-only']);
    const clean = checkShared();
    assert.equal(clean.status, 0, clean.stderr || clean.stdout);
    writeFileSync(relocated, `${'// line\n'.repeat(801)}export const version = 1;\n`);
    writeFileSync(path.join(shared, 'host.d.ts'), 'export declare const port: number;\n');
    const paired = checkShared();
    assert.equal(paired.status, 1);
    assert.match(paired.stdout, /relocated\.ts: 801 → 802 lines/);
    assert.match(paired.stderr, /host\.ts: delete the paired/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('manual triage verification checks the candidate delta and fails without a merge base', { skip: process.platform === 'win32' }, () => {
  const root = realpathSync(mkdtempSync(path.join(testTempRoot, 'oc-verify-gate-')));
  try {
    const repo = path.resolve(import.meta.dirname, '..');
    const workflow = parse(readFileSync(path.join(repo, '.github/workflows/oc-review.yml'), 'utf8'));
    const runGate = workflow.jobs['changed-gate'].steps.find(({ name }) => name === 'Ratchet and file size').run;
    for (const file of ['check-changed.mjs', 'lib/bun-executable.mjs', 'lib/fast-gate.mjs', 'lib/batch-claims.mjs']) {
      const target = path.join(root, 'scripts', file);
      mkdirSync(path.dirname(target), { recursive: true });
      cpSync(path.join(repo, 'scripts', file), target);
    }
    mkdirSync(path.join(root, 'packages/web'), { recursive: true });
    writeFileSync(path.join(root, 'scripts/check-i18n-keys.mjs'), '');
    writeFileSync(path.join(root, 'packages/web/package.json'), JSON.stringify({ scripts: { 'lint:server': 'echo server-lint-ran' } }));
    writeFileSync(path.join(root, 'oxlint.anti-slop.config.ts'), 'export default { rules: { "no-debugger": "error" } };\n');
    const oversized = path.join(root, 'packages/web/oversized.js');
    const source = '// existing source\n'.repeat(801);
    const git = (...args) => execFileSync('git', args, { cwd: root }).toString().trim();
    const commit = (message) => {
      git('add', '.');
      git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', message);
    };
    git('init', '-q', '-b', 'candidate');
    writeFileSync(oversized, source);
    commit('Shared base');
    git('switch', '-q', '-c', 'main');
    writeFileSync(oversized, source.slice(0, -'// existing source\n'.length));
    commit('Shrink on main only');
    git('update-ref', 'refs/remotes/origin/main', 'HEAD');
    git('switch', '-q', 'candidate');
    writeFileSync(path.join(root, 'candidate.md'), 'Candidate change\n');
    commit('Candidate');

    const run = (ref) => spawnSync('sh', ['-ec', runGate], {
      cwd: root,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${path.join(repo, 'node_modules/.bin')}${path.delimiter}${process.env.PATH}`,
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        GITHUB_REF: ref,
      },
    });
    const other = run('refs/heads/manual-check');
    assert.equal(other.status, 1, other.stderr);
    assert.match(other.stdout, /oversized\.js: 800 → 801 lines/);

    const verify = () => run('refs/heads/triage/verify-fixture');
    const clean = verify();
    assert.equal(clean.status, 0, clean.stderr || clean.stdout);
    assert.match(clean.stdout, /All checks passed/);

    writeFileSync(oversized, `${source}debugger;\n`);
    commit('Real candidate growth');
    const violation = verify();
    assert.equal(violation.status, 1, violation.stderr);
    assert.match(violation.stdout, /oversized\.js: 801 → 802 lines/);
    assert.match(violation.stdout, /no-debugger.*0 → 1/);

    git('update-ref', '-d', 'refs/remotes/origin/main');
    const missing = verify();
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /merge-base HEAD origin\/main/);
    assert.doesNotMatch(missing.stdout, /All checks passed/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a renamed file is compared with its old path', () => {
  assert.deepEqual(
    [...parseRenames('R100\told/a.ts\tnew/a.ts\nR087\tb.js\tc.js\n')],
    [['new/a.ts', 'old/a.ts'], ['c.js', 'b.js']],
  );
  const before = counts([['old/a.ts', 'rule', 1]]);
  const after = counts([['new/a.ts', 'rule', 1], ['new/b.ts', 'rule', 1]]);
  assert.deepEqual(findRatchetViolations(before, after, parseRenames('R100\told/a.ts\tnew/a.ts\n')), [
    { rule: 'rule', base: 1, current: 2, files: ['new/b.ts'] },
  ]);
});

test('an implementation moved behind a rewritten entry keeps its old baseline', () => {
  assert.deepEqual([...parseRenames('M099\tindex.js\nC099\tindex.js\truntime.js\n')], [['runtime.js', 'index.js']]);
  // Copying code while retaining its implementation cannot inherit that baseline.
  assert.deepEqual([...parseRenames('C100\tindex.js\tduplicate.js\n')], []);
  assert.deepEqual([...parseRenames('M\tindex.js\nC099\tindex.js\tduplicate.js\n')], []);
  assert.deepEqual([...parseRenames('M099\tindex.js\nC099\tindex.js\tone.js\nC099\tindex.js\ttwo.js\n')], []);
});

test('a file over the limit cannot be added or grow, and may shrink or stay', () => {
  const size = (file, baseLines, currentLines) => ({ file, baseLines, currentLines });
  const sizes = [
    size('packages/ui/src/new-big.ts', null, 801),
    size('packages/ui/src/new-small.ts', null, 800),
    size('packages/ui/src/grew.tsx', 3000, 3001),
    size('packages/ui/src/crossed.tsx', 790, 810),
    size('packages/ui/src/shrank.tsx', 3000, 2500),
    size('packages/ui/src/same.tsx', 3000, 3000),
  ];
  assert.deepEqual(findOversizedGrowth(sizes).map(({ file }) => file), [
    'packages/ui/src/new-big.ts', 'packages/ui/src/grew.tsx', 'packages/ui/src/crossed.tsx',
  ]);
});

test('message catalogs, declarations, tests, SDK example bundles and files outside packages have no size limit', () => {
  const grown = (file) => ({ file, baseLines: 4000, currentLines: 4100 });
  assert.deepEqual(findOversizedGrowth([
    grown('packages/ui/src/lib/i18n/messages/en.ts'),
    grown('packages/ui/src/lib/i18n/messages/spaces.i18n.ts'),
    grown('packages/web/server/index.d.ts'),
    grown('packages/ui/src/sync/sync.test.ts'),
    grown('packages/ui/src/sync/__tests__/helpers.ts'),
    grown('packages/sdk/examples/source-control-provider/service/main.js'),
    grown('scripts/anti-slop.mjs'),
  ]), []);
});

test('an oversized server file may grow when it converts from JavaScript to TypeScript, and only then', () => {
  const converted = (file, basePath, baseLines) => ({ file, basePath, baseLines, currentLines: baseLines + 120 });
  assert.deepEqual(findOversizedGrowth([
    converted('packages/web/server/lib/git/service.ts', 'packages/web/server/lib/git/service.js', 7626),
    converted('packages/web/bin/lib/commands.ts', 'packages/web/bin/lib/commands.js', 900),
    converted('packages/web/server/lib/server-frame/core-routes.ts', 'packages/web/server/lib/opencode/core-routes.js', 1156),
  ]), []);
  assert.deepEqual(findOversizedGrowth([
    converted('packages/web/server/lib/git/routes.ts', 'packages/web/server/lib/git/routes.js', 750),
    converted('packages/web/server/lib/git/service.ts', 'packages/web/server/lib/git/service.ts', 7626),
    converted('packages/web/server/lib/git/moved.ts', 'packages/web/server/lib/git/service.js', 7626),
    converted('packages/ui/src/big.ts', 'packages/ui/src/big.js', 900),
  ]).map(({ file }) => file), [
    'packages/web/server/lib/git/routes.ts', 'packages/web/server/lib/git/service.ts',
    'packages/web/server/lib/git/moved.ts', 'packages/ui/src/big.ts',
  ]);
});

test('Knip keeps package exports and real findings identical beneath .local', () => {
  const temp = mkdtempSync(path.join(testTempRoot, 'oc-knip-test-'));
  const visible = path.join(temp, 'visible');
  const hidden = path.join(temp, '.local', 'repo');
  const put = (root, file, content) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  const knip = (cwd) => {
    const result = spawnSync(resolveBunExecutable(), ['x', 'knip@5.80.0', '--include', 'files,exports,nsExports,types,nsTypes,enumMembers,duplicates', '--reporter', 'json'], {
      cwd, encoding: 'utf8', timeout: 30_000,
    });
    assert.ifError(result.error);
    assert.ok(result.status === 0 || result.status === 1, result.stderr);
    return { status: result.status, report: JSON.parse(result.stdout) };
  };
  try {
    for (const root of [visible, hidden]) {
      put(root, '.gitignore', '*.local\nnode_modules/\n/tmp/\n**/dist/\n**/build/\nbrowser-profiles/\n');
      put(root, 'package.json', JSON.stringify({ name: 'fixture', private: true, type: 'module', workspaces: ['packages/*'] }));
      put(root, 'knip.json', JSON.stringify({ workspaces: {
        '.': { entry: ['main.js'], project: ['*.js'] },
        'packages/web': { entry: ['main.js'], project: ['**/*.js'] },
      } }));
      put(root, 'main.js', "import { used } from './util.js'; console.log(used);\n");
      put(root, 'util.js', 'export const used = 1;\n');
      put(root, 'packages/web/package.json', JSON.stringify({ name: '@fixture/web', type: 'module', exports: {
        './server/*': { 'openchamber-source': './server/*', default: './build/server/*' },
      } }));
      put(root, 'packages/web/main.js', "import { api } from './server/public.js'; console.log(api);\n");
      put(root, 'packages/web/server/public.js', 'export const api = 1;\nexport const publicApi = 2;\n');
      if (process.platform !== 'win32') symlinkSync('packages/web/server', path.join(root, 'linked-source'), 'dir');
      put(root, 'node_modules/dependency/marker', 'root dependency');
      put(root, 'packages/web/node_modules/dependency/marker', 'workspace dependency');
      for (const file of ['tmp/verify/artifact', 'packages/ui/dist/bundle.js', 'packages/web/build/server/public.js', 'browser-profiles/profile']) {
        put(root, file, 'ignored output');
      }
      execFileSync('git', ['init', '--quiet'], { cwd: root });
      put(root, 'deleted.js', 'export const deleted = 1;\n');
      execFileSync('git', ['add', '--', 'util.js', 'deleted.js'], { cwd: root });
      rmSync(path.join(root, 'deleted.js'));
    }
    const clean = knip(visible);
    assert.equal(clean.status, 0, JSON.stringify(clean.report));
    // The fixture reproduces the upstream absolute-ignore bug without the fix.
    assert.equal(knip(hidden).status, 1);
    let snapshotPath;
    const analyze = (cwd) => {
      snapshotPath = cwd;
      if (process.platform !== 'win32') {
        assert.equal(lstatSync(path.join(cwd, 'linked-source')).isSymbolicLink(), true);
        assert.equal(readFileSync(path.join(cwd, 'linked-source/public.js'), 'utf8'), 'export const api = 1;\nexport const publicApi = 2;\n');
      }
      for (const dir of ['.git', 'tmp', 'packages/ui/dist', 'packages/web/build', 'browser-profiles']) {
        assert.equal(existsSync(path.join(cwd, dir)), false, `${dir} must not be copied`);
      }
      assert.equal(readFileSync(path.join(cwd, 'node_modules/dependency/marker'), 'utf8'), 'root dependency');
      assert.equal(readFileSync(path.join(cwd, 'packages/web/node_modules/dependency/marker'), 'utf8'), 'workspace dependency');
      return knip(cwd);
    };
    assert.deepEqual(withKnipSnapshot(hidden, analyze), clean);
    assert.equal(existsSync(snapshotPath), false);

    for (const root of [visible, hidden]) put(root, 'util.js', 'export const used = 1;\nexport const deliberatelyUnused = 2;\n');
    const dirty = knip(visible);
    assert.equal(dirty.status, 1);
    assert.match(JSON.stringify(dirty.report), /deliberatelyUnused/);
    assert.deepEqual(withKnipSnapshot(hidden, analyze), dirty);
    assert.equal(existsSync(snapshotPath), false);

    assert.throws(() => withKnipSnapshot(hidden, (cwd) => {
      snapshotPath = cwd;
      throw new Error('analysis failed');
    }), /analysis failed/);
    assert.equal(existsSync(snapshotPath), false);
    assert.equal(readFileSync(path.join(hidden, 'node_modules/dependency/marker'), 'utf8'), 'root dependency');
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('Knip runs in place outside hidden paths without enumerating or copying sources', () => {
  const root = mkdtempSync(path.join(testTempRoot, 'oc-knip-in-place-'));
  try {
    // No Git repository: even attempting snapshot enumeration would fail.
    writeFileSync(path.join(root, 'source.js'), 'current source');
    assert.equal(withKnipSnapshot(root, (cwd) => {
      assert.equal(cwd, root);
      assert.equal(readFileSync(path.join(cwd, 'source.js'), 'utf8'), 'current source');
      return 17;
    }), 17);
    assert.equal(existsSync(root), true);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('hidden-path snapshot materializes the ignored primary-entry build output', () => {
  const temp = mkdtempSync(path.join(testTempRoot, 'oc-knip-dist-'));
  const root = path.join(temp, '.local', 'repo');
  const put = (file, content) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  try {
    put('.gitignore', 'node_modules/\n**/dist/\n**/build/\n');
    put('package.json', JSON.stringify({ name: 'fixture', private: true, type: 'module', workspaces: ['packages/*'] }));
    // The package's published primary entry is a gitignored build artifact. Knip's
    // config loader resolves it through package.json instead of the knip paths map.
    put('packages/account-core/package.json', JSON.stringify({
      name: '@fixture/account-core',
      type: 'module',
      main: 'dist/index.js',
      exports: { '.': { types: './dist/index.d.ts', default: './dist/index.js' } },
    }));
    put('packages/account-core/src/index.ts', 'export const account = 1;\n');
    put('packages/account-core/dist/index.js', 'export const account = 1;\n');
    put('packages/account-core/dist/index.d.ts', 'export declare const account: number;\n');
    // An ignored build tree that no primary entry points at stays out.
    put('packages/stray/package.json', JSON.stringify({ name: '@fixture/stray', type: 'module', main: 'src/index.js' }));
    put('packages/stray/src/index.js', 'export const stray = 1;\n');
    put('packages/stray/dist/bundle.js', 'ignored output\n');
    // A wildcard subpath export must not drag its whole build tree in either.
    put('packages/web/package.json', JSON.stringify({
      name: '@fixture/web',
      type: 'module',
      exports: { './server/*': { default: './build/server/*' } },
    }));
    put('packages/web/build/server/public.js', 'ignored build\n');
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });

    let snapshotPath;
    const result = withKnipSnapshot(root, (cwd) => {
      snapshotPath = cwd;
      const entry = path.join(cwd, 'packages/account-core/dist/index.js');
      assert.equal(existsSync(entry), true, 'the primary-entry dist file must be staged');
      assert.match(readFileSync(entry, 'utf8'), /export const account = 1/);
      assert.equal(existsSync(path.join(cwd, 'packages/account-core/dist/index.d.ts')), true);
      assert.equal(existsSync(path.join(cwd, 'packages/stray/dist/bundle.js')), false, 'an unreferenced ignored dist must stay excluded');
      assert.equal(existsSync(path.join(cwd, 'packages/web/build/server/public.js')), false, 'a wildcard-subpath build tree must stay excluded');
      return 'analyzed';
    });
    assert.equal(result, 'analyzed');
    assert.equal(existsSync(snapshotPath), false);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('a real root build entry stages only its output subtree', () => {
  const temp = mkdtempSync(path.join(testTempRoot, 'oc-knip-web-'));
  const root = path.join(temp, '.local', 'repo');
  const put = (file, content) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  try {
    put('.gitignore', 'node_modules/\n**/dist/\npackages/web/build/\n');
    put('package.json', JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }));
    // Mirrors packages/web: a root entry into build/server plus a wildcard subpath.
    put('packages/web/package.json', JSON.stringify({
      name: '@fixture/web',
      type: 'module',
      main: './build/server/index.js',
      exports: {
        '.': { types: './build/server/index.d.ts', default: './build/server/index.js' },
        './server/*': { default: './build/server/*' },
      },
    }));
    put('packages/web/build/server/index.js', 'export const server = 1;\n');
    put('packages/web/build/server/chunk.js', 'export const chunk = 2;\n');
    put('packages/web/build/client/bundle.js', 'export const client = 3;\n');
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });

    withKnipSnapshot(root, (cwd) => {
      assert.equal(existsSync(path.join(cwd, 'packages/web/build/server/index.js')), true);
      assert.equal(existsSync(path.join(cwd, 'packages/web/build/server/chunk.js')), true);
      // The entry's parent is build/server, so an unrelated build/client subtree stays out.
      assert.equal(existsSync(path.join(cwd, 'packages/web/build/client/bundle.js')), false);
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('a tracked source entry is not recopied with its ignored siblings', () => {
  const temp = mkdtempSync(path.join(testTempRoot, 'oc-knip-src-'));
  const root = path.join(temp, '.local', 'repo');
  const put = (file, content) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  try {
    put('.gitignore', 'node_modules/\n**/dist/\n**/generated/\n');
    put('package.json', JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }));
    // A source entry (not a build artifact) is already staged by the Git copy loop.
    put('packages/ui/package.json', JSON.stringify({ name: '@fixture/ui', type: 'module', main: 'src/main.tsx' }));
    put('packages/ui/src/main.tsx', 'export const ui = 1;\n');
    // An ignored file inside the tracked source tree must not ride along in a blind tree copy.
    put('packages/ui/src/generated/secret.ts', 'export const secret = "ignored";\n');
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });

    withKnipSnapshot(root, (cwd) => {
      assert.equal(existsSync(path.join(cwd, 'packages/ui/src/main.tsx')), true);
      assert.equal(existsSync(path.join(cwd, 'packages/ui/src/generated/secret.ts')), false, 'ignored files under a source entry stay excluded');
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('an entry escaping its package directory is never materialized', () => {
  const temp = mkdtempSync(path.join(testTempRoot, 'oc-knip-escape-'));
  const root = path.join(temp, '.local', 'repo');
  const put = (file, content) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  try {
    put('.gitignore', 'node_modules/\n**/dist/\n');
    put('package.json', JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }));
    put('packages/evil/package.json', JSON.stringify({ name: '@fixture/evil', main: '../shared/dist/index.js' }));
    put('packages/shared/dist/index.js', 'export const shared = 1;\n');
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });

    withKnipSnapshot(root, (cwd) => {
      assert.equal(existsSync(path.join(cwd, 'packages/shared/dist/index.js')), false, 'a parent-directory entry must not be copied');
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('a dot-prefixed directory name that is not a parent escape is allowed', () => {
  const temp = mkdtempSync(path.join(testTempRoot, 'oc-knip-dotdir-'));
  const root = path.join(temp, '.local', 'repo');
  const put = (file, content) => {
    const target = path.join(root, file);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  };
  try {
    put('.gitignore', 'node_modules/\n**/dist/\n**/..cache/\n');
    put('package.json', JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }));
    put('packages/dotdir/package.json', JSON.stringify({ name: '@fixture/dotdir', main: '..cache/index.js' }));
    put('packages/dotdir/..cache/index.js', 'export const cached = 1;\n');
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });

    withKnipSnapshot(root, (cwd) => {
      assert.equal(existsSync(path.join(cwd, 'packages/dotdir/..cache/index.js')), true);
    });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test('runtime sockets do not prevent a source snapshot', { skip: process.platform === 'win32' }, async () => {
  const temp = mkdtempSync(path.join(testTempRoot, 'oc-knip-socket-'));
  const root = path.join(temp, '.hidden');
  const server = createServer();
  try {
    mkdirSync(path.join(root, '.tmp'), { recursive: true });
    execFileSync('git', ['init', '--quiet'], { cwd: root });
    const socket = path.join(root, '.tmp', 'dev.sock');
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(socket, resolve);
    });
    writeFileSync(path.join(root, 'source.js'), 'export const source = 1;\n');
    withKnipSnapshot(root, (cwd) => {
      assert.equal(existsSync(path.join(cwd, '.tmp', 'dev.sock')), false);
      assert.equal(readFileSync(path.join(cwd, 'source.js'), 'utf8'), 'export const source = 1;\n');
    });
    assert.equal(existsSync(socket), true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    rmSync(temp, { recursive: true, force: true });
  }
});
