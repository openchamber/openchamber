import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
const dir = await mkdtemp(resolve(tmpdir(), 'goal-loop-'));
process.env.OPENCHAMBER_DATA_DIR = dir;
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/session-goal/${name}.js`)));
const express = createRequire(resolve(process.argv[3] || process.argv[2], 'package.json'))('express');
const app = express();
app.use(express.json());
const server = createServer(app);
const original = { id: 'g', status: 'active', objective: ' do it ', createdAt: 10 };
let goal = original;
const metadata = () => ({ openchamber: { goal } });
let messages = [];
const prompts = [];
const notices = [];
let loop;
try {
  const { normalizeMaxAutoTurns, parseGoalMetadata, createSessionGoalRuntime } = await load('runtime');
  const { registerSessionGoalRoutes } = await load('routes');
  assert.deepEqual([0, 3, 1.5, 200, 201, '3'].map(normalizeMaxAutoTurns), [20, 3, 20, 200, 20, 20]);
  assert.equal(parseGoalMetadata({ metadata: metadata() }).objective, 'do it');
  registerSessionGoalRoutes(app, { getMetadata: async () => ({ metadata: metadata() }) });
  app.get('/api/session/active', (_, res) => res.json({}));
  app.get('/api/session/s', (_, res) => res.json({ data: { id: 's', location: { directory: dir } } }));
  app.get('/api/experimental/job', (_, res) => res.json({ data: [] }));
  app.get('/api/session/s/message', (_, res) => res.json({ data: messages, cursor: null }));
  app.post('/api/session/s/prompt', (req, res) => { prompts.push(req.body.text); res.json({}); });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const route = `${base}/api/goals/objective/ses_test`;
  const put = goalId => fetch(route, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ goalId, content: 'check' }),
  });
  assert.equal((await put('stale')).status, 409);
  assert.equal((await put('g')).status, 200);
  assert.deepEqual(await (await fetch(route)).json(), { content: 'check' });
  assert.equal((await fetch(route, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(route)).status, 404);
  let checks = 0;
  loop = createSessionGoalRuntime({
    buildOpenCodeUrl: path => base + path, getOpenCodeAuthHeaders: () => ({}),
    idleQuietMs: 1, kickoffQuietMs: 1, recheckMs: 1,
    readSessionMetadata: async () => metadata(),
    async persistSessionGoal(id, path, next, guard) {
      assert.equal(id, 's');
      assert.equal(path, dir);
      assert.equal(guard(metadata()), true);
      goal = next;
    },
    emitGoalNotification: event => notices.push(event.status),
    getSmallModelService: async () => ({ async generateSmallModelText({ prompt }) {
      checks++;
      assert.match(prompt, /the answer/);
      return { text: '{"all_done":true,"remaining":false,"needs_user":false}', modelID: 'local', providerID: 'p' };
    } }),
  });
  async function run(fields, rows) {
    messages = rows;
    goal = { ...original, ...fields };
    await loop.notifyGoalChanged('s', dir, metadata());
    const timeout = AbortSignal.timeout(2500);
    while (loop.hasLiveWork()) await wait(5, undefined, { signal: timeout });
  }
  const answer = (id, created, input) => ({
    id, sessionID: 's', type: 'assistant', time: { created, completed: created + 1 },
    tokens: { input, output: 1, cache: { read: 2 } }, content: [{ type: 'text', text: 'the answer' }],
  });
  await run({ tokenBudget: 50 }, [answer('4', 40, 17), { id: '3', type: 'compaction', status: 'completed', time: { created: 30 } },
    answer('2', 20, 80), answer('1', 1, 50)]);
  assert.equal(goal.tokensCommitted, 30);
  assert.equal(goal.tokensUsed, 50);
  assert.equal(goal.status, 'budgetLimited');
  const truncated = { ...answer('2', 20, 80), finish: 'length' };
  await run({}, [truncated, { ...answer('1', 14, 1), finish: 'length' }]);
  assert.equal(goal.statusReason, 'repeated output truncation');
  await run({}, [truncated]);
  assert.equal(goal.turnsUsed, 1);
  assert.match(prompts[0], /<objective>\ndo it\n/);
  await run({}, [answer('3', 40, 125)]);
  assert.equal(goal.status, 'complete');
  assert.equal(checks, 1);
  await run({}, [{ id: '4', type: 'user' }]);
  assert.match(goal.statusReason, /no reply/);
  assert.deepEqual(notices, ['budgetLimited', 'blocked', 'complete', 'blocked']);
  assert.equal(prompts.length, 1);
  console.log('Goal routes, compaction, budget, truncation, continuation, audit and bounded retries passed.');
} finally {
  loop?.stop();
  server.close();
  server.closeAllConnections();
  await rm(dir, { recursive: true, force: true });
}
