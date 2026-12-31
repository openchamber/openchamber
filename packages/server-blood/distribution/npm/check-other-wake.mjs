import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { registerHooks } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const reference = pathToFileURL(resolve(process.argv[2]) + '/').href;
if (process.argv[4]) registerHooks({
  resolve(specifier, context, next) {
    if (context.parentURL?.startsWith(reference) && ['@openchamber/sdk', '@openchamber/sdk/schemas'].includes(specifier)) {
      const file = specifier.endsWith('/schemas') ? 'schemas' : 'index';
      return { shortCircuit: true, url: pathToFileURL(resolve(process.argv[4], `dist/${file}.js`)).href };
    }
    return next(specifier, context);
  },
});
async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/extension-waits/${name}.js`)));
  const { createWaitFile } = await load('wait-file');
  const { buildWakeMessage } = await load('wake-message');
  const { sourceOf, toPublicWait } = await load('public-wait');
  const { createStopWaits } = await load('stop-notices');
  const { createWakeDelivery } = await load('wake-delivery');
  const script = await load('script-wait');
  const scripts = [script.SCRIPT];
  for (const minutes of [0, 1, 2, 1.5, '1', 1441]) {
    const result = script.parseScriptArgs({ minutes, code: ' return state; ' });
    scripts.push(result);
    if (!result.ok) continue;
    await script.createScriptAutomation(async (path, init) => {
      scripts.push([path, init]);
      return { id: 'auto' };
    }, { sessionID: 'child', owner: 'server', args: result.args, version: minutes === 1 ? '2.5.0' : '2.6.1' });
  }
  for (const data of [
    { status: 'running', runCount: 2, lastRunAt: 10 },
    { status: 'done' },
    { status: 'done', state: { wake: ' ready ' } },
    { status: 'done', state: { error: 'bad'.repeat(500) } },
    { status: 'failed', lastOutcome: 'failed', lastOutput: '  ' },
  ]) scripts.push(await script.checkScriptAutomation(async path => {
    assert.ok(path.endsWith('/a%2Fb'));
    return data;
  }, 'a/b'));
  const dataDir = await mkdtemp(join(tmpdir(), 'waits-'));
  try {
    const file = join(dataDir, 'extension-waits.json');
    let time = 20;
    const storage = createWaitFile({ dataDir, now: () => time, warn: () => {} });
    const row = { id: 'wait_abcdefgh', sessionID: 'session', directory: null, guestId: 'extension', type: 'test',
      title: ' <Build> ', label: ' <ready> ', args: { note: ' <abc> & test ', minutes: 1 }, state: { runCount: 2 },
      startedAt: 1, nextCheckAt: 5, failingSince: 10, wake: { outcome: 'fired', summary: '<ok> &\nnext', messageID: null } };
    assert.deepEqual(await storage.read(), { waits: [], revision: 0 });
    await storage.write([row, { id: 'invalid' }], 3);
    assert.equal((await stat(file)).mode & 0o777, 0o600);
    time = 100;
    const saved = await storage.read();
    assert.equal(saved.waits.length, 1);
    assert.equal(saved.waits[0].failingSince, 90);
    await writeFile(file, 'invalid');
    assert.deepEqual(await storage.read(), { waits: [], revision: 0 });
    assert.equal(await readFile(`${file}.corrupt-100`, 'utf8'), 'invalid');
    const messages = [];
    for (const kind of [null, 'alarm', 'timer', 'script']) {
      for (const outcome of ['ended', 'fired']) {
        const wait = { ...row, guestId: kind ? null : row.guestId, type: kind ?? row.type, wake: { ...row.wake, outcome } };
        const projected = toPublicWait(wait);
        assert.notEqual(projected.args, row.args);
        messages.push([sourceOf(wait), projected, buildWakeMessage(wait, 'a"<b>', kind)]);
      }
    }
    const provider = { waits: [{ id: row.type, stop: true }] };
    const calls = [];
    const rows = [row];
    const stop = createStopWaits({
      waitsOf: () => rows, load: async () => {}, drop: async () => rows.splice(0),
      listProviders: async () => new Map([[row.guestId, provider]]), createId: () => 'request',
      toPublicWait, requireSession: id => id, warn: assert.fail,
      ask: async (guest, path, body) => {
        assert.equal(guest, provider);
        assert.equal(body.wait.state, row.state);
        calls.push([path, body]);
      },
    });
    await assert.rejects(stop('session', 'missing'), { status: 404 });
    assert.equal((await stop('session', row.id)).stopped, 1);
    await stop.flush();
    assert.equal(calls.length, 1);
    const jobs = new Map();
    const sent = [];
    const waiting = [row];
    let attempts = 0;
    const delivery = createWakeDelivery({
      maxFailures: 3, quietMs: 2, retryDelayMs: n => n * 10, now: () => 1711100000000 + time++,
      timers: {
        setTimeout(callback, delay) {
          const handle = { callback, delay };
          jobs.set(handle, delay);
          return handle;
        },
        clearTimeout(handle) { jobs.delete(handle); },
      },
      isStopped: () => false, isConnected: () => true, isCurrent: wait => waiting.includes(wait),
      waitsOf: () => waiting, readArchiveState: async () => ++attempts === 1 ? 'unknown' : 'active',
      routeWake: async () => false, warn: () => {},
      mutate: async apply => {
        const undo = apply();
        if (attempts === 2) { undo(); throw new Error('disk'); }
        return true;
      },
      postSynthetic: async (_, body) => {
        assert.equal(body.id, row.wake.messageID);
        sent.push(body.id);
        if (sent.length < 3) throw Object.assign(new Error('conflict'), { status: 409 });
      },
      drop: async ending => {
        assert.equal(ending[0], row);
        waiting.length = 0;
        return ending;
      },
    });
    delivery.arm('session');
    delivery.armIfIdle('session');
    for (const delay of [2, 10, 20]) {
      assert.equal(jobs.size, 1);
      const [handle] = jobs.keys();
      assert.equal(handle.delay, delay);
      jobs.delete(handle);
      await handle.callback();
      if (delay === 10) assert.equal(row.wake.messageID, null);
    }
    assert.equal(sent.length, 3);
    assert.equal(sent[0], sent[1]);
    assert.notEqual(sent[2], sent[1]);
    assert.equal(waiting.length, 0);
    assert.equal(jobs.size, 0);
    delivery.stop();
    return { calls, messages, saved, scripts };
  } finally { await rm(dataDir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Wait recovery, guest notifications, script history, escaping and all wake variants match');
