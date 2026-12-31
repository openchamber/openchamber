import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { createSystemShutdownTracker, readUpdateInstallFailureFields, recordUpdateInstallFailure } from './auto-update.mjs';
import { installDownloadedDesktopUpdate } from './update-install.mjs';

const noopLog = { info: () => {}, warn: () => {}, error: () => {} };
const NO_FAILURE = { installFailure: null, installFailureId: null, installFailureVersion: null };
const signatureMessage = 'Code signature at URL file:///staging/OpenChamber.app/ did not pass validation';
const settle = async () => {
  for (let turn = 0; turn < 20; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

const startInstall = (failureRecord = null, overrides = {}) => {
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
  const quits = [];
  const result = installDownloadedDesktopUpdate({
    state,
    systemShutdown,
    autoUpdater,
    log: noopLog,
    shutdownBackgroundServices: () => cleanup.promise,
    isLinuxPackageInstall: () => false,
    performConfirmedQuit: (options) => { quits.push(options); },
    failureRecord,
    ...overrides,
  });
  return {
    state, window, cleanup, result, autoUpdater, quits,
    installed: installs.promise,
    installCalls: () => installCalls,
    advance: (ms) => { clock += ms; },
  };
};

const withRecord = async (run) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-update-install-'));
  const failureRecord = { userDataDir, installedVersion: '2.11.0', log: noopLog };
  try {
    return await run(failureRecord, () => readUpdateInstallFailureFields({ ...failureRecord, local: true }));
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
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

test('an installer error after the backend stopped keeps its reason for the next launch', async () => {
  await withRecord(async (failureRecord, read) => {
    const run = startInstall(failureRecord);
    run.cleanup.resolve();
    await run.installed;
    run.autoUpdater.emit('error', new Error(signatureMessage));
    await assert.rejects(run.result);
    assert.deepEqual(run.quits, [{ relaunch: true }]);
    assert.equal(read().installFailure, signatureMessage);
    assert.equal(read().installFailureVersion, '2.12.0');
  });
});

test('a failure before the backend stopped keeps the app running and records nothing', async () => {
  await withRecord(async (failureRecord, read) => {
    const run = startInstall(failureRecord);
    run.autoUpdater.emit('error', new Error('Unable to check for updates (HTTP 500)'));
    await assert.rejects(run.result);
    assert.deepEqual(run.quits, []);
    assert.equal(run.state.updateInstallPending, false);
    assert.equal(run.state.installingUpdate, false);
    assert.deepEqual(read(), NO_FAILURE);
  });
});

test('an error whose message cannot be read still relaunches and records nothing', async () => {
  await withRecord(async (failureRecord, read) => {
    const run = startInstall(failureRecord);
    run.cleanup.resolve();
    await run.installed;
    const unreadable = Object.defineProperty(new Error('unreadable'), 'message', { get() { throw new Error('cannot read'); } });
    run.autoUpdater.emit('error', unreadable);
    await assert.rejects(run.result);
    assert.deepEqual(run.quits, [{ relaunch: true }]);
    assert.deepEqual(read(), NO_FAILURE);
  });
});

test('a new attempt drops the reason of the one before, and a late error it cannot attribute leaves none', async () => {
  await withRecord(async (failureRecord, read) => {
    recordUpdateInstallFailure({ ...failureRecord, version: '2.12.0', error: new Error(signatureMessage) });
    assert.equal(read().installFailure, signatureMessage);

    const run = startInstall(failureRecord, { graceMs: 0 });
    run.cleanup.resolve();
    await run.installed;
    assert.equal(await run.result, null);

    run.state.updateCheck = Promise.resolve();
    run.autoUpdater.emit('error', new Error('Unable to check for updates (HTTP 500)'));
    assert.deepEqual(read(), NO_FAILURE);
    assert.deepEqual(run.quits, []);
    assert.equal(run.state.installingUpdate, true);
  });
});

test('an updater error while the backend is shutting down ends the attempt and keeps its reason', async () => {
  await withRecord(async (failureRecord, read) => {
    const run = startInstall(failureRecord);
    await settle();
    run.autoUpdater.emit('error', new Error('Unable to check for updates (HTTP 500)'));
    await assert.rejects(run.result);
    assert.deepEqual(run.quits, [{ relaunch: true }]);
    assert.equal(run.state.updateInstallPending, false);
    assert.equal(run.state.installingUpdate, false);
    assert.equal(run.installCalls(), 0);
    assert.equal(read().installFailure, 'Unable to check for updates (HTTP 500)');
  });
});

test('an updater error while a check runs ends the attempt and keeps its reason', async () => {
  await withRecord(async (failureRecord, read) => {
    const run = startInstall(failureRecord);
    run.cleanup.resolve();
    await run.installed;
    run.state.updateCheck = Promise.resolve();
    run.autoUpdater.emit('error', new Error('Unable to check for updates (HTTP 500)'));
    await assert.rejects(run.result);
    assert.deepEqual(run.quits, [{ relaunch: true }]);
    assert.equal(read().installFailure, 'Unable to check for updates (HTTP 500)');
  });
});

test('after the grace period an updater error while a check runs is not kept, and the installer error after it is', async () => {
  await withRecord(async (failureRecord, read) => {
    const run = startInstall(failureRecord, { graceMs: 0 });
    run.cleanup.resolve();
    await run.installed;
    assert.equal(await run.result, null);
    assert.equal(run.state.installingUpdate, true);

    run.state.updateCheck = Promise.resolve();
    run.autoUpdater.emit('error', new Error('Unable to check for updates (HTTP 500)'));
    assert.deepEqual(read(), NO_FAILURE);
    assert.deepEqual(run.quits, []);

    run.state.updateCheck = null;
    run.autoUpdater.emit('error', new Error(signatureMessage));
    assert.equal(read().installFailure, signatureMessage);
    assert.equal(read().installFailureVersion, '2.12.0');
    assert.deepEqual(run.quits, []);
    assert.equal(run.autoUpdater.listenerCount('error'), 0);
  });
});

test('a handoff that never fails records nothing', async () => {
  await withRecord(async (failureRecord, read) => {
    const run = startInstall(failureRecord);
    run.cleanup.resolve();
    await run.installed;
    run.state.updateInstallPending = false;
    assert.equal(run.state.installingUpdate, true);
    assert.deepEqual(read(), NO_FAILURE);
  });
});
