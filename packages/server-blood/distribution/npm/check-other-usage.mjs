import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { measureAssignment, assignmentSchema } = await load('dispatch-results/assignment');
  const { contextReading, reportContext, formatContext, contextLine } = await load('dispatch-results/context');
  const { dispatchEventSchema } = await load('dispatch-results/events');
  const { createBusyParentGate } = await load('dispatch-results/busy-parent');
  const { createTickTimers } = await load('dispatch-results/tick-timers');
  const names = await load('pools/names');
  const idle = { id: 'end', type: 'idle', time: { created: 12 } };
  const user = { id: 'u', type: 'user', time: { created: 1 } };
  const model = { providerID: 'local', id: 'one' };
  const tokens = { input: 1000, output: 100, reasoning: 1, cache: { read: 10, write: 20 } };
  const row = { type: 'assistant', id: 'a', time: { created: 2 }, tokens, model, cost: 0 };
  const full = assignmentSchema.parse(measureAssignment([idle, row, row, user]));
  assert.equal(full.tokens, 2262);
  const partial = measureAssignment([idle, row, { ...row, tokens: null }, user]);
  assert.equal(partial.tokens, undefined);
  assert.equal(measureAssignment([idle, row, user, user]), undefined);
  const compact = { type: 'compaction', status: 'completed' };
  assert.equal(contextReading([compact, row]), undefined);
  const calls = [];
  const line = await reportContext({
    model: { list: async () => ({ data: [{ ...model, limit: { context: 8000 } }] }) },
    message: { list: async input => { calls.push(input); return { data: [compact] }; } },
  }, 'session', [idle, row], 'end', 2);
  assert.equal(contextLine.parse(line), 'Context: 1.1k/8k (14%) · 1 compaction');
  const formatted = [1, 999, 1000, 1050, 200000].map(n => formatContext(n, 16000, 0));
  const props = { sessionID: 's', metadata: {} };
  assert.equal(dispatchEventSchema.parse({ type: 'session.metadata.updated', properties: props }).properties.metadata, props.metadata);
  const gate = createBusyParentGate({ fetchActiveSessionStatuses: async () => null });
  assert.ok(await gate({ silent: true }));
  assert.ok(!await gate({ silent: true, remoteOwner: {} }));
  const timers = createTickTimers({ quietMs: 1, canRun: () => true, run: async id => calls.push(id) });
  timers.arm('s');
  timers.poll('s', 60000);
  assert.ok(timers.hasEvent('s'));
  await delay(15);
  timers.stop();
  assert.equal(calls.at(-1), 's');
  const ids = ['pool_x', 'squad_x', 'pool:pool_x', 'pool:y'].map(id => [names.shownId(id), names.storedId(id), names.shownEvidenceId(id)]);
  const note = names.shownNote('Pool pool_abc done. Read pool.result\nUse pool.answer with poolId and pool:{key,answer}.');
  assert.equal(names.shown({ poolId: 'pool_x', model }).model, model);
  return { full, partial, line, formatted, ids, note, calls };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Assignment costs, partial token data, compactions, timer precedence, parent gate and squad labels match');
