import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const file = resolve(process.argv[2], 'build/server/lib/agent-context/compaction.js');
const { createAgentCompaction, LEAD_CONTEXT_TOKENS } = await import(pathToFileURL(file));
let now = 0;
let send;
const stop = () => { send = null; };
const requests = [];
const agent = createAgentCompaction({
  events: { subscribeEvent(callback) { send = callback; return stop; } },
  now: () => now, indexed: id => ({ leadDirectory: '/work', poolId: id === 'pool' ? 'pool' : null }),
  readSettings: async () => ({}), compact: async id => requests.push(id),
});
const step = (sessionID, finish = 'stop', read = 1, nodeId = null) => send({
  nodeId, payload: { type: 'session.step.ended', data: { sessionID, finish, tokens: { input: LEAD_CONTEXT_TOKENS, cache: { read, write: 0 } } } },
});
step('pool', 'tool');
step('s', 'stop', 0);
step('s', 'tool', 1, 'other');
step('s');
await Promise.resolve();
assert.deepEqual(requests, []);
step('s');
step('s', 'tool');
now = 599999;
step('s');
await Promise.resolve();
assert.deepEqual(requests, ['s']);
now++;
step('s');
send({ payload: { type: 'session.compaction.ended', data: { sessionID: 's' } } });
step('s');
step('s');
await Promise.resolve();
assert.deepEqual(requests, ['s', 's', 's']);
assert.equal(agent.stop, stop);
agent.stop();
console.log('Lead compaction threshold, cooldown, subscription identity and terminal reset passed.');
