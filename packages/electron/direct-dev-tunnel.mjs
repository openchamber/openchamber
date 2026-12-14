import {
  directSessionAllowsWebSocketRoute,
  directSessionHostId,
  directSessionRuntimeHostId,
} from './direct-session-policy.mjs';

const INERT_UPSTREAM = Object.freeze({
  send: () => null,
  close: () => {},
  pause: () => {},
  resume: () => {},
});

const closeQuietly = (socket) => {
  try {
    socket.close(1000, 'retired');
  } catch {
    try {
      socket.close();
    } catch {
    }
  }
};

const bufferOf = (data) => (Buffer.isBuffer(data) ? data : Buffer.from(data));

const previewUrl = (localPort) => `http://openchamber-preview.localhost:${localPort}/`;

export const createDirectDevTunnel = ({
  openTunnel = async () => { throw new Error('The dev preview tunnel is unavailable'); },
  hostForUrl = () => null,
  recordFor = () => null,
  checkIdentity = async () => ({ status: 'unavailable' }),
  isVerified = () => false,
  isTrustedSender = () => false,
  WebSocketClass = null,
  appSession = null,
  hostIdOf = directSessionHostId,
  runtimeHostIdOf = directSessionRuntimeHostId,
  log = console,
} = {}) => {
  const entries = new Map();
  const watchedSenders = new Set();
  let closed = false;

  const keyOf = (baseUrl, port, upstream) => `${baseUrl}|${upstream}|${port}`;

  const retireEntry = (entry) => {
    if (entry.retired) return;
    entry.retired = true;
    if (entries.get(entry.key) === entry) entries.delete(entry.key);
    try {
      entry.close?.();
    } catch (error) {
      log.warn?.('[direct-session] could not close a preview tunnel:', error?.message || error);
    }
  };

  const retireWhere = (predicate) => {
    for (const entry of [...entries.values()]) {
      if (predicate(entry)) retireEntry(entry);
    }
  };

  const liveHost = (entry) => {
    const host = hostForUrl(entry.baseUrl);
    if (!host || hostIdOf(host) !== entry.hostId) return null;
    const record = recordFor(host);
    if (!record || record.generation !== entry.generation) return null;
    return { host, record };
  };

  const createDial = (entry, target) => (events) => {
    let socket = null;
    let done = false;
    const fail = (reason) => {
      if (done) return;
      done = true;
      events.error(new Error(reason));
    };

    const live = liveHost(entry);
    if (!live) {
      fail('direct-preview-retired');
      return INERT_UPSTREAM;
    }
    if (!isVerified(live.host, live.record)) {
      fail('direct-preview-login-required');
      return INERT_UPSTREAM;
    }
    if (!directSessionAllowsWebSocketRoute(live.host, target)) {
      fail('direct-preview-route-not-allowed');
      return INERT_UPSTREAM;
    }
    if (!WebSocketClass) {
      fail('direct-preview-unavailable');
      return INERT_UPSTREAM;
    }
    try {
      socket = new WebSocketClass(target, { session: live.record.session, useSessionCookies: true });
    } catch (error) {
      fail(`direct-preview-failed: ${error?.message || error}`);
      return INERT_UPSTREAM;
    }
    socket.binaryType = 'nodebuffer';
    socket.onopen = () => {
      if (done) return;
      if (!liveHost(entry)) {
        done = true;
        closeQuietly(socket);
        return;
      }
      events.open();
    };
    socket.onmessage = (message) => {
      if (done) return;
      const data = message?.data;
      if (data === undefined || data === null) return;
      events.data(bufferOf(data));
    };
    socket.onerror = () => fail('direct-preview-failed');
    socket.onclose = () => {
      if (done) return;
      done = true;
      events.close();
    };

    return {
      send: (chunk) => {
        if (done) return null;
        try {
          socket.send(chunk);
        } catch {
        }
        return null;
      },
      close: () => {
        if (done) return;
        done = true;
        closeQuietly(socket);
      },
      pause: () => {},
      resume: () => {},
    };
  };

  const watchSender = (sender) => {
    if (!sender?.once || watchedSenders.has(sender)) return;
    watchedSenders.add(sender);
    sender.once('destroyed', () => {
      watchedSenders.delete(sender);
      retireWhere((entry) => entry.senderId === sender.id);
    });
  };

  const open = async ({ sender = null, frame = null, runtimeKey = '', baseUrl = '', port = 0, upstream = 'host' } = {}) => {
    const base = String(baseUrl || '').trim();
    const remotePort = Number.parseInt(String(port), 10);
    const host = hostForUrl(base);
    if (!host) return null;
    if (closed) return { active: true, error: 'unavailable' };

    const senderId = Number.isInteger(sender?.id) ? sender.id : null;
    if (
      senderId === null
      || !appSession
      || sender.session !== appSession
      || !frame
      || frame.parent
      || !isTrustedSender(sender)
    ) {
      return { active: true, error: 'untrusted-sender' };
    }

    const hostId = hostIdOf(host);
    const runtimeHostId = runtimeHostIdOf(runtimeKey);
    if (runtimeHostId && runtimeHostId !== hostId) return { active: true, error: 'runtime-mismatch' };

    const route = new URL(base);
    route.pathname = `${route.pathname.replace(/\/+$/, '')}/api/dev-tunnel`;
    route.search = '';
    route.hash = '';
    if (!directSessionAllowsWebSocketRoute(host, route.toString())) {
      return { active: true, error: 'route-not-allowed' };
    }

    const record = recordFor(host);
    if (!record?.session) return { active: true, error: 'unavailable' };
    watchSender(sender);

    const generation = record.generation;
    const key = keyOf(base, remotePort, upstream);
    const existing = entries.get(key);
    if (existing && existing.senderId === senderId && existing.hostId === hostId && existing.generation === generation) {
      if (existing.localPort > 0) return { active: true, localPort: existing.localPort, reused: true, url: previewUrl(existing.localPort) };
      const opened = await existing.pending;
      if (existing.retired) return { active: true, hostId, error: 'retired' };
      return { active: true, localPort: opened.localPort, reused: true, url: previewUrl(opened.localPort) };
    }
    if (existing) retireEntry(existing);

    if (!isVerified(host, record)) {
      const identity = await checkIdentity(host, record);
      if (identity.status !== 'verified') {
        return {
          active: true,
          hostId,
          error: identity.status === 'identity-mismatch' ? 'identity-mismatch' : 'login-required',
        };
      }
    }
    if (closed) return { active: true, error: 'unavailable' };
    if (!liveHost({ baseUrl: base, hostId, generation }) || !isVerified(host, record)) {
      return { active: true, hostId, error: 'login-required' };
    }

    const entry = {
      key,
      baseUrl: base,
      hostId,
      senderId,
      generation,
      localPort: 0,
      close: null,
      pending: null,
      retired: false,
    };
    entries.set(key, entry);
    entry.pending = openTunnel({
      baseUrl: base,
      port: remotePort,
      upstream,
      dial: (target) => createDial(entry, target),
    });

    let opened;
    try {
      opened = await entry.pending;
    } catch (error) {
      if (entries.get(key) === entry) entries.delete(key);
      throw error;
    }
    if (entry.retired) {
      try {
        opened.close?.();
      } catch {
      }
      return { active: true, hostId, error: 'retired' };
    }
    entry.localPort = opened.localPort;
    entry.close = opened.close;
    return { active: true, localPort: opened.localPort, reused: opened.reused === true, url: previewUrl(opened.localPort) };
  };

  return {
    open,
    retireHost: (hostId) => {
      const id = String(hostId || '');
      retireWhere((entry) => entry.hostId === id);
    },
    retireSender: (senderId) => retireWhere((entry) => entry.senderId === senderId),
    retireForRuntime: (senderId, runtimeKey) => {
      const hostId = runtimeHostIdOf(runtimeKey);
      retireWhere((entry) => entry.senderId === senderId && (!hostId || entry.hostId !== hostId));
    },
    closeAll: () => {
      closed = true;
      retireWhere(() => true);
    },
  };
};
