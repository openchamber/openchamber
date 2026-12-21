import { expect, test } from 'bun:test';

import { createFrame } from '../test-support/host-frame.ts';
import { OPENCHAMBER_SDK_CHANNEL } from './api-version.ts';
import type { HostMessage } from './contract.ts';
import { connectHost } from './host.ts';
import type { GuestWorkflowRunsSnapshot } from './workflows.ts';

test('workflow calls are scoped to their requested session and release subscriptions', async () => {
  const guest = createFrame();
  const host = connectHost({ target: guest, acceptSource: () => true });
  const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: 1 } as const;
  const dispatch = (data: Extract<HostMessage, { type: 'result' | 'workflow-runs' }>) =>
    guest.dispatch(new MessageEvent('message', { data }));
  const snapshot: GuestWorkflowRunsSnapshot = { kind: 'workflow-runs', sessionId: 's1', state: 'ready', runs: [], runsTotal: 0, complete: true };
  await expect(host.listWorkflowRuns(' ')).rejects.toMatchObject({ code: 'HOST_REJECTED' });
  await expect(host.listWorkflowRuns('s1', { runsOffset: -1 })).rejects.toMatchObject({ code: 'HOST_REJECTED' });
  const list = host.listWorkflowRuns('s1', { runsOffset: 0 });
  const listCall = guest.posted.at(-1);
  if (listCall?.type !== 'workflow-runs-list') throw new Error('Expected workflow list');
  expect(listCall.payload).toEqual({ sessionId: 's1', runsOffset: 0 });
  dispatch({ ...envelope, type: 'result', id: listCall.id, ok: true, payload: snapshot });
  await expect(list).resolves.toEqual(snapshot);

  const updates: string[] = [];
  const subscription = host.onWorkflowRuns('s1', (value) => updates.push(value.state));
  const subscribeCall = guest.posted.at(-1);
  if (subscribeCall?.type !== 'workflow-runs-subscribe') throw new Error('Expected workflow subscription');
  const { subscriptionId } = subscribeCall.payload;
  const push = (sessionId: string, state: GuestWorkflowRunsSnapshot['state'], id = subscriptionId, terminal?: true) => dispatch({
    ...envelope, type: 'workflow-runs', payload: { subscriptionId: id, snapshot: { ...snapshot, sessionId, state, complete: state === 'ready' }, terminal },
  });
  push('s1', 'loading');
  dispatch({ ...envelope, type: 'result', id: subscribeCall.id, ok: true });
  const unsubscribe = await subscription;
  push('s2', 'ready');
  push('s1', 'ready');
  unsubscribe();
  push('s1', 'error');
  expect(updates).toEqual(['loading', 'ready']);
  expect(guest.posted.at(-1)).toMatchObject({ type: 'workflow-runs-unsubscribe', payload: { subscriptionId } });

  const watched = host.onWorkflowRuns('s1', (value) => updates.push(value.state));
  const watchCall = guest.posted.at(-1);
  if (watchCall?.type !== 'workflow-runs-subscribe') throw new Error('Expected workflow subscription');
  dispatch({ ...envelope, type: 'result', id: watchCall.id, ok: true });
  await watched;
  push('s1', 'unavailable', watchCall.payload.subscriptionId, true);
  push('s1', 'ready', watchCall.payload.subscriptionId);
  expect(updates).toEqual(['loading', 'ready', 'unavailable']);

  const opening = host.openWorkflowRun('s1', 'run');
  const openCall = guest.posted.at(-1);
  if (openCall?.type !== 'workflow-run-open') throw new Error('Expected workflow open');
  expect(openCall.payload).toEqual({ sessionId: 's1', runId: 'run' });
  dispatch({ ...envelope, type: 'result', id: openCall.id, ok: false, error: 'Unknown run.', code: 'NOT_FOUND' });
  await expect(opening).rejects.toMatchObject({ code: 'NOT_FOUND' });
  const pending = host.onWorkflowRuns('s1', () => {});
  host.dispose();
  await expect(pending).rejects.toMatchObject({ code: 'HOST_UNAVAILABLE' });
  expect(guest.posted.at(-1)?.type).toBe('workflow-runs-unsubscribe');
});
