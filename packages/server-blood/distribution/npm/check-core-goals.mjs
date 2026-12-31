import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `build/server/lib/session-goal/${name}.js`)));
const home = await mkdtemp(resolve(tmpdir(), 'goal-test-'));
process.env.OPENCHAMBER_DATA_DIR = home;
try {
  const audit = await load('audit');
  const { createGoalAudit } = await load('audit-runner');
  const { createSessionGoal, buildGoalIntroText } = await load('create');
  const { readObjective } = await load('objectives');
  const { buildContinuationPrompt } = await load('continuation');
  const { createGoalRecovery } = await load('recovery');
  const events = await load('events');
  const objective = 'Test <a> & <b>';
  const input = { objective, answer: 'Begin'.repeat(2001) };
  const data = [audit.buildJevAuditRequest(input), audit.smallModelAuditRequest(input), buildGoalIntroText(50),
    buildContinuationPrompt({ objective, tokensUsed: 71, tokenBudget: 50 })];
  assert.equal(audit.readJevAnswers({}), null);
  assert.equal(audit.readSmallModelAnswers('{"all_done":true}'), null);
  assert.equal(audit.decideProgress({ all_done: 1, remaining: 0, needs_user: 0.5 }), 'blocked');
  const request = { objective, assistantText: 'done', directory: home, lastAssistantInfo: { sessionID: 's' }, lifecycle: new AbortController().signal };
  let generated = 0;
  const options = {
    classifierEndpoint: async () => null, getChecker: () => 'classifier', getAuditTimeoutMs: () => 2000,
    getSmallModelService: async () => ({ async generateSmallModelText({ signal }) {
      generated++;
      signal.throwIfAborted();
      return { text: 'result: {"all_done":true,"remaining":false,"needs_user":false}', providerID: 'p', modelID: 'm' };
    } }),
  };
  const check = createGoalAudit(options);
  assert.equal((await check(request)).verdict, 'complete');
  assert.equal(await check({ ...request, lifecycle: AbortSignal.abort() }), null);
  assert.equal(generated, 1);
  const classifier = createGoalAudit({
    ...options, classifierEndpoint: async () => ({ model: 'local' }),
    jev: { ask: async () => ({ answers: { all_done: { noul: 1 }, remaining: { noul: 0.5 }, needs_user: { noul: 0 } } }) },
  });
  assert.equal((await classifier(request)).verdict, 'continue');
  assert.equal(generated, 1);
  let saved;
  const sessionID = 'session_goal_1';
  const create = { objective, directory: home, sessionID, persistSessionGoal: (_id, _dir, row) => { saved = row; } };
  const goal = await createSessionGoal(create);
  assert.equal(goal, saved);
  assert.equal(goal.objectiveFile, true);
  assert.equal(await readObjective(sessionID), objective);
  let warnings = 0;
  const inline = await createSessionGoal({ ...create, sessionID: '../invalid', onWarning: () => warnings++ });
  assert.equal(inline.objective, objective);
  assert.equal(warnings, 1);
  const armed = [];
  const session = { id: 'a', location: { directory: '/test' } };
  const recovery = createGoalRecovery({
    fetchSessions: async () => ({ data: [null, { id: 'tracked' }, session, { id: 'b' }] }),
    canRun: () => true, isTracked: id => id === 'tracked', isActiveGoal: row => row === session,
    arm: (...args) => armed.push(args), warn: assert.fail,
  });
  await recovery.recover();
  recovery.cancel();
  assert.deepEqual(armed, [['a', '/test']]);
  const properties = { sessionID: 's', aborted: true, info: { id: 's', directory: '/test', type: 'idle' } };
  assert.deepEqual(events.extractSessionStatus({ type: 'session.status', properties }), { sessionId: 's', type: 'idle', directory: '/test' });
  assert.deepEqual(events.extractAbortedAssistant({ type: 'session.idle', properties }), { sessionId: 's' });
  assert.equal(events.extractArchivedSession({ type: 'session.archived', properties }), 's');
  assert.equal(events.extractSessionUpdate({ type: 'session.updated', properties }).directory, '/test');
  assert.equal(events.isArchivedSession({ time: { archived: 1 } }), true);
  console.log(createHash('sha256').update(JSON.stringify(data)).digest('hex'));
} finally { await rm(home, { recursive: true, force: true }); }
