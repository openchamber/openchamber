import { randomBytes } from 'node:crypto';
import { BrowserWindow, net } from 'electron';

import { directAssetToken, directAssetUrl } from './direct-asset-scheme.mjs';
import { createDirectDevTunnel } from './direct-dev-tunnel.mjs';
import { createDirectDocumentGrants } from './direct-document-grants.mjs';
import { readDirectSessionIdentity } from './direct-session-identity.mjs';
import { createDirectSessionSockets } from './direct-session-socket.mjs';
import { trackedStreamBody } from './direct-stream-body.mjs';
import {
  directAssetAcceptIsDocument,
  directAssetAllowsContentType,
  directAssetClassForHostUrl,
  directAssetRequestHeaders,
  directAssetResponseHeaders,
  directAssetStatusAllowed,
  directDocumentGrantForHostUrl,
  directSessionAllowsLoginWindowUrl,
  directSessionCanSignIn,
  directSessionHostId,
  directSessionHostUrl,
  directSessionLoginUrl,
  directSessionOptIn,
  directSessionPartition,
  directSessionResponseHeaders,
  directSessionRuntimeHostId,
  expectedDirectSessionServerId,
  findDirectSessionHost,
  isDirectSessionRedirectRefusal,
  matchesDirectSessionHost,
  normalizeDirectSessionUrl,
  sanitizeDirectSessionRequestHeaders,
} from './direct-session-policy.mjs';

const readBody = (body, bodyKind) => {
  if (bodyKind === 'text') return String(body ?? '');
  if (bodyKind === 'bytes') return new Uint8Array(body);
  return undefined;
};

export const createDirectSessions = ({
  sessionFromPartition,
  createLoginWindow = null,
  readHosts = () => [],
  optInStore = { read: () => [], has: () => false, set: () => [] },
  prepareSession = () => {},
  openTunnel = async () => { throw new Error('The dev preview tunnel is unavailable'); },
  isTrustedAppWindow = () => false,
  emitToWindow = () => {},
  appSession = null,
  log = console,
  identityTimeoutMs = 10_000,
  loginTimeoutMs = 5 * 60_000,
  loginPollMs = 1_000,
  assetGrantTtlMs = 10 * 60_000,
  assetGrantLimit = 200,
  now = () => Date.now(),
}) => {
  const records = new Map();
  const requests = new Map();
  const loginStates = new Map();
  const assetGrants = new Map();
  const assetRequests = new Map();
  let nextRequestId = 1;
  let closed = false;
  let sockets = null;

  const hosts = () => {
    const value = readHosts();
    return Array.isArray(value) ? value.filter(Boolean) : [];
  };
  const hostById = (hostId) => hosts().find((host) => directSessionHostId(host) === hostId) || null;
  const optedIn = (host) => Boolean(host) && directSessionOptIn(host, optInStore.read());
  const hostForUrl = (url) => findDirectSessionHost(hosts(), url, optInStore.read());

  const recordFor = (host) => {
    const hostId = directSessionHostId(host);
    let record = records.get(hostId);
    if (record) return record;
    const serverSession = sessionFromPartition(directSessionPartition(hostId));
    try {
      prepareSession(serverSession, host);
    } catch (error) {
      log.warn?.('[direct-session] could not prepare the isolated session:', error?.message || error);
    }
    record = {
      hostId,
      session: serverSession,
      verifiedServerId: '',
      verifiedHostOrigin: '',
      identityFlight: null,
      loginWindow: null,
      requestIds: new Set(),
      generation: 0,
    };
    records.set(hostId, record);
    return record;
  };

  const abortAssetRequests = (tokens) => {
    for (const token of tokens) {
      const entry = assetRequests.get(token);
      if (!entry) continue;
      assetRequests.delete(token);
      for (const controller of entry.controllers) {
        try {
          controller.abort();
        } catch {
        }
      }
    }
  };

  const retireAssetGrants = (hostId, senderId = null) => {
    const retired = new Set();
    for (const [token, grant] of assetGrants) {
      if (hostId !== null && grant.hostId !== hostId) continue;
      if (senderId !== null && grant.senderId !== senderId) continue;
      assetGrants.delete(token);
      retired.add(token);
    }
    abortAssetRequests(retired);
  };

  const forgetVerification = (record) => {
    record.verifiedServerId = '';
    record.verifiedHostOrigin = '';
    record.generation += 1;
    sockets?.retireHost(record.hostId);
    devTunnels.retireHost(record.hostId);
    retireAssetGrants(record.hostId);
    documents.retireHost(record.hostId);
  };

  const checkIdentity = (host, record = recordFor(host), { discover = false } = {}) => {
    if (record.identityFlight) return record.identityFlight;
    const flight = readDirectSessionIdentity({
      host,
      discover,
      timeoutMs: identityTimeoutMs,
      sessionFetch: (url, init) => record.session.fetch(url, init),
    }).then((result) => {
      if (result.status === 'verified') {
        record.verifiedServerId = result.serverId ?? '';
        record.verifiedHostOrigin = result.origin ?? '';
      }
      return result;
    }).finally(() => {
      if (record.identityFlight === flight) record.identityFlight = null;
    });
    record.identityFlight = flight;
    return flight;
  };

  const isVerified = (host, record) => (
    record.verifiedServerId !== ''
    && record.verifiedServerId === expectedDirectSessionServerId(host)
    && record.verifiedHostOrigin === (directSessionHostUrl(host)?.origin ?? '')
  );

  sockets = createDirectSessionSockets({
    appSession,
    checkIdentity,
    createWebSocket: (url, options) => new net.WebSocket(url, options),
    emitToWindow,
    hostForUrl,
    hostIdOf: directSessionHostId,
    isTrustedSender: isTrustedAppWindow,
    isVerified,
    log,
    recordFor,
    runtimeHostIdOf: directSessionRuntimeHostId,
  });
  const devTunnels = createDirectDevTunnel({
    hostForUrl, recordFor, checkIdentity, isVerified, isTrustedSender: isTrustedAppWindow, openTunnel, WebSocketClass: net.WebSocket, appSession, log });
  const documents = createDirectDocumentGrants({
    appSession,
    hostForUrl,
    hostById,
    isOptedIn: (hostId) => optedIn(hostById(hostId)),
    recordFor,
    recordById: (hostId) => records.get(hostId) ?? null,
    matchesHost: matchesDirectSessionHost,
    isTrustedAppWindow,
    documentGrantForHostUrl: directDocumentGrantForHostUrl,
    runtimeKeyFor: (webContents) => {
      const owner = BrowserWindow.fromWebContents(webContents);
      return owner?.__ocRuntimeKey || owner?.__ocRuntimeConfig?.runtimeKey || '';
    },
    now,
    ttlMs: assetGrantTtlMs,
    limit: assetGrantLimit,
    log,
  });

  const settleLogin = (hostId, result) => {
    const entry = loginStates.get(hostId);
    if (!entry) return;
    loginStates.delete(hostId);
    clearTimeout(entry.timer);
    entry.resolve(result);
  };

  const closeLoginWindow = (hostId) => {
    const record = records.get(hostId);
    const window = record?.loginWindow;
    if (!window) return;
    record.loginWindow = null;
    if (!window.isDestroyed()) window.destroy();
  };

  const openLoginWindow = (host, record) => {
    if (!createLoginWindow) return null;
    if (record.loginWindow && !record.loginWindow.isDestroyed()) {
      record.loginWindow.focus?.();
      return record.loginWindow;
    }
    for (const [otherId, other] of records) {
      if (otherId !== record.hostId && other.loginWindow) closeLoginWindow(otherId);
    }
    const loginWindow = createLoginWindow({
      title: 'Sign in',
      webPreferences: {
        session: record.session,
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webviewTag: false,
      },
    });
    if (!loginWindow) return null;
    record.loginWindow = loginWindow;
    loginWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    loginWindow.webContents.on('will-navigate', (event, url) => {
      if (!directSessionAllowsLoginWindowUrl(url)) event.preventDefault();
    });
    loginWindow.on('closed', () => {
      if (record.loginWindow === loginWindow) record.loginWindow = null;
      settleLogin(record.hostId, { status: 'closed' });
    });
    const loginUrl = directSessionLoginUrl(host);
    loginWindow.loadURL(loginUrl).catch((error) => {
      if (loginWindow.isDestroyed() || record.loginWindow !== loginWindow) return;
      log.warn?.('[direct-session] the login page failed to load:', error?.message || error);
    });
    return loginWindow;
  };

  const login = (hostId) => {
    const host = hostById(hostId);
    if (!host || !directSessionCanSignIn(host)) return Promise.resolve({ status: 'unavailable' });
    if (expectedDirectSessionServerId(host) && !optedIn(host)) return Promise.resolve({ status: 'not-opted-in' });
    const existing = loginStates.get(hostId);
    if (existing) return existing.promise;
    const record = recordFor(host);
    let resolve;
    const promise = new Promise((settle) => { resolve = settle; });
    const timer = setTimeout(() => {
      settleLogin(hostId, { status: 'timeout' });
      closeLoginWindow(hostId);
    }, loginTimeoutMs);
    loginStates.set(hostId, { promise, resolve, timer });
    const discovery = (target) => expectedDirectSessionServerId(target) === '';
    const settled = (result) => result.status === 'verified'
      || result.status === 'identity-mismatch'
      || result.status === 'discovered';

    void (async () => {
      const first = await checkIdentity(host, record, { discover: discovery(host) });
      if (settled(first)) {
        settleLogin(hostId, first);
        return;
      }
      if (!hostById(hostId)) {
        settleLogin(hostId, { status: 'removed' });
        return;
      }
      if (!openLoginWindow(host, record)) {
        settleLogin(hostId, { status: 'unavailable' });
        return;
      }
      const poll = async () => {
        if (!loginStates.has(hostId)) return;
        const currentHost = hostById(hostId);
        if (!currentHost) {
          settleLogin(hostId, { status: 'removed' });
          return;
        }
        const result = await checkIdentity(currentHost, record, { discover: discovery(currentHost) });
        if (settled(result)) {
          settleLogin(hostId, result);
          if (record.loginWindow && !record.loginWindow.isDestroyed()) record.loginWindow.close();
          return;
        }
        setTimeout(poll, loginPollMs);
      };
      setTimeout(poll, loginPollMs);
    })();
    return promise;
  };

  const finishRequest = (request) => {
    requests.delete(request.id);
    records.get(request.hostId)?.requestIds.delete(request.id);
  };

  const cancelRequest = (request) => {
    if (!request || request.canceled) return;
    request.canceled = true;
    try {
      request.controller.abort();
    } catch {
    }
    void request.reader?.cancel().catch(() => {});
    finishRequest(request);
  };

  const startRequest = async ({ senderId, runtimeKey = '', url, method = 'GET', headers = [], body = null, bodyKind = 'none' }) => {
    if (closed) return { active: false };
    const host = hostForUrl(url);
    if (!host) return { active: false };
    const runtimeHostId = directSessionRuntimeHostId(runtimeKey);
    if (runtimeHostId && runtimeHostId !== directSessionHostId(host)) return { active: false };
    const record = recordFor(host);
    if (!isVerified(host, record)) {
      const identity = await checkIdentity(host, record);
      if (identity.status !== 'verified') {
        const proxySessionRequired = identity.status === 'not-authenticated';
        const result = {
          active: true,
          hostId: record.hostId,
          error: identity.status === 'identity-mismatch' ? 'identity-mismatch' : 'login-required',
        };
        if (proxySessionRequired) result.proxySessionRequired = true;
        return result;
      }
    }
    const controller = new AbortController();
    let response;
    try {
      response = await record.session.fetch(url, {
        method,
        headers: sanitizeDirectSessionRequestHeaders(headers),
        body: readBody(body, bodyKind),
        credentials: 'include',
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (error) {
      forgetVerification(record);
      const proxySessionRequired = isDirectSessionRedirectRefusal(error);
      const result = {
        active: true,
        hostId: record.hostId,
        error: proxySessionRequired ? 'login-required' : 'request-failed',
        message: error?.message || String(error),
      };
      if (proxySessionRequired) result.proxySessionRequired = true;
      return result;
    }
    if (response.status === 401 || response.status === 403) forgetVerification(record);
    const id = String(nextRequestId++);
    const request = {
      id,
      hostId: record.hostId,
      senderId,
      controller,
      reader: response.body ? response.body.getReader() : null,
      canceled: false,
      readChain: Promise.resolve(),
    };
    requests.set(id, request);
    record.requestIds.add(id);
    return {
      active: true,
      requestId: id,
      status: response.status,
      statusText: response.statusText,
      headers: directSessionResponseHeaders([...response.headers]),
    };
  };

  const readChunk = ({ senderId, requestId }) => {
    const request = requests.get(requestId);
    if (!request || request.senderId !== senderId) {
      return Promise.reject(new Error('direct-session-request-not-found'));
    }
    if (request.canceled) return Promise.resolve({ done: true });
    const next = request.readChain.then(async () => {
      if (request.canceled) return { done: true };
      if (!request.reader) {
        finishRequest(request);
        return { done: true };
      }
      try {
        const { done, value } = await request.reader.read();
        if (done) {
          finishRequest(request);
          return { done: true };
        }
        return { done: false, chunk: value };
      } catch (error) {
        finishRequest(request);
        if (request.canceled) return { done: true };
        throw new Error(error?.message || 'direct-session-read-failed');
      }
    });
    request.readChain = next.catch(() => {});
    return next;
  };

  const cancel = ({ senderId, requestId }) => {
    const request = requests.get(requestId);
    if (!request || request.senderId !== senderId) return false;
    cancelRequest(request);
    return true;
  };

  const cancelSender = (senderId) => {
    for (const request of [...requests.values()]) {
      if (request.senderId === senderId) cancelRequest(request);
    }
    sockets?.retireSender(senderId);
    retireAssetGrants(null, senderId);
    documents.retireSender(senderId);
  };

  const pruneAssetGrants = () => {
    const timestamp = now();
    for (const [token, grant] of assetGrants) {
      if (grant.expiresAt <= timestamp) assetGrants.delete(token);
    }
    while (assetGrants.size >= assetGrantLimit) {
      let oldest = null;
      for (const [token, grant] of assetGrants) {
        if (!oldest || grant.expiresAt < oldest.grant.expiresAt) oldest = { token, grant };
      }
      if (!oldest) return;
      assetGrants.delete(oldest.token);
    }
  };

  const mintAssetUrl = ({ senderFrame = null, senderWebContents = null, url = '' } = {}) => {
    if (closed || !appSession) return null;
    if (!senderFrame || senderFrame.parent) return null;
    if (!senderWebContents || senderWebContents.session !== appSession) return null;
    if (!isTrustedAppWindow(senderWebContents)) return null;
    const host = hostForUrl(url);
    const target = normalizeDirectSessionUrl(url);
    if (!host || !target) return null;
    const owner = BrowserWindow.fromWebContents(senderWebContents);
    const runtimeHostId = directSessionRuntimeHostId(owner?.__ocRuntimeKey || owner?.__ocRuntimeConfig?.runtimeKey || '');
    if (runtimeHostId && runtimeHostId !== directSessionHostId(host)) return null;
    const className = directAssetClassForHostUrl(host, target.toString());
    if (!className) return null;
    const record = recordFor(host);
    pruneAssetGrants();
    const token = randomBytes(24).toString('hex');
    const timestamp = now();
    assetGrants.set(token, {
      token,
      hostId: record.hostId,
      url: target.toString(),
      className,
      generation: record.generation,
      senderId: senderWebContents.id ?? null,
      createdAt: timestamp,
      expiresAt: timestamp + assetGrantTtlMs,
    });
    return directAssetUrl(token);
  };

  const refuseAsset = (status) => new Response(null, { status });

  const handleAssetRequest = async (request) => {
    if (closed) return refuseAsset(403);
    const token = directAssetToken(request?.url);
    const grant = token ? assetGrants.get(token) : null;
    if (!grant || grant.expiresAt <= now()) {
      if (token) assetGrants.delete(token);
      return refuseAsset(403);
    }
    const record = records.get(grant.hostId);
    const host = hostById(grant.hostId);
    if (!record || record.generation !== grant.generation || !optedIn(host) || !matchesDirectSessionHost(host, grant.url)) {
      assetGrants.delete(token);
      return refuseAsset(403);
    }
    const method = String(request.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') return refuseAsset(405);
    if (directAssetAcceptIsDocument(request.headers.get('accept') || '') && grant.className !== 'pdf') {
      return refuseAsset(403);
    }

    grant.expiresAt = now() + assetGrantTtlMs;
    const controller = new AbortController();
    const entry = assetRequests.get(token) ?? { hostId: grant.hostId, controllers: new Set() };
    entry.controllers.add(controller);
    assetRequests.set(token, entry);
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      entry.controllers.delete(controller);
      if (entry.controllers.size === 0) assetRequests.delete(token);
    };

    let upstream;
    try {
      upstream = await record.session.fetch(grant.url, {
        method,
        headers: directAssetRequestHeaders(request.headers),
        credentials: 'include',
        redirect: 'error',
        signal: controller.signal,
      });
    } catch (error) {
      finish();
      return refuseAsset(isDirectSessionRedirectRefusal(error) ? 403 : 502);
    }

    const status = upstream.status;
    if (status === 416 && upstream.headers.get('content-range')) {
      await upstream.body?.cancel().catch(() => {});
      finish();
      return new Response(null, { status: 416, headers: directAssetResponseHeaders([...upstream.headers]) });
    }
    if (status === 401 || status === 403) {
      await upstream.body?.cancel().catch(() => {});
      finish();
      return refuseAsset(403);
    }
    if (!directAssetStatusAllowed(status) || status === 416 || (status === 206 && !upstream.headers.get('content-range'))) {
      await upstream.body?.cancel().catch(() => {});
      finish();
      return refuseAsset(502);
    }
    if (!directAssetAllowsContentType(grant.className, upstream.headers.get('content-type') || '')) {
      await upstream.body?.cancel().catch(() => {});
      finish();
      return refuseAsset(415);
    }

    const headers = directAssetResponseHeaders([...upstream.headers]);
    const body = method === 'HEAD' || !upstream.body ? null : trackedStreamBody(upstream.body, controller, finish);
    if (!body) finish();
    return new Response(body, { status, headers });
  };

  const statusForUrl = (url) => {
    const host = hostForUrl(url);
    return { directSession: Boolean(host), hostId: host ? directSessionHostId(host) : null };
  };

  const sessionFetchForUrl = (url) => {
    const host = hostForUrl(url);
    if (!host) return null;
    const record = recordFor(host);
    return (requestUrl, init = {}) => record.session.fetch(requestUrl, { ...init, credentials: 'include' });
  };

  const isOptedIn = (hostId) => optedIn(hostById(hostId));

  const setOptIn = (hostId, enabled) => {
    const id = directSessionHostId({ id: hostId });
    if (!id) return { ok: false };
    optInStore.set(id, enabled);
    if (!enabled) void retireHost(id, { remove: true });
    return { ok: true, hostId: id, enabled: Boolean(enabled) };
  };

  const retireHost = async (hostId, { remove = false } = {}) => {
    sockets?.retireHost(hostId);
    closeLoginWindow(hostId);
    settleLogin(hostId, { status: remove ? 'removed' : 'retired' });
    for (const request of [...requests.values()]) {
      if (request.hostId === hostId) cancelRequest(request);
    }
    const record = records.get(hostId);
    if (!record) return;
    forgetVerification(record);
    if (!remove) return;
    records.delete(hostId);
    await Promise.allSettled([
      record.session.clearStorageData(),
      record.session.clearAuthCache?.(),
    ]);
  };

  const reconcileHosts = async (nextHosts) => {
    const next = new Map((Array.isArray(nextHosts) ? nextHosts : []).map((host) => [directSessionHostId(host), host]));
    for (const hostId of [...records.keys()]) {
      if (!next.has(hostId)) {
        await retireHost(hostId, { remove: true });
      }
    }
  };

  const retireForRuntimeChange = (senderId, runtimeKey) => {
    sockets?.retireForRuntime(senderId, runtimeKey);
    devTunnels.retireForRuntime(senderId, runtimeKey);
    const hostId = directSessionRuntimeHostId(runtimeKey);
    for (const [recordHostId] of records) {
      if (recordHostId !== hostId) {
        closeLoginWindow(recordHostId);
        retireAssetGrants(recordHostId, senderId);
        documents.retireHostForSender(recordHostId, senderId);
      }
    }
    for (const request of [...requests.values()]) {
      if (request.senderId === senderId && request.hostId !== hostId) cancelRequest(request);
    }
  };

  const flush = async () => {
    const pending = [];
    for (const record of records.values()) {
      pending.push(record.session.cookies.flushStore().catch(() => {}));
      try {
        record.session.flushStorageData();
      } catch {
      }
    }
    await Promise.allSettled(pending);
  };

  const closeAll = () => {
    closed = true;
    for (const hostId of [...records.keys()]) closeLoginWindow(hostId);
    for (const hostId of [...loginStates.keys()]) settleLogin(hostId, { status: 'closed' });
    for (const request of [...requests.values()]) cancelRequest(request);
    sockets?.closeAll();
    devTunnels.closeAll();
    retireAssetGrants(null);
    documents.closeAll();
  };

  return {
    cancel,
    cancelSender,
    closeAll,
    closeSocket: sockets.close,
    flush,
    handleAssetRequest,
    handleDocumentRequest: documents.handleRequest,
    isOptedIn,
    login,
    mintAssetUrl,
    mintDocumentUrl: documents.mint,
    openDevTunnel: devTunnels.open,
    openSocket: sockets.open,
    readChunk,
    reconcileHosts,
    retireForRuntimeChange,
    retireHost,
    sendSocket: sockets.send,
    sessionFetchForUrl,
    setOptIn,
    startRequest,
    statusForUrl,
  };
};


