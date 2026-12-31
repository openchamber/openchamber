import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/${name}.js`)));
const { createTeamRules } = await load('session-knowledge/team-rules');
const { createHiddenSessionRegistry } = await load('opencode/hidden-sessions');
const status = await load('opencode/session-events');
const registry = createHiddenSessionRegistry();
const visible = { id: 'public' };
const active = { data: { public: {}, secret: {} }, cursor: 1 };
assert.equal(registry.filterActive(active), active);
const page = registry.filterSessionList({ data: [{ id: 'secret' }, visible, { id: 'secret', metadata: { hidden: true } }], next: 'more' });
assert.deepEqual(page, { data: [visible], next: 'more' });
assert.equal(page.data[0], visible);
assert.deepEqual(registry.filterActive(active), { data: { public: {} }, cursor: 1 });
assert.equal(registry.isHiddenPayload({ type: 'session.updated', data: { info: { id: 'new', metadata: { hidden: true } } } }), true);
assert.equal(registry.isHiddenPayload({ type: 'message', data: { id: 'new' } }), false);
assert.equal(registry.isHiddenPayload({ type: 'message', data: { sessionID: 'new' } }), true);
assert.equal(status.eventFields(false), false);
assert.equal(status.isEventObject([]), true);
const properties = { sessionID: ' a ', turnStartedAt: Infinity, status: { type: ' busy ', attempt: 0 }, info: { attempt: 1, message: 'detail' } };
assert.deepEqual(status.extractSessionStatusUpdate({ type: 'session.status', properties }), {
  sessionId: 'a', type: 'busy', attempt: 0, message: 'detail', next: undefined, turnStartedAt: null,
});
let running = 0;
let peak = 0;
let reads = 0;
const calls = [];
const recipients = Array.from({ length: 101 }, (_, n) => ({ owner: 'o', nodeId: 'm', sessionId: String(n) }));
const publish = createTeamRules({
  readTeamRules: async () => ` ${++reads} `,
  local: () => [...recipients.slice(0, 10).map(({ sessionId }) => ({ id: sessionId, parentID: 'o', kind: 'operator-child' })),
    { id: 'other', parentID: 'o', archived: 1, poolId: 'p' }],
  remote: async () => [...recipients, { owner: 'o', nodeId: 'n', sessionId: 'other' }],
  machines: () => ({ async call(node, { input }) {
    assert.equal('nodeId' in input.members[0], false);
    calls.push(`${node}:${input.rules}:${input.members.length}`);
  } }),
  async syncTeam(id, directory, { rules }) {
    assert.notEqual(id, 'other');
    assert.equal(rules, '1');
    peak = Math.max(peak, ++running);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(reads, 1);
    running--;
    return true;
  },
});
await Promise.all([publish('o'), publish('o', 'm')]);
assert.equal(peak, 8);
assert.deepEqual(calls, ['m:1:100', 'n:1:1', 'm:1:1', 'm:2:100', 'm:2:1']);
console.log('Hidden session learning, status fallback, per-owner serialization and remote reconnect batches passed.');
