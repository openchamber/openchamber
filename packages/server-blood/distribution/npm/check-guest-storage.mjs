import assert from 'node:assert/strict';
import { mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(path) {
  const api = await import(pathToFileURL(path).href);
  const dir = await mkdtemp(join(tmpdir(), 'storage-'));
  try {
    const config = join(dir, 'config.json');
    const file = join(dir, 'guest-storage', 'labels.json');
    const calls = [];
    const run = (op, key, value) => api.runGuestStorage(config, 'labels', { op, key, value }, async () => {
      calls.push(key);
      if (key === 'denied') throw new Error('denied');
    });
    assert.throws(() => api.guestDataDir(config, '../labels'), /Invalid extension identity/);
    const [set, rejected, next] = await Promise.all([
      run('set', 'z', null), run('set', 'denied', false).catch(error => error.message),
      run('set', 'a', 'é'.repeat(32767)),
    ]);
    assert.equal(rejected, 'denied');
    assert.deepEqual(calls, ['z', 'denied', 'a']);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    await assert.rejects(run('set', 'z', 'é'.repeat(32768)), /Storage value exceeds 64 KiB/);
    const found = await run('get', 'z');
    assert.equal(found.value, null);
    const keys = await run('keys');
    assert.deepEqual(keys.keys, ['a', 'z']);
    await run('remove', 'a');
    const missing = await run('get', 'a');
    await writeFile(file, '{');
    await assert.rejects(run('set', 'a', 'new'), SyntaxError);
    await api.removeGuestStorage(config, 'labels');
    assert.deepEqual((await run('keys')).keys, []);
    return { set, next, found, keys, missing };
  } finally { await rm(dir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(require.resolve('@openchamber/web/server/lib/guests/storage.js')),
  await exercise(resolve(reference, 'lib/guests/storage.js')));
console.log('Guest storage queue, failed authorization, UTF-8 limits, corruption and deletion match');
