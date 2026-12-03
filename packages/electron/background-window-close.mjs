import { readTrimmedString, resolveHostEntryForRuntimeKey } from './notification-host-routing.mjs';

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
  let configuredHosts = null;
  let keepingApp = false;

  return {
    keepsApp: () => keepingApp,
    isClosing: (window) => closing.has(window),
    waitForClose: (window) => closing.get(window),
    openedMainWindow: () => { keepingApp = false; previousMain = null; },
    previousMain: () => previousMain,
    retainHosts(hosts) {
      configuredHosts = hosts.map(({ id }) => ({ id }));
      if (isRemovedHost(previousMain?.runtime?.runtimeKey, configuredHosts)) previousMain = null;
    },
    deferAction: (action) => { deferredActions.push(action); },
    takeActions: () => deferredActions.splice(0),
    close(event, window, isMain, runtime = window.__ocRuntimeConfig, hideRelayWindow) {
      event.preventDefault();
      if (runtime?.relayHostId) {
        persistGeometry(window, true);
        return hideRelayWindow();
      }
      if (closing.has(window)) return;
      restoreNormalBounds(window);
      persistGeometry(window, true);
      const contents = window.webContents;
      const storage = contents.session;
      const runtimeKey = window.__ocRuntimeKey || runtime?.runtimeKey;
      if (isMain) previousMain = configuredHosts && isRemovedHost(runtimeKey, configuredHosts) ? null : {
        url: contents.getURL(), runtime: { ...runtime, runtimeKey, explicitRuntime: true },
      };
      const ready = onBackgroundClose?.({ runtime, runtimeKey, storage });
      let timeout;
      closing.set(window, Promise.race([
        Promise.allSettled([contents.executeJavaScript(FLUSH_WINDOW_STATE), ready]),
        new Promise((resolve) => { timeout = setTimeout(resolve, flushTimeoutMs); }),
      ]).finally(() => {
        clearTimeout(timeout);
        if (window.isDestroyed()) return;
        try {
          storage.flushStorageData();
        } finally {
          keepingApp = true;
          window.__ocBackgroundClosing = true;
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

export function resolveClosingRuntime(window, context) {
  const key = window.__ocRuntimeKey;
  const fallback = window.__ocRuntimeConfig;
  const host = resolveHostEntryForRuntimeKey(key, context);
  if (host) {
    const relayHostId = host.relay && window.__ocPrivateRelay !== false ? host.id : '';
    const apiBaseUrl = host.apiUrl || host.url;
    return { apiBaseUrl, clientToken: host.clientToken || '', requestHeaders: host.requestHeaders || {}, relayHostId, explicitRuntime: true };
  }
  return fallback;
}

export const isRemovedHost = (key, hosts) => (
  key?.startsWith('host:') && key !== 'host:__env' && !hosts.some((host) => key === `host:${host.id}`)
);

export function retainWindowRuntimes(hosts, windows, close, notifications) {
  close.retainHosts(hosts);
  notifications.retainHosts(hosts);
  for (const window of windows) {
    if (isRemovedHost(window.__ocRuntimeKey, hosts)) window.__ocEffectiveRuntime = null;
  }
}

export function updateWindowRuntime(window, args, context, startNotifications) {
  if (!window || window.isDestroyed()) return;
  window.__ocRuntimeKey = readTrimmedString(args.runtimeKey);
  window.__ocPrivateRelay = args.privateRelay === true;
  window.__ocEffectiveRuntime = resolveClosingRuntime(window, context());
  startNotifications({ runtime: window.__ocEffectiveRuntime, runtimeKey: window.__ocRuntimeKey, storage: window.webContents.session });
}
