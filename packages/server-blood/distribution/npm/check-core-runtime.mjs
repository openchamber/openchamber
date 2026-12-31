import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2], 'build/server/lib/session-assist');
const { createSessionAssistRuntime, sessionAssistPatch } = await import(pathToFileURL(resolve(root, 'runtime.js')));
const previous = { openchamber: { assist: { recap: ' Earlier ', generatedAt: 4, replies: ['Yes'] } } };
assert.deepEqual(sessionAssistPatch(null)(previous), { openchamber: { assist: null, lastRecap: { recap: 'Earlier', generatedAt: 4 } } });
assert.deepEqual(sessionAssistPatch(null, 'revert')(previous), { openchamber: { assist: null, lastRecap: null } });
assert.equal(sessionAssistPatch(null, 'revert')({}), null);
const records = [
  { type: 'idle', id: 'm3', outcome: 'succeeded' },
  { type: 'assistant', id: 'm2', content: [{ type: 'text', text: 'Ready. Test it?' }], finish: 'stop', time: { completed: 3 } },
  { type: 'user', id: 'm1', text: 'Build it.' },
];
const limits = [];
const http = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  res.setHeader('content-type', 'application/json');
  if (url.pathname === '/api/session/ses_1') return res.end(JSON.stringify({ data: { id: 'ses_1', location: { directory: '/repo' } } }));
  if (url.pathname !== '/api/session/ses_1/message') return res.writeHead(404).end();
  limits.push(Number(url.searchParams.get('limit')));
  return res.end(JSON.stringify({ data: records, cursor: {} }));
});
http.listen(0, '127.0.0.1');
await once(http, 'listening');
const status = type => ({ type: 'session.status', properties: { sessionID: 'ses_1', status: { type } } });
const done = Promise.withResolvers();
const pending = [];
const saved = [];
const verdict = { workDone: true };
const runtime = createSessionAssistRuntime({
  quietMs: 1,
  getTargets: () => ({ recap: true, suggestion: true, workDone: true }),
  buildOpenCodeUrl: route => `http://127.0.0.1:${http.address().port}${route}`,
  getOpenCodeAuthHeaders: () => ({}),
  evaluateTurn: async input => {
    assert.equal(input.notificationReplyId, 'reply');
    input.onVerdict(verdict);
    return input.assist;
  },
  getSmallModelService: async () => ({
    describeSmallModel: async () => ({ inputCharBudget: 20000, inputTokenCap: null }),
    generateSmallModelText: async () => ({ text: '```json\n{"recap":"Built.","quote":"Test it?","replies":["Yes.","Ні."]}\n```' }),
  }),
  persistSessionAssist: (...args) => saved.push(args),
  onPendingChange(change) {
    pending.push(change);
    if (!change.pending) done.resolve();
  },
});
const timeout = setTimeout(() => done.reject(new Error('Assist did not settle')), 8000);
try {
  const result = runtime.processPayload(status('idle'), '/repo', 'reply');
  assert(runtime.hasLiveWork());
  assert.equal(await result, verdict);
  await done.promise;
  assert.equal(runtime.hasLiveWork(), false);
  assert.deepEqual(pending.map(change => [change.directory, change.pending]), [['/repo', true], ['/repo', false]]);
  assert.deepEqual(limits, [50, 8]);
  assert.equal(saved.length, 1);
  const assist = saved[0][2];
  assert.deepEqual({ ...assist, generatedAt: 0 }, {
    recap: 'Built.', suggestion: 'Yes.', replies: ['Yes.'], quote: 'Test it?', asked: true, forMessageID: 'm2', generatedAt: 0,
  });
  runtime.processPayload(status('busy'));
  runtime.processPayload(status('busy'));
  assert.deepEqual(saved.slice(1), [['ses_1', '/repo', null]]);
  runtime.onRevertCommitted('ses_1', '/other');
  assert.deepEqual(saved.at(-1), ['ses_1', '/other', null, 'revert']);
} finally {
  clearTimeout(timeout);
  runtime.stop();
  http.close();
  http.closeAllConnections();
}
console.log('Real SDK HTTP pagination, verdict identity, pending transitions, output filtering and retirement passed.');
