import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(pathToFileURL(resolve(process.argv[2], 'build/server/lib/session-goal/interruption.js')));
const written = { id: 'one', status: 'active', turnsUsed: 2 };
let goal = written;
const finished = [];
const tick = { goalId: 'one' };
const stops = api.createGoalInterruptions({
  persistSessionGoal: api.createGoalPersistence(assert.fail, async (id, decide) => {
    const patch = decide({ openchamber: { goal } });
    if (patch) goal = patch.openchamber.goal;
    return { changed: !!patch };
  }),
  parseGoalMetadata: session => session.metadata.openchamber.goal,
  recheckMs: 1, onSettled: id => finished.push(id),
});
stops.startTick('s', tick);
stops.notifyStatus('s', 'busy');
stops.pause('s', '/dir', 'archive');
assert.equal(tick.aborted, true);
assert.equal(goal.statusReason, 'paused after archive');
stops.notifyGoalChanged('s', goal);
await stops.sendReserved({
  sessionId: 's', directory: '/dir', written, attempt: tick, confirmTail: async () => false,
  isCurrent: assert.fail, send: assert.fail,
});
await new Promise(resolve => setImmediate(resolve));
assert.equal(goal.turnsUsed, 1);
assert.equal(stops.hasPending('s'), false);
assert.deepEqual(finished, ['s', 's']);
stops.notifyGoalChanged('s', { ...goal, status: 'active', statusReason: 'resumed', turnsUsed: 0 });
assert.equal(tick.replaced, true);
assert.equal(stops.isSupersededStop('s'), true);
assert.equal(stops.isSupersededStop('s'), false);
await stops.sendReserved({
  sessionId: 's', directory: '/dir', written: goal, attempt: tick,
  confirmTail: async () => true, isCurrent: () => false, send: assert.fail,
});
assert.equal(goal.turnsUsed, 1);
assert.equal(stops.finishTick('s'), true);
stops.stop();
const notes = [];
const update = api.announcingGoalPatches(async (_id, decide) => ({ changed: true, metadata: decide({}) }),
  async (id, dir, metadata) => { notes.push([id, dir, metadata]); });
await update('s', () => ({ openchamber: { title: 'other' } }));
await update('s', () => ({ openchamber: { goal: null } }), { directory: '/dir' });
assert.deepEqual(notes, [['s', '/dir', { openchamber: { goal: null } }]]);
console.log('Goal pause, reserved turn rollback, superseded stop and goal-only notification passed.');
