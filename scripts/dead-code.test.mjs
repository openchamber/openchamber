import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const SCRIPT = path.resolve(import.meta.dirname, 'dead-code.mjs');
const TYPES = ['files', 'exports', 'nsExports', 'types', 'nsTypes', 'enumMembers', 'duplicates'];

function fixture(t, { hidden = false, cached = false } = {}) {
  const temp = mkdtempSync(path.join(process.platform === 'win32' ? tmpdir() : '/tmp', 'oc-dead-code-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, hidden ? '.local/repo' : 'repo');
  const put = (file, text) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), text);
  };
  put('.gitignore', '*.local\nnode_modules/\n**/dist/\n**/build/\n');
  put('package.json', JSON.stringify({ name: 'fixture', private: true, type: 'module', workspaces: ['packages/*'] }));
  put('tsconfig.json', '{"compilerOptions":{"module":"esnext","moduleResolution":"bundler","allowImportingTsExtensions":true,"noEmit":true}}');
  put('knip.json', JSON.stringify({ workspaces: {
    '.': { entry: ['main.ts', '*.test.ts'], project: ['*.ts'] },
    'packages/web': { entry: ['main.js'], project: ['**/*.js'] },
  } }));
  put('main.ts', "import { used } from './util.ts'; console.log(used);\n");
  put('util.ts', 'export const used = 1;\n');
  put('packages/web/package.json', JSON.stringify({ name: '@fixture/web', type: 'module', exports: {
    './server/*': { 'openchamber-source': './server/*', default: './build/server/*' },
  } }));
  put('packages/web/main.js', "import { api } from './server/public.js'; console.log(api);\n");
  put('packages/web/server/public.js', 'export const api = 1;\nexport const publicApi = 2;\n');
  put('packages/web/build/server/public.js', 'ignored output');
  if (cached) mkdirSync(path.join(root, 'node_modules'));
  assert.equal(spawnSync('git', ['init', '--quiet'], { cwd: root }).status, 0);
  /** Names found per issue type, with the exit status they led to. */
  const run = () => {
    const result = spawnSync(process.execPath, [SCRIPT, '--reporter', 'json'], {
      cwd: root, encoding: 'utf8', env: { ...process.env, CI: '', GITHUB_ACTIONS: '' },
    });
    assert.ok(result.status === 0 || result.status === 1, result.stderr);
    const found = {};
    for (const issue of JSON.parse(result.stdout).issues) {
      for (const type of TYPES) {
        for (const item of issue[type] ?? []) (found[type] ??= []).push(Array.isArray(item) ? item.map(({ name }) => name).join('=') : item.name);
      }
    }
    for (const names of Object.values(found)) names.sort();
    assert.equal(result.status, Object.keys(found).length ? 1 : 0, result.stdout);
    return found;
  };
  return { root, put, run };
}

test('every kind of dead code is found, also in a checkout below a dot directory', (t) => {
  for (const hidden of [false, true]) {
    const { put, run } = fixture(t, { hidden });
    assert.deepEqual(run(), {});
    put('main.ts', [
      "import { used, Color } from './util.ts';", "import * as space from './space.ts';",
      "import * as bag from './bag.ts';", 'console.log(used, Color.Red, space.seen, { ...bag });', '',
    ].join('\n'));
    put('util.ts', [
      'export const used = 1;', 'export const unused = 2;', 'export type UnusedType = string;',
      'export enum Color { Red, Blue }', 'export const twice = used;', '',
    ].join('\n'));
    put('space.ts', 'export const seen = 1;\nexport const unseen = 2;\nexport type UnseenType = 1;\n');
    put('bag.ts', 'export const packed = 1;\nexport type PackedType = 1;\n');
    put('orphan.ts', 'export const orphan = 1;\n');
    const found = run();
    assert.deepEqual(found.files, ['orphan.ts']);
    assert.deepEqual(found.enumMembers, ['Blue']);
    assert.deepEqual(found.nsExports, ['packed']);
    assert.deepEqual(found.nsTypes, ['PackedType']);
    assert.deepEqual(found.types, ['UnseenType', 'UnusedType']);
    assert.deepEqual(found.exports, ['twice', 'unseen', 'unused']);
    assert.deepEqual(found.duplicates, ['used=twice']);
  }
});

// Each of these passed as used in the unpatched Knip 6 (bun-patches/knip@*.patch).
test('uses that do not need the export do not hide it', (t) => {
  const { put, run } = fixture(t);
  put('main.ts', "import { value, type Used, type Union } from './util.ts'; export const kept: [Used, Union, number] | null = null; console.log(value);\n");
  put('mock.test.ts', "const actual = await import('./util.ts');\nconst copy = { ...actual };\nconsole.log(copy);\n");
  put('util.ts', [
    'export type Annotation = { a: 1 };', 'export const value: Annotation = { a: 1 };',
    'export type Part = { b: 1 };', 'export type Union = Part | null;',
    'export type Member = { c: 1 };', 'export type Used = { member: Member };',
    'export const spreadOnly = 1;', '',
  ].join('\n'));
  assert.deepEqual(run(), { exports: ['spreadOnly'], types: ['Annotation', 'Part'] });
});

test('a file that a script only syntax-checks is still analyzed', (t) => {
  const { put, run } = fixture(t);
  put('package.json', JSON.stringify({ name: 'fixture', private: true, type: 'module', workspaces: ['packages/*'], scripts: { check: 'node --check ./util.ts' } }));
  put('util.ts', 'export const used = 1;\nexport const unused = 2;\n');
  assert.deepEqual(run(), { exports: ['unused'] });
});

test('a repeat run sees every edit, removal, new file and changed resolution', { skip: process.platform === 'win32' }, (t) => {
  const { root, put, run } = fixture(t, { cached: true });
  const saved = path.join(root, 'node_modules/.cache/oc-gate/knip');
  assert.deepEqual(run(), {});
  assert.equal(readdirSync(saved).length, 1);
  assert.deepEqual(run(), {});

  put('util.ts', 'export const used = 1;\nexport const added = 2;\n');
  assert.deepEqual(run(), { exports: ['added'] });
  assert.deepEqual(run(), { exports: ['added'] });
  // The importer changes and the exporting file does not.
  put('main.ts', "import { used, added } from './util.ts'; console.log(used, added);\n");
  assert.deepEqual(run(), {});
  put('main.ts', "import { added } from './util.ts'; console.log(added);\n");
  assert.deepEqual(run(), { exports: ['used'] });
  put('main.ts', "import { used, added } from './util.ts'; console.log(used, added);\n");

  put('other.ts', 'export const used = 1;\nexport const added = 1;\n');
  assert.deepEqual(run(), { files: ['other.ts'] });
  // Only the path mapping changes, and the unchanged import now means another file.
  put('main.ts', "import { used, added } from '#target'; console.log(used, added);\n");
  const mapping = (file) => put('tsconfig.json', JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', noEmit: true, paths: { '#target': [file] } } }));
  mapping('./util.ts');
  assert.deepEqual(run(), { files: ['other.ts'] });
  mapping('./other.ts');
  assert.deepEqual(run(), { files: ['util.ts'] });
  rmSync(path.join(root, 'util.ts'));
  assert.deepEqual(run(), {});

  // Damaged leftovers cost a full analysis and nothing else.
  const [key] = readdirSync(saved);
  for (const name of readdirSync(path.join(saved, key))) writeFileSync(path.join(saved, key, name), 'broken');
  put('other.ts', 'export const used = 1;\nexport const added = 1;\nexport const late = 1;\n');
  assert.deepEqual(run(), { exports: ['late'] });
  assert.deepEqual(readdirSync(saved).filter((name) => name.startsWith('run-')), []);
  assert.ok(existsSync(saved));
});
