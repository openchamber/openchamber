import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const express = createRequire(resolve(reference, 'server.js'))('express');
const require = createRequire(resolve(consumer, 'consumer.mjs'));
const path = 'lib/nodes/guests.js';
async function exercise(file) {
  const { registerNodeGuestRoutes } = await import(pathToFileURL(file));
  const app = express();
  const trace = [];
  let allowed = true;
  let revoke = false;
  const { toPublicInlineWidgets } = await import(new URL('../guests/links.js', pathToFileURL(file)));
  const [widget] = toPublicInlineWidgets([{ name: 'Tracker', description: 'Issue', args: ['id'],
    triggers: { urls: { origin: 'https://tasks.example.org', identifier: 'key-number', item: ['/task/{id}'] } },
    widget: { parts: [{ text: 'Task {id}' }] }, content: { path: '/private' } }]);
  const item = { id: 'guest', storageId: 'original', name: 'Guest', icon: 'window', inlineWidgets: [widget],
    capabilities: { requested: [], granted: [] }, packageRoot: '/private' };
  const host = {
    want: id => trace.push(id), isKnown: async () => true,
    extensionChatPermissions: async () => ({ guest: { allowed, storageId: 'original' } }),
    setExtensionChatPermission: async (id, name, input) => { trace.push([id, name, input]); return true; },
    async request(id, { path, body, timeoutMs }) {
      trace.push([id, path, body?.toString(), timeoutMs]);
      if (revoke) allowed = false;
      const data = path === '/api/guests' ? { guests: [item, { id: 'skip' }] } : { ok: true };
      return { status: 200, headers: { 'content-type': 'Image/SVG+XML; charset=utf-8' }, body: Readable.from([JSON.stringify(data)]) };
    },
  };
  registerNodeGuestRoutes(app, { express, getHost: () => host, isHubCaller: async req => Boolean(req.headers.transit),
    fail: (res, error) => res.status(500).json({ error: error.message }) });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}/api/openchamber/nodes/abcdef123456/guests`;
  const post = (name, body, method = 'POST') => fetch(`${base}/guest/${name}`, {
    method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  try {
    const list = await (await fetch(base)).json();
    assert.equal(list.guests.length, 1);
    assert.deepEqual(list.guests[0].inlineWidgets, [widget]);
    assert.equal(list.guests[0].packageRoot, undefined);
    assert.equal((await fetch(base, { headers: { transit: '1' } })).status, 403);
    assert.equal((await fetch(`${base}/chat-permissions`)).status, 200);
    assert.equal((await post('chat-permission', { allowed: null }, 'PUT')).status, 200);
    const image = await post('file', { path: 'image.svg', logo: 'dark' });
    assert.equal(image.headers.get('x-openchamber-file-type'), 'image/svg+xml');
    assert.equal(image.headers.get('content-disposition'), 'attachment');
    assert.equal((await post('call?locale=en', { call: 'inline-widget-content', payload: { id: 1 } })).status, 200);
    assert.equal((await post('start-session', {})).status, 400);
    assert.equal((await post('generate', { prompt: 'local' })).status, 200);
    revoke = true;
    assert.equal((await post('generate', { prompt: 'local' })).status, 403);
    return { trace, list };
  } finally { server.close(); }
}
assert.deepEqual(await exercise(require.resolve(`@openchamber/web/server/${path}`)), await exercise(resolve(reference, path)));
console.log('Seven machine guest routes, widget projection, file headers and permission recheck match');
