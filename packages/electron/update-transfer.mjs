import { markDesktopUpdateDownloaded } from './updater-check.mjs';

export const createUpdateTransfer = ({ state, emitToAllWindows }) => {
  let current = null;
  const publish = (transfer) => {
    if (transfer.version !== state.pendingUpdate?.version) return;
    current = transfer;
    emitToAllWindows('openchamber:update-transfer', transfer);
  };
  const attach = ({ autoUpdater, log, setTaskbarProgress, mapUpdaterProgressEvent, idleUpdateController }) => {
    autoUpdater.on('download-progress', (progress) => {
      const total = Number(progress.total || 0);
      const downloaded = Number(progress.transferred || 0);
      if (current?.status === 'downloading' && state.updateDownloadVersion === current.version) {
        publish({ version: current.version, status: 'downloading', progress: { downloaded, total } });
      }
      setTaskbarProgress(total > 0 ? Math.max(0, Math.min(1, downloaded / total)) : 0.01);
      emitToAllWindows('openchamber:update-progress', mapUpdaterProgressEvent({
        event: 'Progress',
        data: {
          chunkLength: Math.max(0, Math.round(progress.bytesPerSecond || 0)),
          downloaded: Math.round(downloaded),
          total: Math.round(total),
        },
      }));
    });
    autoUpdater.on('update-downloaded', (info) => {
      log.info(`[electron] update-downloaded version=${info?.version || 'unknown'}`);
      setTaskbarProgress(-1);
      markDesktopUpdateDownloaded(state.pendingUpdate, info);
      if (state.pendingUpdate?.downloaded && state.pendingUpdate.version === info?.version) {
        const release = { version: state.pendingUpdate.version, channel: state.updaterChannel };
        void idleUpdateController.noteRelease(release);
        emitToAllWindows('openchamber:update-downloaded', release);
      }
    });
    autoUpdater.on('error', (err) => {
      setTaskbarProgress(-1);
      log.error('[electron] autoUpdater error', err);
    });
  };
  return {
    attach, publish,
    reset: () => { current = null; },
    snapshot: (version) => current?.version === version ? current : null,
  };
};
