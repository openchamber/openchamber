import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { startControlServer } from './control-server.mjs';
import { controlEndpoint, ensureRunDirectory } from './protocol.mjs';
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
    handlers: { getWorkingSessions: async () => ({ count: 2, survivesRelaunch: true }) },
    onMainAttached: () => attached.push('attached'),
    onMainDetached: () => attached.push('detached'),
    log: quietLog,
  });
  t.after(() => control.close());
  assert.deepEqual(await probeRunningService({ userDataDir }), { buildId: '2.9.0+abc', workingSessions: 2, survivesRelaunch: true });
  assert.deepEqual(attached, []);
  assert.equal(control.hasMain(), false);
});

test('a server that cannot say how much work it has is reported, not taken for no server', { skip: process.platform === 'win32' }, async (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-probe-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  const control = await startControlServer({ userDataDir, getInfo: () => info('2.9.0+old'), handlers: {}, log: quietLog });
  t.after(() => control.close());
  assert.deepEqual(await probeRunningService({ userDataDir }), { buildId: '2.9.0+old', workingSessions: null, survivesRelaunch: null });
  const slowDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-probe-'));
  t.after(() => fs.rmSync(slowDir, { recursive: true, force: true }));
  let asks = 0;
  let askedTwice = () => {};
  const askedForWork = new Promise((resolve) => { askedTwice = resolve; });
  const slow = await startControlServer({ userDataDir: slowDir, getInfo: () => info('2.9.0+slow'), handlers: { getWorkingSessions: () => { asks += 1; if (asks === 2) askedTwice(); return new Promise(() => {}); } }, log: quietLog });
  assert.deepEqual(await probeRunningService({ userDataDir: slowDir, workTimeoutMs: 100 }), { buildId: '2.9.0+slow', workingSessions: null, survivesRelaunch: null });
  const waiting = probeRunningService({ userDataDir: slowDir });
  await askedForWork;
  await slow.close();
  assert.deepEqual(await waiting, { buildId: '2.9.0+slow', workingSessions: null, survivesRelaunch: null });
});

test('a server that cannot take observers is not joined as a window', { skip: process.platform === 'win32' }, async (t) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-probe-'));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  ensureRunDirectory(userDataDir);
  const received = [];
  const older = net.createServer((socket) => {
    socket.on('data', (chunk) => received.push(String(chunk)));
    socket.write(`${JSON.stringify({ t: 'challenge', nonce: 'n' })}\n`);
  });
  await new Promise((resolve) => older.listen(controlEndpoint(userDataDir), resolve));
  t.after(() => older.close());
  assert.deepEqual(await probeRunningService({ userDataDir }), { buildId: null, workingSessions: null, survivesRelaunch: null });
  assert.deepEqual(received, []);
});
