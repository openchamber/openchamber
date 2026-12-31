import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
const base = path.resolve(process.argv[2], 'lib');
const load = name => import(path.join(base, `scheduled-tasks/${name}.js`));
const { createExistingSessionTasks } = await load('existing-session');
const { createSessionRunWait } = await load('session-run-wait');
const { createRunCheckCommand } = await load('run-check');
const { resolveSessionDefaults, resolveRunSelection, createReadSessionDefaults, assertAgentAvailable } = await load('session-defaults');
const { createProjectConfigRuntime } = await import(path.join(base, 'projects/project-config.js'));
const root = await fs.mkdtemp(path.join(tmpdir(), 'queue-existing-'));
const log = [];
try {
  const settings = { defaultModel: 'p/model', defaultAgent: 'dev', defaultVariant: 'fast' };
  const catalog = [{ providerID: 'p', id: 'model', enabled: true, variants: [{ id: 'fast' }] }];
  const read = createReadSessionDefaults({ readSettings: async () => settings, sanitizeProjects: () => [], chatsScopeID: 'chat' });
  assert.deepEqual(await read('p', catalog), { providerID: 'p', modelID: 'model', variant: 'fast', agent: 'dev' });
  log.push(resolveSessionDefaults({ settings, project: { defaultModel: 'p/unknown' }, catalog }));
  log.push(await resolveRunSelection({ useDefaults: true }, { model: { list: async () => ({ data: catalog }) } }, rows => read('p', rows), console));
  await assertAgentAvailable({ agent: { list: async () => ({ data: [{ id: 'dev' }] }) } }, 'dev');
  const wait = createSessionRunWait({ readWorktreeIdentity: async () => 'different', cleanupPause: assert.fail, readSessionMetadata: assert.fail });
  const controller = new AbortController();
  const args = { baseUrl: 'http://localhost', signal: controller.signal, record: { directoryIdentity: 'a' } };
  assert.equal(await wait(args), false);
  const reason = new Error('stop');
  controller.abort(reason);
  await assert.rejects(wait(args), e => e === reason);
  const config = () => createProjectConfigRuntime({ fsPromises: fs, path, projectsDirPath: root, createTaskID: () => 'task' });
  const session = { id: 'ses_test', location: { directory: root } };
  const dependencies = { createClient: () => ({ session: { get: async () => session } }), listProjects: async () => [{ id: 'p', path: root }],
    isTrustedDirectory: async dir => dir === root, runCheckCommand: createRunCheckCommand({ spawn, shell: '/bin/sh', buildEnv: async () => ({}) }),
    messageQueueRuntime: { enqueue: async (id, dir, item) => { assert.equal(dir, root); log.push([id, item]); }, cancelScheduledTask: async () => log.push('cancel') },
    emitTaskRunEvent: event => log.push(event.status) };
  const create = () => createExistingSessionTasks({ ...dependencies, projectConfigRuntime: config() });
  const existing = create();
  assert.equal((await existing.validateTarget('p', session.id)).session, session);
  await assert.rejects(existing.validateTarget('p', 'x'), { statusCode: 400 });
  await assert.rejects(existing.validateTarget('p', 'other'), { statusCode: 409 });
  const candidate = { directory: root, sessionId: session.id };
  assert.deepEqual(await existing.listEligibleTargets('p', [candidate, {}, { ...candidate, directory: '/elsewhere' }]), [candidate]);
  for (const repeat of [true, false]) {
    const store = config();
    const input = { name: 'nightly', enabled: true, targetSessionId: session.id, schedule: { kind: 'once', date: '2037-01-08', time: '07:00', timezone: 'UTC' },
      execution: { prompt: 'run', check: 'printf output', checkOnChange: repeat, providerID: 'p', modelID: 'model' } };
    const { task } = await store.upsertScheduledTask('p', input, { origin: 'user' });
    const sent = await existing.run('p', task, 'manual');
    assert.equal(sent.ok, true, sent.error);
    await existing.result({ projectId: 'p', taskId: task.id }, 'sent');
    const [saved] = await config().listScheduledTasks('p');
    assert.equal(saved.state.lastStatus, 'sent');
    const again = await create().run('p', saved, 'manual');
    if (repeat) assert.equal(again.status, 'skipped');
    else { assert.equal(again.ok, true); await existing.result({ projectId: 'p', taskId: task.id }, 'sent'); }
    assert.equal((await config().listScheduledTasks('p'))[0].state.lastStatus, repeat ? 'skipped' : 'sent');
    await store.deleteScheduledTask('p', task.id);
  }
  console.log(JSON.stringify(log));
} finally { await fs.rm(root, { recursive: true, force: true }); }
