import { expect, test } from 'bun:test';

import { OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import { readHostMessage } from './contract.ts';
import { guestMessageSchema, hostMessageSchema, parseGuestMessage } from './protocol.ts';

test('knowledge messages carry project and plan ids, snapshots and markdown', () => {
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 };
  const request = { ...envelope, type: 'knowledge-read-plan', id: 'r1', payload: { projectId: 'p1', planId: 'shared:plan.md' } };
  expect(guestMessageSchema.parse(request)).toEqual(request);
  expect(guestMessageSchema.safeParse({ ...request, payload: { ...request.payload, path: '/private' } }).success).toBe(false);
  expect(guestMessageSchema.safeParse({ ...request, payload: { ...request.payload, projectId: ' ' } }).success).toBe(false);
  const list = { ...envelope, type: 'knowledge-list', id: 'r1', payload: { projectId: 'p1' } };
  expect(guestMessageSchema.parse(list)).toEqual(list);
  const page = { ...list, payload: { ...list.payload, plansOffset: 200, todosOffset: 10 } };
  expect(guestMessageSchema.parse(page)).toEqual(page);
  for (const offset of [-1, 0.5, '200', null, Number.MAX_SAFE_INTEGER + 1]) {
    expect(parseGuestMessage({ ...list, payload: { ...list.payload, plansOffset: offset } })).toBeNull();
    expect(parseGuestMessage({ ...list, payload: { ...list.payload, todosOffset: offset } })).toBeNull();
  }
  const subscribe = { ...envelope, type: 'knowledge-subscribe', id: 'r1', payload: { projectId: 'p1', subscriptionId: 'sub' } };
  expect(guestMessageSchema.parse(subscribe)).toEqual(subscribe);
  const push = { ...envelope, type: 'knowledge', payload: { subscriptionId: 'sub', snapshot: {
    kind: 'knowledge', projectId: 'p1', state: 'error', complete: false, plansTotal: 1, todosTotal: 1,
    plans: [{ id: 'plan', title: 'Plan', createdAt: 0, source: 'shared', progress: null, sessionId: null }],
    todos: [{ id: 'todo', text: 'Write plan', completed: true, createdAt: 1, planId: 'plan', dependsOn: [] }],
  } } };
  expect(hostMessageSchema.parse(push)).toEqual(push);
  expect(readHostMessage(push)).toEqual(push);
  const reply = { ...envelope, type: 'result', id: 'r1', ok: true, payload: { id: 'plan', title: 'Plan', body: 'Steps' } };
  expect(hostMessageSchema.parse(reply)).toEqual(reply);
  expect(hostMessageSchema.safeParse({ ...reply, payload: { ...reply.payload, body: 42 } }).success).toBe(false);
});
