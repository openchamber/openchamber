import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/work-board/${name}.js`)));
  const { createUserBoard } = await load('user-board');
  const { ownSessionsSchema, observedTeam } = await load('observe');
  const { waitingFor, oneLine, boardInput, inputError, minutesBetween } = await load('contracts');
  const machine = 'abcdef123456';
  const directory = `/nodes/${machine}/work`;
  const observed = observedTeam(ownSessionsSchema.parse({ sessions: [
    { id: 's1', directory, status: { type: 'busy' } },
    { id: 's2', directory, status: { type: 'waiting' } },
    { id: 's3', directory, status: { type: 'idle' }, updated: 500 },
    { id: 's4', directory, status: { type: 'refused' }, updated: 400 },
    { id: 's5', status: { type: 'idle' }, report: { state: 'needs-decision', summary: 'next', question: 'why?', at: 90 } },
  ] }), 1000);
  assert.equal(observed.live.get(`${machine}:s1`), 1000);
  assert.equal(observed.known.has(`${machine}:s4`), false);
  const calls = [];
  const items = [
    { id: 'squad_x/a', kind: 'task', title: 'a', sessionId: 's2', machine: 'm', tokens: 10, state: 'working' },
    { id: 'squad_x/b', kind: 'task', title: 'b', sessionId: 's3', machine: 'm', tokens: 20, state: 'stopped' },
    { id: 's1', kind: 'session', state: 'working', machine: 'm', sessionId: 's1', since: 500 },
    { id: 's4', kind: 'session', state: 'working', sessionId: 's4', since: 250 },
    { id: 'w1', kind: 'run', state: 'needs decision' }, { id: 'w2', kind: 'run', state: 'landed' },
  ];
  const spend = { tokens: 30, own: 0 };
  const user = createUserBoard({
    board: { async items() { return { items, spend, complete: true, at: 555, unread: [] }; } },
    readSquad(owner, id) {
      calls.push([owner, id]);
      return [{ pool: { tasks: [{ key: 'a', attempt: { placed: { nodeId: machine } } }, { key: 'b', history: [{ machineId: machine }] }] } }];
    },
    readNodes(owner) { calls.push(owner); return new Map([['s1', machine]]); },
    createError: (message, status) => Object.assign(new Error(message), { status }),
    isHeld: key => observed.held.has(key),
  });
  await assert.rejects(user('lead', { sessionId: 'lead', lists: { agents: 0 } }), { status: 400 });
  const view = await user('lead', { sessionId: 'lead', lists: { agents: 1, runs: 10 } });
  assert.equal(view.spend, spend);
  assert.equal(view.squadTokens.pool_x, 30);
  assert.equal(view.sections.agents.more, true);
  assert.equal(view.asks[0].nodeId, machine);
  assert.deepEqual(calls, [['lead', 'pool_x'], 'lead']);
  const error = boardInput.safeParse({ item: 'a', judged: ['b'] }).error;
  return { view, observed, calls, error: inputError(error), text: oneLine('  hello\n😀world ', 8),
    minutes: minutesBetween(0, 120001), wait: waitingFor('a\nb', 0, 5000) };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Board remote observations, held questions, machine identity, nested limits and usage totals match');
