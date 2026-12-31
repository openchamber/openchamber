import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/source-control/mutation-executor.js');
const { digestMutationInput: digest, mutationReceipt, createMutationExecutor } = await import(pathToFileURL(file));
const shared = { z: 2, a: ['ü', false, null] };
assert.equal(digest(shared), digest({ a: shared.a, z: 2 }));
const cycle = {};
cycle.self = cycle;
let calls = 0;
for (const value of [cycle, NaN, undefined, Symbol(), new Date(), [, 1], { [Symbol()]: 0 }, { get item() { calls++; } }]) {
  assert.throws(() => digest(value), TypeError);
}
assert.equal(calls, 0);
const trace = [digest([shared, shared]), digest({ 2: 'a', 10: 'b' })];
let current;
const store = {
  read() { return current; },
  async claim(record) {
    assert.equal(this, store);
    if (current) return { status: 'existing', record: current };
    current = { ...record, state: 'running' };
    return { status: 'claimed', record: current };
  },
  async complete(key, inputDigest, completion) {
    assert.equal(this, store);
    assert.equal(current.key, key);
    assert.equal(current.inputDigest, inputDigest);
    current = { ...current, ...completion };
    trace.push(completion);
    return current;
  },
  async withExecutionLock(key, operation) { assert.equal(this, store); return operation(); },
};
const auditStore = {
  async read() { return null; },
  async plan(input) { trace.push(input); return { record: { state: 'planned' } }; },
  async start(id) { trace.push(id); },
  async finish(id, result) { trace.push(result); },
};
const exec = createMutationExecutor({ store, auditStore, runtimeIdentity: { id: 'fixture' } });
const record = { key: 'id', inputDigest: digest(shared), kind: 'issue-comment',
  actor: { provider: 'gitlab', instance: 'site' }, target: { project: { id: 'x' }, number: 2, repositoryId: 'repo' } };
const input = { record, providerAccountId: 'account', async perform(item) {
  assert.equal(item, current);
  calls++;
  return { commented: true };
} };
const first = exec.execute(input);
const second = exec.execute(input);
await assert.rejects(exec.execute({ ...input, record: { ...record, inputDigest: 'different' } }),
  { code: 'SOURCE_CONTROL_MUTATION_CONFLICT', status: 409 });
const pair = await Promise.all([first, second]);
assert.equal(pair[0].record, pair[1].record);
assert.equal(calls, 1);
assert.equal(pair[1].replayed, true);
const receipt = mutationReceipt(current, false, 'account');
assert.equal(receipt.target, record.target);
assert.equal(receipt.result, current.result);
trace.push(receipt);
current = { ...record, state: 'running' };
const recovered = await exec.execute({ ...input, reconcile: () => ({ state: 'succeeded' }) });
assert.equal(recovered.replayed, true);
current = null;
const failure = Object.assign(new Error('fixture'), { status: 403, code: 'DENIED' });
await assert.rejects(exec.execute({ ...input, perform() { throw failure; } }), error => error === failure);
await assert.rejects(exec.execute(input), { status: 403, code: 'DENIED' });
console.log(JSON.stringify(trace));
