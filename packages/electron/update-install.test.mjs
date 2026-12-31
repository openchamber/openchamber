import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { createSystemShutdownTracker } from './auto-update.mjs';
import { installDownloadedDesktopUpdate } from './update-install.mjs';

const noopLog = { info: () => {}, warn: () => {}, error: () => {} };
const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

const startInstall = () => {
  let clock = 10_000;
  const window = new EventEmitter();
  const systemShutdown = createSystemShutdownTracker({ platform: 'win32', now: () => clock, log: noopLog });
  systemShutdown.attachWindow(window);
  const installs = Promise.withResolvers();
  let installCalls = 0;
  const autoUpdater = Object.assign(new EventEmitter(), {
    quitAndInstall: () => { installCalls += 1; installs.resolve(); },
  });
  const cleanup = Promise.withResolvers();
  const state = { pendingUpdate: { version: '2.12.0', downloaded: true } };
  const result = installDownloadedDesktopUpdate({
    state,
    systemShutdown,
    autoUpdater,
    log: noopLog,
    shutdownBackgroundServices: () => cleanup.promise,
    isLinuxPackageInstall: () => false,
    performConfirmedQuit: () => {},
  });
  return {
    state, window, cleanup, result, autoUpdater,
    installed: installs.promise,
    installCalls: () => installCalls,
    advance: (ms) => { clock += ms; },
  };
};

test('cleanup finishing between query-session-end and session-end starts no installer and keeps the download', async () => {
  const run = startInstall();
  run.window.emit('query-session-end');
  run.cleanup.resolve();
  await settle();
  assert.equal(run.installCalls(), 0);
  assert.equal(run.state.installingUpdate, undefined);

  run.window.emit('session-end');
  run.state.updateInstallPending = false; // the quit takes over
  assert.equal(await run.result, null);
  assert.equal(run.installCalls(), 0);
  assert.equal(run.state.pendingUpdate.downloaded, true);
  assert.equal(run.autoUpdater.listenerCount('error'), 0);
});

test('a canceled shutdown query only delays the install', async () => {
  const run = startInstall();
  run.window.emit('query-session-end');
  run.cleanup.resolve();
  await settle();
  assert.equal(run.installCalls(), 0);

  run.advance(60_000);
  await run.installed;
  assert.equal(run.installCalls(), 1);
  assert.equal(run.state.installingUpdate, true);
  run.autoUpdater.emit('error', new Error('end of test'));
  await assert.rejects(run.result);
});
