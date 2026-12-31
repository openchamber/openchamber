import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file, installed) {
  const load = name => import(pathToFileURL(file(`lib/nodes/${name}.js`)));
  const { createDelegation, RESULT_NOT_SCHEDULED, parseWorkTarget, MachineCallError } = await load('delegation');
  const { createDelegations } = await load('delegations');
  const { nodeKeyOf } = await load('paths');
  assert.deepEqual(parseWorkTarget({ kind: 'auto' }), { kind: 'auto' });
  const directory = await mkdtemp(join(tmpdir(), 'delegated-'));
  try {
    const node = { id: 'aaaaaaaaaaaa', name: 'Desk', agents: true };
    const projects = [{ identity: 'repo', directory: '/repo' }];
    const trace = [];
    let sessionId = 'a';
    const host = {
      known: async () => [node], liveOf: () => ({ projects }), want: id => trace.push(['want', id]),
      async request(id, request) {
        if (request.path === '/offline') throw new Error('offline');
        trace.push([id, request.path, JSON.parse(request.body)]);
        const data = Buffer.from(JSON.stringify({ sessionId, directory: '/repo', promptDispatched: sessionId !== 'b', title: '✓' }));
        return { status: 201, body: Readable.from([data.subarray(0, -3), data.subarray(-3)]) };
      },
    };
    const settings = { directory, now: () => 1700000000000 };
    const delegations = createDelegations(settings);
    const api = createDelegation({ host, delegations, readIdentity: async () => 'repo', holderOf: () => null,
      isHubSession: async () => false, drain: id => trace.push(['drain', id]) });
    assert.equal(await api.resolveNodeForAgents(' desk '), node);
    assert.equal(await api.projectsOf(node.id), projects);
    await assert.rejects(api.callJson(node.id, { path: '/offline' }), error => error instanceof MachineCallError && error.transportFailure);
    const options = { node, parentSessionId: 'parent', contextDirectory: '/here', chosenBy: 'auto', owned: true, requireSlot: true,
      input: { prompt: 'work', authority: 'edit', teamRules: 'rules', title: 'child' }, bindWake: key => trace.push(['wake', key]) };
    const answer = await api.start(options);
    assert.equal(answer.directory, nodeKeyOf(node.id, '/repo'));
    assert.equal(answer.resultDelivery.status, 'pending');
    assert.equal(delegations.nodeOf('a'), node.id);
    await assert.rejects(api.start(options), { partial: true, partialAction: 'session-created', statusCode: 502 });
    sessionId = 'b';
    const unscheduled = await api.start({ ...options, owned: false, input: { prompt: 'work', returnResult: true } });
    assert.equal(unscheduled.resultDelivery, RESULT_NOT_SCHEDULED);
    assert.equal(delegations.nodeOf('b'), null);
    sessionId = 'c';
    const { requireSlot, chosenBy, ...current } = options;
    const started = await api.start(installed ? current : { ...current, chosenBy: 'caller', requireSlot: false });
    assert.equal(started.target.chosenBy, 'caller');
    const reopened = createDelegations(settings);
    await reopened.load();
    assert.equal(reopened.nodeOf('c'), node.id);
    return { trace, answer, started, unscheduled };
  } finally { await rm(directory, { recursive: true, force: true }); }
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`), true),
  await exercise(path => resolve(reference, path), false));
console.log('Legacy and current delegation, caller ownership, split response, wake order and duplicate refusal match');
