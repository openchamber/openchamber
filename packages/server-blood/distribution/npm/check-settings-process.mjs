import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath, pathToFileURL } from 'node:url';

const self = fileURLToPath(import.meta.url);

function dieAt(point) {
  const die = () => process.kill(process.pid, 'SIGKILL');
  const [file, moment] = (point ?? '').split(':');
  const matches = target => path.basename(String(target)).startsWith(`${file}.json.tmp-`);
  return { ...fs,
    async writeFile(target, data, options) {
      if (moment !== 'half' || !matches(target)) return fs.writeFile(target, data, options);
      await fs.writeFile(target, data.slice(0, data.length / 2), options);
      die();
    },
    async rename(source, target) {
      if (moment === 'before' && matches(source)) die();
      await fs.rename(source, target);
      if (moment === 'after' && matches(source)) die();
    },
  };
}

async function work(server, root, name, count, point) {
  const load = file => import(pathToFileURL(path.join(server, `lib/${file}.js`)));
  const [{ createSettingsNormalizationRuntime }, { createSettingsHelpers }, { createSettingsRuntime }, tunnels] =
    await Promise.all(['settings/settings-normalization-runtime', 'settings/settings-helpers', 'settings/settings-runtime', 'tunnels/types'].map(load));
  const normalization = createSettingsNormalizationRuntime({ os, path, processLike: process, tunnelBootstrapTtlDefaultMs: 1, tunnelBootstrapTtlMinMs: 1, tunnelBootstrapTtlMaxMs: 9,
    tunnelSessionTtlDefaultMs: 1, tunnelSessionTtlMinMs: 1, tunnelSessionTtlMaxMs: 9 });
  const helpers = createSettingsHelpers({ ...normalization, ...tunnels });
  const runtime = createSettingsRuntime({ ...normalization, ...helpers, fsPromises: dieAt(point), path, crypto, SETTINGS_FILE_PATH: path.join(root, 'settings.json'),
    resolveDirectoryCandidate: value => value, syncManagedRemoteTunnelConfigWithPresets: async () => {}, upsertManagedRemoteTunnelToken: async () => {} });
  console.log = console.warn = () => {};
  process.stdout.write('ready\n');
  await once(process.stdin, 'data');
  for (let i = 0; i < count; i++) {
    await runtime.persistResolvedSettings(current => ({
      shortcutOverrides: { ...current.shortcutOverrides, [`${name}-${i}`]: 'mod+k' },
      pinnedDirectories: [...current.pinnedDirectories ?? [], `/srv/${name}-${i}`],
    }));
    process.stdout.write(`${i}\n`);
  }
  process.exit(0);
}

if (process.argv[2] === '--worker') {
  const [server, root, name, count, point] = process.argv.slice(3);
  await work(server, root, name, Number(count), point);
}

const [candidate, reference] = process.argv.slice(2).map(dir => path.resolve(dir));
const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'settings-process-'));

async function start(server, root, name, count, point = '') {
  const child = spawn(process.execPath, [self, '--worker', server, root, name, String(count), point], { stdio: ['pipe', 'pipe', 'inherit'] });
  const exit = once(child, 'exit');
  const worker = { child, saved: -1, exit, ended: false };
  void exit.then(() => { worker.ended = true; });
  const ready = Promise.withResolvers();
  createInterface({ input: child.stdout }).on('line', line => { if (line === 'ready') ready.resolve(); else worker.saved = Number(line); });
  await Promise.race([ready.promise, exit]);
  return worker;
}
const go = async worker => { worker.child.stdin.end('go\n'); const [code, signal] = await worker.exit; return signal ?? code; };
async function state(root) {
  const settings = JSON.parse(await fs.readFile(path.join(root, 'settings.json'), 'utf8'));
  const preferences = JSON.parse(await fs.readFile(path.join(root, 'preferences.json'), 'utf8'));
  return { settings, preferences, pinned: new Set(settings.pinnedDirectories ?? preferences.fields.pinnedDirectories?.value), shortcuts: preferences.fields.shortcutOverrides?.value ?? {} };
}
async function profile(name) {
  const root = path.join(scratch, name);
  await fs.mkdir(root);
  await fs.writeFile(path.join(root, 'settings.json'), JSON.stringify({ uiFont: 'Old', futureKey: { keep: 1 } }));
  return root;
}
async function ageUnownedLock(root) {
  const lock = path.join(root, 'settings.json.lock');
  const content = await fs.readFile(lock, 'utf8').catch(() => null);
  if (content !== '') return 0;
  const expired = Date.now() / 1000 - 301;
  await fs.utimes(lock, expired, expired);
  return 1;
}
function holds(current, name, count) {
  for (let i = 0; i < count; i++) {
    assert(current.pinned.has(`/srv/${name}-${i}`), `lost ${name}-${i} in settings.json`);
    assert(Object.hasOwn(current.shortcuts, `${name}-${i}`), `lost ${name}-${i} in preferences.json`);
  }
  assert.deepEqual(current.settings.futureKey, { keep: 1 });
}

try {
  const mixed = await profile('mixed');
  const writers = await Promise.all([reference, candidate, reference, candidate].map((server, i) => start(server, mixed, `w${i}`, 12)));
  assert.deepEqual(await Promise.all(writers.map(go)), [0, 0, 0, 0]);
  const joined = await state(mixed);
  for (let i = 0; i < 4; i++) holds(joined, `w${i}`, 12);

  const points = ['settings:half', 'settings:before', 'settings:after', 'preferences:half', 'preferences:before', 'preferences:after'];
  for (const point of points) {
    const outcomes = [];
    for (const [died, next] of [[candidate, reference], [candidate, candidate], [reference, candidate]]) {
      const root = await profile(`${point.replace(':', '-')}-${outcomes.length}`);
      assert.equal(await go(await start(next, root, 'first', 2)), 0);
      assert.equal(await go(await start(died, root, 'killed', 1, point)), 'SIGKILL');
      const interrupted = await state(root);
      holds(interrupted, 'first', 2);
      assert.equal(await go(await start(next, root, 'after', 2)), 0);
      const recovered = await state(root);
      holds(recovered, 'first', 2);
      holds(recovered, 'after', 2);
      outcomes.push([interrupted, recovered].map(({ pinned, shortcuts, settings }) => [[...pinned], Object.keys(shortcuts), Object.keys(settings).sort()]));
    }
    assert.deepStrictEqual(outcomes[0], outcomes[2], point);
    assert.deepStrictEqual(outcomes[1], outcomes[2], point);
  }

  const root = await profile('random');
  const kept = [];
  let unowned = 0;
  for (let round = 0; round < 10; round++) {
    const worker = await start(round % 3 ? candidate : reference, root, `r${round}`, 1000);
    const ended = go(worker);
    while (worker.saved < 1 && !worker.ended) await new Promise(resolve => { setTimeout(resolve, 5); });
    await new Promise(resolve => { setTimeout(resolve, crypto.randomInt(60)); });
    worker.child.kill('SIGKILL');
    assert.equal(await ended, 'SIGKILL');
    kept.push([`r${round}`, worker.saved + 1]);
    const current = await state(root);
    for (const [name, count] of kept) holds(current, name, count);
    unowned += await ageUnownedLock(root);
  }
  console.log(`4 writers saved 48 changes, ${points.length} kill points and ${kept.length} random kills lost no confirmed save, ${unowned} left a lock without an owner`);
} finally {
  await fs.rm(scratch, { recursive: true, force: true });
}
