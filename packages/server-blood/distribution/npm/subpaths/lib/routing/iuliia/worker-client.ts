import { fork, type ChildProcess, type ForkOptions } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { SafetyScore } from './engine.js';
import { workerResponseSchema } from './worker-protocol.js';
import type * as API from '../../../../contracts/lib/routing/iuliia/worker-client.js';
export type { SafetyModelClient, SafetyModelClientOptions } from '../../../../contracts/lib/routing/iuliia/worker-client.js';

interface Pending { resolve(score: SafetyScore): void; reject(error: Error): void; timeout: NodeJS.Timeout }
const forkOptions: ForkOptions & { windowsHide: boolean } = { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true };
const forkSafetyWorker = () => fork(fileURLToPath(new URL('./worker-process.js', import.meta.url)), [], forkOptions);
export const createSafetyModelClient: typeof API.createSafetyModelClient = ({
  modelDir, requestTimeoutMs = 4000, idleTtlMs = 300000, forkWorker = forkSafetyWorker, now = Date.now,
}) => {
  const pending = new Map<string, Pending>();
  let worker: ChildProcess | undefined;
  let idle: NodeJS.Timeout | undefined;
  function settle(id: string) {
    const request = pending.get(id);
    clearTimeout(request?.timeout);
    pending.delete(id);
    return request;
  }
  function stop(reason: Error) {
    clearTimeout(idle);
    const current = worker;
    worker = undefined;
    for (const id of [...pending.keys()]) settle(id)?.reject(reason);
    if (current?.connected) current.disconnect();
  }
  function rest() {
    clearTimeout(idle);
    if (!worker || pending.size) return;
    idle = setTimeout(() => stop(new Error('The safety model worker stopped while idle')), idleTtlMs);
    idle.unref();
  }
  function start() {
    const child = forkWorker();
    let errors = '';
    child.stderr?.on('data', (chunk: Buffer | string) => { errors = `${errors}${chunk}`.slice(-2000); });
    child.on('message', raw => {
      const { data } = workerResponseSchema.safeParse(raw);
      if (!data) return;
      const request = settle(data.requestId);
      if (data.ok) request?.resolve(data.result);
      else request?.reject(new Error(data.error));
      rest();
    });
    function gone(detail: string) {
      if (worker !== child) return;
      const tail = errors.trim().slice(-500);
      stop(new Error(`The safety model worker ${detail}${tail && `: ${tail}`}`));
    }
    child.on('error', error => gone(`could not run (${error.message})`));
    child.on('disconnect', () => gone('lost its channel'));
    child.on('close', (code, signal) => gone(`exited (code ${code ?? 'none'}${signal ? `, signal ${signal}` : ''})`));
    return child;
  }
  return {
    close: () => stop(new Error('The safety model worker was closed')),
    judge: ({ type, metadata }) => new Promise((resolve, reject) => {
      worker ??= start();
      clearTimeout(idle);
      const requestId = randomUUID();
      function fail(error: Error) {
        settle(requestId)?.reject(error);
        rest();
      }
      const timeout = setTimeout(() => fail(new Error('The safety model did not answer in time')), requestTimeoutMs);
      pending.set(requestId, { resolve, reject, timeout });
      worker.send({ requestId, modelDir, deadline: now() + requestTimeoutMs, action: { type, metadata } }, error => { if (error) fail(error); });
    }),
  };
};
