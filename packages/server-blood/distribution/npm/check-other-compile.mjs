import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getCompileCacheDir } from 'node:module';

const profile = await mkdtemp(join(tmpdir(), 'catalog-v8-'));
try {
  const { enableServerCompileCache } = await import(pathToFileURL(resolve(process.argv[2], 'lib/compile-cache.js')));
  const previous = process.env.NODE_COMPILE_CACHE;
  process.env.XDG_CACHE_HOME = profile;
  const cache = enableServerCompileCache({ version: 'test' });
  assert.equal(process.env.NODE_COMPILE_CACHE, previous);
  assert.equal(enableServerCompileCache({ version: 'test' }), null);
  const parent = dirname(cache.directory);
  assert.equal(parent, join(profile, 'openchamber/v8-compile-cache/server'));
  const nodeDir = getCompileCacheDir();
  assert.equal(dirname(nodeDir), cache.directory);
  await mkdir(join(parent, 'obsolete'));
  await writeFile(join(parent, 'untouched'), 'test');
  const name = join(profile, 'probe.mjs');
  await writeFile(name, 'export const value = 42;');
  assert.equal((await import(pathToFileURL(name))).value, 42);
  await cache.settle();
  assert.deepEqual((await readdir(parent)).sort(), ['test', 'untouched']);
  assert.ok((await readdir(nodeDir)).length);
  console.log('V8 cache flushed, active entry and unrelated file preserved');
} finally {
  await rm(profile, { recursive: true, force: true });
}
