import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { mock } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const timerJitterMs = 2000;
const [base, shared, origin] = process.argv.slice(2);
const root = shared ?? await fs.mkdtemp(path.join(tmpdir(), 'queue-shared-'));
const load = name => import(path.resolve(base, `lib/${name}.js`));
const { createProjectConfigRuntime } = await load('projects/project-config');
const { createScheduledTasksRuntime } = await load('scheduled-tasks/runtime');
const due = Date.UTC(2037, 0, 8, 7);
const mockedClockLead = shared ? due - Date.now() : 0;
const fsPromises = { ...fs, async stat(...args) {
  const file = await fs.stat(...args);
  return Object.assign(file, { mtimeMs: file.mtimeMs + mockedClockLead });
} };
const store = createProjectConfigRuntime({ fsPromises, path, projectsDirPath: path.join(root, 'projects'), createTaskID: () => 'task' });
if (shared) {
  const runtime = createScheduledTasksRuntime({
    projectConfigRuntime: store, listProjects: async () => [{ id: 'p', path: shared }],
    buildOpenCodeUrl: route => origin + route, getOpenCodeAuthHeaders: () => ({}), readSessionMetadata: async () => null,
    readProcessInstance: async pid => String(pid), logger: { warn: console.warn, info: () => {} },
  });
  try {
    process.send('ready');
    await once(process, 'message');
    mock.timers.enable({ apis: ['Date'], now: due - 1000 });
    await runtime.start();
    assert.equal(runtime.getStatus().enabledScheduledTasksCount, 1);
    process.send('armed');
    await once(process, 'message');
    mock.timers.tick(1000);
    await delay(1200 + timerJitterMs);
    const sent = async () => (await store.listScheduledTasks('p'))[0].state.lastStatus === 'sent';
    for (let i = 0; i < 200 && (runtime.getStatus().hasRunningScheduledTasks || !await sent()); i++) await delay(25);
    assert.equal(runtime.getStatus().hasRunningScheduledTasks, false);
  } finally { runtime.stop(); mock.timers.reset(); process.disconnect(); }
} else {
  const requests = [];
  const server = createServer((req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    requests.push(pathname);
    req.resume();
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ location: { directory: root }, data: pathname === '/api/session' ? { id: 'ses_run' } : {} }));
  });
  const children = [];
  try {
    await store.upsertScheduledTask('p', { name: 'daily', enabled: true, schedule: { kind: 'daily', times: ['07:00'], timezone: 'UTC' },
      execution: { prompt: 'run', providerID: 'p', modelID: 'm' } }, { origin: 'user' });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    for (let n = 0; n < 2; n++) children.push(fork(import.meta.filename, [base, root, `http://127.0.0.1:${server.address().port}`], { timeout: 60000 }));
    const exits = children.map(child => once(child, 'exit'));
    for (const phase of ['ready', 'armed']) {
      await Promise.all(children.map(async (child, i) => {
        const [value] = await Promise.race([once(child, 'message'), exits[i]]);
        assert.equal(value, phase);
      }));
      for (const child of children) child.send(phase);
    }
    for (const [code] of await Promise.all(exits)) assert.equal(code, 0);
    assert.deepEqual(requests, ['/api/session', '/api/session/ses_run/prompt']);
    const [task] = await store.listScheduledTasks('p');
    assert.equal(task.state.lastScheduledFor, due);
    assert.equal(task.state.lastStatus, 'sent');
    assert.equal(task.state.nextRunAt, due + 86400000);
    console.log(JSON.stringify([requests, task.state.lastScheduledFor, task.state.nextRunAt]));
  } finally {
    for (const child of children) if (child.exitCode === null) child.kill();
    server.close();
    server.closeAllConnections();
    await fs.rm(root, { force: true, recursive: true });
  }
}
