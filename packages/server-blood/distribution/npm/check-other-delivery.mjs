import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/scheduled-tasks/${name}.js`)));
  const check = await load('run-check');
  const { createOnceDelivery, retryNote } = await load('once-delivery');
  const execute = check.createRunCheckCommand({ spawn, shell: '/bin/sh', buildEnv: async () => ({}) });
  const session = check.createNewSessionCheck(execute);
  let task = { id: 'one', enabled: true, schedule: { kind: 'once', date: '2026-03-08', time: '07:00', timezone: 'UTC' },
    execution: { check: 'printf "output\\n"', checkOnChange: true }, state: {} };
  assert.equal(await session.run(task, tmpdir()), 'output');
  task.state = session.statePatch('sent');
  const digest = task.state.lastCheckDigest;
  await assert.rejects(session.run(task, tmpdir()), check.TaskCheckSkipped);
  assert.ok(!Object.hasOwn(session.statePatch('skipped', 'same'), 'lastCheckDigest'));
  const classified = [
    { exitCode: 0, stdout: 'x'.repeat(7999) + '😀' }, { exitCode: 1, stderr: 'a\nb\nc\nd\ne\nf' },
    { exitCode: 2, error: ' abort ' }, { stdout: 'a'.repeat(499) + '😀' }, { exitCode: 0 },
  ].map(check.classifyCheckResult);
  const context = check.withCheckContext('prompt', '```test````');
  const calls = [];
  let fire;
  let reads = 0;
  const once = createOnceDelivery({
    maxAttempts: 2, dueMsOf: () => 10, delayMs: () => 0, taskOf: () => task,
    arm: (project, id, ms, cb) => { calls.push(['arm', ms]); fire = cb; },
    run: (...args) => calls.push(args), emitQueued: () => calls.push('queued'),
    remember: (_, row) => calls.push(row.state.lastStatus), warn: assert.fail,
    store: {
      listScheduledTasks: async () => [task],
      async updateScheduledTaskStateIf(_, id, guard, patch) {
        assert.ok(guard(task));
        assert.equal(guard({ ...task, enabled: false }), false);
        task = { ...task, state: { ...task.state, ...patch } };
        return { task, updated: true };
      },
      async upsertScheduledTask(_, next, { guard }) {
        guard(++reads === 1 ? { ...task, name: 'changed' } : task);
        task = next;
        return { task };
      },
    },
  });
  const fail = async claim => {
    task = { ...task, state: { ...task.state, ...claim } };
    return { ok: false, task, error: 'Not ready...  ' };
  };
  await once.attempt('project', task, 10, fail, async () => null);
  assert.equal(once.pendingFor(task), 10);
  assert.equal(task.state.lastError, retryNote('Not ready...  '));
  fire();
  await once.attempt('project', task, 10, fail, async () => null);
  assert.equal(reads, 2);
  assert.equal(task.enabled, false);
  assert.equal(task.state.lastStatus, 'failed');
  return { calls, digest, classified, context, task };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Real command checks, digest retention, retry leases and concurrent task edits match');
