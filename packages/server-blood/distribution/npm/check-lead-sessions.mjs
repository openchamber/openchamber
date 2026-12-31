import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const { createReviewSessions, reviewCallback } = await load('session-lead/review-session');
const { REVIEW_AGENT, REVIEW_SYSTEM, reviewPermissions } = await load('opencode/review-plugin');
const trace = [];
let sessions;
let mode = 'ok';
const expired = id => ({ id, agent: REVIEW_AGENT, metadata: { hidden: true, openchamber: { kind: 'lead-review', expires: 1 } } });
const cleaned = Promise.withResolvers();
const server = createServer(async (req, res) => {
  const path = req.url;
  trace.push(`${req.method} ${path}`);
  const reply = data => res.end(JSON.stringify({ data }));
  if (path === '/api/plugin') return reply(['enabled']);
  if (path === `/api/agent/${REVIEW_AGENT}`) return reply({ id: REVIEW_AGENT, hidden: true, system: REVIEW_SYSTEM });
  if (path === '/api/session') {
    let body = '';
    for await (const chunk of req) body += chunk;
    const { permissions, model, metadata } = JSON.parse(body);
    assert.deepEqual(permissions, reviewPermissions);
    assert.equal(metadata.hidden, true);
    assert.equal(metadata.openchamber.kind, 'lead-review');
    if (mode === 'variant') model.variant = 'other';
    return reply({ id: 'private', agent: REVIEW_AGENT, model });
  }
  if (path.endsWith('/prompt')) {
    const handle = (tool, input) => sessions.handle(reviewCallback.parse({ sessionID: 'private', tool, input }));
    assert.equal(handle('review_read', { read: 'reports' }).readsLeft, 4);
    assert.equal(handle('review_submit', { recommendations: [{}] }).accepted, false);
    assert.equal(handle('review_submit', { recommendations: [] }).accepted, true);
    assert.equal(handle('review_submit', { recommendations: [] }).accepted, false);
  }
  if (path.endsWith('/active')) return reply({});
  if (path.endsWith('/message')) return reply([{ type: 'assistant', finish: 'stop', content: [] }, { type: 'idle', outcome: 'success' }]);
  if (path.endsWith('/old')) {
    if (req.method === 'GET') return reply(expired('old'));
    cleaned.resolve();
  }
  return reply(null);
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const controller = new AbortController();
try {
  sessions = createReviewSessions({ buildOpenCodeUrl: path => `http://127.0.0.1:${server.address().port}${path}`, getOpenCodeAuthHeaders: () => ({}), hide: id => trace.push('hide ' + id) });
  const context = { prompt: 'Review', read: input => JSON.stringify(input), accept: value => value };
  const target = { model: 'test/model', variant: 'v', directory: '/test' };
  assert.deepEqual(await sessions.run(target, context, controller.signal), { recommendations: [] });
  assert.equal(sessions.handle({ sessionID: 'private' }), undefined);
  mode = 'variant';
  await assert.rejects(sessions.run(target, context, controller.signal), /variant unavailable/);
  assert.deepEqual(trace.slice(-2), ['POST /api/session/private/interrupt', 'DELETE /api/session/private']);
  sessions.connect(controller.signal);
  sessions.observe({ id: 'public' });
  sessions.observe(expired('old'));
  const timer = setTimeout(() => cleaned.reject(new Error('cleanup timeout')), 3000);
  try { await cleaned.promise; } finally { clearTimeout(timer); }
  assert.deepEqual(trace.slice(-2), ['GET /api/session/old', 'DELETE /api/session/old']);
  console.log(JSON.stringify(trace));
} finally { controller.abort(); server.close(); server.closeAllConnections(); }
