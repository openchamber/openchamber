import { expect, it, vi } from 'vitest';
import { createAgentCompaction } from './compaction.js';

const sessions = {
  child: { kind: 'operator-child', leadDirectory: null, archived: null },
  squad: { kind: null, poolId: 'pool_1', leadDirectory: null, archived: null },
  lead: { kind: null, leadDirectory: '/repo', archived: null },
  workflow: { kind: 'workflow-agent', leadDirectory: null, archived: null },
  childLead: { kind: 'operator-child', leadDirectory: '/repo', archived: null },
  chat: { kind: null, leadDirectory: null, archived: null },
};
const start = (settings = {}) => {
  let listener;
  let clock = 0;
  const compact = vi.fn(async () => undefined);
  createAgentCompaction({ events: { subscribeEvent: (next) => { listener = next; return () => {}; } }, indexed: (id) => sessions[id], compact, readSettings: async () => settings, now: () => clock });
  const step = (sessionID, read, finish = 'tool-calls', at = {}) => listener({ ...at, payload: { type: 'session.step.ended', data: { sessionID, finish, tokens: { input: 10, cache: { read, write: 0 } } } } });
  return { step, compact, emit: (type, sessionID) => listener({ payload: { type, data: { sessionID } } }), pass: (ms) => { clock += ms; } };
};

it('compacts a lead once it passes 160k tokens mid-turn, once per compaction', async () => {
  const id = 'lead';
  const { step, compact, emit } = start();
  step(id, 159_000);
  expect(compact).not.toHaveBeenCalled();
  step(id, 160_000);
  step(id, 170_000);
  await Promise.resolve();
  expect(compact.mock.calls).toEqual([[id]]);
  emit('session.compaction.ended', id);
  step(id, 161_000);
  await Promise.resolve();
  expect(compact).toHaveBeenCalledTimes(2);
});

it('leaves leads alone when the user turned their shortening off', async () => {
  const { step, compact } = start({ leadsAutoCompact: false });
  step('lead', 200_000);
  await Promise.resolve();
  await Promise.resolve();
  expect(compact).not.toHaveBeenCalled();
});

it.each(['child', 'squad', 'workflow', 'childLead'])('leaves a %s to the rule of any other session', async (id) => {
  const { step, compact } = start();
  step(id, 200_000);
  step(id, 400_000, 'stop');
  step(id, 401_000, 'stop');
  await Promise.resolve();
  await Promise.resolve();
  expect(compact).not.toHaveBeenCalled();
});

it("leaves the user's chats, unknown sessions and other machines alone", () => {
  const { step, compact } = start();
  step('chat', 300_000);
  step('unknown', 300_000);
  step('lead', 300_000, 'tool-calls', { nodeId: 'mac' });
  expect(compact).not.toHaveBeenCalled();
});

it('does not summarize work that just ended, but does when the session goes on large', async () => {
  const { step, compact } = start();
  step('lead', 200_000, 'stop');
  expect(compact).not.toHaveBeenCalled();
  step('lead', 201_000, 'stop');
  await Promise.resolve();
  expect(compact).toHaveBeenCalledTimes(1);
});

it('asks again 10 minutes after a compaction that never came', async () => {
  const { step, compact, pass } = start();
  step('lead', 200_000);
  pass(9 * 60_000);
  step('lead', 210_000);
  await Promise.resolve();
  expect(compact).toHaveBeenCalledTimes(1);
  pass(60_000);
  step('lead', 220_000);
  await Promise.resolve();
  expect(compact).toHaveBeenCalledTimes(2);
});
