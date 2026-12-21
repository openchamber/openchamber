export const cancelInterruptedDownloads = (app, session) => {
  const watch = (target) => target.on('will-download', (_event, item) => {
    // external: https://github.com/sindresorhus/electron-dl/blob/v5.0.0/index.js resumes every resumable interruption, and a server error answers each resume again; like its resume, the cancel runs outside Chromium's own notification.
    item.on('updated', (_updated, state) => {
      if (state !== 'interrupted') return;
      setTimeout(() => {
        if (item.getState() === 'interrupted') item.cancel();
      }, 0);
    });
  });
  watch(session.defaultSession);
  app.on('session-created', watch);
};
