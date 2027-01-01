import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { answerHostCalls, launchBloodChild } from '../../server-blood/host/controller.mjs';
import { bloodPlatform } from '../blood-platform.mjs';

export function desktopBloodRoot({ packaged, resourcesPath }, env = process.env) {
  const root = packaged ? path.join(resourcesPath, 'openchamber-native') : env.OPENCHAMBER_DESKTOP_BLOOD_ROOT;
  if (!root || (packaged && !fs.existsSync(root))) return null;
  if (!path.isAbsolute(root) || !['x64', 'arm64'].includes(process.arch)) {
    throw new Error('Desktop Blood requires an absolute x64 or arm64 distribution path');
  }
  fs.accessSync(path.join(root, bloodPlatform().launcher), fs.constants.X_OK);
  return fs.realpathSync(root);
}

export function bloodLaunchIdentity(root, directory) {
  return createHash('sha256').update(root).update('\0').update(directory)
    .update(fs.readFileSync(path.join(root, 'SHA256SUMS'))).digest('hex');
}

export function requireBloodWindow(token) {
  if (typeof token !== 'string' || !/^oc_client_desktop_[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new Error('Not a desktop window token');
  }
}

export function checkBloodConfig({ bindHost, uiPassword, lanActive }) {
  if (bindHost === '127.0.0.1' && !lanActive) return;
  if (bindHost !== '0.0.0.0' || lanActive !== true || !uiPassword?.trim()) {
    throw new Error('Desktop LAN access requires opt-in and a UI password');
  }
}

// Names the launch decides itself. A value inherited from a terminal of another OpenChamber must not reach the server.
const LAUNCH_NAME = /^(OPENCHAMBER_(LOCAL|EMBEDDED|SERVICE|DESKTOP|HANDOFF|UPDATE_OWNER|UI_PASSWORD|TERMINAL_PATH|RUNTIME|VERSION|DATA_DIR|INJECTED_ENV|DOCKER|FOREGROUND_BIND|GLOBAL_NPM)(_|$)|(ELECTRON_RUN_AS_NODE|NODE_CHANNEL_FD|ARGV0)$)/i;

// As stripAppImageLauncherEnv in host-shared, which the packaged smoke check cannot import: it runs this file unbundled.
const APPIMAGE_ENTRIES = {
  PATH: ['', '/usr/sbin'], LD_LIBRARY_PATH: ['/usr/lib'],
  GSETTINGS_SCHEMA_DIR: ['/usr/share/glib-2.0/schemas'], XDG_DATA_DIRS: ['/usr/share'],
};

function stripAppImage(env) {
  if (!env.APPDIR) return;
  const appDir = path.posix.resolve(env.APPDIR);
  for (const [name, folders] of Object.entries(APPIMAGE_ENTRIES)) {
    if (env[name] === undefined) continue;
    const added = folders.map((folder) => appDir + folder);
    const kept = env[name].split(':').filter((entry) => entry && entry !== './share' && !added.includes(path.posix.resolve(entry)));
    if (kept.length) env[name] = kept.join(':');
    else delete env[name];
  }
}

const SHELL_OWN = new Set(['PWD', 'OLDPWD', 'SHLVL', '_']);

// What the user's own programs get: the environment of the app, then what only the login shell knows, with the folders
// of both paths. The app alone leaves out the shell's path when its own already looks like the user's.
export function desktopShellEnvironment(source, platform = process.platform, loginShell = null) {
  const windows = platform === 'win32';
  const paths = windows ? path.win32 : path.posix;
  const env = {};
  const spelled = new Map();
  const add = (name, value) => {
    // Windows reads names without letter case, and two spellings of one name would reach the server.
    const key = windows ? name.toUpperCase() : name;
    if (!value && spelled.has(key)) return;
    if (!spelled.has(key)) spelled.set(key, key === 'PATH' ? 'PATH' : name);
    env[spelled.get(key)] ||= value;
  };
  const refused = (name) => LAUNCH_NAME.test(name);
  // What another launch of OpenChamber set for itself is not a choice of the person.
  const injected = new Set((source.OPENCHAMBER_INJECTED_ENV ?? '').split(','));
  for (const [name, value] of Object.entries(source)) if (value !== undefined && !refused(name) && !injected.has(name)) add(name, value);
  const shell = Object.entries(loginShell ?? {}).filter(([name]) => !refused(name) && !SHELL_OWN.has(name));
  for (const [name, value] of shell) if (name.toUpperCase() !== 'PATH') add(name, value);
  const shellPath = shell.find(([name]) => name === 'PATH' || (windows && name.toUpperCase() === 'PATH'))?.[1];
  if (shellPath) env.PATH = [...new Set(`${shellPath}${paths.delimiter}${env.PATH ?? ''}`.split(paths.delimiter))].join(paths.delimiter);
  if (platform === 'linux') stripAppImage(env);
  const entries = (env.PATH || '').split(paths.delimiter).filter((entry) => paths.isAbsolute(windows ? entry.replace(/^"/, '') : entry));
  if (entries.length) {
    env.PATH = entries.join(paths.delimiter);
    env.OPENCHAMBER_TERMINAL_PATH = env.PATH;
  } else delete env.PATH;
  return env;
}

export function desktopEnvironment({ directory, root, profile, version, windowChannel, bundled, loginShellEnv }, { desktopClientToken, uiPassword, onDesktopNotification, desktopUpdater, desktopSshForward, lanActive, lanBlockedReason }, source = process.env, platform = process.platform) {
  const windows = platform === 'win32';
  const env = desktopShellEnvironment(source, platform, loginShellEnv);
  const set = (values) => {
    for (const [name, value] of Object.entries(values)) {
      if (windows) for (const key of Object.keys(env)) if (key.toUpperCase() === name.toUpperCase()) delete env[key];
      env[name] = value;
    }
  };
  set({
    HOME: os.homedir(),
    OPENCHAMBER_RUNTIME: 'desktop',
    OPENCHAMBER_VERSION: version,
    OPENCHAMBER_LOCAL_PERSISTENT: '1',
    OPENCHAMBER_LOCAL_DICTATION: 'native',
    OPENCHAMBER_LOCAL_DESKTOP_VOICE: 'embedded',
    ...(bundled && { OPENCHAMBER_LOCAL_OPENCODE_BINARY: bundled }),
    OPENCHAMBER_DATA_DIR: profile,
    OPENCHAMBER_LOCAL_DIRECTORY: directory,
    OPENCHAMBER_LOCAL_DIST: path.join(root, 'dist'),
    OPENCHAMBER_LOCAL_TOKEN: windowChannel ? `oc_client_desktop_${randomBytes(32).toString('base64url')}` : desktopClientToken,
    ...(windowChannel && { OPENCHAMBER_LOCAL_DESKTOP_CHANNEL: '3' }),
    ...(onDesktopNotification && { OPENCHAMBER_DESKTOP_NOTIFY: 'true' }),
    ...(windowChannel && desktopUpdater && { OPENCHAMBER_EMBEDDED_UPDATES: '1' }),
    ...(windowChannel && desktopSshForward && { OPENCHAMBER_EMBEDDED_FORWARD: '1' }),
    OPENCHAMBER_LOCAL_UI_PASSWORD: uiPassword || '',
    ...(lanActive && { OPENCHAMBER_DESKTOP_LAN_ACCESS_ACTIVE: 'true' }),
    ...(lanBlockedReason && { OPENCHAMBER_DESKTOP_LAN_ACCESS_BLOCKED_REASON: lanBlockedReason }),
  });
  if (windows) {
    const system = Object.entries(source).find(([name]) => name.toUpperCase() === 'SYSTEMROOT')?.[1];
    if (!system || !path.win32.isAbsolute(system)) throw new Error('Missing Windows system directory');
    set({
      SystemRoot: system,
      USERPROFILE: env.HOME,
      ComSpec: path.win32.join(system, 'System32', 'cmd.exe'),
    });
    env.PATH ??= `${path.win32.join(system, 'System32')};${system}`;
  } else env.PATH ??= '/usr/bin:/bin';
  const noProxy = 'localhost,127.0.0.1';
  if (windows) {
    if (!Object.keys(env).some((name) => name.toUpperCase() === 'NO_PROXY' && env[name])) set({ NO_PROXY: noProxy });
  } else for (const name of ['NO_PROXY', 'no_proxy']) env[name] ||= noProxy;
  if (version === 'verify' && source.OPENCHAMBER_VERIFY_GUARD_LOG && source.NODE_OPTIONS) {
    env.VERIFY_GUARD_LOG = source.OPENCHAMBER_VERIFY_GUARD_LOG;
  }
  return env;
}

const run = promisify(execFile);
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};

// Background servers of `openchamber serve` that do not sign their place in the profile: the Node version and builds
// that held the profile alone. This version cannot work next to them, so they go on as this version, on the same port
// with the same password. One in a terminal or under a service manager stays, and the start names it.
export async function restartOlderServers({ root, profile, env, platform = process.platform, settleMs = 1000, log = () => {} }) {
  const command = path.join(root, 'bin', 'openchamber');
  // Windows cannot replace a program that runs from the app's folder. An AppImage's folder ends with the app.
  if (platform === 'win32' || env.APPDIR || !fs.existsSync(command)) return [];
  const names = (folder) => {
    try {
      return fs.readdirSync(folder);
    } catch {
      return [];
    }
  };
  if (!names(path.join(profile, 'run')).some((name) => /^openchamber-\d+\.(pid|json)$/.test(name))) return [];
  const folder = (pid) => {
    try {
      return fs.realpathSync(`/proc/${pid}/cwd`);
    } catch {
      return os.homedir();
    }
  };
  const ask = async (args, timeout, cwd = os.homedir()) => JSON.parse((await run(command, [...args, '--json'],
    { cwd, env: { ...env, OPENCHAMBER_DATA_DIR: profile }, timeout, maxBuffer: 1 << 20 })).stdout);
  const older = async () => {
    const { instances = [] } = await ask(['status'], 10_000);
    const signed = new Set(names(profile).filter((name) => /^(server-\d+\.)?server\.json$/.test(name))
      .map((name) => readJson(path.join(profile, name))?.pid));
    return instances.filter((one) => one.launchMode === 'daemon' && !signed.has(one.pid));
  };
  const done = [];
  try {
    if (!(await older()).length) return done;
    // A server that starts right now signs a moment later.
    await new Promise((resolve) => { setTimeout(resolve, settleMs); });
    for (const { port, pid } of await older()) {
      log(`Restarting an older server on port ${port} (process ${pid}) with this version`);
      const { results = [] } = await ask(['restart', '--port', String(port)], 40_000, folder(pid));
      if (results.some((one) => one.ok)) done.push(port);
      else log(`The older server on port ${port} could not be restarted`);
    }
  } catch (error) {
    log(`Older servers were not restarted: ${[error?.stdout, error?.stderr, error?.message].find((text) => text?.trim())?.trim()}`);
  }
  return done;
}

// What the server says when it may not share the profile.
export const profileTaken = (error) => /Another server already uses [^\n]*/.exec(String(error?.message ?? error))?.[0] ?? null;

// The app waits 60 seconds for its service. The reason of a failure has to fit in before that.
const START_TIMEOUT_MS = 55_000;
// A server busy with its first work, as on a cold disk, answers the window late.
const WINDOW_TIMEOUT_MS = 25_000;

function windowChannel(socket, { onDesktopNotification, onWindowTrusted }) {
  let pending;
  let buffer = '';
  const fail = (reason = 'Blood desktop channel disconnected') => {
    pending?.reject(new Error(reason));
    socket.destroy();
  };
  socket.on('error', () => fail());
  socket.on('close', () => fail());
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    buffer += chunk;
    while (buffer.length) {
      if (buffer[0] === '1') {
        if (!pending) return fail();
        buffer = buffer.slice(1);
        onWindowTrusted?.();
        pending.resolve();
        pending = null;
        continue;
      }
      if (!onDesktopNotification || buffer[0] !== '{') return fail();
      const end = buffer.indexOf('\n');
      if (end > 65536 || (end < 0 && buffer.length > 65536)) return fail();
      if (end < 0) return;
      let frame;
      try {
        frame = JSON.parse(buffer.slice(0, end));
      } catch {
        return fail();
      }
      buffer = buffer.slice(end + 1);
      if (frame?.type !== 'openchamber:notification' || typeof frame.properties?.title !== 'string') return fail();
      const { desktopNotificationDelivered, desktopStdoutActive, ...payload } = frame.properties;
      try {
        onDesktopNotification(payload);
      } catch {
      }
    }
  });
  return async (token, timeoutMs = WINDOW_TIMEOUT_MS) => {
    requireBloodWindow(token);
    if (pending || socket.destroyed) throw new Error('Blood desktop channel unavailable');
    const timer = setTimeout(() => fail(`Blood did not answer the window in ${Math.round(timeoutMs / 1000)} seconds`), timeoutMs);
    try {
      await new Promise((resolve, reject) => {
        pending = { resolve, reject };
        socket.write(token);
      });
    } finally {
      clearTimeout(timer);
      pending = null;
    }
  };
}

// Long enough for the answer to reach the browser that asked for the update.
const RESTART_DELAY_MS = 1000;

export function desktopHostCalls({ desktopUpdater, desktopSshForward, getDesktopRuntimeConfig }, restartDelayMs = RESTART_DELAY_MS) {
  if (!desktopUpdater && !desktopSshForward && !getDesktopRuntimeConfig) return undefined;
  let restartError = null;
  const restart = async () => {
    try {
      await desktopUpdater.restart();
    } catch (error) {
      restartError = error instanceof Error ? error.message : 'Failed to restart after desktop update';
      console.error('Failed to restart after desktop update:', error);
    }
  };
  return (stream) => answerHostCalls(stream, {
    forward: desktopSshForward,
    runtime: getDesktopRuntimeConfig,
    updater: desktopUpdater && {
      check: () => desktopUpdater.check(),
      install: () => {
        restartError = null;
        return desktopUpdater.install();
      },
    },
    restartError: () => restartError,
    installed: () => { setTimeout(restart, restartDelayMs); },
  });
}

export async function startDesktopBlood(launch, options) {
  requireBloodWindow(options.desktopClientToken);
  checkBloodConfig({ bindHost: options.host, uiPassword: options.uiPassword, lanActive: options.lanActive });
  const { bloodRoot: root, settingsPath, opencodeCwd, userDataDir, appVersion } = launch;
  const platform = bloodPlatform();
  const windows = process.platform === 'win32';
  const binary = path.join(root, windows ? 'libexec/server.exe' : platform.launcher);
  let bundled;
  if (windows) {
    bundled = path.join(root, 'libexec', 'opencode-server', platform.core);
    fs.accessSync(bundled, fs.constants.X_OK);
  } else if (launch.packaged && root === path.join(launch.resourcesPath, 'openchamber-native')) {
    const dir = path.join(launch.resourcesPath, 'opencode-server');
    const cli = path.join(launch.resourcesPath, 'opencode-cli');
    if (process.platform === 'darwin') {
      const core = path.join(root, 'libexec', 'opencode-server');
      bundled = path.join(core, 'serve.mjs');
      fs.accessSync(bundled, fs.constants.R_OK);
      fs.accessSync(path.join(core, 'node'), fs.constants.X_OK);
    } else if (process.platform === 'linux' && fs.existsSync(cli)) {
      bundled = path.join(cli, 'opencode');
      fs.accessSync(bundled, fs.constants.X_OK);
    } else if (fs.existsSync(dir)) {
      bundled = path.join(dir, platform.core);
      fs.accessSync(bundled, fs.constants.X_OK);
      fs.accessSync(path.join(dir, 'serve.mjs'), fs.constants.R_OK);
    }
  }
  fs.accessSync(binary, fs.constants.X_OK);
  fs.accessSync(path.join(root, 'dist', 'index.html'), fs.constants.R_OK);
  let directory = opencodeCwd;
  if (!directory || directory === os.homedir()) {
    directory = path.join(userDataDir, 'blood-workspace');
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    if (!fs.lstatSync(directory).isDirectory()) throw new Error('Invalid desktop workspace');
  }
  const config = {
    binary, root, bundled, directory: fs.realpathSync(directory), profile: path.dirname(settingsPath),
    version: appVersion, ipc: {}, loginShellEnv: launch.loginShellEnv, startTimeoutMs: START_TIMEOUT_MS, nativeVoice: true,
    onLine: options.onLine,
    windowChannel: options.service || options.onDesktopNotification ? (socket) => windowChannel(socket, options) : undefined,
  };
  if (config.windowChannel) config.hostCalls = desktopHostCalls(options);
  const began = Date.now();
  await restartOlderServers({ root, profile: config.profile, log: options.onLine, env: {
    ...desktopShellEnvironment(process.env, process.platform, launch.loginShellEnv), HOME: os.homedir(),
    ...(process.env.APPDIR && { APPDIR: process.env.APPDIR }),
    ...(bundled && { OPENCHAMBER_LOCAL_OPENCODE_BINARY: bundled }),
  } });
  config.startTimeoutMs = Math.max(10_000, START_TIMEOUT_MS - (Date.now() - began));
  const child = await launchBloodChild(config, options, desktopEnvironment);
  return withDesktopWork(child, options.desktopClientToken, options.signal);
}

export function withDesktopWork(child, initialToken, signal) {
  let token = initialToken;
  let generation = new AbortController();
  const end = () => generation.abort();
  child.closed.then(end, end);

  const read = async () => {
    const current = generation.signal;
    if (current.aborted || signal?.aborted) return null;
    try {
      const response = await fetch(`http://127.0.0.1:${child.getPort()}/api/desktop/idle`, {
        headers: { authorization: `Bearer ${token}` },
        redirect: 'error',
        signal: AbortSignal.any([current, AbortSignal.timeout(12_000), ...(signal ? [signal] : [])]),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return null;
      }
      const snapshot = await response.json();
      if (current.aborted || signal?.aborted || !['idle', 'busy', 'unknown'].includes(snapshot?.state)) return null;
      if (snapshot.count !== null && (!Number.isSafeInteger(snapshot.count) || snapshot.count < 0)) return null;
      if (snapshot.state === 'idle' && snapshot.count !== 0) return null;
      return snapshot;
    } catch {
      return null;
    }
  };
  return {
    ...child,
    getWorkingSessions: async () => (await read())?.count ?? null,
    getUpdateIdleStatus: async () => ({ state: (await read())?.state ?? 'unknown' }),
    trustDesktopClientToken: async (next) => {
      await child.trustDesktopClientToken(next);
      if (generation.signal.aborted) return;
      generation.abort();
      token = next;
      generation = new AbortController();
    },
    stop: (options) => {
      end();
      return child.stop(options);
    },
  };
}
