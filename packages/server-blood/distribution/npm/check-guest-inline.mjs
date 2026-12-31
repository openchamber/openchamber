import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const oracle = createRequire(resolve(reference, 'lib/guests/service.js'));
const express = oracle('express');
const { encodeServiceTransfer } = await import(pathToFileURL(oracle.resolve('@openchamber/sdk/schemas')).href);
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const inline = await load('inline-widgets');
  const { registerInlineWidgetRoutes } = await load('inline-widget-routes');
  const { registerGuestServiceTransferRoute } = await load('service-transfer-routes');
  const { extensionsPersistPath } = await load('persist');
  const root = await mkdtemp(join(tmpdir(), 'widget-http-'));
  const app = express();
  const calls = [];
  const installation = { storageId: 'clock-1', revision: 1 };
  const widget = { name: 'Time', args: ['city'], content: { path: '/time' } };
  const guest = { ...installation, id: 'clock', name: 'Clock', inlineWidgets: [widget], packageRoot: root,
    service: { entry: 'time.js' }, capabilityGrants: ['inlineWidgets', 'service'] };
  const args = { city: 'Kyiv' };
  const match = inline.declaredInlineWidget(guest, 'Time', args);
  assert.equal(match.widget, widget);
  assert.notEqual(match.guest, guest);
  assert.equal(match.guest.service, guest.service);
  assert.equal(inline.declaredInlineWidget(guest, 'Time', { town: 'Kyiv' }), null);
  assert.equal(inline.mayGuestDrawInlineWidgets({ ...guest, enabled: false }), false);
  assert.equal(inline.isInlineWidgetInstallation({ ...guest, revision: undefined }, { storageId: 'clock-1', revision: 0 }), true);
  const options = { persistPath: extensionsPersistPath(root), panelIdleStopMs: 200,
    loadGuest: async id => id === 'clock' ? guest : null };
  registerInlineWidgetRoutes(app, { ...options, callService: async request => {
    const { path, body, idleStopMs, headers, responseMax, timeoutMs } = request;
    calls.push({ path, body, idleStopMs, headers, responseMax, timeoutMs });
    return { status: path === '/time' ? 200 : 204, body: JSON.stringify({ parts: [{ text: '12:00' }] }) };
  } });
  registerGuestServiceTransferRoute(app, { ...options, surfaceViewerHeaders: () => null });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/guests/clock`;
  async function post(path, payload, binary = false) {
    const response = await fetch(`${base}/${path}?locale=uk`, { method: 'POST',
      headers: { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' },
      body: binary ? payload : JSON.stringify(payload) });
    return [response.status, await response.json()];
  }
  try {
    const content = 'inline-widgets/content';
    const action = 'inline-widgets/action';
    const body = { name: 'Time', args, installation };
    const answers = [
      await post(content, body),
      await post(content, { ...body, installation: { ...installation, revision: 2 } }),
      await post(action, { ...body, path: '/../' }),
      await post(action, { ...body, path: '/set', body: null }),
      await post('service/transfer', Buffer.from([1]), true),
      await post('service/transfer', Buffer.concat(encodeServiceTransfer({ path: '/time', method: 'GET' })), true),
    ];
    assert.deepEqual(answers.map(([status]) => status), [200, 404, 400, 200, 400, 400]);
    assert.equal(calls.length, 2);
    assert.equal(calls[0].headers['x-openchamber-locale'], 'uk');
    return { calls, answers };
  } finally {
    await new Promise(done => server.close(done));
    await rm(root, { force: true, recursive: true });
  }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest widget permissions, revision, identity, locale, service calls and binary transfer errors match');
