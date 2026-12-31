import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
const root = resolve(process.argv[2], 'lib/message-queue');
const { createMessageQueueRuntime, parseQueuedItemInput } = await import(join(root, 'runtime.js'));
const { registerMessageQueueRoutes } = await import(join(root, 'routes.js'));
const dataDir = await mkdtemp(join(tmpdir(), 'queue-consumer-'));
const path = join(dataDir, 'message-queue.json');
const id = 'ses_test';
const cfg = { providerID: 'p', modelID: 'm' };
const message = content => ({ content, sendConfig: cfg });
const task = { projectId: 'p', taskId: 't', scheduled: true, taskName: 'task' };
const log = [];
const options = { dataDir, now: () => 12345678, globalEventHub: { isConnected: () => false },
  onScheduledTaskResult: (value, status, cause) => log.push([value, status, cause]),
  broadcastGlobalUiEvent: e => log.push([e.type, e.properties.revision, e.properties.session.items.map(item => item.text)]) };
const queue = createMessageQueueRuntime(options);
const restored = createMessageQueueRuntime(options);
let sender;
try {
  assert.equal(queue.load(), queue.load());
  const metadata = { openchamberContext: { text: ' first\nsecond' } };
  const input = { ...message('\nA\n'), context: [{ kind: 'context', text: 'ctx', metadata }], goal: { tokenBudget: 10 } };
  assert.equal(parseQueuedItemInput(input).context[0].metadata, metadata);
  assert.throws(() => parseQueuedItemInput({ ...input, goal: null }), TypeError);
  await assert.rejects(queue.enqueue('s', 'd', input), TypeError);
  const a = await queue.enqueue(id, ' /repo ', input, 'firstKey');
  assert.equal(a.session.items[0].contextPreview, 'first...');
  assert.equal((await queue.enqueue(id, '/repo', input, 'firstKey')).itemId, a.itemId);
  const b = await queue.enqueue(id, '/repo', message('B'));
  await assert.rejects(queue.reorder(id, [b.itemId, b.itemId]), TypeError);
  await queue.reorder(id, [b.itemId, a.itemId]);
  await queue.cancelEnqueue(id, 'abortKey');
  assert.equal((await queue.enqueue(id, '/repo', input, 'abortKey')).itemId, null);
  const scheduled = await queue.enqueue(id, '/repo', { content: 'task', scheduledTask: task });
  await assert.rejects(queue.enqueue('other', '/repo', { content: 'task', scheduledTask: task }), { status: 409 });
  await assert.rejects(queue.take(id, scheduled.itemId), { status: 409 });
  await queue.flush();
  assert.equal((await stat(path)).mode & 0o777, 0o600);
  const data = JSON.parse(await readFile(path, 'utf8'));
  data.sessions[id].items.unshift({ id: 'broken' });
  await writeFile(path, JSON.stringify(data));
  await restored.load();
  assert.deepEqual(restored.snapshot(), queue.snapshot());
  assert.deepEqual((await restored.takeAll(id)).items.map(item => item.text), ['B', 'A']);
  restored.processPayload({ type: 'session.updated', properties: { info: { id, directory: '/new', projectID: 'p' } } });
  assert.equal(restored.sessionSnapshot(id).directory, '/new');
  await restored.cancelScheduledTask('p', 't');
  await restored.flush();
  assert.equal(restored.hasLiveWork(), false);
  const handlers = new Map();
  registerMessageQueueRoutes(Object.fromEntries(['get', 'post', 'put', 'delete'].map(method => [method, (route, fn) => handlers.set(method + route, fn)])), restored);
  assert.equal(handlers.size, 8);
  const res = { status(code) { this.code = code; return this; }, json(value) { log.push([this.code, value]); } };
  await handlers.get('post/api/message-queue/sessions/:sessionId/items')({ params: { sessionId: id }, body: { item: { scheduledTask: task } } }, res);
  assert.equal(res.code, 400);
  let release;
  let entered;
  const ready = new Promise(done => { entered = done; });
  sender = createMessageQueueRuntime({ ...options, globalEventHub: {}, dispatchQuietMs: 1,
    getOpenCodeAuthHeaders: () => ({}), buildOpenCodeUrl: route => `http://localhost${route}`,
    beforeScheduledTaskSend: async () => { entered(); await new Promise(done => { release = done; }); },
    fetchImpl: async (url, init) => {
      const { pathname } = new URL(url);
      log.push([pathname, init.body]);
      return Response.json(pathname.endsWith('/message') ? { data: [], cursor: null } : {});
    } });
  await sender.enqueue(id, '/repo', { content: 'task', scheduledTask: task });
  await Promise.race([ready, sleep(1500, undefined, { ref: true })]);
  assert.ok(release);
  await sender.cancelScheduledTask('p', 't');
  release();
  for (let n = 0; sender.hasLiveWork() && n < 100; n++) await sleep(10);
  await sender.flush();
  assert.equal(sender.hasLiveWork(), false);
  assert(log.some(row => row[1] === 'failed' && row[2] === 'Scheduled task was cancelled'));
  await sender.enqueue(id, '/repo', message('deliver'));
  for (let n = 0; sender.hasLiveWork() && n < 100; n++) await sleep(10);
  await sender.flush();
  assert.equal(sender.hasLiveWork(), false);
  assert(log.some(row => row[0] === '/api/session/ses_test/prompt' && JSON.parse(row[1]).text === 'deliver'));
  console.log(JSON.stringify(log));
} finally {
  for (const runtime of [queue, restored, sender]) { runtime?.stop(); await runtime?.flush(); }
  await rm(dataDir, { recursive: true, force: true });
}
