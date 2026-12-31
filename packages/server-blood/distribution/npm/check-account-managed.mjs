import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { createManagedTunnelConfigRuntime } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/tunnels/managed-config.js'))
  : '@openchamber/web/server/lib/tunnels/managed-config.js');
const dir = await fsPromises.mkdtemp(path.join(tmpdir(), 'managed-'));
try {
  const file = path.join(dir, 'config.json');
  const legacy = path.join(dir, 'legacy.json');
  const api = createManagedTunnelConfigRuntime({
    fsPromises, path,
    normalizeManagedRemoteTunnelHostname: value => value?.trim().toLowerCase(),
    normalizeManagedRemoteTunnelPresets: rows => rows,
    constants: {
      CLOUDFLARE_MANAGED_REMOTE_TUNNELS_FILE_PATH: file,
      CLOUDFLARE_LEGACY_NAMED_TUNNELS_FILE_PATH: legacy,
      CLOUDFLARE_MANAGED_REMOTE_TUNNELS_VERSION: 3,
    },
  });
  const row = id => ({ id, name: id, hostname: `${id}.test`, token: `fixture-${id}`, updatedAt: 1 });
  await fsPromises.writeFile(legacy, JSON.stringify({ tunnels: [null, row('a'), { ...row('b'), hostname: ' A.test ' }, row('a')] }));
  assert.deepEqual(await api.readManagedRemoteTunnelConfigFromDisk(), { version: 3, tunnels: [row('a')] });
  assert.equal((await fsPromises.stat(file)).mode & 0o777, 0o600);
  await Promise.all(['b', 'c'].map(id => api.upsertManagedRemoteTunnelToken(row(id))));
  assert.equal(await api.resolveManagedRemoteTunnelToken({ presetId: ' c ', hostname: 'a.test' }), 'fixture-c');
  await api.syncManagedRemoteTunnelConfigWithPresets([{ id: 'moved', name: 'Moved', hostname: 'b.test' }]);
  assert.equal(await api.resolveManagedRemoteTunnelToken({ presetId: 'moved' }), 'fixture-b');
  const ids = (await api.readManagedRemoteTunnelConfigFromDisk()).tunnels.map(item => item.id);
  assert.deepEqual(ids, ['moved']);
  console.log(JSON.stringify(ids));
} finally {
  await fsPromises.rm(dir, { recursive: true, force: true });
}
