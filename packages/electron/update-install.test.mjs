import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';

import { createSystemShutdownTracker } from './auto-update.mjs';
import { createQuitLifecycle } from './quit-lifecycle.mjs';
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

const startPackageInstall = (install) => {
  const events = [];
  const state = {};
  const systemShutdown = createSystemShutdownTracker({ platform: 'linux', log: noopLog });
  const lifecycle = createQuitLifecycle({
    state,
    systemShutdown,
    prepareForQuit: async () => { events.push('stop backend'); },
    relaunchApp: () => { events.push('relaunch'); return 0; },
    exitApp: () => { events.push('exit'); },
    quitUpdateCandidate: () => null,
    log: noopLog,
  });
  const attempt = () => installDownloadedDesktopUpdate({
    state,
    systemShutdown,
    autoUpdater: new EventEmitter(),
    log: noopLog,
    shutdownBackgroundServices: async () => { events.push('stop backend'); },
    isLinuxPackageInstall: () => true,
    readLinuxPackageType: () => 'deb',
    installLinuxPackage: (options) => {
      events.push('install');
      return install(options);
    },
    performConfirmedQuit: lifecycle.performConfirmedQuit,
  });
  return { events, state, lifecycle, attempt };
};

test('a package installs before the server stops, and a failed install keeps the app running for a retry', async () => {
  const failures = [new Error('Package install failed: Request dismissed.')];
  const run = startPackageInstall(async () => {
    if (failures.length) throw failures.shift();
  });
  await assert.rejects(run.attempt(), /Request dismissed/);
  await settle();
  assert.deepEqual(run.events, ['install']);
  assert.equal(run.state.updateInstallPending, false);

  assert.equal(await run.attempt(), null);
  await settle();
  assert.deepEqual(run.events.slice(1), ['install', 'stop backend', 'relaunch', 'exit']);
});

test('a quit during the password prompt closes it and exits without relaunching', async () => {
  const run = startPackageInstall(({ signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('Package install failed: Command failed.')));
  }));
  const install = run.attempt();
  await settle();
  await run.lifecycle.performConfirmedQuit();
  await assert.rejects(install);
  await settle();
  assert.deepEqual(run.events, ['install', 'stop backend', 'exit']);
});

test('a quit after the password lets the package manager finish, then exits without relaunching', async () => {
  const finish = Promise.withResolvers();
  const run = startPackageInstall(() => finish.promise);
  const install = run.attempt();
  await settle();
  await run.lifecycle.performConfirmedQuit();
  await settle();
  assert.deepEqual(run.events, ['install']);
  finish.resolve();
  assert.equal(await install, null);
  await settle();
  assert.deepEqual(run.events.slice(1), ['stop backend', 'exit']);
});

test('a package manager that fails after replacing the app still relaunches when the server asks for it', async () => {
  const finish = Promise.withResolvers();
  const run = startPackageInstall(() => finish.promise);
  const install = run.attempt();
  await settle();
  await run.lifecycle.performConfirmedQuit({ relaunch: true, installOnQuit: false });
  finish.reject(new Error('Package install failed: E: Sub-process /usr/bin/dpkg returned an error code (1).'));
  await assert.rejects(install);
  await settle();
  assert.deepEqual(run.events, ['install', 'stop backend', 'relaunch', 'exit']);
});
