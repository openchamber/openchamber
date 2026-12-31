import { readSync, writeSync } from 'node:fs';
import { Runtime, Host, toBytes } from 'psychoscript';
import { parking } from './node_modules/psychoscript/dist/runtime/driver.js';
import { parse } from './compiler.mjs';

function transfer(bytes, write) {
  for (let offset = 0; offset < bytes.length;) {
    const n = write ? writeSync(1, bytes, offset, bytes.length - offset)
      : readSync(0, bytes, offset, bytes.length - offset);
    if (!n) process.exit(write || offset ? 70 : 0);
    offset += n;
  }
}
function receive() {
  const head = Buffer.alloc(4);
  transfer(head, false);
  const size = head.readUInt32LE();
  if (!size || size > 33554432) process.exit(65);
  const data = Buffer.allocUnsafe(size);
  transfer(data, false);
  return JSON.parse(data.toString('utf8'));
}
function send(value) {
  const data = Buffer.from(JSON.stringify(value));
  if (data.length > 33554432) process.exit(65);
  const head = Buffer.alloc(4);
  head.writeUInt32LE(data.length);
  transfer(head, true);
  transfer(data, true);
}
function invoke(op, data) {
  send({ op, data });
  return receive();
}

async function execute({ typescript, source }, command, snapshot) {
  let parked = false;
  const durable = name => Host.observe(Host.durableFn({
    start: () => ({ op: name, startedAt: invoke('clock', null) }),
    wait: (_, call) => {
      const reply = invoke('call', { op: name, call: call.key, payload: call.args[0] ?? null });
      if (reply.hit) return Promise.resolve(reply.value);
      parked = true;
      return new Promise(() => {});
    },
    cancel: () => {},
  }), { after: () => {} });
  const fn = op => Host.fn(([data]) => invoke(op, data));
  const runtime = Runtime.make({
    typescript,
    translate: { functions: 'drop', promises: 'error' },
    globals: () => ({
      __wfAgent: durable('agent'), __wfNextJob: durable('nextJob'),
      __wfAsk: durable('ask'), __wfReply: durable('reply'),
      __wfHash: fn('hash'), __wfClock: fn('clock'), __wfPhaseHost: fn('phase'),
      __wfLog: fn('log'), __wfFatal: fn('fatal'), __wfStepFind: fn('find'), __wfStepDone: fn('step'),
    }),
  });
  const { runId, args } = command;
  const program = snapshot ? runtime.resume(new TextEncoder().encode(snapshot))
    : runtime.program(source, { runId, bindings: { args } });
  let suspending = false;
  parking.onPark = () => {
    if (parked && !suspending) {
      suspending = true;
      setImmediate(() => program.suspend(command.snapshotLimit).catch(() => process.exit(70)));
    }
  };
  const result = await program.run();
  if (result.ok === 'suspended') send({ op: 'park', data: new TextDecoder().decode(toBytes(result.state)) });
  else if (result.ok === true) send({ op: 'done', data: result.value ?? null });
  else send({ op: 'failed', data: result.error.message });
}

try {
  const parsed = parse(receive(), invoke);
  let { command } = parsed;
  while (command.op === 'zone') {
    let zone = null;
    try { zone = Intl.DateTimeFormat('en', { timeZone: command.name }).resolvedOptions().timeZone; }
    catch (error) { if (!(error instanceof RangeError)) throw error; }
    command = invoke('zone', zone);
  }
  let snapshot;
  if (command.op === 'inspect') {
    snapshot = command.snapshot;
    const { header } = JSON.parse(snapshot);
    command = invoke('header', { runId: header.runId, code: header.sources[0]?.code });
  }
  if (command.op === 'run') await execute(parsed, command, snapshot);
  else process.exit(65);
} catch (error) {
  send({ op: 'error', data: String(error.message).slice(0, 2000) });
}
