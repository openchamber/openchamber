import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/dispatch-results/${name}.js`)));
  const { createStatusDelivery, currentWait, firstEstimate } = await load('status-delivery');
  const { buildDispatchResultMessage } = await load('message');
  const events = [];
  let time = 20;
  let permissions = [];
  let ownerId = 'parent';
  const work = { jobs: [], running: [], waitsOnAnswer: false, items: [] };
  const delivery = createStatusDelivery({
    now: () => time, waitCheckMs: 200, waitGraceMs: 10, settleRecheckMs: 5, nothingRunsSince: new Map(),
    readInbox: async () => [], readShell: async () => 'gone', readOwnWork: async () => work,
    persist: async ids => events.push(['save', ids]), createMessageId: () => 'msg_abcdefgh',
    buildMessage: buildDispatchResultMessage, postToChild: async (id, message) => events.push([id, message]),
    readChild: async () => ({ permissions, ownerId }),
    writePermissions: async (_, rules) => { permissions = rules; ownerId = 'new'; events.push(rules); },
    isCurrent: () => true,
  });
  const make = () => ({ id: 'one', sessionId: 's', parentSessionId: 'parent', dispatchedAt: 1, afterIdleId: 'base' });
  const entry = make();
  const child = { title: 'Child', active: new Set(), records: [], newestIdleId: 'end', report: null };
  const turns = [{ idleId: 'end', outcome: { state: 'completed', text: 'reply', errorMessage: '' } }];
  const item = { kind: 'shell', id: 'job', label: 'build', directory: '/test', file: 'private' };
  child.report = { state: 'waiting', summary: 'waiting', at: 5, minutes: 3, waitingFor: 'build', waitingOn: [item] };
  await delivery.watchOpenTurn(entry, child);
  assert.equal(currentWait(entry), entry.episode);
  assert.equal(firstEstimate(entry.episode), 3);
  await delivery.watchOpenTurn(entry, child);
  assert.equal(events.length, 1);
  assert.equal(await delivery.decide(entry, child, turns), 'minted');
  assert.equal(entry.waiting.on[0], item);
  assert.equal(entry.outgoing.metadata.wait.on[0].file, undefined);
  assert.equal(entry.silent, true);
  entry.afterIdleId = 'end';
  assert.deepEqual(await delivery.decide(entry, child, []), { hold: 10, newTurn: false });
  time += 11;
  assert.deepEqual(await delivery.decide(entry, child, []), { hold: 200, newTurn: false });
  assert.equal(entry.waiting.on[0].ended, true);
  const noStatus = make();
  child.report = null;
  assert.deepEqual(await delivery.decide(noStatus, child, turns), { hold: 200, newTurn: true });
  assert.equal(await delivery.decide(noStatus, child, turns), 'legacy');
  assert.ok(noStatus.unreported);
  const upgrade = make();
  await delivery.upgradeChild(upgrade);
  assert.deepEqual(permissions, []);
  const saved = { ...make(), checkIn: { reason: 'overdue', waitAt: 1 }, waiting: { at: 2 } };
  await delivery.sendSavedCheckIn(saved, child);
  assert.equal(saved.waiting.at, 1);
  const reports = [];
  for (const state of ['failed', 'waiting', 'done', 'needs-decision']) {
    for (const afterIdleId of [undefined, 'base', 'end', 'earlier']) {
      child.report = { state, afterIdleId, at: 8, summary: 'summary', question: 'question' };
      const current = make();
      reports.push([await delivery.decide(current, child, turns), current]);
    }
  }
  const final = make();
  child.report = { state: 'done', summary: 'archived', at: 9 };
  assert.equal(await delivery.mintArchived(final, child, turns), 'minted');
  return { reports, final, entry, saved, noStatus, events, upgrade };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Report placement, grace periods, held replies, archive, takeover and saved check-ins match');
