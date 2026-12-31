import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/account-sync', `${name}.js`))
  : `@openchamber/web/server/lib/account-sync/${name}.js`);
const { createKeyringKeyAccess } = await load('dev-keys');
const { nodeCompression: compression } = await load('compression');
const { createObjectCodec } = await load('object-codec');
const { exportAccount, exportArchive } = await load('export');
const key = Buffer.alloc(32, 7).toString('base64url');
const keys = createKeyringKeyAccess('local', {
  generation: 1, keys: { 1: key }, keyspace: 'account:local', incarnation: Buffer.alloc(16, 5).toString('base64url'), idKey: key,
});
const codec = createObjectCodec(keys, compression);
const sealed = await codec.seal('memory', {
  header: { k: 'x', s: 1, q: 1, t: 1, d: 'device-0000000001', del: false, ct: 'application/json', m: {} },
  body: Buffer.from(JSON.stringify({ title: 'Title', body: 'Note' })), compress: false, pad: false,
});
const transport = {
  async overview() { return { namespaces: [{ namespace: 'secrets', items: 1 }, { namespace: 'memory', version: 3, items: 2 }] }; },
  async snapshot(namespace, version, cursor) {
    assert.equal(namespace, 'memory');
    assert.equal(version, 3);
    return cursor ? { items: [{ oid: sealed.oid, body: 'AA' }], nextAfter: null } : { items: [{ oid: sealed.oid, blobId: 'data' }], nextAfter: 'next' };
  },
  async downloadBlob(id) { assert.equal(id, 'data'); return sealed.envelope; },
};
const { report, files } = await exportAccount({ keys, transport, compression, includeSecrets: false, now: () => 1700000000000 });
assert.deepEqual(report.namespaces, [
  { namespace: 'secrets', items: 0, left: 'secrets', rejected: 0 },
  { namespace: 'memory', items: 1, left: null, rejected: 1 },
]);
assert.equal(Buffer.from(files[0].body).toString(), '# Title\n\nNote\n');
files.push(files[0], { path: `${'я'.repeat(60)}/leaf`, body: Buffer.alloc(512, 3) }, { path: 'x'.repeat(101), body: Buffer.alloc(0) });
const bytes = exportArchive(files, report, 'backup');
const list = execFileSync('tar', ['tzf', '-'], { input: bytes, encoding: 'utf8', env: { ...process.env, LC_ALL: 'C.UTF-8' } });
assert.match(list, /backup\/memory\/x.md.2\n/);
assert.match(list, /backup\/long-names\/[a-f0-9]{24}/);
assert.ok(list.includes('я'.repeat(60)));
console.log(createHash('sha256').update(bytes).digest('hex'));
