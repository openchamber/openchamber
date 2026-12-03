import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { createSettingsRuntime } from '@openchamber/web/server/lib/settings/settings-runtime.js';

import { ElectronSshManager } from './ssh-manager.mjs';

test('an SSH host update preserves a concurrent server settings save', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'oc-ssh-settings-'));
  const settingsFilePath = path.join(dir, 'settings.json');
  const publishing = Promise.withResolvers();
  const release = Promise.withResolvers();
  const runtime = createSettingsRuntime({
    fsPromises: {
      ...fsp,
      async rename(from, to) {
        if (to === settingsFilePath) {
          publishing.resolve();
          await release.promise;
        }
        return fsp.rename(from, to);
      },
    },
    path,
    crypto,
    SETTINGS_FILE_PATH: settingsFilePath,
    sanitizeProjects: () => [],
    sanitizeSettingsUpdate: (settings) => settings,
    mergePersistedSettings: (current, changes) => ({ ...current, ...changes }),
    normalizeSettingsPaths: (settings) => ({ settings, changed: false }),
  });
  const ssh = new ElectronSshManager({ settingsFilePath });
  const save = runtime.updateSettingsFromDisk((settings) => ({ ...settings, desktopLanAccessEnabled: true }));
  let hostUpdate;
  try {
    await Promise.race([publishing.promise, save]);
    hostUpdate = ssh.updateHostUrl('test', 'Test', 'http://localhost:3000');
    const bypassedLock = await Promise.race([hostUpdate.then(() => true), delay(150, false)]);
    release.resolve();
    await Promise.all([save, hostUpdate]);
    expect(bypassedLock).toBe(false);
    expect(JSON.parse(await fsp.readFile(settingsFilePath, 'utf8'))).toMatchObject({
      desktopLanAccessEnabled: true,
      desktopHosts: [{ id: 'test' }],
    });
  } finally {
    release.resolve();
    await Promise.allSettled([save, hostUpdate]);
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

const servers = [];
const tempDirs = [];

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

afterEach(async () => {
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

    const result = await manager.writeAskpassFiles(tempDir);

    expect(path.basename(result.askpassPath)).toBe('askpass.cmd');
    expect(result.cleanupPaths.map((filePath) => path.basename(filePath))).toEqual(['askpass.cmd', 'askpass.ps1']);
    expect(await fsp.readFile(path.join(tempDir, 'askpass.cmd'), 'utf8')).toContain('WindowsPowerShell');
    expect(await fsp.readFile(path.join(tempDir, 'askpass.ps1'), 'utf8')).toContain('OPENCHAMBER_SSH_ASKPASS_VALUE');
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
    const { askpassPath } = await manager.writeAskpassFiles(tempDir);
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

    await new Promise((resolve) => setTimeout(resolve, 2600));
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
        res.end(JSON.stringify({ authenticated: true, clientToken: 'ssh-client-token' }));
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

    const token = await manager.issueClientToken(localUrl, 'ui-secret');
    await manager.updateHostRuntime('ssh-1', 'SSH Host', localUrl, token);

    const settings = JSON.parse(fs.readFileSync(settingsFilePath, 'utf8'));
    expect(loginPayload).toMatchObject({
      password: 'ui-secret',
      trustDevice: true,
      issueClientToken: true,
    });
    expect(settings.desktopHosts).toEqual([{ id: 'ssh-1', label: 'SSH Host', url: localUrl, apiUrl: localUrl, clientToken: 'ssh-client-token' }]);
  });
  test('leaves a settings file it cannot read as it was', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-ssh-manager-test-'));
    tempDirs.push(tempDir);
    const settingsFilePath = path.join(tempDir, 'settings.json');
    const unreadable = '{"projects":[{"id":"a","path":"/work/a"}],';
    fs.writeFileSync(settingsFilePath, unreadable);
    const manager = new ElectronSshManager({ settingsFilePath, appVersion: '0.0.0-test', emit: () => undefined });

    await expect(manager.setInstances({ instances: [] })).rejects.toThrow();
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
          if (offered) authStatus = !server.password ? 400 : offered[1] === server.password ? 200 : 401;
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
  });
});
