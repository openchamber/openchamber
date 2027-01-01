import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  PROTOCOL_VERSION,
  attachLineReader,
  controlEndpoint,
  createRequester,
  ensureRunDirectory,
  newNonce,
  proofFor,
  proofMatches,
  sendMessage,
  serveRequest,
  serviceKeyPath,
} from './protocol.mjs';

const HELLO_TIMEOUT_MS = 5_000;
const BIND_LOCK_STALE_MS = 10_000;

export class ServiceAlreadyRunning extends Error {
  constructor() {
    super('Another OpenChamber server already runs for this profile');
    this.name = 'ServiceAlreadyRunning';
  }
}

const listen = (server, endpoint) => new Promise((resolve, reject) => {
  const onError = (error) => {
    server.off('listening', onListening);
    reject(error);
  };
  const onListening = () => {
    server.off('error', onError);
    resolve();
  };
  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(endpoint);
});

export const endpointAnswers = (endpoint, { timeoutMs = 0 } = {}) => new Promise((resolve) => {
  const socket = net.connect(endpoint);
  const timer = timeoutMs > 0 ? setTimeout(() => done(false), timeoutMs) : null;
  const done = (answers) => {
    if (timer) clearTimeout(timer);
    socket.destroy();
    resolve(answers);
  };
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
});

const lockOwnerAlive = (lock) => {
  const owner = Number(fs.readFileSync(path.join(lock, 'owner'), { encoding: 'utf8', flag: 'r' }).trim());
  if (!Number.isInteger(owner) || owner <= 0) return false;
  try {
    process.kill(owner, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
};

const withBindLock = async (runDir, task) => {
  const lock = path.join(runDir, 'bind.lock');
  const started = Date.now();
  for (;;) {
    try {
      fs.mkdirSync(lock);
      fs.writeFileSync(path.join(lock, 'owner'), String(process.pid), { mode: 0o600 });
      break;
    } catch (error) {
      if (error?.code !== 'EEXIST') throw error;
      let alive = true;
      try {
        alive = lockOwnerAlive(lock);
      } catch {
        alive = Date.now() - started < BIND_LOCK_STALE_MS;
      }
      if (!alive) fs.rmSync(lock, { recursive: true, force: true });
      else await delay(50);
    }
  }
  try {
    return await task();
  } finally {
    try {
      if (fs.readFileSync(path.join(lock, 'owner'), 'utf8').trim() === String(process.pid)) fs.rmSync(lock, { recursive: true, force: true });
    } catch {}
  }
};

const writeKey = (userDataDir) => {
  const key = crypto.randomBytes(32).toString('base64url');
  const target = serviceKeyPath(userDataDir);
  const temporary = `${target}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, key, { mode: 0o600 });
  fs.renameSync(temporary, target);
  return key;
};

export const startControlServer = async ({ userDataDir, getInfo, handlers, onMainAttached, onMainDetached, log }) => {
  const runDir = ensureRunDirectory(userDataDir);
  const endpoint = controlEndpoint(userDataDir);
  const mains = new Set();
  const observers = new Set();
  let key = null;

  const handleConnection = (socket) => {
    const challenge = newNonce();
    let session = null;
    const helloTimer = setTimeout(() => socket.destroy(), HELLO_TIMEOUT_MS);
    const requester = createRequester(socket);
    attachLineReader(socket, (message) => {
      if (!session) {
        if (message.t !== 'hello') return socket.destroy();
        clearTimeout(helloTimer);
        if (!key || !proofMatches(key, 'client', challenge, message.proof)) {
          sendMessage(socket, { t: 'refused', reason: 'proof' });
          return socket.end();
        }
        if (message.protocol !== PROTOCOL_VERSION) {
          sendMessage(socket, { t: 'refused', reason: 'protocol' });
          return socket.end();
        }
        session = { socket, request: requester.request };
        const observer = message.role === 'observer';
        (observer ? observers : mains).add(session);
        sendMessage(socket, { t: 'welcome', proof: proofFor(key, 'server', message.nonce), info: getInfo() });
        if (!observer) onMainAttached?.(session);
        return undefined;
      }
      if (message.t === 'req') return void serveRequest(socket, message, handlers, mains.has(session) ? session : null);
      if (message.t === 'res') return requester.settle(message);
      return undefined;
    }, (error) => {
      log.warn('[service] dropped a control connection with an unreadable message:', error?.message || error);
      socket.destroy();
    });
    socket.on('error', () => {});
    socket.on('close', () => {
      clearTimeout(helloTimer);
      requester.failAll(new Error('control channel closed'));
      if (session) observers.delete(session);
      if (session && mains.delete(session)) onMainDetached?.(session, mains.size);
    });
    sendMessage(socket, { t: 'challenge', nonce: challenge, observers: true });
  };

  const server = net.createServer(handleConnection);
  await withBindLock(runDir, async () => {
    try {
      await listen(server, endpoint);
    } catch (error) {
      if (error?.code !== 'EADDRINUSE') throw error;
      if (await endpointAnswers(endpoint)) throw new ServiceAlreadyRunning();
      if (process.platform === 'win32') throw error;
      fs.rmSync(endpoint, { force: true });
      await listen(server, endpoint);
    }
    if (process.platform !== 'win32') fs.chmodSync(endpoint, 0o600);
    key = writeKey(userDataDir);
  });

  const newestMain = () => [...mains].at(-1) ?? null;

  return {
    hasMain: () => mains.size > 0,
    notifyMain: (main, data) => {
      if (!mains.has(main) || main.socket.destroyed) return false;
      sendMessage(main.socket, { t: 'event', name: 'notification', data });
      return true;
    },
    broadcast: (name, data) => {
      for (const main of mains) sendMessage(main.socket, { t: 'event', name, data: data ?? null });
    },
    requestMain: (method, params, options) => {
      const main = newestMain();
      if (!main) return Promise.reject(new Error('no desktop window is attached'));
      return main.request(method, params, options);
    },
    close: () => new Promise((resolve) => {
      // The app still has to read why the server stops, and on Windows a destroyed pipe drops what was just written.
      for (const { socket } of [...mains, ...observers]) {
        socket.end(() => socket.destroy());
        setTimeout(() => socket.destroy(), 1000).unref();
      }
      server.close(() => resolve());
    }),
  };
};
