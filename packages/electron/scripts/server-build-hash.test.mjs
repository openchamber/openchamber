import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { serverBuildHash } from './server-build-hash.mjs';

test('the server build hash follows the server code and the lockfile, not the UI', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-server-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const server = path.join(dir, 'server');
  const ui = path.join(dir, 'web-dist');
  const lock = path.join(dir, 'bun.lock');
  fs.mkdirSync(path.join(server, 'lib'), { recursive: true });
  fs.mkdirSync(ui, { recursive: true });
  fs.writeFileSync(path.join(server, 'lib', 'routes.js'), 'export const a = 1;');
  fs.writeFileSync(path.join(ui, 'index.js'), 'ui v1');
  fs.writeFileSync(lock, 'lock v1');
  const hash = () => serverBuildHash({ roots: [server], files: [lock] });

  const first = await hash();
  fs.writeFileSync(path.join(ui, 'index.js'), 'ui v2');
  assert.equal(await hash(), first);
  fs.writeFileSync(path.join(server, 'lib', 'routes.js'), 'export const a = 2;');
  const second = await hash();
  assert.notEqual(second, first);
  fs.writeFileSync(lock, 'lock v2');
  assert.notEqual(await hash(), second);
});

test('type declarations and source maps do not move the server build hash', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-server-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const server = path.join(dir, 'server');
  fs.mkdirSync(path.join(server, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(server, 'lib', 'provider.js'), 'export const a = 1;');
  fs.writeFileSync(path.join(server, 'lib', 'provider.d.ts'), 'export type A = { ok: true; error?: undefined };');
  fs.writeFileSync(path.join(server, 'lib', 'provider.js.map'), '{"sources":["/Users/one/checkout/src/provider.ts"]}');
  fs.writeFileSync(path.join(server, 'lib', 'provider.d.ts.map'), '{"sources":["/Users/one/checkout/src/provider.ts"]}');
  const hash = () => serverBuildHash({ roots: [server], files: [] });

  const first = await hash();
  fs.writeFileSync(path.join(server, 'lib', 'provider.d.ts'), 'export type A = { error?: undefined; ok: true };');
  fs.writeFileSync(path.join(server, 'lib', 'provider.js.map'), '{"sources":["/private/tmp/other/src/provider.ts"]}');
  fs.writeFileSync(path.join(server, 'lib', 'provider.d.ts.map'), '{"sources":["/private/tmp/other/src/provider.ts"]}');
  assert.equal(await hash(), first);
  fs.writeFileSync(path.join(server, 'lib', 'provider.js'), 'export const a = 2;');
  assert.notEqual(await hash(), first);
});

test('bundling the web server in place does not move the hash, wherever the chunks land', async (t) => {
  const { unbundledServerView } = await import('./server-build-view.mjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-server-build-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const server = path.join(dir, 'server');
  fs.mkdirSync(server, { recursive: true });
  fs.writeFileSync(path.join(server, 'index.js'), "const runtime = await import('./runtime.js');");
  fs.writeFileSync(path.join(server, 'runtime.js'), 'export const a = 1;');
  const hash = () => serverBuildHash({ roots: [server], files: [], view: unbundledServerView });

  const before = await hash();
  fs.writeFileSync(path.join(server, 'index.js'), 'const runtime = await import("./desktop.js");');
  fs.writeFileSync(path.join(server, 'desktop.js'), 'export{a};');
  fs.writeFileSync(path.join(server, 'desktop-k3j2h1.js'), 'var a=1;');
  assert.equal(await hash(), before);
  fs.writeFileSync(path.join(server, 'runtime.js'), 'export const a = 2;');
  assert.notEqual(await hash(), before);
});
