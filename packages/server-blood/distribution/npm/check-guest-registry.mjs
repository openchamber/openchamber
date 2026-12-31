import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(path) {
  const api = await import(pathToFileURL(path).href);
  const root = await mkdtemp(join(tmpdir(), 'registry-'));
  const dir = api.guestServiceRegistryDir(root);
  const token = randomUUID();
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    env: { [api.SERVICE_TOKEN_ENV]: token }, stdio: 'ignore',
  });
  const closed = once(child, 'close');
  try {
    await once(child, 'spawn');
    const file = await api.recordGuestService(dir, {
      child, pid: child.pid, guestId: 'clock', token, execPath: process.execPath, entry: 'clock.js',
    });
    const raw = await readFile(file, 'utf8');
    assert(!raw.includes(token));
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    const sweep = signal => api.reapOrphanedGuestServices(dir, { signal });
    const owned = await sweep();
    assert.equal(owned.reaped, 0);
    const record = { ...JSON.parse(raw), ownerPid: process.pid + 1 };
    await writeFile(file, JSON.stringify({ ...record, tokenSha256: 'a'.repeat(64) }));
    const mismatch = await sweep();
    assert.equal(mismatch.reaped, 0);
    assert.equal(child.signalCode, null);
    await writeFile(file, JSON.stringify(record));
    const cancelled = await sweep(AbortSignal.abort());
    assert.equal(cancelled.inspected, 0);
    await writeFile(join(dir, 'invalid.json'), '{');
    const stopped = await sweep();
    assert.deepEqual(stopped, { inspected: 2, reaped: 1 });
    assert.deepEqual(await readdir(dir), []);
    return { owned, mismatch, cancelled, stopped, exit: await closed };
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await closed;
    await rm(root, { force: true, recursive: true });
  }
}
assert.deepEqual(await exercise(require.resolve('@openchamber/web/server/lib/guests/service-registry.js')),
  await exercise(resolve(reference, 'lib/guests/service-registry.js')));
console.log('Guest service registry records, live ownership, cancellation and orphan cleanup match');
