import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createWorkerAccess } from './worker-access.js';
import { createPoolStore } from './store.js';
import { claim, create, mutate, settle } from './queue.js';
import { poolStatus } from './status.js';
import { createPoolMailbox } from './mailbox.js';
import { createNodeWorkflowAgents } from '../node-self/workflow-agents.js';
import { machineAgentRequestSchema } from '../workflows/machine-agents.js';

let dir, store, access, pool, api, ui, notices, machines;
const read = () => store.get(pool.poolId);
const save = state => store.transaction(commit => commit(state));
const call = (task, action, input = {}) => access.workerAction(task.attempt.sessionId, pool.poolId, action, input, undefined, task.attempt.fence);
const start = state => {
  const item = claim(state, new Map());
  item.attempt.sessionId ??= `ses_${item.key}`;
  item.attempt.admitted = true;
  return item;
};
const finish = (state, item) => settle(state, item, JSON.stringify({
  summary: `${item.key} complete`, evidence: [`${item.key} passed`], outcome: 'pass',
}), undefined, null, `idle_${item.key}`);

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'squad-messages-'));
  store = createPoolStore(dir);
  pool = create('owner', dir, { goal: 'Replace the PIN with a pill', approvedModels: ['provider/model'], limit: 3,
    tasks: [
      { key: 'api', brief: 'Change the data', worker: 'backend' },
      { key: 'ui', brief: 'Change the label', worker: 'frontend', acceptance: 'Show a pill' },
      { key: 'audit', brief: 'Read all evidence', role: 'verify', dependsOn: ['api', 'ui'] },
    ] });
  api = start(pool);
  ui = start(pool);
  save(pool);
  notices = [];
  machines = null;
  access = createWorkerAccess({
    store, wake: () => access.flush(read()), changed: () => {}, enabled: async () => true,
    status: (state, plans) => poolStatus(state, plans, () => null, Date.now()),
    postSynthetic: async (session, note) => { notices.push({ session, ...note }); }, machines: () => machines,
  });
});

afterEach(async () => {
  access.shutdown();
  store.close();
  vi.useRealTimers();
  await fs.rm(dir, { recursive: true, force: true });
});

it('delivers the PIN to pill agreement once and lets the auditor inspect every result from the queue', async () => {
  const message = { to: { agent: 'frontend' }, text: 'Replace PIN with a pill' };
  expect(call(api, 'squad.message', message)).toMatchObject({ recipients: ['frontend'], id: 1 });
  expect(call(api, 'squad.message', message).id).toBe(1);
  await vi.waitFor(() => expect(read().messages[0].pending).toEqual([]));
  expect(notices).toMatchObject([{ session: 'ses_ui', resume: true, text: expect.stringContaining(message.text) }]);
  expect(call(ui, 'squad.messages').messages[0].from).toBe('backend');
  expect(call(ui, 'squad.knowledge').facts).toEqual([]);
  expect(() => call(ui, 'squad.message', { ...message, to: { task: 'ui' } })).toThrow(/No other/);
  expect(() => call(ui, 'squad.configure', { limit: 8 })).toThrow(/owner/);
  expect(() => access.workerAction('ses_ui', pool.poolId, 'squad.result', {}, undefined, 'expired')).toThrow(/current claim/);
  expect(() => access.workerAction('ses_ui', 'pool_other', 'squad.status', {})).toThrow(/current claim/);
  const state = read();
  finish(state, state.tasks[0]);
  finish(state, state.tasks[1]);
  const auditor = start(state);
  save(state);
  const result = call(auditor, 'squad.result');
  expect(result.tasks.slice(0, 2)).toMatchObject([
    { key: 'api', summary: 'api complete', evidence: ['api passed'] },
    { key: 'ui', acceptance: 'Show a pill', evidence: ['ui passed'] },
  ]);
  expect(JSON.stringify(result)).not.toContain(auditor.attempt.fence);
  expect(call(auditor, 'squad.messages').messages[0].text).toBe(message.text);
  expect(() => call(api, 'squad.status')).toThrow(/current claim/);
  expect(store.details('owner', pool.poolId, undefined, undefined, undefined, true).messages).toEqual(call(auditor, 'squad.messages').messages);
});

it('batches only new facts and gives two requests one separate standby reply without replacing the named worker', async () => {
  vi.useFakeTimers();
  for (const text of ['First', 'Second', 'First']) call(api, 'squad.knowledge', { knowledge: [text] });
  await vi.advanceTimersByTimeAsync(2100);
  expect(notices).toMatchObject([{ session: 'ses_ui', resume: false, text: expect.stringMatching(/First.*Second/) }]);
  call(api, 'squad.knowledge', { knowledge: ['Third'] });
  await vi.advanceTimersByTimeAsync(2100);
  expect(notices[1].text).toContain('Third');
  expect(notices[1].text).not.toContain('Second');
  const state = read();
  finish(state, state.tasks[1]);
  save(state);
  call(api, 'squad.knowledge', { knowledge: ['Fourth'] });
  await vi.advanceTimersByTimeAsync(2100);
  expect(notices).toHaveLength(2);
  for (const text of ['Question A', 'Question B']) call(api, 'squad.message', { to: { agent: 'frontend' }, text });
  const resumed = read();
  expect(resumed.tasks).toHaveLength(4);
  const next = claim(resumed, new Map(), () => store.latest(pool.poolId));
  expect(next).toMatchObject({ replyTo: 'ui', replyAttempt: 1 });
  expect(next.attempt.sessionId).toBeUndefined();
  expect(next.attempt.prompt).toContain('ui passed');
  expect(next.attempt.prompt).toMatch(/Question A.*Question B/);
  expect(next.attempt.prompt).toContain('Fourth');
  expect(resumed.messages.every(m => !m.pending.length)).toBe(true);
  const bindings = structuredClone(resumed.bindings);
  next.attempt.sessionId = 'ses_standby';
  finish(resumed, next);
  expect(resumed.bindings).toEqual(bindings);
});

it('checks the destination machine, session, hub and attempt on a live steer', async () => {
  const nodeId = 'abcdabcdabcd';
  const attempt = ui.attempt;
  attempt.placed = { nodeId, name: 'remote', directory: `/nodes/${nodeId}/repo` };
  save(pool);
  const mailbox = createPoolMailbox(async (session, note) => { notices.push({ session, ...note }); }, async () => true);
  const unbind = mailbox.bind(attempt.sessionId, { hub: 'owner', runId: pool.poolId, directory: '/repo', agentKey: 'ui', requestId: attempt.fence }, () => null);
  const agents = createNodeWorkflowAgents({ poolMailbox: mailbox });
  const remote = { nodeId, key: 'ui', fence: attempt.fence };
  try {
    expect(() => call(ui, 'squad.result')).toThrow(/current claim/);
    for (const wrong of [{ nodeId: 'other' }, { key: 'api' }, { fence: 'old' }]) {
      expect(() => access.workerAction(attempt.sessionId, pool.poolId, 'squad.status', {}, { ...remote, ...wrong })).toThrow(/current claim/);
    }
    const requests = [];
    machines = { call: async (node, request) => {
      requests.push([node, request]);
      return agents.execute(machineAgentRequestSchema.parse(request), { hub: 'owner' });
    } };
    call(api, 'squad.message', { to: { role: 'execute' }, text: 'Ready for review' });
    await vi.waitFor(() => expect(read().messages[0].pending).toEqual([]));
    const [[node, request]] = requests;
    expect(node).toBe(nodeId);
    await expect(agents.execute(request, { hub: 'other' })).rejects.toThrow(/current claim/);
    unbind();
    await expect(agents.execute(request, { hub: 'owner' })).rejects.toThrow(/current claim/);
    expect(notices).toMatchObject([{ session: 'ses_ui', resume: true }]);
  } finally {
    agents.close();
    unbind();
  }
});

it('replays the same delivery ID after a lost acknowledgement and drains later messages in order', async () => {
  vi.useFakeTimers();
  const ids = [];
  access.shutdown();
  const recover = () => createWorkerAccess({
    store, wake: () => access.flush(read()), enabled: async () => true, changed: () => {},
    machines: () => null, postSynthetic: async (_session, note) => {
      ids.push(note.id);
      if (ids.length === 1) throw new Error('Connection lost after delivery');
    },
  });
  access = recover();
  for (const text of ['First message', 'Second message']) call(api, 'squad.message', { to: { task: 'ui' }, text });
  await vi.advanceTimersByTimeAsync(1);
  expect(ids).toHaveLength(1);
  access.shutdown();
  store.close();
  store = createPoolStore(dir);
  access = recover();
  access.flush(read());
  await vi.advanceTimersByTimeAsync(1);
  expect(ids).toHaveLength(3);
  expect(ids[0]).toBe(ids[1]);
  expect(ids[2]).not.toBe(ids[1]);
  expect(read().messages.every(m => !m.pending.length)).toBe(true);
  const first = call(ui, 'squad.messages', { limit: 1 });
  expect(first.hasMore).toBe(true);
  expect(call(ui, 'squad.messages', { after: first.after })).toMatchObject({ messages: [{ text: 'Second message' }], hasMore: false });
});

it('reconciles a transient promotion-race 409 on worker notice delivery and leaves a persistent 409 pending', async () => {
  vi.useFakeTimers();
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const ids = [];
  let failAlways = false;
  access.shutdown();
  access = createWorkerAccess({
    store, wake: () => access.flush(read()), enabled: async () => true, changed: () => {},
    machines: () => null, postSynthetic: async (_session, note) => {
      ids.push(note.id);
      if (failAlways || ids.length === 1) throw Object.assign(new Error('conflict'), { status: 409 });
    },
  });
  call(api, 'squad.message', { to: { task: 'ui' }, text: 'Transient race' });
  await vi.advanceTimersByTimeAsync(1);
  expect(ids).toHaveLength(2);
  expect(ids[1]).toBe(ids[0]);
  expect(read().messages[0].pending).toEqual([]);

  failAlways = true;
  call(api, 'squad.message', { to: { task: 'ui' }, text: 'Persistent conflict' });
  await vi.advanceTimersByTimeAsync(1);
  expect(ids).toHaveLength(4);
  expect(ids[3]).toBe(ids[2]);
  expect(read().messages[1].pending).toEqual(['ui']);
  expect(warn).toHaveBeenCalled();
  warn.mockRestore();
});

it('keeps every input key and pages complete evidence for a 16-report audit', () => {
  const keys = Array.from({ length: 16 }, (_, i) => `check-${i + 1}`);
  pool = create('owner', dir, { goal: 'Audit all checks', approvedModels: ['provider/model'], tasks: [
    ...keys.map(key => ({ key, brief: `Run ${key}`, acceptance: `Evidence for ${key}` })),
    { key: 'audit', brief: 'Inspect evidence', dependsOn: keys },
  ] });
  const proof = key => `Proof for ${key}: ${'a"b\n'.repeat(1300)}end`;
  for (const key of keys) {
    const item = start(pool);
    settle(pool, item, JSON.stringify({ summary: `${key}: ${'s'.repeat(4000)}`, evidence: Array(7).fill(proof(key)) }));
  }
  const audit = start(pool);
  const inputs = JSON.parse(audit.attempt.prompt.split('\n').find(line => line.startsWith('Inputs: ')).slice(8));
  expect(inputs).toMatchObject({ keys, truncated: true, read: expect.stringContaining('squad.result') });
  expect(JSON.stringify(inputs).length).toBeLessThanOrEqual(32000);
  save(pool);
  const status = call(audit, 'squad.status');
  expect(status.tasks[0]).toMatchObject({ key: keys[0], truncated: true, attempts: 1 });
  expect(JSON.stringify(status)).not.toContain('Proof for');
  for (const key of [keys[0], keys.at(-1)]) {
    const result = call(audit, 'squad.result', { key, attempt: 1 }).tasks[0];
    expect(result.history[0].report.evidence).toEqual(Array(7).fill(proof(key)));
    expect(result.acceptance).toBe(`Evidence for ${key}`);
  }
  expect(() => call(audit, 'squad.result', { key: keys[0], attempt: 2 })).toThrow(/attempt/);
  const seen = [];
  let page = call(audit, 'squad.result');
  expect(page.hasMore).toBe(true);
  expect(page.keys).toEqual([...keys, 'audit']);
  while (true) {
    for (const task of page.tasks) {
      seen.push(task.key);
      if (task.key !== 'audit') expect(task.evidence[0]).toBe(proof(task.key));
    }
    if (!page.hasMore) break;
    expect(page.after).toBe(seen.length);
    page = call(audit, 'squad.result', { after: page.after, limit: 5 });
  }
  expect(seen).toEqual([...keys, 'audit']);
  finish(pool, audit);
  const note = pool.outbox.find(n => n.kind === 'result').text;
  expect(note).toContain(`Task keys: ${[...keys, 'audit'].join(', ')}`);
  expect(note).toContain('summaries omitted');
  expect(note.length).toBeLessThanOrEqual(12000);
});

it('targets only the selected parallel tasks and answers for a finished unnamed author from the correct evidence', async () => {
  pool = create('owner', dir, { goal: 'Review', approvedModels: ['provider/model'], limit: 4,
    tasks: ['pin', 'pill', 'api', 'other'].map(key => ({ key, brief: key })) });
  for (const _task of pool.tasks) start(pool);
  save(pool);
  const sender = pool.tasks[2];
  const text = 'Agree on the PIN to pill change';
  const group = call(sender, 'squad.message', { to: { tasks: ['pill', 'pin'] }, text });
  expect(group.recipients).toEqual(['pin', 'pill']);
  expect(call(sender, 'squad.message', { to: { tasks: ['pin', 'pill', 'pin'] }, text }).id).toBe(group.id);
  expect(() => call(sender, 'squad.message', { to: { tasks: ['pin', 'missing'] }, text })).toThrow(/missing/);
  await vi.waitFor(() => expect(read().messages[0].pending).toEqual([]));
  expect(notices.map(note => note.session).sort()).toEqual(['ses_pill', 'ses_pin']);
  expect(read().tasks).toHaveLength(4);
  const state = read();
  finish(state, state.tasks[0]);
  finish(state, state.tasks[1]);
  save(state);
  call(sender, 'squad.message', { to: { task: 'pin' }, text: 'Which label did you choose?' });
  const waiting = read();
  const original = structuredClone(waiting.bindings);
  const reply = start(waiting);
  expect(reply).toMatchObject({ replyTo: 'pin', replyAttempt: 1 });
  expect(reply.attempt.sessionId).not.toBe('ses_pin');
  expect(reply.attempt.prompt).toContain('no memory');
  expect(reply.attempt.prompt).toContain(text);
  expect(reply.attempt.prompt).toContain('pin passed');
  expect(reply.attempt.prompt).not.toContain('pill passed');
  save(waiting);
  expect(() => call(reply, 'squad.message', { to: { task: 'pill' }, text: 'Wake again' })).toThrow(/No other/);
  call(reply, 'squad.message', { to: { task: 'api' }, text: 'Pill, from the saved decision' });
  await vi.waitFor(() => expect(notices.at(-1).session).toBe('ses_api'));
  const answered = read();
  finish(answered, answered.tasks.at(-1));
  expect(answered.bindings).toEqual(original);
  expect(answered.tasks).toHaveLength(5);
  mutate(answered, 'squad.rework', { key: 'pin', reason: 'Update the label' });
  const retry = start(answered);
  expect(retry.attempt.sessionId).toBe('ses_pin');
  settle(answered, retry, JSON.stringify({ summary: 'Corrected', outcome: 'pass', evidence: ['Pill tested'] }));
  save(answered);
  const first = call(sender, 'squad.result', { key: 'pin', limit: 1 });
  expect(first).toMatchObject({ after: 1, hasMore: true, tasks: [{ history: [{ attempt: 1, report: { evidence: ['pin passed'] } }] }] });
  expect(call(sender, 'squad.result', { key: 'pin', after: first.after })).toMatchObject({
    hasMore: false, tasks: [{ history: [{ attempt: 2, report: { evidence: ['Pill tested'] } }] }],
  });
  expect(call(sender, 'squad.result', { key: 'pin', attempt: 1 }).tasks[0].evidence).toEqual(['pin passed']);
});
