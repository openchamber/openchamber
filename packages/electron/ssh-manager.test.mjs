import { afterEach, describe, expect, jest, test } from 'bun:test';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { execFileSync } from 'node:child_process';
import { readDesktopWindowsSync } from '@openchamber/web/server/lib/nodes/windows.js';
import { hashUiPassword, verifyUiPasswordHash } from '@openchamber/web/server/lib/ui-auth/ui-password-hash.js';

import { ElectronSshManager } from './ssh-manager.mjs';

const servers = [];
const tempDirs = [];
const connectFixtures = [];

const createChild = () => {
  const child = new EventEmitter();
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.stderr = new PassThrough();
  child.exitCode = null;
  child.kill = () => {
    child.exitCode = 0;
    return true;
  };
  return child;
};

const listen = async (server) => {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  servers.push(server);
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP server address');
  return `http://127.0.0.1:${address.port}`;
};

const readBody = async (req) => {
  let body = '';
  for await (const chunk of req) body += chunk.toString();
  return body;
};

// These count event-loop turns because fake timers freeze every clock.
const nextTurn = () => new Promise((resolve) => setImmediate(resolve));

const until = async (predicate, what) => {
  for (let turn = 0; !predicate(); turn += 1) {
    if (turn === 4_000_000) throw new Error(`Timed out waiting for ${what}`);
    await nextTurn();
  }
};

const settle = async () => {
  for (let turn = 0; turn < 100_000; turn += 1) await nextTurn();
};

afterEach(async () => {
  for (const { manager, release } of connectFixtures.splice(0)) {
    await manager.shutdownAll();
    release();
  }
  jest.useRealTimers();
  while (servers.length > 0) {
    const server = servers.pop();
    await new Promise((resolve) => server.close(() => resolve()));
  }
  while (tempDirs.length > 0) {
    await fsp.rm(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('ElectronSshManager', () => {
  test('bounds local diagnostic snapshots without reading any remote host', () => {
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '0.0.0-test', emit: () => undefined,
    });
    for (let index = 0; index < 22; index++) {
      manager.appendLog(`connection-${index}`, 'Starting SSH connection');
    }
    manager.setStatus('connection-21', 'ready', 'private host name');
    const snapshots = manager.diagnosticLogSnapshots();
    expect(snapshots.omittedSources).toBe(2);
    expect(snapshots.entries).toHaveLength(20);
    expect(snapshots.entries.at(-1).phase).toBe('ready');
    expect(snapshots.entries.at(-1)).not.toHaveProperty('detail');
  });
  for (const scenario of ['explicit XDG with spaces', 'unset XDG', 'missing XDG with home fallback']) {
    test.skipIf(process.platform === 'win32')(`executes remote discovery, install and launch with ${scenario}`, async () => {
      const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber ssh paths-'));
      tempDirs.push(home);
      const xdg = path.join(home, 'cache directory');
      const cache = scenario === 'unset XDG' ? path.join(home, '.cache') : xdg;
      const bin = scenario === 'missing XDG with home fallback'
        ? path.join(home, '.bun', 'bin')
        : path.join(cache, '.bun', 'bin');
      fs.mkdirSync(bin, { recursive: true });
      const executable = (file, script) => {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
      };
      executable(path.join(bin, 'bun'), 'printf "%s\\n" "$@" > "$HOME/install-args"');
      executable(path.join(bin, 'opencode'), 'printf "1.2.3\\n"');
      executable(path.join(bin, 'openchamber'), `
if [ "$1" = "--version" ]; then printf '1.2.3\\n'; exit 0; fi
printf '%s' "$PATH" > "$HOME/launch-path"
printf '%s' "$OPENCODE_BINARY" > "$HOME/launch-opencode"
printf '4321\\n'`);
      // An earlier candidate with a different version must not win discovery.
      executable(path.join(home, '.openchamber', 'npm-global', 'bin', 'openchamber'), 'printf "0.9.0\\n"');
      const tools = path.join(home, 'tools');
      executable(path.join(tools, 'npm'), 'exit 88');
      const env = { HOME: home, PATH: `${tools}:/usr/bin:/bin` };
      if (scenario !== 'unset XDG') env.XDG_CACHE_HOME = xdg;
      const manager = new ElectronSshManager({
        settingsFilePath: path.join(home, 'settings.json'),
        appVersion: '1.2.3',
        emit: () => undefined,
      });
      manager.runRemoteCommand = async (_parsed, _controlPath, script) =>
        execFileSync('/bin/sh', ['-c', script], { env, encoding: 'utf8', timeout: 5000 });
      manager.remoteServerRunning = async () => true;
      const parsed = { destination: 'user@example.test', args: [] };

      await manager.installOpenChamberManaged(parsed, '/unused.sock', '1.2.3', 'auto');
      expect(fs.readFileSync(path.join(home, 'install-args'), 'utf8')).toBe('add\n-g\n@openchamber/web@1.2.3\n');
      const result = await manager.ensureRemoteServer({
        id: 'ssh-paths', auth: {}, remoteOpenchamber: { mode: 'managed', installMethod: 'auto' },
      }, parsed, '/unused.sock');
      expect(result.remoteBinPath).toBe(path.join(bin, 'openchamber'));
      expect(result.remotePort).toBe(4321);
      expect(fs.readFileSync(path.join(home, 'launch-opencode'), 'utf8')).toBe(path.join(bin, 'opencode'));
      const launchPath = fs.readFileSync(path.join(home, 'launch-path'), 'utf8').split(':');
      expect(launchPath).toContain(path.join(cache, '.bun', 'bin'));
      expect(launchPath).toContain(path.join(home, '.bun', 'bin'));
    });
  }

  test('runs Windows SSH commands without ControlMaster and hides the process window', async () => {
    const calls = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
      platform: 'win32',
      spawn: (command, args, options) => {
        calls.push({ command, args, options });
        const child = createChild();
        queueMicrotask(() => {
          child.stdout.end('Linux\n');
          child.exitCode = 0;
          child.emit('close', 0);
        });
        return child;
      },
    });
    const parsed = { destination: 'user@example.test', args: [] };

    await expect(manager.runRemoteCommand(parsed, 'C:\\Temp\\unused.sock', 'uname -s')).resolves.toBe('Linux\n');

    expect(calls).toHaveLength(1);
    expect(calls[0].command).toBe('ssh');
    expect(calls[0].options.windowsHide).toBe(true);
    expect(calls[0].options.stdio[0]).toBe('ignore');
    expect(calls[0].args).toContain('ControlMaster=no');
    expect(calls[0].args).toContain('ControlPath=none');
    expect(calls[0].args).toContain('StrictHostKeyChecking=accept-new');
    expect(calls[0].args).not.toContain('ControlPath=C:\\Temp\\unused.sock');
  });

  test('creates a PowerShell-backed askpass helper on Windows', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-askpass-test-'));
    tempDirs.push(tempDir);
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(tempDir, 'settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
      platform: 'win32',
    });

    const result = await manager.writeAskpassFiles(tempDir, 1);

    expect(path.basename(result.askpassPath)).toBe('askpass-1.cmd');
    expect(result.cleanupPaths.map((filePath) => path.basename(filePath))).toEqual(['askpass-1.cmd', 'askpass-1.ps1']);
    const wrapper = await fsp.readFile(path.join(tempDir, 'askpass-1.cmd'), 'utf8');
    expect(wrapper).toContain('WindowsPowerShell');
    expect(wrapper).toContain('-File "%~dp0askpass-1.ps1"');
    expect(await fsp.readFile(path.join(tempDir, 'askpass-1.ps1'), 'utf8')).toContain('OPENCHAMBER_SSH_ASKPASS_VALUE');
  });

  const runPosixAskpass = async (prompt, extraEnv = {}, extraBins = {}) => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-askpass-test-'));
    tempDirs.push(tempDir);
    const binDir = path.join(tempDir, 'bin');
    await fsp.mkdir(binDir);
    // A fake zenity that answers with the arguments it was given.
    await fsp.writeFile(
      path.join(binDir, 'zenity'),
      '#!/bin/sh\nprintf "zenity:%s\\n" "$*"\nif [ -n "$ZENITY_PRINT_DISPLAY" ]; then printf "display=%s\\n" "${DISPLAY-<unset>}"; fi\n',
      { mode: 0o755 },
    );
    for (const [name, content] of Object.entries(extraBins)) {
      await fsp.writeFile(path.join(binDir, name), content, { mode: 0o755 });
    }
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(tempDir, 'settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
      platform: 'linux',
    });
    const { askpassPath } = await manager.writeAskpassFiles(tempDir, 1);
    return execFileSync(askpassPath, [prompt], {
      encoding: 'utf8',
      timeout: 5000,
      env: { PATH: `${binDir}:/usr/bin:/bin`, ...extraEnv },
    });
  };

  test.skipIf(process.platform !== 'linux')('answers a password prompt with the stored SSH password', async () => {
    const output = await runPosixAskpass("user@example.test's password: ", { OPENCHAMBER_SSH_ASKPASS_VALUE: 'secret-value' });
    expect(output).toBe('secret-value\n');
  });

  test.skipIf(process.platform !== 'linux')('asks for a one-time code in a dialog on Linux instead of sending the stored password', async () => {
    for (const prompt of ['Verification code: ', 'One-time password (OATH) for `user\': ', 'Passcode or option (1-3): ']) {
      const output = await runPosixAskpass(prompt, { OPENCHAMBER_SSH_ASKPASS_VALUE: 'secret-value', DISPLAY: ':0' });
      expect(output).not.toContain('secret-value');
      expect(output).toStartWith('zenity:');
      expect(output).toContain('--hide-text');
      expect(output).toContain(prompt.trim());
    }
  });

  test.skipIf(process.platform !== 'linux')('prefers the user SSH_ASKPASS program on Linux', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-askpass-user-'));
    tempDirs.push(tempDir);
    const userAskpass = path.join(tempDir, 'user-askpass');
    await fsp.writeFile(userAskpass, '#!/bin/sh\nprintf "user:%s\\n" "$1"\n', { mode: 0o755 });
    const output = await runPosixAskpass('Verification code: ', { OPENCHAMBER_SSH_ASKPASS_FALLBACK: userAskpass, DISPLAY: ':0' });
    expect(output).toBe('user:Verification code: \n');
  });

  test.skipIf(process.platform !== 'linux')('finds a user SSH_ASKPASS given by name on PATH', async () => {
    const output = await runPosixAskpass('Verification code: ', { OPENCHAMBER_SSH_ASKPASS_FALLBACK: 'user-askpass', DISPLAY: ':0' }, {
      'user-askpass': '#!/bin/sh\nprintf "user:%s\\n" "$1"\n',
    });
    expect(output).toBe('user:Verification code: \n');
  });

  test.skipIf(process.platform !== 'linux')('hides the DISPLAY placeholder from the dialog on Wayland', async () => {
    const output = await runPosixAskpass('Verification code: ', {
      DISPLAY: '1',
      WAYLAND_DISPLAY: 'wayland-0',
      ZENITY_PRINT_DISPLAY: '1',
    });
    expect(output).toStartWith('zenity:');
    expect(output).toContain('display=<unset>');
  });

  test.skipIf(process.platform !== 'linux')('opens no dialog on Linux without a graphical session', async () => {
    const output = await runPosixAskpass('Verification code: ', { DISPLAY: '1' });
    expect(output).toBe('\n');
  });

  test('keeps the real DISPLAY and passes the user SSH_ASKPASS on', () => {
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
      platform: 'linux',
    });
    const parsed = { destination: 'user@example.test', args: [] };
    manager.sshAuth.set(parsed, { askpassPath: '/tmp/oc/askpass.sh', sshPassword: null, children: new Set() });
    const previous = { DISPLAY: process.env.DISPLAY, SSH_ASKPASS: process.env.SSH_ASKPASS };
    try {
      process.env.DISPLAY = ':1';
      process.env.SSH_ASKPASS = '/usr/bin/ksshaskpass';
      const env = manager.authEnvironment(parsed);
      expect(env.DISPLAY).toBe(':1');
      expect(env.SSH_ASKPASS).toBe('/tmp/oc/askpass.sh');
      expect(env.OPENCHAMBER_SSH_ASKPASS_FALLBACK).toBe('/usr/bin/ksshaskpass');

      delete process.env.DISPLAY;
      delete process.env.SSH_ASKPASS;
      const bare = manager.authEnvironment(parsed);
      expect(bare.DISPLAY).toBe('1');
      expect(bare.OPENCHAMBER_SSH_ASKPASS_FALLBACK).toBeUndefined();
    } finally {
      for (const [key, value] of Object.entries(previous)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  test('runs each Windows port forward as an independent hidden SSH process', async () => {
    const calls = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
      platform: 'win32',
      spawn: (command, args, options) => {
        calls.push({ command, args, options });
        return createChild();
      },
    });
    const parsed = { destination: 'user@example.test', args: [] };
    manager.sshAuth.set(parsed, {
      askpassPath: 'C:\\OpenChamber\\askpass.cmd',
      sshPassword: 'secret-value',
      children: new Set(),
    });

    await manager.spawnMainForward(parsed, 'C:\\Temp\\unused.sock', '127.0.0.1', 3000, 4000);
    await manager.spawnExtraForward(parsed, 'C:\\Temp\\unused.sock', {
      id: 'dynamic-1',
      type: 'dynamic',
      localHost: '127.0.0.1',
      localPort: 5000,
    });

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.command).toBe('ssh');
      expect(call.args).toContain('ControlPath=none');
      expect(call.args).toContain('-N');
      expect(call.options.windowsHide).toBe(true);
      expect(call.options.env.SSH_ASKPASS).toBe('C:\\OpenChamber\\askpass.cmd');
      expect(call.options.env.OPENCHAMBER_SSH_ASKPASS_VALUE).toBe('secret-value');
    }
    expect(calls[0].args).toContain('-L');
    expect(calls[1].args).toContain('-D');
  });

  // The fake exits like `ssh -O forward` does: stderr first, then close.
  const createControlMasterManager = ({ code, stderr = '' }) => {
    const calls = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
      platform: 'darwin',
      spawn: (command, args, options) => {
        calls.push({ command, args, options });
        const child = createChild();
        setImmediate(() => {
          if (stderr) child.stderr.write(stderr);
          child.exitCode = code;
          child.emit('close', code);
        });
        return child;
      },
    });
    return { calls, manager };
  };

  test('hands the main forward to the ControlMaster instead of keeping an SSH client running', async () => {
    const { calls, manager } = createControlMasterManager({ code: 0 });
    const parsed = { destination: 'user@example.test', args: [] };

    const child = await manager.spawnMainForward(parsed, '/tmp/control.sock', '127.0.0.1', 3000, 4000);

    expect(child).toBeNull();
    expect(calls).toHaveLength(1);
    const { args, options } = calls[0];
    expect(args).toContain('ControlPath=/tmp/control.sock');
    expect(args).not.toContain('ControlPath=none');
    // `-N -L` through a mux opens a remote login shell and exits with its
    // status, which is how an exit 1 was mistaken for a dead tunnel (#4132).
    expect(args).not.toContain('-N');
    expect(args.slice(args.indexOf('-O'), args.indexOf('-O') + 4)).toEqual(['-O', 'forward', '-L', '127.0.0.1:3000:127.0.0.1:4000']);
    expect(options.windowsHide).toBeUndefined();
  });

  test('fails the connection with the master\'s reason when it cannot take the main forward', async () => {
    const { manager } = createControlMasterManager({
      code: 255,
      stderr: 'mux_client_forward: forwarding request failed: Port forwarding failed\nmuxclient: master forward request failed\n',
    });
    const parsed = { destination: 'user@example.test', args: [] };

    await expect(manager.spawnMainForward(parsed, '/tmp/control.sock', '127.0.0.1', 3000, 4000))
      .rejects.toThrow('muxclient: master forward request failed');
  });

  test('keeps a master-held forward while its port answers and drops it once the master is gone', async () => {
    // Every ssh call here is `-O check`, answered as a dead master.
    const { manager } = createControlMasterManager({ code: 255 });
    const statuses = [];
    manager.emit = (_event, status) => statuses.push(status);
    manager.connect = async () => undefined;
    const liveServer = http.createServer();
    const livePort = Number(new URL(await listen(liveServer)).port);
    const deadServer = http.createServer();
    const deadPort = Number(new URL(await listen(deadServer)).port);
    await new Promise((resolve) => deadServer.close(resolve));
    servers.splice(servers.indexOf(deadServer), 1);
    jest.useFakeTimers();
    for (const [id, localPort] of [['ssh-live', livePort], ['ssh-dead', deadPort]]) {
      manager.sessions.set(id, {
        instance: { id, remoteOpenchamber: { mode: 'external' } },
        parsed: { destination: 'user@example.test', args: [] },
        controlPath: '/unused.sock',
        askpassCleanupPaths: [],
        localPort,
        master: null,
        mainForward: null,
        extraForwards: [],
      });
      manager.spawnMonitor(id);
    }

    const liveTimer = manager.monitorTimers.get('ssh-live');
    jest.advanceTimersByTime(2000);
    // A healthy check ends by scheduling the next one.
    await until(() => manager.monitorTimers.get('ssh-live') !== liveTimer
      && statuses.some((status) => status.id === 'ssh-dead' && status.phase === 'degraded'), 'both monitor checks');
    for (const id of ['ssh-live', 'ssh-dead']) {
      clearTimeout(manager.monitorTimers.get(id));
    }

    expect(manager.sessions.has('ssh-live')).toBe(true);
    expect(statuses.filter((status) => status.id === 'ssh-live')).toEqual([]);
    expect(statuses.find((status) => status.id === 'ssh-dead' && status.phase === 'degraded')?.detail)
      .toBe('SSH ControlMaster is not reachable. Reconnecting');
  });

  test('stops in-flight commands and forwards when disconnecting Windows SSH', async () => {
    const killedChildren = [];
    const spawnedChildren = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
      platform: 'win32',
      spawn: () => {
        const child = createChild();
        child.kill = () => {
          killedChildren.push(child);
          child.exitCode = 1;
          child.emit('close', 1);
          return true;
        };
        spawnedChildren.push(child);
        return child;
      },
    });
    const parsed = { destination: 'user@example.test', args: [] };
    const mainForward = createChild();
    const extraForward = createChild();
    for (const child of [mainForward, extraForward]) {
      child.kill = () => {
        killedChildren.push(child);
        child.exitCode = 0;
        return true;
      };
    }
    manager.sshAuth.set(parsed, {
      askpassPath: 'C:\\OpenChamber\\askpass.cmd',
      sshPassword: null,
      children: new Set(),
    });
    manager.sessions.set('ssh-1', {
      instance: { remoteOpenchamber: { mode: 'external', keepRunning: true } },
      parsed,
      controlPath: 'C:\\Temp\\unused.sock',
      askpassCleanupPaths: [],
      startedByUs: false,
      remotePort: null,
      master: null,
      mainForward,
      extraForwards: [{ id: 'dynamic-1', child: extraForward }],
    });

    let commandError = null;
    const command = manager.runRemoteCommand(parsed, 'C:\\Temp\\unused.sock', 'uname -s').catch((error) => {
      commandError = error;
    });
    await manager.disconnectInternal('ssh-1', false);

    await command;
    expect(commandError?.message).toBe('Remote command failed');
    expect(spawnedChildren).toHaveLength(1);
    expect(new Set(killedChildren)).toEqual(new Set([spawnedChildren[0], mainForward, extraForward]));
    expect(manager.sessions.has('ssh-1')).toBe(false);
  });

  // Runs connect() through the real connectBlocking with a fake ssh process. fixture.cancel()
  // disconnects the attempt. The attempt waits for release() after the `hold` step returns,
  // and `cancelAt` disconnects it the moment it publishes that phase. `hold: 'health'` keeps the
  // forwarded server from answering the health check, and a `password` makes the attempt log in
  // to that server afterwards. A `managed` host has no OpenChamber yet and runs the real
  // ensureRemoteServer.
  const createConnectFixture = ({ hold = 'ensureRemoteServer', cancelAt = null, portForwards = [], managed = false, password = null } = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-connect-'));
    tempDirs.push(dir);
    const instance = {
      id: 'ssh-1',
      sshCommand: 'ssh fixture.invalid',
      portForwards,
      remoteOpenchamber: managed ? { mode: 'managed' } : { mode: 'external', preferredPort: 4321 },
    };
    if (password) instance.auth = { openchamberPassword: { enabled: true, value: password } };
    const phases = [];
    const requests = [];
    const counts = { entered: 0, spawned: 0, killed: 0, persisted: 0, portWrites: 0 };
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const fixture = { instance, phases, requests, counts, release, cancelledAt: null, disconnecting: null };
    // Phases published after this point belong to the cancelled attempt.
    fixture.cancel = () => {
      fixture.cancelledAt = phases.length;
      fixture.disconnecting = fixture.manager.disconnect(instance.id);
      return fixture.disconnecting;
    };
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(dir, 'settings.json'),
      store: {
        readInstances: () => [instance],
        updateHostRuntime: async () => { counts.persisted += 1; },
        persistLocalPort: async () => { counts.portWrites += 1; },
      },
      appVersion: '0.0.0-test',
      platform: 'win32',
      emit: (_event, status) => {
        phases.push(status.phase);
        if (status.phase === cancelAt) fixture.cancel();
      },
      spawn: (_command, args) => {
        counts.spawned += 1;
        // Only the main forward listens, so an extra forward never binds a port.
        if (counts.spawned === 1) {
          const server = http.createServer(async (req, res) => {
            requests.push(`${req.method} ${req.url}`);
            if (hold === 'health') {
              counts.entered += 1;
              await gate;
            }
            res.end('ok');
          });
          servers.push(server);
          server.listen(Number(args[args.indexOf('-L') + 1].split(':')[1]), '127.0.0.1');
        }
        const child = createChild();
        // A killed ssh reports its signal and keeps exitCode null, as a real child does.
        child.kill = () => {
          counts.killed += 1;
          child.signalCode = 'SIGTERM';
          return true;
        };
        return child;
      },
    });
    manager.dumpSshConfig = async () => undefined;
    manager.controlPathForInstance = () => path.join(dir, 'control.sock');
    manager.runRemoteCommand = async () => 'Linux';
    if (managed) {
      manager.remoteOpenChamberCandidates = async () => [];
      manager.installOpenChamberManaged = async () => undefined;
    } else {
      // Announces itself like the real external mode, so a call after the cancel shows in the phases.
      manager.ensureRemoteServer = async () => {
        manager.setStatus(instance.id, 'server_detecting', 'Detecting remote OpenChamber server');
        return { remotePort: 4321, startedByUs: false, ownsRemoteServer: false };
      };
    }
    if (hold && hold !== 'health') {
      const step = manager[hold].bind(manager);
      manager[hold] = async (...args) => {
        const result = await step(...args);
        counts.entered += 1;
        await gate;
        return result;
      };
    }
    fixture.manager = manager;
    connectFixtures.push({ manager, release });
    return fixture;
  };

  // Every await in connectBlocking whose continuation publishes, spawns or persists is a cancel point.
  const cancelPoints = [
    { when: 'while the SSH config is read', options: { hold: 'dumpSshConfig' } },
    { when: 'while the askpass files are written', options: { hold: 'writeAskpassFiles' } },
    { when: 'as the connectivity check starts', options: { hold: null, cancelAt: 'master_connecting' } },
    { when: 'while the remote platform is probed', options: { hold: 'runRemoteCommand' } },
    { when: 'while the remote installation is checked', options: { hold: 'remoteOpenChamberCandidates', managed: true } },
    { when: 'while the remote server is prepared', options: { hold: 'ensureRemoteServer' } },
    { when: 'as the port forwards are set up', options: { hold: null, cancelAt: 'forwarding' } },
    {
      when: 'as the tunnel starts',
      options: { hold: 'spawnMainForward', portForwards: [{ id: 'extra', type: 'remote', localPort: 4400, remotePort: 4401 }] },
      spawned: 1,
    },
    { when: 'while the tunnel health is checked', options: { hold: 'health', password: 'ui-password' }, spawned: 1 },
    { when: 'while the client token is issued', options: { hold: 'issueClientToken' }, spawned: 1 },
    { when: 'once the tunnel is up', options: { hold: 'updateHostRuntime' }, spawned: 1, persisted: 1 },
  ];
  for (const { when, options, spawned = 0, persisted = 0 } of cancelPoints) {
    test(`a disconnect ${when} cancels the connection attempt`, async () => {
      const fixture = createConnectFixture(options);
      const { manager, instance, phases, counts } = fixture;
      const attempt = manager.connect(instance.id);
      if (options.hold) {
        await until(() => counts.entered === 1, 'the attempt to reach its hold');
        await fixture.cancel();
        fixture.release();
      }

      await expect(attempt).rejects.toThrow('SSH connection cancelled');
      await fixture.disconnecting;
      expect(phases.slice(fixture.cancelledAt)).toEqual(['idle']);
      expect(manager.sessions.has(instance.id)).toBe(false);
      expect(fs.readdirSync(manager.ensureSessionDir(instance.id))).toEqual([]);
      expect({ spawned: counts.spawned, killed: counts.killed, persisted: counts.persisted, portWrites: counts.portWrites }).toEqual({ spawned, killed: spawned, persisted, portWrites: 0 });
      expect(fixture.requests).not.toContain('POST /auth/session');
    });
  }

  // An attempt has no session until its askpass files are written, so shutting down before then finds it only in the registry.
  for (const { when, hold } of [
    { when: 'the remote server is prepared', hold: 'ensureRemoteServer' },
    { when: 'the SSH config is read', hold: 'dumpSshConfig' },
  ]) {
    test(`shutting down while ${when} cancels the connection attempt`, async () => {
      const { manager, instance, phases, counts, release } = createConnectFixture({ hold });
      const attempt = manager.connect(instance.id);
      await until(() => counts.entered === 1, 'the attempt to reach its hold');

      await manager.shutdownAll();
      release();

      await expect(attempt).rejects.toThrow('SSH connection cancelled');
      expect(phases).not.toContain('ready');
      expect(counts.spawned).toBe(0);
    });
  }

  test('connecting while an attempt runs waits for that attempt', async () => {
    const { manager, instance, counts, release } = createConnectFixture();
    const first = manager.connect(instance.id);
    await until(() => counts.entered === 1, 'the attempt to reach its hold');

    let joinedSettled = false;
    const joined = manager.connect(instance.id).then(() => { joinedSettled = true; });
    await nextTurn();
    expect(joinedSettled).toBe(false);

    release();
    await Promise.all([first, joined]);
    expect(counts.entered).toBe(1);
  });

  test('connecting right after a cancelled attempt runs a new attempt', async () => {
    const { manager, instance, phases, counts, release } = createConnectFixture();
    const first = manager.connect(instance.id);
    await until(() => counts.entered === 1, 'the first attempt');
    await manager.disconnect(instance.id);
    const second = manager.connect(instance.id);
    await until(() => counts.entered === 2, 'the second attempt');
    release();

    await expect(first).rejects.toThrow('SSH connection cancelled');
    // The cancelled attempt has settled while the second is still connecting.
    const third = manager.connect(instance.id);
    await Promise.all([second, third]);
    expect(counts.entered).toBe(2);
    expect(phases.at(-1)).toBe('ready');
    expect(phases).not.toContain('error');
    expect(manager.sessions.has(instance.id)).toBe(true);
  });

  test('a cancelled attempt that finishes writing its askpass files leaves those of the next attempt alone', async () => {
    const { manager, instance, phases } = createConnectFixture({ hold: null });
    const write = manager.writeAskpassFiles.bind(manager);
    let finishFirstWrite;
    const gate = new Promise((resolve) => { finishFirstWrite = resolve; });
    let writes = 0;
    manager.writeAskpassFiles = async (...args) => {
      writes += 1;
      if (writes === 1) await gate;
      return write(...args);
    };
    const first = manager.connect(instance.id);
    await until(() => writes === 1, 'the first attempt to write its askpass files');
    await manager.disconnect(instance.id);
    const second = manager.connect(instance.id);
    await until(() => manager.sessions.has(instance.id), 'the second attempt to register its session');
    finishFirstWrite();

    await expect(first).rejects.toThrow('SSH connection cancelled');
    const { askpassCleanupPaths } = manager.sessions.get(instance.id);
    expect(askpassCleanupPaths.map((file) => fs.existsSync(file))).toEqual([true, true]);
    expect(fs.readdirSync(manager.ensureSessionDir(instance.id))).toHaveLength(2);
    await second;
    expect(phases.at(-1)).toBe('ready');
  });

  test('tearing down a cancelled attempt leaves the socket and status of the next attempt alone', async () => {
    const { manager, instance, phases, counts, release } = createConnectFixture();
    delete manager.controlPathForInstance;
    let finishTeardown;
    const gate = new Promise((resolve) => { finishTeardown = resolve; });
    manager.stopControlMasterBestEffort = () => gate;
    const first = manager.connect(instance.id);
    await until(() => counts.entered === 1, 'the first attempt');
    const disconnecting = manager.disconnect(instance.id);
    const second = manager.connect(instance.id);
    await until(() => counts.entered === 2, 'the second attempt');
    const { controlPath } = manager.sessions.get(instance.id);
    fs.writeFileSync(controlPath, '');
    release();
    await expect(first).rejects.toThrow('SSH connection cancelled');
    await second;

    finishTeardown();
    await disconnecting;
    expect(fs.existsSync(controlPath)).toBe(true);
    expect(phases.at(-1)).toBe('ready');
  });

  // connect() over a host that still has a session first tears that session down, which takes a moment.
  const connectOverStandingSession = () => {
    const fixture = createConnectFixture({ hold: null });
    const { manager, instance } = fixture;
    manager.sessions.set(instance.id, {
      instance,
      parsed: { destination: 'fixture.invalid', args: [] },
      controlPath: manager.controlPathForInstance(instance.id),
      askpassCleanupPaths: [],
      mainForward: null,
      extraForwards: [],
    });
    let finishTeardown;
    const gate = new Promise((resolve) => { finishTeardown = resolve; });
    fixture.tearingDown = false;
    manager.stopControlMasterBestEffort = async () => {
      fixture.tearingDown = true;
      await gate;
    };
    fixture.configReads = 0;
    manager.dumpSshConfig = async () => { fixture.configReads += 1; };
    fixture.finishTeardown = finishTeardown;
    fixture.attempt = manager.connect(instance.id);
    return fixture;
  };

  test('a disconnect while the previous session is torn down cancels the connection attempt', async () => {
    const fixture = connectOverStandingSession();
    const { manager, instance, phases, counts, attempt } = fixture;
    await until(() => fixture.tearingDown, 'the previous session to be torn down');

    await manager.disconnect(instance.id);
    fixture.finishTeardown();

    await expect(attempt).rejects.toThrow('SSH connection cancelled');
    expect(phases).toEqual(['idle']);
    expect(counts.spawned).toBe(0);
    expect(fixture.configReads).toBe(0);
  });

  test('connecting while the previous session is torn down joins the running attempt', async () => {
    const fixture = connectOverStandingSession();
    const { manager, instance, attempt } = fixture;
    await until(() => fixture.tearingDown, 'the previous session to be torn down');

    const joined = manager.connect(instance.id);
    fixture.finishTeardown();

    await Promise.all([attempt, joined]);
    expect(fixture.configReads).toBe(1);
    expect(manager.sessions.has(instance.id)).toBe(true);
  });

  // The ControlMaster path (every platform but Windows) polls twice: `ssh -O check` until the master is
  // ready, then the forwarded server's /health, with a sleep between polls. The fake clock stays frozen
  // here, so only a cancel can end a sleep. With `ready` the master answers its checks and nothing
  // listens on the forwarded port, so the attempt ends up in the health poll.
  // A `masterGate` keeps the spawned master from being handed to the attempt until it resolves.
  const startPollingConnect = async ({ ready = false, masterGate = null } = {}) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-master-'));
    tempDirs.push(dir);
    const instance = {
      id: 'ssh-1',
      sshCommand: 'ssh fixture.invalid',
      portForwards: [],
      remoteOpenchamber: { mode: 'external', preferredPort: 4321 },
    };
    const phases = [];
    const calls = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(dir, 'settings.json'),
      store: {
        readInstances: () => [instance],
        updateHostRuntime: async () => undefined,
        persistLocalPort: async () => undefined,
      },
      appVersion: '0.0.0-test',
      platform: 'linux',
      emit: (_event, status) => { phases.push(status.phase); },
      spawn: (_command, args) => {
        const operation = args.includes('-O') ? args[args.indexOf('-O') + 1] : 'master';
        calls.push(operation);
        const child = createChild();
        child.kill = () => {
          child.signalCode = 'SIGTERM';
          return true;
        };
        // The master stays up; every `ssh -O` answers at once, and a check says not ready unless `ready`.
        if (operation !== 'master') Promise.resolve().then(() => child.emit('close', operation === 'check' && !ready ? 255 : 0));
        return child;
      },
    });
    manager.dumpSshConfig = async () => undefined;
    manager.controlPathForInstance = () => path.join(dir, 'control.sock');
    if (ready) {
      manager.runRemoteCommand = async () => 'Linux';
      manager.ensureRemoteServer = async () => ({ remotePort: 4321, startedByUs: false, ownsRemoteServer: false });
    }
    if (masterGate) {
      const spawnMaster = manager.spawnMasterProcess.bind(manager);
      manager.spawnMasterProcess = async (...args) => {
        const master = await spawnMaster(...args);
        await masterGate;
        return master;
      };
    }
    connectFixtures.push({ manager, release: () => undefined });
    jest.useFakeTimers();

    const fixture = { manager, instance, phases, calls, attemptError: null };
    fixture.attempt = manager.connect(instance.id).catch((error) => {
      fixture.attemptError = error;
    });
    const reached = masterGate ? 'master' : ready ? 'forward' : 'check';
    await until(() => calls.includes(reached), `the ${reached} call`);
    return fixture;
  };

  test('a disconnect while the ControlMaster is spawned starts no readiness check', async () => {
    let handOver;
    const fixture = await startPollingConnect({ masterGate: new Promise((resolve) => { handOver = resolve; }) });
    await fixture.manager.disconnect(fixture.instance.id);
    handOver();
    await fixture.attempt;

    expect(fixture.attemptError?.name).toBe('SshConnectCancelled');
    expect(fixture.calls).toEqual(['master', 'exit']);
  });

  test('a disconnect while the ControlMaster starts cancels the connection attempt', async () => {
    const fixture = await startPollingConnect();
    const { manager, instance, phases, calls } = fixture;
    const cancelledAt = phases.length;
    const disconnecting = manager.disconnect(instance.id);
    jest.advanceTimersByTime(250);
    await nextTurn();

    expect(calls).toEqual(['master', 'check', 'exit']);
    await fixture.attempt;
    await disconnecting;
    expect(fixture.attemptError?.message).toBe('SSH connection cancelled');
    expect(fixture.attemptError?.name).toBe('SshConnectCancelled');
    expect(phases.slice(cancelledAt)).toEqual(['idle']);
    expect(manager.sessions.has(instance.id)).toBe(false);
  });

  test('a disconnect during the wait between ControlMaster checks ends the connect at once', async () => {
    const fixture = await startPollingConnect();
    const disconnecting = fixture.manager.disconnect(fixture.instance.id);
    await settle();

    expect(fixture.attemptError?.name).toBe('SshConnectCancelled');
    await disconnecting;
    expect(fixture.calls).toEqual(['master', 'check', 'exit']);
  });

  test('a disconnect during the wait between tunnel health checks ends the connect at once', async () => {
    const fixture = await startPollingConnect({ ready: true });
    const cancelledAt = fixture.phases.length;
    const disconnecting = fixture.manager.disconnect(fixture.instance.id);
    await settle();

    expect(fixture.attemptError?.name).toBe('SshConnectCancelled');
    await disconnecting;
    expect(fixture.calls).toEqual(['master', 'check', 'forward', 'exit']);
    expect(fixture.phases.slice(cancelledAt)).toEqual(['idle']);
  });

  // A session whose tunnel is gone, watched by a monitor that checks it 2 s from now. A detached
  // tunnel has no ssh child to inspect, so the monitor probes its local port and its ControlMaster.
  const watchDroppedTunnel = async ({ manager, instance }, { detached = false } = {}) => {
    let localPort;
    if (detached) {
      const server = http.createServer();
      localPort = Number(new URL(await listen(server)).port);
      await new Promise((resolve) => server.close(resolve));
      servers.splice(servers.indexOf(server), 1);
    }
    const dead = createChild();
    dead.exitCode = 1;
    manager.sessions.set(instance.id, {
      instance,
      parsed: { destination: 'fixture.invalid', args: [] },
      controlPath: manager.controlPathForInstance(instance.id),
      askpassCleanupPaths: [],
      localPort,
      mainForward: detached ? null : dead,
      extraForwards: [],
    });
    jest.useFakeTimers();
    manager.spawnMonitor(instance.id);
  };

  // The tunnel died and the monitor is backing off before it reconnects.
  const startReconnectBackoff = async () => {
    const fixture = createConnectFixture();
    await watchDroppedTunnel(fixture);
    jest.advanceTimersByTime(2000);
    await until(() => fixture.phases.includes('degraded'), 'the monitor to back off');
    return fixture;
  };

  // The remote server exits while the ssh process that holds the tunnel lives on: ssh still accepts
  // each local connection and closes it without an answer.
  const watchServerBehindTunnel = async ({ manager, instance, phases }, { managed = true, updating = () => false } = {}) => {
    let serverRuns = true;
    let checks = 0;
    const tunnel = http.createServer((_req, res) => res.end('ok'));
    tunnel.on('connection', (socket) => {
      checks += 1;
      if (!serverRuns) socket.end();
    });
    const localPort = Number(new URL(await listen(tunnel)).port);
    manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
      if (script.startsWith('uname')) return 'Linux';
      return updating() ? 'updating\n' : '';
    };
    const session = {
      instance: { ...instance, remoteOpenchamber: { mode: managed ? 'managed' : 'external', keepRunning: true } },
      parsed: { destination: 'fixture.invalid', args: [] },
      controlPath: manager.controlPathForInstance(instance.id),
      askpassCleanupPaths: [],
      localPort,
      mainForward: createChild(),
      extraForwards: [],
    };
    manager.sessions.set(instance.id, session);
    jest.useFakeTimers();
    manager.spawnMonitor(instance.id);
    const pass = async (ms) => {
      for (let elapsed = 0; elapsed < ms && !phases.includes('degraded'); elapsed += 10_000) {
        const before = checks;
        const timer = manager.monitorTimers.get(instance.id);
        jest.advanceTimersByTime(10_000);
        await until(() => phases.includes('degraded') || (checks > before && manager.monitorTimers.get(instance.id) !== timer), 'the monitor to check the server');
      }
    };
    return { pass, setServerRuns: (value) => { serverRuns = value; } };
  };

  test('a managed server that exits behind a live tunnel is reconnected', async () => {
    const fixture = createConnectFixture();
    const { pass, setServerRuns } = await watchServerBehindTunnel(fixture);
    await pass(60_000);
    expect(fixture.phases).toEqual([]);

    setServerRuns(false);
    await pass(20_000);
    expect(fixture.phases).toEqual([]);
    await pass(60_000);
    expect(fixture.phases).toEqual(['degraded']);

    jest.advanceTimersByTime(1800);
    await until(() => fixture.counts.entered === 1, 'the reconnect to prepare the remote server');
  });

  test('a server that comes back by itself keeps its tunnel', async () => {
    const fixture = createConnectFixture();
    const { pass, setServerRuns } = await watchServerBehindTunnel(fixture);
    for (let restart = 0; restart < 3; restart += 1) {
      setServerRuns(false);
      await pass(20_000);
      setServerRuns(true);
      await pass(10_000);
    }
    expect(fixture.phases).toEqual([]);
  });

  test('a server down for its own update is left alone until the update is over', async () => {
    const fixture = createConnectFixture();
    let updating = true;
    const { pass, setServerRuns } = await watchServerBehindTunnel(fixture, { updating: () => updating });
    setServerRuns(false);
    await pass(300_000);
    expect(fixture.phases).toEqual([]);

    updating = false;
    await pass(10_000);
    await until(() => fixture.phases.includes('degraded'), 'the monitor to reconnect after the update');
  });

  test('an external server that exits keeps its tunnel for when it returns', async () => {
    const fixture = createConnectFixture();
    const { manager, instance, phases } = fixture;
    const { setServerRuns } = await watchServerBehindTunnel(fixture, { managed: false });
    setServerRuns(false);
    for (let tick = 0; tick < 10; tick += 1) {
      const timer = manager.monitorTimers.get(instance.id);
      jest.advanceTimersByTime(10_000);
      await until(() => manager.monitorTimers.get(instance.id) !== timer, 'the next monitor check');
    }
    expect(phases).toEqual([]);
  });

  test('a disconnect while the monitor waits to reconnect stops the reconnect', async () => {
    const { manager, instance, phases, counts } = await startReconnectBackoff();

    await manager.disconnect(instance.id);
    jest.advanceTimersByTime(30_000);
    await settle();

    expect(counts.entered).toBe(0);
    expect(phases.at(-1)).toBe('idle');
  });

  test('a disconnect during the monitor\'s reconnect attempt leaves the host idle', async () => {
    const { manager, instance, phases, counts, release } = await startReconnectBackoff();
    jest.advanceTimersByTime(1800);
    await until(() => counts.entered === 1, 'the reconnect attempt');

    await manager.disconnect(instance.id);
    release();
    await settle();

    expect(phases.at(-1)).toBe('idle');
    expect(phases).not.toContain('error');
    expect(counts.spawned).toBe(0);
  });

  test('a disconnect while a failed reconnect is torn down leaves the host idle', async () => {
    const { manager, instance, phases } = await startReconnectBackoff();
    manager.ensureRemoteServer = async () => { throw new Error('remote server is gone'); };
    let tearingDown = false;
    let finishTeardown;
    const gate = new Promise((resolve) => { finishTeardown = resolve; });
    manager.stopControlMasterBestEffort = async () => {
      tearingDown = true;
      await gate;
    };
    jest.advanceTimersByTime(1800);
    await until(() => tearingDown, 'the failed reconnect to be torn down');
    expect(phases.at(-1)).toBe('error');

    await manager.disconnect(instance.id);
    finishTeardown();
    await settle();

    expect(phases.at(-1)).toBe('idle');
  });

  // Each step the monitor takes between noticing a dead tunnel and backing off suspends on a remote or
  // local check, and a disconnect that lands there must still end the reconnect.
  const monitorSteps = [
    { when: 'probes a detached tunnel', method: 'isControlMasterAlive', detached: true },
    { when: 'tears down a dropped tunnel', method: 'stopControlMasterBestEffort', detached: false },
  ];
  const interruptions = [
    ['a disconnect', (manager, id) => manager.disconnect(id)],
    ['shutting down', (manager) => manager.shutdownAll()],
  ];
  for (const { when, method, detached } of monitorSteps) {
    for (const [interruption, interrupt] of interruptions) {
      test(`${interruption} while the monitor ${when} stops the reconnect`, async () => {
        const fixture = createConnectFixture();
        const { manager, instance, phases, counts } = fixture;
        let held = false;
        let resume;
        const gate = new Promise((resolve) => { resume = resolve; });
        manager[method] = async () => {
          held = true;
          await gate;
          return false;
        };
        await watchDroppedTunnel(fixture, { detached });
        jest.advanceTimersByTime(2000);
        await until(() => held, `the monitor to ${when}`);

        await interrupt(manager, instance.id);
        resume();
        await settle();
        jest.advanceTimersByTime(30_000);
        await settle();

        expect(counts.entered).toBe(0);
        expect(phases.filter((phase) => phase !== 'idle')).toEqual([]);
      });
    }
  }

  // Shutting down tears the hosts down one after another, and a teardown can take as long as a remote
  // command. ssh-1 is backing off before it reconnects when ssh-2, torn down first, holds the shutdown.
  test('shutting down stops a reconnect whose backoff ends while another host is torn down', async () => {
    const { manager, instance, phases, counts, release } = await startReconnectBackoff();
    let tearingDown = false;
    let finishTeardown;
    const teardown = new Promise((resolve) => { finishTeardown = resolve; });
    manager.stopControlMasterBestEffort = async () => {
      tearingDown = true;
      await teardown;
    };
    manager.sessions.set('ssh-2', {
      instance: { ...instance, id: 'ssh-2' },
      parsed: { destination: 'other.invalid', args: [] },
      controlPath: manager.controlPathForInstance('ssh-2'),
      askpassCleanupPaths: [],
      mainForward: null,
      extraForwards: [],
    });

    const shutdown = manager.shutdownAll();
    await until(() => tearingDown, 'shutdown to tear the other host down');
    jest.advanceTimersByTime(1800);
    await until(() => counts.entered === 1, 'the reconnect attempt');
    finishTeardown();
    await shutdown;
    release();
    await settle();
    jest.advanceTimersByTime(30_000);
    await settle();

    expect(counts.spawned).toBe(0);
    expect(phases).not.toContain('ready');
    expect(phases).not.toContain('error');
    expect(manager.sessions.size).toBe(0);
    expect(manager.monitorTimers.size).toBe(0);
  });

  test('reports bounded, sanitized, and redacted SSH master stderr when startup fails', async () => {
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
      spawn: () => {
        const child = createChild();
        queueMicrotask(() => {
          child.exitCode = 1;
          child.emit('close', 1);
        });
        return child;
      },
    });
    const parsed = { destination: 'user@example.test', args: [] };
    const master = createChild();
    manager.sshAuth.set(parsed, {
      askpassPath: '/tmp/askpass.sh',
      sshPassword: 'secret-value',
      children: new Set(),
    });
    manager.trackSshProcess(master, parsed);
    master.stderr.write(`muxclient socket failed: secret-value\u0007${'x'.repeat(3000)}`);
    master.exitCode = 255;

    try {
      await manager.waitForMasterReady(parsed, '/tmp/control.sock', 1, master);
      throw new Error('Expected SSH master startup to fail');
    } catch (error) {
      expect(error.message).toStartWith('muxclient socket failed: [redacted]');
      expect(error.message).not.toContain('secret-value');
      expect(error.message).not.toContain('\u0007');
      expect(error.message.length).toBeLessThanOrEqual(2000);
    }
  });

  test('identifies only a ready SSH forward as a remote API', () => {
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '0.0.0-test',
      emit: () => undefined,
    });
    const forwarded = 'http://127.0.0.1:54000';
    manager.setStatus('ssh-1', 'ready', null, forwarded, 54000);

    expect(manager.isForwardedApiUrl(forwarded, 'ssh-1')).toBe(true);
    expect(manager.isForwardedApiUrl(forwarded)).toBe(true);
    expect(manager.isForwardedApiUrl(forwarded, 'other-host')).toBe(false);
    expect(manager.isForwardedApiUrl('http://127.0.0.1:3901')).toBe(false);
    manager.setStatus('ssh-1', 'degraded');
    expect(manager.isForwardedApiUrl(forwarded)).toBe(false);
  });

  test('stores a client token for forwarded OpenChamber hosts when UI password is configured', async () => {
    let loginPayload = null;
    const server = http.createServer(async (req, res) => {
      if (req.method === 'POST' && req.url === '/auth/session') {
        loginPayload = JSON.parse(await readBody(req));
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ authenticated: true, clientToken: 'ssh-client-token', serverId: 'box' }));
        return;
      }
      res.writeHead(404).end();
    });
    const localUrl = await listen(server);
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-manager-test-'));
    tempDirs.push(tempDir);
    const settingsFilePath = path.join(tempDir, 'settings.json');
    const manager = new ElectronSshManager({
      settingsFilePath,
      appVersion: '0.0.0-test',
      emit: () => undefined,
    });

    const { token, serverId } = await manager.issueClientToken(localUrl, 'ui-secret');
    expect(serverId).toBe('box');
    await manager.updateHostRuntime('ssh-1', 'SSH Host', localUrl, token);

    expect(fs.existsSync(settingsFilePath)).toBe(false);
    expect(loginPayload).toMatchObject({
      password: 'ui-secret',
      trustDevice: true,
      issueClientToken: true,
    });
    expect(readDesktopWindowsSync(path.join(tempDir, 'nodes')).hosts).toMatchObject([{ id: 'ssh-1', label: 'SSH Host', url: localUrl, apiUrl: localUrl, clientToken: 'ssh-client-token' }]);
  });
  test('leaves a settings file it cannot read as it was', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-manager-test-'));
    tempDirs.push(tempDir);
    const settingsFilePath = path.join(tempDir, 'settings.json');
    const unreadable = '{"projects":[{"id":"a","path":"/work/a"}],';
    fs.writeFileSync(settingsFilePath, unreadable);
    const manager = new ElectronSshManager({ settingsFilePath, appVersion: '0.0.0-test', emit: () => undefined });

    await manager.setInstances({ instances: [] });
    expect(fs.readFileSync(settingsFilePath, 'utf8')).toBe(unreadable);
  }, 15_000);
  test.skipIf(process.platform === 'win32')('finds the newest nvm npm that the SSH login shell does not have on PATH', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-nvm-'));
    const executable = (file, script) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    };
    // Numeric order, not text order: v9 sorts after v24 as text.
    for (const version of ['v9.11.2', 'v24.18.0']) {
      const bin = path.join(home, '.nvm', 'versions', 'node', version, 'bin');
      executable(path.join(bin, 'node'), 'exit 0');
      executable(path.join(bin, 'npm'), `printf '%s' "$PATH" > "$HOME/npm-path"; printf '${version}' > "$HOME/npm-version"`);
    }
    const env = { HOME: home, PATH: '/usr/bin:/bin' };
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(home, 'settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    manager.runRemoteCommand = async (_parsed, _controlPath, script) =>
      execFileSync('/bin/sh', ['-c', script], { env, encoding: 'utf8', timeout: 5000 });

    try {
      await manager.installOpenChamberManaged({ destination: 'user@example.test', args: [] }, '/unused.sock', '1.2.3', 'auto');
      expect(fs.readFileSync(path.join(home, 'npm-version'), 'utf8')).toBe('v24.18.0');
      expect(fs.readFileSync(path.join(home, 'npm-path'), 'utf8').split(':')[0])
        .toBe(path.join(home, '.nvm', 'versions', 'node', 'v24.18.0', 'bin'));
    } finally {
      fs.rmSync(home, { recursive: true, force: true });
    }
  });

  test.skipIf(process.platform === 'win32')('starts the managed server with an nvm-installed opencode that the SSH login shell does not have on PATH', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-nvm-opencode-'));
    tempDirs.push(home);
    const executable = (file, script) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    };
    // opencode only under nvm's node, and no nvm entry on PATH: exactly what a
    // non-interactive SSH login shell sees after `npm install -g` with nvm.
    const nvmBin = path.join(home, '.nvm', 'versions', 'node', 'v24.18.0', 'bin');
    executable(path.join(nvmBin, 'opencode'), 'exit 0');
    executable(path.join(home, '.openchamber', 'npm-global', 'bin', 'openchamber'), `
if [ "$1" = "--version" ]; then printf '1.2.3\\n'; exit 0; fi
printf '%s' "$OPENCODE_BINARY" > "$HOME/launch-opencode"
printf '4321\\n'`);
    const env = { HOME: home, PATH: '/usr/bin:/bin' };
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(home, 'settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    manager.runRemoteCommand = async (_parsed, _controlPath, script) =>
      execFileSync('/bin/sh', ['-c', script], { env, encoding: 'utf8', timeout: 5000 });
    manager.remoteServerRunning = async () => true;

    const result = await manager.ensureRemoteServer(
      { id: 'ssh-nvm-opencode', auth: {}, remoteOpenchamber: { mode: 'managed' } },
      { destination: 'user@example.test', args: [] },
      '/unused.sock',
    );

    expect(result.remotePort).toBe(4321);
    expect(fs.readFileSync(path.join(home, 'launch-opencode'), 'utf8')).toBe(path.join(nvmBin, 'opencode'));
  });

  test('installs OpenChamber into a home-owned npm prefix instead of the root-owned global one', async () => {
    const commands = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    manager.resolveRemoteTool = async (_parsed, _controlPath, name) => (name === 'npm' ? '/usr/bin/npm' : null);
    manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
      commands.push(script);
      return '';
    };

    await manager.installOpenChamberManaged({ destination: 'user@example.test', args: [] }, '/tmp/control.sock', '1.2.3', 'auto');

    expect(commands).toHaveLength(1);
    expect(commands[0]).toContain('--prefix "$HOME/.openchamber/npm-global"');
    expect(commands[0]).not.toMatch(/npm install -g @openchamber/);
  });

  test('lists every remote OpenChamber binary with its reported version', async () => {
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    manager.runRemoteCommand = async () => [
      '/home/pi/.openchamber/npm-global/bin/openchamber\t1.2.3',
      '/usr/bin/openchamber\t0.9.0',
      '/opt/canary/bin/openchamber\t1.2.4-canary.20261030.7',
      '',
    ].join('\n');

    const candidates = await manager.remoteOpenChamberCandidates({ destination: 'user@example.test', args: [] }, '/tmp/control.sock');

    expect(candidates).toEqual([
      { binPath: '/home/pi/.openchamber/npm-global/bin/openchamber', version: '1.2.3' },
      { binPath: '/usr/bin/openchamber', version: '0.9.0' },
      { binPath: '/opt/canary/bin/openchamber', version: '1.2.4-canary.20261030.7' },
    ]);
  });

  test('starts the resolved OpenChamber binary rather than whatever PATH exposes', async () => {
    let started = '';
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    manager.resolveRemoteTool = async () => '/home/pi/.opencode/bin/opencode';
    manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
      started = script;
      return '4321\n';
    };

    const instance = { id: 'ssh-1', auth: {}, remoteOpenchamber: { mode: 'managed' } };
    const port = await manager.startRemoteServerManaged(
      { destination: 'user@example.test', args: [] },
      '/tmp/control.sock',
      instance,
      4321,
      '/home/pi/.openchamber/npm-global/bin/openchamber',
    );

    expect(port).toBe(4321);
    expect(started).toContain("'/home/pi/.openchamber/npm-global/bin/openchamber' serve");
    expect(started).toContain("OPENCODE_BINARY='/home/pi/.opencode/bin/opencode'");
    expect(started).toContain('$HOME/.opencode/bin:');
  });

  test('refuses to start when the remote machine has no opencode CLI', async () => {
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    manager.resolveRemoteTool = async () => null;
    manager.runRemoteCommand = async () => {
      throw new Error('should not start the server without a CLI');
    };

    await expect(manager.startRemoteServerManaged(
      { destination: 'user@example.test', args: [] },
      '/tmp/control.sock',
      { id: 'ssh-1', auth: {}, remoteOpenchamber: { mode: 'managed' } },
      4321,
      '/home/pi/.bun/bin/openchamber',
    )).rejects.toThrow(/opencode CLI is not installed/);
  });

  test('starts a remote OpenChamber with a bundled OpenCode server without requiring opencode CLI', async () => {
    let started = '';
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '2.8.0',
      emit: () => undefined,
    });
    manager.resolveRemoteTool = async () => {
      throw new Error('should not look up opencode CLI when remote package bundles OpenCode');
    };
    manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
      if (script.includes('opencode-server')) return 'bundled\n';
      started = script;
      return '4321\n';
    };

    const port = await manager.startRemoteServerManaged(
      { destination: 'user@example.test', args: [] },
      '/tmp/control.sock',
      { id: 'ssh-1', auth: {}, remoteOpenchamber: { mode: 'managed' } },
      4321,
      '/home/pi/.bun/bin/openchamber',
    );

    expect(port).toBe(4321);
    expect(started).toContain("'/home/pi/.bun/bin/openchamber' serve");
    expect(started).not.toContain('OPENCODE_BINARY=');
  });

  test.skipIf(process.platform === 'win32')('counts on the remote bundled OpenCode server only when the remote Node is 22.16+ or 24+', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-bundled-node-'));
    tempDirs.push(home);
    const binPath = path.join(home, 'web', 'build', 'bin', 'cli.js');
    const serverDir = path.join(home, 'web', 'build', 'opencode-server');
    fs.mkdirSync(path.dirname(binPath), { recursive: true });
    fs.mkdirSync(path.join(serverDir, 'assets'), { recursive: true });
    fs.writeFileSync(binPath, '');
    fs.writeFileSync(path.join(serverDir, 'serve.mjs'), '');
    fs.writeFileSync(path.join(serverDir, 'assets', 'manifest.json'), '{}');
    const reportVersion = path.join(home, 'report-version.cjs');
    fs.writeFileSync(reportVersion, `Object.defineProperty(process.versions, "node", { value: process.env.REMOTE_NODE_VERSION });
process.report.getReport = () => ({ header: { glibcVersionRuntime: '2.39' } });`);
    const node = execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8' }).trim();
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(home, 'settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    const verdicts = {};
    for (const version of ['22.15.0', '22.16.0', '23.11.1', '24.0.0']) {
      const env = { HOME: home, PATH: `${path.dirname(node)}:/usr/bin:/bin`, NODE_OPTIONS: `--require ${JSON.stringify(reportVersion)}`, REMOTE_NODE_VERSION: version };
      manager.runRemoteCommand = async (_parsed, _controlPath, script) =>
        execFileSync('/bin/sh', ['-c', script], { env, encoding: 'utf8', timeout: 5000 });
      verdicts[version] = await manager.remoteHasBundledOpenCode({ destination: 'user@example.test', args: [] }, '/unused.sock', binPath);
    }

    expect(verdicts).toEqual({ '22.15.0': false, '22.16.0': true, '23.11.1': false, '24.0.0': true });
  });

  test.skipIf(process.platform === 'win32')('starts a Node 23 remote with the OPENCODE_BINARY of its login shell and refuses without one', async () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-node23-override-'));
    tempDirs.push(home);
    const executable = (file, script) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    };
    const override = path.join(home, 'custom dir', 'opencode-cli');
    const installed = path.join(home, '.opencode', 'bin', 'opencode');
    const launched = path.join(home, 'launch-opencode');
    const binPath = path.join(home, 'web', 'build', 'bin', 'openchamber');
    const serverDir = path.join(home, 'web', 'build', 'opencode-server');
    executable(override, 'exit 0');
    executable(binPath, `printf '%s' "$OPENCODE_BINARY" > "$HOME/launch-opencode"; printf '4321\\n'`);
    fs.mkdirSync(path.join(serverDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(serverDir, 'serve.mjs'), '');
    fs.writeFileSync(path.join(serverDir, 'assets', 'manifest.json'), '{}');
    const remoteRuntime = path.join(home, 'remote-runtime.cjs');
    fs.writeFileSync(remoteRuntime, `Object.defineProperty(process.versions, "node", { value: '23.11.1' });
process.report.getReport = () => ({ header: { glibcVersionRuntime: '2.39' } });`);
    const nodeBin = path.join(home, 'node-bin');
    fs.mkdirSync(nodeBin);
    fs.symlinkSync(execFileSync('node', ['-p', 'process.execPath'], { encoding: 'utf8' }).trim(), path.join(nodeBin, 'node'));
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(home, 'settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    const start = async (remoteOverride) => {
      const env = { HOME: home, PATH: `${nodeBin}:/usr/bin:/bin`, NODE_OPTIONS: `--require ${JSON.stringify(remoteRuntime)}`, ...remoteOverride };
      manager.runRemoteCommand = async (_parsed, _controlPath, script) =>
        execFileSync('/bin/sh', ['-c', script], { env, encoding: 'utf8', timeout: 5000 });
      fs.rmSync(launched, { force: true });
      await manager.startRemoteServerManaged({ destination: 'user@example.test', args: [] }, '/unused.sock', { id: 'ssh-1', auth: {} }, 4321, binPath);
      return fs.readFileSync(launched, 'utf8');
    };

    expect(await start({ OPENCODE_BINARY: override })).toBe(override);
    await expect(start({})).rejects.toThrow(/opencode CLI is not installed/);
    expect(fs.existsSync(launched)).toBe(false);

    executable(installed, 'exit 0');
    expect(await start({ OPENCODE_BINARY: override })).toBe(override);
    // A directory passes a bare `-x`, and `serve` would reject it.
    expect(await start({ OPENCODE_BINARY: path.dirname(override) })).toBe(installed);
  });

  test('prefers a bun that only exists in the home directory over npm', async () => {
    const commands = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    // A login shell over SSH does not put ~/.bun/bin on PATH.
    manager.resolveRemoteTool = async (_parsed, _controlPath, name) =>
      (name === 'bun' ? '/home/pi/.bun/bin/bun' : '/usr/bin/npm');
    manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
      commands.push(script);
      return '';
    };

    await manager.installOpenChamberManaged({ destination: 'user@example.test', args: [] }, '/tmp/control.sock', '1.2.3', 'auto');

    expect(commands).toEqual(["'/home/pi/.bun/bin/bun' add -g @openchamber/web@1.2.3"]);
  });
  test('stops a remote server it started through the CLI, not the authenticated HTTP route', async () => {
    const scripts = [];
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
      scripts.push(script);
      return '';
    };

    await manager.stopRemoteServerBestEffort(
      { destination: 'user@example.test', args: [] },
      '/tmp/control.sock',
      41777,
      '/home/pi/.bun/bin/openchamber',
    );

    expect(scripts).toEqual(["'/home/pi/.bun/bin/openchamber' stop --port 41777"]);
  });
  test('sanitizes a stored remote server UI password override', () => {
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    const sanitized = manager.sanitizeInstance({
      id: 'ssh-1',
      sshCommand: 'ssh user@example.test',
      auth: {
        openchamberPassword: { enabled: true, value: ' sign-in ', store: 'settings' },
        openchamberServerPassword: { enabled: true, value: 'server-secret', store: 'never' },
      },
    });

    expect(sanitized.auth).toEqual({
      openchamberPassword: { enabled: true, value: ' sign-in ', store: 'settings' },
      openchamberServerPassword: { enabled: true, value: 'server-secret', store: 'never' },
    });
  });

  test('publishes the remote server to its network only with a UI password', async () => {
    const manager = new ElectronSshManager({
      settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
      appVersion: '1.2.3',
      emit: () => undefined,
    });
    manager.resolveRemoteTool = async () => '/home/pi/.opencode/bin/opencode';
    let started = '';
    manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
      started = script;
      return '4321\n';
    };

    const parsed = { destination: 'user@example.test', args: [] };
    const exposed = {
      id: 'ssh-1',
      auth: {},
      remoteOpenchamber: { mode: 'managed', bindHost: '0.0.0.0' },
    };

    await expect(manager.startRemoteServerManaged(parsed, '/tmp/control.sock', exposed, 4321, '/bin/openchamber'))
      .rejects.toThrow(/requires a UI password/);

    const secured = {
      ...exposed,
      auth: { openchamberPassword: { enabled: true, value: 'remote-secret', store: 'settings' } },
    };
    await manager.startRemoteServerManaged(parsed, '/tmp/control.sock', secured, 4321, '/bin/openchamber');
    expect(started).toContain('--hostname 0.0.0.0');
  });

  describe('managed server reuse', () => {
    const parsed = { destination: 'user@example.test', args: [] };
    const managed = (remoteOpenchamber = {}) => ({
      id: 'ssh-reuse', auth: {}, remoteOpenchamber: { mode: 'managed', installMethod: 'auto', keepRunning: true, ...remoteOpenchamber },
    });

    // A remote host reduced to what the manager asks of it: the CLI registry,
    // the servers answering on their ports, and the serve/stop commands.
    const createRemoteHost = (servers = []) => {
      const host = { servers: [...servers], started: [], stopped: [], statusFails: false, stopFails: false, statusNoise: '' };
      const manager = new ElectronSshManager({
        settingsFilePath: path.join(os.tmpdir(), 'unused-settings.json'),
        appVersion: '1.2.3',
        emit: () => undefined,
      });
      manager.resolveRemoteTool = async () => '/home/pi/.opencode/bin/opencode';
      manager.remoteOpenChamberCandidates = async () => [{ binPath: '/home/pi/.bun/bin/openchamber', version: '1.2.3' }];
      manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
        const probedPort = script.match(/127\.0\.0\.1:(\d+)\/api\/system\/info/);
        if (probedPort) {
          const server = host.servers.find((entry) => entry.port === Number(probedPort[1]));
          if (!server) return 'INFO_STATUS=000\nAUTH_STATUS=0\nHEALTH_STATUS=000\n';
          // /api/system/info is public, so only the auth status tells a fitting password apart.
          const offered = script.match(/"password":"([^"]*)"/)
            || (script.includes('--data-urlencode password@-') && host.environmentPassword && [null, host.environmentPassword]);
          let authStatus = 0;
          if (offered) authStatus = !server.password ? 400 : (offered[1] === server.password || verifyUiPasswordHash(offered[1], server.password)) ? 200 : 401;
          if (offered && server.rateLimited) authStatus = 429;
          return `INFO_STATUS=200\nAUTH_STATUS=${authStatus}\nHEALTH_STATUS=200\n${JSON.stringify({ openchamberVersion: server.version, runtime: 'web' })}`;
        }
        if (script.endsWith(' status --json')) {
          if (host.statusFails) throw new Error('status unavailable');
          return host.statusNoise + JSON.stringify({
            state: 'running',
            instances: host.servers.filter((entry) => entry.registered !== false).map((entry) => ({
              runtime: 'cli', port: entry.port, launchMode: entry.launchMode || 'daemon', bindHost: entry.bindHost || '127.0.0.1', passwordProtected: Boolean(entry.password),
            })),
          });
        }
        const stoppedPort = script.match(/ stop --port (\d+)$/);
        if (stoppedPort) {
          host.stopped.push(Number(stoppedPort[1]));
          if (host.stopFails) return '';
          host.servers = host.servers.filter((entry) => entry.port !== Number(stoppedPort[1]));
          return '';
        }
        const servedPort = script.match(/ serve --hostname (\S+) --port (\d+)$/);
        if (servedPort) {
          host.started.push(Number(servedPort[2]));
          const servedPassword = script.match(/OPENCHAMBER_UI_PASSWORD='([^']*)'/);
          host.servers.push({ port: Number(servedPort[2]), version: '1.2.3', bindHost: servedPort[1], password: servedPassword?.[1] ?? host.environmentPassword });
          return `${servedPort[2]}\n`;
        }
        throw new Error(`Unexpected remote command: ${script}`);
      };
      return { host, manager };
    };

    test('reconnecting reuses the server the previous connect left running', async () => {
      const { host, manager } = createRemoteHost();

      const first = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');
      const second = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');

      expect(first.startedByUs).toBe(true);
      expect(second).toEqual({ remotePort: first.remotePort, startedByUs: false, ownsRemoteServer: true, remoteBinPath: '/home/pi/.bun/bin/openchamber' });
      expect(host.started).toEqual([first.remotePort]);
      expect(host.servers).toHaveLength(1);
    });

    test('replaces a daemon left by another app version instead of starting next to it', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.1.0' }]);

      const result = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');

      expect(host.stopped).toEqual([30001]);
      expect(result.startedByUs).toBe(true);
      expect(host.servers.map((entry) => entry.version)).toEqual(['1.2.3']);
    });

    test('leaves a foreground server of another version to its process manager', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.1.0', launchMode: 'foreground' }]);

      const result = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');

      expect(host.stopped).toEqual([]);
      expect(result.startedByUs).toBe(true);
      expect(result.remotePort).not.toBe(30001);
    });

    test('does not hand a loopback-only server to an instance published to the network', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.2.3', bindHost: '127.0.0.1', password: 'remote-secret' }]);
      const exposed = {
        ...managed({ bindHost: '0.0.0.0' }),
        auth: { openchamberPassword: { enabled: true, value: 'remote-secret', store: 'settings' } },
      };

      await manager.ensureRemoteServer(exposed, parsed, '/unused.sock');

      expect(host.stopped).toEqual([30001]);
      expect(host.servers.map((entry) => entry.bindHost)).toEqual(['0.0.0.0']);
    });

    const withPassword = (value, remoteOpenchamber) => ({
      ...managed(remoteOpenchamber),
      auth: { openchamberPassword: { enabled: true, value, store: 'settings' } },
    });

    test('starts and reuses a managed server with a hashed server password and plaintext sign-in', async () => {
      const { host, manager } = createRemoteHost();
      const hash = hashUiPassword('remote-secret', { N: 1024 });
      const instance = {
        ...managed(),
        auth: {
          openchamberPassword: { enabled: true, value: 'remote-secret', store: 'settings' },
          openchamberServerPassword: { enabled: true, value: hash, store: 'settings' },
        },
      };

      const first = await manager.ensureRemoteServer(instance, parsed, '/unused.sock');
      expect(first.startedByUs).toBe(true);
      expect(host.servers.find((entry) => entry.port === first.remotePort)?.password).toBe(hash);

      const second = await manager.ensureRemoteServer(instance, parsed, '/unused.sock');
      expect(second).toMatchObject({ remotePort: first.remotePort, startedByUs: false });
      expect(host.started).toEqual([first.remotePort]);
    });

    test('refuses to start a managed server with a hash-only remote password', async () => {
      const { host, manager } = createRemoteHost();
      const hash = hashUiPassword('remote-secret', { N: 1024 });
      const instance = {
        ...managed(),
        auth: {
          openchamberServerPassword: { enabled: true, value: hash, store: 'settings' },
        },
      };

      await expect(manager.ensureRemoteServer(instance, parsed, '/unused.sock')).rejects.toThrow(/plaintext UI password/i);
      expect(host.started).toEqual([]);
    });

    test('rejects a malformed server password hash before starting the remote server', async () => {
      const { host, manager } = createRemoteHost();
      const instance = {
        ...managed(),
        auth: {
          openchamberPassword: { enabled: true, value: 'remote-secret', store: 'settings' },
          openchamberServerPassword: { enabled: true, value: '$scrypt$ln=14,r=8,p=1$truncated', store: 'settings' },
        },
      };

      await expect(manager.ensureRemoteServer(instance, parsed, '/unused.sock')).rejects.toThrow(/Invalid UI password hash/);
      expect(host.started).toEqual([]);
      expect(host.stopped).toEqual([]);
    });

    test('neither reuses nor stops a server that rejects the instance password', async () => {
      const { host, manager } = createRemoteHost([
        { port: 30001, version: '1.2.3', password: 'old-secret' },
        { port: 30002, version: '1.1.0', password: 'someone-else' },
        { port: 30003, version: '1.2.3' },
      ]);

      const result = await manager.ensureRemoteServer(withPassword('new-secret'), parsed, '/unused.sock');

      expect(host.stopped).toEqual([]);
      expect(result.startedByUs).toBe(true);
      expect(host.servers.find((entry) => entry.port === result.remotePort).password).toBe('new-secret');
    });

    test('an instance without a password leaves password-protected servers alone', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.1.0', password: 'secret' }]);

      const result = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');

      expect(host.stopped).toEqual([]);
      expect(result.remotePort).not.toBe(30001);
    });

    test('reconnecting reuses a server protected by the password the remote login shell sets', async () => {
      const { host, manager } = createRemoteHost();
      host.environmentPassword = 'profile-secret';

      const first = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');
      const second = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');

      expect(second).toMatchObject({ remotePort: first.remotePort, startedByUs: false });
      expect(host.started).toEqual([first.remotePort]);
    });

    test('a server protected by another password than the remote login shell sets stays someone else\'s', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.1.0', password: 'someone-else' }]);
      host.environmentPassword = 'profile-secret';

      const result = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');

      expect(host.stopped).toEqual([]);
      expect(result.remotePort).not.toBe(30001);
    });

    test('reuses the server that accepts the instance password', async () => {
      const { host, manager } = createRemoteHost([
        { port: 30001, version: '1.2.3', password: 'someone-else' },
        { port: 30002, version: '1.2.3', password: 'remote-secret' },
      ]);

      const result = await manager.ensureRemoteServer(withPassword('remote-secret'), parsed, '/unused.sock');

      expect(result).toMatchObject({ remotePort: 30002, startedByUs: false });
      expect(host.started).toEqual([]);
    });

    test('owns an adopted daemon but not an adopted foreground server', async () => {
      const daemon = createRemoteHost([{ port: 30001, version: '1.2.3' }]);
      const foreground = createRemoteHost([{ port: 30001, version: '1.2.3', launchMode: 'foreground' }]);

      expect((await daemon.manager.ensureRemoteServer(managed(), parsed, '/unused.sock')).ownsRemoteServer).toBe(true);
      expect((await foreground.manager.ensureRemoteServer(managed(), parsed, '/unused.sock')).ownsRemoteServer).toBe(false);
    });

    test('replaces a server still published to the network after the instance stopped publishing', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.2.3', bindHost: '0.0.0.0', password: 'remote-secret' }]);

      await manager.ensureRemoteServer(withPassword('remote-secret'), parsed, '/unused.sock');

      expect(host.stopped).toEqual([30001]);
      expect(host.servers.map((entry) => entry.bindHost)).toEqual(['127.0.0.1']);
    });

    test('reads the registry past shell profile output', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.2.3' }]);
      host.statusNoise = 'Welcome back\n';

      const result = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');

      expect(result).toMatchObject({ remotePort: 30001, startedByUs: false });
    });

    test('says in the connect log why a registered server was passed over', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.1.0', password: 'remote-secret', rateLimited: true }]);

      await manager.ensureRemoteServer(withPassword('remote-secret'), parsed, '/unused.sock');

      expect(host.stopped).toEqual([]);
      expect(manager.logsForInstance('ssh-reuse', 50).join('\n')).toContain('remote port 30001: it does not take this instance\'s UI password (auth status 429)');
    });

    test('disconnecting with keepRunning off stops an adopted daemon', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.2.3' }]);
      const instance = managed({ keepRunning: false });
      const { remotePort, ownsRemoteServer, remoteBinPath } = await manager.ensureRemoteServer(instance, parsed, '/unused.sock');
      manager.stopControlMasterBestEffort = async () => undefined;
      manager.sessions.set(instance.id, {
        instance, parsed, controlPath: '/unused.sock', askpassCleanupPaths: [], remotePort, ownsRemoteServer, remoteBinPath,
        startedByUs: false, master: null, mainForward: null, extraForwards: [],
      });

      await manager.disconnectInternal(instance.id, false);

      expect(host.stopped).toEqual([30001]);
    });

    test('falls back to the stale server on a pinned port when it cannot be stopped', async () => {
      const { host, manager } = createRemoteHost([{ port: 30777, version: '1.1.0' }]);
      host.stopFails = true;

      const result = await manager.ensureRemoteServer(managed({ preferredPort: 30777 }), parsed, '/unused.sock');

      expect(host.stopped).toEqual([30777]);
      expect(result).toMatchObject({ remotePort: 30777, startedByUs: false });
      expect(host.started).toEqual([]);
    });

    test('keeps reusing a pinned port the registry does not know about', async () => {
      const { host, manager } = createRemoteHost([
        { port: 30001, version: '1.2.3' },
        { port: 30777, version: '1.1.0', registered: false },
      ]);

      const result = await manager.ensureRemoteServer(managed({ preferredPort: 30777 }), parsed, '/unused.sock');

      expect(result).toMatchObject({ remotePort: 30777, startedByUs: false });
      expect(host.started).toEqual([]);
      expect(host.stopped).toEqual([]);
    });

    test('starts a server and logs why when the remote registry cannot be read', async () => {
      const { host, manager } = createRemoteHost([{ port: 30001, version: '1.2.3' }]);
      host.statusFails = true;

      const result = await manager.ensureRemoteServer(managed(), parsed, '/unused.sock');

      expect(result.startedByUs).toBe(true);
      expect(manager.logsForInstance('ssh-reuse', 50).join('\n')).toContain('Could not list OpenChamber servers');
    });

    // Aborts the returned signal as the nth call of `method` returns, like a disconnect landing during it.
    const abortAfter = (manager, method, nth = 1) => {
      const controller = new AbortController();
      const step = manager[method].bind(manager);
      let calls = 0;
      manager[method] = async (...args) => {
        const result = await step(...args);
        calls += 1;
        if (calls === nth) controller.abort(new Error('cancelled'));
        return result;
      };
      return controller.signal;
    };

    const remoteSteps = [
      { when: 'OpenChamber is installed', method: 'remoteOpenChamberCandidates', nth: 2, installs: 1, servers: [{ port: 30001, version: '1.1.0' }] },
      { when: 'running servers are looked for', method: 'adoptRunningRemoteServer', installed: true, installs: 0 },
    ];
    for (const { when, method, nth, installed = false, installs, servers } of remoteSteps) {
      test(`a connection cancelled as ${when} does nothing more on the remote host`, async () => {
        const { host, manager } = createRemoteHost(servers);
        let installCalls = 0;
        let binaryPresent = installed;
        manager.installOpenChamberManaged = async () => {
          installCalls += 1;
          binaryPresent = true;
        };
        manager.remoteOpenChamberCandidates = async () => (binaryPresent ? [{ binPath: '/home/pi/.bun/bin/openchamber', version: '1.2.3' }] : []);
        const signal = abortAfter(manager, method, nth);

        await expect(manager.ensureRemoteServer(managed(), parsed, '/unused.sock', signal)).rejects.toThrow('cancelled');

        expect({ installs: installCalls, stopped: host.stopped, started: host.started }).toEqual({ installs, stopped: [], started: [] });
      });
    }

    // Cancels as the nth remote command returns and counts the commands that were started.
    const cancelAtCommand = (manager, nth) => {
      const controller = new AbortController();
      const run = manager.runRemoteCommand;
      const commands = [];
      manager.runRemoteCommand = async (...args) => {
        commands.push(args[2]);
        const current = commands.length;
        try {
          return await run(...args);
        } finally {
          if (current === nth) controller.abort(new Error('cancelled'));
        }
      };
      return { commands, signal: controller.signal };
    };

    // Replacing a stale daemon: status, probe, stop, probe, bundled OpenCode check, serve, probe.
    for (let nth = 1; nth <= 7; nth += 1) {
      test(`a connection cancelled during remote command ${nth} of a daemon replacement starts no other`, async () => {
        const { host, manager } = createRemoteHost([{ port: 30001, version: '1.1.0' }]);
        const { commands, signal } = cancelAtCommand(manager, nth);

        const attempt = manager.ensureRemoteServer(managed(), parsed, '/unused.sock', signal);

        if (nth < 7) await expect(attempt).rejects.toThrow('cancelled');
        else await attempt;
        expect(commands).toHaveLength(nth);
        expect(host.stopped).toEqual(nth >= 3 ? [30001] : []);
        expect(host.started).toHaveLength(nth >= 6 ? 1 : 0);
      });
    }

    // Installing: discovery, the bun and npm lookups, then bun, whose failure would fall back to npm.
    for (let nth = 1; nth <= 4; nth += 1) {
      test(`a connection cancelled during remote command ${nth} of an install starts no other`, async () => {
        const { manager } = createRemoteHost();
        delete manager.resolveRemoteTool;
        delete manager.remoteOpenChamberCandidates;
        manager.runRemoteCommand = async (_parsed, _controlPath, script) => {
          if (script.includes(' add -g ')) throw new Error('bun failed');
          return script.includes('--version') ? '' : '/usr/bin/tool';
        };
        const { commands, signal } = cancelAtCommand(manager, nth);

        await expect(manager.ensureRemoteServer(managed(), parsed, '/unused.sock', signal)).rejects.toThrow('cancelled');

        expect(commands).toHaveLength(nth);
      });
    }
  });
});
