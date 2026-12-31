
import { z } from 'zod';

const HOST_RUNTIME_KEY_PREFIX = 'host:';
const URL_RUNTIME_KEY_PREFIX = 'url:';

const LOCAL_HOST_ENTRY_ID = 'local';

const optionalString = z.string().catch('').transform((value) => value.trim());

export const readTrimmedString = (value) => optionalString.parse(value);

const notificationInput = z.union([z.looseObject({}), z.array(z.unknown())]);

const runtimeKeyForHostUrl = (raw) => {
  const trimmed = readTrimmedString(raw);
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed);
    url.hash = '';
    url.search = '';
    return `${URL_RUNTIME_KEY_PREFIX}${url.toString().replace(/\/+$/, '')}`;
  } catch {
    return '';
  }
};

export const resolveHostEntryForRuntimeKey = (rawKey, { hosts, localUrl, localClientToken }) => {
  const key = readTrimmedString(rawKey);
  if (!key) return null;
  if (key === LOCAL_HOST_ENTRY_ID) {
    if (!localUrl) return null;
    return { id: LOCAL_HOST_ENTRY_ID, url: localUrl, clientToken: localClientToken || '', requestHeaders: {} };
  }
  if (key.startsWith(HOST_RUNTIME_KEY_PREFIX)) {
    const hostId = key.slice(HOST_RUNTIME_KEY_PREFIX.length);
    return (Array.isArray(hosts) ? hosts : []).find((entry) => entry?.id === hostId) || null;
  }
  if (key.startsWith(URL_RUNTIME_KEY_PREFIX)) {
    return (Array.isArray(hosts) ? hosts : []).find((entry) => runtimeKeyForHostUrl(entry?.apiUrl || entry?.url) === key) || null;
  }
  return null;
};

export const findReusableHostWindowIndex = (windows, hostId, { hosts, localUrl, localClientToken }) => {
  let tagMatch = -1;
  for (let index = 0; index < windows.length; index += 1) {
    const window = windows[index];
    if (!window) continue;
    const reported = readTrimmedString(window.runtimeKey);
    if (reported) {
      if (resolveHostEntryForRuntimeKey(reported, { hosts, localUrl, localClientToken })?.id === hostId) return index;
      continue;
    }
    if (tagMatch < 0 && readTrimmedString(window.hostWindowId) === hostId) tagMatch = index;
  }
  return tagMatch;
};

export const hostReuseCandidate = (window, route) => {
  if (window.isDestroyed() || (route?.extension && (window.__ocMiniChat === true || window.__ocContextWindowOwnerId))) return null;
  return { runtimeKey: window.__ocRuntimeKey, hostWindowId: window.__ocHostWindowId };
};

export const runtimeKeyForDeepLinkHost = (rawHostId) => {
  const hostId = readTrimmedString(rawHostId);
  if (!hostId) return '';
  return hostId === LOCAL_HOST_ENTRY_ID ? LOCAL_HOST_ENTRY_ID : `${HOST_RUNTIME_KEY_PREFIX}${hostId}`;
};

export const deepLinkHostForRuntimeKey = (rawKey) => {
  const key = readTrimmedString(rawKey);
  if (key === LOCAL_HOST_ENTRY_ID) return LOCAL_HOST_ENTRY_ID;
  return key.startsWith(HOST_RUNTIME_KEY_PREFIX) ? key.slice(HOST_RUNTIME_KEY_PREFIX.length) : '';
};

export const resolveSenderHostId = ({ runtimeKey, hostWindowId }, { hosts, localUrl, localClientToken }) => {
  const reported = readTrimmedString(runtimeKey);
  if (!reported) return readTrimmedString(hostWindowId) || null;
  return resolveHostEntryForRuntimeKey(reported, { hosts, localUrl, localClientToken })?.id || null;
};

export const resolveWindowHostId = (window, context) => (window && !window.isDestroyed()
  ? resolveSenderHostId({ runtimeKey: window.__ocRuntimeKey, hostWindowId: window.__ocHostWindowId }, context)
  : null);

export const resolveForwardedNotificationRuntimeKey = ({ runtimeKey, hostWindowId }) => {
  const hostId = readTrimmedString(hostWindowId);
  if (hostId) return runtimeKeyForDeepLinkHost(hostId);
  return readTrimmedString(runtimeKey);
};

export const normalizeNotificationInput = (raw) => {
  const input = notificationInput.catch({}).parse(raw);
  const payload = notificationInput.safeParse(input.payload);
  return payload.success ? { ...input, ...payload.data } : input;
};

export const notificationOpenSessionPayload = (payload) => {
  const sessionId = readTrimmedString(payload?.sessionId);
  if (!sessionId) return null;
  const target = { sessionId, directory: readTrimmedString(payload?.directory) || null };
  const runtimeKey = readTrimmedString(payload?.runtimeKey);
  const messageId = readTrimmedString(payload?.messageId);
  if (runtimeKey) target.runtimeKey = runtimeKey;
  if (messageId) target.messageId = messageId;
  return target;
};

export const readDeepLinkQueryParam = (raw, name) => {
  if (typeof raw !== 'string') return null;
  try {
    const value = new URL(raw).searchParams.get(name);
    return value && value.trim() ? value.trim() : null;
  } catch {
    return null;
  }
};

export const sessionDeepLinkTarget = (link) => {
  const target = { sessionId: link.value };
  if (readDeepLinkQueryParam(link.raw, 'source') === 'jump-list') target.requireKnownSession = true;
  const messageId = readDeepLinkQueryParam(link.raw, 'message');
  if (messageId) target.messageId = messageId;
  const runtimeKey = runtimeKeyForDeepLinkHost(readDeepLinkQueryParam(link.raw, 'host'));
  if (runtimeKey) target.runtimeKey = runtimeKey;
  return target;
};

export const workflowRunLinkTarget = (link) => {
  const runId = readTrimmedString(link?.value);
  const directory = readDeepLinkQueryParam(link?.raw, 'dir');
  if (!runId || !directory) return null;
  const target = { runId, directory };
  const runtimeKey = runtimeKeyForDeepLinkHost(readDeepLinkQueryParam(link.raw, 'host'));
  if (runtimeKey) target.runtimeKey = runtimeKey;
  return target;
};

export const workflowRunHostRoute = (args, context) => {
  const host = resolveHostEntryForRuntimeKey(readTrimmedString(args?.runtimeKey), context);
  const runId = readTrimmedString(args?.runId);
  const directory = readTrimmedString(args?.directory);
  return host && runId && directory ? { host, route: { workflowRun: { runId, directory } } } : null;
};

export const GUEST_EXTENSION_ID = /^[a-z][a-z0-9-]*$/;

export const extensionLinkTarget = (link) => {
  const guestId = readTrimmedString(link?.value);
  if (!GUEST_EXTENSION_ID.test(guestId)) return null;
  const target = { guestId };
  const runtimeKey = runtimeKeyForDeepLinkHost(readDeepLinkQueryParam(link.raw, 'host'));
  if (runtimeKey) target.runtimeKey = runtimeKey;
  return target;
};

export const extensionHostRoute = (args, context) => {
  const host = resolveHostEntryForRuntimeKey(readTrimmedString(args?.runtimeKey), context);
  const guestId = readTrimmedString(args?.guestId);
  return host && GUEST_EXTENSION_ID.test(guestId) ? { host, route: { extension: { guestId } } } : null;
};

export const extensionDeepLink = (payload, protocol, hostId = '') => {
  const guestId = readTrimmedString(payload?.guestId);
  if (readTrimmedString(payload?.sessionId) || readTrimmedString(payload?.workflowRunId) || !GUEST_EXTENSION_ID.test(guestId)) return null;
  const query = hostId ? `?${new URLSearchParams({ host: hostId })}` : '';
  return `${protocol}://extension/${encodeURIComponent(guestId)}${query}`;
};

export const notificationTargetDeepLink = (payload, protocol, hostId = '') => (
  workflowRunDeepLink(payload, protocol, hostId) ?? extensionDeepLink(payload, protocol, hostId)
);

export const workflowRunDeepLink = (payload, protocol, hostId = '') => {
  const runId = readTrimmedString(payload?.workflowRunId);
  const directory = readTrimmedString(payload?.directory);
  if (readTrimmedString(payload?.sessionId) || !runId || !directory) return null;
  const query = new URLSearchParams({ dir: directory });
  if (hostId) query.set('host', hostId);
  return `${protocol}://workflow-run/${encodeURIComponent(runId)}?${query}`;
};

export const stampForwardedNotification = (rawInput, hostWindowId) => {
  const { payload: _nested, ...flat } = normalizeNotificationInput(rawInput);
  return {
    ...flat,
    runtimeKey: resolveForwardedNotificationRuntimeKey({
      runtimeKey: flat.runtimeKey,
      hostWindowId,
    }),
  };
};

export const readTrackerItemTarget = ({ itemUrl, directory, runtimeKey } = {}) => {
  const raw = readTrimmedString(itemUrl);
  if (!raw) return null;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
  const target = { url: url.href };
  const folder = readTrimmedString(directory);
  if (folder) target.directory = folder;
  const key = readTrimmedString(runtimeKey);
  if (key) target.runtimeKey = key;
  return target;
};

export const trackerItemClickArguments = (payload, runtimeKey) => ({
  itemUrl: payload?.itemUrl,
  directory: readTrimmedString(payload?.directory) || null,
  runtimeKey,
});

export const withWindowRoute = (windowUrl, route) => {
  if (!route) return windowUrl;
  try {
    const url = new URL(windowUrl);
    if (route.workflowRun) {
      url.searchParams.set('workflowRun', route.workflowRun.runId);
      url.searchParams.set('workflowDir', route.workflowRun.directory);
      return url.toString();
    }
    if (route.extension) {
      url.searchParams.set('extension', route.extension.guestId);
      return url.toString();
    }
    if (route.trackerItem) {
      url.searchParams.set('item', route.trackerItem.url);
      if (route.trackerItem.directory) url.searchParams.set('itemDir', route.trackerItem.directory);
      return url.toString();
    }
    url.searchParams.set('session', route.sessionId);
    if (route.messageId) url.searchParams.set('message', route.messageId);
    return url.toString();
  } catch {
    return windowUrl;
  }
};

export const windowRouteEvent = (route) => {
  if (route.workflowRun) return ['openchamber:open-workflow-run', route.workflowRun];
  if (route.extension) return ['openchamber:open-extension', route.extension];
  return route.trackerItem ? ['openchamber:open-tracker-item', route.trackerItem] : ['openchamber:open-session', route];
};

const PENDING_CLICK_TTL_MS = 60_000;

/** A clicked target waits here until the main window asks for it; a page that asks later than that has moved on. */
export const createPendingClick = ({ getMainWindow, now }) => {
  let pending = null;
  return {
    hold: (target) => {
      pending = { target, at: now() };
    },
    take: (browserWindow) => {
      const main = getMainWindow();
      if (!browserWindow || !main || browserWindow.id !== main.id) return null;
      const held = pending;
      pending = null;
      return held && now() - held.at < PENDING_CLICK_TTL_MS ? held.target : null;
    },
    liveMainWindow: () => {
      const main = getMainWindow();
      return main && !main.isDestroyed() ? main : null;
    },
  };
};
