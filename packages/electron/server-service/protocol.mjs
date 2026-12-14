import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';

export const PROTOCOL_VERSION = 1;
const MAX_LINE_BYTES = 4 * 1024 * 1024;
const UNIX_SOCKET_PATH_LIMIT = 100;

const runDirectory = (userDataDir) => path.join(userDataDir, 'run');

export const serviceKeyPath = (userDataDir) => path.join(runDirectory(userDataDir), 'server.key');

export const ensureRunDirectory = (userDataDir) => {
  const dir = runDirectory(userDataDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(dir, 0o700);
  return dir;
};

const sharedSocketDirectory = () => {
  const dir = path.join('/tmp', `openchamber-${process.getuid?.() ?? 'user'}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const stat = fs.lstatSync(dir);
  if (!stat.isDirectory() || stat.uid !== process.getuid?.()) throw new Error(`${dir} belongs to someone else`);
  fs.chmodSync(dir, 0o700);
  return dir;
};

export const controlEndpoint = (userDataDir, platform = process.platform) => {
  const hash = crypto.createHash('sha256').update(path.resolve(userDataDir)).digest('hex').slice(0, 16);
  if (platform === 'win32') return `\\\\.\\pipe\\openchamber-server-${hash}`;
  const inUserData = path.join(runDirectory(userDataDir), 'server.sock');
  return Buffer.byteLength(inUserData) <= UNIX_SOCKET_PATH_LIMIT ? inUserData : path.join(sharedSocketDirectory(), `${hash}.sock`);
};

export const proofFor = (key, role, nonce) => crypto.createHmac('sha256', key).update(`${role}:${nonce}`).digest('base64url');

export const proofMatches = (key, role, nonce, proof) => {
  const expected = Buffer.from(proofFor(key, role, nonce));
  const received = Buffer.from(proof);
  return expected.length === received.length && crypto.timingSafeEqual(expected, received);
};

export const newNonce = () => crypto.randomBytes(24).toString('base64url');

const serviceStateSchema = z.enum(['starting', 'ready', 'stopping']);

export const serviceInfoSchema = z.object({
  protocol: z.number().int(),
  appVersion: z.string(),
  buildId: z.string(),
  launchKey: z.string(),
  generation: z.string().min(1),
  pid: z.number().int().positive(),
  startedAt: z.number(),
  state: serviceStateSchema,
  port: z.number().int().positive().nullable(),
  error: z.string().nullable(),
});

const messageSchema = z.discriminatedUnion('t', [
  z.object({ t: z.literal('challenge'), nonce: z.string().min(1), observers: z.literal(true).optional() }),
  z.object({ t: z.literal('hello'), protocol: z.number().int(), nonce: z.string().min(1), proof: z.string().min(1), role: z.enum(['main', 'observer']).optional() }),
  z.object({ t: z.literal('welcome'), proof: z.string().min(1), info: serviceInfoSchema }),
  z.object({ t: z.literal('refused'), reason: z.string() }),
  z.object({ t: z.literal('req'), id: z.number().int(), method: z.string().min(1), params: z.json().optional() }),
  z.object({ t: z.literal('res'), id: z.number().int(), ok: z.boolean(), value: z.json().optional(), error: z.string().optional() }),
  z.object({ t: z.literal('event'), name: z.string().min(1), data: z.json().optional() }),
]);

export const attachLineReader = (socket, onMessage, onInvalid) => {
  let buffered = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => {
    buffered += chunk;
    if (Buffer.byteLength(buffered) > MAX_LINE_BYTES) {
      onInvalid(new Error('control message too large'));
      return;
    }
    let newline = buffered.indexOf('\n');
    while (newline !== -1) {
      const line = buffered.slice(0, newline);
      buffered = buffered.slice(newline + 1);
      if (line.trim()) {
        let parsed;
        try {
          parsed = messageSchema.safeParse(JSON.parse(line));
        } catch (error) {
          onInvalid(error);
          return;
        }
        if (!parsed.success) {
          onInvalid(parsed.error);
          return;
        }
        onMessage(parsed.data);
      }
      newline = buffered.indexOf('\n');
    }
  });
};

export const sendMessage = (socket, message, onWritten) => {
  if (socket.destroyed || !socket.writable) return false;
  socket.write(`${JSON.stringify(message)}\n`, onWritten);
  return true;
};

export const createRequester = (socket) => {
  let nextId = 1;
  const pending = new Map();
  return {
    request: (method, params, { timeoutMs = 30_000 } = {}) => new Promise((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`control request ${method} timed out`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      if (!sendMessage(socket, { t: 'req', id, method, params })) {
        clearTimeout(timer);
        pending.delete(id);
        reject(new Error('control channel is closed'));
      }
    }),
    settle: (message) => {
      const entry = pending.get(message.id);
      if (!entry) return;
      pending.delete(message.id);
      clearTimeout(entry.timer);
      if (message.ok) entry.resolve(message.value ?? null);
      else entry.reject(new Error(message.error || 'control request failed'));
    },
    failAll: (error) => {
      for (const entry of pending.values()) {
        clearTimeout(entry.timer);
        entry.reject(error);
      }
      pending.clear();
    },
  };
};

export const serveRequest = async (socket, message, handlers) => {
  const handler = Object.hasOwn(handlers, message.method) ? handlers[message.method] : null;
  if (!handler) {
    sendMessage(socket, { t: 'res', id: message.id, ok: false, error: `unknown method ${message.method}` });
    return;
  }
  try {
    const value = await handler(message.params ?? null);
    sendMessage(socket, { t: 'res', id: message.id, ok: true, value: value ?? null });
  } catch (error) {
    sendMessage(socket, { t: 'res', id: message.id, ok: false, error: error instanceof Error ? error.message : String(error) });
  }
};
