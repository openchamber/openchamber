import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/openchamber-sessions/${name}.js`)));
const { createArchiveStore } = await load('archive-store');
const dataDir = await mkdtemp(resolve(tmpdir(), 'archives-'));
try {
  const store = createArchiveStore({ dataDir });
  await writeFile(store.filePath, '{" a ":1,"b":null,"c":3,"bad":-1," ":9}');
  assert.deepEqual(await store.getAll(), { a: 1, b: null, c: 3 });
  await Promise.all([store.forget([' a ', 'a', 1]), store.forget(['c'])]);
  assert.deepEqual(JSON.parse(await readFile(store.filePath, 'utf8')), { b: null });
  assert.equal(await store.entry('b'), null);
} finally { await rm(dataDir, { recursive: true, force: true }); }

const { restoreAfterSend } = await load('archived-subsessions');
const restored = [];
const session = {
  get: async () => ({ id: 'root' }),
  list: async ({ cursor }) => ({
    data: (cursor ? [['b', 'a'], ['root', 'b']] : [['a', 'root'], ['c', 'root']])
      .map(([id, parentID]) => ({ id, parentID, time: { archived: 1 } })),
    cursor: { next: 'same' },
  }),
};
const archive = { archivedAt: async () => 1, unarchive: async ids => { restored.push(ids); return { failedIds: [] }; } };
await restoreAfterSend({ session }, archive, 'root', null);
assert.deepEqual(restored, [['root'], ['a', 'c', 'b']]);
let stamp = 1;
await restoreAfterSend({ session }, { ...archive, archivedAt: async () => stamp++ }, 'root', null);
assert.equal(restored.length, 2);

const { createTurnDurationRecorder } = await load('turn-duration');
const writes = [];
const recorder = createTurnDurationRecorder({
  isChildSession: id => id === 'child',
  persistSessionMetadataPatch: async (...args) => writes.push(args),
});
const send = (type, created, status, sessionID = 's') =>
  recorder.processPayload({ type, created, properties: { sessionID, status: { type: status } } }, '/repo');
send('session.status', 4, 'busy');
send('session.status', 8, 'retry');
send('session.error', 11);
send('session.status', 12, 'busy');
send('server.connected', 13);
send('session.idle', 14);
send('session.status', 15, 'busy', 'child');
send('session.idle', 16, undefined, 'child');
assert.deepEqual(writes, [['s', { openchamber: { turn: { endedAt: 11, durationMs: 7 } } }, { directory: '/repo' }]]);

const { createRegisteredProjectLookup } = await load('project-paths');
const lookup = createRegisteredProjectLookup({
  resolveWorktreeTopLevel: async () => ({ prefix: 'a/b/' }),
  resolvePrimaryWorktreeRoot: async () => ({ root: '/main/' }),
});
assert.equal(await lookup('/copies/w/a/b', ['/copies', '/main/a/', '/main', '/main/aa'].map(path => ({ path }))), '/main/a/');
const { dispatchExistingPrompt } = await load('existing-prompt');
const calls = [];
const input = { sessionID: 's', client: { message: { list: async () => {
  calls.push('list');
  return { data: [{ type: 'assistant', id: ' a ', time: { completed: 8, created: 3 } },
    { type: 'assistant', id: 'b', time: { created: 9 } }, { type: 'idle', id: 'i' }] };
} } } };
const baseline = await dispatchExistingPrompt(async row => row === input, id => calls.push(id), input);
assert.deepEqual(calls, ['list', 'list', 's']);
assert.deepEqual(baseline, { dispatch: true, baselineAssistantMessageId: 'a', baselineIdleRecordId: 'i' });

const { fetchSelectionInputs } = await load('selection-inputs');
const selection = await fetchSelectionInputs({
  readSettingsFromDiskMigrated: async () => ({}),
  client: {
    plugin: { list: async () => ({ data: [{}] }) },
    model: { list: async () => { throw { _tag: 'ServiceUnavailableError', service: 'plugin', message: 'loading' }; } },
    agent: { list: async () => { throw new Error('offline'); } },
    config: { get: async () => [{ info: { default_agent: ' A ', model: 'p/m' } }, { info: { default_agent: 'B' } }] },
  },
});
assert.equal(selection.config.defaultAgent, 'B');
assert.equal(selection.notReadyReason, 'loading');
assert.equal(selection.agents, null);
const route = await load('session-metadata-route');
await assert.rejects(route.compareAndSetSessionMetadata('s', { patch: {}, expected: [] }), { statusCode: 400 });
const written = await route.setSessionMetadata(' s ', { patch: { a: 1 }, directory: ' /repo ' }, async (...args) => args);
assert.deepEqual(written.metadata, ['s', { a: 1 }, '/repo']);
console.log(createHash('sha256').update(JSON.stringify([writes, restored, selection, baseline, written])).digest('hex'));
