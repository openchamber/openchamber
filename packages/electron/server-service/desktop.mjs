import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { PROCESS_TITLES, titleArg } from '@openchamber/web/server/lib/process-title.js';
import { createServiceConnection } from './client.mjs';
import { buildServiceLaunchEnv, launchKeyFor } from './launch.mjs';
import { ensureRunDirectory } from './protocol.mjs';

const SERVER_LOG_MAX_BYTES = 5 * 1024 * 1024;
const SERVICE_NODE_ARGS = [titleArg(PROCESS_TITLES.server), '--max-semi-space-size=4', '--heap-growing-percent=50'];
const RESTART_DELAYS_MS = [1_000, 2_000, 4_000, 8_000];
const RESTART_WINDOW_MS = 5 * 60_000;
const RESTARTS_PER_WINDOW = 5;
const BOOT_STATUS_TIMEOUT_MS = 1_500;

export const isServerServiceEnabled = (env = process.env) => env.OPENCHAMBER_DESKTOP_SERVICE === '1';

export const resolveServiceEntry = (mainDirectory) => {
  const bundled = path.join(mainDirectory, 'service.mjs');
  return fs.existsSync(bundled) ? bundled : path.join(mainDirectory, 'server-service', 'service.mjs');
};

export const serviceBuildId = (appVersion, entryPath) => {
  try {
    return `${appVersion}+${crypto.createHash('sha256').update(fs.readFileSync(entryPath)).digest('hex').slice(0, 12)}`;
  } catch {
    return appVersion;
  }
};

const openServerLog = (logsDir) => {
  fs.mkdirSync(logsDir, { recursive: true });
  const logPath = path.join(logsDir, 'server.log');
  if ((fs.statSync(logPath, { throwIfNoEntry: false })?.size ?? 0) > SERVER_LOG_MAX_BYTES) {
    fs.renameSync(logPath, path.join(logsDir, 'server.old.log'));
  }
  return fs.openSync(logPath, 'a');
};

const spawnServiceProcess = ({ execPath, entryPath, env, logsDir }) => {
  const logFd = openServerLog(logsDir);
  try {
    const child = spawn(execPath, [...SERVICE_NODE_ARGS, entryPath], {
      env,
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

const holdRequestsTo = (webRequest, port) => {
  const origin = `http://127.0.0.1:${port}`;
  let settle = () => {};
  const verdict = new Promise((resolve) => {
    settle = resolve;
  });
  webRequest.onBeforeRequest({ urls: [`${origin}/*`, `${origin.replace(/^http/, 'ws')}/*`] }, (_details, callback) => {
    void verdict.then((allow) => callback(allow ? {} : { cancel: true }));
  });
  return (allow) => {
    settle(allow);
    webRequest.onBeforeRequest(null);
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
  updater,
  onPortChanged,
  onGaveUp,
  log,
}) => {
  let current = null;
  let port = null;
  let stopping = false;
  let releaseHold = null;
  const restarts = [];

  const pushHostState = () => current?.setHostState({
    focused: BrowserWindow.getAllWindows().some((window) => !window.isDestroyed() && window.isFocused()),
    runtimeConfig: getRuntimeConfig(),
  });

  const connect = async () => {
    const connection = createServiceConnection({
      userDataDir: launch.userDataDir,
      buildId: launch.buildId,
      launchKey: launchKeyFor(launch.settingsPath),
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
      },
      onNotification,
      onClosed: () => onLost(connection),
      log,
    });
    const info = await connection.connectOrStart();
    await connection.trustClientToken(clientToken);
    current = connection;
    await pushHostState();
    return { info, warm: !connection.startedHere() };
  };

  const reconnect = async () => {
    for (let attempt = 0; !stopping; attempt += 1) {
      const now = Date.now();
      while (restarts.length && now - restarts[0] > RESTART_WINDOW_MS) restarts.shift();
      if (restarts.length >= RESTARTS_PER_WINDOW) {
        log.warn('[service] the OpenChamber server keeps stopping; giving up');
        releaseHold?.(false);
        releaseHold = null;
        onGaveUp();
        return;
      }
      restarts.push(now);
      await delay(RESTART_DELAYS_MS[Math.min(attempt, RESTART_DELAYS_MS.length - 1)]);
      if (stopping) return;
      try {
        const { info } = await connect();
        log.info(`[service] reattached to the OpenChamber server (pid ${info.pid})`);
        if (info.port !== port) {
          releaseHold?.(false);
          releaseHold = null;
          port = info.port;
          onPortChanged(info.port);
          return;
        }
        releaseHold?.(true);
        releaseHold = null;
        return;
      } catch (error) {
        log.warn('[service] could not restart the OpenChamber server:', error?.message || error);
      }
    }
  };

  const onLost = (connection) => {
    if (connection !== current || stopping) return;
    current = null;
    log.warn('[service] lost the OpenChamber server; restarting it');
    releaseHold ??= holdRequestsTo(webRequest, port);
    void reconnect();
  };

  const require = () => {
    if (!current) throw new Error('the OpenChamber server is restarting');
    return current;
  };

  const handle = {
    getPort: () => port,
    getQuitRiskStatus: () => require().getQuitRiskStatus(),
    getUpdateIdleStatus: () => (current ? current.getUpdateIdleStatus() : Promise.resolve({ state: 'unknown' })),
    getManagedOpenCodePreflight: () => (current ? current.getManagedOpenCodePreflight() : Promise.resolve(false)),
    mintOutsideFileGrant: (filePath, scopes) => require().mintOutsideFileGrant(filePath, scopes),
    getOpenCodeProcessInfo: () => current?.getOpenCodeProcessInfo() ?? null,
    getServiceStatus: () => require().getServiceStatus(),
    restart: () => require().requestShutdown(),
    detach: () => {
      stopping = true;
      releaseHold?.(false);
      releaseHold = null;
      current?.detach();
      current = null;
    },
    stop: async () => {
      stopping = true;
      releaseHold?.(false);
      releaseHold = null;
      await current?.stop();
    },
  };

  app.on('browser-window-focus', () => void pushHostState());
  app.on('browser-window-blur', () => void pushHostState());

  return {
    handle,
    pushHostState,
    start: async () => {
      const { info, warm } = await connect();
      port = info.port;
      return { port, bootStatusSnapshot: warm ? await readBootStatusSnapshot(port, clientToken) : null };
    },
  };
};
