import { readTrimmedString, resolveHostEntryForRuntimeKey } from './notification-host-routing.mjs';

export const FLUSH_WINDOW_STATE = `(() => {
  const pending = [];
  window.dispatchEvent(new CustomEvent('openchamber:flush-persisted-state', {
    detail: { waitUntil: (operation) => pending.push(operation) },
  }));
  return Promise.allSettled(pending).then(() => undefined);
})()`;

export const createBackgroundWindowClose = ({ flushTimeoutMs, persistGeometry, onBackgroundClose, shouldKeepApp = () => true }) => {
  const closing = new WeakMap();
  const deferredActions = [];
  let previousMain = null;
  let configuredHosts = null;
  let keepingApp = false;
  let trayToggle = Promise.resolve();

  return {
    keepsApp: () => keepingApp,
    isClosing: (window) => closing.has(window),
    waitForClose: (window) => closing.get(window),
    toggleTray(action) {
      const next = trayToggle.then(action);
      trayToggle = next.catch(() => {});
      return next;
    },
    openedMainWindow: () => { keepingApp = false; previousMain = null; },
    previousMain: () => previousMain,
    retainHosts(hosts) {
      configuredHosts = hosts.map(({ id }) => ({ id }));
      if (isRemovedHost(previousMain?.runtime?.runtimeKey, configuredHosts)) previousMain = null;
    },
    deferAction: (action) => { deferredActions.push(action); },
    takeActions(predicate = () => true) {
      const taken = [];
      for (let index = deferredActions.length - 1; index >= 0; index--) {
        if (predicate(deferredActions[index])) taken.unshift(...deferredActions.splice(index, 1));
      }
      return taken;
    },
    close(event, window, { isMain = false, runtime = null, hideRelayWindow, keepApp = true } = {}) {
      event.preventDefault();
      if (keepApp && runtime?.relayHostId) {
        persistGeometry(window, true);
        return hideRelayWindow();
      }
      if (closing.has(window)) return;
      if (keepApp) {
        window.__ocBackgroundClosing = true;
        persistGeometry(window, true);
      }
      const contents = window.webContents;
      const storage = contents.session;
      const runtimeKey = window.__ocRuntimeKey || runtime?.runtimeKey;
      if (isMain) previousMain = configuredHosts && isRemovedHost(runtimeKey, configuredHosts) ? null : {
        url: contents.getURL(), runtime: { ...runtime, runtimeKey, explicitRuntime: true },
      };
      const ready = keepApp && onBackgroundClose?.({ runtime, runtimeKey, storage, retain: true });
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
          if (keepApp) keepingApp ||= shouldKeepApp(window);
          window.destroy();
        }
      }).catch(() => undefined));
    },
  };
};

export const requiresDesktopTrayListener = (action) => (
  ['respond-permission', 'mark-all-read', 'new-session', 'new-mini-chat', 'main-window-handoff'].includes(action.type)
);

export const isLastVisibleMacWindow = (platform, window, windows, isBrowserPanelPopup) => (
  platform === 'darwin' && !window.__ocContextWindowOwnerId
  && windows.filter((candidate) => !candidate.isDestroyed() && candidate.isVisible() && !candidate.__ocIdleUpdate
    && !isBrowserPanelPopup(candidate) && !candidate.__ocContextWindowOwnerId).length <= 1
);

const httpAddress = (value) => {
  const trimmed = readTrimmedString(value);
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? trimmed : '';
  } catch {
    return '';
  }
};

export function resolveClosingRuntime(window, context) {
  const key = window.__ocRuntimeKey;
  const fallback = window.__ocRuntimeConfig;
  const host = resolveHostEntryForRuntimeKey(key, context);
  if (host) {
    const directUrl = httpAddress(host.apiUrl) || httpAddress(host.url);
    const relayHostId = host.relay && (window.__ocPrivateRelay !== false || !directUrl) ? host.id : '';
    const apiBaseUrl = relayHostId ? '' : directUrl;
    return { apiBaseUrl, clientToken: host.clientToken || '', requestHeaders: host.requestHeaders || {}, relayHostId, explicitRuntime: true };
  }
  return fallback;
}

const sameAddress = (left, right) => left?.replace(/\/+$/, '') === right?.replace(/\/+$/, '');

const resolveWindowHostRuntime = (window, context) => {
  const host = window?.__ocEffectiveRuntime ? resolveHostEntryForRuntimeKey(window.__ocRuntimeKey, context) : null;
  if (!host) return null;
  const directUrl = httpAddress(host.apiUrl) || httpAddress(host.url);
  const relayHostId = host.relay ? host.id : '';
  const apiBaseUrl = relayHostId ? '' : directUrl;
  return { host, relayHostId, apiBaseUrl, runtimeKey: window.__ocRuntimeKey || '' };
};

const stayedOnCreationRuntime = (created, { relayHostId, apiBaseUrl, runtimeKey }) => {
  const createdRuntimeKey = created?.runtimeKey || (created?.relayHostId ? `host:${created.relayHostId}` : 'local');
  const sameKey = !runtimeKey || runtimeKey === createdRuntimeKey;
  if (!sameKey) return false;
  if (runtimeKey === 'local' && !created?.relayHostId && created?.apiBaseUrl === '') return true;
  return relayHostId ? relayHostId === created?.relayHostId : !created?.relayHostId && sameAddress(apiBaseUrl, created?.apiBaseUrl);
};

export function bootRuntimeForWindow(window, context) {
  const created = window?.__ocRuntimeConfig;
  const resolved = resolveWindowHostRuntime(window, context);
  if (!resolved) return created;
  const { host, relayHostId, apiBaseUrl } = resolved;
  if (stayedOnCreationRuntime(created, resolved)) {
    const signedInAgain = !relayHostId && created.runtimeKey === `host:${host.id}` && host.clientToken && host.clientToken !== created.clientToken;
    const current = signedInAgain ? { ...created, clientToken: host.clientToken } : created;
    return window.__ocRuntimeSwitched ? { ...current, explicitRuntime: true, runtimeKey: window.__ocRuntimeKey || created?.runtimeKey || '' } : current;
  }
  return {
    apiBaseUrl,
    clientToken: relayHostId ? '' : host.clientToken || '',
    requestHeaders: relayHostId ? {} : host.requestHeaders || {},
    relayHostId,
    explicitRuntime: true,
    runtimeKey: window.__ocRuntimeKey,
  };
}

export function bootAddressForWindow(window, context, { apiBaseUrl }) {
  const runtime = bootRuntimeForWindow(window, context);
  return runtime?.relayHostId ? null : runtime?.apiBaseUrl || apiBaseUrl;
}

export function targetForWindowReopen(previous, context) {
  const { url, runtime } = previous;
  const host = resolveHostEntryForRuntimeKey(runtime?.runtimeKey, context);
  if (!host) return previous;
  const nextRuntime = { ...runtime, apiBaseUrl: host.apiUrl || host.url, clientToken: host.clientToken || '', requestHeaders: host.requestHeaders || {} };
  const previousPage = URL.parse(url);
  const previousApi = URL.parse(runtime.apiBaseUrl);
  const hostPage = URL.parse(host.url);
  if (!hostPage || !previousPage || previousPage.origin !== previousApi?.origin || hostPage.origin === previousPage.origin) {
    return { url, runtime: nextRuntime };
  }
  previousPage.protocol = hostPage.protocol;
  previousPage.hostname = hostPage.hostname;
  previousPage.port = hostPage.port;
  previousPage.username = hostPage.username;
  previousPage.password = hostPage.password;
  return { url: previousPage.href, runtime: nextRuntime };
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

export function updateWindowRuntime(window, args, context, notifications) {
  if (!window || window.isDestroyed()) return;
  if (!window.__ocNotificationOwner) {
    window.__ocNotificationOwner = true;
    window.once('closed', () => notifications.release(window));
  }
  window.__ocRuntimeKey = readTrimmedString(args.runtimeKey);
  window.__ocPrivateRelay = args.privateRelay === true;
  const resolvedContext = context();
  window.__ocEffectiveRuntime = resolveClosingRuntime(window, resolvedContext);
  const resolved = resolveWindowHostRuntime(window, resolvedContext);
  if (resolved && !stayedOnCreationRuntime(window.__ocRuntimeConfig, resolved)) {
    window.__ocRuntimeSwitched = true;
  }
  notifications.start({ runtime: window.__ocEffectiveRuntime, runtimeKey: window.__ocRuntimeKey, storage: window.webContents.session, owner: window });
}
