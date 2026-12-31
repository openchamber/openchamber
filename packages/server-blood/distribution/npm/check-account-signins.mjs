import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync/adapters', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/adapters/${name}.js`);
const { createSignInsAdapter } = await load('sign-ins');
const { jsonItem } = await load('support');
const dataDir = await mkdtemp(path.join(tmpdir(), 'sync-signins-'));
try {
  const deviceId = 'l'.repeat(16);
  const devices = ['a'.repeat(16), 'b'.repeat(16)];
  let offline = true;
  const adapter = createSignInsAdapter({
    home: dataDir, dataDir, deviceId, incarnation: 'fixture',
    github: { listOAuthAccounts() { if (offline) throw new Error('offline'); return []; } },
    sourceControl: { async listOAuthAccounts() { return []; } },
  });
  const put = device => ({ type: 'put', scope: 'other-devices', key: `github/test/${device}`, expectedRevision: null,
    item: jsonItem({ provider: 'github', account: 'test', label: 'Test', instance: null }) });
  const results = await adapter.apply([...devices, deviceId, 'short'].map(put));
  assert.deepEqual(results.map(row => row.result), ['applied', 'applied', 'rejected', 'rejected']);
  assert.equal(results[0].revision, (await adapter.read(results[0].key)).revision);
  assert.equal(results[1].revision, results[0].revision);
  assert.deepEqual(await adapter.missing(), []);
  offline = false;
  const suggestions = await adapter.missing();
  assert.equal(suggestions.length, 1);
  assert.deepEqual(suggestions[0].devices, devices);
  assert.equal(suggestions[0].action.type, 'source-control');
  const dir = path.join(dataDir, 'account-sync');
  const [file] = await readdir(dir);
  await writeFile(path.join(dir, file), '{');
  await assert.rejects(adapter.missing(), /unavailable/);
  assert.equal((await adapter.apply([put(devices[0])]))[0].result, 'deferred');
  console.log(JSON.stringify({ results: results.map(({ key, result, reason }) => ({ key, result, reason })), suggestions }));
} finally {
  await rm(dataDir, { recursive: true, force: true });
}
