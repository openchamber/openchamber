import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/dispatch-results/${name}.js`)));
  const asked = await load('asked');
  const cursor = await load('follower-cursor');
  const position = { after: 'base', pending: ['queued'] };
  assert.equal(asked.sentPromptOf({ commandPosition: position }), position);
  const entry = { sessionId: 'child', parentSessionId: 'parent', afterIdleId: 'base', quiet: ['old'],
    asked: [{ turn: 'old', now: true }, asked.sentPromptOf({ commandPosition: position }, true)] };
  asked.mergeAsked(entry, [{ id: 'm2' }]);
  const records = [
    { type: 'idle', id: 'end' }, { type: 'user', id: 'm2' }, { type: 'idle', id: 'earlier' },
    { type: 'user', id: 'm1' }, { type: 'user', id: 'queued' },
    { type: 'user', id: 'other', metadata: { openchamber: { promptedBy: { sessionID: 'another' } } } },
    { type: 'idle', id: 'base' },
  ];
  const turns = [{ idleId: 'earlier' }, { idleId: 'end' }];
  const result = await asked.placeAsked(entry, { turns, records, readInbox: assert.fail });
  assert.deepEqual(result, { forgotten: true, missed: ['old'], missedNow: true });
  assert.deepEqual(entry.claimed, ['m1', 'm2']);
  assert.equal(asked.firstAnswer(entry, turns), 0);
  assert.equal(asked.heldCause(entry, turns, { watch: true }), 'answer');
  const orphan = { asked: [{ id: 'other' }] };
  await asked.placeAsked(orphan, { records: [], turns, readInbox: async () => [records[5]] });
  assert.equal(orphan.asked[0].turn, undefined);
  await asked.placeAsked(orphan, { records: [], turns, readInbox: async () => [] });
  assert.equal(orphan.asked[0].turn, 'earlier');
  const message = { metadata: {} };
  await cursor.markAssignmentResult(entry, message, { state: 'completed' }, { isLead: async () => true });
  cursor.advanceAfterDelivery(entry, 'end', true);
  const watched = { records: records.slice(5), report: { at: 20 } };
  assert.equal(cursor.skipLeftover(entry, watched, turns[1], true, undefined), true);
  assert.equal(cursor.skipLeftover(entry, { records: records.slice(1) }, turns[1], true, undefined), false);
  assert.equal(entry.completedAssignment, undefined);
  Object.assign(entry, { interim: true, messageId: 'id', outgoing: message });
  assert.ok(cursor.retireEstimate(entry));
  assert.ok(!cursor.retireEstimate(entry));
  return { entry, orphan, message };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Prompt ownership, inbox fallback, quiet turns, reply precedence and cursor transitions match');
