import net from 'node:net';
import type { Socket } from 'node:net';
import type { Duplex } from 'node:stream';
import tls from 'node:tls';

import { WebSocket } from 'ws';

import { resolveOutboundProxyEnv } from '../outbound-proxy.js';
import { relayDialBypassesProxy } from './relay-socket.js';
import type { TunnelWireSocket } from './tunnel-client.js';

const WS_CONNECTING = 0;
const WS_CLOSED = 3;
const ABNORMAL_CLOSE = 1006;
const MAX_CONNECT_RESPONSE_BYTES = 16 * 1024;

export interface RelayWireOptions {
  ca?: string | Buffer | undefined;
  env?: NodeJS.ProcessEnv | undefined;
}

interface Endpoint {
  host: string;
  port: number;
  secure: boolean;
}

const endpointOf = (url: string): Endpoint => {
  const parsed = new URL(url);
  const secure = parsed.protocol === 'wss:' || parsed.protocol === 'https:';
  return { host: parsed.hostname.replace(/^\[|\]$/g, ''), port: Number(parsed.port) || (secure ? 443 : 80), secure };
};

const proxyFor = (url: string, env: NodeJS.ProcessEnv) => {
  const proxyEnv = resolveOutboundProxyEnv(env);
  const proxyUrl = url.startsWith('wss:') ? proxyEnv?.HTTPS_PROXY : proxyEnv?.HTTP_PROXY;
  if (!proxyEnv || !proxyUrl || relayDialBypassesProxy(url, proxyEnv.NO_PROXY)) return null;
  return endpointOf(proxyUrl);
};

const settled = (stream: Duplex, event: 'connect' | 'secureConnect') => new Promise<void>((resolve, reject) => {
  const fail = (error: Error) => reject(error);
  stream.once('error', fail);
  stream.once(event, () => {
    stream.off('error', fail);
    resolve();
  });
});

const tlsOver = async (socket: Duplex, host: string, ca: RelayWireOptions['ca']) => {
  const options: tls.ConnectionOptions = { socket, ALPNProtocols: ['http/1.1'] };
  if (!net.isIP(host)) options.servername = host;
  if (ca !== undefined) options.ca = ca;
  const secured = tls.connect(options);
  await settled(secured, 'secureConnect');
  return secured;
};

const connectThrough = (stream: Duplex, target: Endpoint) => new Promise<void>((resolve, reject) => {
  const authority = net.isIPv6(target.host) ? `[${target.host}]:${target.port}` : `${target.host}:${target.port}`;
  let received = Buffer.alloc(0);
  const onData = (chunk: Buffer) => {
    received = Buffer.concat([received, chunk]);
    const end = received.indexOf('\r\n\r\n');
    if (end === -1) {
      if (received.length > MAX_CONNECT_RESPONSE_BYTES) finish(new Error('The proxy sent no complete answer to CONNECT'));
      return;
    }
    const status = /^HTTP\/1\.[01] (\d{3})/.exec(received.subarray(0, end).toString('latin1'))?.[1];
    const rest = received.subarray(end + 4);
    if (rest.length > 0) stream.unshift(rest);
    finish(status === '200' ? null : new Error(`The proxy refused CONNECT with status ${status ?? 'unknown'}`));
  };
  const onError = (error: Error) => finish(error);
  const finish = (error: Error | null) => {
    stream.off('data', onData);
    stream.off('error', onError);
    stream.pause();
    if (error) reject(error);
    else resolve();
  };
  stream.on('data', onData);
  stream.on('error', onError);
  stream.write(`CONNECT ${authority} HTTP/1.1\r\nHost: ${authority}\r\n\r\n`);
});

const resetTransport = (raw: Socket) => {
  if (raw.destroyed) return;
  try {
    raw.resetAndDestroy();
  } catch {
    raw.destroy();
  }
};

export const openRelayWire = (url: string, { ca, env = process.env }: RelayWireOptions = {}): TunnelWireSocket => {
  const target = endpointOf(url);
  const proxy = proxyFor(url, env);
  const first = proxy ?? target;
  const raw = net.connect({ host: first.host, port: first.port });
  raw.on('error', () => undefined);
  let ws: WebSocket | null = null;
  let ended = false;

  const end = (code: number, reason: string) => {
    if (ended) return;
    ended = true;
    wire.onclose?.({ code, reason });
  };

  const wire: TunnelWireSocket = {
    get readyState() {
      if (ws) return ws.readyState;
      return ended ? WS_CLOSED : WS_CONNECTING;
    },
    get bufferedAmount() {
      return ws?.bufferedAmount ?? 0;
    },
    send(data) {
      if (!ws) throw new Error('The relay socket is not open');
      ws.send(data);
    },
    close(code, reason) {
      if (ws) {
        ws.close(code, reason);
        return;
      }
      raw.destroy();
      end(code ?? ABNORMAL_CLOSE, reason ?? '');
    },
    terminate() {
      resetTransport(raw);
      if (ws) ws.terminate();
      else end(ABNORMAL_CLOSE, 'reset');
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
  };

  const dial = async () => {
    await settled(raw, 'connect');
    let stream: Duplex = raw;
    if (proxy) {
      if (proxy.secure) stream = await tlsOver(stream, proxy.host, undefined);
      await connectThrough(stream, target);
    }
    if (target.secure) stream = await tlsOver(stream, target.host, ca);
    return stream;
  };

  void dial().then((stream) => {
    if (ended) {
      resetTransport(raw);
      return;
    }
    const socket = new WebSocket(url, { createConnection: () => stream, perMessageDeflate: false });
    ws = socket;
    socket.on('open', () => wire.onopen?.());
    socket.on('message', (data: Buffer, isBinary) => {
      if (isBinary) wire.onmessage?.({ data: new Uint8Array(data) });
      else wire.onmessage?.({ data: data.toString('utf8') });
    });
    socket.on('close', (code, reason) => end(code, reason.toString('utf8')));
    socket.on('error', () => wire.onerror?.());
  }, (error: Error) => {
    resetTransport(raw);
    wire.onerror?.();
    end(ABNORMAL_CLOSE, error.message);
  });

  return wire;
};
