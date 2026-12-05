import { expect, test } from 'bun:test';

import { OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { HostMessage } from './contract.ts';
import { connectHost } from './host.ts';
import { createFrame } from '../test-support/host-frame.ts';
import type { GuestLoadState } from './workspace.ts';

test('project knowledge guards ids and returns only the requested results', async () => {
  const guest = createFrame();
  const host = connectHost({ target: guest, acceptSource: () => true });
  const reply = (message: Omit<Extract<HostMessage, { type: 'result' }>, 'channel' | 'v' | 'type'>) =>
    guest.dispatch(new MessageEvent('message', { data: { channel: OPENCHAMBER_SDK_CHANNEL, v: 1, type: 'result', ...message } }));
  await expect(host.listKnowledge(' ')).rejects.toMatchObject({ code: 'HOST_REJECTED' });
  for (const offset of [-1, 0.5, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1]) {
    await expect(host.listKnowledge('p1', { plansOffset: offset })).rejects.toMatchObject({ code: 'HOST_REJECTED' });
    await expect(host.listKnowledge('p1', { todosOffset: offset })).rejects.toMatchObject({ code: 'HOST_REJECTED' });
  }
  await expect(host.readKnowledgePlan('p1', '')).rejects.toMatchObject({ code: 'HOST_REJECTED' });
  expect(guest.posted.map((message) => message.type)).toEqual(['hello']);

  const listing = host.listKnowledge('p1', { plansOffset: 200, todosOffset: 5 });
  const list = guest.posted.at(-1);
  if (list?.type !== 'knowledge-list') throw new Error('Expected knowledge list');
  expect(list.payload).toEqual({ projectId: 'p1', plansOffset: 200, todosOffset: 5 });
  const snapshot = { kind: 'knowledge', projectId: 'p1', state: 'ready', complete: false, plansTotal: 200, todosTotal: 5, plans: [], todos: [] } as const;
  reply({ id: list.id, ok: true, payload: { ...snapshot, plans: [], todos: [] } });
  await expect(listing).resolves.toEqual(snapshot);

  const reading = host.readKnowledgePlan('p1', 'plan');
  const read = guest.posted.at(-1);
  if (read?.type !== 'knowledge-read-plan') throw new Error('Expected plan read');
  const content = { id: 'plan', title: 'Plan', body: '## Steps' };
  reply({ id: read.id, ok: true, payload: content });
  await expect(reading).resolves.toEqual(content);

  const opening = host.openKnowledgePlan('p1', 'plan');
  const open = guest.posted.at(-1);
  if (open?.type !== 'knowledge-open-plan') throw new Error('Expected plan open');
  reply({ id: open.id, ok: false, error: 'That plan is not in this project.', code: 'NOT_FOUND' });
  await expect(opening).rejects.toMatchObject({ code: 'NOT_FOUND' });
  host.dispose();
});

test('knowledge subscriptions only deliver their project and release on unsubscribe, refusal and dispose', async () => {
  const guest = createFrame();
  const host = connectHost({ target: guest, acceptSource: () => true });
  const updates: string[] = [];
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 } as const;
  const dispatch = (data: HostMessage) => guest.dispatch(new MessageEvent('message', { data }));
  const subscription = host.onKnowledge('p1', (snapshot) => updates.push(snapshot.state));
  const call = guest.posted.at(-1);
  if (call?.type !== 'knowledge-subscribe') throw new Error('Expected knowledge subscription');
  const update = (projectId: string, state: GuestLoadState) => dispatch({ ...envelope, type: 'knowledge', payload: {
    subscriptionId: call.payload.subscriptionId, snapshot: {
      kind: 'knowledge', projectId, state, complete: state === 'ready', plansTotal: 0, todosTotal: 0, plans: [], todos: [],
    },
  } });
  update('p1', 'loading');
  dispatch({ ...envelope, type: 'result', id: call.id, ok: true });
  const unsubscribe = await subscription;
  update('p2', 'ready');
  update('p1', 'ready');
  unsubscribe();
  update('p1', 'error');
  expect(updates).toEqual(['loading', 'ready']);
  expect(guest.posted.at(-1)).toMatchObject({ type: 'knowledge-unsubscribe', payload: { subscriptionId: call.payload.subscriptionId } });

  const refused = host.onKnowledge('p1', () => {});
  const second = guest.posted.at(-1);
  if (second?.type !== 'knowledge-subscribe') throw new Error('Expected second knowledge subscription');
  dispatch({ ...envelope, type: 'result', id: second.id, ok: false, error: 'Not granted.', code: 'NOT_GRANTED' });
  await expect(refused).rejects.toMatchObject({ code: 'NOT_GRANTED' });
  expect(guest.posted.at(-1)).toMatchObject({ type: 'knowledge-unsubscribe', payload: { subscriptionId: second.payload.subscriptionId } });

  const pending = host.onKnowledge('p1', () => {});
  const third = guest.posted.at(-1);
  if (third?.type !== 'knowledge-subscribe') throw new Error('Expected pending knowledge subscription');
  host.dispose();
  await expect(pending).rejects.toMatchObject({ code: 'HOST_UNAVAILABLE' });
  expect(guest.posted.at(-1)).toMatchObject({ type: 'knowledge-unsubscribe', payload: { subscriptionId: third.payload.subscriptionId } });
});
