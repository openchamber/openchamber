import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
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
  const { createExtensionWaitsRuntime, isWaitProvider } = await import(pathToFileURL(resolve(root, 'lib/extension-waits/runtime.js')));
  const dataDir = await mkdtemp(join(tmpdir(), 'wait-run-'));
  const guest = { id: 'test', name: 'Test', service: { entry: 'index.js' }, capabilityGrants: ['service', 'wake'],
    waits: [{ id: 'check', title: 'Build', description: 'Build finished', interval: 10000 }] };
  assert.equal(isWaitProvider(guest), true);
  assert.equal(isWaitProvider({ ...guest, capabilityGrants: ['service'] }), false);
  const calls = [];
  const events = [];
  const timers = new Set();
  let time = 100000;
  let serial = 0;
  let offline = true;
  let enabled = true;
  const options = {
    dataDir, persistPath: dataDir, now: () => time, createId: () => String(++serial).padStart(8, '0'),
    listGuests: async () => enabled ? [guest] : [], warn: () => {},
    timers: { setTimeout(fn) { timers.add(fn); return fn; }, clearTimeout(fn) { timers.delete(fn); } },
    buildOpenCodeUrl: path => `http://localhost${path}`, getOpenCodeAuthHeaders: () => ({}),
    fetchImpl: async () => Response.json({ version: '2.3.0' }),
    broadcastUiEvent: event => events.push(event),
    async proxyServiceRequest(request) {
      assert.equal(request.service, guest.service);
      const body = JSON.parse(request.body);
      calls.push([request.path, body]);
      if (body.wait) return { status: 200, body: JSON.stringify({ ok: true, state: { count: 1 } }) };
      if (offline) { offline = false; throw new Error('offline'); }
      return { status: 200, body: JSON.stringify({ results: body.waits.map(({ id }) => ({ id, complete: true })) }) };
    },
    onComplete: async id => calls.push(['complete', id]),
  };
  const input = { sessionID: 'child', directory: null, source: 'test/check', args: {} };
  const timer = { ...input, source: 'timer', args: { minutes: 1 } };
  let api = createExtensionWaitsRuntime(options);
  try {
    assert.equal(api.load(), api.load());
    const sources = (await api.listWaits('child')).sources;
    await api.startWait(input);
    time += 10000;
    await api.runChecks();
    assert.equal(api.snapshot().waits.length, 1);
    time += 20000;
    await api.runChecks();
    assert.equal(api.snapshot().waits.length, 0);
    assert.deepEqual(calls.at(-1), ['complete', 'child']);
    await api.startWait(input);
    enabled = false;
    await api.reconcile();
    assert.equal(api.snapshot().waits[0].status, 'waking');
    await api.stopWaits('child');
    const created = await Promise.allSettled(Array.from({ length: 21 }, () => api.startWait(timer)));
    assert.equal(created.filter(item => item.status === 'fulfilled').length, 20);
    assert.equal(created.at(-1).reason.status, 409);
    const before = api.snapshot();
    const temp = join(dataDir, `extension-waits.json.${process.pid}.tmp`);
    await mkdir(temp);
    await assert.rejects(api.stopWaits('child', before.waits[3].waitId), { status: 500 });
    assert.deepEqual(api.snapshot().waits, before.waits);
    await rm(temp, { recursive: true });
    api.stop();
    api = createExtensionWaitsRuntime(options);
    await api.load();
    assert.deepEqual(api.snapshot().waits, before.waits);
    time += 60000;
    await api.runChecks();
    assert.equal(api.snapshot().waits.filter(row => row.status === 'waking').length, 20);
    api.processPayload({ type: 'session.deleted', properties: { sessionID: 'child' } });
    await api.flush();
    assert.deepEqual(api.snapshot().waits, []);
    api.stop();
    assert.equal(timers.size, 0);
    return { events, calls, sources };
  } finally { api.stop(); await rm(dataDir, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Guest retry, completion, revoked approval, concurrent admission, rollback, restore and deletion match');
