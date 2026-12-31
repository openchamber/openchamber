import { setTimeout as delay } from 'node:timers/promises';

const DEFAULT_RECONNECT_MAX_ATTEMPTS = 5;
const DEFAULT_READY_TIMEOUT_SEC = 30;
const LOGIN_TIMEOUT_MS = 10_000;
const UNNAMED_SERVER_RETRY_MS = 500;

class SshConnectCancelled extends Error {
  constructor() {
    super('SSH connection cancelled');
    this.name = 'SshConnectCancelled';
  }
}

export class SshConnectAttempts {
  constructor() {
    this.entries = new Map();
  }

  has(id) {
    return this.entries.has(id);
  }

  get(id) {
    return this.entries.get(id)?.task;
  }

  keys() {
    return this.entries.keys();
  }

  start(id, run, onFailure) {
    const controller = new AbortController();
    const task = run(controller.signal)
      .catch(async (error) => {
        if (controller.signal.aborted) throw controller.signal.reason;
        await onFailure(error);
        controller.signal.throwIfAborted();
        throw error;
      })
      .finally(() => {
        if (this.entries.get(id)?.task === task) this.entries.delete(id);
      });
    this.entries.set(id, { task, controller });
    return task;
  }

  cancel(id) {
    const attempt = this.entries.get(id);
    if (!attempt) return;
    this.entries.delete(id);
    attempt.controller.abort(new SshConnectCancelled());
  }
}

export const abortableDelay = (ms, signal) => delay(ms, undefined, { signal });

export const waitLocalForwardReady = async (localPort, signal) => {
  const deadline = Date.now() + (DEFAULT_READY_TIMEOUT_SEC * 1000);
  let pollMs = 250;
  while (Date.now() < deadline) {
    signal.throwIfAborted();
    try {
      const response = await fetch(`http://127.0.0.1:${localPort}/health`, { signal: AbortSignal.timeout(1000) });
      if (response.ok || response.status === 401) {
        return;
      }
    } catch {
    }
    await abortableDelay(pollMs, signal);
    pollMs = Math.min(pollMs * 2, 2000);
  }
  throw new Error('Timed out waiting for forwarded OpenChamber health');
};

export const loginSender = async (serverId, cancelled) => {
  if (!serverId) return (url, request) => fetch(url, { ...request, signal: AbortSignal.timeout(LOGIN_TIMEOUT_MS) });
  const { fetchFromServer, ServerNotNamedError } = await import('../host-shared/lib/dev-tunnel/client.js');
  return async (url, request) => {
    const identitySignal = AbortSignal.any([cancelled, AbortSignal.timeout(DEFAULT_READY_TIMEOUT_SEC * 1000)]);
    while (true) {
      try {
        return await fetchFromServer(url, { ...request, serverId, identitySignal, signal: () => AbortSignal.timeout(LOGIN_TIMEOUT_MS) });
      } catch (error) {
        cancelled.throwIfAborted();
        if (!(error instanceof ServerNotNamedError) || identitySignal.aborted) throw error;
        await delay(UNNAMED_SERVER_RETRY_MS, undefined, { signal: identitySignal }).catch(() => cancelled.throwIfAborted());
      }
    }
  };
};

export const reconnectAfterDrop = async (manager, id, droppedReason) => {
  manager.appendLogWithLevel(id, 'WARN', droppedReason);
  const teardown = manager.disconnectInternal(id, false);
  const teardownClaim = setTimeout(() => {}, 0);
  manager.monitorTimers.set(id, teardownClaim);
  await teardown;
  if (manager.monitorTimers.get(id) !== teardownClaim) return;
  const attempt = manager.nextRetryAttempt(id);
  if (attempt > DEFAULT_RECONNECT_MAX_ATTEMPTS) {
    manager.setStatus(id, 'error', `${droppedReason}. Retry limit reached`, null, null, null, false, attempt, true);
    return;
  }

  manager.setStatus(id, 'degraded', `${droppedReason}. Reconnecting`, null, null, null, false, attempt, false);
  const delayMs = Math.min((2 ** Math.max(attempt - 1, 0)) * 1000 + (Date.now() % 700) + 100, 30000);
  await new Promise((resolve) => manager.monitorTimers.set(id, setTimeout(resolve, delayMs)));
  try {
    await manager.connect(id);
  } catch (error) {
    if (error instanceof SshConnectCancelled) return;
    manager.setStatus(id, 'error', error instanceof Error ? error.message : String(error), null, null, null, false, attempt, true);
  }
};
