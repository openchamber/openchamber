import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import v8 from 'node:v8';
import { z } from 'zod';
import { enableMainProcessCompileCache } from '../compile-cache.mjs';
import { startIdleHeapTrim } from '../idle-heap-trim.mjs';
import { applyLocalServerEnv, chooseLocalServerPort, lanBlockedWarning, resolveLocalServerConfig } from '../local-server-config.mjs';
import { mutateDesktopSettings } from '../settings-writer.mjs';
import { ServiceAlreadyRunning, startControlServer } from './control-server.mjs';
import { PROTOCOL_VERSION } from './protocol.mjs';
import { launchKeyFor, readServiceLaunch } from './launch.mjs';
import { checkBloodConfig, requireBloodWindow, startDesktopBlood } from './blood.mjs';
import { backgroundServerBlockedReason } from './background.mjs';
import { createNativeNotifier } from './notifier.mjs';
import { closeInheritedDescriptors } from './inherited-descriptors.mjs';
import { parseJsonFileText } from '../../host-shared/lib/shared/json-values.js';

closeInheritedDescriptors();
v8.setFlagsFromString('--no-sparkplug');
startIdleHeapTrim();

const settingsRootSchema = z.looseObject({});
const launch = readServiceLaunch(process.env);
const stamp = () => new Date().toISOString();
const log = {
  info: (...args) => console.log(stamp(), ...args),
  warn: (...args) => console.warn(stamp(), ...args),
};
log.info(`[service] started ${Math.round(performance.now())} ms after its process`);

if (!process.resourcesPath && launch.resourcesPath) process.resourcesPath = launch.resourcesPath;
enableMainProcessCompileCache({ packaged: launch.packaged, userDataDir: launch.userDataDir });

if (!launch.bloodRoot) {
  const { widenThreadPool } = await import('../../host-shared/lib/directory-reachability/thread-pool.js');
  widenThreadPool();
  const { provideLoginShellEnvSnapshot } = await import('../../host-shared/lib/opencode/login-shell-env.js');
  provideLoginShellEnvSnapshot(launch.loginShellEnv);
}

const readSettings = () => {
  try {
    const parsed = settingsRootSchema.safeParse(parseJsonFileText(fs.readFileSync(launch.settingsPath, 'utf8')));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
};

const { isNetworkAccessBlocked } = await import('../../host-shared/lib/enterprise-mode.js');
const config = resolveLocalServerConfig(readSettings(), { isNetworkAccessBlocked });
const launchKey = launchKeyFor(launch.settingsPath, config, launch);
const lifetime = new AbortController();

const generation = `${process.pid}-${Date.now().toString(36)}`;
const startedAt = Date.now();
let state = 'starting';
let port = null;
let startError = null;
let handle = null;
let control = null;
let stopping = null;
let leaseTimer = null;
const hostState = { focused: false, runtimeConfig: { apiBaseUrl: '', requestHeaders: {} } };
const notifier = createNativeNotifier({ binary: launch.notifierPath, appId: launch.appId, log });
const sessionsNotifiedWithoutMain = new Set();
const clicksWithoutMain = new Map();
const REMEMBERED_CLICKS = 50;
const showWithoutMain = (payload) => {
  let clickId = null;
  if (!payload?.sessionId && typeof payload?.itemUrl === 'string') {
    clickId = crypto.randomUUID();
    clicksWithoutMain.set(clickId, { itemUrl: payload.itemUrl, directory: typeof payload.directory === 'string' ? payload.directory : null });
    while (clicksWithoutMain.size > REMEMBERED_CLICKS) clicksWithoutMain.delete(clicksWithoutMain.keys().next().value);
  }
  const shown = notifier.show(clickId ? { ...payload, clickId } : payload);
  if (shown && typeof payload?.sessionId === 'string') sessionsNotifiedWithoutMain.add(payload.sessionId);
  return shown;
};

const info = () => ({
  protocol: PROTOCOL_VERSION,
  appVersion: launch.appVersion,
  buildId: launch.buildId,
  launchKey,
  generation,
  pid: process.pid,
  startedAt,
  state,
  port,
  error: startError,
});

const publishState = () => control?.broadcast('state', info());

const requireHandle = () => {
  if (!handle) throw new Error('the server is still starting');
  return handle;
};

const stop = (reason) => {
  if (stopping) return stopping;
  log.info(`[service] stopping: ${reason}`);
  state = 'stopping';
  lifetime.abort();
  publishState();
  stopping = (async () => {
    try {
      await handle?.stop({ exitProcess: false });
    } catch (error) {
      log.warn('[service] server shutdown failed:', error?.message || error);
    }
    notifier.close();
    await control?.close().catch(() => {});
  })().finally(() => process.exit(0));
  return stopping;
};

const askMain = (method, withoutMain) => (control.hasMain() ? control.requestMain(method, null, { timeoutMs: 10 * 60_000 }) : withoutMain());
const checkWithoutMain = async () => {
  const { checkDetachedDesktopUpdate } = await import('./detached-update.mjs');
  return checkDetachedDesktopUpdate({
    currentVersion: launch.appVersion,
    savedChannel: readSettings().desktopUpdateChannel,
  });
};

const desktopHost = {
  desktopUpdater: {
    check: () => askMain('updater.check', checkWithoutMain),
    install: () => askMain('updater.install', checkWithoutMain),
    restart: () => askMain('updater.restart', async () => {}),
  },
  desktopSshForward: (hostId) => (control.hasMain() ? control.requestMain('sshForward.open', { hostId }, { timeoutMs: 60_000 }) : Promise.resolve(null)),
};

let windowToken;
let windowMain;
let attachingMain;
let switching = false;
let loginStartup;
const activateBlood = async (token, main) => {
  requireBloodWindow(token);
  if (switching || stopping) throw new Error('Desktop server is changing state');
  if (token === windowToken) {
    windowMain = main;
    return true;
  }
  attachingMain = main;
  switching = true;
  try {
    checkBloodConfig(config);
    if (handle) {
      await handle.trustDesktopClientToken(token);
      windowToken = token;
      return true;
    }
    log.info('[service] the app asked for the server');
    const chosenPort = await chooseLocalServerPort(config.storedPort, config.bindHost);
    log.info(`[service] starting the server on port ${chosenPort}`);
    handle = await startDesktopBlood(launch, {
      port: chosenPort, host: config.bindHost, uiPassword: config.uiPassword, lanActive: config.lanActive,
      lanBlockedReason: config.lanBlockedReason,
      onLine: log.info, desktopClientToken: token, signal: lifetime.signal, service: true, ...desktopHost,
      getDesktopRuntimeConfig: () => hostState.runtimeConfig,
      onWindowTrusted: () => { windowMain = attachingMain; },
      onDesktopNotification: (payload) => {
        if (!stopping && !control.notifyMain(windowMain, payload) && !control.hasMain()) showWithoutMain(payload);
      },
      onExit: (event) => {
        if (!event.stopping && state === 'ready') void stop('Blood server exited');
      },
    });
    windowToken = token;
    await ready();
    return true;
  } catch (error) {
    startError = error instanceof Error ? error.message : String(error);
    log.warn('[service] the server failed to start:', startError);
    publishState();
    setImmediate(() => void stop('start failed'));
    throw error;
  } finally {
    attachingMain = null;
    switching = false;
  }
};

const handlers = {
  trustClientToken: async ({ token }, main) => {
    if (launch.bloodRoot) {
      if (!main) throw new Error('Desktop window required');
      if (loginStartup) await loginStartup;
      if (main.socket.destroyed) throw new Error('Desktop window disconnected during login');
      return activateBlood(token, main);
    }
    const { trustDesktopLocalClientToken } = await import('../../host-shared/lib/client-auth/desktop-local-token.js');
    trustDesktopLocalClientToken(token);
    return true;
  },
  setHostState: ({ focused, runtimeConfig }, main) => {
    if (launch.bloodRoot && (!main || main !== windowMain)) return false;
    hostState.focused = focused === true;
    if (runtimeConfig) hostState.runtimeConfig = runtimeConfig;
    return true;
  },
  mintOutsideFileGrant: ({ filePath, scopes }) => requireHandle().mintOutsideFileGrant(filePath, scopes),
  getQuitRiskStatus: () => requireHandle().getQuitRiskStatus(),
  getUpdateIdleStatus: () => (handle ? handle.getUpdateIdleStatus() : { state: 'unknown' }),
  getWorkingSessions: async () => ({
    count: handle ? await handle.getWorkingSessions() : null,
    survivesRelaunch: await keepsRunningWithoutWindow() && launchKeyFor(launch.settingsPath, resolveLocalServerConfig(readSettings(), { isNetworkAccessBlocked }), launch) === info().launchKey,
  }),
  getManagedOpenCodePreflight: () => (handle ? handle.getManagedOpenCodePreflight() : false),
  getOpenCodeProcessInfo: () => handle?.getOpenCodeProcessInfo() ?? null,
  takeNotificationClick: ({ id }) => {
    const target = clicksWithoutMain.get(id) ?? null;
    clicksWithoutMain.delete(id);
    return target;
  },
  takeSessionsNotifiedWithoutMain: () => {
    const sessionIds = [...sessionsNotifiedWithoutMain];
    sessionsNotifiedWithoutMain.clear();
    return sessionIds;
  },
  getServiceStatus: () => ({ pid: process.pid, startedAt }),
  shutdown: () => {
    setImmediate(() => void stop('requested by the desktop app'));
    return true;
  },
};

const keepsRunningWithoutWindow = async () => {
  if (launch.bloodRoot && !windowToken && !launch.loginAgent) return false;
  if (launch.keepRunning) return true;
  return backgroundServerBlockedReason({ serviceEnabled: true }) === null
    && readSettings().desktopKeepServerRunning !== false;
};

const stopWithoutMainLater = () => {
  clearTimeout(leaseTimer);
  leaseTimer = setTimeout(() => {
    if (control?.hasMain()) return;
    void keepsRunningWithoutWindow().then((keep) => {
      if (!keep && !control?.hasMain()) void stop('no desktop app is attached');
    });
  }, launch.leaseGraceMs);
};

const onMainDetached = (session, remaining) => {
  if (session === attachingMain) attachingMain = null;
  if (session === windowMain) windowMain = null;
  if (!launch.bloodRoot || !windowMain) hostState.focused = false;
  if (remaining === 0) stopWithoutMainLater();
};

const ready = async () => {
  port = handle.getPort();
  state = 'ready';
  publishState();
  log.info(`[service] ready on port ${port}`);
  await mutateDesktopSettings(launch.settingsPath, (root) => {
    root.desktopLocalPort = port;
    return root;
  }).catch((error) => log.warn('[service] could not save the local server port:', error?.message || error));
};

try {
  control = await startControlServer({
    userDataDir: launch.userDataDir,
    getInfo: info,
    handlers,
    onMainAttached: () => clearTimeout(leaseTimer),
    onMainDetached,
    log,
  });
} catch (error) {
  if (error instanceof ServiceAlreadyRunning) {
    log.info('[service] another server already runs for this profile; exiting');
    process.exit(0);
  }
  throw error;
}

for (const signal of ['SIGTERM', 'SIGINT', 'SIGHUP']) process.on(signal, () => void stop(signal));
stopWithoutMainLater();

const startWebService = async () => {
  const warning = lanBlockedWarning(config.lanBlockedReason);
  if (warning) log.warn(warning);
  applyLocalServerEnv(process.env, config, {
    distDir: launch.distDir,
    registryId: launch.registryId,
    opencodeCwd: launch.opencodeCwd || os.homedir(),
  });
  const chosenPort = await chooseLocalServerPort(config.storedPort, config.bindHost);
  const { startWebUiServer } = await import('@openchamber/web/server/index.js');
  handle = await startWebUiServer({
    port: chosenPort,
    host: config.bindHost,
    uiPassword: config.uiPassword,
    attachSignals: false,
    exitOnShutdown: false,
    apiOnly: false,
    builtInExtensionsDir: launch.builtInExtensionsDir || undefined,
    onDesktopNotification: (payload) => (control.hasMain() ? control.broadcast('notification', payload) : showWithoutMain(payload)),
    getIsWindowFocused: () => hostState.focused,
    getDesktopRuntimeConfig: () => hostState.runtimeConfig,
    ...desktopHost,
  });
  await ready();
};

try {
  if (!launch.bloodRoot) await startWebService();
  else if (launch.loginAgent) {
    loginStartup = activateBlood(`oc_client_desktop_${crypto.randomBytes(32).toString('base64url')}`, null);
    await loginStartup;
    loginStartup = null;
  }
} catch (error) {
  startError = error instanceof Error ? error.message : String(error);
  log.warn('[service] the server failed to start:', error);
  publishState();
  await stop('start failed');
}
