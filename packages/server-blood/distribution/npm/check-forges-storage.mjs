import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rename, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = await mkdtemp(join(tmpdir(), 'forge-storage-'));
process.env.OPENCHAMBER_DATA_DIR = root;
try {
  const { resolveRepositoryFilesystemId: id } = await import(pathToFileURL(resolve(process.argv[2], 'lib/source-control/repository-id-storage.js')));
  const dir = join(root, 'common');
  await mkdir(dir);
  const before = await stat(dir);
  const first = await Promise.all([id(dir), id(dir)]);
  assert.equal(first[0], first[1]);
  const digest = (...parts) => 'repo_' + createHash('sha256').update(parts.join('\0')).digest('base64url');
  assert.equal(first[0], digest(dir, before.dev, before.ino));
  const store = join(root, 'repository-identities');
  const files = await readdir(store);
  assert.equal(files.length, 1);
  const path = join(store, files[0]);
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  await rename(dir, join(root, 'old'));
  await mkdir(dir);
  const after = await stat(dir);
  const next = await id(dir);
  assert.notEqual(first[0], next);
  assert.equal(next, digest('repository-v3', dir, after.ino, after.birthtimeMs));
  const record = JSON.parse(await readFile(path, 'utf8'));
  assert.equal(record.repositoryId, next);
  for (const data of ['null', '{', JSON.stringify({ ...record, extra: true })]) {
    await writeFile(path, data);
    await assert.rejects(id(dir), { code: 'INVALID_REPOSITORY_IDENTITY' });
  }
  console.log('Concurrent lookup, replaced directory, mode and corrupt records passed');
} finally {
  await rm(root, { recursive: true, force: true });
}
