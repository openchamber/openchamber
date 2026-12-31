import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { resolve } from 'node:path';
const base = resolve(process.argv[2], 'lib/scheduled-tasks');
const { createScheduledTaskService } = await import(resolve(base, 'service.js'));
const { registerScheduledTaskRoutes, resolveControlStreamHeartbeatIntervalMs } = await import(resolve(base, 'routes.js'));
const log = [null, '0', 'NaN', '25001', '36000'].map(resolveControlStreamHeartbeatIntervalMs);
const task = { id: 'task', name: 'task', execution: { prompt: 'prompt' }, enabled: true, state: {} };
const data = { a: [task], b: [] };
const deps = {
  readSettingsFromDiskMigrated: async () => ({ projects: [{ id: 'a', path: '/first' }, { id: 'b', path: '/second' }] }),
  sanitizeProjects: projects => projects,
  readModelCatalog: async () => [{ providerID: 'p', modelID: 'm' }],
  projectConfigRuntime: { listScheduledTasks: async id => data[id], ownsScheduledTask: () => true,
    async upsertScheduledTask(id, input, options) {
      await options.guard(data[id][0]);
      data[id][0] = input;
      return { task: input, created: false };
    } },
  scheduledTasksRuntime: { syncProject: async id => data[id], runNow: async (_, key, guard, restore) => {
    if (guard) await guard();
    log.push([key, restore]);
    return { ok: true, task, sessionID: 'ses_test', persistError: ' test ' };
  } },
};
const service = createScheduledTaskService(deps);
assert.equal(await service.resolveProjectID({ directory: '/first' }), 'a');
await assert.rejects(service.resolveProjectID({ projectId: 'a', directory: '/first' }), { statusCode: 400 });
await assert.rejects(service.assertPeerAccess('a', 'task', undefined, async () => false), { statusCode: 403 });
if (process.argv[3] === 'ee5') {
  assert.equal(await service.projectOfTask('task'), 'a');
  data.b.push(task);
  await assert.rejects(service.projectOfTask('task'), { statusCode: 409 });
  data.b.pop();
  await assert.rejects(service.projectOfTask('unknown'), { statusCode: 404, code: 'task_not_found' });
}
await assert.rejects(service.upsert('a', { ...task, execution: { prompt: 'x', providerID: 'p', modelID: 'unknown' } }), { statusCode: 400 });
await assert.rejects(service.upsert('a', task, { basedOn: { ...task, name: 'different' } }), { statusCode: 409 });
assert.equal((await service.upsert('a', task, { basedOn: { ...task, state: { updatedAt: 123 } } })).task, task);
log.push(await service.counts(), await service.run('a', 'task', { recheck: async () => log.push('recheck') }));
const handlers = new Map();
const clients = new Set();
const stream = { setHeader() {}, flushHeaders() {} };
registerScheduledTaskRoutes(Object.fromEntries(['get', 'put', 'post', 'delete', 'patch'].map(method => [method, (route, fn) => handlers.set(method + (Array.isArray(route) ? route[0] : route), fn)])), {
  ...deps, getOpenChamberEventClients: () => clients, writeSseEvent: (res, event) => {
    assert.equal(res, stream);
    assert.equal(res.openchamberConnectionId, event.properties.connectionId);
    log.push(event.type);
  },
});
assert.equal(handlers.size, 10);
const req = Object.assign(new EventEmitter(), { headers: {}, query: { browser: '1' }, params: {}, get: () => undefined });
await handlers.get('get/api/openchamber/events')(req, stream);
assert(clients.has(stream) && stream.openchamberBrowserCapable);
req.emit('close');
assert(!clients.size);
const res = { status(code) { this.code = code; return this; }, json(value) { log.push([this.code, value]); } };
await handlers.get('post/api/projects/:projectId/scheduled-tasks/:taskId/run')({ params: { projectId: 'a', taskId: 'task' } }, res);
await handlers.get('get/api/projects/:projectId/scheduled-tasks')({ params: {} }, res);
assert.equal(res.code, 400);
console.log(JSON.stringify(log));
