import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = pathToFileURL(resolve(process.argv[2], 'lib/spaces') + '/');
const load = name => import(new URL(`${name}.js`, root));
const records = await load('space-records');
const requests = await load('journey-requests');
const { createSpaceSetup, keptOutputOf, setupCommandsSchema } = await load('space-setup');
const { SpaceError } = await load('errors');
const dataDir = mkdtempSync(join(tmpdir(), 'isolated-records-'));
const warnings = [];
const logger = { warn: message => warnings.push(message) };
const id = 'aabbcc112233';
try {
  assert.equal(requests.grantRequestSchema.options[2].shape.provider, records.providerIdSchema);
  assert.equal(requests.setupRequestSchema.shape.commands, setupCommandsSchema);
  const parsed = requests.createRequestSchema.parse({ name: ' Example ', projectDirectory: '/project', setupCommands: [' ', 'one', 'two'] });
  assert.deepEqual(parsed.network, { mode: 'allowlist', domains: [] });
  assert.deepEqual(parsed.setupCommands, ['one', 'two']);
  assert(!requests.creationGrantsSchema.safeParse([{ kind: 'domain', upstream: 'https://example.test' }]).success);
  const store = records.createSpaceRecords({ dataDir, logger });
  assert.equal(store.read(id).status, 'missing');
  store.write(id, { network: parsed.network });
  const path = join(dataDir, 'spaces', 'records', `${id}.json`);
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.equal(store.setTaskTitle(id, { by: 'user', title: 'chosen' }).applied, true);
  assert.equal(store.setTaskTitle(id, { by: 'agent', title: 'proposal' }).applied, false);
  const events = [];
  const calls = [];
  const done = Promise.withResolvers();
  const setup = createSpaceSetup({
    records: store, logger, now: () => new Date(0),
    announce(key) {
      events.push(setup.describe(key, store.read(key).record));
      if (!setup.isRunning(key)) done.resolve();
    },
    async exec(key, args, options) {
      calls.push({ key, args, options });
      return { code: calls.length === 1 ? 0 : 7, stdout: 'x\rready', stderr: '\x1b[31mred\x1b[0m\n' };
    },
  });
  const input = { projectPath: '/project', commands: ['one $ROOT_PROJECT_PATH', 'two ${ROOT_WORKTREE_PATH}', 'never'] };
  setup.start(id, input);
  assert.throws(() => setup.start(id, input), e => e instanceof SpaceError && e.code === 'space_setup_running');
  await done.promise;
  assert.equal(calls.length, 2);
  assert.equal(calls[1].args.at(-1), 'two /project');
  assert.equal(events.at(-1).state, 'failed');
  assert.equal(setup.outputOf(store.read(id).record), 'ready\nred');
  assert.equal(keptOutputOf('x\n'.repeat(250)).split('\n').length, 200);
  assert.equal(keptOutputOf('x'.repeat(36000)).length, 32768);
  const snapshot = store.list()[0].record;
  writeFileSync(path, JSON.stringify({ ...snapshot, grants: [null], setup: {}, taskTitle: {} }));
  const restored = store.read(id);
  assert.equal(restored.status, 'ok');
  assert.equal(restored.record.setup, null);
  assert.equal(restored.record.taskTitle, null);
  assert.deepEqual(restored.record.grants, []);
  writeFileSync(path, '{');
  assert.equal(store.update(id, { name: 'test' }).status, 'unreadable');
  store.remove(id);
  assert.deepEqual(store.list(), []);
  console.log(JSON.stringify({ warnings, calls, events, parsed }));
} finally {
  rmSync(dataDir, { recursive: true, force: true });
}
