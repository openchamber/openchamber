import { z } from 'zod';

import {
  directSessionAllowsWebSocketRoute,
  directSessionHostId,
  directSessionRuntimeHostId,
  normalizeDirectSessionSocketUrl,
} from './direct-session-policy.mjs';

export const DIRECT_SOCKET_EVENT = 'openchamber:direct-socket';

const SOCKET_OPEN = 1;
const MAX_PROTOCOLS = 16;
const PROTOCOL_TOKEN = /^[\x21-\x7e]+$/;
const textSchema = z.string();
const textOf = (value, fallback = '') => textSchema.safeParse(value).data ?? fallback;

const normalizeProtocols = (value) => {
  const list = Array.isArray(value) ? value : [];
  const protocols = [];
  for (const entry of list) {
    const protocol = textOf(entry).trim();
    if (!protocol || protocol.length > 128 || protocol.includes(',') || !PROTOCOL_TOKEN.test(protocol)) continue;
    if (!protocols.includes(protocol)) protocols.push(protocol);
    if (protocols.length >= MAX_PROTOCOLS) break;
  }
  return protocols;
};

const bytesOf = (data) => {
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return null;
};

const arrayBufferOf = (data) => {
  const bytes = bytesOf(data);
  if (!bytes) return null;
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

const closeReasonOf = (value) => textOf(value);

export const handleDirectSocketEvent = ({
  event,
  args = {},
  sessions,
  windowForSender = () => null,
  watchSender = () => {},
  isTrustedAppWindow = () => false,
}) => {
  if (args?.action === 'open') {
    const browserWindow = windowForSender(event.sender);
    watchSender(event.sender);
    event.returnValue = sessions.openSocket({
      window: browserWindow,
      sender: event.sender,
      frame: event.senderFrame,
      runtimeKey: browserWindow?.__ocRuntimeKey || browserWindow?.__ocRuntimeConfig?.runtimeKey || '',
      url: String(args.url || ''),
      protocols: Array.isArray(args.protocols) ? args.protocols : [],
    });
    return;
  }
  if (!isTrustedAppWindow(event.sender) || event.senderFrame?.parent) return;
  if (args?.action === 'send') sessions.sendSocket({ senderId: event.sender.id, socketId: String(args.socketId || ''), data: args.data ?? null });
  else if (args?.action === 'close') sessions.closeSocket({ senderId: event.sender.id, socketId: String(args.socketId || ''), code: args.code, reason: args.reason });
};

export const createDirectSessionSockets = ({
  createWebSocket,
  emitToWindow = () => {},
  isTrustedSender = () => false,
  appSession = null,
  hostForUrl = () => null,
  hostIdOf = () => '',
  runtimeHostIdOf = () => null,
  recordFor = () => null,
  checkIdentity = async () => ({ status: 'unavailable' }),
  isVerified = () => false,
  log = console,
  defer = (callback) => setImmediate(callback),
} = {}) => {
  const entries = new Map();
  const byHost = new Map();
  const bySender = new Map();
  let nextId = 1;
  let closed = false;

  const track = (map, key, entry) => {
    if (key === null || key === undefined || key === '') return;
    const set = map.get(key) ?? new Set();
    set.add(entry);
    map.set(key, set);
  };

  const untrack = (map, key, entry) => {
    const set = map.get(key);
    if (!set) return;
    set.delete(entry);
    if (set.size === 0) map.delete(key);
  };

  const detach = (entry) => {
    entries.delete(entry.id);
    untrack(byHost, entry.hostId, entry);
    untrack(bySender, entry.senderId, entry);
  };

  const deliver = (entry, type, detail = {}) => {
    try {
      emitToWindow(entry.window, DIRECT_SOCKET_EVENT, { socketId: entry.id, type, ...detail });
    } catch (error) {
      log.warn?.('[direct-session] could not deliver a socket event:', error?.message || error);
    }
  };

  const finish = (entry, { code = 1006, reason = '', error = false, closeSocket = true } = {}) => {
    if (entry.done) return;
    entry.done = true;
    detach(entry);
    const socket = entry.socket;
    entry.socket = null;
    if (closeSocket && socket) {
      try {
        socket.close(1000, 'retired');
      } catch {
        try {
          socket.close();
        } catch {
        }
      }
    }
    if (error) deliver(entry, 'error');
    deliver(entry, 'close', { code, reason });
  };

  const currentHost = (entry) => {
    const host = hostForUrl(entry.target);
    return host && hostIdOf(host) === entry.hostId ? host : null;
  };

  const connect = async (entry, host, record) => {
    if (entry.done || closed) return;
    if (!isVerified(host, record)) {
      let identity = { status: 'unavailable' };
      try {
        identity = await checkIdentity(host, record);
      } catch {
        identity = { status: 'unavailable' };
      }
      if (entry.done || closed) return;
      if (record.generation !== entry.generation) {
        finish(entry);
        return;
      }
      if (identity.status !== 'verified') {
        finish(entry, { error: true });
        return;
      }
    }
    if (!currentHost(entry) || record.generation !== entry.generation) {
      finish(entry);
      return;
    }

    let socket;
    try {
      const options = { session: record.session, useSessionCookies: true };
      if (entry.protocols.length > 0) options.protocols = entry.protocols;
      socket = createWebSocket(entry.target, options);
      socket.binaryType = 'arraybuffer';
    } catch (error) {
      log.warn?.('[direct-session] could not open the socket:', error?.message || error);
      finish(entry, { error: true });
      return;
    }
    if (entry.done) {
      try {
        socket.close();
      } catch {
      }
      return;
    }
    entry.socket = socket;

    socket.onopen = () => {
      if (entry.done) return;
      deliver(entry, 'open', { protocol: textOf(socket.protocol) });
    };
    socket.onmessage = (event) => {
      if (entry.done) return;
      const data = event?.data;
      const text = textSchema.safeParse(data);
      if (text.success) {
        deliver(entry, 'message', { data: text.data });
        return;
      }
      const binary = arrayBufferOf(data);
      if (binary) deliver(entry, 'message', { data: binary });
    };
    socket.onerror = () => {
      if (!entry.done) deliver(entry, 'error');
    };
    socket.onclose = (event) => {
      if (entry.done) return;
      finish(entry, {
        code: Number.isInteger(event?.code) ? event.code : 1006,
        reason: closeReasonOf(event?.reason),
        closeSocket: false,
      });
    };
  };

  const open = ({ window = null, sender = null, frame = null, runtimeKey = '', url = '', protocols = [] } = {}) => {
    if (closed) return { active: false };
    const target = normalizeDirectSessionSocketUrl(url);
    if (!target) return { active: false };
    const host = hostForUrl(target.toString());
    if (!host) return { active: false };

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
    if (!directSessionAllowsWebSocketRoute(host, target.toString())) {
      return { active: true, error: 'route-not-allowed' };
    }

    let record;
    try {
      record = recordFor(host);
    } catch (error) {
      log.warn?.('[direct-session] could not prepare the socket session:', error?.message || error);
      return { active: true, error: 'unavailable' };
    }
    if (!record?.session) return { active: true, error: 'unavailable' };
    const entry = {
      id: String(nextId++),
      hostId,
      senderId,
      window,
      target: target.toString(),
      protocols: normalizeProtocols(protocols),
      generation: record.generation,
      socket: null,
      done: false,
    };
    entries.set(entry.id, entry);
    track(byHost, hostId, entry);
    track(bySender, senderId, entry);
    defer(() => {
      void connect(entry, host, record);
    });
    return { active: true, socketId: entry.id };
  };

  const send = ({ senderId = null, socketId = '', data = null } = {}) => {
    const entry = entries.get(String(socketId));
    if (!entry || entry.done || entry.senderId !== senderId || entry.socket?.readyState !== SOCKET_OPEN) return false;
    try {
      const text = textSchema.safeParse(data);
      if (text.success) {
        entry.socket.send(text.data);
        return true;
      }
      const bytes = bytesOf(data);
      if (!bytes) return false;
      entry.socket.send(bytes);
      return true;
    } catch {
      return false;
    }
  };

  const close = ({ senderId = null, socketId = '', code, reason = '' } = {}) => {
    const entry = entries.get(String(socketId));
    if (!entry || entry.done || entry.senderId !== senderId) return false;
    const socket = entry.socket;
    if (!socket) {
      finish(entry, {
        code: Number.isInteger(code) ? code : 1000,
        reason: textOf(reason),
      });
      return true;
    }
    const closeCode = Number.isInteger(code) && (code === 1000 || (code >= 3000 && code <= 4999)) ? code : 1000;
    try {
      socket.close(closeCode, textOf(reason).slice(0, 120));
    } catch {
      try {
        socket.close();
      } catch {
      }
    }
    return true;
  };

  const retire = (set, reason) => {
    if (!set) return;
    for (const entry of [...set]) finish(entry, { code: 1001, reason });
  };

  const retireHost = (hostId) => retire(byHost.get(String(hostId || '')));

  const retireSender = (senderId) => retire(bySender.get(senderId));

  const retireForRuntime = (senderId, runtimeKey) => {
    const hostId = runtimeHostIdOf(runtimeKey);
    const set = bySender.get(senderId);
    if (!set) return;
    for (const entry of [...set]) {
      if (!hostId || entry.hostId !== hostId) finish(entry, { code: 1001, reason: 'runtime changed' });
    }
  };

  const closeAll = () => {
    closed = true;
    for (const entry of [...entries.values()]) finish(entry, { code: 1001, reason: 'direct session closed' });
  };

  return { close, closeAll, open, retireForRuntime, retireHost, retireSender, send };
};
