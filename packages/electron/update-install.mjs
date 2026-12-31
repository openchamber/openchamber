import { clearUpdateInstallFailure, recordUpdateInstallFailure, updateOperationInFlight } from './auto-update.mjs';

const UPDATE_INSTALL_GRACE_MS = 15_000;
const UPDATE_SHUTDOWN_TIMEOUT_MS = 40_000;
const OS_SHUTDOWN_POLL_MS = 250;

export const installDownloadedDesktopUpdate = ({
  state,
  systemShutdown,
  autoUpdater,
  log,
  shutdownBackgroundServices,
  isLinuxPackageInstall,
  installLinuxPackage,
  readLinuxPackageType,
  performConfirmedQuit,
  failureRecord,
  graceMs = UPDATE_INSTALL_GRACE_MS,
}) => new Promise((resolve, reject) => {
  let settled = false;
  let graceTimer;
  let backendStopped = false;
  const release = state.pendingUpdate?.version;
  const record = (error) => {
    if (failureRecord) recordUpdateInstallFailure({ ...failureRecord, version: release, error });
  };
  if (failureRecord) clearUpdateInstallFailure(failureRecord);

  state.updateInstallPending = true;

  const rollbackQuitState = () => {
    state.updateInstallPending = false;
    state.quitRequested = false;
    state.installingUpdate = false;
  };

  const fail = (error) => {
    if (settled) return;
    settled = true;
    clearTimeout(graceTimer);
    autoUpdater.off('error', onUpdaterError);
    rollbackQuitState();
    log.error('[electron] update install failed', error);
    reject(error instanceof Error ? error : new Error(String(error)));
    if (backendStopped) {
      record(error);
      log.info('[electron] relaunching on the current version after the failed install');
      void performConfirmedQuit({ relaunch: true });
    }
  };

  function onUpdaterError(error) {
    if (!settled) {
      fail(error);
      return;
    }
    if (!state.installingUpdate || updateOperationInFlight(state)) return;
    log.error('[electron] update install failed after the grace period', error);
    autoUpdater.off('error', onUpdaterError);
    record(error);
  }

  autoUpdater.on('error', onUpdaterError);

  setImmediate(async () => {
    let shutdownTimer;
    try {
      backendStopped = true;
      await Promise.race([
        shutdownBackgroundServices(),
        new Promise((resolveTimeout) => {
          shutdownTimer = setTimeout(() => {
            log.warn('[electron] background shutdown timed out before update install; continuing');
            resolveTimeout(null);
          }, UPDATE_SHUTDOWN_TIMEOUT_MS);
        }),
      ]);
      if (!settled && systemShutdown.isActive()) log.info('[electron] OS shutdown requested; holding the update install');
      while (!settled && state.updateInstallPending && systemShutdown.isActive()) {
        await new Promise((resume) => setTimeout(resume, OS_SHUTDOWN_POLL_MS));
      }
      if (settled) return;
      if (!state.updateInstallPending) {
        settled = true;
        autoUpdater.off('error', onUpdaterError);
        resolve(null);
        return;
      }
      if (isLinuxPackageInstall()) {
        log.info('[electron] installing the downloaded package');
        autoUpdater.off('error', onUpdaterError);
        await installLinuxPackage({
          packageType: readLinuxPackageType(),
          file: state.pendingUpdate?.downloadedFile,
          downgrade: state.pendingUpdate?.downgrade === true,
        });
        settled = true;
        resolve(null);
        log.info('[electron] package installed; restarting into the new version');
        state.updateInstallPending = false;
        void performConfirmedQuit({ relaunch: true });
        return;
      }
      graceTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve(null);
      }, graceMs);
      state.quitRequested = true;
      state.installingUpdate = true;
      state.quitConfirmationPending = false;
      autoUpdater.autoRunAppAfterInstall = true;
      log.info('[electron] handing control to the platform installer');
      autoUpdater.quitAndInstall();
      state.updateInstallPending = false;
    } catch (error) {
      fail(error);
    } finally {
      clearTimeout(shutdownTimer);
    }
  });
});
