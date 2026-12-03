import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { startControlServer } from './control-server.mjs';
import { probeRunningService } from './probe.mjs';

const info = (buildId) => ({ protocol: 1, appVersion: '2.9.0', buildId, launchKey: 'k', generation: 'g', pid: process.pid, startedAt: 1, state: 'ready', port: 1234, error: null });
const quietLog = { warn: () => {}, info: () => {} };

test('the rebuild probe reads the running server without becoming one of its windows', { skip: process.platform === 'win32' }, async (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-probe-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  assert.equal(await probeRunningService({ userDataDir }), null);

  const attached = [];
  const control = await startControlServer({
    userDataDir,
    getInfo: () => info('2.9.0+abc'),
    handlers: { getWorkingSessions: async () => ({ count: 2, keepsRunning: true }) },
    onMainAttached: () => attached.push('attached'),
    onMainDetached: () => attached.push('detached'),
    log: quietLog,
  });
  t.after(() => control.close());
  assert.deepEqual(await probeRunningService({ userDataDir }), { buildId: '2.9.0+abc', workingSessions: 2, keepsRunning: true });
  assert.deepEqual(attached, []);
  assert.equal(control.hasMain(), false);
});

test('a server that cannot say how much work it has is reported, not taken for no server', { skip: process.platform === 'win32' }, async (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-probe-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  const control = await startControlServer({ userDataDir, getInfo: () => info('2.9.0+old'), handlers: {}, log: quietLog });
  t.after(() => control.close());
  assert.deepEqual(await probeRunningService({ userDataDir }), { buildId: '2.9.0+old', workingSessions: null, keepsRunning: null });
  const slowDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-probe-'));
  t.after(() => fs.rmSync(slowDir, { recursive: true, force: true }));
  const slow = await startControlServer({ userDataDir: slowDir, getInfo: () => info('2.9.0+slow'), handlers: { getWorkingSessions: () => new Promise(() => {}) }, log: quietLog });
  t.after(() => slow.close());
  assert.deepEqual(await probeRunningService({ userDataDir: slowDir, workTimeoutMs: 100 }), { buildId: '2.9.0+slow', workingSessions: null, keepsRunning: null });
});
