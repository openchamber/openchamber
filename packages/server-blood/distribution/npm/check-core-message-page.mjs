import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/opencode/${name}.js`)));
const shells = await load('message-shells');
const { registerMessageRoutes } = await load('message-routes');
const express = createRequire(resolve(process.argv[3], 'package.json'))('express');
const keep = shells.parsePartShellsHeader(' v1, cold-window, whole,whole');
assert.equal(keep.size, 2);
assert.equal(shells.parsePartShellsHeader(['v1']), null);
const part = { type: 'file', native: { id: 1 } };
const tool = (name, text) => ({
  type: 'tool', name, native: { exit: 0, private: true },
  state: { status: 'completed', content: [{ type: 'text', text }], metadata: { output: 'secret', tag: 1 } },
});
const data = Array.from({ length: 120 }, (_, i) => ({ id: String(i), type: i % 11 === 0 ? 'user' : 'assistant' }));
data[100].type = 'synthetic';
data[0].content = [part, tool('log', '🎲'), tool('whole', 'full'), tool('ns.edit:2', 'code'),
  tool('execute', '{"schemaVersion":1,"ok":true,"action":"workflow.run"}'),
  tool('openchamber', '{"schemaVersion":1,"ok":false,"action":"session.create"}')];
const page = { data, cursor: { prev: 'previous' } };
const result = shells.shellMessagePage(page, keep, { limit: '200' });
assert.equal(result.data.length, 101);
assert.equal(result.cursor.prev, 'previous');
assert.deepEqual(JSON.parse(Buffer.from(result.cursor.next, 'base64url')), { id: '100', order: 'desc', direction: 'next' });
const parts = result.data[0].content;
assert.equal(parts[0], part);
assert.deepEqual(parts[1].native, { exit: 0 });
assert.deepEqual(parts[1].state.metadata, { tag: 1, openchamberContentShell: { chars: 2 } });
for (const i of [2, 3, 4]) assert.equal(parts[i].state, data[0].content[i].state);
assert.deepEqual(parts[5].state.metadata.openchamberContentShell.envelope, { ok: false, action: 'session.create' });
assert.equal(shells.shellMessagePage(page, keep, { limit: '200', cursor: '' }).data.length, 120);
assert.equal(data[0].content[1].state.metadata.output, 'secret');
const app = express();
const calls = [];
registerMessageRoutes(app, {
  timeoutMs: 2000, chatReplies: {
    has: id => id === 'lead', get: (sessionID, id) => ({ sessionID, id }),
    page(owner, value) { calls.push(owner); return { ...value, merged: true }; },
  },
  getRequestUpstreamPath: async req => req.originalUrl,
  async fetchSessionListPayload(path, { req, signal }) {
    assert.equal(req.originalUrl, path);
    signal.throwIfAborted();
    const ok = !path.includes('fail');
    return { upstream: { ok, status: ok ? 200 : 502, headers: new Headers() }, contentType: 'application/json',
      isJson: true, payload: page, bodyText: 'upstream failure' };
  },
  sessionReadFailed: (_req, _res, next, _op, error) => next(error),
});
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const get = (suffix, headers) => fetch(`http://127.0.0.1:${server.address().port}/api/session/${suffix}`, { headers });
  assert.equal((await get('other/message')).status, 404);
  assert.equal((await (await get('lead/message/a_published_b')).json()).data.id, 'a_published_b');
  const headers = { [shells.PART_SHELLS_HEADER]: 'v1,cold-window' };
  const merged = await (await get('lead/message?limit=200', headers)).json();
  assert.equal(merged.merged, true);
  assert.equal(merged.data.length, 101);
  const failed = await get('fail/message', headers);
  assert.equal(failed.status, 502);
  assert.equal(await failed.text(), 'upstream failure');
  assert.deepEqual(calls, ['lead']);
} finally {
  server.closeAllConnections();
  server.close();
}
console.log('message projection, envelope, cursor, reply merge, passthrough and upstream failure passed');
