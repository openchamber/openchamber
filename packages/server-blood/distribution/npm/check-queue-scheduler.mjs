import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
const base = path.resolve(process.argv[2], 'lib');
const load = name => import(path.join(base, `scheduled-tasks/${name}.js`));
const { createScheduledTasksRuntime, formatScheduledSessionTitle, parseScheduledCommandPrompt } = await load('runtime');
const { createRunCheckCommand } = await load('run-check');
const { createProjectConfigRuntime } = await import(path.join(base, 'projects/project-config.js'));
const control = process.argv.includes('--control') ? await import(path.join(base, 'openchamber-control/schedule-input.js')) : null;
const root = await fs.mkdtemp(path.join(tmpdir(), 'queue-scheduler-'));
const log = [formatScheduledSessionTitle({ name: 'nightly', schedule: { timezone: 'UTC' } }, 12345678)];
for (const value of [' /build  one\n two', '/foo\r\n x', '  ', '/', undefined]) log.push(parseScheduledCommandPrompt(value));
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://localhost').pathname;
  let content = '';
  for await (const chunk of req) content += chunk;
  const body = content && JSON.parse(content);
  log.push([pathname, body?.text, body?.model, body?.metadata]);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ location: { directory: root }, data: pathname === '/api/session' ? { id: 'ses_run' } : {} }));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const origin = `http://127.0.0.1:${server.address().port}`;
const store = () => createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: path.join(root, 'projects'), createTaskID: () => 'task' });
const create = () => createScheduledTasksRuntime({
  projectConfigRuntime: store(), listProjects: async () => [{ id: 'p', path: root }],
  buildOpenCodeUrl: route => origin + route, getOpenCodeAuthHeaders: () => ({}), readSessionMetadata: async () => null,
  readProcessInstance: async () => 'owner', emitTaskRunEvent: event => log.push(event.status),
  runCheckCommand: createRunCheckCommand({ spawn, shell: '/bin/sh', buildEnv: async () => ({}) }),
  sessionKnowledgeRuntime: { sync: async () => { log.push('knowledge'); return false; } }, logger: { warn: console.warn, info: () => {} },
});
try {
  for (const repeat of control ? [undefined, true, false] : [true, false]) {
    const config = store();
    const input = control ? control.buildScheduledTask({ name: 'nightly', once: '2037-01-08', time: '07:00', timezone: 'UTC',
      prompt: 'run', check: 'printf output', model: 'p/m', ...repeat !== undefined && { checkOnChange: repeat } }) : { name: 'nightly', enabled: true, schedule: { kind: 'once', date: '2037-01-08', time: '07:00', timezone: 'UTC' },
      execution: { prompt: 'run', check: 'printf output', checkOnChange: repeat, providerID: 'p', modelID: 'm' } };
    const { task } = await config.upsertScheduledTask('p', input, { origin: 'user' });
    for (const expected of ['sent', repeat !== false ? 'skipped' : 'sent']) {
      const [persisted] = await store().listScheduledTasks('p');
      assert.equal(persisted.execution.checkOnChange, repeat === false ? undefined : true);
      const runtime = create();
      try {
        await runtime.start();
        assert.equal(runtime.getStatus().enabledScheduledTasksCount, 1);
        const result = runtime.runNow('p', task.id);
        assert.equal(runtime.getStatus().runningScheduledTasksCount, 1);
        assert.equal((await runtime.runNow('p', task.id)).running, true);
        const outcome = await result;
        assert.equal(outcome.status, expected, outcome.error);
        assert.equal(runtime.getStatus().runningScheduledTasksCount, 0);
        assert.equal((await store().listScheduledTasks('p'))[0].state.lastStatus, expected);
        log.push(outcome.status);
      } finally { runtime.stop(); }
    }
    await config.deleteScheduledTask('p', task.id);
  }
  assert.equal(log.filter(entry => entry?.[0] === '/api/session/ses_run/prompt').length, control ? 4 : 3);
  console.log(JSON.stringify(log));
} finally {
  server.close();
  server.closeAllConnections();
  await fs.rm(root, { force: true, recursive: true });
}
