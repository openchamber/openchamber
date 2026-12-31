import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createUpdateTransfer } from './update-transfer.mjs';

import {
  claimUpdateInstallFailure,
  createSystemShutdownTracker,
  planQuitUpdate,
  readAutoUpdateEnabled,
  readUpdateInstallFailureFields,
  recordUpdateInstallFailure,
  startBackgroundDesktopUpdateDownload,
  tryInstallUpdateOnQuit,
} from './auto-update.mjs';

const noopLog = { info: () => {}, warn: () => {}, error: () => {} };
const NO_FAILURE = { installFailure: null, installFailureId: null, installFailureVersion: null };
const signatureMessage = 'Code signature at URL file:///staging/OpenChamber.app/ did not pass validation';
const withUserData = (run) => {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-update-install-'));
  try {
    return run({ userDataDir, installedVersion: '2.9.0', log: noopLog });
  } finally {
    fs.rmSync(userDataDir, { recursive: true, force: true });
  }
};
const quitInstall = (autoUpdater, state, failureRecord) => tryInstallUpdateOnQuit({
  app: { isPackaged: true }, autoUpdater, state, log: noopLog, readAutoUpdateEnabled: () => true,
  isLinuxPackageInstall: () => false, failureRecord, onFallbackExit: () => {}, platform: 'darwin', fallbackMs: 60_000,
});
const localRead = (failureRecord, extra = {}) => readUpdateInstallFailureFields({ ...failureRecord, local: true, ...extra });

test('background failures report the cause without forwarding local paths or download URLs', async () => {
  for (const [error, reason] of [
    [new Error("ENOENT: no such file or directory, open '/Applications/OpenChamber.app/Contents/Resources/app-update.yml'"), 'missing-config'],
    [new Error('net::ERR_CONNECTION_RESET at https://example.org/download'), 'ERR_CONNECTION_RESET'],
    [Object.assign(new Error('Access denied'), { statusCode: 403 }), 'HTTP 403'],
    [Object.assign(new Error('write to /private/example'), { code: 'ENOSPC' }), 'ENOSPC'],
    [new Error('sha512 checksum mismatch'), 'ERR_CHECKSUM_MISMATCH'],
  ]) {
    const events = [];
    await startBackgroundDesktopUpdateDownload({
      app: { isPackaged: true }, autoUpdater: { downloadUpdate: async () => { throw error; } },
      state: { pendingUpdate: { version: '2.11.2', electronUpdate: {} } }, log: noopLog,
      readAutoUpdateEnabled: () => true, isLinuxPackageInstall: () => false, platform: 'darwin',
      onTransfer: event => events.push(event),
    });
    assert.deepEqual(events.at(-1), { version: '2.11.2', status: 'failed', reason });
  }
});

test('background transfers survive a renderer reload and ignore a superseded download', async () => {
  const events = [];
  const state = { pendingUpdate: { version: '2.0.0', electronUpdate: {} } };
  const autoUpdater = new EventEmitter();
  const transfer = createUpdateTransfer({ state, emitToAllWindows: (event, detail) => events.push([event, detail]) });
  transfer.attach({ autoUpdater, log: noopLog, setTaskbarProgress() {}, mapUpdaterProgressEvent: event => event, idleUpdateController: { noteRelease() {} } });
  const download = Promise.withResolvers();
  autoUpdater.downloadUpdate = () => download.promise;
  const pending = startBackgroundDesktopUpdateDownload({
    app: { isPackaged: true }, autoUpdater, state, log: noopLog, readAutoUpdateEnabled: () => true,
    isLinuxPackageInstall: () => false, platform: 'darwin', onTransfer: transfer.publish,
  });
  autoUpdater.emit('download-progress', { transferred: 20 });
  assert.deepEqual(transfer.snapshot('2.0.0').progress, { downloaded: 20, total: 0 });
  autoUpdater.emit('download-progress', { transferred: 64, total: 100 });
  assert.deepEqual(transfer.snapshot('2.0.0').progress, { downloaded: 64, total: 100 });
  state.pendingUpdate = { version: '2.0.1' };
  transfer.reset();
  autoUpdater.emit('update-downloaded', { version: '2.0.0' });
  download.resolve(['/cache/app.zip']);
  await pending;
  assert.equal(transfer.snapshot('2.0.1'), null);
  assert.equal(events.some(([, detail]) => detail.status === 'ready'), false);
  assert.equal(state.pendingUpdate.downloaded, undefined);
});

test('ordinary Quit needs positive idle confirmation to replace a background server', async () => {
  const input = { release: { downloaded: true }, keepRunning: true };
  for (const state of ['busy', 'unknown', undefined, 'idle']) {
    const server = { getUpdateIdleStatus: async () => ({ state }) };
    assert.equal(await planQuitUpdate({ ...input, server }), state === 'idle' ? 'install' : 'defer');
  }
  assert.equal(await planQuitUpdate(input), 'defer');
  assert.equal(await planQuitUpdate({ ...input, server: { getUpdateIdleStatus: async () => { throw new Error('disconnected'); } } }), 'defer');
  assert.equal(await planQuitUpdate({ ...input, keepRunning: false }), 'install');
  assert.equal(await planQuitUpdate({ ...input, release: null }), 'skip');
});

test('readAutoUpdateEnabled defaults to true and respects explicit false', () => {
  assert.equal(readAutoUpdateEnabled(() => ({})), true);
  assert.equal(readAutoUpdateEnabled(() => ({ desktopAutoUpdateEnabled: true })), true);
  assert.equal(readAutoUpdateEnabled(() => ({ desktopAutoUpdateEnabled: false })), false);
});

test('startBackgroundDesktopUpdateDownload skips when disabled, ineligible, or Linux deb/rpm, and rechecks after channel switch', async () => {
  let downloads = 0;
  let releaseFirst;
  let resolveSecond;
  const firstPending = new Promise((resolve) => { releaseFirst = resolve; });
  const secondFinished = new Promise((resolve) => { resolveSecond = resolve; });
  const autoUpdater = {
    downloadUpdate: async () => {
      downloads += 1;
      if (downloads === 1) await firstPending;
      if (downloads === 2) queueMicrotask(resolveSecond);
      return ['/cache/app.zip'];
    },
  };
  const app = { isPackaged: true, isInApplicationsFolder: () => true };

  // Disabled -> skipped
  const disabledState = { pendingUpdate: { version: '2.9.0', electronUpdate: {} } };
  assert.equal(startBackgroundDesktopUpdateDownload({
    app, autoUpdater, state: disabledState, log: noopLog, readAutoUpdateEnabled: () => false, isLinuxPackageInstall: () => false, platform: 'darwin',
  }), null);
  assert.equal(downloads, 0);

  // macOS outside /Applications or Linux deb/rpm -> skipped
  assert.equal(startBackgroundDesktopUpdateDownload({
    app: { isPackaged: true, isInApplicationsFolder: () => false },
    autoUpdater, state: disabledState, log: noopLog, readAutoUpdateEnabled: () => true, isLinuxPackageInstall: () => false, platform: 'darwin',
  }), null);
  assert.equal(startBackgroundDesktopUpdateDownload({
    app, autoUpdater, state: disabledState, log: noopLog, readAutoUpdateEnabled: () => true, isLinuxPackageInstall: () => true, platform: 'linux',
  }), null);
  assert.equal(downloads, 0);

  // Start downloading A, switch pendingUpdate to B mid-flight -> B starts once A finishes
  const state = { pendingUpdate: { version: '2.9.0', electronUpdate: {} } };
  const first = startBackgroundDesktopUpdateDownload({
    app, autoUpdater, state, log: noopLog, readAutoUpdateEnabled: () => true, isLinuxPackageInstall: () => false, platform: 'darwin',
  });
  state.pendingUpdate = { version: '2.9.1', electronUpdate: {} };
  startBackgroundDesktopUpdateDownload({
    app, autoUpdater, state, log: noopLog, readAutoUpdateEnabled: () => true, isLinuxPackageInstall: () => false, platform: 'darwin',
  });
  releaseFirst();
  await first;
  await secondFinished;
  await Promise.resolve();
  assert.equal(downloads, 2);
  assert.equal(state.pendingUpdate.version, '2.9.1');
  assert.equal(state.pendingUpdate.downloaded, true);
});

test('tryInstallUpdateOnQuit disables macOS relaunch and falls back to plain exit on updater error', () => {
  const calls = [];
  const emitter = new EventEmitter();
  const autoUpdater = Object.assign(emitter, {
    autoRunAppAfterInstall: true,
    quitAndInstall: (silent, forceRunAfter) => calls.push([silent, forceRunAfter]),
  });
  const app = { isPackaged: true, isInApplicationsFolder: () => true };
  const state = { pendingUpdate: { version: '2.9.0', downloaded: true }, installingUpdate: false };

  // Skips on Linux deb/rpm and when disabled
  assert.equal(tryInstallUpdateOnQuit({
    app, autoUpdater, state, log: noopLog, readAutoUpdateEnabled: () => false, isLinuxPackageInstall: () => false, platform: 'darwin',
  }), false);
  assert.equal(tryInstallUpdateOnQuit({
    app, autoUpdater, state, log: noopLog, readAutoUpdateEnabled: () => true, isLinuxPackageInstall: () => true, platform: 'linux',
  }), false);
  assert.equal(calls.length, 0);

  // Sets autoRunAppAfterInstall = false and falls back on async updater error
  let fallbackExits = 0;
  assert.equal(tryInstallUpdateOnQuit({
    app, autoUpdater, state, log: noopLog, readAutoUpdateEnabled: () => true, isLinuxPackageInstall: () => false,
    onFallbackExit: () => { fallbackExits += 1; }, platform: 'darwin', fallbackMs: 60_000,
  }), true);
  assert.equal(autoUpdater.autoRunAppAfterInstall, false);
  assert.deepEqual(calls, [[true, false]]);
  assert.equal(state.installingUpdate, true);

  emitter.emit('error', new Error('installer missing'));
  assert.equal(fallbackExits, 1);
  assert.equal(state.installingUpdate, false);
});

test('a failed install on quit keeps its reason for the next launch, for the release it was for', () => {
  withUserData((failureRecord) => {
    const autoUpdater = Object.assign(new EventEmitter(), { quitAndInstall: () => {} });
    const state = { pendingUpdate: { version: '2.9.1', downloaded: true }, installingUpdate: false };
    assert.equal(quitInstall(autoUpdater, state, failureRecord), true);
    autoUpdater.emit('error', new Error(signatureMessage));
    const answer = localRead(failureRecord);
    assert.equal(answer.installFailure, signatureMessage);
    assert.equal(answer.installFailureVersion, '2.9.1');
    assert.ok(answer.installFailureId);
  });
});

test('an updater error while a check is still running ends the install on quit and keeps its reason', () => {
  withUserData((failureRecord) => {
    const autoUpdater = Object.assign(new EventEmitter(), { quitAndInstall: () => {} });
    const state = { pendingUpdate: { version: '2.9.1', downloaded: true }, installingUpdate: false, updateCheck: Promise.resolve() };
    assert.equal(quitInstall(autoUpdater, state, failureRecord), true);
    autoUpdater.emit('error', new Error('Unable to check for updates (HTTP 500)'));
    assert.equal(localRead(failureRecord).installFailure, 'Unable to check for updates (HTTP 500)');
  });
});

test('an install on quit keeps the reason of the attempt before it until it fails itself', () => {
  withUserData((failureRecord) => {
    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: new Error(signatureMessage) });
    const autoUpdater = Object.assign(new EventEmitter(), { quitAndInstall: () => {} });
    const state = { pendingUpdate: { version: '2.9.1', downloaded: true }, installingUpdate: false };
    assert.equal(quitInstall(autoUpdater, state, failureRecord), true);
    assert.equal(localRead(failureRecord).installFailure, signatureMessage);

    autoUpdater.emit('error', new Error('The command is disabled and cannot be executed'));
    assert.equal(localRead(failureRecord).installFailure, 'The command is disabled and cannot be executed');
  });
});

test('the record survives a remote window and any local check, and leaves with another installed version', () => {
  withUserData((failureRecord) => {
    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: new Error(signatureMessage) });
    assert.equal(readUpdateInstallFailureFields({ ...failureRecord, local: true }).installFailure, signatureMessage);
    assert.deepEqual(readUpdateInstallFailureFields({ ...failureRecord, local: false }), NO_FAILURE);
    assert.equal(readUpdateInstallFailureFields({ ...failureRecord, local: true }).installFailure, signatureMessage);
    assert.deepEqual(readUpdateInstallFailureFields({ ...failureRecord, installedVersion: '2.9.2', local: true }), NO_FAILURE);
    assert.deepEqual(readUpdateInstallFailureFields({ ...failureRecord, local: true }), NO_FAILURE);
  });
});

test('a synchronous refusal records its reason, and an unreadable or oversized record is handled', () => {
  withUserData((failureRecord) => {
    const state = { pendingUpdate: { version: '2.9.1', downloaded: true }, installingUpdate: false };
    const refusing = Object.assign(new EventEmitter(), { quitAndInstall: () => { throw new Error('No update filepath provided'); } });
    assert.equal(quitInstall(refusing, state, failureRecord), false);
    assert.equal(localRead(failureRecord).installFailure, 'No update filepath provided');

    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: new Error('   ') });
    assert.equal(localRead(failureRecord).installFailure, 'No update filepath provided');
    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: new Error('x'.repeat(5_000)) });
    assert.equal(localRead(failureRecord).installFailure.length, 2_000);
    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: { message: 'Request dismissed.' } });
    assert.equal(localRead(failureRecord).installFailure, 'Request dismissed.');
    for (const error of [{}, '   ', Object.defineProperty(new Error('unreadable'), 'message', { get() { throw new Error('cannot read'); } })]) {
      recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error });
      assert.equal(localRead(failureRecord).installFailure, 'Request dismissed.');
    }
    fs.writeFileSync(path.join(failureRecord.userDataDir, 'update-install-failure.json'), '{"release":');
    assert.deepEqual(localRead(failureRecord), NO_FAILURE);
  });
});

test('a failure is handed to one window only, and the hand-over survives a later launch', () => {
  withUserData((failureRecord) => {
    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: new Error(signatureMessage) });
    const { installFailureId } = localRead(failureRecord);
    const claim = (extra = {}) => claimUpdateInstallFailure({ ...failureRecord, id: installFailureId, local: true, ...extra });

    // A remote window, a missing id and another installed version never hand the failure over.
    assert.deepEqual(claim({ local: false }), { claimed: false });
    assert.deepEqual(claim({ id: 'another-failure' }), { claimed: false });
    assert.deepEqual(claim({ installedVersion: '2.9.2' }), { claimed: false });

    assert.deepEqual(claim(), { claimed: true });
    assert.deepEqual(claim(), { claimed: false });

    // The reason stays for the dialog and for a check that offers another release.
    assert.equal(localRead(failureRecord).installFailure, signatureMessage);
    assert.equal(localRead(failureRecord).installFailureId, installFailureId);

    // A new attempt is a new failure and is handed over once as well.
    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: new Error('The command is disabled and cannot be executed') });
    const { installFailureId: secondId } = localRead(failureRecord);
    assert.notEqual(secondId, installFailureId);
    assert.deepEqual(claim({ id: secondId }), { claimed: true });
    assert.deepEqual(claim({ id: secondId }), { claimed: false });
  });
});

test('a failure is still handed over when the record cannot be marked, and an unreadable record hands over nothing', () => {
  withUserData((failureRecord) => {
    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: new Error(signatureMessage) });
    const { installFailureId } = localRead(failureRecord);
    const file = path.join(failureRecord.userDataDir, 'update-install-failure.json');

    // A record that cannot be read or parsed is not a failure this window may announce.
    for (const content of ['', '{"seen":', '{"id":"other","installed":"2.9.0","version":"2.9.1","message":"x"}']) {
      fs.writeFileSync(file, content);
      assert.deepEqual(claimUpdateInstallFailure({ ...failureRecord, id: installFailureId, local: true }), { claimed: false });
    }

    // The notice was shown when the record could not be marked, so the window still announces it.
    recordUpdateInstallFailure({ ...failureRecord, version: '2.9.1', error: new Error(signatureMessage) });
    const { installFailureId: unwritableId } = localRead(failureRecord);
    fs.chmodSync(file, 0o444);
    try {
      assert.deepEqual(claimUpdateInstallFailure({ ...failureRecord, id: unwritableId, local: true }), { claimed: true });
    } finally {
      fs.chmodSync(file, 0o644);
    }
    assert.deepEqual(claimUpdateInstallFailure({ ...failureRecord, id: unwritableId, local: true }), { claimed: true });
    fs.rmSync(file);
    assert.deepEqual(claimUpdateInstallFailure({ ...failureRecord, id: unwritableId, local: true }), { claimed: false });
  });
});

test('createSystemShutdownTracker handles Windows query-session-end grace window and permanent session-end across early and new windows', () => {
  let clock = 10_000;
  const committedSources = [];
  const tracker = createSystemShutdownTracker({
    platform: 'win32',
    graceMs: 60_000,
    now: () => clock,
    onCommitted: (source) => committedSources.push(source),
    log: noopLog,
  });

  const app = new EventEmitter();
  const earlyWindow = new EventEmitter();
  const laterWindow = new EventEmitter();
  tracker.attachApp({
    app,
    BrowserWindow: { getAllWindows: () => [earlyWindow] },
    powerMonitor: new EventEmitter(),
  });
  // Re-attaching the same window does not register duplicate listeners
  tracker.attachWindow(earlyWindow);
  app.emit('browser-window-created', {}, laterWindow);

  assert.equal(tracker.isActive(), false);

  // query-session-end suppresses install-on-quit for graceMs without marking committed
  earlyWindow.emit('query-session-end');
  assert.equal(tracker.isActive(), true);
  assert.deepEqual(committedSources, []);

  // Cancelled shutdown expires after graceMs so a later user quit still installs
  clock += 60_000;
  assert.equal(tracker.isActive(), false);

  // session-end from multiple windows permanently marks shutdown and triggers onCommitted once
  earlyWindow.emit('session-end');
  laterWindow.emit('session-end');
  assert.equal(tracker.isActive(), true);
  assert.deepEqual(committedSources, ['session-end']);

  clock += 300_000;
  assert.equal(tracker.isActive(), true);
});

test('createSystemShutdownTracker uses grace window on macOS and permanent shutdown on Linux', () => {
  let clock = 10_000;
  const macCommitted = [];
  const macTracker = createSystemShutdownTracker({
    platform: 'darwin',
    graceMs: 60_000,
    now: () => clock,
    onCommitted: (source) => macCommitted.push(source),
    log: noopLog,
  });
  const macPower = new EventEmitter();
  macTracker.attachApp({ app: new EventEmitter(), BrowserWindow: { getAllWindows: () => [] }, powerMonitor: macPower });

  macPower.emit('shutdown');
  assert.equal(macTracker.isActive(), true);
  assert.deepEqual(macCommitted, []);
  clock += 60_000;
  assert.equal(macTracker.isActive(), false);

  const linuxCommitted = [];
  const linuxTracker = createSystemShutdownTracker({
    platform: 'linux',
    graceMs: 60_000,
    now: () => clock,
    onCommitted: (source) => linuxCommitted.push(source),
    log: noopLog,
  });
  const linuxPower = new EventEmitter();
  linuxTracker.attachApp({ app: new EventEmitter(), BrowserWindow: { getAllWindows: () => [] }, powerMonitor: linuxPower });

  linuxPower.emit('shutdown');
  linuxPower.emit('shutdown');
  assert.equal(linuxTracker.isActive(), true);
  assert.deepEqual(linuxCommitted, ['power-monitor-shutdown']);
  clock += 300_000;
  assert.equal(linuxTracker.isActive(), true);
});
