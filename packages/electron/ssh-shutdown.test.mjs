import { afterEach, describe, expect, jest, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import { createQuitLifecycle } from './quit-lifecycle.mjs';
import { SSH_SHUTDOWN_REMOTE_BUDGET_MS, tearDownSshLocally } from './ssh-command-runner.mjs';
import { ElectronSshManager } from './ssh-manager.mjs';

const tempDirs = [];

const createChild = () => {
  const child = new EventEmitter();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.exitCode = null;
  child.kill = () => true;
  return child;
};

const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

const until = async (predicate, what) => {
  for (let turn = 0; !predicate(); turn += 1) {
    if (turn === 100_000) throw new Error(`Timed out waiting for ${what}`);
    await nextTurn();
  }
};

// Every ssh command this manager starts hangs until it is killed.
const createHungHost = (platform = 'linux') => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-hung-'));
  tempDirs.push(tempDir);
  const askpassPath = path.join(tempDir, 'askpass-1.sh');
  fs.writeFileSync(askpassPath, '#!/bin/sh\n');
  const spawned = [];
  const killed = [];
  const track = (name, child) => {
    child.kill = () => { killed.push(name); return true; };
    return child;
  };
  const manager = new ElectronSshManager({
    settingsFilePath: path.join(tempDir, 'settings.json'),
    appVersion: '2.11.1',
    emit: () => undefined,
    platform,
    spawn: (_command, args) => {
      const child = track(args.includes('-O') ? 'master-exit' : 'remote-stop', createChild());
      spawned.push(args);
      return child;
    },
  });
  const instance = manager.sanitizeInstance({
    id: 'ssh-hung',
    sshCommand: 'ssh user@example.test',
    remoteOpenchamber: { mode: 'managed', keepRunning: false },
  });
  manager.sshAuth.set(instance.sshParsed, { askpassPath, sshPassword: null, children: new Set() });
  manager.sessions.set(instance.id, {
    instance,
    parsed: instance.sshParsed,
    controlPath: path.join(tempDir, 'master.sock'),
    askpassCleanupPaths: [askpassPath],
    remotePort: 30001,
    ownsRemoteServer: true,
    remoteBinPath: '/usr/local/bin/openchamber',
    startedByUs: true,
    master: track('master', createChild()),
    mainForward: track('forward', createChild()),
    extraForwards: [{ id: 'extra', child: track('extra', createChild()) }],
  });
  return { manager, instance, askpassPath, spawned, killed };
};

afterEach(() => {
  jest.useRealTimers();
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('SSH during app shutdown', () => {
  test('shutdownAll bounds hung remote stop and ControlMaster exit commands and still kills local forwards', async () => {
    jest.useFakeTimers();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-shutdown-timeout-'));
    tempDirs.push(tempDir);
    const askpassPath = path.join(tempDir, 'askpass-1.sh');
    fs.writeFileSync(askpassPath, '#!/bin/sh\n');
    const spawned = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(tempDir, 'settings.json'),
      appVersion: '2.11.1',
      emit: () => undefined,
      platform: 'linux',
      spawn: () => {
        const child = createChild();
        child.killedSignals = [];
        child.kill = (sig) => {
          child.killedSignals.push(sig);
          child.exitCode = 0;
          return true;
        };
        spawned.push(child);
        return child;
      },
    });
    const instance = manager.sanitizeInstance({
      id: 'ssh-hung-stop',
      sshCommand: 'ssh user@example.test',
      remoteOpenchamber: { mode: 'managed', keepRunning: false },
    });
    const master = createChild();
    let masterKilled = false;
    master.kill = () => { masterKilled = true; return true; };
    const mainForward = createChild();
    let forwardKilled = false;
    mainForward.kill = () => { forwardKilled = true; return true; };

    manager.sshAuth.set(instance.sshParsed, { askpassPath, sshPassword: null, children: new Set() });
    manager.sessions.set(instance.id, {
      instance,
      parsed: instance.sshParsed,
      controlPath: path.join(tempDir, 'master.sock'),
      askpassCleanupPaths: [askpassPath],
      remotePort: 30001,
      ownsRemoteServer: true,
      remoteBinPath: '/usr/local/bin/openchamber',
      startedByUs: true,
      master,
      mainForward,
      extraForwards: [],
    });

    let completed = false;
    const shutdown = manager.shutdownAll({ remoteBudgetMs: SSH_SHUTDOWN_REMOTE_BUDGET_MS }).then(() => { completed = true; });
    await nextTurn();
    expect(spawned).toHaveLength(1);
    expect(completed).toBe(false);

    jest.advanceTimersByTime(5_000);
    await nextTurn();
    await nextTurn();
    expect(spawned[0].killedSignals.length).toBeGreaterThan(0);
    expect(spawned).toHaveLength(2);

    jest.advanceTimersByTime(5_000);
    await shutdown;

    expect(completed).toBe(true);
    expect(spawned[1].killedSignals.length).toBeGreaterThan(0);
    expect(masterKilled).toBe(true);
    expect(forwardKilled).toBe(true);
    expect(fs.existsSync(askpassPath)).toBe(false);
    expect(manager.sessions.size).toBe(0);
  });

  test('shutdownAll enforces a shared remote stop budget across multiple hung sessions and tears down every session', async () => {
    jest.useFakeTimers();
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-shutdown-budget-'));
    tempDirs.push(tempDir);
    const spawned = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(tempDir, 'settings.json'),
      appVersion: '2.11.1',
      emit: () => undefined,
      platform: 'win32',
      spawn: () => {
        const child = createChild();
        child.killedSignals = [];
        child.kill = (sig) => {
          child.killedSignals.push(sig);
          child.exitCode = 0;
          return true;
        };
        spawned.push(child);
        return child;
      },
    });
    const killedForwards = [];
    for (const id of ['ssh-a', 'ssh-b', 'ssh-c']) {
      const instance = manager.sanitizeInstance({
        id,
        sshCommand: `ssh user@${id}.invalid`,
        remoteOpenchamber: { mode: 'managed', keepRunning: false },
      });
      const mainForward = createChild();
      mainForward.kill = () => { killedForwards.push(id); return true; };
      manager.sshAuth.set(instance.sshParsed, { askpassPath: '', sshPassword: null, children: new Set() });
      manager.sessions.set(id, {
        instance,
        parsed: instance.sshParsed,
        controlPath: path.join(tempDir, `${id}.sock`),
        askpassCleanupPaths: [],
        remotePort: 30001,
        ownsRemoteServer: true,
        remoteBinPath: '/usr/local/bin/openchamber',
        startedByUs: true,
        master: null,
        mainForward,
        extraForwards: [],
      });
    }

    const shutdown = manager.shutdownAll({ remoteBudgetMs: SSH_SHUTDOWN_REMOTE_BUDGET_MS });
    await until(() => spawned.length === 1, 'first session remote stop');
    jest.advanceTimersByTime(5_000);
    await until(() => spawned.length === 2, 'second session remote stop');
    jest.advanceTimersByTime(5_000);
    await shutdown;

    expect(spawned).toHaveLength(2);
    expect(killedForwards).toEqual(['ssh-a', 'ssh-b', 'ssh-c']);
    expect(manager.sessions.size).toBe(0);
  });

  test('a forced exit during a hung remote stop kills the local SSH children and askpass files before exiting on time', async () => {
    jest.useFakeTimers();
    const { manager, askpassPath, spawned, killed } = createHungHost();
    let atExit = null;
    const lifecycle = createQuitLifecycle({
      state: {},
      systemShutdown: { isActive: () => true },
      prepareForQuit: () => manager.shutdownAll({ remoteBudgetMs: SSH_SHUTDOWN_REMOTE_BUDGET_MS }),
      quitUpdateCandidate: () => null,
      onForcedExit: () => tearDownSshLocally(manager),
      exitApp: () => { atExit = { killed: [...killed], askpass: fs.existsSync(askpassPath) }; },
      osShutdownTimeoutMs: 3_000,
    });

    const quitting = lifecycle.performConfirmedQuit();
    await until(() => spawned.length === 1, 'the remote stop');
    expect(manager.sessions.size).toBe(0);
    jest.advanceTimersByTime(2_999);
    await nextTurn();
    expect(atExit).toBeNull();
    jest.advanceTimersByTime(1);
    await quitting;

    expect(atExit.killed.sort()).toEqual(['extra', 'forward', 'master', 'remote-stop']);
    expect(atExit.askpass).toBe(false);
    expect(spawned[1]).toContain('exit');
  });

  test('an ordinary disconnect gives its SSH commands no time limit', async () => {
    jest.useFakeTimers();
    const { manager, instance, spawned, killed } = createHungHost();
    void manager.disconnect(instance.id);
    await until(() => spawned.length === 1, 'the remote stop');
    expect(spawned[0]).toContain('ConnectTimeout=60');
    jest.advanceTimersByTime(10 * 60_000);
    await nextTurn();
    expect(killed).toEqual([]);
    expect(spawned).toHaveLength(1);
  });

  test('connect-time ControlMaster checks and forwards get no time limit', async () => {
    jest.useFakeTimers();
    const { manager, instance, spawned, killed } = createHungHost();
    void manager.isControlMasterAlive(instance.sshParsed, '/tmp/master.sock');
    void manager.spawnMainForward(instance.sshParsed, '/tmp/master.sock', '127.0.0.1', 4000, 3000);
    void manager.stopRemoteServerBestEffort(instance.sshParsed, '/tmp/master.sock', 3000, '/usr/local/bin/openchamber');
    expect(spawned).toHaveLength(3);
    jest.advanceTimersByTime(10 * 60_000);
    await nextTurn();
    expect(killed).toEqual([]);
  });
});
