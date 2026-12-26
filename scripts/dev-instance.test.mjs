import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { instanceEnv, stop } from './dev-instance.mjs';

test('the instance gets none of the desktop app or Git variables, and every home of its own', () => {
  const env = instanceEnv('/scratch', { PATH: '/bin', HOME: '/Users/me', XDG_DATA_HOME: '/Users/me/.local/share', OPENCODE_CONFIG: '/x', OPENCHAMBER_INJECTED_ENV: 'A', GIT_DIR: '/y' });
  assert.equal(env.PATH, '/bin');
  for (const name of ['OPENCODE_CONFIG', 'OPENCHAMBER_INJECTED_ENV', 'GIT_DIR']) assert.equal(name in env, false, name);
  for (const name of ['HOME', 'USERPROFILE', 'XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME', 'OPENCHAMBER_DATA_DIR']) {
    assert.equal(path.dirname(env[name]), '/scratch', name);
  }
});

test('stop deletes only a folder start made, and signals only a dev instance', async (t) => {
  const folder = mkdtempSync(path.join(tmpdir(), 'dev-instance-'));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  await assert.rejects(stop(folder), /not a folder of an instance/);
  assert.equal(existsSync(folder), true);
  if (process.platform === 'win32') return;
  // A process number that has since passed to somebody else: here, this test.
  writeFileSync(path.join(folder, 'instance.json'), JSON.stringify({ pid: process.pid, uiPort: 1 }));
  await stop(folder);
  assert.equal(existsSync(folder), false);
});
