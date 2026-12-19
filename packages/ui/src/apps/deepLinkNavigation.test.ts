import { expect, test } from 'bun:test';

import type { DeepLinkIntent } from './deepLinks';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

import { createDeepLinkQueue, notificationTapIntent, openDeepLinkUrl, openShortcutSession, routeAccountLinksToWelcome, type InstanceTarget, type NotificationTapData } from './deepLinkNavigation';
import type { SavedInstanceSwitchOutcome } from './mobileConnections';

test('a notification names its session, the message it is about, and the server that sent it', () => {
  expect(notificationTapIntent({ serverId: 'srv-b', sessionId: 'ses-b' })).toEqual({ type: 'session', sessionId: 'ses-b', serverId: 'srv-b' });
  expect(notificationTapIntent({ sessionId: 'ses-old' })).toEqual({ type: 'session', sessionId: 'ses-old' });
  expect(notificationTapIntent({ sessionId: 'ses-b', messageId: 'msg_1' })).toEqual({ type: 'session', sessionId: 'ses-b', messageId: 'msg_1' });
  expect(notificationTapIntent({ sessionId: 'ses-b', messageId: 'not a message' })).toEqual({ type: 'session', sessionId: 'ses-b' });
  expect(notificationTapIntent({})).toBeNull();
});

test('an account enrolment notification tap opens the account settings', () => {
  expect(notificationTapIntent({ url: 'openchamber://settings/account' })).toEqual({ type: 'settings', section: 'account' });
});

test('with accounts off, an account link or a stale account notification opens nothing', () => {
  useOpenChamberAccountStore.setState({ status: { available: false, reason: 'not_launched' }, loadFailed: false });
  let opened = 0;
  const stop = routeAccountLinksToWelcome(() => { opened += 1; });
  openDeepLinkUrl('openchamber://settings/account');
  stop();
  routeAccountLinksToWelcome(() => { opened += 1; })();
  expect(opened).toBe(0);
});

test('without a connected server, an account notification tap lands on the welcome screen\'s account section', () => {
  useOpenChamberAccountStore.setState({ status: { available: true, apiHost: 'api.openchamber.dev', production: true, accounts: [], signIn: null, reachable: true, machine: null }, loadFailed: false });
  let opened = 0;
  const open = () => { opened += 1; };

  openDeepLinkUrl('openchamber://settings/account');
  const stopEarly = routeAccountLinksToWelcome(open);
  expect(opened).toBe(1);

  openDeepLinkUrl('openchamber://settings/account');
  expect(opened).toBe(2);
  openDeepLinkUrl('openchamber://settings/appearance');
  expect(opened).toBe(2);
  stopEarly();

  openDeepLinkUrl('openchamber://settings/account');
  expect(opened).toBe(2);
});

test('a question of a run without a session opens that run, on the server that sent it', () => {
  expect(notificationTapIntent({ serverId: 'srv-b', url: 'openchamber://workflow-run/wf_1?dir=%2Fwork%2Fapp' })).toEqual({ type: 'workflow-run', runId: 'wf_1', directory: '/work/app', serverId: 'srv-b' });
  expect(notificationTapIntent({ url: 'openchamber://workflow-run/wf_1' })).toBeNull();
  expect(notificationTapIntent({ serverId: 'srv-b', sessionId: 'ses_b', url: 'openchamber://session/ses_b?workflowRun=wf_2' })).toEqual({ type: 'session', sessionId: 'ses_b', workflowRunId: 'wf_2', serverId: 'srv-b' });
});

test('an extension notification tap opens that extension on the server that sent it and rejects invalid ids', () => {
  expect(notificationTapIntent({ serverId: 'srv-b', instanceId: 'inst-1', url: 'openchamber://extension/codex-forecast' }))
    .toEqual({ type: 'extension', guestId: 'codex-forecast', serverId: 'srv-b', instanceId: 'inst-1' });
  expect(notificationTapIntent({ serverId: 'srv-b', url: 'openchamber://extension/NotKebab' })).toBeNull();
  expect(notificationTapIntent({ serverId: 'srv-b', url: 'openchamber://extension/' })).toBeNull();
});

test('a declined or unavailable server switch drops the queued extension intent without opening it', async () => {
  const opened: string[] = [];
  const queue = createDeepLinkQueue<DeepLinkIntent>((next) => {
    if (next.type === 'extension') opened.push(next.guestId);
    return true;
  });
  await queue.setReady('initialized', async () => 'unavailable');
  const intent = notificationTapIntent({ serverId: 'srv-b', url: 'openchamber://extension/codex-forecast' });
  if (!intent) throw new Error('expected extension intent');
  await queue.apply(intent);
  expect(opened).toEqual([]);
  await queue.setReady('initialized', null);
  expect(opened).toEqual([]);
});

test('a link outside the sealed url field does not decide what a tap opens', () => {
  const clear = { sessionId: 'ses-b', deeplink: 'openchamber://tracker-item?url=https%3A%2F%2Fgithub.com%2Facme%2Fapp%2Fpull%2F7' };
  expect(notificationTapIntent(clear)).toEqual({ type: 'session', sessionId: 'ses-b' });
});

test('a pull request notification tap opens its pull request on the server that sent it', async () => {
  const data = { serverId: 'srv-b', url: 'openchamber://tracker-item?url=https%3A%2F%2Fgithub.com%2Facme%2Fapp%2Fpull%2F7&dir=%2Fwork%2Fapp' };
  const intent = notificationTapIntent(data);
  expect(intent).toEqual({ type: 'tracker-item', url: 'https://github.com/acme/app/pull/7', directory: '/work/app', serverId: 'srv-b' });
  const opened: string[] = [];
  const switchCalls: string[] = [];
  const queue = createDeepLinkQueue<DeepLinkIntent>((next) => {
    if (next.type === 'tracker-item') opened.push(next.url);
    return true;
  });
  await queue.setReady('connected', async ({ serverId }) => { switchCalls.push(serverId ?? ''); return 'active'; });
  if (!intent) throw new Error('no intent');
  await queue.apply(intent);
  expect(switchCalls).toEqual(['srv-b']);
  expect(opened).toEqual([]);
  await queue.setReady('initialized', null);
  expect(opened).toEqual(['https://github.com/acme/app/pull/7']);
});

test('a notification tap switches once, waits for the new runtime, then opens its session', async () => {
  const opened: string[] = [];
  const queue = createDeepLinkQueue<DeepLinkIntent>((intent) => {
    if (intent.type === 'session') opened.push(intent.sessionId);
    return true;
  });
  const switchCalls: string[] = [];
  let active = 'srv-a';
  const switchToServer = async ({ serverId = '' }: InstanceTarget): Promise<SavedInstanceSwitchOutcome> => {
    switchCalls.push(serverId);
    if (serverId === active) return 'active';
    if (serverId === 'srv-b') {
      active = serverId;
      return 'switched';
    }
    return 'unavailable';
  };
  const tap = (data: NotificationTapData) => {
    const intent = notificationTapIntent(data);
    if (!intent) throw new Error('no intent');
    return queue.apply(intent);
  };

  await queue.setReady('initialized', switchToServer);
  await tap({ serverId: 'srv-a', sessionId: 'ses-a' });
  expect(switchCalls).toEqual(['srv-a']);
  expect(opened).toEqual(['ses-a']);

  await tap({ serverId: 'srv-b', sessionId: 'ses-b' });
  expect(switchCalls).toEqual(['srv-a', 'srv-b']);
  expect(opened).toEqual(['ses-a']);

  await queue.setReady('offline', switchToServer);
  await queue.setReady('connected', switchToServer);
  expect(switchCalls).toEqual(['srv-a', 'srv-b', 'srv-b']);
  expect(opened).toEqual(['ses-a', 'ses-b']);

  await tap({ serverId: 'srv-gone', sessionId: 'ses-gone' });
  expect(opened).toEqual(['ses-a', 'ses-b']);
});

test('a tap on a cold start connects its own server instead of waiting for the last one', async () => {
  const opened: string[] = [];
  const queue = createDeepLinkQueue<DeepLinkIntent>((intent) => {
    if (intent.type === 'session') opened.push(intent.sessionId);
    return true;
  });
  const switchCalls: string[] = [];
  const switchToServer = async ({ serverId = '' }: InstanceTarget): Promise<SavedInstanceSwitchOutcome> => {
    switchCalls.push(serverId);
    return switchCalls.length === 1 ? 'switched' : 'active';
  };

  await queue.setReady('offline', switchToServer);
  const intent = notificationTapIntent({ serverId: 'srv-b', sessionId: 'ses-b' });
  if (!intent) throw new Error('no intent');
  await queue.apply(intent);
  expect(switchCalls).toEqual(['srv-b']);
  expect(opened).toEqual([]);

  expect(queue.hasPendingSession()).toBe(true);
  await queue.setReady('connected', switchToServer);
  expect(opened).toEqual(['ses-b']);
  expect(queue.hasPendingSession()).toBe(false);
  await queue.setReady('initialized', switchToServer);
  expect(opened).toEqual(['ses-b']);
});

test('a held tap keeps the identity the app resolved it to, not the one in the push', async () => {
  const opened: string[] = [];
  let activeServer: string | null = 'srv-new';
  const queue = createDeepLinkQueue<DeepLinkIntent>((intent) => {
    if (intent.type === 'session') opened.push(intent.sessionId);
    return true;
  }, ({ serverId }) => activeServer !== null && activeServer !== serverId, () => ({ serverId: 'srv-new', instanceId: 'machine-1' }));
  const switchToServer = async (): Promise<SavedInstanceSwitchOutcome> => 'active';
  const heldOldPush = async () => {
    await queue.setReady('offline', switchToServer);
    const intent = notificationTapIntent({ serverId: 'srv-old', instanceId: 'machine-1', sessionId: 'ses-a' });
    if (!intent) throw new Error('no intent');
    await queue.apply(intent);
  };

  await heldOldPush();
  await queue.setReady('connected', switchToServer);
  expect(opened).toEqual(['ses-a']);

  await heldOldPush();
  activeServer = 'srv-b';
  await queue.setReady('connected', switchToServer);
  expect(opened).toEqual(['ses-a']);
});

test('a tap held for the active server opens unless the app then connects to a server known to be another one', async () => {
  const opened: string[] = [];
  let activeServer: string | null = 'srv-a';
  const queue = createDeepLinkQueue<DeepLinkIntent>((intent) => {
    if (intent.type === 'session') opened.push(intent.sessionId);
    return true;
  }, ({ serverId }) => activeServer !== null && activeServer !== serverId);
  const switchToServer = async (): Promise<SavedInstanceSwitchOutcome> => 'active';
  const heldTapFromA = async () => {
    await queue.setReady('offline', switchToServer);
    const intent = notificationTapIntent({ serverId: 'srv-a', sessionId: 'ses-a' });
    if (!intent) throw new Error('no intent');
    await queue.apply(intent);
    expect(queue.hasPendingSession()).toBe(true);
  };

  await heldTapFromA();
  activeServer = 'srv-b';
  await queue.setReady('connected', switchToServer);
  expect(opened).toEqual([]);
  expect(queue.hasPendingSession()).toBe(false);

  await heldTapFromA();
  activeServer = 'srv-a';
  await queue.setReady('connected', switchToServer);
  expect(opened).toEqual(['ses-a']);

  await heldTapFromA();
  activeServer = null;
  await queue.setReady('connected', switchToServer);
  expect(opened).toEqual(['ses-a', 'ses-a']);
});

test('the Dictate quick action asks only the draft it opens to record', () => {
  useInputStore.setState({ pendingDraftDictation: null });
  openShortcutSession({ type: 'shortcut-new-session' });
  expect(useInputStore.getState().pendingDraftDictation).toBeNull();

  openShortcutSession({ type: 'shortcut-new-session', dictate: true });
  const { draftId } = useSessionUIStore.getState().newSessionDraft;
  expect(useInputStore.getState().pendingDraftDictation).toEqual({ draftId });
});

test('an account push names the account machine, so a tap can reach a server the phone has no saved connection for yet', async () => {
  const intent = notificationTapIntent({ serverId: 'srv-c', instanceId: 'inst_c', sessionId: 'ses-c' });
  expect(intent).toEqual({ type: 'session', sessionId: 'ses-c', serverId: 'srv-c', instanceId: 'inst_c' });

  const targets: InstanceTarget[] = [];
  const opened: string[] = [];
  const queue = createDeepLinkQueue<DeepLinkIntent>((next) => {
    if (next.type === 'session') opened.push(next.sessionId);
    return true;
  });
  await queue.setReady('initialized', async (target) => { targets.push(target); return 'active'; });
  await queue.apply({ type: 'session', sessionId: 'ses-d', instanceId: 'inst_d' });
  expect(targets).toEqual([{ serverId: undefined, instanceId: 'inst_d' }]);
  expect(opened).toEqual(['ses-d']);
});
