import http from 'node:http';
import type { IncomingMessage, OutgoingHttpHeaders } from 'node:http';
import { Readable } from 'node:stream';
import type { Duplex } from 'node:stream';

import { z } from 'zod';

import { NodeError } from './errors.js';

const MAX_SOCKETS = 8;
const IDLE_MS = 4_000;
const IDENTITY_TIMEOUT_MS = 15_000;
const MAX_HEALTH_BYTES = 64 * 1024;
const healthSchema = z.object({ serverId: z.string() });

interface Exchange {
  method?: string | undefined;
  path: string;
  headers: OutgoingHttpHeaders;
  body?: Readable | Buffer | null;
  signal?: AbortSignal | undefined;
}

interface Opened {
  socket: Duplex;
  reusable: boolean;
}

export type Dial = () => Duplex | Promise<Duplex>;

export const quiet = <Socket extends Duplex>(socket: Socket): Socket => {
  socket.on('error', () => undefined);
  return socket;
};

const exchange = (socket: Duplex, { method = 'GET', path, headers, body = null, signal }: Exchange) => new Promise<IncomingMessage>((resolve, reject) => {
  const lost = () => socket.errored ?? new Error('The machine closed the connection');
  if (socket.destroyed) {
    reject(lost());
    return;
  }
  const agent = new http.Agent({ keepAlive: true });
  Object.assign(agent, { createConnection: () => socket });
  let answered = false;
  const request = http.request({ agent, method, path, headers, signal }, (response) => {
    answered = true;
    resolve(response);
  });
  const closed = () => {
    if (answered) return;
    reject(lost());
    request.destroy(lost());
  };
  socket.once('close', closed);
  request.once('close', () => socket.off('close', closed));
  request.once('socket', (taken) => taken.emit('agentRemove'));
  request.on('error', reject);
  if (!(body instanceof Readable)) {
    request.end(body ?? undefined);
    return;
  }
  if (body.destroyed && !body.readableEnded) {
    request.destroy(body.errored ?? new Error('The request ended before it was sent'));
    return;
  }
  body.on('error', (error) => request.destroy(error));
  body.pipe(request);
});

const keptOpen = (socket: Duplex) => new Promise<boolean>((resolve) => {
  const settle = (open: boolean) => {
    socket.off('free', free);
    socket.off('close', gone);
    resolve(open);
  };
  const free = () => settle(true);
  const gone = () => settle(false);
  socket.on('free', free);
  socket.on('close', gone);
});

const namedServer = async (response: IncomingMessage) => {
  const chunks: Buffer[] = [];
  let received = 0;
  for await (const chunk of response) {
    received += chunk.length;
    if (received > MAX_HEALTH_BYTES) throw new NodeError('node_answer_too_large', 'The machine sent more than the hub reads');
    chunks.push(chunk);
  }
  if (response.statusCode !== 200) return null;
  try {
    return healthSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8'))).data?.serverId ?? null;
  } catch {
    return null;
  }
};

const idleTimeOf = (response: IncomingMessage) => {
  const hint = /timeout=(\d+)/i.exec(String(response.headers['keep-alive'] ?? ''))?.[1];
  return hint === undefined ? IDLE_MS : Math.min(IDLE_MS, Number(hint) * 1_000 - 1_000);
};

export const createMachineSockets = ({ dial, headers, bareHeaders = null }: { dial: Dial; headers: OutgoingHttpHeaders; bareHeaders?: OutgoingHttpHeaders | null }) => {
  const live = new Set<Duplex>();
  const idle = new Map<Duplex, ReturnType<typeof setTimeout>>();
  const waiting: (() => void)[] = [];
  let used = 0;
  let expected: string | null = null;
  let closed = false;

  const open = (signal: AbortSignal | undefined) => new Promise<Duplex>((resolve, reject) => {
    signal?.throwIfAborted();
    const aborted = () => reject(signal?.reason);
    signal?.addEventListener('abort', aborted, { once: true });
    Promise.resolve().then(dial).then((socket) => {
      live.add(socket);
      socket.once('close', () => live.delete(socket));
      if (closed || signal?.aborted) {
        socket.destroy();
        throw new NodeError('node_unreachable', 'The machine is unavailable');
      }
      resolve(socket);
    }).catch(reject).finally(() => signal?.removeEventListener('abort', aborted));
  });

  const identify = async (socket: Duplex, asked: OutgoingHttpHeaders, signal: AbortSignal) => {
    const kept = keptOpen(socket);
    const serverId = await namedServer(await exchange(socket, { path: '/health', headers: { ...asked, 'accept-encoding': 'identity' }, signal }));
    return { serverId, kept };
  };

  const identifyBare = async (socket: Duplex, asked: OutgoingHttpHeaders, signal: AbortSignal) => {
    try {
      return await identify(socket, asked, signal);
    } catch {
      signal.throwIfAborted();
      socket.destroy();
      return { serverId: null, kept: false };
    }
  };

  const connect = async (signal: AbortSignal | undefined): Promise<Opened> => {
    let socket = await open(signal);
    if (expected === null) return { socket, reusable: true };
    const deadline = AbortSignal.timeout(IDENTITY_TIMEOUT_MS);
    const limit = signal ? AbortSignal.any([signal, deadline]) : deadline;
    let kept = false;
    try {
      let answer = await (bareHeaders ? identifyBare(socket, bareHeaders, limit) : identify(socket, headers, limit));
      if (answer.serverId === null && bareHeaders) {
        if (!await answer.kept) socket = await open(limit);
        answer = await identify(socket, headers, limit);
      }
      if (answer.serverId === null) throw new NodeError('node_unreachable', 'No OpenChamber answered on this route');
      if (answer.serverId !== expected) throw new NodeError('server_mismatch', 'A different OpenChamber answers on this route now');
      kept = await answer.kept;
    } catch (error) {
      socket.destroy();
      throw error;
    }
    return kept ? { socket, reusable: true } : { socket: await open(signal), reusable: false };
  };

  const slot = (signal: AbortSignal | undefined) => {
    signal?.throwIfAborted();
    if (used < MAX_SOCKETS) {
      used += 1;
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      const granted = () => {
        signal?.removeEventListener('abort', aborted);
        resolve();
      };
      const aborted = () => {
        waiting.splice(waiting.indexOf(granted), 1);
        reject(signal?.reason);
      };
      waiting.push(granted);
      signal?.addEventListener('abort', aborted, { once: true });
    });
  };

  const freeSlot = () => {
    const next = waiting.shift();
    if (next) next();
    else used -= 1;
  };

  const takeIdle = (): Opened | null => {
    for (const [socket, timer] of idle) {
      clearTimeout(timer);
      idle.delete(socket);
      if (!socket.destroyed) return { socket, reusable: true };
    }
    return null;
  };

  const keep = (socket: Duplex, idleMs: number) => {
    if (closed || idleMs <= 0) {
      socket.destroy();
      return;
    }
    const timer = setTimeout(() => {
      idle.delete(socket);
      socket.destroy();
    }, idleMs);
    timer.unref();
    idle.set(socket, timer);
  };

  return {
    expect: (serverId: string) => { expected = serverId; },
    request: async (message: Exchange) => {
      await slot(message.signal);
      const { socket, reusable } = await Promise.resolve(takeIdle() ?? connect(message.signal)).catch((error: Error) => {
        freeSlot();
        throw error;
      });
      if (socket.destroyed) {
        freeSlot();
        throw socket.errored ?? new Error('The machine closed the connection');
      }
      let idleMs = 0;
      void keptOpen(socket).then((open) => {
        if (open) keep(socket, reusable ? idleMs : 0);
        freeSlot();
      });
      const response = await exchange(socket, message).catch((error: Error) => {
        socket.destroy();
        throw error;
      });
      idleMs = idleTimeOf(response);
      return response;
    },
    hand: async (timeoutMs: number) => {
      const { socket } = await connect(AbortSignal.timeout(timeoutMs));
      live.delete(socket);
      return socket;
    },
    close: () => {
      closed = true;
      for (const socket of live) socket.destroy();
    },
  };
};
