import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, watch } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { markStateOwned, restoreState, snapshotState } from './isolated-server.mjs';
import { reservePort } from './cdp.mjs';
import { macCheckDirectory, tryMacLock } from '../lib/mac-check-coordination.mjs';
import { spawnProfileProcess } from './profile-process.mjs';

const withRoot = async (run) => {
  const root = await mkdtemp(join(tmpdir(), 'oc-perf-state-'));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
};

const localMac = { skip: process.platform !== 'darwin' || Boolean(process.env.CI || process.env.GITHUB_ACTIONS) };

test('profile:serve holds the lock until both listeners and a detached worker stop after SIGKILL', localMac, () => withRoot(async (root) => {
  const bin = join(root, 'bin');
  await mkdir(bin, { recursive: true });
  await mkdir(join(root, 'project/.git'), { recursive: true });
  const html = '<script src="/assets/main-test.js"></script>';
  await writeFile(join(root, 'index.html'), html);
  await writeFile(join(bin, 'openchamber-server'), `#!/usr/bin/env node
    const worker = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'],
      { detached: true, stdio: 'ignore' });
    require('node:fs').writeFileSync('owned.json', JSON.stringify([process.ppid, worker.pid]));
    process.on('SIGTERM', () => {});
    require('node:http').createServer((_, res) => res.end(${JSON.stringify(html)}))
      .listen(Number(process.argv[3]), '127.0.0.1');
  `, { mode: 0o700 });
  const signal = AbortSignal.timeout(20_000);
  const owner = spawn(process.execPath, [join(import.meta.dirname, 'isolated-server.mjs'),
    '--repo', root, '--root', root, '--dist', root, '--port', String(await reservePort()),
    '--fixture-port', String(await reservePort())], {
    env: { PATH: process.env.PATH, HOME: root, TMPDIR: root, OPENCHAMBER_HMR_BLOOD: root }, stdio: ['ignore', 'pipe', 'pipe'], signal,
  });
  let output = '';
  const pids = [];
  let watcher;
  const alive = pid => {
    try { process.kill(pid, 0); return true; } catch { return false; }
  };
  try {
    const exit = once(owner, 'exit');
    owner.stderr.on('data', chunk => { output += chunk; });
    for await (const chunk of owner.stdout.iterator({ destroyOnReturn: false })) {
      output += chunk;
      if (output.includes('Ctrl-C stops both.')) break;
    }
    pids.push(...Array.from(output.matchAll(/\(pid (\d+)\)/g), match => Number(match[1])));
    assert.equal(pids.length, 2, output);
    const [monitor, worker] = JSON.parse(await readFile(join(root, 'project/owned.json'), 'utf8'));
    pids.push(worker);
    assert.ok(pids.every(alive));
    const directory = macCheckDirectory();
    const fixtureMonitor = execFileSync('/bin/ps', ['-p', String(pids[1]), '-o', 'ppid='], { encoding: 'utf8' }).trim();
    const locks = [monitor, fixtureMonitor].map(pid => execFileSync('/usr/sbin/lsof', ['-p', String(pid), '-Fn'], { encoding: 'utf8' })
      .match(/\/(profile-[a-f0-9-]{36})$/m)?.[1]);
    assert.ok(locks.every(Boolean));
    watcher = watch(directory);
    owner.kill('SIGKILL');
    await exit;
    const probe = tryMacLock(directory, locks[0]);
    probe?.release();
    assert.equal(probe, null);
    while (locks.some(name => existsSync(join(directory, name)))) await once(watcher, 'change', { signal });
    assert.deepEqual(pids.filter(alive), []);
  } finally {
    watcher?.close();
    if (owner.exitCode === null && !owner.signalCode) owner.kill('SIGKILL');
    for (const pid of pids) if (alive(pid)) process.kill(pid, 'SIGKILL');
  }
}));

test('a nested profile can acquire its own lock and return its exit status', localMac, () => withRoot(async (root) => {
  const entry = new URL('../lib/mac-check-coordination.mjs', import.meta.url).href;
  const child = spawnProfileProcess(process.execPath, ['--input-type=module', '-e', `
    import { acquireMacHeavyJob } from ${JSON.stringify(entry)};
    const release = await acquireMacHeavyJob('profile');
    release();
    process.exitCode = 23;
  `], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'], env: { PATH: process.env.PATH, HOME: root } });
  assert.deepEqual(await once(child, 'close'), [23, null]);
}));

test('clears a tool-owned home and data and leaves the rest of the state directory alone', () => withRoot(async (root) => {
  const state = join(root, 'state');
  markStateOwned(state);
  await mkdir(join(state, 'home', 'nested'), { recursive: true });
  await mkdir(join(state, 'oc-data'), { recursive: true });
  await writeFile(join(state, 'home', 'nested', 'stale.txt'), 'stale');
  await writeFile(join(state, 'oc-data', 'settings.json'), '{}');
  await writeFile(join(state, 'keep.txt'), 'keep');

  restoreState(state, undefined);

  assert.equal(existsSync(join(state, 'home')), false);
  assert.equal(existsSync(join(state, 'oc-data')), false);
  assert.equal(await readFile(join(state, 'keep.txt'), 'utf8'), 'keep');
}));

test('a reset that leaves nothing behind gives up ownership, so a home that appears later is refused', () => withRoot(async (root) => {
  const state = join(root, 'state');
  markStateOwned(state);
  await mkdir(join(state, 'home'), { recursive: true });
  restoreState(state, undefined);
  await mkdir(join(state, 'home'), { recursive: true });
  await writeFile(join(state, 'home', 'precious.txt'), 'precious');

  assert.throws(() => restoreState(state, undefined), /Remove it yourself/);
  assert.equal(await readFile(join(state, 'home', 'precious.txt'), 'utf8'), 'precious');
}));

test('a linked marker proves nothing and its target is never written', () => withRoot(async (root) => {
  const state = join(root, 'state');
  const target = join(root, 'target.txt');
  await writeFile(target, 'target');
  await mkdir(join(state, 'home'), { recursive: true });
  await writeFile(join(state, 'home', 'precious.txt'), 'precious');
  await symlink(target, join(state, '.openchamber-isolated-state'));

  assert.throws(() => restoreState(state, undefined), /Remove it yourself/);
  assert.equal(await readFile(join(state, 'home', 'precious.txt'), 'utf8'), 'precious');

  markStateOwned(state);
  assert.equal(await readFile(target, 'utf8'), 'target');
}));

test('a seed snapshot holds only home and data', () => withRoot(async (root) => {
  const state = join(root, 'state');
  const seed = join(root, 'seed');
  await mkdir(join(state, 'home'), { recursive: true });
  await mkdir(join(state, 'oc-data'), { recursive: true });
  await writeFile(join(state, 'home', 'h.txt'), 'home');
  await writeFile(join(state, 'oc-data', 'd.txt'), 'data');
  await writeFile(join(state, 'seed.json'), 'foreign');

  snapshotState(state, seed);

  assert.equal(await readFile(join(seed, 'home', 'h.txt'), 'utf8'), 'home');
  assert.equal(await readFile(join(seed, 'oc-data', 'd.txt'), 'utf8'), 'data');
  assert.equal(existsSync(join(seed, 'seed.json')), false);
}));

test('refuses a symlinked state and leaves its target untouched', () => withRoot(async (root) => {
  const target = join(root, 'elsewhere');
  await mkdir(join(target, 'home'), { recursive: true });
  await writeFile(join(target, 'home', 'precious.txt'), 'precious');
  markStateOwned(target);
  const state = join(root, 'state');
  await symlink(target, state);

  assert.throws(() => restoreState(state, undefined), (error) => error.message.includes(state) && /symbolic link/.test(error.message));
  assert.equal(await readFile(join(target, 'home', 'precious.txt'), 'utf8'), 'precious');
}));

test('refuses an unmarked directory that is only named home', () => withRoot(async (root) => {
  const state = join(root, 'state');
  await mkdir(join(state, 'home'), { recursive: true });
  await writeFile(join(state, 'home', 'precious.txt'), 'precious');

  assert.throws(() => restoreState(state, undefined), (error) => error.message.includes(join(state, 'home')) && /Remove it yourself/.test(error.message));
  assert.equal(await readFile(join(state, 'home', 'precious.txt'), 'utf8'), 'precious');
}));

test('restores only home and data from the seed and keeps foreign files on both sides', () => withRoot(async (root) => {
  const state = join(root, 'state');
  const seed = join(root, 'seed');
  await mkdir(join(seed, 'home'), { recursive: true });
  await mkdir(join(seed, 'oc-data'), { recursive: true });
  await writeFile(join(seed, 'home', 'seeded.txt'), 'seeded home');
  await writeFile(join(seed, 'oc-data', 'settings.json'), 'seeded data');
  await writeFile(join(seed, 'seed.json'), 'seed side');
  markStateOwned(state);
  await mkdir(join(state, 'home'), { recursive: true });
  await writeFile(join(state, 'home', 'stale.txt'), 'stale');
  await writeFile(join(state, 'seed.json'), 'state side');

  restoreState(state, seed);

  assert.equal(await readFile(join(state, 'home', 'seeded.txt'), 'utf8'), 'seeded home');
  assert.equal(await readFile(join(state, 'oc-data', 'settings.json'), 'utf8'), 'seeded data');
  assert.equal(existsSync(join(state, 'home', 'stale.txt')), false);
  assert.equal(await readFile(join(state, 'seed.json'), 'utf8'), 'state side');
  assert.equal(await readFile(join(seed, 'seed.json'), 'utf8'), 'seed side');
}));
