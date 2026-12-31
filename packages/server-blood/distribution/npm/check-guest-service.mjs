import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const entry = `
import { createServer } from 'node:http';
const env = process.env;
createServer(async (req, res) => {
  if (req.headers.authorization !== 'Bearer ' + env.OPENCHAMBER_SERVICE_TOKEN || env.GUEST_TEST_PRIVATE) {
    res.writeHead(403).end(); return;
  }
  if (req.url === '/health') { res.end(); return; }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  res.writeHead(201);
  res.end(JSON.stringify([req.url, req.headers['x-openchamber-locale'], req.headers['content-type'], Buffer.concat(chunks).toString('hex')]));
}).listen(Number(env.OPENCHAMBER_SERVICE_PORT), '127.0.0.1');`;
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const api = await load('service');
  const persist = await load('persist');
  const callback = await load('host-callback');
  const root = await mkdtemp(join(tmpdir(), 'guest-service-'));
  const registryDir = join(root, 'registry');
  const guestId = 'clock';
  const persistPath = persist.extensionsPersistPath(root);
  const input = { guestId, packageRoot: root, persistPath, service: { entry: 'index.mjs' },
    granted: ['service'], method: 'POST', path: '/echo', query: { q: 'a b' }, body: 'é' };
  const request = options => api.proxyGuestServiceRequest({ ...input, ...options });
  const errors = [];
  async function check(options, code) {
    await assert.rejects(request(options), error => {
      assert(error instanceof api.GuestServiceError);
      assert.equal(error.code, code);
      errors.push([code, error.message]);
      return true;
    });
  }
  const events = [];
  const unregister = api.onGuestServiceEnded(id => events.push(id));
  try {
    await writeFile(join(root, 'index.mjs'), entry);
    await persist.writeExtensionStore(persistPath, { paths: [] });
    const resume = api.beginGuestServiceHostWithDeferredSweep({ registryDir, readSettings: async () => ({ locale: 'uk' }) });
    await check({ method: 'HEAD' }, 'BAD_METHOD');
    await check({ path: '/../child' }, 'BAD_PATH');
    await check({ granted: [] }, 'NO_SERVICE');
    await api.setGuestEnabled(guestId, persistPath, false);
    await check({ guestName: ' Clock ' }, 'DISABLED');
    await api.setGuestEnabled(guestId, persistPath, true);
    const requests = Promise.all([request(), api.proxyGuestServiceBytes({ ...input, body: new Uint8Array([0, 255]), responseMax: 512 })]);
    await delay(50);
    assert.equal(api.readServicePid(guestId), null);
    resume(new AbortController().signal);
    const [json, binary] = await requests;
    assert.equal(json.status, 201);
    assert.deepEqual(JSON.parse(json.body), ['/echo?q=a+b', 'uk', 'application/json', 'c3a9']);
    assert.equal((await readdir(registryDir)).length, 1);
    const pid = api.readServicePid(guestId);
    assert(pid > 0);
    await check({ responseMax: 1 }, 'RESPONSE_TOO_LARGE');
    await check({ signal: AbortSignal.abort() }, 'CANCELLED');
    assert.equal(api.readServicePid(guestId), pid);
    const release = api.holdGuestService(guestId);
    await request({ idleStopMs: 20 });
    await delay(50);
    assert.equal(api.getServiceStatus(guestId), 'ready');
    release();
    release();
    for (let i = 0; i < 50 && api.readServicePid(guestId); i++) await delay(20);
    assert.equal(api.getServiceStatus(guestId), 'stopped');
    await api.stopAllGuestServices();
    for (let i = 0; i < 50 && (await readdir(registryDir)).length; i++) await delay(20);
    assert.deepEqual(await readdir(registryDir), []);
    await api.setServiceSocketOverride(guestId, 'db', persistPath, '  /tmp/db.sock  ');
    assert.equal((await persist.readExtensionStore(persistPath)).serviceSocketOverrides[guestId].db, '/tmp/db.sock');
    await api.setServiceSocketOverride(guestId, 'db', persistPath, null);
    assert.equal((await persist.readExtensionStore(persistPath)).serviceSocketOverrides[guestId], undefined);
    await writeFile(join(root, 'index.mjs'), "console.error('not ready');process.exitCode = 1;");
    await check({}, 'SERVICE_FAILED');
    const failure = api.getServiceFailure(guestId).output;
    assert.equal(failure, 'not ready');
    api.forgetServiceFailure(guestId);
    api.beginGuestServiceShutdown();
    await check({}, 'NO_SERVICE');
    return { events, errors, failure, json, binary };
  } finally {
    unregister();
    await api.stopAllGuestServices();
    await callback.stopHostCallbackListener();
    await rm(root, { force: true, recursive: true });
  }
}
process.env.GUEST_TEST_PRIVATE = 'excluded';
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest service startup, concurrent requests, binary body, grants, cancellation, idle stop and failure match');
