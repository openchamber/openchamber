import { Agent, request, type IncomingMessage, type OutgoingHttpHeaders } from 'node:http';
import { Readable, type Duplex } from 'node:stream';
import { z } from 'zod';
import { NodeError } from './errors.js';
import type * as API from '../../../contracts/lib/nodes/machine-sockets.js';
export type { Dial } from '../../../contracts/lib/nodes/machine-sockets.js';

type Message = Parameters<ReturnType<typeof API.createMachineSockets>['request']>[0];
const health = z.object({ serverId: z.string() });
const disconnected = (socket: Duplex) => socket.errored ?? new Error('The machine closed the connection');
export const quiet: typeof API.quiet = socket => socket.on('error', () => undefined);
function exchange(socket: Duplex, { path, headers, method = 'GET', signal, body }: Message) {
  return new Promise<IncomingMessage>((resolve, reject) => {
    if (socket.destroyed) return reject(disconnected(socket));
    const agent = Object.assign(new Agent({ keepAlive: true }), { createConnection: () => socket });
    let received = false;
    const req = request({ path, headers, method, signal, agent }, response => {
      received = true;
      resolve(response);
    });
    const closed = () => {
      if (received) return;
      reject(disconnected(socket));
      req.destroy(disconnected(socket));
    };
    socket.once('close', closed);
    req.once('close', () => socket.off('close', closed));
    req.once('socket', stream => stream.emit('agentRemove'));
    req.on('error', reject);
    if (!(body instanceof Readable)) req.end(body ?? undefined);
    else if (body.destroyed && !body.readableEnded) req.destroy(body.errored ?? new Error('The request ended before it was sent'));
    else {
      body.on('error', error => req.destroy(error));
      body.pipe(req);
    }
  });
}
function reusable(socket: Duplex) {
  return new Promise<boolean>(done => {
    const ready = () => { socket.off('close', closed); done(true); };
    const closed = () => { socket.off('free', ready); done(false); };
    socket.once('free', ready);
    socket.once('close', closed);
  });
}
async function identify(socket: Duplex, headers: OutgoingHttpHeaders, signal: AbortSignal) {
  const kept = reusable(socket);
  const response = await exchange(socket, { path: '/health', signal, headers: { ...headers, 'accept-encoding': 'identity' } });
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of response) {
    bytes += chunk.length;
    if (bytes > 65536) throw new NodeError('node_answer_too_large', 'The machine sent more than the hub reads');
    chunks.push(chunk);
  }
  let id: string | null = null;
  if (response.statusCode === 200) {
    try { id = health.parse(JSON.parse(Buffer.concat(chunks).toString('utf8'))).serverId; }
    catch { id = null; }
  }
  return { id, kept };
}
function capacity() {
  let available = 8;
  const queue = new Set<() => void>();
  return {
    acquire(signal?: AbortSignal) {
      signal?.throwIfAborted();
      if (available) { available--; return Promise.resolve(); }
      return new Promise<void>((done, reject) => {
        const abort = () => { queue.delete(grant); reject(signal?.reason); };
        const grant = () => { signal?.removeEventListener('abort', abort); done(); };
        queue.add(grant);
        signal?.addEventListener('abort', abort, { once: true });
      });
    },
    release() {
      const next = queue.values().next().value;
      if (!next) { available++; return; }
      queue.delete(next);
      next();
    },
  };
}
export const createMachineSockets: typeof API.createMachineSockets = ({ dial, headers, bareHeaders }) => {
  const live = new Set<Duplex>();
  const idle = new Map<Duplex, NodeJS.Timeout>();
  const slots = capacity();
  let expected: string | null = null;
  let closed = false;
  function open(signal?: AbortSignal) {
    return new Promise<Duplex>((resolve, reject) => {
      signal?.throwIfAborted();
      const abort = () => reject(signal?.reason);
      signal?.addEventListener('abort', abort, { once: true });
      Promise.resolve().then(dial).then(socket => {
        live.add(socket);
        socket.once('close', () => live.delete(socket));
        if (closed || signal?.aborted) {
          socket.destroy();
          throw new NodeError('node_unreachable', 'The machine is unavailable');
        }
        resolve(socket);
      }).catch(reject).finally(() => signal?.removeEventListener('abort', abort));
    });
  }
  async function connect(signal?: AbortSignal) {
    let socket = await open(signal);
    if (expected === null) return { socket, reuse: true };
    const timeout = AbortSignal.timeout(15000);
    const deadline = signal ? AbortSignal.any([signal, timeout]) : timeout;
    try {
      const first = bareHeaders ? await identify(socket, bareHeaders, deadline).catch(() => {
        deadline.throwIfAborted();
        socket.destroy();
        return { id: null, kept: false };
      }) : null;
      if (first && first.id === null && !await first.kept) socket = await open(deadline);
      const answer = first && first.id !== null ? first : await identify(socket, headers, deadline);
      if (answer.id === null) throw new NodeError('node_unreachable', 'No OpenChamber answered on this route');
      if (answer.id !== expected) throw new NodeError('server_mismatch', 'A different OpenChamber answers on this route now');
      if (await answer.kept) return { socket, reuse: true };
    } catch (error) { socket.destroy(); throw error; }
    return { socket: await open(signal), reuse: false };
  }
  function take() {
    for (const [socket, timer] of idle) {
      clearTimeout(timer);
      idle.delete(socket);
      if (!socket.destroyed) return { socket, reuse: true };
    }
    return null;
  }
  function park(socket: Duplex, delay: number) {
    if (closed || delay <= 0) { socket.destroy(); return; }
    const timer = setTimeout(() => { idle.delete(socket); socket.destroy(); }, delay);
    idle.set(socket, timer.unref());
  }
  return {
    expect(id) { expected = id; },
    async request(message) {
      await slots.acquire(message.signal);
      const opened = await Promise.resolve(take() ?? connect(message.signal)).catch((error: Error) => {
        slots.release();
        throw error;
      });
      const { socket, reuse } = opened;
      if (socket.destroyed) { slots.release(); throw disconnected(socket); }
      let delay = 0;
      void reusable(socket).then(ready => {
        if (ready) park(socket, reuse ? delay : 0);
        slots.release();
      });
      try {
        const response = await exchange(socket, message);
        const hint = /timeout=(\d+)/i.exec(String(response.headers['keep-alive'] ?? ''))?.[1];
        delay = hint === undefined ? 4000 : Math.min(4000, 1000 * (Number(hint) - 1));
        return response;
      } catch (error) { socket.destroy(); throw error; }
    },
    async hand(timeoutMs) {
      const { socket } = await connect(AbortSignal.timeout(timeoutMs));
      live.delete(socket);
      return socket;
    },
    close() {
      closed = true;
      for (const socket of live) socket.destroy();
    },
  };
};
