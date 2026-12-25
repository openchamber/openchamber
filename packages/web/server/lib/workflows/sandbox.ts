import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import v8 from 'node:v8';
import { Worker } from 'node:worker_threads';

import type { JsonValue } from '../shared/json-values.js';
import type { WorkflowAnswerValue } from './contracts.js';
import type { WorkflowAgent, WorkflowStep } from './store.js';
import { locatedError } from './diagnostics.js';

const WORKER_HEAP_MB = 256;
const MAX_FAN_OUT = 4096;
const SUSPEND_TIMEOUT_MS = 5_000;
export const MAX_CALL_NAME_LENGTH = 120;
export const MAX_QUESTION_LENGTH = 2_000;
export const MAX_CHOICES = 12;
export const MAX_CHOICE_LENGTH = 200;
export const MAX_REPLY_LENGTH = 60_000;

export interface WorkflowAgentCall {
  prompt: string;
  options: JsonValue;
  phase: string | null;
  occurrence: number;
}

export interface WorkflowAskCall {
  question: string;
  choices: string[] | null;
  phase: string | null;
  occurrence: number;
}

export interface WorkflowReplyCall {
  text: string;
  phase: string | null;
  occurrence: number;
}

export type WorkflowReplyResult = { url: string } | { error: string };

export type WorkflowStepReport = Pick<WorkflowStep, 'key' | 'name' | 'phase' | 'startedAt' | 'endedAt' | 'result' | 'error'>;

interface SandboxOptions {
  onNextJob?: ((index: number) => Promise<string | null>) | undefined;
  body: string;
  source?: string;
  typescript?: boolean;
  args?: unknown;
  runId: string;
  steps: Record<string, JsonValue>;
  snapshot?: Uint8Array | null;
  onAgent: (call: WorkflowAgentCall) => Promise<WorkflowAgent['result']>;
  onAsk: (call: WorkflowAskCall) => Promise<WorkflowAnswerValue>;
  onReply: (call: WorkflowReplyCall) => Promise<WorkflowReplyResult>;
  onRunnableChange?: (runnable: boolean) => void;
  onStep?: (step: WorkflowStepReport) => void;
  onStepReused?: (key: string) => void;
  onSnapshotRejected?: (message: string) => void;
  onPhase?: (title: string) => void;
  onLog?: (message: string) => void;
  onTiming?: (message: string) => void;
}

export type SandboxEnd = { kind: 'done'; value: unknown } | { kind: 'suspended'; state: Uint8Array };

type SandboxOutcome = { ok: true; value: SandboxEnd } | { ok: false; error: unknown };

type WorkerMessage =
  | { type: 'call'; callKey: string; op: 'nextJob'; payload: number }
  | { type: 'call'; callKey: string; op: 'agent'; payload: WorkflowAgentCall }
  | { type: 'call'; callKey: string; op: 'ask'; payload: WorkflowAskCall }
  | { type: 'call'; callKey: string; op: 'reply'; payload: WorkflowReplyCall }
  | { type: 'runnable'; value: boolean }
  | { type: 'step'; step: WorkflowStepReport }
  | { type: 'step-reused'; key: string }
  | { type: 'snapshot-rejected'; message: string }
  | { type: 'phase'; title: string }
  | { type: 'log'; message: string }
  | { type: 'timing'; message: string }
  | { type: 'done'; value: unknown }
  | { type: 'suspended'; state: Uint8Array }
  | { type: 'suspend-failed'; message: string }
  | { type: 'error'; message: string };

const PRELUDE = [
  "const __wfNote = ' is only available inside step(): outside it a resumed run replays the script and must ask for the same agents. Call it inside step(), or pass the value in through args.';",
  'const __wfRandom = Math.random; const __wfNow = Date.now; const __wfUuid = crypto.randomUUID; const __wfBytes = crypto.getRandomValues;',
  'let __wfStepDepth = 0; let __wfPhase = null; const __wfCounts = new Map();',
  "Math.random = () => { if (__wfStepDepth > 0) return __wfRandom(); throw new Error('Math.random()' + __wfNote); };",
  "Date.now = () => { if (__wfStepDepth > 0) return __wfNow(); throw new Error('Date.now()' + __wfNote); };",
  "crypto.randomUUID = () => { if (__wfStepDepth > 0) return __wfUuid(); throw new Error('crypto.randomUUID()' + __wfNote); };",
  "crypto.getRandomValues = (array) => { if (__wfStepDepth > 0) return __wfBytes(array); throw new Error('crypto.getRandomValues()' + __wfNote); };",
  "const __wfOutsideStep = (name) => { if (__wfStepDepth > 0) throw new Error(name + ' cannot run inside step(): a step is plain synchronous code without agents, questions or phases'); };",
  "const __wfDescribe = (error) => (error && typeof error.message === 'string' ? error.message : String(error));",
  'const __wfOccurrence = (kind, text) => { const key = kind + ":" + __wfHash(text); const next = (__wfCounts.get(key) || 0) + 1; __wfCounts.set(key, next); return next; };',
  "const __wfNameError = (options) => { if (options === null || typeof options !== 'object') return null; for (const name of ['id', 'forkFrom']) { const value = options[name]; if (value === undefined) continue; if (typeof value !== 'string' || !value.trim() || value.trim().length > " + MAX_CALL_NAME_LENGTH + ") return name + ' must be a non-empty string of at most " + MAX_CALL_NAME_LENGTH + " characters'; } return null; };",
  "const __wfAgentCall = async (prompt, options) => { if (typeof prompt !== 'string' || !prompt.trim()) throw new TypeError('agent(prompt, options) needs a non-empty prompt string'); const given = options === undefined || options === null ? {} : options; const nameError = __wfNameError(given); if (nameError) { __wfFatal(nameError); return new Promise(() => {}); } let text; try { text = JSON.stringify([prompt, given]); } catch (error) { if (given.id !== undefined || given.forkFrom !== undefined) { __wfFatal('agent options with id or forkFrom must be JSON-serializable'); return new Promise(() => {}); } throw new TypeError('agent options must be JSON-serializable: ' + __wfDescribe(error)); } const own = typeof given.phase === 'string' && given.phase.trim() ? given.phase.trim() : null; const occurrence = __wfOccurrence('agent', text); return __wfAgent({ prompt, options: given, phase: own === null ? __wfPhase : own, occurrence }); };",
  "const agent = (prompt, options) => { __wfOutsideStep('agent()'); return __wfAgentCall(prompt, options); };",
  "let __wfCursor = 0; const nextJob = () => { __wfOutsideStep('nextJob()'); return __wfNextJob(__wfCursor++); };",
  "const __wfAskCall = async (question, options) => { if (typeof question !== 'string' || !question.trim() || question.length > " + MAX_QUESTION_LENGTH + ") throw new TypeError('ask(question, { choices }) needs a question of at most " + MAX_QUESTION_LENGTH + " characters'); const given = options === undefined || options === null ? {} : options; let choices = null; if (given.choices !== undefined) { if (!Array.isArray(given.choices) || given.choices.length === 0 || given.choices.length > " + MAX_CHOICES + " || !given.choices.every((choice) => typeof choice === 'string' && choice.trim() && choice.trim().length <= " + MAX_CHOICE_LENGTH + ")) throw new TypeError('choices is a list of 1 to " + MAX_CHOICES + " answers of at most " + MAX_CHOICE_LENGTH + " characters'); choices = given.choices.map((choice) => choice.trim()); if (new Set(choices).size !== choices.length) throw new TypeError('choices must differ from each other'); } const text = question.trim(); const occurrence = __wfOccurrence('ask', JSON.stringify([text, choices])); return __wfAsk({ question: text, choices, phase: __wfPhase, occurrence }); };",
  "const ask = (question, options) => { __wfOutsideStep('ask()'); return __wfAskCall(question, options); };",
  "const __wfReplyCall = async (text) => { if (typeof text !== 'string' || !text.trim() || text.trim().length > " + MAX_REPLY_LENGTH + ") throw new TypeError('reply(text) needs a non-empty text of at most " + MAX_REPLY_LENGTH + " characters'); const body = text.trim(); const occurrence = __wfOccurrence('reply', body); const out = await __wfReply({ text: body, phase: __wfPhase, occurrence }); if (typeof out.error === 'string') throw new Error(out.error); return { url: out.url }; };",
  "const reply = (text) => { __wfOutsideStep('reply()'); return __wfReplyCall(text); };",
  "const step = (name, fn) => { __wfOutsideStep('step()'); if (typeof name !== 'string' || !name.trim()) throw new TypeError('step(name, fn) needs a non-empty name'); if (typeof fn !== 'function') throw new TypeError('step(name, fn) takes a function'); const title = name.trim(); const occurrence = __wfOccurrence('step', title); const found = __wfStepFind({ name: title, occurrence }); if (found.hit) return found.value; const startedAt = __wfClock(); let value; __wfStepDepth += 1; try { value = fn(); } catch (error) { __wfStepDepth -= 1; __wfStepDone({ name: title, occurrence, phase: __wfPhase, startedAt, error: __wfDescribe(error) }); throw error; } __wfStepDepth -= 1; if (value !== null && typeof value === 'object' && typeof value.then === 'function') { const message = 'step(name, fn) takes a synchronous function; await agents outside the step'; __wfStepDone({ name: title, occurrence, phase: __wfPhase, startedAt, error: message }); throw new TypeError(message); } return __wfStepDone({ name: title, occurrence, phase: __wfPhase, startedAt, result: value === undefined ? null : value }); };",
  "const phase = (title) => { __wfOutsideStep('phase()'); __wfPhase = String(title); __wfPhaseHost(__wfPhase); };",
  "const log = (message) => { __wfLog(typeof message === 'string' ? message : JSON.stringify(message === undefined ? null : message)); };",
  "const parallel = async (tasks) => { __wfOutsideStep('parallel()'); if (!Array.isArray(tasks)) throw new TypeError('parallel(tasks) takes a list of functions that return promises'); if (tasks.length > " + MAX_FAN_OUT + ") throw new RangeError('parallel() takes at most " + MAX_FAN_OUT + " tasks'); const settled = await Promise.allSettled(tasks.map((task) => { if (typeof task !== 'function') return Promise.reject(new TypeError('parallel(tasks) takes functions, such as () => agent(prompt)')); return Promise.resolve().then(task); })); return settled.map((outcome) => { if (outcome.status === 'fulfilled') return outcome.value; __wfLog('A task in parallel() failed: ' + __wfDescribe(outcome.reason)); return null; }); };",
  "const pipeline = (items, ...stages) => { if (!Array.isArray(items)) return Promise.reject(new TypeError('pipeline(items, ...stages) takes a list')); if (stages.length === 0 || stages.some((stage) => typeof stage !== 'function')) return Promise.reject(new TypeError('pipeline(items, ...stages) takes one or more functions (previous, item, index) => ...')); return parallel(items.map((item, index) => async () => { let value = item; for (const stage of stages) { value = await stage(value, item, index); if (value === null || value === undefined) return null; } return value; })); };",
].join(' ');

export const workflowProgram = (body: string) => `${PRELUDE} return await (async () => {\n${body}\n})();`;

const WORKER_SOURCE = `
const { parentPort } = require('node:worker_threads');
const crypto = require('node:crypto');

const pending = new Map();
let program = null;
let suspending = false;

const hash = (text) => crypto.createHash('sha256').update(String(text)).digest('hex').slice(0, 24);
const toJson = (value) => {
  if (value === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
};
const describe = (error) => (error && typeof error.message === 'string' ? error.message : String(error));
const post = (message) => parentPort.postMessage(message);

const starts = new Map();
const durable = (Host, op) => Host.observe(Host.durableFn({
  start: () => ({ op, startedAt: Date.now() }),
  wait: (data, call) => new Promise((resolve) => {
    starts.set(call.key, data.startedAt ?? Date.now());
    pending.set(call.key, resolve);
    post({ type: 'call', callKey: call.key, op, payload: call.args[0] });
  }),
  cancel: () => {},
}), {
  after: (call) => {
    const start = starts.get(call.key);
    starts.delete(call.key);
    if (start === undefined) return;
    const options = op === 'agent' && call.args[0]?.options;
    const name = options?.id || options?.label;
    const label = typeof name === 'string' ? ' ' + name.slice(0, 120) : '';
    post({ type: 'timing', message: op + '() #' + call.key.split(':').pop() + label + ': ' + Math.max(0, Date.now() - start) + ' ms' });
  },
});

const start = async ({ url, code, runId, args, steps, snapshot, typescript }) => {
  const { Host, Runtime, SnapshotError, toBytes } = await import(url);
  const { parking } = await import(new URL('./runtime/driver.js', url));
  parking.onPark = () => post({ type: 'runnable', value: false });
  const journal = new Map(Object.entries(steps || {}));
  const stepKey = ({ name, occurrence }) => 'step-' + hash(name) + '-' + occurrence;
  const runtime = Runtime.make({
    typescript,
    translate: { functions: 'drop', promises: 'error' },
    globals: () => ({
      __wfAgent: durable(Host, 'agent'),
      __wfNextJob: durable(Host, 'nextJob'),
      __wfAsk: durable(Host, 'ask'),
      __wfReply: durable(Host, 'reply'),
      __wfHash: Host.fn(([text]) => hash(text)),
      __wfClock: Host.fn(() => Date.now()),
      __wfPhaseHost: Host.fn(([title]) => { post({ type: 'phase', title: String(title) }); return null; }),
      __wfLog: Host.fn(([message]) => { post({ type: 'log', message: String(message) }); return null; }),
      __wfFatal: Host.fn(([message]) => { post({ type: 'error', message: String(message) }); return null; }),
      __wfStepFind: Host.fn(([call]) => {
        const key = stepKey(call);
        if (!journal.has(key)) return { hit: false };
        post({ type: 'step-reused', key });
        return { hit: true, value: journal.get(key) };
      }),
      __wfStepDone: Host.fn(([call]) => {
        const key = stepKey(call);
        const step = { key, name: call.name, phase: call.phase ?? null, startedAt: call.startedAt, endedAt: Date.now() };
        if (call.error !== undefined) {
          post({ type: 'step', step: { ...step, error: String(call.error) } });
          return null;
        }
        const result = toJson(call.result);
        journal.set(key, result);
        post({ type: 'step', step: { ...step, result } });
        return result;
      }),
    }),
  });
  let outcome;
  if (snapshot) {
    try {
      program = runtime.resume(snapshot);
      outcome = await program.run();
    } catch (error) {
      if (!(error instanceof SnapshotError)) throw error;
      post({ type: 'snapshot-rejected', message: describe(error) });
      outcome = null;
    }
  }
  if (!outcome) {
    program = runtime.program(code, { runId, bindings: { args: args === undefined ? {} : toJson(args) } });
    outcome = await program.run();
  }
  if (outcome.ok === 'suspended') {
    post({ type: 'suspended', state: toBytes(outcome.state) });
  } else if (outcome.ok === true) {
    post({ type: 'done', value: outcome.value });
  } else {
    post({ type: 'error', message: String(outcome.error.message).replace(/^Error: /, '') });
  }
};

const suspend = async () => {
  if (!program || suspending) return;
  suspending = true;
  try {
    await program.suspend();
  } catch (error) {
    suspending = false;
    post({ type: 'suspend-failed', message: describe(error) });
  }
};

parentPort.on('message', (message) => {
  if (message.type === 'reply') {
    const resolve = pending.get(message.callKey);
    pending.delete(message.callKey);
    if (resolve) {
      post({ type: 'runnable', value: true });
      resolve(message.value);
    }
  } else if (message.type === 'start') {
    start(message).catch((error) => post({ type: 'error', message: describe(error) }));
  } else if (message.type === 'suspend') {
    void suspend();
  }
});
`;

const resolvePsychoscript = () => pathToFileURL(createRequire(import.meta.url).resolve('psychoscript')).href;

const enableFloat16Array = () => {
  if (!('Float16Array' in globalThis)) v8.setFlagsFromString('--js-float16array');
};

const stoppedError = () => Object.assign(new Error('The workflow was stopped'), { stopped: true });

export const runWorkflowSandbox = ({
  onNextJob,
  body, source = body, typescript = false, args, runId, steps, snapshot = null,
  onAgent, onAsk, onReply, onRunnableChange = () => {}, onStep = () => {}, onStepReused = () => {}, onSnapshotRejected = () => {}, onPhase = () => {}, onLog = () => {}, onTiming,
}: SandboxOptions) => {
  enableFloat16Array();
  const worker = new Worker(WORKER_SOURCE, {
    eval: true,
    env: {},
    resourceLimits: { maxOldGenerationSizeMb: WORKER_HEAP_MB },
  });
  let settled = false;
  let settle: (outcome: SandboxOutcome) => void;
  let suspendAnswer: ((suspended: boolean) => void) | null = null;
  const result = new Promise<SandboxEnd>((resolve, reject) => {
    settle = (outcome) => {
      if (settled) return;
      settled = true;
      suspendAnswer?.(outcome.ok && outcome.value.kind === 'suspended');
      void worker.terminate();
      if (outcome.ok) resolve(outcome.value);
      else reject(outcome.error);
    };
  });

  const reply = async (callKey: string, answer: () => Promise<WorkflowAgent['result'] | WorkflowAnswerValue | WorkflowReplyResult>) => {
    try {
      const value = await Promise.resolve().then(answer);
      if (!settled) worker.postMessage({ type: 'reply', callKey, value: value ?? null });
    } catch (error) {
      settle({ ok: false, error });
    }
  };

  worker.on('message', (message: WorkerMessage) => {
    if (settled) return;
    switch (message.type) {
      case 'call':
        if (message.op === 'nextJob') {
          if (!onNextJob) return settle({ ok: false, error: new Error('nextJob() needs an approved round') });
          return void reply(message.callKey, () => onNextJob(message.payload));
        }
        if (message.op === 'agent') void reply(message.callKey, () => onAgent(message.payload));
        else if (message.op === 'ask') void reply(message.callKey, () => onAsk(message.payload));
        else void reply(message.callKey, () => onReply(message.payload));
        return;
      case 'runnable': onRunnableChange(message.value); return;
      case 'step': onStep(message.step); return;
      case 'step-reused': onStepReused(message.key); return;
      case 'snapshot-rejected': onSnapshotRejected(message.message); return;
      case 'phase': onPhase(message.title); return;
      case 'log': onLog(message.message); return;
      case 'timing': onTiming?.(message.message); return;
      case 'done': settle({ ok: true, value: { kind: 'done', value: message.value } }); return;
      case 'suspended': settle({ ok: true, value: { kind: 'suspended', state: new Uint8Array(message.state) } }); return;
      case 'suspend-failed': {
        const answer = suspendAnswer;
        suspendAnswer = null;
        answer?.(false);
        return;
      }
      case 'error': settle({ ok: false, error: new Error(locatedError(message.message, source, source.length - body.length, '\n')) }); return;
    }
  });
  worker.on('error', (error) => settle({ ok: false, error }));
  worker.on('exit', () => settle({ ok: false, error: new Error('The workflow ended without a result') }));

  worker.postMessage({
    type: 'start',
    url: resolvePsychoscript(),
    code: workflowProgram(body),
    typescript,
    runId,
    args,
    steps,
    snapshot,
  });

  const suspend = () => new Promise<boolean>((resolve) => {
    if (settled || suspendAnswer) {
      resolve(false);
      return;
    }
    const timer = setTimeout(() => {
      suspendAnswer = null;
      resolve(false);
    }, SUSPEND_TIMEOUT_MS);
    timer.unref?.();
    suspendAnswer = (suspended) => {
      clearTimeout(timer);
      suspendAnswer = null;
      resolve(suspended);
    };
    worker.postMessage({ type: 'suspend' });
  });

  return {
    result,
    suspend,
    terminate: () => settle({ ok: false, error: stoppedError() }),
  };
};
