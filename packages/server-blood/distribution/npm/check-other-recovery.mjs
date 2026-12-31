import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/dispatch-results/${name}.js`)));
const { dispatchReceipt, createRegistrationRecovery } = await load('registration-recovery');
const { entrySchema } = await load('dispatch-entry');
const { createProviderRecovery } = await load('provider-recovery');
const { createDispatchResultsRuntime } = await load('runtime');
const handoff = { directory: '/test', text: 'continue', agent: 'agent' };
const input = { parentSessionId: 'owner', sessionId: 'child', dispatchedAt: 1, follow: true, handoff };
const entry = dispatchReceipt(input, () => 10);
assert.equal(entry.provider.handoff, handoff);
assert.equal(dispatchReceipt({ ...input, remoteOwner: { hub: 'h', hubLabel: 'hub' } }, () => 1).provider, undefined);
const dataDir = await mkdtemp(resolve(tmpdir(), 'other-recovery-'));
const folder = resolve(dataDir, 'dispatch-receipts');
const first = createRegistrationRecovery(dataDir, entrySchema, async () => assert.fail());
const restored = [];
const second = createRegistrationRecovery(dataDir, entrySchema, async row => { restored.push(row); return { id: row.id }; });
const runtime = createDispatchResultsRuntime({
  dataDir, globalEventHub: { isConnected: () => false }, quietMs: 60000,
  buildOpenCodeUrl: () => assert.fail(), getOpenCodeAuthHeaders: () => ({}),
});
try {
  await first.defer(entry);
  first.stop();
  assert.equal(first.pending()[0].deliveryProblem, true);
  assert.equal((await stat(resolve(folder, `${entry.id}.json`))).mode & 0o777, 0o600);
  await second.restore();
  assert.deepEqual(restored, [entry]);
  assert.deepEqual(await readdir(folder), []);
  await runtime.register(input);
  await runtime.noteParentMessage({ ...input, prompt: { id: 'm1' }, handoff: { text: 'next', directory: '/other' } });
  const [saved] = runtime.pending();
  assert.equal(saved.provider.handoff.text, 'continue\n\nOwner follow-up:\nnext');
  assert.equal(saved.provider.handoff.agent, 'agent');
  assert.equal(saved.provider.handoff.directory, '/other');
  await runtime.deferRegistration({ ...input, sessionId: 'other' });
  assert.equal(runtime.pending().find(row => row.sessionId === 'other').deliveryProblem, true);
  assert.equal(runtime.registeredForHub('h', 'owner', 'other'), false);
} finally {
  runtime.stop();
  await runtime.flush();
  first.stop();
  second.stop();
  await rm(dataDir, { recursive: true, force: true });
}
const log = [];
const entries = new Map([[entry.id, entry]]);
let listener;
let now = 1000001;
const client = {
  session: { active: async () => ({ child: true }), get: async () => ({ location: { directory: '/test' } }),
    prompt: async data => log.push(['prompt', data]), interrupt: async data => log.push(['interrupt', data]) },
  message: { list: async () => ({ data: [{ type: 'assistant', content: [], time: { created: 1 } }] }) },
  shell: { list: async () => ({ data: [] }) }, experimental: { job: { list: async () => [] } },
};
const recovery = createProviderRecovery({
  entries, client: () => client, now: () => now, stopped: () => false, hasWork: async () => false,
  persist: async ids => { assert.deepEqual(ids, [entry.id]); log.push(['saved']); }, arm: () => {},
  watch: { replaceChild: (...args) => log.push(['replace', ...args]) },
});
const turn = { ownerId: 'owner', title: 'test', active: new Set(), report: null, kind: 'running' };
const ended = id => ({ ...turn, kind: 'ended', newestIdleId: id, records: [{ id, outcome: 'interrupted' }] });
try {
  recovery.track(entry);
  recovery.listen({ subscribeEvent(callback) { listener = callback; return () => { listener = undefined; }; } });
  const payload = { type: 'session.text.delta', data: { sessionID: 'child' } };
  listener({ nodeId: 'remote', payload });
  assert.equal(entry.provider.progress, 1);
  listener({ payload });
  assert.equal(entry.provider.progress, now);
  now += 600001;
  assert.equal(await recovery.check(entry, turn), true);
  assert.deepEqual(log.slice(-2).map(row => row[0]), ['saved', 'interrupt']);
  await recovery.check(entry, ended('idle1'));
  await recovery.check(entry, ended('idle1'));
  assert.match(log.find(row => row[0] === 'prompt')[1].text, /interrupted/);
  recovery.setReplacement(async (owner, request) => {
    assert.equal(request, handoff);
    assert.equal(owner, 'owner');
    return 'child2';
  });
  now += 600001;
  await recovery.check(entry, turn);
  await recovery.check(entry, ended('idle2'));
  assert.equal(entry.sessionId, 'child2');
  await recovery.check(entry, ended('idle2'));
  assert.deepEqual(log.find(row => row[0] === 'replace'), ['replace', 'owner', 'child', 'child2']);
  assert.match(log.filter(row => row[0] === 'prompt').at(-1)[1].text, /Previous attempt stalled/);
  entry.provider.stall = { since: 1, at: now };
  await recovery.check(entry, ended('idle3'));
  assert.equal(entry.outgoing.metadata.status, 'failed');
  assert.equal(entry.provider, undefined);
} finally { recovery.stop(); }
assert.equal(listener, undefined);
console.log('Dispatch receipts, owner follow-up, persisted interrupt, same-session retry, replacement and terminal failure match');
