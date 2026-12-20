import fs from 'node:fs';
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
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
import { endpointAnswers } from './control-server.mjs';

const HANDSHAKE_TIMEOUT_MS = 5_000;
const CONNECT_POLL_MS = 100;
const SHUTDOWN_REQUEST_TIMEOUT_MS = 5_000;
const STOP_DEADLINE_MS = 25_000;
const MAX_REPLACEMENTS = 2;
const ENDPOINT_RECHECKS = 3;

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === 'EPERM';
  }
};

const killServiceTree = (pid) => {
  for (const target of process.platform === 'win32' ? [pid] : [-pid, pid]) {
    try {
      process.kill(target, 'SIGKILL');
    } catch {}
  }
};

const olderServiceInfoSchema = z.looseObject({ pid: z.number().int().positive(), state: z.string() });

const readServiceInfo = (raw) => {
  const parsed = serviceInfoSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  const older = olderServiceInfoSchema.parse(raw);
  return { protocol: 0, appVersion: '', buildId: '', launchKey: '', generation: String(older.pid), pid: older.pid, startedAt: 0, state: older.state === 'stopping' ? 'stopping' : 'ready', port: null, error: null };
};

const handshake = (userDataDir, { handlers, onAttached, onEvent, onClose }) => new Promise((resolve, reject) => {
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
      else if (message.t === 'event') onEvent(attached, message.name, message.data);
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
      attached = { socket, request: requester.request };
      onAttached(attached, readServiceInfo(message.info));
      resolve(attached);
    } else if (message.t === 'refused') {
      fail(new Error(`the server refused the connection: ${message.reason}`));
    }
  }, fail);
});

export const createServiceConnection = ({ userDataDir, buildId, launchKey, spawnService, handlers, onNotification, onClosed, log }) => {
  let session = null;
  let info = null;
  let spawned = false;
  let openCodeProcess = null;
  const changeWaiters = new Set();

  const notifyChange = () => {
    for (const waiter of changeWaiters) waiter();
    changeWaiters.clear();
  };

  const onAttached = (attached, initialInfo) => {
    if (session && session !== attached) session.socket.destroy();
    session = attached;
    info = initialInfo;
    notifyChange();
  };

  const onEvent = (attached, name, data) => {
    if (attached !== session) return;
    if (name === 'state') {
      const parsed = serviceInfoSchema.safeParse(data);
      if (!parsed.success) return;
      info = parsed.data;
      notifyChange();
    } else if (name === 'notification') {
      onNotification(data);
    }
  };

  const onClose = (closed) => {
    if (session !== closed) return;
    session = null;
    notifyChange();
    onClosed?.(info);
  };

  const tryAttach = () => handshake(userDataDir, { handlers, onAttached, onEvent, onClose }).then(() => true, () => false);

  const waitForChange = (deadline) => new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(0, deadline - Date.now()));
    changeWaiters.add(() => {
      clearTimeout(timer);
      resolve();
    });
  });

  const request = (method, params, options) => {
    if (!session) return Promise.reject(new Error('the OpenChamber server is not connected'));
    return session.request(method, params, options);
  };

  const stop = async () => {
    const pid = info?.pid;
    if (!session || !pid) return;
    const deadline = Date.now() + STOP_DEADLINE_MS;
    openCodeProcess = await request('getOpenCodeProcessInfo', null, { timeoutMs: 2_000 }).catch(() => null);
    await request('shutdown', null, { timeoutMs: SHUTDOWN_REQUEST_TIMEOUT_MS }).catch((error) => log.warn('[service] shutdown request failed:', error?.message || error));
    while (isAlive(pid) && Date.now() < deadline) await delay(100);
    if (isAlive(pid)) {
      log.warn(`[service] the server did not stop in time; killing pid ${pid}`);
      killServiceTree(pid);
      throw new Error('the OpenChamber server did not stop in time');
    }
  };

  const waitUntilGone = async (deadline) => {
    session?.socket.destroy();
    session = null;
    while (Date.now() < deadline) {
      if (!(await tryAttach())) return;
      if (info?.state !== 'stopping') return;
      session.socket.destroy();
      session = null;
      await delay(CONNECT_POLL_MS);
    }
  };

  const startAndAttach = async (deadline) => {
    let child = null;
    let spawnError = null;
    let exited = false;
    const launch = async () => {
      child = await spawnService();
      spawned = true;
      exited = false;
      child.once('error', (error) => {
        spawnError = error;
      });
      child.once('exit', () => {
        exited = true;
      });
    };
    await launch();
    for (;;) {
      if (await tryAttach()) return;
      if (spawnError) throw new Error(`could not start the OpenChamber server: ${spawnError.message}`);
      if (Date.now() > deadline) throw new Error('the OpenChamber server did not start in time');
      if (exited) await launch();
      await delay(CONNECT_POLL_MS);
    }
  };

  const isReplaceable = () => info.buildId !== buildId || info.launchKey !== launchKey;

  const connectOrStart = async ({ startTimeoutMs = 60_000 } = {}) => {
    const deadline = Date.now() + startTimeoutMs;
    let replacements = 0;
    for (;;) {
      const started = !(await tryAttach());
      if (started) await startAndAttach(deadline);
      if (info.state !== 'ready' && info.state !== 'starting' || isReplaceable()) {
        if (Date.now() > deadline) throw new Error('the OpenChamber server did not start in time');
      }
      if (info.state === 'stopping') {
        await waitUntilGone(deadline);
      } else if (isReplaceable()) {
        if (++replacements > MAX_REPLACEMENTS) throw new Error(`the OpenChamber server keeps coming back as another build (${info.buildId})`);
        log.warn(`[service] the running server (${info.buildId}) is not this app's (${buildId}); replacing it`);
        await stop().catch((error) => log.warn('[service] could not stop the old server:', error?.message || error));
        await waitUntilGone(deadline);
      } else {
        log.info(`[service] ${started ? 'started' : 'attached to'} the server (pid ${info.pid}, ${info.state})`);
        break;
      }
    }
    while (session && info.state === 'starting' && Date.now() < deadline) await waitForChange(deadline);
    if (!session || info.state !== 'ready' || !info.port) {
      throw new Error(`the OpenChamber server did not start: ${info?.error || (session ? info?.state : 'it closed the control channel')}`);
    }
    return info;
  };

  return {
    connectOrStart,
    startedHere: () => spawned,
    info: () => info,
    getPort: () => info?.port ?? null,
    getOpenCodeProcessInfo: () => openCodeProcess,
    trustClientToken: (token) => request('trustClientToken', { token }),
    setHostState: (hostState) => request('setHostState', hostState).catch(() => false),
    getQuitRiskStatus: () => request('getQuitRiskStatus'),
    getUpdateIdleStatus: () => request('getUpdateIdleStatus', null, { timeoutMs: 15_000 }).catch(() => ({ state: 'unknown' })),
    getManagedOpenCodePreflight: () => request('getManagedOpenCodePreflight').catch(() => false),
    mintOutsideFileGrant: (filePath, scopes) => request('mintOutsideFileGrant', { filePath, scopes }),
    getServiceStatus: () => request('getServiceStatus'),
    takeNotificationClick: (id) => request('takeNotificationClick', { id }).catch(() => null),
    takeSessionsNotifiedWithoutMain: () => request('takeSessionsNotifiedWithoutMain').then((ids) => (Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : []), () => []),
    requestShutdown: () => request('shutdown', null, { timeoutMs: SHUTDOWN_REQUEST_TIMEOUT_MS }),
    stop,
    stopIfRunning: async () => {
      let attached = await tryAttach();
      for (let check = 0; !attached && check < ENDPOINT_RECHECKS; check += 1) {
        if (!(await endpointAnswers(controlEndpoint(userDataDir), { timeoutMs: 300 }))) return false;
        await delay(CONNECT_POLL_MS * 3);
        attached = await tryAttach();
      }
      if (!attached) {
        throw new Error('an OpenChamber server owns this profile but does not answer; quit it from Activity Monitor or Task Manager and open the app again');
      }
      log.info(`[service] stopping the running server (pid ${info.pid}) before the app runs its own`);
      if (info.state !== 'stopping') await stop().catch((error) => log.warn('[service] could not stop the running server:', error?.message || error));
      await waitUntilGone(Date.now() + STOP_DEADLINE_MS);
      if (session || await tryAttach()) {
        session?.socket.destroy();
        session = null;
        throw new Error('the running OpenChamber server did not stop; it still owns this profile');
      }
      return true;
    },
    detach: () => {
      session?.socket.destroy();
      session = null;
    },
  };
};
