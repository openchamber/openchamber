import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const { createServiceLifetime } = await import(pathToFileURL(file).href);
  const events = [];
  const service = { entry: 'timer.js', keepRunning: true };
  const guest = { id: 'clock', service, capabilityGrants: ['service'] };
  let list = [guest];
  const started = Promise.withResolvers();
  const fired = Promise.withResolvers();
  const lifetime = createServiceLifetime({
    listGuests: async () => list,
    holdService: id => { events.push(['hold', id]); return () => events.push(['release', id]); },
    serviceStatus: () => 'stopped',
    createId: () => 'tick',
    persistPath: 'settings',
    warn: message => events.push(['warning', message]),
    proxyServiceRequest: async request => {
      if (request.method === 'GET') {
        events.push(['start', request.path]);
        await started.promise;
        throw Object.assign(new Error('offline'), { code: 'OFFLINE' });
      }
      const { at, ...payload } = JSON.parse(request.body);
      assert.equal(at % 1000, 0);
      events.push(['run', request.path, request.timeoutMs, request.idleStopMs, payload]);
      fired.resolve();
      return { status: 204, body: '' };
    },
  });
  try {
    await lifetime.reconcile();
    await lifetime.reconcile();
    assert.deepEqual(events, [['hold', 'clock'], ['start', '/health']]);
    started.resolve();
    await delay(0);
    await lifetime.reconcile();
    assert.equal(events.length, 3);
    list = [{ ...guest, service: { ...service, keepRunning: false, schedule: [
      { id: 'bad', cron: 'invalid' }, { id: 'test', cron: '* * * * * *', timezone: 'Europe/Kyiv' },
    ] } }];
    await lifetime.reconcile();
    const timeout = setTimeout(() => fired.reject(new Error('schedule not fired')), 4000);
    try { await fired.promise; } finally { clearTimeout(timeout); }
    list = [{ ...guest, enabled: false }];
    await lifetime.reconcile();
    lifetime.stop();
    list = [guest];
    await lifetime.reconcile();
    assert.deepEqual(events.map(([action]) => action), ['hold', 'start', 'warning', 'release', 'warning', 'run']);
    return events;
  } finally { lifetime.stop(); }
}
assert.deepEqual(await exercise(require.resolve('@openchamber/web/server/lib/guests/service-lifetime.js')),
  await exercise(resolve(reference, 'lib/guests/service-lifetime.js')));
console.log('Guest service holds, concurrent reconciliation, retry delay and real cron dispatch match');
