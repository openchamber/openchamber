import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib/openchamber-control', `${name}.js`)));
const { scheduleProject, buildScheduledTask, patchScheduledTask } = await load('schedule-input');
const { OpenChamberControlError } = await load('error');
const input = { name: ' scan ', prompt: ' hello ', model: 'p/model/1', weekly: '3,0,3,6', time: '10:00', timezone: 'UTC', check: ' changed ' };
const task = { ...buildScheduledTask(input), id: 'a' };
assert.deepEqual(task.schedule, { kind: 'weekly', times: ['10:00'], weekdays: [0, 3, 6], timezone: 'UTC' });
assert.deepEqual(task.execution, { prompt: 'hello', providerID: 'p', modelID: 'model/1', check: 'changed', checkOnChange: true });
assert.equal(patchScheduledTask(task, { disabled: true }).schedule, task.schedule);
const patch = patchScheduledTask(task, { model: '', targetSessionId: 'target', check: '', once: '2030-01-01' });
assert.deepEqual(patch.execution, { prompt: 'hello', useDefaults: true });
assert.deepEqual(patch.schedule, { kind: 'once', date: '2030-01-01', time: '10:00', timezone: 'UTC' });
assert.equal(task.execution.modelID, 'model/1');
const target = { ...input, targetSessionId: 'x', model: undefined };
assert.equal(buildScheduledTask(target).execution.useDefaults, true);
assert.equal(buildScheduledTask({ ...target, agent: 'build' }).execution.useDefaults, false);
for (const options of [{ weekly: 'bad' }, { weekly: '7' }, { once: '2025' }, { goal: true, goalTokenBudget: 50 },
  { targetSessionId: 'x', runInWorktree: true }, { targetSessionId: 'x', permissionAutoAccept: true }]) {
  assert.throws(() => buildScheduledTask({ ...input, ...options }), e => e instanceof OpenChamberControlError && e.statusCode === 400);
}
assert.throws(() => patchScheduledTask({ ...task, loopFile: 'loop' }, {}), e => e instanceof OpenChamberControlError && e.statusCode === 409);
const answer = Promise.resolve('p');
const service = {
  projectOfTask(id) { assert.equal(this, service); assert.equal(id, 'a'); return answer; },
  resolveProjectID(selector) { return selector; },
};
assert.equal(scheduleProject(service, 'a', {}, 'other'), answer);
assert.deepEqual(scheduleProject(service, 'a', { projectId: ' p ' }, '/tmp'), { projectId: 'p', directory: undefined });
assert.deepEqual(scheduleProject(service, null, {}, ' home '), { directory: 'home', projectId: undefined });
console.log('control task creation, patch, selectors and ownership passed');
