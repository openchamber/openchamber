import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/${name}.js`)));
const { createPoolServer } = await load('pools/server');
const { createPoolRuntime } = await load('pools/runtime');
const { createPoolStore } = await load('pools/store');
const { WORKFLOW_PARKED } = await load('workflows/agent-session');
const { OpenChamberControlError } = await load('openchamber-control/error');
const dir = mkdtempSync(join(tmpdir(), 'pool-runtime-'));
const until = async check => {
  for (let i = 0; i < 400; i++) {
    const value = await check();
    if (value) return value;
    await new Promise(done => setTimeout(done, 10));
  }
  assert.fail(`Timed out: ${check}`);
};
const turns = new Map();
const posts = [];
const links = new Map();
const ended = [];
let hold;
const sessions = {
  async start(input) {
    const id = `ses_${input.title.split(' ')[1]}`;
    await input.onSession(id);
    await input.onPrompt(null);
    links.set(id, { kind: 'workflow-agent', poolId: input.runId, poolFence: input.requestId });
    return { sessionId: id, outcome: await turn(id, input) };
  },
  followUp: async input => { await input.onPrompt('idle'); return turn(input.sessionId, input); },
  attach: input => turn(input.sessionId, input),
  interrupt: async () => {}, sessionGone: async () => false, runsCommand: async () => false, runningJobs: async () => [{ id: 'job' }],
  readUsage: async () => ({ model: 'p/m', usage: { cost: 1, input: 2, output: 3, reasoning: 0, cacheRead: 0, cacheWrite: 0 } }),
  async postSynthetic(session, body) { await hold; posts.push({ session, body }); },
};
const turn = (id, input) => new Promise((done, fail) => {
  turns.set(id, { input, finish: text => done({ state: 'completed', text, errorMessage: '', idleId: 'idle' }) });
  input.signal.addEventListener('abort', () => { ended.push(input.signal.reason); fail(input.signal.reason); });
});
const client = { session: {
  active: async () => ({}),
  get: async ({ sessionID }) => ({ id: sessionID, location: { directory: dir }, metadata: links.has(sessionID) ? { openchamber: links.get(sessionID) } : {} }),
} };
const changed = [];
const workflows = { receiveAgentTurn: async () => false, pendingWorkflowNodes: async () => ['node'], shutdown: async () => {} };
const start = () => createPoolServer(dir, sessions, workflows, () => client, async () => ({}), (owner, row) => changed.push([owner, row.state]), () => ({ tokens: 9, cost: 2, updated: 1 }));
let server = start();
try {
  await assert.rejects(server.executeAction('squad.create', { squad: { goal: 'x', tasks: [] } }, 'lead'), error => error instanceof OpenChamberControlError && error.statusCode === 400);
  await assert.rejects(server.executeAction('squad.status', { squadId: 'squad_none' }, 'lead'), { statusCode: 403 });
  const bound = [];
  const made = await server.executeAction('squad.create', { squad: { goal: 'Ship', authority: 'local', approvedModels: ['p/m'], tasks: [
    { key: 'one', title: 'One build', brief: 'Build' }, { key: 'two', title: 'Two check', brief: 'Check', dependsOn: ['one'] },
  ] } }, 'lead', id => bound.push(id));
  const { squadId } = made;
  assert.deepEqual(bound, [`${squadId}#1`]);
  const one = await until(() => turns.get('ses_One'));
  const fence = one.input.requestId;
  const act = (action, squad, extra) => server.executeAction(action, { squad, poolFence: fence, ...extra }, 'ses_One');
  assert.deepEqual(await act('squad.knowledge', { knowledge: ['fact'] }), await act('squad.knowledge', {}));
  await assert.rejects(act('squad.close', {}), /Only the owner/);
  await assert.rejects(act('report.send', { state: 'waiting', summary: 'wait', waitingOn: ['nobody'] }, { squadId }), /neither a teammate/);
  assert.deepEqual(await act('report.send', { state: 'progress', summary: 'half' }, { squadId, poolReportId: 'r1' }), { accepted: true });
  assert.deepEqual(await act('report.send', { state: 'progress', summary: 'half' }, { squadId, poolReportId: 'r1' }), { accepted: true });
  const foreign = await act('squad.status', {});
  assert.equal(foreign.tasks[0].progress.summary, 'half');
  assert.equal('roles' in foreign, false);
  await server.executeAction('squad.message', { squadId, squad: { to: { task: 'one' }, text: 'Hurry' } }, 'lead');
  const nudge = await until(() => posts.find(row => row.session === 'ses_One' && row.body.text.includes('Hurry')));
  assert.match(nudge.body.id, /^msg_[a-f0-9]{40}$/);
  assert.equal(nudge.body.resume, true);
  await assert.rejects(server.executeAction('squad.message', { squadId, squad: { to: { task: 'none' }, text: 'x' } }, 'lead'), /No other worker/);

  await server.shutdown();
  assert.deepEqual(ended, [WORKFLOW_PARKED]);
  turns.clear();
  server = start();
  server.wake();
  const again = await until(() => turns.get('ses_One'));
  assert.equal(again.input.requestId, fence);
  assert.equal(again.input.text, undefined);
  await act('report.send', { state: 'done', outcome: 'pass', summary: 'built', evidence: ['log'] }, { squadId });
  await assert.rejects(act('report.send', { state: 'done', outcome: 'pass', summary: 'again', evidence: ['log'] }, { squadId }), { statusCode: 409 });
  await assert.rejects(act('squad.status', {}), /already accepted/);
  again.finish('');
  const two = await until(() => turns.get('ses_Two'));
  assert.match(two.input.text, /built/);
  assert.deepEqual(server.executing(`pool_${squadId.slice(6)}`), [{ sessionId: 'ses_Two', machine: undefined }]);
  const wanted = [`${squadId}/one`, `${squadId}/two`, `${squadId}#1`];
  const before = server.work('lead', wanted);
  await server.executeAction('report.send', { squadId, poolFence: two.input.requestId, squad: { state: 'done', outcome: 'pass', summary: 'checked', evidence: ['run'] } }, 'ses_Two');
  two.finish('');
  await until(async () => (await server.executeAction('squad.status', { squadId }, 'lead')).state === 'done');
  const final = await until(() => posts.find(row => row.session === 'lead'));
  const [row] = server.squads('lead').squads;
  assert.equal(server.squads('lead', row.pool.poolId).squads[0].status.done, 2);
  const result = await server.executeAction('squad.result', { squadId, squad: { view: 'unit' } }, 'lead');
  assert.deepEqual([...await server.pendingWorkflowNodes()], ['node']);
  const text = JSON.stringify({ before, after: server.work('lead', wanted), note: final.body.text, kind: final.body.metadata.kind, result: result.result, pace: result.pace,
    spent: row.status.tasks.map(task => task.spent), prompt: two.input.text });
  const clean = text.replaceAll(squadId.slice(6), 'id').replaceAll(two.input.requestId, 'fence').replace(/oc-squad-[a-f0-9]{32}/g, 'oc-squad').replace(/"at":\d+/g, '"at":0');

  const store = createPoolStore(dir);
  store.transaction(save => save({ ...store.get(row.pool.poolId), poolId: 'pool_bad', state: 'running', pid: process.pid }));
  store.close();
  const { openOrchestrator } = await load('orchestrator/database');
  const db = openOrchestrator(dir);
  db.run("UPDATE pools SET body=json_set(body,'$.limit',99) WHERE id='pool_bad'");
  db.close();
  const quiet = console.warn;
  const warnings = [];
  console.warn = (...args) => warnings.push(args[0]);
  const runtime = createPoolRuntime({ dataDir: dir, local: sessions, machines: () => null, postSynthetic: sessions.postSynthetic, enabled: async () => false, changed() {}, ownerDirectory: async () => dir });
  assert.equal(runtime.squads('lead').unread.length, 1);
  assert.equal(runtime.squads('lead').squads.length, 1);
  runtime.shutdown();
  console.warn = quiet;
  assert.ok(warnings.length > 0);
  assert.deepEqual(changed.at(-1), ['lead', 'done']);
  console.log(clean);
} finally { await server.shutdown(); rmSync(dir, { recursive: true, force: true }); }
