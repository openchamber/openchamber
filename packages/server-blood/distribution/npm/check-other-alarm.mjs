import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { ALARM, prepareAlarm, createAlarmCheck } = await import(pathToFileURL(resolve(root, 'lib/extension-waits/alarm.js')));
  const results = [ALARM];
  const now = 900000;
  const time = ms => ({ at: new Date(ms).toISOString() });
  for (const when of [time(now), time(now + 604800001), { all: [] }, { session: 'abc' }]) {
    assert.throws(() => prepareAlarm({ note: 'test', when }, now), { status: 400 });
  }
  const first = { sessionId: 'first', state: 'done', assignedAt: 12, lastReport: { summary: 'ready', at: 12 } };
  const second = { sessionId: 'second', state: 'failed', assignedAt: 9, lastReport: { summary: 'x'.repeat(2500), at: 8 } };
  const waiting = { sessionId: 'third', state: 'waiting', stateSince: 100, wait: { for: 'the answer', lastOutputAt: now - 1 } };
  let members = [first, second, waiting];
  let reads = 0;
  const sources = {
    async readTeam() { reads++; return { members }; },
    readSquads(owner, id) {
      assert.equal(owner, 'owner');
      if (id) assert.equal(id, 'pool_task');
      return { squads: [{ pool: { poolId: 'pool_task', tasks: [
        { key: 'one', state: 'done', summary: 'complete' },
        { key: 'two', state: 'running', attempt: { sessionId: 'worker', claimedAt: 1, updates: [] } },
      ] } }] };
    },
  };
  const check = createAlarmCheck(sources, () => now);
  for (const when of [
    { all: ['first', 'second', 'first'] }, { any: ['second', 'first'] }, { waitingMinutes: 3 },
    { silentMinutes: 2 }, { task: 'squad_task/one' }, { all: ['first', 'squad_task/one'] }, { squad: 'squad_task', afterMinutes: 1, endedBelow: 2 }, [time(now + 100), { session: 'third' }], time(now),
  ]) {
    const prepared = prepareAlarm({ note: 'line\n  two', when: JSON.stringify(when) }, now - 1, 'owner', sources);
    const row = { ...prepared, sessionID: 'owner', startedAt: now - 1, wake: null };
    await check(row);
    results.push(row);
  }
  assert.equal(reads, 1);
  assert.deepEqual(results[1].state, { '2000:first': 'first done:\nready' });
  assert.match(results[3].wake.summary, /has waited/);
  assert.match(results[4].wake.summary, /squad_task\/two/);
  assert.equal(results[8].nextCheckAt, now + 100);
  members = [{ ...second, lastReport: { ...second.lastReport, at: 10 } }];
  await createAlarmCheck(sources, () => now)(results[1]);
  assert.match(results[1].wake.summary, /^All 2 finished/);
  assert.ok(results[1].wake.summary.endsWith('…'));
  return results;
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Alarm time bounds, cached teams, stale reports, saved replies and squad conditions match');
