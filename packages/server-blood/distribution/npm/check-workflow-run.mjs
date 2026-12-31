import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const servers = process.argv.slice(2).map(server => path.resolve(server));
assert.equal(servers.length, 2, 'Pass the installed server and the reference server');
const names = ['agent-session', 'machine-agents', 'runtime', 'services', 'routes',
  'engine/agent-runner', 'engine/execution', 'engine/questions', 'engine/report'];
const outcome = async run => {
  try { return { value: await run() }; } catch (error) {
    return { name: error.name, message: error.message, status: error.statusCode, code: error.code };
  }
};
const script = body => `export const meta = { name: 'job', description: 'Job', args: { n: { type: 'number' } } }\n${body}\n`;

async function exercise(server) {
  const load = name => import(pathToFileURL(path.join(server, 'lib/workflows', `${name}.js`)));
  const modules = Object.fromEntries(await Promise.all(names.map(async name => [name, await load(name)])));
  const seen = {};
  seen.exports = Object.fromEntries(names.map(name => [name, Object.entries(modules[name])
    .map(([key, value]) => [key, Object.prototype.toString.call(value), value.length ?? null]).sort()]));
  assert.equal(modules.runtime.summarizeRun, modules['engine/report'].summarizeRun);
  assert.equal(modules.runtime.lightenWorkflowRun, modules['engine/report'].lightenWorkflowRun);

  const { reportText, truncate, summarizeRun, lightenWorkflowRun } = modules['engine/report'];
  const agent = (key, state, more) => ({ key, label: key, phase: null, state, prompt: 'p', schema: {}, ...more });
  const base = { id: 'wf_abcdefgh', version: 2, name: 'a "b" <c>', description: '', directory: '/d', parentSessionId: null, script: 's',
    attempt: 1, createdAt: 1, currentPhase: null, phases: [], steps: [], questions: [], logs: Array.from({ length: 25 }, (_, at) => ({ at, message: '' })),
    agents: [agent('x', 'completed', { result: `${'y'.repeat(399)}😀tail`, model: 'a', modelUsed: null, node: { nodeId: 'n', name: 'm', directory: '/nodes/n/d' } }),
      agent('z', 'failed', { error: 'bad' }), agent('q', 'completed', { result: { deep: ['\ud800'] } })] };
  const outcomes = ['merged', 'draft', 'skip', 'push', 'red', 'waiting', 'push'].map((stage, i) => [i + 1, stage]);
  const runs = [{ state: 'completed', result: 'r'.repeat(50_001) }, { state: 'completed', result: '\ud800' }, { state: 'completed' },
    { state: 'completed', result: null }, { state: 'failed' }, { state: 'failed', error: '' }, { state: 'stopped', version: 1 },
    { state: 'stopped', error: 'why' }, { state: 'declined' }, { state: 'completed', result: 1, round: { plan: [], outcomes } }, { state: 'completed', round: { outcomes: [] } }]
    .map(more => ({ ...base, ...more }));
  seen.reports = runs.map(run => [reportText(run), summarizeRun(run), lightenWorkflowRun(run)]);
  seen.keys = [Object.keys(summarizeRun(runs[0])), Object.keys(summarizeRun(runs[0]).agents[0]), Object.keys(lightenWorkflowRun(runs[0]))];
  seen.cut = [truncate('😀😀', 1), truncate('ab', 2), truncate('', 0)];

  const { readQuestionAnswer, askKey, questionPageId } = modules['engine/questions'];
  seen.answers = [];
  for (const choices of [null, ['a', 'b']]) {
    for (const input of [{}, { note: ' n ' }, { choice: ' a ' }, { choice: 'c' }, { choice: 'a', note: 'n' }, { choice: 1, note: 2 }, { note: 'x'.repeat(5001) }]) {
      seen.answers.push(await outcome(() => readQuestionAnswer({ choices }, input)));
    }
  }
  seen.ids = [askKey({ question: 'q', choices: ['a'], occurrence: 2 }), questionPageId({ id: 'r', origin: 'panel' }, 'k'), questionPageId({ id: 'r' }, 'k')];

  const { fileCarried } = modules['engine/execution'];
  const filed = { agents: [1], steps: [], questions: [], carried: { agents: [2], steps: [3], questions: [4] } };
  seen.filed = [fileCarried(filed), fileCarried(filed), filed];

  const sessions = modules['agent-session'];
  const rules = [{ action: '*', resource: '*.env', effect: 'ask' }, { action: 'gre*', resource: 'x', effect: 'allow' }, { action: 'edit', resource: '*', effect: 'allow' }];
  seen.rules = sessions.readOnlyAgentRules(rules, ['openchamber']);
  const stopped = new sessions.WorkflowAgentStopped();
  seen.stopped = [stopped.name, stopped.message, stopped instanceof Error, sessions.WORKFLOW_PARKED];

  const machine = modules['machine-agents'];
  const start = { runId: 'r', agentKey: 'k', directory: '/d', requestId: 'q', title: 't', text: 'x' };
  const parsed = input => {
    const result = machine.machineAgentRequestSchema.safeParse(input);
    return result.success ? result.data : result.error.issues;
  };
  seen.requests = [start, { ...start, title: 'x'.repeat(201) }, { ...start, schema: [] }, { ...start, schema: { type: 'object' } }]
    .map(input => parsed({ action: 'workflow-agent.start', input })).concat(parsed({ action: 'other', input: {} }));
  seen.turnKeys = [machine.agentTurnKey('s', null), machine.agentTurnKey('s', 'i'), machine.MACHINE_AGENT_PATH, machine.REARM_MS, machine.SLOT_RETRY_MS];

  const calls = [];
  const schema = { type: 'string' };
  const answers = { 'workflow-agent.start': { sessionId: 's', afterIdleId: null }, 'workflow-agent.usage': { gone: true, read: null } };
  const router = machine.createWorkflowAgentRouter({ local: { postOnly: 1 }, machines: () => ({
    candidates: async () => [], drain: id => calls.push(['drain', id]),
    call: async (id, request) => {
      calls.push([id, request]);
      if (request.input.schema) assert.equal(request.input.schema, schema);
      return answers[request.action];
    },
  }) });
  const directory = '/nodes/a1b2c3d4e5f6/home/u';
  const signal = new AbortController().signal;
  const turn = { state: 'completed', text: 'ok', errorMessage: '' };
  const remote = { directory, runId: 'r', agentKey: 'k', requestId: 'q', schema, title: 't', text: 'x', signal, admission: { team: { authority: 'a' } },
    onSession: id => calls.push(['session', id]), onPrompt: id => calls.push(['prompt', id]), readDelivered: () => turn };
  const answer = await router.start(remote);
  assert.equal(answer.outcome, turn);
  seen.router = [answer, await router.sessionGone({ directory, sessionId: 's', signal }), await router.readUsage({ directory, sessionId: 's' }),
    await outcome(() => router.start({ ...remote, runId: undefined })), await outcome(() => router.followUp({ ...remote, requestId: undefined })), Object.keys(router).sort(), calls];

  seen.runtime = await playRuns(server, modules.runtime.createWorkflowRuntime);
  return seen;
}

async function playRuns(server, createWorkflowRuntime) {
  const { createWorkflowRunStore } = await import(pathToFileURL(path.join(server, 'lib/workflows/store.js')));
  const { lightenWorkflowRun } = await import(pathToFileURL(path.join(server, 'lib/workflows/runtime.js')));
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workflow-run-'));
  const settled = new Map();
  const posts = [];
  const shown = [];
  const turn = text => ({ state: 'completed', text, errorMessage: '' });
  const texts = ['not json', '{"ok":true}'];
  const agentSessions = {
    async start(input) {
      await input.onSession(`s-${input.title}`);
      await input.onPrompt?.(null);
      return { sessionId: `s-${input.title}`, outcome: input.schema ? turn(texts.shift()) : turn(`did ${input.text}`) };
    },
    followUp: async () => turn(texts.shift()),
    interrupt: async () => {}, readUsage: async () => null, sessionGone: async () => false, createSession: async () => 'owner',
  };
  const runtime = createWorkflowRuntime({
    store: createWorkflowRunStore({ fsPromises: fs, path, dataDir, lighten: lightenWorkflowRun }), agentSessions, fsPromises: fs, path, now: () => 1000,
    postSynthetic: async (session, body) => {
      posts.push([session, { ...body, id: '', text: body.text.replaceAll(body.metadata.runId, 'RUN'), metadata: { ...body.metadata, runId: 'RUN' } }]);
      settled.get(body.metadata.runId)?.();
    },
    onQuestionChange: change => {
      shown.push([change.type, change.title, change.restored]);
      if (change.type === 'waiting') queueMicrotask(() => runtime.answer({ runId: change.callId.split(':')[1], key: change.callId.split(':')[2], choice: 'yes' }));
    },
  });
  const scope = { sessionId: 'parent', directory: dataDir };
  const act = (name, input, as = scope) => outcome(() => runtime.executeAction(name, input, as));
  try {
    const seen = [];
    for (const [name, input, as] of [['workflow.run', {}], ['workflow.run', { script: 'x', name: 'y' }], ['workflow.run', { script: 'nope(' }],
      ['workflow.run', { script: script('return 1'), args: { n: 'x' } }], ['workflow.run', { script: script('return 1'), args: '{bad' }],
      ['workflow.run', { script: script('return 1'), roundPlan: [] }], ['workflow.status', {}], ['workflow.status', { runId: 'wf_missing00000000' }],
      ['workflow.answer', { answer: 1 }], ['workflow.save', {}], ['workflow.save', { script: script('return 1') }], ['workflow.save', { script: script('return 1') }],
      ['workflow.list', {}], ['workflow.nope', {}], ['workflow.list', {}, {}]]) seen.push(await act(name, input, as));
    for (const body of ["const a = await agent('one', { label: 'one' })\nconst b = await agent('two', { label: 'two', schema: { type: 'object', required: ['ok'] } })\nreturn { a, b, n: args.n }",
      "return await ask('Go?', { choices: ['yes', 'no'] })", "throw new Error('broken')"]) {
      const proposed = await runtime.executeAction('workflow.run', { script: script(body), args: { n: 2 } }, scope);
      const { runId } = proposed;
      const done = new Promise(resolve => { settled.set(runId, resolve); });
      const early = [await outcome(() => runtime.remove({ runId })), await outcome(() => runtime.resume({ runId }))];
      await runtime.approve({ runId });
      await done;
      while (runtime.hasLiveRun() || runtime.hasRunnableWork(() => false)) await new Promise(resolve => setTimeout(resolve, 5));
      const { value } = await act('workflow.status', { runId });
      const late = [await outcome(() => runtime.approve({ runId })), await outcome(() => runtime.answer({ runId, key: 'k' })), await act('workflow.result', { runId, agent: 'none' })];
      const { logs, result } = await runtime.detail({ runId });
      seen.push(JSON.parse(JSON.stringify([proposed, early, value, late, logs, result]).replaceAll(runId, 'RUN')));
    }
    await runtime.shutdown();
    return JSON.parse(JSON.stringify({ seen, posts, shown }).replaceAll(dataDir, 'DIR').replace(/: \d+ ms/g, ': N ms'));
  } finally {
    await fs.rm(dataDir, { recursive: true, force: true });
  }
}

const [installed, reference] = [await exercise(servers[0]), await exercise(servers[1])];
const added = { 'machine-agents': ['MACHINE_RETRY_MS'] };
for (const [name, keys] of Object.entries(added)) {
  installed.exports[name] = installed.exports[name].filter(([key]) => !keys.includes(key) || reference.exports[name].some(([old]) => old === key));
}
for (const key of Object.keys(reference)) assert.deepStrictEqual(installed[key], reference[key], key);
console.log(`Workflow engine matches the reference: ${reference.reports.length} reports, ${reference.answers.length} answers, ${reference.runtime.seen.length} run steps`);
