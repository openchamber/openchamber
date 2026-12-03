export const FLUSH_WINDOW_STATE = `(() => {
  const pending = [];
  window.dispatchEvent(new CustomEvent('openchamber:flush-persisted-state', {
    detail: { waitUntil: (operation) => pending.push(operation) },
  }));
  return Promise.allSettled(pending).then(() => undefined);
})()`;

export const createBackgroundWindowClose = ({ flushTimeoutMs, persistGeometry, restoreNormalBounds, onBackgroundClose }) => {
  const closing = new WeakMap();
  const deferredActions = [];
  let previousMain = null;
  let keepingApp = false;

  return {
    keepsApp: () => keepingApp,
    isClosing: (window) => closing.has(window),
    waitForClose: (window) => closing.get(window),
    openedMainWindow: () => { keepingApp = false; },
    previousMain: () => previousMain,
    deferAction: (action) => { deferredActions.push(action); },
    takeActions: () => deferredActions.splice(0),
    close(event, window, isMain) {
      event.preventDefault();
      if (closing.has(window)) return;
      restoreNormalBounds(window);
      persistGeometry(window, true);
      const contents = window.webContents;
      const storage = contents.session;
      if (isMain) previousMain = { url: contents.getURL(), runtime: window.__ocRuntimeConfig };
      let timeout;
      closing.set(window, Promise.race([
        contents.executeJavaScript(FLUSH_WINDOW_STATE).catch(() => undefined),
        new Promise((resolve) => { timeout = setTimeout(resolve, flushTimeoutMs); }),
      ]).finally(() => {
        clearTimeout(timeout);
        if (window.isDestroyed()) return;
        try {
          storage.flushStorageData();
        } finally {
          keepingApp = true;
          window.__ocBackgroundClosing = true;
          if (isMain) onBackgroundClose?.({ runtime: previousMain.runtime, runtimeKey: window.__ocRuntimeKey, storage });
          window.destroy();
        }
      }).catch(() => undefined));
    },
  };
};

export const requiresDesktopTrayListener = (action) => (
  ['respond-permission', 'mark-all-read', 'new-session', 'new-mini-chat'].includes(action.type)
);

export const isLastVisibleMacWindow = (platform, window, windows, isBrowserPanelPopup) => (
  platform === 'darwin' && !window.__ocContextWindowOwnerId
  && windows.filter((candidate) => !candidate.isDestroyed() && candidate.isVisible() && !candidate.__ocIdleUpdate
    && !isBrowserPanelPopup(candidate) && !candidate.__ocContextWindowOwnerId).length <= 1
);
