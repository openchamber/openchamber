import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

import { downloadPendingDesktopUpdate } from './updater-check.mjs';

const QUIT_INSTALL_FALLBACK_MS = 5_000;
const QUERY_SESSION_END_GRACE_MS = 60_000;
const UPDATE_INSTALL_FAILURE_FILE = 'update-install-failure.json';
const UPDATE_INSTALL_FAILURE_MESSAGE_LIMIT = 2_000;
const updateInstallFailureRecord = z.object({
  id: z.string().min(1),
  installed: z.string().min(1),
  version: z.string().min(1),
  message: z.string().min(1),
  seen: z.boolean().optional(),
});
const NO_UPDATE_INSTALL_FAILURE = { installFailure: null, installFailureId: null, installFailureVersion: null };

export const updateOperationInFlight = (state) => Boolean(state?.updateCheck || state?.updateDownloadPromise);

export const createSystemShutdownTracker = ({
  platform = process.platform,
  graceMs = QUERY_SESSION_END_GRACE_MS,
  now = () => Date.now(),
  onCommitted,
  log,
} = {}) => {
  let committed = false;
  let pendingAt = null;
  const attachedWindows = new WeakSet();

  const isActive = () => (
    committed
    || (pendingAt !== null && (now() - pendingAt) < graceMs)
  );

  const markPending = (source) => {
    pendingAt = now();
    log?.info?.('[electron] OS shutdown requested; suppressing install-on-quit', {
      pid: process.pid,
      source,
      graceMs,
    });
  };

  const markCommitted = (source) => {
    const first = !committed;
    committed = true;
    if (!first) return;
    log?.info?.('[electron] OS shutdown detected; skipping install-on-quit', {
      pid: process.pid,
      source,
    });
    onCommitted?.(source);
  };

  const attachWindow = (browserWindow) => {
    if (platform !== 'win32' || !browserWindow || attachedWindows.has(browserWindow)) return;
    if (browserWindow.isDestroyed?.()) return;
    attachedWindows.add(browserWindow);
    browserWindow.on?.('query-session-end', () => {
      markPending('query-session-end');
    });
    browserWindow.on?.('session-end', () => {
      markCommitted('session-end');
    });
  };

  const attachApp = ({ app, BrowserWindow, powerMonitor }) => {
    if (platform === 'win32') {
      for (const window of BrowserWindow?.getAllWindows?.() || []) {
        attachWindow(window);
      }
      app?.on?.('browser-window-created', (_event, window) => {
        attachWindow(window);
      });
    } else if (platform === 'darwin') {
      powerMonitor?.on?.('shutdown', () => {
        markPending('power-monitor-shutdown');
      });
    } else if (platform === 'linux') {
      powerMonitor?.on?.('shutdown', () => {
        markCommitted('power-monitor-shutdown');
      });
    }
  };

  return {
    isActive,
    attachWindow,
    attachApp,
  };
};

export const readAutoUpdateEnabled = (readSettingsRoot) => (
  readSettingsRoot?.()?.desktopAutoUpdateEnabled !== false
);

const canApplyDesktopUpdate = (app, platform = process.platform) => (
  Boolean(app?.isPackaged)
  && (platform !== 'darwin' || typeof app.isInApplicationsFolder !== 'function' || app.isInApplicationsFolder())
);

export const isAutoUpdateSupported = ({ app, isLinuxPackageInstall, platform = process.platform }) => (
  canApplyDesktopUpdate(app, platform) && !isLinuxPackageInstall?.()
);

export const planQuitUpdate = async ({ release, keepRunning, server }) => {
  if (!release?.downloaded) return 'skip';
  if (!keepRunning) return 'install';
  try {
    const status = await server?.getUpdateIdleStatus?.();
    return status?.state === 'idle' ? 'install' : 'defer';
  } catch {
    return 'defer';
  }
};

const downloadFailureReason = (error) => {
  const message = error instanceof Error ? error.message : String(error);
  if (/ENOENT.*app-update\.yml/.test(message)) return 'missing-config';
  const status = error?.statusCode ?? /^(\d{3})\s/.exec(message)?.[1];
  if (/^[45]\d\d$/.test(status)) return `HTTP ${status}`;
  if (/^[A-Z][A-Z0-9_]{1,70}$/.test(error?.code)) return error.code;
  return message.match(/\b(?:ERR_[A-Z0-9_]+|ENOSPC|EACCES|ETIMEDOUT|ECONNRESET|ENOTFOUND)\b/)?.[0]
    ?? (/checksum|sha512/i.test(message) ? 'ERR_CHECKSUM_MISMATCH' : 'download');
};

export const startBackgroundDesktopUpdateDownload = ({
  app,
  autoUpdater,
  state,
  log,
  readAutoUpdateEnabled: isEnabled,
  isLinuxPackageInstall,
  onTransfer = () => {},
  platform = process.platform,
}) => {
  if (!isAutoUpdateSupported({ app, isLinuxPackageInstall, platform })) return null;
  if (!isEnabled()) return null;
  if (!state.pendingUpdate || state.pendingUpdate.downloaded) return null;
  if (state.updateDownloadPromise) {
    if (state.updateDownloadVersion !== state.pendingUpdate.version && !state.backgroundDownloadRecheckQueued) {
      state.backgroundDownloadRecheckQueued = true;
      const resume = () => {
        state.backgroundDownloadRecheckQueued = false;
        void startBackgroundDesktopUpdateDownload({
          app, autoUpdater, state, log, readAutoUpdateEnabled: isEnabled, isLinuxPackageInstall, platform, onTransfer,
        });
      };
      void state.updateDownloadPromise.then(resume, resume);
    }
    return state.updateDownloadPromise;
  }

  const targetVersion = state.pendingUpdate.version;
  log.info(`[electron] starting background update download version=${targetVersion}`);
  onTransfer({ version: targetVersion, status: 'downloading' });
  return downloadPendingDesktopUpdate({ autoUpdater, state }).then(() => {
    onTransfer({ version: targetVersion, status: 'ready' });
  }).catch((error) => {
    onTransfer({ version: targetVersion, status: 'failed', reason: downloadFailureReason(error) });
    if (state.updaterSource === 'mirror') state.updaterMirrorFailedAt = Date.now();
    log.warn('[electron] background update download failed', error instanceof Error ? error.message : String(error));
  });
};

export const tryInstallUpdateOnQuit = ({
  app,
  autoUpdater,
  state,
  log,
  readAutoUpdateEnabled: isEnabled,
  isLinuxPackageInstall,
  onFallbackExit,
  failureRecord,
  platform = process.platform,
  fallbackMs = QUIT_INSTALL_FALLBACK_MS,
}) => {
  if (!isAutoUpdateSupported({ app, isLinuxPackageInstall, platform })) return false;
  if (!isEnabled()) return false;
  if (!state.pendingUpdate?.downloaded) return false;

  const release = state.pendingUpdate.version;
  let finished = false;
  let timer;
  const fallback = (error) => {
    if (finished) return;
    finished = true;
    clearTimeout(timer);
    autoUpdater.off?.('error', fallback);
    state.installingUpdate = false;
    if (error) {
      log.error('[electron] failed to install downloaded update on quit', error);
      if (failureRecord) recordUpdateInstallFailure({ ...failureRecord, version: release, error });
    } else log.warn('[electron] quit-and-install timed out without exiting; exiting normally');
    onFallbackExit?.();
  };

  autoUpdater.once?.('error', fallback);
  try {
    state.installingUpdate = true;
    autoUpdater.autoRunAppAfterInstall = false;
    log.info(`[electron] installing downloaded update on quit version=${state.pendingUpdate.version}`);
    autoUpdater.quitAndInstall(true, false);
    timer = setTimeout(() => fallback(null), fallbackMs);
    timer.unref?.();
    return true;
  } catch (error) {
    clearTimeout(timer);
    autoUpdater.off?.('error', fallback);
    state.installingUpdate = false;
    log.error('[electron] failed to install downloaded update on quit', error);
    if (failureRecord) recordUpdateInstallFailure({ ...failureRecord, version: release, error });
    return false;
  }
};

export const downloadDesktopUpdateWithProgress = async ({
  app,
  autoUpdater,
  state,
  assertUpdaterCapability,
  setTaskbarProgress,
  emitToAllWindows,
  mapUpdaterProgressEvent,
}) => {
  assertUpdaterCapability({ packaged: app.isPackaged });
  if (!state.pendingUpdate) throw new Error('No pending update');
  setTaskbarProgress(0.01);
  emitToAllWindows('openchamber:update-progress', mapUpdaterProgressEvent({
    event: 'Started',
    data: { contentLength: null },
  }));
  try {
    await downloadPendingDesktopUpdate({ autoUpdater, state });
    emitToAllWindows('openchamber:update-progress', mapUpdaterProgressEvent({ event: 'Finished', data: {} }));
    return null;
  } catch (error) {
    if (state.updaterSource === 'mirror') state.updaterMirrorFailedAt = Date.now();
    throw error;
  } finally {
    setTaskbarProgress(-1);
  }
};

export const handleDesktopUpdatePreferenceCommand = async ({
  command,
  args,
  readUpdateChannel,
  isUpdateChannel,
  readAutoUpdateEnabled: isEnabled,
  isSupported,
  mutateSettingsRoot,
  onAutoUpdateEnabled,
}) => {
  if (command === 'desktop_get_update_channel') {
    return { channel: readUpdateChannel() };
  }
  if (command === 'desktop_set_update_channel') {
    if (!isUpdateChannel(args?.channel)) throw new Error('Unknown update channel');
    const channel = args.channel;
    await mutateSettingsRoot((root) => { root.desktopUpdateChannel = channel; });
    return { channel };
  }
  if (command === 'desktop_get_auto_update') {
    return { enabled: isEnabled(), supported: isSupported() };
  }
  if (command === 'desktop_set_auto_update') {
    if (typeof args?.enabled !== 'boolean') throw new Error('Invalid auto-update flag');
    const enabled = args.enabled;
    await mutateSettingsRoot((root) => { root.desktopAutoUpdateEnabled = enabled; });
    if (enabled) onAutoUpdateEnabled?.();
    return { enabled, supported: isSupported() };
  }
  return undefined;
};

const updateInstallFailurePath = (userDataDir) => path.join(userDataDir, UPDATE_INSTALL_FAILURE_FILE);

const updateInstallFailureMessage = (error) => {
  const text = String(error?.message ?? error ?? '').trim();
  return text === '[object Object]' ? '' : text.slice(0, UPDATE_INSTALL_FAILURE_MESSAGE_LIMIT);
};

export const clearUpdateInstallFailure = ({ userDataDir }) => {
  if (!userDataDir) return;
  try {
    fs.rmSync(updateInstallFailurePath(userDataDir), { force: true });
  } catch {}
};

export const recordUpdateInstallFailure = ({ userDataDir, installedVersion, version, error, log }) => {
  if (!userDataDir || !installedVersion || !version) return;
  try {
    const message = updateInstallFailureMessage(error);
    if (!message) return;
    fs.writeFileSync(updateInstallFailurePath(userDataDir), JSON.stringify({ id: randomUUID(), installed: installedVersion, version, message }));
  } catch (writeError) {
    log?.warn?.('[electron] could not record the failed update install', writeError);
  }
};

export const readUpdateInstallFailureFields = ({ userDataDir, installedVersion, local }) => {
  if (!local || !userDataDir || !installedVersion) return NO_UPDATE_INSTALL_FAILURE;
  const file = updateInstallFailurePath(userDataDir);
  let stored = null;
  try {
    stored = updateInstallFailureRecord.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    stored = null;
  }
  const record = stored?.success ? stored.data : null;
  if (!record || record.installed !== installedVersion) {
    try { fs.rmSync(file, { force: true }); } catch {}
    return NO_UPDATE_INSTALL_FAILURE;
  }
  return { installFailure: record.message, installFailureId: record.id, installFailureVersion: record.version };
};

export const claimUpdateInstallFailure = ({ userDataDir, installedVersion, id, local, log }) => {
  if (!local || !userDataDir || !installedVersion || !id) return { claimed: false };
  const file = updateInstallFailurePath(userDataDir);
  let record = null;
  try {
    const stored = updateInstallFailureRecord.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    record = stored.success ? stored.data : null;
  } catch {
    return { claimed: false };
  }
  if (!record || record.id !== id || record.installed !== installedVersion || record.seen) return { claimed: false };
  try {
    fs.writeFileSync(file, JSON.stringify({ ...record, seen: true }));
    return { claimed: true };
  } catch (writeError) {
    log?.warn?.('[electron] could not keep the shown update install notice', writeError);
    return { claimed: true };
  }
};
