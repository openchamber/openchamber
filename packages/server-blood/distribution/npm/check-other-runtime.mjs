import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const { createDispatchResultsRuntime } = await import(pathToFileURL(resolve(root, 'lib/dispatch-results/runtime.js')));
  const dataDir = await mkdtemp(join(tmpdir(), 'results-'));
  const snapshot = join(dataDir, 'dispatch-results.json');
  const messages = [];
  const routes = [];
  let connected = false;
  let events;
  let connection;
  let detached = 0;
  const globalEventHub = {
    subscribeEvent(callback) { events = callback; return () => detached++; },
    subscribeStatus(callback) { connection = callback; return () => detached++; },
    isConnected: () => connected,
  };
  const records = [
    { type: 'idle', id: 'end', time: { created: 8 }, outcome: 'succeeded' },
    { type: 'assistant', id: 'reply', time: { created: 7 }, content: [{ type: 'text', text: 'answer' }] },
    { type: 'user', id: 'user', time: { created: 6 } },
    { type: 'idle', id: 'base', time: { created: 1 }, outcome: 'succeeded' },
  ];
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    routes.push([req.method, url.pathname, url.search]);
    res.setHeader('content-type', 'application/json');
    if (url.pathname === '/api/session/active') return res.end('{}');
    if (url.pathname.endsWith('/message')) return res.end(JSON.stringify({ data: records, cursor: {} }));
    if (url.pathname === '/api/session/child') return res.end(JSON.stringify({ title: ' Child ' }));
    if (url.pathname === '/api/session/other') return res.end(JSON.stringify({
      title: 'Other', permissions: [{ action: 'openchamber_report', effect: 'allow' }],
      metadata: { openchamber: { kind: 'operator-child', parentID: 'parent', report: { at: 7, state: 'done', summary: 'Finished' } } },
    }));
    if (url.pathname === '/api/session/parent/synthetic') {
      let raw = '';
      for await (const part of req) raw += part;
      const { id, ...body } = JSON.parse(raw);
      assert.match(id, /^msg_[a-zA-Z0-9]+$/);
      messages.push(body);
      return res.end('{}');
    }
    res.statusCode = 404;
    res.end('{}');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const options = { globalEventHub, dataDir, quietMs: 5, now: () => 1711100000000, settleRecheckMs: 5000,
    buildOpenCodeUrl: route => `http://127.0.0.1:${server.address().port}${route}`, getOpenCodeAuthHeaders: () => ({}) };
  let runtime = createDispatchResultsRuntime(options);
  const waitUntil = async condition => {
    for (let i = 0; i < 250; i++) {
      if (condition()) return;
      await sleep(10);
    }
    assert.fail(JSON.stringify({ messages, routes, pending: runtime.pending() }));
  };
  try {
    await writeFile(snapshot, 'bad-json');
    await runtime.load();
    assert.equal(await readFile(`${snapshot}.corrupt-${options.now()}`, 'utf8'), 'bad-json');
    const child = { sessionId: 'child', parentSessionId: 'parent', dispatchedAt: 4, afterIdleId: 'base' };
    await assert.rejects(runtime.register({ ...child, sessionId: 'parent' }), /itself/);
    await assert.rejects(runtime.register({ ...child, dispatchedAt: -2 }), /timestamp/);
    const { id } = await runtime.register(child);
    const pending = runtime.pending()[0];
    assert.equal(pending.id, id);
    assert.equal(pending, runtime.pending()[0]);
    await runtime.noteParentMessage({ ...child, prompt: { id: 'user' } });
    await runtime.flush();
    runtime.stop();
    runtime = createDispatchResultsRuntime(options);
    runtime.start();
    await runtime.load();
    assert.equal(runtime.pending()[0].asked[0].id, 'user');
    connected = true;
    connection({ type: 'connect' });
    await waitUntil(() => messages.length && !runtime.pending().length);
    await runtime.flush();
    assert.equal(messages[0].metadata.state, 'completed');
    assert.match(messages[0].text, /answer/);
    await runtime.register({ ...child, sessionId: 'other', follow: true });
    await waitUntil(() => messages.length === 2 && runtime.pending()[0]?.afterIdleId === 'end');
    await runtime.flush();
    assert.equal(messages[1].metadata.status, 'done');
    assert.equal(runtime.pending()[0].completedAssignment, true);
    connected = false;
    events({ translated: () => [{ type: 'session.deleted', properties: { sessionID: 'parent' } }] });
    await runtime.flush();
    assert.deepEqual(runtime.pending(), []);
    assert.deepEqual(JSON.parse(await readFile(snapshot, 'utf8')).entries, []);
    runtime.stop();
    assert.equal(detached, 2);
    return messages;
  } finally {
    runtime.stop();
    server.closeAllConnections();
    server.close();
    await rm(dataDir, { recursive: true, force: true });
  }
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Dispatch restore, reconnect, real HTTP delivery, follow cursor, parent deletion and hub teardown match');
