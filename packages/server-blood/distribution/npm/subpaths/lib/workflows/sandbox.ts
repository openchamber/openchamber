import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { locatedError } from './diagnostics.js';
import type { runWorkflowSandbox as contract, SandboxEnd } from '../../../contracts/lib/workflows/sandbox.js';

export const MAX_CALL_NAME_LENGTH = 120;
export const MAX_QUESTION_LENGTH = 2000;
export const MAX_CHOICES = 12;
export const MAX_CHOICE_LENGTH = 200;
export const MAX_REPLY_LENGTH = 60000;
const prelude = readFileSync(new URL('./workflow-prelude.txt', import.meta.url), 'utf8');
export const workflowProgram = (body: string) => `${prelude} return await (async () => {\n${body}\n})();`;

export function runWorkflowSandbox(options: Parameters<typeof contract>[0]) {
  const { body, source = body, typescript = false, args, runId, steps, snapshot = null } = options;
  const engine = pathToFileURL(createRequire(import.meta.url).resolve('psychoscript')).href;
  const worker = new Worker(new URL('../../workflow-bridge.js', import.meta.url), {
    workerData: { engine, code: workflowProgram(body), typescript, runId, args, steps, snapshot },
    env: {}, resourceLimits: { maxOldGenerationSizeMb: 256 },
  });
  const { onAgent, onAsk, onReply, onNextJob, onPhase, onLog, onStep, onStepReused,
    onSnapshotRejected, onRunnableChange, onTiming } = options;
  type Invoke = { [K in 'agent' | 'ask' | 'reply' | 'nextJob']: {
    op: K; key: string; data: Parameters<NonNullable<typeof options[`on${Capitalize<K>}`]>>[0];
  } }['agent' | 'ask' | 'reply' | 'nextJob'];
  type Notice = { event: 'onRunnableChange'; data: boolean } |
    { event: 'onStep'; data: Parameters<NonNullable<typeof onStep>>[0] } |
    { event: 'onPhase' | 'onLog' | 'onStepReused' | 'onSnapshotRejected' | 'onTiming' | 'error'; data: string } |
    { event: 'done'; data: unknown } | { event: 'suspended'; data: Uint8Array } | { event: 'suspendFailed' };
  let settled = false;
  let suspended: ((value: boolean) => void) | undefined;
  let settle: (end: SandboxEnd | null, error?: unknown) => void;
  const result = new Promise<SandboxEnd>((resolve, reject) => {
    settle = (end, error) => {
      if (settled) return;
      settled = true;
      suspended?.(end?.kind === 'suspended');
      void worker.terminate();
      if (end) resolve(end);
      else reject(error);
    };
  });
  const fail = (error: unknown) => settle(null, error);
  worker.on('error', fail);
  worker.on('exit', () => fail(new Error('The workflow ended without a result')));
  worker.on('message', (message: Invoke | Notice) => {
    if (settled) return;
    if ('op' in message) {
      const answer = async () => {
        switch (message.op) {
          case 'agent': return onAgent(message.data);
          case 'ask': return onAsk(message.data);
          case 'reply': return onReply(message.data);
          case 'nextJob':
            if (!onNextJob) throw new Error('nextJob() needs an approved round');
            return onNextJob(message.data);
        }
      };
      void Promise.resolve().then(answer).then(value => {
        if (!settled) worker.postMessage({ key: message.key, value: value ?? null });
      }).catch(fail);
      return;
    }
    switch (message.event) {
      case 'error': return fail(new Error(locatedError(message.data, source, source.length - body.length, '\n')));
      case 'done': return settle({ kind: 'done', value: message.data });
      case 'suspended': return settle({ kind: 'suspended', state: new Uint8Array(message.data) });
      case 'suspendFailed': return suspended?.(false);
      case 'onStep': return onStep?.(message.data);
      case 'onStepReused': return onStepReused?.(message.data);
      case 'onPhase': return onPhase?.(message.data);
      case 'onTiming': return onTiming?.(message.data);
      case 'onLog': return onLog?.(message.data);
      case 'onRunnableChange': return onRunnableChange?.(message.data);
      case 'onSnapshotRejected': return onSnapshotRejected?.(message.data);
    }
  });
  function suspend() {
    return new Promise<boolean>(resolve => {
      if (settled || suspended) return resolve(false);
      const timer = setTimeout(() => suspended?.(false), 5000);
      timer.unref();
      suspended = value => {
        clearTimeout(timer);
        suspended = undefined;
        resolve(value);
      };
      worker.postMessage({ suspend: true });
    });
  }
  const terminate = () => fail(Object.assign(new Error('The workflow was stopped'), { stopped: true }));
  return { result, suspend, terminate };
}
