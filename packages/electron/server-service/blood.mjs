import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { answerHostCalls, launchBloodChild } from '../../server-blood/host/controller.mjs';
import { bloodPlatform } from '../blood-platform.mjs';
import { checkWindowsFiles } from '../scripts/windows-executable.mjs';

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

export function desktopShellEnvironment(source, platform = process.platform) {
  const windows = platform === 'win32';
  const paths = windows ? path.win32 : path.posix;
  const appDir = platform === 'linux' && source.APPDIR ? paths.resolve(source.APPDIR) : null;
  const entries = (source.PATH || '').split(paths.delimiter).filter(entry => {
    if (!paths.isAbsolute(entry)) return false;
    if (!appDir) return true;
    const dir = paths.resolve(entry);
    return dir !== appDir && dir !== `${appDir}/usr/sbin`;
  });
  const env = {};
  if (entries.length) env.OPENCHAMBER_TERMINAL_PATH = entries.join(paths.delimiter);
  const names = windows
    ? ['SystemDrive', 'windir', 'PATHEXT', 'USERNAME', 'HOMEDRIVE', 'HOMEPATH', 'ProgramFiles', 'ProgramFiles(x86)', 'PSModulePath']
    : ['USER', 'LOGNAME', 'LC_CTYPE', 'TMPDIR'];
  for (const key of [...names, 'LANG', 'SHELL', 'OPENCHAMBER_TERMINAL_SHELL']) {
    if (source[key]) env[key] = source[key];
  }
  return env;
}

export function desktopEnvironment({ directory, root, profile, version, windowChannel, bundled }, { desktopClientToken, uiPassword, onDesktopNotification, desktopUpdater, desktopSshForward, lanActive, lanBlockedReason }) {
  const env = {
    ...desktopShellEnvironment(process.env),
    HOME: os.homedir(), PATH: '/usr/bin:/bin',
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
  };
  if (process.platform === 'win32') {
    const system = process.env.SystemRoot;
    if (!system || !path.isAbsolute(system)) throw new Error('Missing Windows system directory');
    env.PATH = `${path.join(system, 'System32')};${system}`;
    env.SystemRoot = system;
    env.USERPROFILE = env.HOME;
    env.ComSpec = path.join(system, 'System32', 'cmd.exe');
    for (const key of ['TEMP', 'TMP', 'APPDATA', 'LOCALAPPDATA', 'ProgramData']) {
      if (process.env[key]) env[key] = process.env[key];
    }
  }
  for (const key of ['XDG_CONFIG_HOME', 'XDG_CACHE_HOME', 'XDG_DATA_HOME', 'XDG_STATE_HOME',
    'OPENCHAMBER_ENTERPRISE_MODE', 'OPENCHAMBER_ALLOW_NETWORK_ACCESS',
    'OPENCHAMBER_ACCOUNT_API_URL', 'OPENCHAMBER_ACCOUNT_RELAY_URL']) {
    if (process.env[key]) env[key] = process.env[key];
  }
  if (version === 'verify' && process.env.OPENCHAMBER_VERIFY_GUARD_LOG && process.env.NODE_OPTIONS) {
    env.VERIFY_GUARD_LOG = process.env.OPENCHAMBER_VERIFY_GUARD_LOG;
    env.NODE_OPTIONS = process.env.NODE_OPTIONS;
  }
  return env;
}

function windowChannel(socket, { onDesktopNotification, onWindowTrusted }) {
  let pending;
  let buffer = '';
  const fail = () => {
    pending?.reject(new Error('Blood desktop channel disconnected'));
    socket.destroy();
  };
  socket.on('error', fail);
  socket.on('close', fail);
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
  return async (token) => {
    requireBloodWindow(token);
    if (pending || socket.destroyed) throw new Error('Blood desktop channel unavailable');
    const timer = setTimeout(fail, 4000);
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

export function desktopHostCalls({ desktopUpdater, desktopSshForward }, restartDelayMs = RESTART_DELAY_MS) {
  if (!desktopUpdater && !desktopSshForward) return undefined;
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
  if (windows) {
    const sums = await fs.promises.readFile(path.join(root, 'SHA256SUMS'), 'utf8');
    await checkWindowsFiles(root, process.arch, sums, ['bin', 'lib', 'libexec']);
  }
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
    version: appVersion, ipc: {}, startTimeoutMs: 25000, nativeVoice: true,
    windowChannel: options.service || options.onDesktopNotification ? (socket) => windowChannel(socket, options) : undefined,
  };
  if (config.windowChannel) config.hostCalls = desktopHostCalls(options);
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
