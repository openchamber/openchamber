import type { ClientRequestArgs, OutgoingHttpHeaders } from 'node:http';
import type { Duplex } from 'node:stream';

import WebSocket from 'ws';
import type { ClientOptions, RawData } from 'ws';

import type { RelayTunnelSocket } from '../relay/tunnel-client.js';
import { BUN_OUTDATED, NodeError } from './errors.js';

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
  compress?: boolean | undefined;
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

export const asMessage = (data: RawData, binary: boolean): SocketMessage => {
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

export const openWsUpstream = ({ url, protocols, headers, createConnection, lookup, compress = false }: {
  url: string;
  protocols: string[];
  headers: OutgoingHttpHeaders;
  createConnection?: (() => Duplex) | undefined;
  lookup?: ClientRequestArgs['lookup'];
  compress?: boolean | undefined;
}, Socket: typeof WebSocket = WebSocket) => new Promise<UpstreamSocket>((resolve, reject) => {
  const options: ClientOptions = { headers, handshakeTimeout: OPEN_TIMEOUT_MS, perMessageDeflate: compress, followRedirects: false };
  let handedOver = false;
  if (createConnection) {
    options.createConnection = () => {
      handedOver = true;
      return createConnection();
    };
  }
  if (lookup) options.lookup = lookup;
  const ws = new Socket(url, protocols, options);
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
  if (createConnection && !handedOver) {
    ws.on('error', () => undefined);
    reject(new NodeError(BUN_OUTDATED, 'This version of Bun cannot open a terminal or preview on another machine safely. Update Bun to 1.4.4 or later'));
    ws.terminate();
    return;
  }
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
  highWaterBytes?: number;
  maxQueuedBytes?: number;
  stallMs?: number;
  setTimer?: (callback: () => void, ms: number) => ReturnType<typeof setTimeout>;
  clearTimer?: (timer: ReturnType<typeof setTimeout>) => void;
}

type Side = 'machine' | 'client';
type Timer = ReturnType<typeof setTimeout>;

export type EndpointState = 'open' | 'closing' | 'closed';
export type DirectionState = 'open' | 'draining' | 'closed';

interface Ending {
  code: number;
  reason: string;
}

interface Endpoint {
  side: Side;
  state: EndpointState;
  paused: boolean;
  deadline: Timer | null;
  failure: Ending | null;
  close(code: number, reason: string): void;
  terminate(): void;
  pause(): void;
  resume(): void;
}

interface Direction {
  from: Endpoint;
  to: Endpoint;
  state: DirectionState;
  queue: SocketMessage[];
  queuedBytes: number;
  pumping: boolean;
  stall: Timer | null;
  ending: Ending | null;
  deliver(message: SocketMessage): Promise<void>;
}

export interface JoinState {
  endpoints: Record<Side, EndpointState>;
  directions: Record<'toMachine' | 'toClient', DirectionState>;
}

export const joinSockets = (client: ClientSocket, upstream: UpstreamSocket, { maxQueuedBytes = MAX_QUEUED_BYTES, highWaterBytes = Math.min(RELAY_HIGH_WATER_BYTES, maxQueuedBytes), stallMs = SEND_STALL_MS, setTimer = setTimeout, clearTimer = clearTimeout }: JoinLimits = {}) => {
  const arm = (callback: () => void) => {
    const timer = setTimer(callback, stallMs);
    timer.unref?.();
    return timer;
  };
  const disarm = (timer: Timer | null) => {
    if (timer !== null) clearTimer(timer);
    return null;
  };
  const endpointOf = (side: Side, socket: Pick<Endpoint, 'close' | 'terminate' | 'pause' | 'resume'>): Endpoint => ({
    side, state: 'open', paused: false, deadline: null, failure: null,
    close: (code, reason) => socket.close(code, reason),
    terminate: () => socket.terminate(),
    pause() {
      if (this.paused || this.state === 'closed') return;
      this.paused = true;
      socket.pause();
    },
    resume() {
      if (!this.paused || this.state === 'closed') return;
      this.paused = false;
      socket.resume();
    },
  });
  const clientEnd = endpointOf('client', client);
  const machineEnd = endpointOf('machine', upstream);
  const directionOf = (from: Endpoint, to: Endpoint, deliver: Direction['deliver']): Direction => ({
    from, to, state: 'open', queue: [], queuedBytes: 0, pumping: false, stall: null, ending: null, deliver,
  });
  const toMachine = directionOf(clientEnd, machineEnd, (message) => upstream.send(message));
  const toClient = directionOf(machineEnd, clientEnd, (message) => new Promise<void>((done, fail) => {
    client.send(message.data, { binary: message.binary }, (error) => (error ? fail(error) : done()));
  }));
  const toward = (endpoint: Endpoint) => (endpoint === machineEnd ? toMachine : toClient);
  const from = (endpoint: Endpoint) => (endpoint === machineEnd ? toClient : toMachine);

  const isStopped = (direction: Direction) => direction.state === 'closed';

  const stop = (direction: Direction) => {
    if (direction.state === 'closed') return;
    direction.state = 'closed';
    direction.queue = [];
    direction.queuedBytes = 0;
    direction.stall = disarm(direction.stall);
    direction.from.resume();
  };

  const ended = (endpoint: Endpoint, code: number, reason: string) => {
    if (endpoint.state === 'closed') return;
    endpoint.state = 'closed';
    endpoint.deadline = disarm(endpoint.deadline);
    stop(toward(endpoint));
    drain(from(endpoint), endpoint.failure ?? { code, reason });
  };

  const drop = (endpoint: Endpoint, failure: Ending) => {
    if (endpoint.state === 'closed') return;
    endpoint.failure ??= failure;
    endpoint.deadline = disarm(endpoint.deadline);
    endpoint.terminate();
    ended(endpoint, failure.code, failure.reason);
  };

  const requestClose = (endpoint: Endpoint, { code, reason }: Ending) => {
    if (endpoint.state !== 'open') return;
    endpoint.state = 'closing';
    endpoint.resume();
    endpoint.close(sendableCloseCode(code), reason);
    if (endpoint.state === 'closing') endpoint.deadline = arm(() => drop(endpoint, { code: 1011, reason: `The ${endpoint.side} did not finish closing` }));
  };

  const finish = (direction: Direction) => {
    const ending = direction.ending ?? { code: NORMAL_CLOSE, reason: '' };
    stop(direction);
    requestClose(direction.to, ending);
  };

  const drain = (direction: Direction, ending: Ending) => {
    if (direction.state !== 'open') return;
    direction.state = 'draining';
    direction.ending = ending;
    if (!direction.pumping) finish(direction);
  };

  const pump = async (direction: Direction) => {
    if (direction.pumping) return;
    direction.pumping = true;
    while (direction.state !== 'closed' && direction.queue.length > 0) {
      const [message] = direction.queue;
      if (message === undefined) break;
      direction.stall = arm(() => drop(direction.to, { code: 1011, reason: `The ${direction.to.side} stopped taking messages` }));
      const delivered = await direction.deliver(message).then(() => true, () => false);
      direction.stall = disarm(direction.stall);
      if (isStopped(direction)) break;
      if (!delivered) {
        stop(direction);
        requestClose(direction.to, { code: 1011, reason: `The ${direction.to.side} stopped taking messages` });
        break;
      }
      direction.queue.shift();
      direction.queuedBytes -= sizeOf(message);
    }
    direction.pumping = false;
    if (isStopped(direction)) return;
    direction.from.resume();
    if (direction.state === 'draining') finish(direction);
  };

  const push = (direction: Direction, message: SocketMessage) => {
    if (direction.state !== 'open') return;
    direction.queuedBytes += sizeOf(message);
    if (direction.queuedBytes > maxQueuedBytes) {
      drop(direction.to, { code: 1011, reason: `The ${direction.to.side} fell too far behind` });
      return;
    }
    direction.queue.push(message);
    if (direction.queuedBytes >= highWaterBytes) direction.from.pause();
    void pump(direction);
  };

  client.on('message', (data, binary) => push(toMachine, asMessage(data, binary)));
  upstream.onMessage((message) => push(toClient, message));
  client.once('close', (code, reason) => ended(clientEnd, code, reason.toString('utf8')));
  upstream.onClose((code, reason) => ended(machineEnd, code, reason));

  return {
    state: (): JoinState => ({
      endpoints: { client: clientEnd.state, machine: machineEnd.state },
      directions: { toMachine: toMachine.state, toClient: toClient.state },
    }),
  };
};
