import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

if (process.argv[3] !== '--isolated') {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'workflow-home-'));
  try {
    execFileSync(process.execPath, [process.argv[1], process.argv[2], '--isolated'], {
      env: { HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home, PATH: process.env.PATH },
      stdio: 'inherit',
    });
  } finally {
    await fs.rm(home, { recursive: true, force: true });
  }
  process.exit(0);
}

const root = path.resolve(process.argv[2], 'lib/workflows');
const load = name => import(pathToFileURL(path.join(root, `${name}.js`)));
const agent = await load('agent-call');
const rounds = await load('engine/round');
const { createWorkflowRunStore } = await load('store');
const { createTriggerStore, triggerKeyOf } = await load('triggers/store');
const { createWorkflowTriggers } = await load('triggers/runtime');
const { createWebhookStore } = await load('webhooks/store');
const { createWorkflowWebhooks } = await load('webhooks/runtime');
const { createHookRelayClient, HookRelayError } = await load('webhooks/relay-client');
const { createWorkflowReplies, webhookReplyTarget } = await load('webhooks/reply');
const { createWebhookServerOptions } = await load('webhooks/server-options');
const { postWebhookReply } = await load('webhooks/reply-post');
const { savedFingerprint } = await load('saved');
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'workflow-consumer-'));
const files = { fsPromises: fs, dataDir, path };
const named = new Map();
const schema = { type: 'string' };
const options = agent.readAgentOptions({ id: ' first ', schema, target: { kind: 'auto' }, label: '  A ' });
assert.equal(options.schema, schema);
assert.equal(options.target.kind, 'auto');
assert.equal(options.label, 'A');
assert.throws(() => agent.readAgentOptions({ id: ' ' }), TypeError);
assert.equal(agent.resolveForkSource(named, options), null);
assert.throws(() => agent.resolveForkSource(named, options), /Duplicate agent/);
agent.publishCallName(named, options, { state: 'completed', sessionId: 'session' });
assert.equal(agent.resolveForkSource(named, { forkFrom: 'first' }), 'session');
agent.seedCallNames(named, [{ callName: 'later', state: 'failed' }]);
assert.throws(() => agent.resolveForkSource(named, { forkFrom: 'later' }), /successfully completed/);
assert.equal(agent.agentDirectory({ directory: 'a' }, { node: { directory: 'b' } }), 'b');
assert.equal(agent.agentCallKey({ prompt: 'p', occurrence: 2 }, null), `${agent.contentHash(['p', {}, null])}-2`);
assert.equal(agent.agentTurnRequestId({ id: 'r', attempt: 1 }, { key: 'k' }, 2), agent.contentHash(['r', 1, 'k', 2]));
const round = rounds.readRound([{ parts: [{ agent: 'dev', model: 'p/m', lane: 'edit', keys: ['a','b','c'] }] }], 3);
assert.equal(rounds.roundBudget(round), 3);
assert.equal(rounds.roundDescription(round), 'Up to 3 calls: 3 dev (p/m).');
const run = { version: 2, id: 'wf_abcdefgh', parentSessionId: 's', directory: dataDir, name: 'job', description: '',
  phases: [], script: 'return 1', args: {}, state: 'completed', attempt: 0, createdAt: 1, currentPhase: null,
  agents: [], steps: [], questions: [], logs: [], round };
let reject = true;
const queue = rounds.createRoundQueue(run, async current => {
  assert.equal(current, run);
  if (reject) throw new Error('disk');
});
const first = queue.next(0);
await assert.rejects(queue.advance({ release: ['a'] }), /disk/);
assert.equal(run.round, round);
reject = false;
await queue.advance({ release: ['a', 'b'] });
assert.equal(await first, 'a');
await assert.rejects(queue.advance({ release: ['c'] }), /lane full/);
await assert.rejects(queue.advance({ needs: { jobs: ['c'], sequence: 1 } }), /released round jobs/);
await assert.rejects(queue.advance({ needs: { jobs: ['b'], sequence: 2 } }), /notice sequence/);
rounds.checkRoundCall(run.round, { id: 'a', agent: 'dev', model: 'p/m' });
assert.throws(() => rounds.checkRoundCall(run.round, { id: 'c', agent: 'dev', model: 'p/m' }), /approved/);
const runs = createWorkflowRunStore({ ...files, finishedPerWorkflow: 1 });
const store = createWebhookStore(files);
const triggerStore = createTriggerStore(files);
const script = `export const meta = { name: 'job', description: 'Project', triggers: [{ webhook: 'github', events: ['issues.opened'], readOnly: true }] }\nreturn args.trigger\n`;
const eventScript = `export const meta = { name: 'merge', description: 'Merged', triggers: [{ event: 'github/pr-merged', args: { repo: 'o/r' } }] }\nreturn args.trigger\n`;
const saved = { read: async (_, name) => name === 'merge' ? eventScript : script };
const started = [];
let busy = 100;
let owner;
let blocked = false;
const isEnabled = async () => true;
const triggers = createWorkflowTriggers({ store: triggerStore, saved, isEnabled, openRuns: async () => busy,
  events: { has: async id => id === owner, start: async id => { owner = id; }, stop: async () => { owner = undefined; } },
  startRun: async input => { started.push(input); return { runId: run.id }; },
  webhookPayloads: { expand: p => hooks.payloads.expand(p), release: p => hooks.payloads.release(p) },
});
const hooks = createWorkflowWebhooks({ store, triggerStore, saved, fireWebhook: triggers.fireWebhook, isEnabled,
  isBlocked: () => blocked, relayBase: async () => null });
try {
  await runs.save(run);
  assert.equal(await runs.get(run.id), run);
  await runs.saveState(run.id, new Uint8Array([0, 255]));
  assert.deepEqual(await runs.takeState(run.id), new Uint8Array([0, 255]));
  assert.equal(await runs.takeState(run.id), null);
  assert.deepEqual(await runs.save({ ...run, id: 'wf_abcdefgi', createdAt: 2 }), [{ id: run.id, parentSessionId: 's' }]);
  assert.equal((await createWorkflowRunStore(files).list()).length, 1);
  assert.deepEqual((await Promise.all([triggerStore.claim('slot', 'x'), triggerStore.claim('slot', 'x')])).sort(), [false, true]);
  await triggerStore.unclaim('slot', 'x');
  const key = triggerKeyOf(dataDir, 'job');
  assert.equal((await hooks.accept('unknown', {}, 'direct')).status, 503);
  blocked = true;
  assert.equal((await hooks.accept('unknown', {}, 'direct')).status, 403);
  blocked = false;
  await triggers.start();
  await triggers.setEnabled({ directory: dataDir, name: 'job', enabled: true, fingerprint: savedFingerprint(script) });
  await hooks.start();
  await hooks.onApprovalChanged(dataDir, 'job');
  const { id, secret } = await store.get(key);
  const body = Buffer.from(JSON.stringify({ action: 'opened', issue: { number: 7 }, repository: { full_name: 'team/project', html_url: 'https://github.com/team/project' } }));
  const headers = { 'x-github-event': 'issues', 'x-github-delivery': 'one', 'content-type': 'application/json',
    'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}` };
  const accept = () => hooks.accept(id, { body, headers, receivedAt: Date.now() }, 'direct');
  const answers = await Promise.all([accept(), accept()]);
  assert.deepEqual(answers.map(x => x.body.outcome).sort(), ['duplicate', 'queued']);
  assert.equal((await store.eventIds()).length, 1);
  busy = 0;
  await triggers.drain(key);
  assert.equal(started.length, 1);
  assert.equal(started[0].readOnly, true);
  assert.equal(started[0].args.trigger.body.issue.number, 7);
  assert.deepEqual(await store.eventIds(), []);
  headers['x-github-delivery'] = 'two';
  headers['x-github-event'] = 'push';
  assert.equal((await accept()).body.outcome, 'filtered');
  assert.equal((await accept()).body.outcome, 'duplicate');
  const token = {};
  assert.equal(await store.update(key, hook => {
    hook.seen.expired = 0;
    return { hook, result: token };
  }), token);
  assert.equal((await store.get(key)).seen.expired, undefined);
  busy = 100;
  await triggers.setEnabled({ directory: dataDir, name: 'merge', enabled: true, fingerprint: savedFingerprint(eventScript) });
  assert.match(owner, /^wftrigger_/);
  for (let n = 0; n < 6; n++) {
    await triggers.receiveWake(owner, { description: `PR ${n}`, metadata: { n } }, `wait_${n}`);
  }
  const mergeKey = triggerKeyOf(dataDir, 'merge');
  assert.deepEqual((await triggerStore.get(mergeKey)).queue.map(item => item.payload.n), [1, 2, 3, 4, 5]);
  await triggers.setEnabled({ directory: dataDir, name: 'merge', enabled: false });
  assert.equal(owner, undefined);
  assert.deepEqual((await triggerStore.get(mergeKey)).queue, []);
  const replyRun = { ...run, args: started[0].args, fromTrigger: true };
  assert.equal(webhookReplyTarget(replyRun).host, 'github.com');
  const url = 'https://example.test/1';
  let posts = 0;
  const reply = createWorkflowReplies({ now: Date.now, forcedReadOnly: () => false, log() {},
    post: async target => { assert.equal(target.number, 7); posts++; return { url }; },
    persist: async (current, flags) => { assert.equal(current, replyRun); assert.equal(flags.immediate, true); } });
  const call = { text: 'noted', phase: 'test', occurrence: 1 };
  assert.deepEqual(await reply(replyRun, call), { url });
  const carried = { ...replyRun, carried: { steps: [...replyRun.steps] }, steps: [] };
  assert.deepEqual(await reply(carried, call), { url });
  assert.equal(carried.steps[0].replayed, true);
  assert.equal(posts, 1);
  const stamps = [];
  const client = createHookRelayClient({ now: () => 10,
    getSigner: async () => ({ serverId: 'host', pk: 'public', bodyHash: () => 'hash', sign: value => value }),
    fetchImpl: async (endpoint, request) => {
      stamps.push(request.headers['x-openchamber-ts']);
      assert.ok(Buffer.isBuffer(request.body));
      return endpoint.pathname === '/h/ack' ? new Response('gone', { status: 410 }) : Response.json({ events: [] });
    } });
  await client.collect('https://example.test', {});
  await assert.rejects(client.ack('https://example.test', []), error => error instanceof HookRelayError && error.status === 410);
  assert.deepEqual(stamps, ['10', '11']);
  const server = createWebhookServerOptions({ crypto, relayKeyStore: {}, readSettings: async () => null });
  assert.equal(typeof server.isBlocked(), 'boolean');
  await assert.rejects(postWebhookReply({ provider: 'github', host: 'example.invalid', owner: 'o', repo: 'r', number: 1 }, 'reply'), /Connect a GitHub account/);
  console.log('Workflow consumer: 11 modules, round rollback, durable runs, exclusive claims, queue, replay, relay, isolated clients');
} finally {
  hooks.stop();
  triggers.stop();
  await fs.rm(dataDir, { recursive: true, force: true });
}
