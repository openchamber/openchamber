import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/scheduled-tasks/${name}.js`)));
  const dates = await load('next-run');
  const { createTaskTimers } = await load('task-timers');
  const { createRunNow } = await load('run-now');
  const { createFolderWait } = await load('folder-wait');
  const due = Date.parse('2026-03-08T07:00Z');
  const task = { id: 'a', enabled: true, schedule: { kind: 'once', date: '2026-03-08', time: '07:00', timezone: 'UTC' },
    state: { nextRunAt: due, waitingForFolder: due } };
  const values = [
    { kind: 'daily', times: ['04:30', '02:30', '02:30', 'bogus'] },
    { kind: 'weekly', time: '01:59', weekdays: [0] },
    { kind: 'cron', cron: '*/15 * * * *' },
    { kind: 'cron', cron: 'bad' },
    { kind: 'once', date: '2026-03-08', time: '03:00' },
    { kind: 'daily', time: '03:00', timezone: 'Not/AZone' },
  ].flatMap(schedule => [due - 600000, due - 5000, due].map(now =>
    dates.computeNextRunAt({ enabled: true, schedule: { timezone: 'America/New_York', ...schedule } }, now)));
  assert.equal(dates.unstartedRunAt(task, due + 4999), due);
  assert.equal(dates.unstartedRunAt(task, due + 5000), null);
  assert.equal(dates.imminentFutureRunAt(task, due - 5000), due);
  const fired = Promise.withResolvers();
  const timers = createTaskTimers(() => true, () => task, (...args) => fired.resolve(args));
  timers.armWait('p', 'a', 100, () => assert.fail('superseded wait'));
  task.state.nextRunAt = Date.now() - 1;
  timers.scheduleTask('p', 'a', task.state.nextRunAt);
  assert.equal(timers.isArmed('p', task), true);
  assert.equal((await fired.promise)[3], task);
  assert.equal(timers.has('p:a'), false);
  const runningTaskKeys = new Set(['p:a']);
  const queuedTaskKeys = new Set(['p:a']);
  const outcome = { ok: true };
  const mayStart = () => true;
  const run = createRunNow({ runningTaskKeys, queuedTaskKeys, runTask: async (...args) => {
    assert.deepEqual(args, ['p', 'a', 'manual', undefined, mayStart, undefined, true]);
    return outcome;
  } });
  assert.equal((await run('p', 'a')).running, true);
  runningTaskKeys.clear();
  assert.equal((await run('p', 'a')).queued, true);
  queuedTaskKeys.clear();
  assert.equal(await run('p', 'a', mayStart, true), outcome);
  const wait = createFolderWait({ folderOf: async () => '/offline', isUnreachable: async () => true,
    dueMsOf: () => due, store: { updateScheduledTaskStateIf: (_p, _id, belongs, patch) => {
      assert.equal(belongs(task), true);
      assert.equal(belongs({ ...task, enabled: false }), false);
      return patch;
    } } });
  assert.equal(await wait.offlineFolder('p'), '/offline');
  assert.equal(wait.pendingFor(task), due);
  return { values, patch: await wait.wait('p', task, due, { claimed: true }) };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('DST, cron, due boundaries, timer replacement, manual callbacks and offline waits match');
