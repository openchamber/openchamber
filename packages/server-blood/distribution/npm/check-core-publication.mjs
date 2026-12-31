import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server');
const { createSessionTurns } = await import(pathToFileURL(resolve(root, 'session-turns.js')));
const items = [{}];
const calls = [];
const broadcasts = [];
const verdict = { workDone: true };
let loaded = false;
let resume;
const notifications = {
  rememberPublication() {},
  recoveredPublication(...args) { calls.push(args); },
  peekTurnReply(owner) { assert.equal(owner, 's'); return 'id'; },
  maybeSendPushForTrigger(...args) { calls.push(args); },
};
const turns = createSessionTurns({
  isLead: async () => true,
  evaluateTurn: async input => {
    assert.equal(input.assist.recap, false);
    assert.equal(input.notificationReplyId, 'id');
    input.onVerdict(verdict);
    return { recap: false, suggestion: false };
  },
  updateSessionMetadataWith: async () => ({ changed: true }),
  broadcast: value => broadcasts.push(value),
  notifications,
  getTargets: () => ({ recap: true, suggestion: true, workDone: true }),
  queue: () => ({
    async load() { loaded = true; },
    sessionSnapshot(owner) { assert(loaded && owner === 's'); return { items }; },
  }),
});
const idle = { type: 'session.idle', properties: { sessionID: 's' } };
const status = { type: 'session.status', properties: { sessionID: 's', status: { type: 'idle' } } };
try {
  assert.equal(turns.lead.notifyReply, notifications.rememberPublication);
  assert.equal(await turns.lead.queuedMessages('s'), items);
  const delayed = turns.begin([idle], '/work', { deferIdle(id, callback) { assert.equal(id, 's'); resume = callback; return true; } });
  delayed.process(status);
  delayed.finish();
  assert.deepEqual(calls, []);
  assert.deepEqual(broadcasts, []);
  resume();
  assert.equal(calls[0][2], turns.sessionAssistRuntime.processPayload);
  assert.equal(calls[0][3], idle);
  const immediate = turns.begin([idle], '/work', { deferIdle: () => false });
  immediate.process(status);
  immediate.process(idle);
  immediate.finish();
  assert.equal(calls[1][0], idle);
  assert.equal(await calls[1][1].verdict, verdict);
  assert.deepEqual(broadcasts.map(event => event.properties), [
    { sessionID: 's', directory: '/work', pending: true },
    { sessionID: 's', directory: '/work', pending: false },
  ]);
} finally {
  turns.sessionAssistRuntime.stop();
}
console.log('SessionTurns publication identity, queue ordering, deferred recovery and async verdict passed.');
