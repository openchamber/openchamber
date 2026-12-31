import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/pools/${name}.js`)));
const [api, contracts] = await Promise.all(['messaging', 'contracts'].map(load));
const profile = { name: 'execute', model: 'p/m' };
const item = (key, worker) => ({ key, role: 'execute', brief: key, resources: ['shared'], dependsOn: [], attempts: 1,
  state: 'running', attempt: { profile, worker, admitted: true, prompt: 'Start' } });
function squad(title) {
  const tasks = [item('coordinator', 'manager'), item('a', 'writer'), item('b', 'reader')];
  return { poolId: `pool_${title}`, title, goal: 'Do  work', owner: 'user', state: 'running', directory: '/tmp',
    roles: [profile], requests: [{ batch: 1 }], outbox: [], messages: [], tasks };
}
const left = squad('one');
const right = squad('two');
const [boss, a, b] = left.tasks;
const team = [left, right];
const store = { owned: () => team, get: id => team.find(row => row.poolId === id), teamFacts: () => ['shared'] };
const saves = [];
const send = (target, text, checked = new Map(), sender = boss) => api.peerMessage(store, left, sender, target, text, pool => saves.push(pool), checked);
const before = Date.now;
Date.now = () => 1700000000000;
try {
  api.appendTeamContext(store, left, boss);
  boss.attempt.sessionId = 's';
  api.appendTeamContext(store, left, boss);
  assert.equal(boss.attempt.prompt.match(/Other squads/g).length, 1);
  assert.throws(() => send('two', 'hi', new Map(), { ...boss }), /Members do not/);
  assert.throws(() => send('one', 'hi'), /No other squad/);
  const recipient = right.tasks[0];
  recipient.attempt.placed = { nodeId: 'n', name: 'remote' };
  const probe = send('two', 'hi');
  assert.ok(probe instanceof api.PeerCheck);
  assert.equal(probe.node, 'n');
  assert.equal(left.messages.length, 0);
  const message = send('squad_two', 'hi', new Map([['n', true]]));
  assert.equal(saves[0], left);
  assert.equal(saves[1], right);
  assert.deepEqual(send('two', 'hi'), message);
  assert.equal(message.to, left.messages[0].to);
  assert.equal(message.recipients, left.messages[0].recipients);
  assert.notEqual(message.peer, left.messages[0].peer);
  const received = api.messagePrompt(right, recipient);
  assert.match(received, /From the coordinator/);
  assert.equal(api.messagePrompt(right, recipient), '');
  const response = api.peerMessage(store, right, recipient, 'one', 'ok', () => {}, new Map([['n', true]]));
  assert.equal(left.messages[0].peer.answered, true);
  const receipt = send('two', 'next', new Map([['n', false]]));
  assert.equal(send('two', 'next'), receipt);
  assert.match(boss.question, /OpenChamber update/);
  right.state = 'stopping';
  const closed = send('two', 'again');
  assert.equal(left.outbox.at(-1).stoppingSquad, right.poolId);
  assert.throws(() => api.sendMessage(left, { to: { tasks: ['absent'] }, text: 'one' }, a), /Unknown or cancelled/);
  const to = { tasks: ['b', 'a', 'b', 'coordinator'] };
  const local = api.sendMessage(left, { to, text: 'one' }, a);
  assert.deepEqual(to.tasks, ['a', 'b', 'coordinator']);
  assert.equal(local.to, to);
  assert.deepEqual(api.sendMessage(left, { to, text: 'one' }, a), local);
  const related = api.sendMessage(left, { to: { group: 'related' }, text: 'two' }, b);
  const internal = left.messages.at(-1);
  const old = internal.pending;
  api.readdressPending(left, a);
  assert.notEqual(old, internal.pending);
  const incoming = api.messagePrompt(left, boss);
  const agreements = api.messagePrompt(left, { key: 'reply', replyTo: 'a', replyAttempt: 1 });
  const page = api.messagePage(left, api.pageInput.parse({ after: 1, limit: 3 }));
  contracts.poolMessages.parse(left.messages);
  const failure = new Error('store unavailable');
  assert.throws(() => api.appendTeamContext({ owned() { throw failure; } }, left, boss), error => error === failure);
  console.log(JSON.stringify({ received, message, response, receipt, closed, local, related, incoming, agreements, page,
    prompt: boss.attempt.prompt, pending: left.messages.map(row => row.pending), outbox: left.outbox.map(row => row.text) }));
} finally { Date.now = before; }
