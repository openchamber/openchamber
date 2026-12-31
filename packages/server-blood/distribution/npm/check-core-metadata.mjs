import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/openchamber-sessions/${name}.js`)));
const api = await load('session-metadata-store');
const links = await load('session-linked-issues');
const client = await load('opencode-client');
const owner = { storageId: 'store', sessionId: 'session' };
const entry = { id: 'guest', kind: 'guest', url: 'https://example.invalid/x', identifier: 'one', title: 'First', linkedAt: 1 };
const input = { operation: 'link', extension: { id: 'ext', storageId: 'store' }, entry };
assert.equal(links.parseExtensionLinkOperation(input).success, true);
const original = links.buildExtensionLinksPatch({}, input, owner);
const added = original.openchamber.linked_issues[0];
assert.equal(added.extensionLinkOwner, owner);
assert.equal(added.id, 'guest:ext:one');
assert.equal(links.preserveUnchangedLinkOwners(original, original).openchamber.linked_issues[0], added);
assert.equal(links.preserveUnchangedLinkOwners({}, original).openchamber.linked_issues[0].extensionLinkOwner, undefined);
assert.equal(links.parseLinkOperation({ entries: [added], linked: true }).entries[0].extensionLinkOwner, undefined);
const refresh = { ...input, entry: { ...entry, providerId: 'node:aabbccddeeff:ext', title: 'Second', linkedAt: 9 } };
const updated = links.buildExtensionLinksPatch(original, refresh, owner);
assert.equal(updated.openchamber.linked_issues[0].id, 'guest:node:aabbccddeeff:ext:one');
assert.equal(updated.openchamber.linked_issues[0].linkedAt, 1);
const unlink = { operation: 'unlink', url: entry.url };
assert.equal(links.buildExtensionLinksPatch(updated, unlink, { ...owner, storageId: 'other' }), null);
assert.deepEqual(links.buildExtensionLinksPatch(updated, unlink, owner), { openchamber: { linked_issues: [] } });
const issue = { id: 'first', kind: 'issue', number: 2, url: 'https://example.invalid/Repo/2/' };
const replacement = { ...issue, id: 'second', url: 'https://example.invalid/repo/2' };
const patch = links.buildLinkedIssuesPatch({}, [issue, replacement], true);
assert.deepEqual(patch.openchamber.linked_issues, [replacement]);
assert.equal(links.buildLinkedIssuesPatch(patch, [replacement], true), null);
const dir = await mkdtemp(resolve(tmpdir(), 'metadata-check-'));
const server = createServer((req, res) => {
  res.setHeader('content-type', 'application/json');
  if (req.url.includes('blocked')) {
    res.statusCode = 403;
    res.end(JSON.stringify({ code: 'opencode_trust_required', directory: '/denied' }));
  } else res.end(JSON.stringify({ data: { id: 's', metadata: { directory: req.headers['x-opencode-directory'] } } }));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const sdk = api.createOpenCodeSessionMetadata({
    buildOpenCodeUrl: route => `http://127.0.0.1:${server.address().port}${route}`, getOpenCodeAuthHeaders: () => ({}),
  });
  assert.deepEqual(await sdk.read('s', { directory: '/example a' }), { directory: '%2Fexample%20a' });
  await assert.rejects(client.assertOpenCodeDirectoryTrusted('/denied', () => false), { statusCode: 403, code: 'opencode_trust_required' });
  await assert.rejects(sdk.read('blocked'), /not trusted/);
  const records = new Map();
  const writes = [];
  const store = api.createSessionMetadataStore({
    dataDir: dir,
    openCode: {
      read: async id => records.get(id) ?? null,
      async write(id, row) { writes.push(id); records.set(id, row); },
    },
    prepareTakeover: async id => {
      assert.equal(records.has(id), false);
      return async () => { assert.equal(records.has(id), true); };
    },
  });
  const initial = { a: { x: 1, y: 'old' }, items: ['old'] };
  await writeFile(store.legacyPath, JSON.stringify({ ' s ': initial, ignored: 1 }));
  assert.deepEqual(await store.listUnmigrated(), { s: initial });
  await assert.rejects(store.get('s', { signal: AbortSignal.abort() }), { name: 'AbortError' });
  const [first, second] = await Promise.all([
    store.setSessionMetadata('s', { a: { x: null, y: 'new' }, items: [2] }),
    store.updateSessionMetadata('s', row => ({ fromFirst: row.a.y })),
  ]);
  assert.deepEqual(first, { a: { y: 'new' }, items: [2] });
  assert.equal(second.metadata.fromFirst, 'new');
  assert.deepEqual(await store.listUnmigrated(), {});
  assert.deepEqual(JSON.parse(await readFile(`${store.legacyPath}.migrated`, 'utf8'))[' s '], initial);
  const conflict = await api.compareAndSetMetadata(first, { rejected: true }, decide => store.updateSessionMetadata('s', decide));
  assert.equal(conflict.conflict, true);
  assert.deepEqual(writes, ['s', 's']);
  await assert.rejects(store.setSessionMetadata('missing', {}), api.isSessionNotFound);
} finally {
  server.close();
  server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
}
console.log('Guest link ownership, SDK directory trust, legacy migration, concurrent updates and stale CAS passed.');
