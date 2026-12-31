import { WebSocket, type ClientOptions } from 'ws';
import { binding } from '../../native.js';
import { BUN_OUTDATED, NodeError } from './errors.js';
import type * as API from '../../../contracts/lib/nodes/upstream-socket.js';
export type * from '../../../contracts/lib/nodes/upstream-socket.js';

export const RELAY_HIGH_WATER_BYTES = 1024 * 1024;
export const SEND_STALL_MS = 30000;
export const MAX_QUEUED_BYTES = 8 * RELAY_HIGH_WATER_BYTES;
export const sendableCloseCode = binding<typeof API.sendableCloseCode>('spaces.socketCode');
type Message = API.SocketMessage;
type Ending = { code: number; reason: string };
const size = (message: Message) => Buffer.byteLength(message.data);
export const asMessage: typeof API.asMessage = (data, binary) => {
  const buffer = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
  return { data: binary ? buffer : buffer.toString('utf8'), binary };
};
function inbox() {
  const pending: Message[] = [];
  const listeners = new Set<(code: number, reason: string) => void>();
  let deliver: ((message: Message) => void) | undefined;
  let ended: Ending | undefined;
  return {
    receive(message: Message) {
      if (deliver) deliver(message);
      else pending.push(message);
    },
    end(code: number, reason: string) {
      if (ended) return;
      ended = { code, reason };
      for (const listener of listeners) listener(code, reason);
    },
    onMessage(callback: (message: Message) => void) {
      deliver = callback;
      for (const entry of pending.splice(0)) callback(entry);
    },
    onClose(callback: (code: number, reason: string) => void) {
      listeners.add(callback);
      if (ended) callback(ended.code, ended.reason);
    },
  };
}
const send = (socket: Pick<API.ClientSocket, 'send'>, message: Message) => new Promise<void>((resolve, reject) => {
  socket.send(message.data, { binary: message.binary }, error => error ? reject(error) : resolve());
});
export const openWsUpstream: typeof API.openWsUpstream = ({
  url, protocols, headers, createConnection, lookup, compress = false,
}, Socket = WebSocket) => new Promise((resolve, reject) => {
  const options: ClientOptions = { headers, handshakeTimeout: 15000, perMessageDeflate: compress, followRedirects: false };
  let used = false;
  if (createConnection) options.createConnection = () => { used = true; return createConnection(); };
  if (lookup) options.lookup = lookup;
  const socket = new Socket(url, protocols, options);
  const queue = inbox();
  socket.on('message', (data, binary) => queue.receive(asMessage(data, binary)));
  socket.on('close', (code, reason) => queue.end(code, reason.toString('utf8')));
  const fail = (error: Error) => reject(new NodeError('node_unreachable', `The machine refused the socket: ${error.message}`));
  socket.once('unexpected-response', (_req, response) => {
    response.resume();
    reject(new NodeError('node_socket_refused', `The machine refused the socket with status ${response.statusCode ?? 0}`,
      { status: response.statusCode ?? 502 }));
    socket.terminate();
  });
  socket.once('error', fail);
  if (createConnection && !used) {
    socket.on('error', () => undefined);
    reject(new NodeError(BUN_OUTDATED, 'This version of Bun cannot open a terminal or preview on another machine safely. Update Bun to 1.4.4 or later'));
    socket.terminate();
    return;
  }
  socket.once('open', () => {
    socket.off('error', fail);
    socket.on('error', () => undefined);
    resolve({
      get protocol() { return socket.protocol; },
      send: message => socket.readyState === WebSocket.OPEN ? send(socket, message) : Promise.reject(new Error("The machine's socket is closed")),
      close: (code, reason) => socket.close(sendableCloseCode(code), reason),
      terminate: () => socket.terminate(),
      onMessage: queue.onMessage, onClose: queue.onClose,
      pause: () => socket.pause(), resume: () => socket.resume(),
    });
  });
});
export const openRelayUpstream: typeof API.openRelayUpstream = (open, {
  highWater = RELAY_HIGH_WATER_BYTES, stallMs = SEND_STALL_MS,
} = {}) => new Promise((resolve, reject) => {
  const socket = open();
  const queue = inbox();
  let connected = false;
  socket.onmessage = ({ data }) => queue.receive(data instanceof ArrayBuffer ? asMessage(data, true) : { data, binary: false });
  socket.onerror = () => undefined;
  socket.onclose = ({ code, reason }) => {
    if (connected) queue.end(code, reason);
    else reject(new NodeError('node_socket_refused', `The machine refused the socket through the relay (${code})`, { status: 502 }));
  };
  socket.onopen = () => {
    connected = true;
    resolve({
      get protocol() { return socket.protocol; },
      async send(message) {
        socket.send(message.data);
        const deadline = Date.now() + stallMs;
        while (socket.bufferedAmount > highWater) {
          if (socket.readyState !== 1) throw new Error('The relay socket is closed');
          if (Date.now() >= deadline) throw new Error('The relay tunnel stopped taking data');
          await new Promise<void>(done => { setTimeout(done, 20).unref?.(); });
        }
      },
      close: (code, reason) => socket.close(sendableCloseCode(code), reason),
      terminate: () => socket.abort('The hub dropped the socket'),
      onMessage: queue.onMessage, onClose: queue.onClose,
      pause: () => undefined, resume: () => undefined,
    });
  };
});

type Link = {
  socket: API.ClientSocket | API.UpstreamSocket;
  state: API.EndpointState;
  side: 'machine' | 'client';
  paused: boolean;
  failure?: Ending;
  disarm(): void;
  drop(reason: string): void;
  close(ending: Ending): void;
};
type Pipe = {
  from: Link; to: Link; state: API.DirectionState; queue: Message[]; bytes: number; high: number; limit: number;
  disarm(): void; arm(callback: () => void): void; write(message: Message): Promise<void>;
};
const change = binding<(pipe: Pipe, event: 'end' | 'push' | 'sent' | 'error',
  value: Message | Ending, detail?: number | Pipe) => Message | undefined>('spaces.socketEvent');
export const joinSockets: typeof API.joinSockets = (client, upstream, {
  maxQueuedBytes = MAX_QUEUED_BYTES, highWaterBytes = Math.min(maxQueuedBytes, RELAY_HIGH_WATER_BYTES),
  stallMs = SEND_STALL_MS, setTimer = setTimeout, clearTimer = clearTimeout,
} = {}) => {
  function timer() {
    let handle: ReturnType<typeof setTimeout> | null = null;
    return {
      arm(callback: () => void) { handle = setTimer(callback, stallMs); handle.unref?.(); },
      disarm() { if (handle !== null) clearTimer(handle); handle = null; },
    };
  }
  function link(side: Link['side'], socket: Link['socket']): Link {
    const deadline = timer();
    return {
      side, socket, paused: false, state: 'open', disarm: deadline.disarm,
      drop(reason) {
        if (this.state === 'closed') return;
        this.failure ??= { code: 1011, reason: `The ${side} ${reason}` };
        deadline.disarm();
        socket.terminate();
        end(this, this.failure);
      },
      close({ code, reason }) {
        socket.close(sendableCloseCode(code), reason);
        if (this.state === 'closing') deadline.arm(() => this.drop('did not finish closing'));
      },
    };
  }
  const local = link('client', client);
  const machine = link('machine', upstream);
  const pipe = (from: Link, to: Link, write: Pipe['write']): Pipe => ({
    from, to, write, state: 'open', bytes: 0, queue: [], limit: maxQueuedBytes, high: highWaterBytes, ...timer(),
  });
  const forward = pipe(local, machine, message => upstream.send(message));
  const reverse = pipe(machine, local, message => send(client, message));
  function end(side: Link, ending: Ending) {
    change(side === local ? forward : reverse, 'end', side.failure ?? ending, side === local ? reverse : forward);
  }
  async function push(direction: Pipe, message: Message) {
    let next = change(direction, 'push', message, size(message));
    while (next) {
      const reason = 'stopped taking messages';
      direction.arm(() => direction.to.drop(reason));
      const sent = await direction.write(next).then(() => true, () => false);
      direction.disarm();
      next = sent ? change(direction, 'sent', next, size(next))
        : change(direction, 'error', { code: 1011, reason: `The ${direction.to.side} ${reason}` });
    }
  }
  client.on('message', (data, binary) => { void push(forward, asMessage(data, binary)); });
  upstream.onMessage(message => { void push(reverse, message); });
  client.once('close', (code, reason) => end(local, { code, reason: reason.toString('utf8') }));
  upstream.onClose((code, reason) => end(machine, { code, reason }));
  return { state: () => ({
    endpoints: { client: local.state, machine: machine.state },
    directions: { toMachine: forward.state, toClient: reverse.state },
  }) };
};
