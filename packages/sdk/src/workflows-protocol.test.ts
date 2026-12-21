import { expect, test } from 'bun:test';

import { OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import { readHostMessage } from './contract.ts';
import { guestMessageSchema, hostMessageSchema, parseGuestMessage } from './protocol.ts';

test('workflow wire messages carry only bounded summaries scoped to their session', () => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 };
  const open = { ...envelope, type: 'workflow-run-open', id: '1', payload: { sessionId: 's1', runId: 'r1' } };
  const list = { ...envelope, type: 'workflow-runs-list', id: '1', payload: { sessionId: 's1', runsOffset: 100 } };
  expect(parseGuestMessage(list)).toEqual(list);
  expect(parseGuestMessage({ ...list, payload: { ...list.payload, runsOffset: -1 } })).toBeNull();
  expect(parseGuestMessage({ ...list, payload: { sessionId: '' } })).toBeNull();
  expect(guestMessageSchema.parse(open)).toEqual(open);
  expect(guestMessageSchema.safeParse({ ...open, payload: { ...open.payload, runId: ' ' } }).success).toBe(false);
  expect(guestMessageSchema.safeParse({ ...open, payload: { ...open.payload, directory: '/private' } }).success).toBe(false);
  const agent = { index: 0, phase: 'Start', state: 'running', sessionId: null, startedAt: 1, endedAt: null };
  const run = {
    id: 'r1', sessionId: 's1', name: 'Run', description: '', state: 'waiting', attempt: 1, createdAt: 0,
    startedAt: 1, endedAt: null, currentPhase: 'Start', phases: ['Start'], agents: [agent], agentsTotal: 1,
  };
  const snapshot = { kind: 'workflow-runs', sessionId: 's1', state: 'ready', runs: [run], runsTotal: 1, complete: true };
  const push = { ...envelope, type: 'workflow-runs', payload: { subscriptionId: 'sub', snapshot } };
  expect(hostMessageSchema.parse(push)).toEqual(push);
  expect(readHostMessage(push)).toEqual(push);
  const reply = { ...envelope, type: 'result', id: '1', ok: true, payload: snapshot };
  expect(hostMessageSchema.parse(reply)).toEqual(reply);
  expect(hostMessageSchema.safeParse({ ...reply, payload: { ...snapshot, runs: [{ ...run, sessionId: 'other' }] } }).success).toBe(false);
  expect(hostMessageSchema.safeParse({ ...reply, payload: { ...snapshot, runsTotal: 101, complete: false, runs: Array.from({ length: 101 }, () => run) } }).success).toBe(false);
  expect(hostMessageSchema.safeParse({ ...reply, payload: { ...snapshot, runs: [{ ...run, agentsTotal: 2 }] } }).success).toBe(false);
  for (const oversized of [
    { name: 'n'.repeat(65) }, { description: 'd'.repeat(501) }, { currentPhase: 'c'.repeat(121) },
    { phases: ['p'.repeat(121)] }, { agents: [{ ...agent, phase: 'a'.repeat(121) }] },
  ]) {
    expect(hostMessageSchema.safeParse({ ...reply, payload: { ...snapshot, runs: [{ ...run, ...oversized }] } }).success).toBe(false);
  }
  const withPrivateAgentFields = { ...run, agents: [{ ...agent, key: 'private-hash', label: 'private prompt' }] };
  expect(hostMessageSchema.parse({ ...reply, payload: { ...snapshot, runs: [withPrivateAgentFields] } })).toEqual(reply);
});
