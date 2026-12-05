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

export const sendableCloseCode = (code: number) => (
  (code >= 1000 && code <= 1014 && !RESERVED_CLOSE_CODES.has(code)) || (code >= 3000 && code <= 4999) ? code : NORMAL_CLOSE
);

const asMessage = (data: RawData, binary: boolean): SocketMessage => {
  const bytes = Array.isArray(data) ? Buffer.concat(data) : Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
  return binary ? { data: bytes, binary } : { data: bytes.toString('utf8'), binary };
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
      onMessage: (listener) => { ws.on('message', (data, binary) => listener(asMessage(data, binary))); },
      onClose: (listener) => { ws.once('close', (code, reason) => listener(code, reason.toString('utf8'))); },
      pause: () => ws.pause(),
      resume: () => ws.resume(),
    });
  });
});

const relayMessage = (data: string | ArrayBuffer): SocketMessage => (
  data instanceof ArrayBuffer ? { data: Buffer.from(new Uint8Array(data)), binary: true } : { data, binary: false }
);

export const openRelayUpstream = (open: () => RelayTunnelSocket) => new Promise<UpstreamSocket>((resolve, reject) => {
  const socket = open();
  const messages = new Set<(message: SocketMessage) => void>();
  const closes = new Set<(code: number, reason: string) => void>();
  let opened = false;
  socket.onmessage = (event) => { for (const listener of messages) listener(relayMessage(event.data)); };
  socket.onerror = () => undefined;
  socket.onclose = (event) => {
    if (!opened) {
      reject(new NodeError('node_socket_refused', `The machine refused the socket through the relay (${event.code})`, { status: 502 }));
      return;
    }
    for (const listener of closes) listener(event.code, event.reason);
  };
  socket.onopen = () => {
    opened = true;
    resolve({
      get protocol() { return socket.protocol; },
      send: async (message) => { socket.send(message.data); },
      close: (code, reason) => socket.close(sendableCloseCode(code), reason),
      onMessage: (listener) => { messages.add(listener); },
      onClose: (listener) => { closes.add(listener); },
      pause: () => undefined,
      resume: () => undefined,
    });
  };
});

export interface ClientSocket {
  send(data: Buffer | string, options: { binary: boolean }, callback: (error?: Error) => void): void;
  close(code: number, reason: string): void;
  on(event: 'message', listener: (data: RawData, binary: boolean) => void): void;
  once(event: 'close', listener: (code: number, reason: Buffer) => void): void;
  pause(): void;
  resume(): void;
}

const inOrder = (pause: () => void, resume: () => void, deliver: (message: SocketMessage) => Promise<void>, onFailure: () => void) => {
  let chain = Promise.resolve();
  let pending = 0;
  return (message: SocketMessage) => {
    pending += 1;
    pause();
    chain = chain.then(() => deliver(message)).then(() => {
      pending -= 1;
      if (pending === 0) resume();
    }, onFailure);
  };
};

export const joinSockets = (client: ClientSocket, upstream: UpstreamSocket) => {
  let closed = false;
  const closeBoth = (code: number, reason: string) => {
    if (closed) return;
    closed = true;
    upstream.close(code, reason);
    client.close(sendableCloseCode(code), reason);
  };
  const toUpstream = inOrder(() => client.pause(), () => client.resume(), (message) => upstream.send(message), () => closeBoth(1011, 'The machine stopped taking messages'));
  const toClient = inOrder(() => upstream.pause(), () => upstream.resume(), (message) => new Promise<void>((done, fail) => {
    client.send(message.data, { binary: message.binary }, (error) => (error ? fail(error) : done()));
  }), () => closeBoth(1011, 'The client stopped taking messages'));
  client.on('message', (data, binary) => toUpstream(asMessage(data, binary)));
  upstream.onMessage(toClient);
  client.once('close', (code, reason) => {
    if (closed) return;
    closed = true;
    upstream.close(code, reason.toString('utf8'));
  });
  upstream.onClose((code, reason) => {
    if (closed) return;
    closed = true;
    client.close(sendableCloseCode(code), reason);
  });
};
