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
