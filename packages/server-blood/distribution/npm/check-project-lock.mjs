import assert from 'node:assert/strict';
import * as fsPromises from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
const file = 'lib/projects/file-lock.js';
const dir = await fsPromises.mkdtemp(path.join(tmpdir(), 'project-lock-'));
const config = path.join(dir, 'config');
const lock = `${config}.lock`;
async function exercise(source) {
  const { createProjectFileLocks } = await import(pathToFileURL(source).href);
  const { withFileWriteLock } = createProjectFileLocks({ fsPromises, path });
  const run = mutate => withFileWriteLock('project', config, mutate);
  const trace = [];
  await fsPromises.writeFile(lock, JSON.stringify({ pid: process.pid, at: Date.now() - 61000 }));
  const marker = new Error('mutation failed');
  const first = run(async () => {
    trace.push('start');
    const owner = JSON.parse(await fsPromises.readFile(lock, 'utf8'));
    assert.equal(owner.pid, process.pid);
    assert(Date.now() - owner.at < 60000);
    trace.push('failure');
    throw marker;
  });
  const second = run(async () => {
    trace.push('second');
    await fsPromises.writeFile(lock, '{"pid":9999999}');
    return marker;
  });
  await assert.rejects(first, error => error === marker);
  assert.equal(await second, marker);
  assert.equal(await fsPromises.readFile(lock, 'utf8'), '{"pid":9999999}');
  await run(async () => trace.push('recovered'));
  await assert.rejects(fsPromises.stat(lock), { code: 'ENOENT' });
  return trace;
}
try {
  assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${file}`)), await exercise(path.resolve(reference, file)));
} finally {
  await fsPromises.rm(dir, { recursive: true, force: true });
}
console.log('Project locks serialize failures, preserve changed ownership and recover stale files');
