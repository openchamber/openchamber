import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/${name}.js`)));
  const api = await load('nodes/workflow-agents');
  const { OpenChamberControlError } = await load('openchamber-control/error');
  const node = { id: 'aabbcc112233', name: 'remote', auto: true, agents: true };
  const projects = [{ identity: 'repo', directory: '/work' }];
  const status = { slots: { free: 0, total: 1 }, capabilities: ['node.squad.v1'] };
  const trace = [];
  const drain = id => trace.push(id);
  const port = api.createMachineAgentPort({
    host: { isBlocked: () => false, known: async () => [node],
      liveOf: () => ({ reach: 'online', route: 'direct', projects, status, checkedAt: 0 }) },
    autoSources: { local: async () => ({ included: false }), askStatus: async () => status, now: () => 10 },
    localName: () => 'local', drain,
    delegation: {
      callerIdentity: async () => 'repo', resolveNodeForAgents: async () => node,
      matchingFolders: folders => folders, projectsOf: async () => projects,
      callJson: async (...args) => { trace.push(args); return { ok: true }; },
    },
  });
  assert.equal(port.drain, drain);
  api.attachMachineAgentPort(port);
  assert.equal((await load('nodes/workflow-agents')).machineAgentPort(), port);
  api.attachMachineAgentPort(null);
  assert.equal(api.machineAgentPort(), null);
  const query = { target: { kind: 'auto' }, squad: true, directory: '/work', model: null };
  assert.deepEqual(await port.candidates(query), []);
  assert.equal(status.slots.free, 0);
  status.slots.free = 1;
  const placement = await port.candidates(query);
  assert.equal(placement[0].nodeId, node.id);
  const request = { action: 'workflow-agent.start', input: { runId: 'pool_run' } };
  await port.call(node.id, request);
  assert.equal(trace[0][1].body.input, request);
  status.capabilities = [];
  await assert.rejects(port.call(node.id, request), error =>
    error instanceof OpenChamberControlError && error.code === 'squad_update_required');
  const receive = api.workflowAgentResults(async turn => { trace.push(turn); return true; });
  const item = { recipient: { kind: 'workflow-agent', runId: 'pool_run', agentKey: 'key' }, text: 'result',
    metadata: { state: 'done', outcome: { turn: 'turn', usage: null, errorMessage: '', answer: { value: 42 }, context: 'Context: 2k' } } };
  assert.equal(await receive(item, node), 'delivered');
  assert.equal(trace.at(-1).outcome.answer.value, 42);
  return { placement, trace };
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Shared agent port, busy placement, Squad negotiation and result delivery match');
