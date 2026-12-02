import fs from 'node:fs';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import {
  PROTOCOL_VERSION,
  attachLineReader,
  controlEndpoint,
  createRequester,
  newNonce,
  proofFor,
  proofMatches,
  sendMessage,
  serveRequest,
  serviceInfoSchema,
  serviceKeyPath,
} from './protocol.mjs';

const HANDSHAKE_TIMEOUT_MS = 5_000;
const CONNECT_POLL_MS = 100;
const STOP_TIMEOUT_MS = 40_000;

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
};

const handshake = (userDataDir, { handlers, onEvent, onClose }) => new Promise((resolve, reject) => {
  const socket = net.connect(controlEndpoint(userDataDir));
  const requester = createRequester(socket);
  const clientNonce = newNonce();
  let key = null;
  let attached = null;
  const timer = setTimeout(() => fail(new Error('the server did not answer the handshake')), HANDSHAKE_TIMEOUT_MS);
  const fail = (error) => {
    clearTimeout(timer);
    socket.destroy();
    reject(error);
  };
  socket.on('error', (error) => {
    if (!attached) fail(error);
  });
  socket.on('close', () => {
    requester.failAll(new Error('the server closed the control channel'));
    if (attached) onClose(attached);
    else fail(new Error('the server closed the control channel'));
  });
  attachLineReader(socket, (message) => {
    if (attached) {
      if (message.t === 'res') requester.settle(message);
      else if (message.t === 'req') void serveRequest(socket, message, handlers);
      else if (message.t === 'event') onEvent(message.name, message.data);
      return;
    }
    if (message.t === 'challenge') {
      try {
        key = fs.readFileSync(serviceKeyPath(userDataDir), 'utf8').trim();
      } catch (error) {
        fail(error);
        return;
      }
      sendMessage(socket, { t: 'hello', protocol: PROTOCOL_VERSION, nonce: clientNonce, proof: proofFor(key, 'client', message.nonce) });
    } else if (message.t === 'welcome') {
      if (!key || !proofMatches(key, 'server', clientNonce, message.proof)) {
        fail(new Error('the server failed to prove it belongs to this profile'));
        return;
      }
      clearTimeout(timer);
      attached = { socket, info: serviceInfoSchema.parse(message.info), request: requester.request };
      resolve(attached);
    } else if (message.t === 'refused') {
      fail(new Error(`the server refused the connection: ${message.reason}`));
    }
  }, fail);
});

export const createServiceConnection = ({ userDataDir, spawnService, handlers, onNotification, onClosed, log }) => {
  let session = null;
  let info = null;
  let spawned = null;
  const readyWaiters = new Set();

  const settleReady = () => {
    if (info?.state === 'starting') return;
    for (const waiter of readyWaiters) waiter();
    readyWaiters.clear();
  };

  const onEvent = (name, data) => {
    if (name === 'state') {
      const parsed = serviceInfoSchema.safeParse(data);
      if (!parsed.success) return;
      info = parsed.data;
      settleReady();
    } else if (name === 'notification') {
      onNotification(data);
    }
  };

  const onClose = (closed) => {
    if (session !== closed) return;
    session = null;
    settleReady();
    onClosed?.(info);
  };

  const attach = async () => {
    const attached = await handshake(userDataDir, { handlers, onEvent, onClose });
    session = attached;
    info = attached.info;
    return attached;
  };

  const tryAttach = () => attach().then(() => true, () => false);

  const waitForReady = () => new Promise((resolve) => {
    if (info?.state !== 'starting') {
      resolve();
      return;
    }
    readyWaiters.add(resolve);
  });

  const connectOrStart = async ({ startTimeoutMs = 60_000 } = {}) => {
    if (!(await tryAttach())) {
      spawned = spawnService();
      const started = Date.now();
      let exited = false;
      spawned.once('exit', () => {
        exited = true;
      });
      while (!(await tryAttach())) {
        if (Date.now() - started > startTimeoutMs) throw new Error('the OpenChamber server did not start in time');
        if (exited && !(await tryAttach())) {
          spawned = spawnService();
          exited = false;
          spawned.once('exit', () => {
            exited = true;
          });
        }
        await delay(CONNECT_POLL_MS);
      }
      log.info(`[service] started the server (pid ${info.pid})`);
    } else {
      log.info(`[service] attached to the running server (pid ${info.pid}, ${info.state})`);
    }
    await waitForReady();
    if (info?.state !== 'ready' || !info.port) {
      throw new Error(`the OpenChamber server did not start: ${info?.error || info?.state || 'closed'}`);
    }
    return info;
  };

  const request = (method, params, options) => {
    if (!session) return Promise.reject(new Error('the OpenChamber server is not connected'));
    return session.request(method, params, options);
  };

  const stop = async () => {
    const pid = info?.pid;
    if (!session || !pid) return;
    await request('shutdown', null, { timeoutMs: 5_000 }).catch((error) => log.warn('[service] shutdown request failed:', error?.message || error));
    const deadline = Date.now() + STOP_TIMEOUT_MS;
    while (isAlive(pid) && Date.now() < deadline) await delay(100);
    if (isAlive(pid)) {
      log.warn(`[service] the server did not stop in time; killing pid ${pid}`);
      try {
        process.kill(pid, 'SIGKILL');
      } catch {}
    }
  };

  return {
    connectOrStart,
    info: () => info,
    isConnected: () => Boolean(session),
    getPort: () => info?.port ?? null,
    trustClientToken: (token) => request('trustClientToken', { token }),
    setHostState: (hostState) => request('setHostState', hostState).catch(() => false),
    getQuitRiskStatus: () => request('getQuitRiskStatus'),
    getUpdateIdleStatus: () => request('getUpdateIdleStatus', null, { timeoutMs: 15_000 }).catch(() => ({ state: 'unknown' })),
    getManagedOpenCodePreflight: () => request('getManagedOpenCodePreflight').catch(() => false),
    mintOutsideFileGrant: (filePath, scopes) => request('mintOutsideFileGrant', { filePath, scopes }),
    stop,
    detach: () => session?.socket.destroy(),
  };
};
