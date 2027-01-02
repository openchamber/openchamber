import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PROCESS_TITLES, titleArg, titledExecutable } from '../../host-shared/lib/process-title.js';
import { createServiceConnection } from './client.mjs';
import { buildServiceLaunchEnv, launchKeyFor } from './launch.mjs';
import { INHERITED_DESCRIPTORS_ENV, listInheritableDescriptors } from './inherited-descriptors.mjs';
import { wrapInOwnScope } from './oom-scope.mjs';
import { controlEndpoint, ensureRunDirectory } from './protocol.mjs';
import { endpointAnswers } from './control-server.mjs';
import { writeAgentLaunch } from './login-agent.mjs';

const SERVER_LOG_MAX_BYTES = 5 * 1024 * 1024;
const SERVICE_NODE_ARGS = [titleArg(PROCESS_TITLES.server), '--max-semi-space-size=4', '--heap-growing-percent=50'];
const RESTART_DELAYS_MS = [200, 500, 1_000, 2_000];
const RESTART_WINDOW_MS = 60_000;
const RESTARTS_PER_WINDOW = 10;
const RECOVERY_DEADLINE_MS = 5 * 60_000;
const BOOT_STATUS_TIMEOUT_MS = 1_500;

export const serverServiceSwitch = (env = process.env) => {
  if (env.OPENCHAMBER_DESKTOP_SERVICE === '0') return 'off';
  return env.OPENCHAMBER_DESKTOP_SERVICE === '1' ? 'on' : 'default';
};

export const isServerServiceEnabled = ({ env = process.env, packaged, platform = process.platform }) => {
  const choice = serverServiceSwitch(env);
  if (choice !== 'default') return choice === 'on';
  return Boolean(packaged) && !(platform === 'linux' && env.APPIMAGE);
};

export const stopRunningService = ({ userDataDir, log }) => createServiceConnection({
  userDataDir,
  buildId: '',
  launchKey: '',
  spawnService: () => {
    throw new Error('only stops a running server');
  },
  handlers: {},
  onNotification: () => {},
  log,
}).stopIfRunning();

export const serviceAnswers = (userDataDir) => endpointAnswers(controlEndpoint(userDataDir), { timeoutMs: 300 });

export const resolveServiceEntry = (mainDirectory) => {
  const bundled = path.join(mainDirectory, 'service.mjs');
  return fs.existsSync(bundled) ? bundled : path.join(mainDirectory, 'server-service', 'service.mjs');
};

const MAC_NOTIFIER = path.join('OpenChamber Notifications.app', 'Contents', 'MacOS', 'OpenChamber Notifications');

export const resolveNotifierPath = ({ packaged, resourcesPath, mainDirectory, platform = process.platform }) => {
  if (platform === 'darwin') {
    return packaged
      ? path.join(resourcesPath, '..', 'Helpers', MAC_NOTIFIER)
      : path.join(mainDirectory, 'resources', 'notifier-macos', MAC_NOTIFIER);
  }
  const binary = platform === 'win32' ? 'openchamber-notifier.exe' : 'openchamber-notifier';
  return packaged
    ? path.join(resourcesPath, 'notifier', binary)
    : path.join(mainDirectory, 'resources', 'notifier', binary);
};

const requireBuiltin = createRequire(import.meta.url);

const installedAppIdentity = (resourcesPath) => {
  if (!resourcesPath) return null;
  try {
    const stat = requireBuiltin('original-fs').statSync(path.join(resourcesPath, 'app.asar'));
    return `${stat.dev}:${stat.ino}:${stat.mtimeMs}`;
  } catch {
    return null;
  }
};

export { serviceBuildId } from './build-id.mjs';

const openServerLog = (logsDir) => {
  fs.mkdirSync(logsDir, { recursive: true });
  const logPath = path.join(logsDir, 'server.log');
  if ((fs.statSync(logPath, { throwIfNoEntry: false })?.size ?? 0) > SERVER_LOG_MAX_BYTES) {
    fs.renameSync(logPath, path.join(logsDir, 'server.old.log'));
  }
  return fs.openSync(logPath, 'a');
};

export const spawnServiceProcess = async ({ execPath, entryPath, env, logsDir }) => {
  const launch = await wrapInOwnScope({
    command: titledExecutable(PROCESS_TITLES.server, execPath),
    args: [...SERVICE_NODE_ARGS, entryPath],
    env,
  });
  const logFd = openServerLog(logsDir);
  try {
    const child = spawn(launch.command, launch.args, {
      env: { ...env, [INHERITED_DESCRIPTORS_ENV]: listInheritableDescriptors().join(',') },
      detached: true,
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    });
    child.unref();
    return child;
  } finally {
    fs.closeSync(logFd);
  }
};

const readBootStatusSnapshot = async (port, clientToken) => {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/api/sessions/status`, {
      headers: { Authorization: `Bearer ${clientToken}` },
      signal: AbortSignal.timeout(BOOT_STATUS_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const snapshot = await response.json();
    return snapshot?.complete === true ? snapshot : null;
  } catch {
    return null;
  }
};

const RECOVERY_WAIT_MS = 60_000;

const createRequestGate = (webRequest, port) => {
  const origin = `http://127.0.0.1:${port}`;
  let state = 'holding';
  let settle = () => {};
  const verdict = new Promise((resolve) => {
    settle = resolve;
  });
  webRequest.onBeforeRequest({ urls: [`${origin}/*`, `${origin.replace(/^http/, 'ws')}/*`] }, (_details, callback) => {
    if (state === 'closed') return callback({ cancel: true });
    void verdict.then((allow) => callback(allow ? {} : { cancel: true }));
    return undefined;
  });
  return {
    open: () => {
      if (state !== 'holding') return;
      state = 'open';
      settle(true);
      webRequest.onBeforeRequest(null);
    },
    close: () => {
      state = 'closed';
      settle(false);
    },
  };
};

export const createDesktopServerService = ({
  app,
  BrowserWindow,
  webRequest,
  launch,
  logsDir,
  clientToken,
  getRuntimeConfig,
  onNotification,
  onSessionsNotifiedWithoutMain = () => {},
  updater,
  openSshForward = async () => null,
  onPortChanged,
  onInstallChanged = () => {},
  onGaveUp,
  log,
}) => {
  let current = null;
  let port = null;
  let ending = null;
  let connecting = null;
  let recovery = null;
  let gate = null;
  let ended = null;
  const restarts = [];
  const installedAtStart = launch.packaged ? installedAppIdentity(launch.resourcesPath) : null;

  const pushHostState = () => current?.setHostState({
    focused: BrowserWindow.getAllWindows().some((window) => !window.isDestroyed() && window.isFocused()),
    runtimeConfig: getRuntimeConfig(),
  });

  const finishEnding = (connection) => (ending === 'stop' ? connection.stop() : Promise.resolve(connection.detach()));

  const connect = () => {
    const connection = createServiceConnection({
      userDataDir: launch.userDataDir,
      buildId: launch.buildId,
      launchKey: launchKeyFor(launch.settingsPath, launch.serverConfig, launch),
      spawnService: () => spawnServiceProcess({
        execPath: process.execPath,
        entryPath: launch.entryPath,
        env: buildServiceLaunchEnv(process.env, launch, ensureRunDirectory(launch.userDataDir)),
        logsDir,
      }),
      handlers: {
        'updater.check': () => updater.check(),
        'updater.install': () => updater.install(),
        'updater.restart': () => updater.restart(),
        'sshForward.open': (params) => openSshForward(String(params?.hostId || '')),
      },
      onNotification,
      onClosed: () => onLost(connection),
      log,
    });
    connecting = (async () => {
      const info = await connection.connectOrStart({ bloodToken: launch.bloodRoot ? clientToken : undefined });
      if (ending) {
        await finishEnding(connection);
        throw new Error('the app is quitting');
      }
      if (!launch.bloodRoot) await connection.trustClientToken(clientToken);
      current = connection;
      onSessionsNotifiedWithoutMain(await connection.takeSessionsNotifiedWithoutMain());
      await pushHostState();
      return { info, warm: !connection.startedHere() };
    })().finally(() => {
      connecting = null;
    });
    return connecting;
  };

  const recover = async () => {
    const startedAt = Date.now();
    for (let attempt = 0; !ending; attempt += 1) {
      const now = Date.now();
      while (restarts.length && now - restarts[0] > RESTART_WINDOW_MS) restarts.shift();
      if (restarts.length >= RESTARTS_PER_WINDOW) {
        log.warn('[service] the OpenChamber server crashed more than 10 times in 60 seconds; giving up');
        gate?.close();
        onGaveUp();
        return false;
      }
      if (now - startedAt >= RECOVERY_DEADLINE_MS) {
        log.warn('[service] the OpenChamber server could not be restarted within 5 minutes; giving up');
        gate?.close();
        onGaveUp();
        return false;
      }
      restarts.push(now);
      await delay(RESTART_DELAYS_MS[Math.min(attempt, RESTART_DELAYS_MS.length - 1)]);
      if (ending) return false;
      if (installedAtStart && installedAppIdentity(launch.resourcesPath) !== installedAtStart) {
        log.warn('[service] the installed app changed under the running one; restarting the app instead of the server');
        gate?.close();
        onInstallChanged();
        return false;
      }
      try {
        const { info } = await connect();
        log.info(`[service] reattached to the OpenChamber server (pid ${info.pid})`);
        if (info.port !== port) {
          gate?.close();
          onPortChanged(info.port);
          return false;
        }
        gate?.open();
        gate = null;
        return true;
      } catch (error) {
        log.warn('[service] could not restart the OpenChamber server:', error?.message || error);
      }
    }
    return false;
  };

  const onLost = (connection) => {
    if (connection !== current || ending) return;
    current = null;
    if (recovery) return;
    log.warn('[service] lost the OpenChamber server; restarting it');
    gate ??= createRequestGate(webRequest, port);
    recovery = recover().finally(() => {
      recovery = null;
    });
  };

  const waitForRecovery = async () => {
    const started = Date.now();
    while (!recovery && current && Date.now() - started < RECOVERY_WAIT_MS) await delay(50);
    return recovery ? recovery : Boolean(current);
  };

  const end = async (mode) => {
    ending = mode;
    gate?.close();
    await Promise.allSettled([connecting, recovery]);
    const connection = current;
    current = null;
    ended = connection;
    if (connection) await finishEnding(connection);
  };

  const handle = {
    nativeVoice: Boolean(launch.bloodRoot),
    getPort: () => port,
    getQuitRiskStatus: async () => {
      if (!current) throw new Error('the OpenChamber server is restarting');
      return current.getQuitRiskStatus();
    },
    getUpdateIdleStatus: () => (current ? current.getUpdateIdleStatus() : Promise.resolve({ state: 'unknown' })),
    getManagedOpenCodePreflight: () => (current ? current.getManagedOpenCodePreflight() : Promise.resolve(false)),
    mintOutsideFileGrant: async (filePath, scopes) => {
      if (!current) throw new Error('the OpenChamber server is restarting');
      return current.mintOutsideFileGrant(filePath, scopes);
    },
    getOpenCodeProcessInfo: () => (current ?? ended)?.getOpenCodeProcessInfo() ?? null,
    getServiceStatus: async () => (current ? current.getServiceStatus() : null),
    takeNotificationClick: async (id) => (current ? current.takeNotificationClick(id) : null),
    restart: async () => {
      if (!current) return Boolean(await recovery);
      await current.requestShutdown();
      return waitForRecovery();
    },
    detach: () => end('detach'),
    stop: () => end('stop'),
  };

  app.on('browser-window-focus', () => void pushHostState());
  app.on('browser-window-blur', () => void pushHostState());

  return {
    handle,
    pushHostState,
    start: async () => {
      const { info, warm } = await connect();
      port = info.port;
      if (launch.packaged && process.platform === 'darwin') {
        try {
          writeAgentLaunch({ mainExecutable: process.execPath, launch, logsDir });
        } catch (error) {
          log.warn('[service] could not save the login agent launch:', error?.message || error);
        }
      }
      return { port, bootStatusSnapshot: warm ? await readBootStatusSnapshot(port, clientToken) : null };
    },
  };
};
