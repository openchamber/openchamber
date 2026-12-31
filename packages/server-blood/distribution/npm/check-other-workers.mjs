import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { closeAttempt, delta, workerFor, resumeWorker } = await import(pathToFileURL(resolve(root, 'lib/pools/workers.js')));
  const placed = { nodeId: 'n', name: 'remote', directory: '/test' };
  const profile = { name: 'execute', worker: 'one', model: 'p/m', target: { kind: 'node', node: 'n' } };
  const pool = { bindings: [{ name: 'two' }, { name: 'one' }] };
  const attempt = { profile, placed, sessionId: 'ses', worker: 'one', claimedAt: 123, updates: [] };
  const item = { key: 'test', attempt, attempts: 1, phases: [{ name: 'prepare' }, { name: 'apply' }] };
  const usage = { input: 12, output: 4, reasoning: 3, cacheRead: 1, cacheWrite: 5, cost: 0.25 };
  const report = { summary: 'ready' };
  const now = Date.now;
  try {
    Date.now = () => 456;
    closeAttempt(pool, item, report, undefined, usage, 'idle', 'context');
    assert.equal(Object.hasOwn(item, 'attempt'), false);
    assert.equal(item.history[0].report, report);
    assert.equal(item.history[0].updates, attempt.updates);
    assert.equal(pool.bindings[1].placed, placed);
    assert.equal(item.spent.tokens, 25);
    assert.throws(() => closeAttempt(pool, item), /no current worker/);
    const next = resumeWorker(pool, item, structuredClone(profile));
    assert.equal(next.baseline, pool.bindings[1].baseline);
    assert.equal(next.placed, placed);
    assert.equal(resumeWorker(pool, item, { ...profile, target: { kind: 'local' } }).sessionId, undefined);
    assert.equal(workerFor({ ...item, verifies: 'other' }, profile), undefined);
    const costs = [undefined, {}, { tokens: 10, cost: 2 }, { cost: 0 }, { tokens: 27, cost: 0.5 }].map(total => delta(next, total));
    assert.deepEqual(costs.at(-1), { tokens: 2, cost: 0.25, missing: false });
    assert.deepEqual(delta({ afterIdleId: 'missing' }, { tokens: 10, cost: 1 }), { tokens: 0, cost: 0, missing: true });
    item.attempt = { profile, ...next };
    item.phaseIndex = 1;
    item.attempts++;
    closeAttempt(pool, item, undefined, 'x'.repeat(8001), { ...usage, output: 8, cost: 0.5 });
    assert.equal(item.spent.tokens, 29);
    assert.equal(item.history[1].reason.length, 8000);
    assert.equal(pool.bindings.length, 1);
    return { pool, item, costs };
  } finally { Date.now = now; }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Worker continuity, placement identity, missing usage, phase history and binding retirement match');
