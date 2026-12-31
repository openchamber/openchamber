import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';
const load = name => import(pathToFileURL(resolve(process.argv[2], 'lib', name + '.js')));
const api = await load('session-knowledge/runtime');
const managed = await load('session-knowledge/managed-runtime');
const { createOpenCodeSessionMetadata } = await load('openchamber-sessions/session-metadata-store');
const { createSession } = await load('openchamber-sessions/create-session');
const memory = { global: [{ title: 'alpha', createdAt: 1 }, { title: 'second', createdAt: 2 }], project: [{ title: 'x'.repeat(7900), createdAt: 2 }], enabled: true, complete: true };
const note = { id: 'n', createdAt: 12, body: '  pin  ' };
const plan = { id: 'p', title: 'plan' };
const hash = createHash('sha256');
const trace = value => hash.update(JSON.stringify(value));
assert.equal(api.measureMemoryIndex(memory).omitted, 1);
trace(api.measureMemoryIndex(memory));
for (const lead of [undefined, null, { brief: null }, { brief: 'brief', modelApproval: false }]) {
  const input = { memory, notes: [note], plans: [plan], lead, linking: true, naming: true, secrets: true,
    workflows: true, machines: true, rendering: true, projectActions: true, extensions: '🤔'.repeat(4100),
    checkout: { directory: '/project', branch: 'issue-125', placeholder: true } };
  const entries = api.buildKnowledgeEntries(input);
  assert.ok(entries['openchamber.extensions'].endsWith('…\n\n(truncated)'));
  assert.ok(entries['openchamber.memory'].indexOf('second') < entries['openchamber.memory'].indexOf('alpha'));
  for (const [key, text] of Object.entries(entries)) {
    if (!['openchamber.guidance', 'openchamber.machines', 'openchamber.lead', 'openchamber.workflow'].includes(key)) trace([key, text]);
  }
}
let metadata;
const writes = new Map();
const dependencies = {
  resolveProjectId: async () => 'project',
  projectContextRuntime: { readContext: async () => ({ notes: [note], plans: [plan], sharedPlansError: 'missing' }), readPlan: async () => ({body:' text '}) },
  agentMemoryRuntime: { readAll: async () => ({ ...memory, global: [...memory.global, { flagged: true }], projectFailed: true }) },
  readSessionMetadata: async () => metadata,
  persistSessionMetadata: async (_, __, value) => { metadata = value; },
  instructionEntries: {
    list: async () => Array.from(writes, ([key,value]) => ({key,value})),
    put: async (_, __, key, value) => writes.set(key, value), remove: async (_, __, key) => writes.delete(key),
  },
};
const runtime = api.createSessionKnowledgeRuntime(dependencies);
trace(runtime.readPins({metadata:{openchamber:{project_context_pins:{notes:[' n ', 'n', false], plans:[], copies:[{}]}}}}));
await Promise.all([runtime.setPin('s','/p','plan','p',true), runtime.setPin('s','/p','note','n',true), runtime.setPin('s','/p','plan','copy',true,{title:'T',body:'B'})]);
const pins = runtime.readPins({ metadata });
assert.deepEqual(pins.notes, ['n']);
assert.deepEqual(pins.plans, ['p']);
const collected = await runtime.collect('/p', pins);
assert.equal(collected.notes[0], note);
assert.equal(collected.memory.global[0], memory.global[0]);
trace(collected);
trace(await runtime.collectSummary('/p', { notes:['n'], plans:['gone'] }));
trace(await runtime.collectSummaryForSession('s','/p'));
assert.equal(await runtime.sync('s','/p',' terse '), true);
assert.equal(writes.get('openchamber.response-style'), 'terse');
assert.ok(writes.get('openchamber.pinned').includes('T'));
assert.equal(await runtime.syncTeam('s','/p',{ owner:'wrong', rules:'no' }), false);
const adapter = managed.createManagedSessionKnowledgeRuntime({ ...dependencies, isManagedOpenCode: () => false, readExternalBridgeToken: () => null });
assert.equal(await adapter.isToolHost('/p'), false);
const row = { id: 's', parentID:'p', metadata: { openchamber:{ lead:{ at:1 }, kind:'subagent' } } };
const client = { session: { get: async () => row, create: async () => row, synthetic: async () => {} } };
const store = createOpenCodeSessionMetadata({ createOpenCodeClient: () => client, buildOpenCodeUrl: () => '', getOpenCodeAuthHeaders: () => ({}) });
assert.equal(await store.read('s', {}, 'update'), row.metadata);
const observed = [];
await createSession({ client, directory:'/p', operatorParentId:'owner', indexCreated: event => observed.push(event) });
if (process.argv.includes('--ee5')) {
  assert.equal(observed[0], row);
  assert.equal((await store.read('s')).openchamber?.lead, undefined);
  assert.match(api.WAIT_GUIDANCE, /refusals throw/);
}
console.log(hash.digest('hex'));
