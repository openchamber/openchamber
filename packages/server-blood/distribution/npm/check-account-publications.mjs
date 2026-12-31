import assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fsPromises from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/share-pages', `${name}.js`))
  : `@openchamber/web/server/lib/share-pages/${name}.js`);
const { registerSharePageRoutes, registerReceivedPageRoutes } = await load('routes');
const { createWalkthroughPublications } = await load('walkthroughs');
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const dataDir = await fsPromises.mkdtemp(path.join(tmpdir(), 'publications-'));
const app = express();
const id = 'a'.repeat(22);
const base = 'https://share.example.test';
let invalid = false;
let closed = 0;
const publications = createWalkthroughPublications({
  fsPromises, path, dataDir, now: () => 10, resolveRelayBase: async () => base,
  relay: {
    async publish(_, blob) {
      assert.equal(blob[0], 1);
      return { id, url: `${base}/w/${id}${invalid ? '?wrong' : ''}` };
    },
    async states() { return [{ id, status: 'locked' }]; },
    async close() { closed++; return { id, closed: true }; },
    async update() { return { id }; },
  },
});
registerSharePageRoutes(app, { publications });
registerReceivedPageRoutes(app, { register: async url => ({ url }) });
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const root = `http://127.0.0.1:${server.address().port}/api/openchamber`;
  const statuses = [];
  async function post(data, status = 200, route = '/share-pages/walkthrough') {
    const res = await fetch(root + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const value = await res.json();
    assert.equal(res.status, status);
    statuses.push(res.status);
    return value;
  }
  assert.equal((await post({ url: 'link' }, 200, '/received-pages')).url, 'link');
  await post({ archived: 'false' }, 400, '/received-pages/id/archive');
  const input = { action: 'create', scope: 'test', title: 'Title', html: 'Hello', access: 'pin', hours: 1 };
  await post({ ...input, hours: 5 }, 400);
  const first = (await post(input)).publication;
  assert.match(first.pin, /^\d{6}$/);
  await post(input, 409);
  const read = { scope: 'test', action: 'read' };
  assert.equal((await post(read)).publication.locked, true);
  const updated = (await post({ ...input, action: 'update', id, title: 'New' })).publication;
  assert.equal(updated.url, first.url);
  assert.equal(updated.pin, first.pin);
  await post({ ...read, action: 'revoke', id });
  assert.equal((await post(read)).publication, null);
  invalid = true;
  await post(input, 502);
  assert.equal(closed, 2);
  process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
  await post(input, 403);
  console.log(JSON.stringify({ statuses, closed, expiresAt: first.expiresAt }));
} finally {
  delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
  server.close();
  await fsPromises.rm(dataDir, { recursive: true, force: true });
}
