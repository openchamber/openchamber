import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createSecretsAdapter } = await load('secrets');
const { jsonItem } = await load('support');
const profile = { id: 'one', name: 'Profile', userName: 'Name', userEmail: 'a@example.test', account: null, transport: 'system' };
const paths = [];
const adapter = createSecretsAdapter({
  homeDir: '/local/home', dataDir: '/local/data',
  projectIdentityRuntime: { identityIds: () => ['known'], projectIdsWithIdentity: id => id === 'known' ? ['p'] : [] },
  environmentStore: {
    readSyncEntries: () => ({ user: { variables: { X: 'a' }, secrets: { X: 'b' } },
      projects: { absent: { variables: { Y: 'skip' } }, known: { variables: { Z: 'ok' } } } }),
  },
  identities: {
    getProfiles: () => [{ ...profile, signingKey: '/local/home/fixture' }, { ...profile, id: 'two', signingKey: '/other/fixture' }],
    importProfile(id, change) {
      const { result, next } = change(null);
      if (next) paths.push(next.signingKey);
      return result;
    },
  },
  sourceControl: { async listExtensionTokens() { throw new Error('offline'); } },
  config: { listSecrets: () => ({ complete: true, entries: [] }) },
});
const listing = await adapter.list();
assert.equal(listing.scopes.find(row => row.id === 'extension').complete, false);
assert.equal(listing.scopes.find(row => row.id === 'git-identity').complete, false);
const read = async key => JSON.parse(Buffer.from((await adapter.read(key)).item.body).toString());
assert.deepEqual(await read('env/user/X'), { variable: 'a', secret: 'b' });
assert.deepEqual(await read('env/project/known/Z'), { variable: 'ok' });
assert.equal((await read('git-identity/one')).signingKey, '~/fixture');
assert.deepEqual(adapter.machineBound(), ['git-identity/two']);
const ops = ['~/fixture', '~/../other', '/root/file', 'C:\\absolute'].map(signingKey => ({
  key: 'git-identity/one', scope: 'git-identity', type: 'put', expectedRevision: null, item: jsonItem({ ...profile, signingKey }),
}));
const results = await adapter.apply([...ops, { type: 'delete', key: 'env/project/absent/Y' }, { type: 'delete', key: 'env/user/X/extra' }]);
assert.deepEqual(results.map(row => row.result), ['applied', 'rejected', 'rejected', 'rejected', 'deferred', 'rejected']);
assert.deepEqual(paths, ['/local/home/fixture']);
console.log(JSON.stringify({ paths, scopes: listing.scopes, items: listing.items.map(row => row.key), results: results.map(row => row.result) }));
