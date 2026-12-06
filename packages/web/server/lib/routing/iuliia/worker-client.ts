import { fork } from 'node:child_process';
import type { ChildProcess, ForkOptions } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import type { SafetyAction } from '../safety-action.js';
import type { SafetyScore } from './engine.js';
import { workerResponseSchema } from './worker-protocol.js';

const REQUEST_TIMEOUT_MS = 4000;
const IDLE_TTL_MS = 5 * 60 * 1000;
const STDERR_TAIL_CHARACTERS = 2000;

interface Pending {
  resolve: (score: SafetyScore) => void;
  reject: (error: Error) => void;
  timeout: ReturnType<typeof setTimeout>;
}

export interface SafetyModelClientOptions {
  modelDir: string;
  requestTimeoutMs?: number;
  idleTtlMs?: number;
  forkWorker?: () => ChildProcess;
  now?: () => number;
}

const WORKER_OPTIONS: ForkOptions & { windowsHide: boolean } = { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true };

const forkSafetyWorker = () => fork(fileURLToPath(new URL('./worker-process.js', import.meta.url)), [], WORKER_OPTIONS);

export const createSafetyModelClient = ({
  modelDir,
  requestTimeoutMs = REQUEST_TIMEOUT_MS,
  idleTtlMs = IDLE_TTL_MS,
  forkWorker = forkSafetyWorker,
  now = Date.now,
}: SafetyModelClientOptions) => {
  const pending = new Map<string, Pending>();
  let worker: ChildProcess | null = null;
  let stderrTail = '';
  let idleTimer: ReturnType<typeof setTimeout> | null = null;

  const settle = (requestId: string) => {
    const request = pending.get(requestId);
    if (!request) return null;
    clearTimeout(request.timeout);
    pending.delete(requestId);
    return request;
  };

  const rejectAll = (error: Error) => {
    for (const requestId of [...pending.keys()]) settle(requestId)?.reject(error);
  };

  const stop = (reason: Error) => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    const current = worker;
    worker = null;
    rejectAll(reason);
    if (current?.connected) current.disconnect();
  };

  const restIfIdle = () => {
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    if (!worker || pending.size > 0) return;
    idleTimer = setTimeout(() => stop(new Error('The safety model worker stopped while idle')), idleTtlMs);
    idleTimer.unref();
  };

  const start = () => {
    const started = forkWorker();
    stderrTail = '';
    started.stderr?.on('data', (chunk: Buffer | string) => {
      stderrTail = (stderrTail + String(chunk)).slice(-STDERR_TAIL_CHARACTERS);
    });
    started.on('message', (raw) => {
      const response = workerResponseSchema.safeParse(raw);
      if (!response.success) return;
      const request = settle(response.data.requestId);
      if (response.data.ok) request?.resolve(response.data.result);
      else request?.reject(new Error(response.data.error));
      restIfIdle();
    });
    const gone = (detail: string) => {
      if (worker !== started) return;
      const tail = stderrTail.trim();
      stop(new Error(`The safety model worker ${detail}${tail ? `: ${tail.slice(-500)}` : ''}`));
    };
    started.on('error', (error) => gone(`could not run (${error.message})`));
    started.on('disconnect', () => gone('lost its channel'));
    started.on('close', (code, signal) => gone(`exited (code ${code ?? 'none'}${signal ? `, signal ${signal}` : ''})`));
    return started;
  };

  const judge = (action: SafetyAction) => new Promise<SafetyScore>((resolve, reject) => {
    worker ??= start();
    if (idleTimer) clearTimeout(idleTimer);
    idleTimer = null;
    const requestId = randomUUID();
    const timeout = setTimeout(() => {
      settle(requestId)?.reject(new Error('The safety model did not answer in time'));
      restIfIdle();
    }, requestTimeoutMs);
    pending.set(requestId, { resolve, reject, timeout });
    const request = { requestId, modelDir, deadline: now() + requestTimeoutMs, action: { type: action.type, metadata: action.metadata } };
    worker.send(request, (error) => {
      if (!error) return;
      settle(requestId)?.reject(error);
      restIfIdle();
    });
  });

  return { judge, close: () => stop(new Error('The safety model worker was closed')) };
};

export type SafetyModelClient = ReturnType<typeof createSafetyModelClient>;
