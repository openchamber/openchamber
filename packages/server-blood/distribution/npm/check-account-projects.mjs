import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createProjectScopeBindings } = await load('projects');
const { createSkillCatalogsAdapter } = await load('skill-catalogs');
const { jsonItem } = await load('support');
const dataDir = await fs.mkdtemp(path.join(tmpdir(), 'sync-projects-'));
try {
  const first = `path_${Buffer.from('/checkout/a').toString('base64url')}`;
  const other = `path_${Buffer.from('/checkout/b').toString('base64url')}`;
  let projects = [first, other];
  const runtime = { projectIds: () => projects, storageIdOf: () => 'scope' };
  const bindings = createProjectScopeBindings(runtime, dataDir, 'drafts');
  assert.equal((await bindings.list()).size, 0);
  projects = [first];
  assert.equal((await bindings.list()).get('scope').directory, '/checkout/a');
  projects = [other];
  assert.equal((await createProjectScopeBindings(runtime, dataDir, 'drafts').list()).size, 0);
  assert.equal(await bindings.hasCheckout('/checkout/a'), true);
  assert.equal(await bindings.boundDirectory('scope'), '/checkout/a');
  const portable = { id: 'public', label: 'catalog', source: 'local/repo' };
  const local = { id: 'private', label: 'other', source: '/private' };
  let settings = { skillCatalogs: [{ ...portable, gitIdentityId: 'private' }, local] };
  const adapter = createSkillCatalogsAdapter({ dataDir, settingsRuntime: {
    async readAuthoritativeSkillCatalogs() { return settings.skillCatalogs; },
    async updateSettingsFromDisk(update) { settings = await update(settings); },
  } });
  assert.equal((await adapter.list()).items.length, 1);
  const { item, revision } = await adapter.read('public');
  assert.deepEqual(item, jsonItem(portable));
  const op = { type: 'put', key: 'public', scope: 'global', expectedRevision: revision, item: jsonItem({ ...portable, label: 'new' }) };
  const updates = await adapter.apply([op, op, { ...op, type: 'delete', key: 'private' }, { ...op, key: 'wrong' }]);
  assert.deepEqual(updates.map(item => item.result), ['applied', 'changed', 'deferred', 'rejected']);
  assert.equal(settings.skillCatalogs[0].gitIdentityId, 'private');
  assert.equal(settings.skillCatalogs[0].label, 'new');
  console.log(JSON.stringify(updates));
} finally {
  await fs.rm(dataDir, { recursive: true, force: true });
}
