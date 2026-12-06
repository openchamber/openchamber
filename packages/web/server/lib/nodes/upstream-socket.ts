import type { ClientRequestArgs, OutgoingHttpHeaders } from 'node:http';
import type { Duplex } from 'node:stream';

import WebSocket from 'ws';
import type { ClientOptions, RawData } from 'ws';

import type { RelayTunnelSocket } from '../relay/tunnel-client.js';
import { NodeError } from './errors.js';

export interface SocketMessage {
  data: Buffer | string;
  binary: boolean;
}

export interface UpstreamSocket {
  readonly protocol: string;
  send(message: SocketMessage): Promise<void>;
  close(code: number, reason: string): void;
  terminate(): void;
  onMessage(listener: (message: SocketMessage) => void): void;
  onClose(listener: (code: number, reason: string) => void): void;
  pause(): void;
  resume(): void;
}

export interface SocketTarget {
  pathWithQuery: string;
  protocols: string[];
  sendOrigin: boolean;
  headers: OutgoingHttpHeaders;
}

const OPEN_TIMEOUT_MS = 15_000;
const NORMAL_CLOSE = 1000;
const RESERVED_CLOSE_CODES = new Set([1004, 1005, 1006, 1015]);
export const RELAY_HIGH_WATER_BYTES = 1024 * 1024;
export const SEND_STALL_MS = 30_000;
export const MAX_QUEUED_BYTES = 8 * 1024 * 1024;
const DRAIN_POLL_MS = 20;

export const sendableCloseCode = (code: number) => (
  (code >= 1000 && code <= 1014 && !RESERVED_CLOSE_CODES.has(code)) || (code >= 3000 && code <= 4999) ? code : NORMAL_CLOSE
);

const asMessage = (data: RawData, binary: boolean): SocketMessage => {
  const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
  return binary ? { data: bytes, binary } : { data: bytes.toString('utf8'), binary };
};

const sizeOf = (message: SocketMessage) => (Buffer.isBuffer(message.data) ? message.data.length : Buffer.byteLength(message.data));

const createInbox = () => {
  const early: SocketMessage[] = [];
  let listener: ((message: SocketMessage) => void) | null = null;
  const closeListeners = new Set<(code: number, reason: string) => void>();
  let closed: { code: number; reason: string } | null = null;
  return {
    message(message: SocketMessage) {
      if (listener) listener(message);
      else early.push(message);
    },
    close(code: number, reason: string) {
      if (closed) return;
      closed = { code, reason };
      for (const each of closeListeners) each(code, reason);
    },
    onMessage(next: (message: SocketMessage) => void) {
      listener = next;
      for (const message of early.splice(0)) next(message);
    },
    onClose(next: (code: number, reason: string) => void) {
      closeListeners.add(next);
      if (closed) next(closed.code, closed.reason);
    },
  };
};

export const openWsUpstream = ({ url, protocols, headers, createConnection, lookup }: {
  url: string;
  protocols: string[];
  headers: OutgoingHttpHeaders;
  createConnection?: (() => Duplex) | undefined;
  lookup?: ClientRequestArgs['lookup'];
}) => new Promise<UpstreamSocket>((resolve, reject) => {
  const options: ClientOptions = { headers, handshakeTimeout: OPEN_TIMEOUT_MS, perMessageDeflate: false, followRedirects: false };
  if (createConnection) options.createConnection = createConnection;
  if (lookup) options.lookup = lookup;
  const ws = new WebSocket(url, protocols, options);
  const inbox = createInbox();
  ws.on('message', (data, binary) => inbox.message(asMessage(data, binary)));
  ws.on('close', (code, reason) => inbox.close(code, reason.toString('utf8')));
  const failed = (error: Error) => reject(new NodeError('node_unreachable', `The machine refused the socket: ${error.message}`));
  ws.once('unexpected-response', (_request, response) => {
    response.resume();
    reject(new NodeError('node_socket_refused', `The machine refused the socket with status ${response.statusCode ?? 0}`, { status: response.statusCode ?? 502 }));
    ws.terminate();
  });
  ws.once('error', failed);
  ws.once('open', () => {
    ws.off('error', failed);
    ws.on('error', () => undefined);
    resolve({
      get protocol() { return ws.protocol; },
      send: (message) => new Promise<void>((done, fail) => {
        if (ws.readyState !== WebSocket.OPEN) { fail(new Error('The machine\'s socket is closed')); return; }
        ws.send(message.data, { binary: message.binary }, (error) => (error ? fail(error) : done()));
      }),
      close: (code, reason) => ws.close(sendableCloseCode(code), reason),
      terminate: () => ws.terminate(),
      onMessage: inbox.onMessage,
      onClose: inbox.onClose,
      pause: () => ws.pause(),
      resume: () => ws.resume(),
    });
  });
});

const relayMessage = (data: string | ArrayBuffer): SocketMessage => (
  data instanceof ArrayBuffer ? { data: Buffer.from(new Uint8Array(data)), binary: true } : { data, binary: false }
);

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms).unref?.(); });

const RELAY_OPEN = 1;

const drained = async (socket: RelayTunnelSocket, highWater: number, stallMs: number) => {
  const deadline = Date.now() + stallMs;
  while (socket.bufferedAmount > highWater) {
    if (socket.readyState !== RELAY_OPEN) throw new Error('The relay socket is closed');
    if (Date.now() >= deadline) throw new Error('The relay tunnel stopped taking data');
    await sleep(DRAIN_POLL_MS);
  }
};

export const openRelayUpstream = (open: () => RelayTunnelSocket, { highWater = RELAY_HIGH_WATER_BYTES, stallMs = SEND_STALL_MS } = {}) => new Promise<UpstreamSocket>((resolve, reject) => {
  const socket = open();
  const inbox = createInbox();
  let opened = false;
  socket.onmessage = (event) => inbox.message(relayMessage(event.data));
  socket.onerror = () => undefined;
  socket.onclose = (event) => {
    if (!opened) {
      reject(new NodeError('node_socket_refused', `The machine refused the socket through the relay (${event.code})`, { status: 502 }));
      return;
    }
    inbox.close(event.code, event.reason);
  };
  socket.onopen = () => {
    opened = true;
    resolve({
      get protocol() { return socket.protocol; },
      send: async (message) => {
        socket.send(message.data);
        await drained(socket, highWater, stallMs);
      },
      close: (code, reason) => socket.close(sendableCloseCode(code), reason),
      terminate: () => socket.abort('The hub dropped the socket'),
      onMessage: inbox.onMessage,
      onClose: inbox.onClose,
      pause: () => undefined,
      resume: () => undefined,
    });
  };
});

export interface ClientSocket {
  send(data: Buffer | string, options: { binary: boolean }, callback: (error?: Error) => void): void;
  close(code: number, reason: string): void;
  terminate(): void;
  on(event: 'message', listener: (data: RawData, binary: boolean) => void): void;
  once(event: 'close', listener: (code: number, reason: Buffer) => void): void;
  pause(): void;
  resume(): void;
}

export interface JoinLimits {
  maxQueuedBytes?: number;
  stallMs?: number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}

export const joinSockets = (client: ClientSocket, upstream: UpstreamSocket, { maxQueuedBytes = MAX_QUEUED_BYTES, stallMs = SEND_STALL_MS, setTimer = setTimeout, clearTimer = clearTimeout }: JoinLimits = {}) => {
  let closed = false;
  const teardown = (code: number, reason: string, stalled: 'machine' | 'client' | null = null) => {
    if (closed) return;
    closed = true;
    if (stalled === 'machine') upstream.terminate();
    else upstream.close(code, reason);
    if (stalled === 'client') client.terminate();
    else client.close(sendableCloseCode(code), reason);
    const hardStop = setTimer(() => {
      upstream.terminate();
      client.terminate();
    }, stallMs);
    hardStop.unref?.();
  };

  const direction = (pause: () => void, resume: () => void, deliver: (message: SocketMessage) => Promise<void>, side: 'machine' | 'client') => {
    let chain = Promise.resolve();
    let queued = 0;
    let stopped = false;
    const stall = () => {
      if (!stopped) teardown(1011, `The ${side} stopped taking messages`, side);
    };
    const push = (message: SocketMessage) => {
      if (closed || stopped) return;
      const size = sizeOf(message);
      queued += size;
      if (queued > maxQueuedBytes) {
        teardown(1011, `The ${side} fell too far behind`, side);
        return;
      }
      pause();
      chain = chain.then(async () => {
        if (closed || stopped) return;
        const timer = setTimer(stall, stallMs);
        try {
          await deliver(message);
        } finally {
          clearTimer(timer);
        }
        queued -= size;
        if (queued === 0) resume();
      }).catch(stall);
    };
    return { push, stop: () => { stopped = true; }, drained: () => chain };
  };

  const toUpstream = direction(() => client.pause(), () => client.resume(), (message) => upstream.send(message), 'machine');
  const toClient = direction(() => upstream.pause(), () => upstream.resume(), (message) => new Promise<void>((done, fail) => {
    client.send(message.data, { binary: message.binary }, (error) => (error ? fail(error) : done()));
  }), 'client');
  const closeAfter = (pending: ReturnType<typeof direction>, towardClosed: ReturnType<typeof direction>, closeOther: () => void) => {
    if (closed) return;
    towardClosed.stop();
    void pending.drained().then(() => {
      if (closed) return;
      closed = true;
      closeOther();
    });
  };
  client.on('message', (data, binary) => toUpstream.push(asMessage(data, binary)));
  upstream.onMessage(toClient.push);
  client.once('close', (code, reason) => closeAfter(toUpstream, toClient, () => upstream.close(code, reason.toString('utf8'))));
  upstream.onClose((code, reason) => closeAfter(toClient, toUpstream, () => client.close(sendableCloseCode(code), reason)));
};
