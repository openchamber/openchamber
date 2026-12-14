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
import { backgroundServerBlockedReason } from './background.mjs';
import { createNativeNotifier } from './notifier.mjs';
import { closeInheritedDescriptors } from './inherited-descriptors.mjs';
import { parseJsonFileText } from '@openchamber/web/server/lib/shared/json-values.js';

closeInheritedDescriptors();
v8.setFlagsFromString('--no-sparkplug');
startIdleHeapTrim();

const settingsRootSchema = z.looseObject({});
const launch = readServiceLaunch(process.env);
const initialAttach = launch.bootstrapAfterMainAttach ? Promise.withResolvers() : null;
const log = {
  info: (...args) => console.log(...args),
  warn: (...args) => console.warn(...args),
};

if (!process.resourcesPath && launch.resourcesPath) process.resourcesPath = launch.resourcesPath;
enableMainProcessCompileCache({ packaged: launch.packaged, userDataDir: launch.userDataDir });

const { widenThreadPool } = await import('@openchamber/web/server/lib/directory-reachability/thread-pool.js');
widenThreadPool();
const { provideLoginShellEnvSnapshot } = await import('@openchamber/web/server/lib/opencode/login-shell-env.js');
provideLoginShellEnvSnapshot(launch.loginShellEnv);

const readSettings = () => {
  try {
    const parsed = settingsRootSchema.safeParse(parseJsonFileText(fs.readFileSync(launch.settingsPath, 'utf8')));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
};

const { isNetworkAccessBlocked } = await import('@openchamber/web/server/lib/enterprise-mode.js');
const config = resolveLocalServerConfig(readSettings(), { isNetworkAccessBlocked });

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
  launchKey: launchKeyFor(launch.settingsPath, config),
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
  initialAttach?.resolve();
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

const handlers = {
  trustClientToken: async ({ token }) => {
    const { trustDesktopLocalClientToken } = await import('@openchamber/web/server/lib/client-auth/desktop-local-token.js');
    trustDesktopLocalClientToken(token);
    return true;
  },
  setHostState: ({ focused, runtimeConfig }) => {
    hostState.focused = focused === true;
    if (runtimeConfig) hostState.runtimeConfig = runtimeConfig;
    return true;
  },
  mintOutsideFileGrant: ({ filePath, scopes }) => requireHandle().mintOutsideFileGrant(filePath, scopes),
  getQuitRiskStatus: () => requireHandle().getQuitRiskStatus(),
  getUpdateIdleStatus: () => (handle ? handle.getUpdateIdleStatus() : { state: 'unknown' }),
  getWorkingSessions: async () => ({
    count: handle ? await handle.getWorkingSessions() : null,
    survivesRelaunch: await keepsRunningWithoutWindow() && launchKeyFor(launch.settingsPath, resolveLocalServerConfig(readSettings(), { isNetworkAccessBlocked })) === info().launchKey,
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
  if (launch.keepRunning) return true;
  const { readEnterprisePolicy } = await import('@openchamber/web/server/lib/enterprise-mode.js');
  return backgroundServerBlockedReason({ serviceEnabled: true, policy: readEnterprisePolicy }) === null
    && readSettings().desktopKeepServerRunning !== false;
};

const stopWithoutMainLater = () => {
  clearTimeout(leaseTimer);
  leaseTimer = setTimeout(() => {
    if (control?.hasMain()) return;
    void keepsRunningWithoutWindow().then((keep) => {
      if (control?.hasMain()) return;
      if (keep) initialAttach?.resolve();
      else void stop('no desktop app is attached');
    });
  }, launch.leaseGraceMs);
};

const onMainDetached = (_session, remaining) => {
  hostState.focused = false;
  if (remaining === 0) stopWithoutMainLater();
};

try {
  control = await startControlServer({
    userDataDir: launch.userDataDir,
    getInfo: info,
    handlers,
    onMainAttached: () => clearTimeout(leaseTimer),
    onMainWelcomed: initialAttach?.resolve,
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
if (!control.hasMain()) stopWithoutMainLater();

const desktopUpdaterUnavailable = { available: false, installBlocked: 'desktop-host' };
const askMain = (method) => (control.hasMain() ? control.requestMain(method, null, { timeoutMs: 10 * 60_000 }) : Promise.resolve(desktopUpdaterUnavailable));

try {
  if (initialAttach) await initialAttach.promise;
  if (stopping) await stopping;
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
    desktopUpdater: {
      check: () => askMain('updater.check'),
      install: () => askMain('updater.install'),
      restart: () => askMain('updater.restart'),
    },
    desktopSshForward: (hostId) => (control.hasMain() ? control.requestMain('sshForward.open', { hostId }, { timeoutMs: 60_000 }) : Promise.resolve(null)),
  });
  port = handle.getPort();
  state = 'ready';
  publishState();
  log.info(`[service] ready on port ${port}`);
  await mutateDesktopSettings(launch.settingsPath, (root) => {
    root.desktopLocalPort = port;
    return root;
  }).catch((error) => log.warn('[service] could not save the local server port:', error?.message || error));
} catch (error) {
  startError = error instanceof Error ? error.message : String(error);
  log.warn('[service] the server failed to start:', error);
  publishState();
  await stop('start failed');
}
