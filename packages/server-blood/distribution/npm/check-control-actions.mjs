import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib/openchamber-control', `${name}.js`)));
const { sessionPayload, recoveryHandoff, connectProviderRecovery } = await load('session-handoff');
const { createProjectActionsTool, fillOpenUrlTemplate } = await load('project-actions');
const { OpenChamberControlError } = await load('error');
const pr = { number: 44 };
const payload = sessionPayload({ prompt: ' hello ', worktree: ' box ', pullRequest: pr, setUpstream: false }, '/work', 'parent');
assert.equal(payload.pullRequest, pr);
assert.deepEqual(payload, { directory: '/work', prompt: 'hello', worktree: { name: 'box' }, setUpstream: false, pullRequest: pr, promptedBySessionId: 'parent' });
const assignment = recoveryHandoff(payload, { directory: '/box', model: { providerID: 'p', modelID: 'm' } }, ' verify ');
assert.equal(assignment.model, 'p/m');
let replacement;
const service = { async create(fields, options) {
  assert.equal(this, service);
  assert.deepEqual(fields, { directory: '/box', model: 'p/m' });
  assert.deepEqual(options, { operatorParentId: 'owner', authority: 'verify' });
  return { sessionId: 'next' };
} };
connectProviderRecovery({ setProviderReplacement(fn) { replacement = fn; } }, service);
assert.equal(await replacement('owner', assignment), 'next');
const failure = new Error('test failure');
service.create = () => { throw failure; };
await assert.rejects(replacement('owner', assignment), cause => cause === failure);
assert.equal(fillOpenUrlTemplate('https://user@{worktree}.-app-.test:80/{branch}', { branch: 'feat/New UI', linkedWorktree: true }), 'https://user@new-ui.app.test:80/feat-new-ui');
assert.equal(fillOpenUrlTemplate('http://{worktree}.localhost', { branch: 'main', linkedWorktree: true }), 'http://localhost');
const action = { id: 'dev', name: 'Dev', command: ' test\r\ncmd\x03 ', source: 'shared', runIn: 'parent', openUrl: 'http://{worktree}.localhost' };
const context = { directory: '/work/tree', sessionId: 's' };
let trusted = false;
let run;
let closed = 0;
const runtime = {
  listTerminals: () => run ? [run] : [],
  readTerminal: () => ({ ...run, text: 'sample', truncated: false, exitCode: null }),
  async createSession(fields, agentSessionId) {
    assert.equal(fields.command, 'test\ncmd');
    assert.equal(fields.cwd, '/work');
    assert.equal(agentSessionId, 's');
    run = { ...fields, createdAt: 123, purpose: { ...fields.purpose, agentSessionId }, status: 'running' };
    return fields.sessionId;
  },
  async closeTerminal(id) { assert.equal(id, run.sessionId); closed++; },
};
const tool = createProjectActionsTool({
  readSettings: async () => ({ agentActionsToolEnabled: true, projects: [{ id: 'p', path: '/work' }] }),
  getTerminalRuntime: () => runtime,
  projectPathFor: async () => '/work',
  readProjectSetup: async () => ({ projectActions: [action], trust: { trusted } }),
  readCheckout: async () => ({ branch: 'feat/new', linkedWorktree: true }),
  probeUrl: async url => { assert.match(url, /^http:\/\/new\.localhost/); return 200; },
  readyWait: { limitMs: 100, pollMs: 1 },
});
assert.equal(await tool.hasActions(context.directory), true);
const denied = cause => cause instanceof OpenChamberControlError && cause.statusCode === 403;
await assert.rejects(tool.execute('actions.run', { name: 'dev' }, context), denied);
assert.equal(run, undefined);
trusted = true;
assert.equal((await tool.execute('actions.run', { name: 'DEV' }, context)).ready, true);
assert.equal((await tool.execute('actions.list', {}, context)).actions[0].run.startedBy, 'you');
assert.equal((await tool.execute('actions.logs', { name: 'dev' }, context)).text, 'sample');
await assert.rejects(tool.execute('actions.stop', { name: 'dev' }, { ...context, sessionId: 'other' }), denied);
assert.equal(await tool.stopSessionRuns('other'), 0);
assert.equal(await tool.stopSessionRuns('s'), 1);
assert.equal(closed, 1);
let unblock;
const pending = new Promise(resolve => { unblock = resolve; });
let entered;
const spawning = new Promise(resolve => { entered = resolve; });
const create = runtime.createSession;
run = undefined;
runtime.createSession = async (...args) => {
  entered();
  await pending;
  return create(...args);
};
const launching = tool.execute('actions.run', { name: 'dev' }, context);
await spawning;
assert.equal(await tool.stopSessionRuns('s'), 0);
unblock();
await assert.rejects(launching, cause => cause instanceof OpenChamberControlError && cause.statusCode === 409);
assert.equal(closed, 2);
console.log('control handoff, action trust, readiness, output and ownership passed');
