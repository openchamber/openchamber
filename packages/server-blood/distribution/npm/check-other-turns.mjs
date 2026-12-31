import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/dispatch-results/${name}.js`)));
  const turns = await load('turns');
  const { followedMessage } = await load('followed-message');
  const idle = (id, created) => ({ id, type: 'idle', outcome: 'succeeded', time: { created } });
  const answer = { id: 'a', type: 'assistant', time: { created: 4 }, content: [{ type: 'text', text: ' hello ' }] };
  const user = { id: 'u', type: 'user', time: { created: 3 } };
  const rows = [idle('last', 7), { id: 'c', type: 'compaction' }, idle('end', 6),
    { ...answer, id: 'err', error: { message: ' failed ' }, content: [] }, answer, user, idle('base', 1)];
  assert.equal(turns.realIdleId(rows, 'last'), 'end');
  assert.equal(turns.latestIdleId(rows, 'end'), 'last');
  const outcome = turns.readDispatchOutcome(rows, 8, 'base', { withText: true });
  assert.equal(outcome.text, 'hello');
  assert.equal(outcome.errorMessage, 'failed');
  assert.equal(turns.readDispatchOutcome(rows, 8), null);
  assert.equal(turns.readDispatchOutcome([{ type: 'idle' }, ...rows], 0), null);
  const page = { data: rows.slice(0, 3), cursor: { next: 'older' } };
  const loaded = await turns.withOlderRecords(page, 3, ['base'], async cursor => {
    assert.equal(cursor, 'older');
    return { data: rows.slice(3) };
  });
  assert.deepEqual(loaded, rows);
  assert.equal(await turns.withOlderRecords(page, 3, ['end'], assert.fail), page.data);
  const outgoing = { metadata: {} };
  assert.equal(followedMessage({ outgoing, targetIdleId: 'end', completedAssignment: true, remoteOwner: {} }, 'title', rows), outgoing);
  const variations = [];
  for (const cursor of [undefined, null, 'end', 'base', 'absent']) {
    for (const sample of [rows, rows.slice(2), [answer, user], [idle('last', 8), user, ...rows.slice(2)]]) {
      variations.push([turns.hasUnendedTurn(sample), turns.turnsAfter(sample, { dispatchedAt: 2, afterIdleId: cursor }),
        turns.readDispatchOutcome(sample, 2, cursor), turns.turnEndedBy(sample, 'last'), turns.cutOffTurn(sample, 'interrupted')]);
    }
  }
  return { variations, outcome, outgoing };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Dispatch cursors, compactions, interrupted replies, pagination and outgoing object identity match');
