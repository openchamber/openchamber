import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const api = await import(pathToFileURL(file).href);
  const dir = await mkdtemp(join(tmpdir(), 'options-'));
  const persistPath = api.guestPluginOptionsPersistPath(dir);
  const guest = { id: 'notes', storageId: 'install-1', opencodePlugin: { entry: 'plugin', options: [
    { id: 'name', type: 'string', default: 'Example' }, { id: 'limit', type: 'number', min: 2, max: 10 },
    { id: 'enabled', type: 'boolean' }, { id: 'mode', type: 'select', choices: [{ value: 'public' }] },
    { id: 'private', type: 'string', secret: true }, { id: 'extra', type: 'string', secret: true },
  ] } };
  const versions = new Set();
  const vault = {
    available: true,
    async set({ fieldId, version }) {
      if (fieldId === 'extra') throw new Error('test storage failure');
      versions.add(version);
    },
    async delete({ version }) { versions.delete(version); },
  };
  const update = options => api.updateGuestPluginOptions({ guest, persistPath, vault, update: { options }, includeStorage: true });
  try {
    const invalid = [];
    for (const options of [{ limit: 1 }, { limit: 11 }, { name: '{env:TEST}' }, { enabled: 1 }, { mode: 'other' }, { undeclared: 3 }]) {
      const result = await update(options);
      assert.equal(result.ok, false);
      invalid.push(result);
    }
    const secret = randomUUID();
    const initial = await update({ private: secret, enabled: true, mode: 'public' });
    assert.equal(initial.ok, true);
    assert.deepEqual(initial.projected.secretsSet, ['private']);
    assert.equal((await stat(persistPath)).mode & 0o777, 0o600);
    assert(!(await readFile(persistPath, 'utf8')).includes(secret));
    const before = await api.readGuestPluginSecretOptions(guest, dir, persistPath, vault);
    const failed = await update({ private: randomUUID(), extra: randomUUID() });
    assert.equal(failed.error, 'vault-unavailable');
    assert.deepEqual(await api.readGuestPluginSecretOptions(guest, dir, persistPath, vault), before);
    assert.deepEqual([...versions], [before.binding.fields.private]);
    const other = await api.readGuestPluginOptions({ ...guest, storageId: 'install-2' }, persistPath, vault, true);
    assert.deepEqual(other.secretsSet, []);
    const events = [];
    const access = api.createGuestPluginOptionsAccess(persistPath, async () => {
      events.push('refresh');
      return { updated: true };
    }, id => events.push(id), { vault });
    const changed = await access.set(guest, { unset: ['private'], options: { limit: 4 } });
    assert.equal(versions.size, 0);
    assert.deepEqual(events, ['refresh', guest.id]);
    await api.forgetGuestPluginOptions(guest.id, persistPath, vault);
    assert.deepEqual(await api.readGuestPluginOptionsStore(persistPath), { guests: {}, secrets: {}, pendingSecretDeletions: [] });
    return { initial, invalid, other, failed, changed, events };
  } finally { await rm(dir, { force: true, recursive: true }); }
}
assert.deepEqual(await exercise(require.resolve('@openchamber/web/server/lib/guests/opencode-plugin-options.js')),
  await exercise(resolve(reference, 'lib/guests/opencode-plugin-options.js')));
console.log('Guest plugin option validation, private versions, staged rollback, installation identity and refresh match');
