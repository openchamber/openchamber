import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { pathToFileURL } from 'node:url';
import { createOpenCodeEnvRuntime } from './env-runtime.js';
import { bundledOpenCodeServerLaunch, createLinuxMuslCheck, isSupportedBundledNodeVersion, parseNodeProbe, resolvePackageBundledOpenCodeServerDir } from './bundled-opencode-server.js';

const originalOpencodeBinary = process.env.OPENCODE_BINARY;
const originalComSpec = process.env.ComSpec;
const originalPath = process.env.PATH;
const originalLocalAppData = process.env.LOCALAPPDATA;
const originalSystemRoot = process.env.SystemRoot;
const originalBundledOpencodeServerDir = process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR;
const originalResourcesPath = process.resourcesPath;
const originalWslBinary = process.env.WSL_BINARY;
const originalOpenChamberWslBinary = process.env.OPENCHAMBER_WSL_BINARY;
const originalPlatform = process.platform;
const originalRuntime = process.env.OPENCHAMBER_RUNTIME;
const tempDirs = [];
const itIf = (condition) => condition ? it : it.skip;

const createTempDir = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

// The layout an OpenCode Desktop installer leaves: OpenCode.exe with the
// Electron bundle in resources\app.asar beside it.
const createWindowsDesktopInstall = (folder) => {
  const installDir = path.join(createTempDir('openchamber-localappdata-'), 'Programs', folder);
  fs.mkdirSync(path.join(installDir, 'resources'), { recursive: true });
  fs.writeFileSync(path.join(installDir, 'resources', 'app.asar'), '');
  const desktopBinary = path.join(installDir, 'OpenCode.exe');
  fs.writeFileSync(desktopBinary, '');
  return desktopBinary;
};

const setPlatform = (platform) => {
  Object.defineProperty(process, 'platform', {
    value: platform,
  });
};

afterEach(() => {
  if (originalRuntime === undefined) delete process.env.OPENCHAMBER_RUNTIME;
  else process.env.OPENCHAMBER_RUNTIME = originalRuntime;
  Object.defineProperty(process, 'platform', {
    value: originalPlatform,
  });

  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  if (typeof originalOpencodeBinary === 'string') {
    process.env.OPENCODE_BINARY = originalOpencodeBinary;
  } else {
    delete process.env.OPENCODE_BINARY;
  }

  if (typeof originalComSpec === 'string') {
    process.env.ComSpec = originalComSpec;
  } else {
    delete process.env.ComSpec;
  }

  if (typeof originalPath === 'string') {
    process.env.PATH = originalPath;
  } else {
    delete process.env.PATH;
  }

  if (typeof originalSystemRoot === 'string') {
    process.env.SystemRoot = originalSystemRoot;
  } else {
    delete process.env.SystemRoot;
  }

  if (typeof originalLocalAppData === 'string') {
    process.env.LOCALAPPDATA = originalLocalAppData;
  } else {
    delete process.env.LOCALAPPDATA;
  }

  if (typeof originalBundledOpencodeServerDir === 'string') {
    process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR = originalBundledOpencodeServerDir;
  } else {
    delete process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR;
  }

  Object.defineProperty(process, 'resourcesPath', {
    configurable: true,
    value: originalResourcesPath,
  });

  if (typeof originalWslBinary === 'string') {
    process.env.WSL_BINARY = originalWslBinary;
  } else {
    delete process.env.WSL_BINARY;
  }

  if (typeof originalOpenChamberWslBinary === 'string') {
    process.env.OPENCHAMBER_WSL_BINARY = originalOpenChamberWslBinary;
  } else {
    delete process.env.OPENCHAMBER_WSL_BINARY;
  }
});

const createRuntime = (settings, options = {}) => {
  const state = {
    cachedLoginShellEnvSnapshot: null,
    resolvedOpencodeBinary: null,
    resolvedOpencodeBinarySource: null,
    useWslForOpencode: false,
    resolvedWslBinary: null,
    resolvedWslOpencodePath: null,
    resolvedWslDistro: null,
    resolvedNodeBinary: null,
    resolvedBunBinary: null,
    managedOpenCodeShellEnvSnapshot: null,
  };

  const runtime = createOpenCodeEnvRuntime({
    state,
    normalizeDirectoryPath: (value) => value,
    readSettingsFromDiskMigrated: async () => settings,
    spawnSync: options.spawnSync,
    homedir: options.homedir,
    isExecutable: options.isExecutable,
    wellKnownOpencodePaths: options.wellKnownOpencodePaths,
    providedLoginShellEnvSnapshot: options.providedLoginShellEnvSnapshot,
    // Never the real machine policy: a developer's own file must not flip a suite.
    readPinnedOpencodeBinary: options.readPinnedOpencodeBinary ?? (() => null),
  });

  return { runtime, state };
};

// The desktop's bundled OpenCode: the server script staged under Electron's resources folder.
const createBundledServer = () => {
  const resourcesPath = createTempDir('openchamber-resources-');
  const directory = path.join(resourcesPath, 'opencode-server');
  fs.mkdirSync(directory);
  const entry = path.join(directory, 'serve.mjs');
  fs.writeFileSync(entry, '');
  Object.defineProperty(process, 'resourcesPath', { configurable: true, value: resourcesPath });
  return entry;
};

const createExecutable = (prefix) => {
  const directory = createTempDir(prefix);
  const binary = path.join(directory, process.platform === 'win32' ? 'opencode.exe' : 'opencode');
  fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  return binary;
};

describe('OpenCode env runtime', () => {
  it.each(['linux', 'darwin', 'win32'])('keeps the bundled server off PATH and OPENCODE_BINARY across relaunch on %s', (platform) => {
    setPlatform(platform);
    process.env.OPENCHAMBER_RUNTIME = 'desktop';
    delete process.env.OPENCODE_BINARY;
    delete process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR;
    const pathBefore = process.env.PATH;

    const oldEntry = createBundledServer();
    const oldRuntime = createRuntime({});
    expect(oldRuntime.runtime.ensureOpencodeCliEnv()).toBe(oldEntry);
    expect(oldRuntime.runtime.ensureOpencodeCliEnv()).toBe(oldEntry);
    expect(oldRuntime.state.resolvedOpencodeBinarySource).toBe('bundled');
    expect(process.env.OPENCODE_BINARY).toBeUndefined();
    expect(process.env.PATH).toBe(pathBefore);

    const newEntry = createBundledServer();
    const newRuntime = createRuntime({});
    expect(newRuntime.runtime.ensureOpencodeCliEnv()).toBe(newEntry);
    expect(newRuntime.state.resolvedOpencodeBinarySource).toBe('bundled');
    expect(newRuntime.runtime.isBundledOpenCodePath(newEntry)).toBe(true);
    expect(process.env.OPENCODE_BINARY).toBeUndefined();
    expect(process.env.PATH).toBe(pathBefore);
  });

  it('runs the bundled server on the host runtime and leaves other binaries unwrapped', () => {
    setPlatform('linux');
    const entry = createBundledServer();
    const { runtime } = createRuntime({});
    expect(runtime.resolveManagedOpenCodeLaunchSpec(entry)).toEqual({
      binary: process.versions.bun ? expect.any(String) : process.execPath,
      args: ['--title=OpenCode', entry],
      env: { UV_THREADPOOL_SIZE: '32' },
      wrapperType: 'bundled-server',
      nodeVersion: process.versions.bun ? expect.anything() : process.versions.node,
    });
    expect(runtime.resolveManagedOpenCodeLaunchSpec(entry, { allowBundled: false }))
      .toEqual({ binary: entry, args: [], wrapperType: null });
    const binary = createExecutable('openchamber-plain-opencode-');
    expect(runtime.resolveManagedOpenCodeLaunchSpec(binary)).toEqual({ binary, args: [], wrapperType: null });
  });

  it.each(['env', 'settings'])('keeps an explicit desktop %s selection ahead of the bundled server', async (source) => {
    process.env.OPENCHAMBER_RUNTIME = 'desktop';
    delete process.env.OPENCODE_BINARY;
    delete process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR;
    createBundledServer();
    const binary = createExecutable('openchamber-explicit-opencode-');
    if (source === 'env') process.env.OPENCODE_BINARY = binary;
    const { runtime, state } = createRuntime(source === 'settings' ? { opencodeBinary: binary } : {});
    await runtime.applyOpencodeBinaryFromSettings({ strict: true });
    expect(runtime.ensureOpencodeCliEnv()).toBe(binary);
    expect(state.resolvedOpencodeBinarySource).toBe(source);
    expect(process.env.OPENCODE_BINARY).toBe(binary);
  });

  it('preserves automatic PATH binary export for desktop without a bundled server', () => {
    process.env.OPENCHAMBER_RUNTIME = 'desktop';
    delete process.env.OPENCODE_BINARY;
    delete process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR;
    const binary = createExecutable('openchamber-path-opencode-');
    Object.defineProperty(process, 'resourcesPath', { configurable: true, value: undefined });
    process.env.PATH = path.dirname(binary);
    const { runtime, state } = createRuntime({});
    expect(runtime.ensureOpencodeCliEnv()).toBe(binary);
    expect(state.resolvedOpencodeBinarySource).toBe('path');
    expect(process.env.OPENCODE_BINARY).toBe(binary);
  });

  it('searches an explicit PATH without mutating the process environment', () => {
    const defaultDir = createTempDir('openchamber-default-path-');
    const explicitDir = createTempDir('openchamber-explicit-path-');
    const binary = path.join(explicitDir, process.platform === 'win32' ? 'custom-shell.exe' : 'custom-shell');
    fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n');
    if (process.platform !== 'win32') fs.chmodSync(binary, 0o755);
    process.env.PATH = defaultDir;
    const { runtime } = createRuntime({});

    expect(runtime.searchPathFor('custom-shell', explicitDir)).toBe(binary);
    expect(process.env.PATH).toBe(defaultDir);
  });

  it('clears AppImage ARGV0 when applying a login-shell env snapshot', () => {
    const previousArgv0 = process.env.ARGV0;
    process.env.ARGV0 = '/path/to/OpenChamber.AppImage';
    delete process.env.OPENCHAMBER_ARGV0_TEST_MARKER;
    const { runtime, state } = createRuntime({});
    state.cachedLoginShellEnvSnapshot = {
      PATH: '/usr/bin',
      ARGV0: '/leaked/from/shell.AppImage',
      OPENCHAMBER_ARGV0_TEST_MARKER: '1',
    };

    try {
      runtime.applyLoginShellEnvSnapshot();
      expect(process.env.ARGV0).toBeUndefined();
      expect(process.env.OPENCHAMBER_ARGV0_TEST_MARKER).toBe('1');
    } finally {
      delete process.env.OPENCHAMBER_ARGV0_TEST_MARKER;
      if (previousArgv0 === undefined) delete process.env.ARGV0;
      else process.env.ARGV0 = previousArgv0;
    }
  });

  it('uses a login-shell snapshot provided by the host instead of probing the shell', () => {
    let probes = 0;
    const spawnSyncSpy = () => { probes += 1; return { status: 0, stdout: 'PATH=/from/probe\0' }; };
    const { runtime, state } = createRuntime({}, {
      spawnSync: spawnSyncSpy,
      providedLoginShellEnvSnapshot: () => ({ PATH: '/from/host' }),
    });
    state.cachedLoginShellEnvSnapshot = undefined;

    expect(runtime.getLoginShellEnvSnapshot()).toEqual({ PATH: '/from/host' });
    expect(state.cachedLoginShellEnvSnapshot).toEqual({ PATH: '/from/host' });
    expect(probes).toBe(0);
  });

  it('keeps shell startup output out of the login-shell snapshot', () => {
    setPlatform('darwin');
    const previousShell = process.env.SHELL;
    const shell = path.join(createTempDir('openchamber-shell-'), 'zsh');
    fs.writeFileSync(shell, '#!/bin/sh\n', { mode: 0o755 });
    process.env.SHELL = shell;
    try {
      const { runtime, state } = createRuntime({}, {
        // Stands in for a shell whose interactive rc file prints a banner to
        // stdout before it runs the probe command: only the `echo` part of the
        // command and `env -0` are emulated.
        spawnSync: (_command, args) => {
          const echoed = args[1].match(/^echo (\S+); /);
          const stdout = `Welcome to test-host\n${echoed ? `${echoed[1]}\n` : ''}HOME=/home/test-user\0PATH=/shell/bin\0`;
          return { status: 0, stdout, stderr: '' };
        },
      });
      state.cachedLoginShellEnvSnapshot = undefined;

      expect(runtime.getLoginShellEnvSnapshot()).toEqual({ HOME: '/home/test-user', PATH: '/shell/bin' });
    } finally {
      if (previousShell === undefined) delete process.env.SHELL;
      else process.env.SHELL = previousShell;
    }
  });

  it('does not probe the shell when the host provided an empty snapshot', () => {
    let probes = 0;
    const spawnSyncSpy = () => { probes += 1; return { status: 0, stdout: 'PATH=/from/probe\0' }; };
    const { runtime, state } = createRuntime({}, {
      spawnSync: spawnSyncSpy,
      providedLoginShellEnvSnapshot: () => null,
    });
    state.cachedLoginShellEnvSnapshot = undefined;

    expect(runtime.getLoginShellEnvSnapshot()).toBeNull();
    expect(probes).toBe(0);
  });

  it('clears AppImage ARGV0 even when no login-shell snapshot is available', () => {
    const previousArgv0 = process.env.ARGV0;
    process.env.ARGV0 = '/path/to/OpenChamber.AppImage';
    const { runtime, state } = createRuntime({});
    state.cachedLoginShellEnvSnapshot = null;

    try {
      runtime.applyLoginShellEnvSnapshot();
      expect(process.env.ARGV0).toBeUndefined();
    } finally {
      if (previousArgv0 === undefined) delete process.env.ARGV0;
      else process.env.ARGV0 = previousArgv0;
    }
  });

  it.each([
    '/missing/OpenChamber.app/Contents/Resources/opencode-cli/opencode',
    'C:\\missing\\OpenChamber\\resources\\opencode-cli\\opencode.exe',
    '/missing/OpenChamber/resources/opencode-cli/',
    '"/missing/OpenChamber Canary.app/Contents/Resources/opencode-cli/opencode"',
  ])('treats a saved path to the CLI older desktop builds shipped as no setting: %s', async (retired) => {
    const { runtime, state } = createRuntime({ opencodeBinary: retired });
    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).resolves.toBeNull();
    expect(state.resolvedOpencodeBinarySource).toBeNull();
  });

  it('still reports a missing CLI under a folder that only resembles the old desktop layout', async () => {
    const { runtime } = createRuntime({ opencodeBinary: '/srv/tools/resources/opencode-cli/opencode' });
    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).rejects.toMatchObject({ code: 'OPENCODE_BINARY_INVALID' });
  });

  it('throws a specific error for a missing configured OpenCode binary in strict mode', async () => {
    const { runtime } = createRuntime({ opencodeBinary: '/missing/opencode' });

    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).rejects.toMatchObject({
      code: 'OPENCODE_BINARY_INVALID',
      message: expect.stringContaining('Configured OpenCode binary not found: /missing/opencode'),
    });
  });

  it('throws a specific error for a configured directory without an executable CLI in strict mode', async () => {
    const dir = createTempDir('openchamber-opencode-dir-');
    const { runtime } = createRuntime({ opencodeBinary: dir });

    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).rejects.toMatchObject({
      code: 'OPENCODE_BINARY_INVALID',
      message: expect.stringContaining('Configured OpenCode binary directory does not contain an executable'),
    });
  });

  it('applies a valid configured executable OpenCode binary', async () => {
    const dir = createTempDir('openchamber-opencode-bin-');
    const binary = path.join(dir, 'opencode');
    fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n');
    fs.chmodSync(binary, 0o755);
    const { runtime, state } = createRuntime({ opencodeBinary: binary });

    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).resolves.toBe(binary);
    expect(process.env.OPENCODE_BINARY).toBe(binary);
    expect(state.resolvedOpencodeBinary).toBe(binary);
    expect(state.resolvedOpencodeBinarySource).toBe('settings');
  });

  it('keeps an env-provided OPENCODE_BINARY when the setting is an empty-string sentinel', async () => {
    const dir = createTempDir('openchamber-env-opencode-');
    const binary = path.join(dir, 'opencode');
    fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n');
    if (process.platform !== 'win32') fs.chmodSync(binary, 0o755);
    process.env.OPENCODE_BINARY = binary;
    const { runtime, state } = createRuntime({ opencodeBinary: '' });

    await expect(runtime.applyOpencodeBinaryFromSettings()).resolves.toBeNull();
    expect(process.env.OPENCODE_BINARY).toBe(binary);
    expect(state.resolvedOpencodeBinary).toBeNull();
    expect(state.resolvedOpencodeBinarySource).toBeNull();
  });

  it('drops a previously applied settings override when the setting is cleared to an empty string', async () => {
    const dir = createTempDir('openchamber-settings-opencode-');
    const binary = path.join(dir, 'opencode');
    fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n');
    if (process.platform !== 'win32') fs.chmodSync(binary, 0o755);
    const settings = { opencodeBinary: binary };
    const { runtime, state } = createRuntime(settings);

    await expect(runtime.applyOpencodeBinaryFromSettings()).resolves.toBe(binary);
    expect(process.env.OPENCODE_BINARY).toBe(binary);
    expect(state.resolvedOpencodeBinarySource).toBe('settings');

    settings.opencodeBinary = '';
    await expect(runtime.applyOpencodeBinaryFromSettings()).resolves.toBeNull();
    expect(process.env.OPENCODE_BINARY).toBeUndefined();
    expect(state.resolvedOpencodeBinary).toBeNull();
    expect(state.resolvedOpencodeBinarySource).toBeNull();
  });

  describe('binary pinned by the policy file', () => {
    const createCli = (prefix) => {
      const dir = createTempDir(prefix);
      const binary = path.join(dir, process.platform === 'win32' ? 'opencode.exe' : 'opencode');
      fs.writeFileSync(binary, '#!/bin/sh\nexit 0\n', { mode: 0o755 });
      return binary;
    };

    it('wins over the user setting, the environment and the bundled server', async () => {
      createBundledServer();
      process.env.OPENCODE_BINARY = createCli('openchamber-env-opencode-');
      const pinned = createCli('openchamber-pinned-opencode-');
      const { runtime, state } = createRuntime(
        { opencodeBinary: createCli('openchamber-settings-opencode-') },
        { readPinnedOpencodeBinary: () => pinned },
      );

      await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).resolves.toBe(pinned);
      expect(runtime.ensureOpencodeCliEnv()).toBe(pinned);
      expect(state.resolvedOpencodeBinarySource).toBe('policy');
      expect(process.env.OPENCODE_BINARY).toBe(pinned);
    });

    it('accepts a directory that holds the CLI', async () => {
      const pinned = createCli('openchamber-pinned-dir-');
      const { runtime } = createRuntime({}, { readPinnedOpencodeBinary: () => path.dirname(pinned) });
      await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).resolves.toBe(pinned);
    });

    it('refuses to start and never falls back when the pinned path is unusable', async () => {
      createBundledServer();
      const { runtime, state } = createRuntime({ opencodeBinary: createCli('openchamber-settings-opencode-') }, { readPinnedOpencodeBinary: () => '/missing/opencode' });

      await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).rejects.toMatchObject({
        code: 'OPENCODE_BINARY_INVALID',
        message: expect.stringContaining('pinned by your administrator'),
      });
      expect(runtime.ensureOpencodeCliEnv()).toBeNull();
      expect(state.resolvedOpencodeBinary).toBeNull();
    });

    it('hands resolution back to the usual order once the pin is removed', async () => {
      delete process.env.OPENCODE_BINARY;
      const pinned = createCli('openchamber-pinned-opencode-');
      const fromSettings = createCli('openchamber-settings-opencode-');
      let pin = pinned;
      const { runtime, state } = createRuntime({ opencodeBinary: fromSettings }, { readPinnedOpencodeBinary: () => pin });

      await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).resolves.toBe(pinned);
      pin = null;
      await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).resolves.toBe(fromSettings);
      expect(state.resolvedOpencodeBinarySource).toBe('settings');
    });
  });

  it('prefers the bundled server over a user-installed OpenCode from PATH', () => {
    const bundledDir = createTempDir('openchamber-bundled-opencode-');
    const bundledEntry = path.join(bundledDir, 'serve.mjs');
    fs.writeFileSync(bundledEntry, '');
    process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR = bundledDir;
    process.env.PATH = path.dirname(createExecutable('openchamber-path-opencode-'));
    delete process.env.OPENCODE_BINARY;
    const { runtime, state } = createRuntime({});

    expect(runtime.resolveOpencodeCliPath()).toBe(bundledEntry);
    expect(state.resolvedOpencodeBinarySource).toBe('bundled');
  });

  it('recognizes the bundled server by canonical path', () => {
    const bundledDir = createTempDir('openchamber-bundled-opencode-');
    const bundledEntry = path.join(bundledDir, 'serve.mjs');
    fs.writeFileSync(bundledEntry, '');
    process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR = bundledDir;
    const { runtime } = createRuntime({});

    expect(runtime.isBundledOpenCodePath(bundledEntry)).toBe(true);
    expect(runtime.isBundledOpenCodePath(path.join(bundledDir, 'other'))).toBe(false);
  });

  it('keeps explicit OpenCode binary ahead of the bundled server', () => {
    const bundledDir = createTempDir('openchamber-bundled-opencode-');
    fs.writeFileSync(path.join(bundledDir, 'serve.mjs'), '');
    const explicitBinary = createExecutable('openchamber-explicit-opencode-');
    process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR = bundledDir;
    process.env.OPENCODE_BINARY = explicitBinary;
    const { runtime, state } = createRuntime({});

    expect(runtime.resolveOpencodeCliPath()).toBe(explicitBinary);
    expect(state.resolvedOpencodeBinarySource).toBe('env');
  });

  it('resolves the web package bundled OpenCode server only from a built package layout', () => {
    const root = createTempDir('openchamber-web-pkg-');
    const builtModuleDir = path.join(root, 'build', 'server', 'lib', 'opencode');
    const builtServerDir = path.join(root, 'build', 'opencode-server');
    fs.mkdirSync(builtModuleDir, { recursive: true });
    fs.mkdirSync(path.join(builtServerDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(builtServerDir, 'serve.mjs'), '');
    fs.writeFileSync(path.join(builtServerDir, 'assets', 'manifest.json'), JSON.stringify({ mode: 'node_modules' }));

    expect(resolvePackageBundledOpenCodeServerDir(pathToFileURL(path.join(builtModuleDir, 'bundled-opencode-server.js')).href)).toBe(builtServerDir);

    const sourceModuleDir = path.join(root, 'server', 'lib', 'opencode');
    const sourceServerDir = path.join(root, 'opencode-server');
    fs.mkdirSync(sourceModuleDir, { recursive: true });
    fs.mkdirSync(path.join(sourceServerDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(sourceServerDir, 'serve.mjs'), '');
    fs.writeFileSync(path.join(sourceServerDir, 'assets', 'manifest.json'), JSON.stringify({ mode: 'node_modules' }));

    expect(resolvePackageBundledOpenCodeServerDir(pathToFileURL(path.join(sourceModuleDir, 'bundled-opencode-server.ts')).href)).toBeNull();
  });

  describe('Linux libc detection for the web package bundled server', () => {
    const createBuiltPackage = () => {
      const root = createTempDir('openchamber-web-pkg-libc-');
      const builtModuleDir = path.join(root, 'build', 'server', 'lib', 'opencode');
      const builtServerDir = path.join(root, 'build', 'opencode-server');
      fs.mkdirSync(builtModuleDir, { recursive: true });
      fs.mkdirSync(path.join(builtServerDir, 'assets'), { recursive: true });
      fs.writeFileSync(path.join(builtServerDir, 'serve.mjs'), '');
      fs.writeFileSync(path.join(builtServerDir, 'assets', 'manifest.json'), '{}');
      return { moduleUrl: pathToFileURL(path.join(builtModuleDir, 'bundled-opencode-server.js')).href, builtServerDir };
    };

    const createProbe = (files) => {
      const reads = [];
      return {
        reads,
        probe: {
          read: (file, offset, length) => {
            if (!reads.includes(file)) reads.push(file);
            const content = files[file];
            if (content === undefined) return null;
            return Buffer.from(content, 'latin1').subarray(offset, offset + length);
          },
          realpath: () => null,
          exists: (file) => Object.hasOwn(files, file),
        },
      };
    };

    // A 64-bit little-endian ELF with one program header: PT_INTERP at interpOffset, or PT_LOAD when static.
    const elf = (interpreter, interpOffset = 120) => {
      const interp = interpreter ? Buffer.from(`${interpreter}\0`, 'latin1') : Buffer.alloc(0);
      const file = Buffer.alloc(Math.max(120, interpOffset + interp.length));
      file.write('\x7fELF', 0, 'latin1');
      file[4] = 2;
      file[5] = 1;
      file[6] = 1;
      file.writeBigUInt64LE(64n, 0x20);
      file.writeUInt16LE(56, 0x36);
      file.writeUInt16LE(1, 0x38);
      file.writeUInt32LE(interpreter ? 3 : 1, 64);
      file.writeBigUInt64LE(BigInt(interpOffset), 64 + 0x08);
      file.writeBigUInt64LE(BigInt(interp.length), 64 + 0x20);
      interp.copy(file, interpOffset);
      return file.toString('latin1');
    };

    const ELF_GLIBC = elf('/lib64/ld-linux-x86-64.so.2');
    const ELF_MUSL = elf('/lib/ld-musl-x86_64.so.1');
    const ELF_STATIC = elf(null);
    const GNU_LDD = '#! /bin/bash\n# This file is part of the GNU C Library.\n';

    it('selects the bundle on glibc and skips it on musl, from the executable loader alone', () => {
      const { moduleUrl, builtServerDir } = createBuiltPackage();
      const glibc = createProbe({ '/node': ELF_GLIBC });
      const musl = createProbe({ '/node': ELF_MUSL });

      expect(resolvePackageBundledOpenCodeServerDir(moduleUrl, createLinuxMuslCheck({ platform: 'linux', execPath: '/node', probe: glibc.probe }))).toBe(builtServerDir);
      expect(resolvePackageBundledOpenCodeServerDir(moduleUrl, createLinuxMuslCheck({ platform: 'linux', execPath: '/node', probe: musl.probe }))).toBeNull();
      expect(glibc.reads).toEqual(['/node']);
      expect(musl.reads).toEqual(['/node']);
    });

    it('falls back to ldd and the Alpine release file when the executable names no loader', () => {
      const glibcLdd = createProbe({ '/node': ELF_STATIC, '/usr/bin/ldd': GNU_LDD });
      const muslLdd = createProbe({ '/node': ELF_STATIC, '/usr/bin/ldd': '#!/bin/sh\nexec /lib/ld-musl-x86_64.so.1 --list -- "$@"\n' });
      const alpine = createProbe({ '/node': ELF_STATIC, '/etc/alpine-release': '3.20.0\n' });

      expect(createLinuxMuslCheck({ platform: 'linux', execPath: '/node', probe: glibcLdd.probe })()).toBe(false);
      expect(createLinuxMuslCheck({ platform: 'linux', execPath: '/node', probe: muslLdd.probe })()).toBe(true);
      expect(createLinuxMuslCheck({ platform: 'linux', execPath: '/node', probe: alpine.probe })()).toBe(true);
    });

    it('finds a musl loader relocated far into the executable over a GNU ldd', () => {
      const { probe } = createProbe({ '/node': elf('/opt/relocated/lib/ld-musl-x86_64.so.1', 1 << 20), '/usr/bin/ldd': GNU_LDD });

      expect(createLinuxMuslCheck({ platform: 'linux', execPath: '/node', probe })()).toBe(true);
    });

    it('probes once across repeated resolutions', () => {
      const { moduleUrl, builtServerDir } = createBuiltPackage();
      const { probe, reads } = createProbe({ '/node': ELF_GLIBC });
      const isMusl = createLinuxMuslCheck({ platform: 'linux', execPath: '/node', probe });

      for (let i = 0; i < 5; i += 1) {
        expect(resolvePackageBundledOpenCodeServerDir(moduleUrl, isMusl)).toBe(builtServerDir);
      }

      expect(reads).toEqual(['/node']);
    });

    it('never takes a diagnostic report through the default check, cold or repeated', async () => {
      const { moduleUrl } = createBuiltPackage();
      const platform = Object.getOwnPropertyDescriptor(process, 'platform');
      const getReport = vi.spyOn(process.report, 'getReport');
      try {
        Object.defineProperty(process, 'platform', { ...platform, value: 'linux' });
        vi.resetModules();
        const fresh = await import('./bundled-opencode-server.js');
        for (let i = 0; i < 3; i += 1) fresh.resolvePackageBundledOpenCodeServerDir(moduleUrl);
        expect(getReport).not.toHaveBeenCalled();
      } finally {
        Object.defineProperty(process, 'platform', platform);
        getReport.mockRestore();
      }
    });

    it('does not cache an unreadable probe as glibc', () => {
      const files = {};
      const { probe } = createProbe(files);
      const isMusl = createLinuxMuslCheck({ platform: 'linux', execPath: '/node', probe });

      expect(isMusl()).toBe(false);
      files['/node'] = ELF_MUSL;
      expect(isMusl()).toBe(true);
      delete files['/node'];
      expect(isMusl()).toBe(true);
    });
  });

  it('requires Node 22.16+ or 24+ for the bundled OpenCode server', () => {
    expect(isSupportedBundledNodeVersion('v20.19.0')).toBe(false);
    expect(isSupportedBundledNodeVersion('22.12.0')).toBe(false);
    expect(isSupportedBundledNodeVersion('22.15.0')).toBe(false);
    expect(isSupportedBundledNodeVersion('22.16.0')).toBe(true);
    expect(isSupportedBundledNodeVersion('22.23.3')).toBe(true);
    expect(isSupportedBundledNodeVersion('23.11.1')).toBe(false);
    expect(isSupportedBundledNodeVersion('24.0.0')).toBe(true);
    expect(isSupportedBundledNodeVersion('24.14.0')).toBe(true);
    expect(isSupportedBundledNodeVersion('v25.1.0')).toBe(true);
    expect(isSupportedBundledNodeVersion('bun')).toBe(false);
    expect(isSupportedBundledNodeVersion('')).toBe(false);
  });

  // The bundled server's Code Mode sandbox reads Float16Array.BYTES_PER_ELEMENT unguarded, and
  // Node 22 only has Float16Array behind --js-float16array. The version alone
  // selects the server; the probe only decides whether the launch needs the flag.
  it('launches the bundled server with the flag on a Node that has Float16Array only behind it', () => {
    const probe = () => ({ version: '22.24.0', float16Array: false, float16ArrayWithFlag: true });

    expect(bundledOpenCodeServerLaunch('serve.mjs', () => '/fake/node22', probe).args)
      .toEqual(['--js-float16array', '--title=OpenCode', 'serve.mjs']);
  });

  itIf(process.platform !== 'win32')('keeps the bundled server without a standalone CLI when the Node has no Float16Array even with the flag', () => {
    const bundledEntry = createBundledServer();
    const fakeNode = path.join(createTempDir('openchamber-node-no-float16-'), 'node');
    fs.writeFileSync(fakeNode, '#!/bin/sh\n[ "$1" = "--js-float16array" ] && exit 9\nprintf "22.24.0|undefined"\n', { mode: 0o755 });
    process.env.PATH = createTempDir('openchamber-empty-path-');
    delete process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR;
    delete process.env.OPENCODE_BINARY;
    const emptyHome = createTempDir('openchamber-empty-home-');
    const { runtime, state } = createRuntime({}, {
      spawnSync: () => ({ status: 1, stdout: '', stderr: '' }),
      homedir: () => emptyHome,
      wellKnownOpencodePaths: [],
    });
    const execPath = process.execPath;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv('NODE_BINARY', fakeNode);
    process.execPath = fakeNode;
    try {
      expect(runtime.resolveOpencodeCliPath()).toBe(bundledEntry);
      expect(state.resolvedOpencodeBinarySource).toBe('bundled');
      for (let i = 0; i < 2; i += 1) {
        const launch = runtime.resolveManagedOpenCodeLaunchSpec(bundledEntry);
        expect(launch.binary).toBe(fakeNode);
        expect(launch.args).toEqual(['--title=OpenCode', bundledEntry]);
      }
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('no Float16Array'));
    } finally {
      process.execPath = execPath;
      vi.unstubAllEnvs();
      warn.mockRestore();
    }
  });

  it('parses the bundled Node probe output', () => {
    expect(parseNodeProbe('22.24.0|undefined')).toEqual({ version: '22.24.0', float16Array: false });
    expect(parseNodeProbe('24.24.0|function')).toEqual({ version: '24.24.0', float16Array: true });
    expect(parseNodeProbe('bun|function')).toEqual({ version: null, float16Array: true });
    expect(parseNodeProbe('')).toEqual({ version: null, float16Array: false });
  });

  it('does not add the Float16Array flag for a Node that has it by default', () => {
    const probe = () => ({ version: '24.24.0', float16Array: true, float16ArrayWithFlag: true });

    expect(bundledOpenCodeServerLaunch('serve.mjs', () => '/fake/node24', probe).args)
      .toEqual(['--title=OpenCode', 'serve.mjs']);
  });

  it('resolves the bundled OpenCode server from Electron resourcesPath', () => {
    const bundledEntry = createBundledServer();
    process.env.PATH = createTempDir('openchamber-empty-path-');
    delete process.env.OPENCHAMBER_BUNDLED_OPENCODE_SERVER_DIR;
    delete process.env.OPENCODE_BINARY;
    const emptyHome = createTempDir('openchamber-empty-home-');
    const { runtime, state } = createRuntime({}, {
      spawnSync: () => ({ status: 1, stdout: '', stderr: '' }),
      homedir: () => emptyHome,
    });

    expect(runtime.resolveOpencodeCliPath()).toBe(bundledEntry);
    expect(state.resolvedOpencodeBinarySource).toBe('bundled');
  });

  itIf(process.platform === 'darwin')('rejects known macOS OpenCode app bundle executable paths', async () => {
    const { runtime } = createRuntime({ opencodeBinary: '/Applications/OpenCode.app/Contents/MacOS/OpenCode' });

    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).rejects.toMatchObject({
      code: 'OPENCODE_BINARY_INVALID',
      message: expect.stringContaining('macOS desktop app bundle'),
    });
  });

  // An in-place update keeps the first installer's folder name, so a Desktop
  // install is not always in Programs\OpenCode.
  it.each(['OpenCode', '@opencode-aidesktop'])('rejects the Windows OpenCode desktop app installed in Programs\\%s', async (folder) => {
    setPlatform('win32');
    const desktopBinary = createWindowsDesktopInstall(folder);
    const { runtime } = createRuntime({ opencodeBinary: desktopBinary });

    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).rejects.toMatchObject({
      code: 'OPENCODE_BINARY_INVALID',
      message: expect.stringContaining('Windows desktop app install'),
    });
  });

  it('accepts the opencode CLI shipped inside a Windows desktop app install', async () => {
    setPlatform('win32');
    const desktopBinary = createWindowsDesktopInstall('@opencode-aidesktop');
    const cliBinary = path.join(path.dirname(desktopBinary), 'resources', 'opencode-cli.exe');
    fs.writeFileSync(cliBinary, '');
    const { runtime } = createRuntime({ opencodeBinary: cliBinary });

    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).resolves.toBe(cliBinary);
  });

  it('bounds every login-shell probe and falls through when one overruns', () => {
    setPlatform('darwin');
    process.env.PATH = createTempDir('openchamber-empty-path-');
    process.env.SHELL = '/bin/zsh';
    delete process.env.OPENCODE_BINARY;
    const shellCalls = [];
    const { runtime, state } = createRuntime({}, {
      homedir: () => createTempDir('openchamber-empty-home-'),
      // This machine has a brew-installed opencode at one of the well-known
      // absolute fallbacks; an empty list keeps the fall-through assertion
      // about the probes themselves, not about what the developer installed.
      wellKnownOpencodePaths: [],
      spawnSync: (command, args, options) => {
        shellCalls.push({ command, args, options });
        // What spawnSync reports when `timeout` fires: no status, an error.
        return { status: null, signal: 'SIGTERM', error: new Error('spawnSync ETIMEDOUT'), stdout: '', stderr: '' };
      },
    });
    // createRuntime seeds the cache to `null`, which skips probing. Clear it
    // so this test actually runs the login-shell snapshot. CLI fallbacks such
    // as /opt/homebrew/bin/opencode are a later, separate lookup.
    state.cachedLoginShellEnvSnapshot = undefined;

    expect(runtime.getLoginShellEnvSnapshot()).toBeNull();
    expect(shellCalls.length).toBeGreaterThan(0);
    for (const call of shellCalls) {
      expect(call.args).toContain('-lic');
      expect(call.options.timeout).toBe(5_000);
    }
  });

  it('bounds every Windows startup probe and falls through when one overruns', () => {
    setPlatform('win32');
    process.env.LOCALAPPDATA = createTempDir('openchamber-localappdata-');
    process.env.PATH = createTempDir('openchamber-empty-path-');
    process.env.SystemRoot = createTempDir('openchamber-empty-systemroot-');
    delete process.env.OPENCODE_BINARY;
    const calls = [];
    const { runtime, state } = createRuntime({}, {
      homedir: () => createTempDir('openchamber-empty-home-'),
      spawnSync: (command, args, options) => {
        calls.push({ command, args, options });
        return { status: null, signal: 'SIGTERM', error: new Error('spawnSync ETIMEDOUT'), stdout: '', stderr: '' };
      },
    });

    // Not probed yet, so the registry probes run too.
    state.cachedLoginShellEnvSnapshot = undefined;
    expect(runtime.getLoginShellEnvSnapshot()).toEqual({ PATH: process.env.PATH });
    expect(runtime.resolveOpencodeCliPath()).toBeNull();
    expect(calls.some((call) => call.command === 'where')).toBe(true);
    expect(calls.some((call) => call.command.endsWith('reg.exe'))).toBe(true);
    for (const call of calls) {
      expect(call.options.timeout).toBe(10_000);
    }
  });

  it('puts the Windows registry PATH before the process PATH and expands only REG_EXPAND_SZ', () => {
    setPlatform('win32');
    const processPath = createTempDir('openchamber-process-path-');
    process.env.PATH = processPath;
    process.env.SystemRoot = 'C:\\Windows';
    const machineOutput = [
      '',
      'HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment',
      '    Path    REG_EXPAND_SZ    %SystemRoot%\\system32;C:\\Program Files\\Git\\cmd;%NOT_SET_HERE%\\bin',
      '',
      '',
    ].join('\r\n');
    const userOutput = 'HKEY_CURRENT_USER\\Environment\r\n    Path    REG_SZ    C:\\literal\\%SystemRoot%\r\n';
    const { runtime, state } = createRuntime({}, {
      spawnSync: (command, args) => {
        expect(command).toBe('C:\\Windows\\System32\\reg.exe');
        if (args[1].startsWith('HKCU')) return { status: 0, stdout: userOutput };
        return { status: 0, stdout: machineOutput };
      },
    });
    state.cachedLoginShellEnvSnapshot = undefined;

    expect(runtime.getLoginShellEnvSnapshot()).toEqual({
      PATH: ['C:\\Windows\\system32;C:\\Program Files\\Git\\cmd;%NOT_SET_HERE%\\bin', 'C:\\literal\\%SystemRoot%', processPath].join(path.delimiter),
    });
  });

  it('does not auto-detect the Windows OpenCode desktop app as a CLI', () => {
    setPlatform('win32');
    process.env.OPENCODE_BINARY = createWindowsDesktopInstall('@opencode-aidesktop');
    process.env.PATH = createTempDir('openchamber-empty-path-');
    process.env.SystemRoot = createTempDir('openchamber-empty-systemroot-');
    const { runtime } = createRuntime({}, {
      spawnSync: () => ({ status: 1, stdout: '', stderr: '' }),
    });

    expect(runtime.resolveOpencodeCliPath()).toBeNull();
  });

  it('skips Windows OpenCode desktop app entries returned by where.exe', () => {
    setPlatform('win32');
    const desktopBinary = createWindowsDesktopInstall('@opencode-aidesktop');
    const cliBinary = path.join(createTempDir('openchamber-cli-'), 'opencode.exe');
    fs.writeFileSync(cliBinary, '');
    process.env.PATH = createTempDir('openchamber-empty-path-');
    process.env.SystemRoot = createTempDir('openchamber-empty-systemroot-');
    delete process.env.OPENCODE_BINARY;
    const { runtime, state } = createRuntime({}, {
      spawnSync: () => ({ status: 0, stdout: `${desktopBinary}\r\n${cliBinary}\r\n`, stderr: '' }),
    });

    expect(runtime.resolveOpencodeCliPath()).toBe(cliBinary);
    expect(state.resolvedOpencodeBinarySource).toBe('where');
  });

  it('rejects WSL settings in strict mode', async () => {
    setPlatform('win32');
    const dir = createTempDir('openchamber-no-wsl-');
    process.env.PATH = dir;
    process.env.SystemRoot = dir;
    process.env.WSL_BINARY = path.join(dir, 'missing-wsl.exe');
    process.env.OPENCHAMBER_WSL_BINARY = path.join(dir, 'missing-openchamber-wsl.exe');
    const { runtime } = createRuntime({ opencodeBinary: 'wsl:/usr/local/bin/opencode' });

    await expect(runtime.applyOpencodeBinaryFromSettings({ strict: true })).rejects.toMatchObject({
      message: expect.stringContaining('uses WSL'),
    });
  });

  it('does not auto-detect OpenCode from WSL fallback paths', () => {
    setPlatform('win32');
    const dir = createTempDir('openchamber-wsl-opencode-');
    const wslBinary = path.join(dir, 'wsl.exe');
    fs.writeFileSync(wslBinary, '');
    process.env.PATH = dir;
    process.env.SystemRoot = dir;
    process.env.WSL_BINARY = wslBinary;
    delete process.env.OPENCODE_BINARY;

    const calls = [];
    const spawnSyncMock = (command, args) => {
      calls.push({ command, args });
      if (command === 'where') {
        return { status: 1, stdout: '', stderr: '' };
      }
      if (command === wslBinary) {
        return { status: 0, stdout: '/home/alice/.opencode/bin/opencode\n', stderr: '' };
      }
      return { status: 1, stdout: '', stderr: '' };
    };
    const { runtime, state } = createRuntime({}, { spawnSync: spawnSyncMock });

    expect(runtime.resolveOpencodeCliPath()).toBeNull();
    expect(state.useWslForOpencode).toBe(false);
    expect(state.resolvedWslBinary).toBeNull();
    expect(state.resolvedWslOpencodePath).toBeNull();
    expect(state.resolvedOpencodeBinarySource).toBeNull();

    const wslCall = calls.find((call) => call.command === wslBinary);
    expect(wslCall).toBeUndefined();
  });

  it('launches Windows cmd shims through cmd call without embedded quotes', () => {
    setPlatform('win32');
    process.env.ComSpec = 'C:\\Windows\\System32\\cmd.exe';
    const dir = createTempDir('openchamber-opencode-cmd-');
    const shim = path.join(dir, 'opencode.cmd');
    fs.writeFileSync(shim, '@echo off\r\nexit /b 0\r\n');
    const { runtime } = createRuntime({});

    expect(runtime.resolveManagedOpenCodeLaunchSpec(shim)).toEqual({
      binary: 'C:\\Windows\\System32\\cmd.exe',
      args: ['/d', '/s', '/c', 'call', shim],
      wrapperType: 'cmd-wrapper',
    });
  });

  it('resolves an npm-installed OpenCode 2.x cmd shim to its packaged Windows executable', () => {
    setPlatform('win32');
    const npmDir = createTempDir('openchamber-opencode-npm-v2-');
    const shim = path.join(npmDir, 'opencode.cmd');
    const nativeBinary = path.join(npmDir, 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
    fs.mkdirSync(path.dirname(nativeBinary), { recursive: true });
    fs.writeFileSync(nativeBinary, '');
    fs.writeFileSync(shim, '@ECHO off\r\n"%dp0%\\node_modules\\@opencode\\cli\\bin\\opencode.exe" %*\r\n');
    const { runtime } = createRuntime({});

    expect(runtime.resolveManagedOpenCodeLaunchSpec(shim)).toEqual({
      binary: nativeBinary,
      args: [],
      wrapperType: 'native-wrapper',
    });
  });

  it('resolves npm OpenCode cmd shims to the packaged Windows executable', () => {
    setPlatform('win32');
    const npmDir = createTempDir('openchamber-opencode-npm-');
    const shim = path.join(npmDir, 'opencode.cmd');
    const nativeBinary = path.join(npmDir, 'node_modules', 'opencode-ai', 'bin', 'opencode.exe');
    fs.mkdirSync(path.dirname(nativeBinary), { recursive: true });
    fs.writeFileSync(nativeBinary, '');
    fs.writeFileSync(shim, '@ECHO off\r\n"%dp0%\\node_modules\\opencode-ai\\bin\\opencode.exe" %*\r\n');
    const { runtime } = createRuntime({});

    expect(runtime.resolveManagedOpenCodeLaunchSpec(shim)).toEqual({
      binary: nativeBinary,
      args: [],
      wrapperType: 'native-wrapper',
    });
  });
});

describe('resolveGitBinaryForSpawn', () => {
  const originalGitBinary = process.env.GIT_BINARY;
  const originalOpenChamberGitBinary = process.env.OPENCHAMBER_GIT_BINARY;
  afterEach(() => {
    if (originalGitBinary === undefined) delete process.env.GIT_BINARY;
    else process.env.GIT_BINARY = originalGitBinary;
    if (originalOpenChamberGitBinary === undefined) delete process.env.OPENCHAMBER_GIT_BINARY;
    else process.env.OPENCHAMBER_GIT_BINARY = originalOpenChamberGitBinary;
  });

  it.each(['linux', 'darwin'])('uses an executable override on %s and PATH git otherwise', (platform) => {
    setPlatform(platform);
    delete process.env.GIT_BINARY;
    const { runtime } = createRuntime({}, { isExecutable: (candidate) => candidate === '/opt/git/bin/git' });

    process.env.OPENCHAMBER_GIT_BINARY = '/opt/git/bin/git';
    expect(runtime.resolveGitBinaryForSpawn()).toBe('/opt/git/bin/git');
    process.env.OPENCHAMBER_GIT_BINARY = '/missing/git';
    expect(runtime.resolveGitBinaryForSpawn()).toBe('git');
    delete process.env.OPENCHAMBER_GIT_BINARY;
    process.env.GIT_BINARY = '/opt/git/bin/git';
    expect(runtime.resolveGitBinaryForSpawn()).toBe('/opt/git/bin/git');
  });

  it('keeps the first Windows resolution', () => {
    setPlatform('win32');
    delete process.env.GIT_BINARY;
    const { runtime } = createRuntime({}, { isExecutable: (candidate) => candidate.startsWith('C:\\Git') });

    process.env.OPENCHAMBER_GIT_BINARY = 'C:\\Git\\git.exe';
    expect(runtime.resolveGitBinaryForSpawn()).toBe('C:\\Git\\git.exe');
    process.env.OPENCHAMBER_GIT_BINARY = 'C:\\Git\\other.exe';
    expect(runtime.resolveGitBinaryForSpawn()).toBe('C:\\Git\\git.exe');
  });
});
