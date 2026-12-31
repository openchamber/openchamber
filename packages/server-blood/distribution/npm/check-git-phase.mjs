import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/git', `${name}.js`)));
const lock = await load('create-command-lock');
const phase = await load('network-phase');
const { birthtimeHoldsStill } = await load('directory-birthtime');
const { resolveHydrationSource } = await load('hydration-source');
const directory = await fs.mkdtemp(path.join(tmpdir(), 'git-phase-'));
const failure = new Error('test');
const trace = [];
try {
  const marker = path.join(directory, 'marker');
  const file = path.join(directory, 'locked');
  await fs.writeFile(file, 'owner');
  await lock.markCreateCommand(marker, ' link ');
  assert.equal((await lock.readCreateCommand(marker)).link, 'link');
  await assert.rejects(lock.removeWithCreateCommandLock(marker, async () => {
    await assert.rejects(fs.stat(file), { code: 'ENOENT' });
    throw failure;
  }), cause => cause === failure);
  assert.equal(await fs.readFile(file, 'utf8'), 'owner');
  await fs.unlink(file);
  await fs.writeFile(file, 'different');
  await lock.removeWithCreateCommandLock(marker, async () => trace.push(await fs.readFile(file, 'utf8')));
  trace.push(lock.removalSafety('/checked', false));
  const before = await fs.stat(directory);
  assert.equal(await birthtimeHoldsStill(fs, path, directory, { ...before, ino: -1 }), false);
  assert.deepEqual((await fs.readdir(directory)).filter(x => x.startsWith('.openchamber-')), []);
} finally { await fs.rm(directory, { recursive: true, force: true }); }
let cancel;
let stopped = false;
const controls = {
  isCancellationRequested() { assert.equal(this, controls); return stopped; },
  onCancellationRequested(fn) { cancel = fn; return () => trace.push('off'); },
};
const task = phase.awaitPhase(() => new Promise(() => {}), controls, Date.now() + 2000);
cancel();
await assert.rejects(task, { code: 'CANCELLED', status: 499, cancelled: true });
await assert.rejects(phase.awaitPhase(() => assert.fail(), controls, 0), { code: 'TIMEOUT', status: 408 });
await assert.rejects(phase.awaitMutation(async () => { stopped = true; return failure; }, controls, Infinity,
  value => { assert.equal(value, failure); trace.push('recorded'); }), { code: 'CANCELLED' });
const source = {
  async validateGitTransportContext() { throw failure; },
  async readConfiguredUrl() { return ' local '; },
  async inspect(url) { trace.push(url); return { sourceRequired: false, requirements: [] }; },
};
assert.equal(await resolveHydrationSource(source), 'local');
await assert.rejects(resolveHydrationSource({ ...source, inspect: async () => ({ requirements: ['remote'] }) }),
  cause => cause === failure);
console.log(JSON.stringify(trace));
