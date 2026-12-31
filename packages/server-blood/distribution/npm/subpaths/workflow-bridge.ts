import { createHash } from 'node:crypto';
import { parentPort, workerData } from 'node:worker_threads';
import { binding } from './native.js';
import type { JsonValue } from './lib/shared/json-values.js';

type Channel = NonNullable<typeof parentPort>;
type Journal = Map<string, unknown>;
type Notify = (data: unknown) => void;
type Lookup = { hit: false } | { hit: true; value: JsonValue };
const find = binding<(journal: Journal, call: unknown, reused: Notify) => Lookup>('spaces.findStep');
const record = binding<(journal: Journal, call: unknown, done: Notify, encode: typeof json) => JsonValue>('spaces.recordStep');

function json(value: unknown): JsonValue {
  if (value === undefined) return null;
  try { return JSON.parse(JSON.stringify(value)); } catch { return String(value); }
}
const describe = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

async function serve(port: Channel) {
  const { engine, code, typescript, runId, args, snapshot, steps } = workerData;
  const { Host, Runtime, SnapshotError, toBytes } = await import(engine);
  const { parking } = await import(new URL('./runtime/driver.js', engine).href);
  const notify = (event: string) => (data: unknown) => port.postMessage({ event, data });
  const runnable = notify('onRunnableChange');
  parking.onPark = () => runnable(false);
  const journal = new Map(Object.entries(steps ?? {}));
  const pending = new Map<string, Notify>();
  const times = new Map<string, number>();
  type Call = { key: string; args: [{ options?: { id?: string; label?: string } }?] };
  const durable = (op: string) => Host.observe(Host.durableFn({
    start: () => ({ op, startedAt: Date.now() }),
    wait: ({ startedAt }: { startedAt?: number }, call: Call) => new Promise(resolve => {
      times.set(call.key, startedAt ?? Date.now());
      pending.set(call.key, resolve);
      port.postMessage({ op, key: call.key, data: call.args[0] });
    }),
    cancel() {},
  }), {
    after(call: Call) {
      const start = times.get(call.key);
      if (start === undefined) return;
      times.delete(call.key);
      const options = op === 'agent' ? call.args[0]?.options : undefined;
      const name = options?.id || options?.label;
      const label = typeof name === 'string' ? ` ${name.slice(0, 120)}` : '';
      notify('onTiming')(`${op}() #${call.key.split(':').pop()}${label}: ${Math.max(0, Date.now() - start)} ms`);
    },
  });
  const emit = (event: string) => Host.fn(([value]: unknown[]) => {
    notify(event)(String(value));
    return null;
  });
  const runtime = Runtime.make({
    typescript,
    translate: { functions: 'drop', promises: 'error' },
    globals: () => ({
      __wfAgent: durable('agent'), __wfNextJob: durable('nextJob'),
      __wfAsk: durable('ask'), __wfReply: durable('reply'),
      __wfHash: Host.fn(([text]: unknown[]) => createHash('sha256').update(String(text)).digest('hex').slice(0, 24)),
      __wfClock: Host.fn(() => Date.now()),
      __wfPhaseHost: emit('onPhase'), __wfLog: emit('onLog'), __wfFatal: emit('error'),
      __wfStepFind: Host.fn(([call]: unknown[]) => find(journal, call, notify('onStepReused'))),
      __wfStepDone: Host.fn(([call]: unknown[]) => record(journal, call, notify('onStep'), json)),
    }),
  });
  let program: ReturnType<typeof runtime.program>;
  let suspending = false;
  port.on('message', async ({ key, value, suspend }) => {
    if (suspend) {
      if (!program || suspending) return;
      suspending = true;
      try { await program.suspend(); } catch {
        suspending = false;
        notify('suspendFailed')(false);
      }
    } else {
      const resolve = pending.get(key);
      if (!resolve) return;
      pending.delete(key);
      runnable(true);
      resolve(value);
    }
  });
  async function run() {
    if (snapshot) {
      try {
        program = runtime.resume(snapshot);
        return await program.run();
      } catch (error) {
        if (!(error instanceof SnapshotError)) throw error;
        notify('onSnapshotRejected')(describe(error));
      }
    }
    program = runtime.program(code, { runId, bindings: { args: args === undefined ? {} : json(args) } });
    return program.run();
  }
  const end = await run();
  if (end.ok === 'suspended') notify('suspended')(toBytes(end.state));
  else if (end.ok === true) notify('done')(end.value);
  else notify('error')(String(end.error.message).replace(/^Error: /, ''));
}

if (parentPort && workerData?.engine) {
  const port = parentPort;
  serve(port).catch(error => port.postMessage({ event: 'error', data: describe(error) }));
}
