import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/${name}.js`);
const { createSyncStateStore, emptyNamespaceState } = await load('state-store');
const support = await load('adapters/support');
const { createAgentCommandAdapters } = await load('adapters/agents-commands');
const root = await fs.mkdtemp(path.join(tmpdir(), 'sync-files-'));
try {
  const store = createSyncStateStore(root, 'account:local');
  const ns = 'agents';
  const state = emptyNamespaceState();
  assert.equal(Object.getPrototypeOf(state.items), null);
  assert.equal(await store.readNamespace(ns), null);
  await store.writeNamespace(ns, state);
  assert.deepEqual(await store.readNamespace(ns), state);
  const journal = { round: 'r', phase: 'apply', keys: [], startedAt: 1 };
  await store.writeJournal(ns, journal);
  assert.deepEqual(await store.readJournal(ns), journal);
  await store.clearJournal(ns);
  assert.equal(await store.readJournal(ns), null);
  const bytes = Buffer.from('local');
  for (const hash of ['before', 'after']) await store.writeBase(ns, 'oid', hash, bytes);
  await store.pruneBases(ns, new Set(['oid']), new Map([['oid', 'after']]));
  assert.equal(await store.readBase(ns, 'oid', 'before'), null);
  assert.deepEqual(await store.readBase(ns, 'oid', 'after'), bytes);
  const input = JSON.parse('{"z":[{"y":0,"x":1}],"__proto__":"local","a":true}');
  Object.defineProperty(input, 'ignored', { enumerable: true, get: assert.fail });
  assert.equal(support.canonicalJsonText(input), '{"__proto__":"local","a":true,"z":[{"x":1,"y":0}]}');
  assert.equal(support.safeFileComponent('NUL.md'), false);
  const [agents, commands] = createAgentCommandAdapters({ openCodeConfigDir: root });
  const put = { type: 'put', key: 'global/first.md', scope: 'global', expectedRevision: null, item: support.fileItem(bytes, { executable: true }) };
  const [first, second] = await Promise.all([agents.apply([put]), agents.apply([put])]);
  assert.equal(first[0].result, 'applied');
  assert.equal(second[0].result, 'changed');
  const snapshot = await agents.read(put.key);
  assert.equal(snapshot.revision, first[0].revision);
  assert.deepEqual(snapshot.item.body, bytes);
  assert.equal((await agents.list()).items.length, 1);
  assert.equal((await commands.list()).items.length, 0);
  await agents.snapshot(store.backupDir(1));
  assert.deepEqual(await fs.readFile(path.join(store.backupDir(1), 'first.md')), bytes);
  const rejected = await agents.apply([{ ...put, key: 'global/../outside.md' }, { ...put, scope: 'local' }]);
  assert.deepEqual(rejected.map(item => item.result), ['rejected', 'rejected']);
  const remove = { type: 'delete', key: put.key, scope: put.scope, expectedRevision: snapshot.revision };
  await fs.mkdir(path.join(root, 'agent'));
  const alternate = path.join(root, 'agent/first.md');
  await fs.writeFile(alternate, 'other');
  assert.equal((await agents.apply([remove]))[0].result, 'deferred');
  await fs.unlink(alternate);
  await fs.symlink('../agents/first.md', alternate);
  assert.equal((await agents.list()).scopes[0].complete, false);
  await assert.rejects(agents.apply([remove]), /not a regular file/);
  await fs.unlink(alternate);
  assert.equal((await agents.apply([remove]))[0].result, 'applied');
  assert.equal((await agents.list()).items.length, 0);
  console.log(JSON.stringify({ root: path.basename(store.root), first, second, rejected }));
} finally {
  await fs.rm(root, { recursive: true, force: true });
}
