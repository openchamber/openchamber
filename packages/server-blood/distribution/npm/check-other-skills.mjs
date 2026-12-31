import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const profile = await mkdtemp(join(tmpdir(), 'catalog-'));
process.env.OPENCHAMBER_DATA_DIR = profile;
const directory = resolve(process.argv[2], 'lib/skills-catalog');
const load = name => import(pathToFileURL(join(directory, `${name}.js`)));

try {
  const disk = await load('disk-cache');
  const cache = await load('cache');
  const github = await load('github-meta');
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async url => {
    calls.push(url);
    if (url.endsWith('failed')) return new Response(null, { status: 503 });
    return Response.json({ stargazers_count: 21, pushed_at: 'yesterday' });
  };
  try {
    const [one, two] = await Promise.all([
      github.fetchGitHubRepoMetas(['test/repo', null, 'test/repo', 'test/failed']),
      github.fetchGitHubRepoMetas(['test/repo']),
    ]);
    assert.equal(calls.length, 2);
    assert.equal(one['test/repo'], two['test/repo']);
    assert.deepEqual(one['test/repo'], { stars: 21, repoUpdatedAt: 'yesterday' });
    assert.equal(one['test/failed'], null);
    const retry = await github.fetchGitHubRepoMetas(['test/failed']);
    assert.deepEqual(retry['test/failed'], { stars: null, repoUpdatedAt: null });
    assert.equal(calls.length, 2);
    github.clearGitHubMetaCache();
  } finally {
    globalThis.fetch = originalFetch;
  }
  const name = 'skills-catalog-cache.json';
  const entry = { expiresAt: Date.now() + 30_000, value: { ok: true, source: 'old' } };
  const stale = { ...entry, expiresAt: 0 };
  assert.ok(disk.writeDiskCache(name, { saved: entry, stale }));
  assert.equal((await stat(join(profile, name))).mode & 0o777, 0o600);
  assert.deepEqual(cache.getCachedScan('saved'), entry.value);
  assert.equal(cache.getCachedScan('stale'), null);
  assert.equal(cache.getCacheKey({ normalizedRepo: ' team/repo ', ref: 'branch', subpath: ' folder ', identityId: ' local ' }),
    'team/repo#branch:: folder ::local');
  const gates = Array.from({ length: 3 }, () => Promise.withResolvers());
  const started = [];
  const records = gates.map((_, index) => ({ index, ok: true }));
  const loadAt = index => cache.scanWithCache(String(index), async () => {
    started.push(index);
    await gates[index].promise;
    return records[index];
  });
  const a = loadAt(0);
  const b = loadAt(1);
  const c = loadAt(2);
  const duplicate = loadAt(0);
  await wait(0);
  assert.deepEqual(started, [0, 1]);
  gates[1].resolve();
  await b;
  assert.deepEqual(started, [0, 1, 2]);
  gates[2].resolve();
  gates[0].resolve();
  assert.equal(await a, await duplicate);
  assert.equal(await c, records[2]);
  assert.equal(await loadAt(0), records[0]);
  assert.deepEqual(started, [0, 1, 2]);
  const failure = new Error('test');
  await assert.rejects(cache.scanWithCache('0', async () => { throw failure; }, { refresh: true }), error => error === failure);
  assert.equal(cache.getCachedScan('0'), records[0]);
  cache.setCachedScan('short', records[0], -1);
  assert.equal(cache.getCachedScan('short'), null);
  await wait(1100);
  assert.deepEqual(Object.keys(disk.readDiskCache(name)), ['0', '1', '2', 'saved']);
  cache.clearCache();
  assert.equal(cache.getCachedScan('0'), null);
  console.log('Concurrent catalog scans, shared results and disk expiry passed');
} finally {
  await rm(profile, { recursive: true, force: true });
}
