import assert from 'node:assert/strict';
import test from 'node:test';

import { extensionDeepLink, extensionHostRoute, extensionLinkTarget, findReusableHostWindowIndex, hostReuseCandidate, notificationOpenSessionPayload, notificationTargetDeepLink, workflowRunDeepLink, workflowRunHostRoute, workflowRunLinkTarget, readTrackerItemTarget, resolveForwardedNotificationRuntimeKey, resolveHostEntryForRuntimeKey, resolveSenderHostId, resolveWindowHostId, runtimeKeyForDeepLinkHost, stampForwardedNotification, windowRouteEvent, withWindowRoute, deepLinkHostForRuntimeKey } from './notification-host-routing.mjs';

test('local runtime key resolves to a local host entry', () => {
  assert.deepEqual(resolveHostEntryForRuntimeKey('local', {
    hosts: [],
    localUrl: 'http://127.0.0.1:3912',
    localClientToken: 'tok',
  }), { id: 'local', url: 'http://127.0.0.1:3912', clientToken: 'tok', requestHeaders: {} });
});

test('local runtime key without a local server has no target', () => {
  assert.equal(resolveHostEntryForRuntimeKey('local', {
    hosts: [],
    localUrl: null,
    localClientToken: '',
  }), null);
});

test('host runtime key resolves the matching configured host', () => {
  const hosts = [
    { id: 'abc', url: 'https://one.example' },
    { id: 'def', url: 'https://two.example' },
  ];
  assert.equal(resolveHostEntryForRuntimeKey('host:def', {
    hosts,
    localUrl: null,
    localClientToken: '',
  }), hosts[1]);
});

test('unknown host runtime key resolves to null', () => {
  assert.equal(resolveHostEntryForRuntimeKey('host:missing', {
    hosts: [{ id: 'abc', url: 'https://one.example' }],
    localUrl: null,
    localClientToken: '',
  }), null);
});

test('other runtime keys are not routable', () => {
  const deps = { hosts: [], localUrl: 'http://127.0.0.1:3912', localClientToken: '' };
  assert.equal(resolveHostEntryForRuntimeKey('url:https://example.com', deps), null);
  assert.equal(resolveHostEntryForRuntimeKey('transient', deps), null);
  assert.equal(resolveHostEntryForRuntimeKey('', deps), null);
  assert.equal(resolveHostEntryForRuntimeKey(undefined, deps), null);
});

test('runtime keys are trimmed before resolution', () => {
  assert.deepEqual(resolveHostEntryForRuntimeKey('  local  ', {
    hosts: [],
    localUrl: 'http://127.0.0.1:3912',
    localClientToken: '',
  }), { id: 'local', url: 'http://127.0.0.1:3912', clientToken: '', requestHeaders: {} });
});

const reuseDeps = {
  hosts: [
    { id: 'host-a', url: 'https://a.example.com' },
    { id: 'host-b', url: 'https://b.example.com', apiUrl: 'https://api.b.example.com' },
  ],
  localUrl: 'http://127.0.0.1:3912',
  localClientToken: 'tok',
};

test('reuse finds the window whose renderer reports the host', () => {
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: 'host:host-b', hostWindowId: null }],
    'host-b',
    reuseDeps,
  ), 0);
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: 'host:host-b', hostWindowId: null }],
    'host-a',
    reuseDeps,
  ), -1);
});

test('a reported key wins over the window creation tag', () => {
  const switched = [{ runtimeKey: 'host:host-b', hostWindowId: 'host-a' }];
  assert.equal(findReusableHostWindowIndex(switched, 'host-b', reuseDeps), 0);
  assert.equal(findReusableHostWindowIndex(switched, 'host-a', reuseDeps), -1);
});

test('a window that has not reported yet is reused by its creation tag', () => {
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: '', hostWindowId: 'host-a' }],
    'host-a',
    reuseDeps,
  ), 0);
  // A booting window is still preferred over nothing when no ready window exists.
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: 'host:host-b', hostWindowId: null }, { runtimeKey: '', hostWindowId: 'host-a' }],
    'host-a',
    reuseDeps,
  ), 1);
});

test('a reported key that resolves to no host does not fall back to the tag', () => {
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: 'url:https://gone.example', hostWindowId: 'host-a' }],
    'host-a',
    reuseDeps,
  ), -1);
});

test('a url runtime key is reused for the host it belongs to', () => {
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: 'url:https://api.b.example.com', hostWindowId: null }],
    'host-b',
    reuseDeps,
  ), 0);
});

test('the local runtime key is reused for the local host', () => {
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: 'local', hostWindowId: null }],
    'local',
    reuseDeps,
  ), 0);
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: 'local', hostWindowId: null }],
    'local',
    { hosts: [], localUrl: null, localClientToken: '' },
  ), -1);
});

test('destroyed windows are skipped and a ready match beats a booting one', () => {
  assert.equal(findReusableHostWindowIndex(
    [null, { runtimeKey: 'host:host-a', hostWindowId: null }],
    'host-a',
    reuseDeps,
  ), 1);
  assert.equal(findReusableHostWindowIndex(
    [{ runtimeKey: '', hostWindowId: 'host-a' }, { runtimeKey: 'host:host-a', hostWindowId: 'host-b' }],
    'host-a',
    reuseDeps,
  ), 1);
});

test('host windows forward their own host id regardless of the renderer key', () => {
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: 'url:https://b.example.com', hostWindowId: 'host-b' }), 'host:host-b');
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: 'host:stale', hostWindowId: 'host-b' }), 'host:host-b');
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: 'local', hostWindowId: 'host-b' }), 'host:host-b');
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: '', hostWindowId: 'host-b' }), 'host:host-b');
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: undefined, hostWindowId: ' host-b ' }), 'host:host-b');
});

test('a window tagged for the local instance forwards the local key', () => {
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: 'host:x', hostWindowId: 'local' }), 'local');
});

test('the sender host is the runtime the window reports, not its creation tag', () => {
  // Opened for host-a, switched in place to Local: its notifications are Local.
  assert.equal(resolveSenderHostId({ runtimeKey: 'local', hostWindowId: 'host-a' }, reuseDeps), 'local');
  assert.equal(resolveSenderHostId({ runtimeKey: 'host:host-b', hostWindowId: 'host-a' }, reuseDeps), 'host-b');
  assert.equal(resolveSenderHostId({ runtimeKey: 'url:https://api.b.example.com', hostWindowId: null }, reuseDeps), 'host-b');
  const stamped = stampForwardedNotification(
    { payload: { sessionId: 'ses_x', runtimeKey: 'local' } },
    resolveSenderHostId({ runtimeKey: 'local', hostWindowId: 'host-a' }, reuseDeps),
  );
  assert.equal(stamped.runtimeKey, 'local');
});

test('the sender host falls back to the creation tag only before the window reports', () => {
  assert.equal(resolveSenderHostId({ runtimeKey: '', hostWindowId: 'host-a' }, reuseDeps), 'host-a');
  assert.equal(resolveSenderHostId({ runtimeKey: null, hostWindowId: null }, reuseDeps), null);
  // A reported key that names no saved host leaves the renderer key in charge.
  assert.equal(resolveSenderHostId({ runtimeKey: 'url:https://gone.example', hostWindowId: 'host-a' }, reuseDeps), null);
});

test('a window resolves to the host it reports, and a closed or missing window to none', () => {
  const window = (destroyed) => ({ __ocRuntimeKey: 'host:host-b', __ocHostWindowId: 'host-a', isDestroyed: () => destroyed });
  assert.equal(resolveWindowHostId(window(false), reuseDeps), 'host-b');
  assert.equal(resolveWindowHostId(window(true), reuseDeps), null);
  assert.equal(resolveWindowHostId(null, reuseDeps), null);
});

test('untagged windows keep the renderer-provided runtime key', () => {
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: 'local', hostWindowId: null }), 'local');
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: 'host:host-a', hostWindowId: undefined }), 'host:host-a');
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: 'url:https://b.example.com', hostWindowId: '' }), 'url:https://b.example.com');
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: '  local  ', hostWindowId: null }), 'local');
  assert.equal(resolveForwardedNotificationRuntimeKey({ runtimeKey: undefined, hostWindowId: null }), '');
});

test('url runtime keys match the host entry their API URL belongs to', () => {
  const deps = {
    hosts: [
      { id: 'host-a', url: 'https://a.example.com', apiUrl: 'https://api.a.example.com' },
      { id: 'host-b', url: 'https://b.example.com/' },
    ],
    localUrl: 'http://127.0.0.1:3912',
    localClientToken: '',
  };
  // A window bound to the entry's API URL (apiUrl wins, url as fallback).
  assert.equal(resolveHostEntryForRuntimeKey('url:https://api.a.example.com', deps)?.id, 'host-a');
  assert.equal(resolveHostEntryForRuntimeKey('url:https://b.example.com', deps)?.id, 'host-b');
  // Unknown origins stay unroutable.
  assert.equal(resolveHostEntryForRuntimeKey('url:https://c.example.com', deps), null);
});

test('a wrapped forwarded payload from a tagged window carries the window tag, not the nested key', () => {
  const stamped = stampForwardedNotification(
    { payload: { title: 't', sessionId: 'ses_x', runtimeKey: 'host:stale' } },
    'b-tag',
  );
  assert.equal(stamped.runtimeKey, 'host:b-tag');
  assert.equal(stamped.title, 't');
  assert.equal(stamped.sessionId, 'ses_x');
  // The nested payload copy is stripped: maybeShowNativeNotification
  // normalizes again, and a surviving nested runtimeKey would shadow the
  // stamp.
  assert.equal(stamped.payload, undefined);
});

test('a forwarded payload from an untagged window keeps the renderer key', () => {
  const stamped = stampForwardedNotification(
    { payload: { title: 't', runtimeKey: 'url:https://b.example' } },
    null,
  );
  assert.equal(stamped.runtimeKey, 'url:https://b.example');
  assert.equal(stamped.payload, undefined);
});

test('a deep link host id resolves like a notification runtime key', () => {
  const deps = {
    hosts: [{ id: 'host-a', url: 'https://a.example.com' }],
    localUrl: 'http://127.0.0.1:3912',
    localClientToken: '',
  };
  assert.equal(runtimeKeyForDeepLinkHost(' host-a '), 'host:host-a');
  assert.equal(resolveHostEntryForRuntimeKey(runtimeKeyForDeepLinkHost('host-a'), deps), deps.hosts[0]);
  assert.equal(resolveHostEntryForRuntimeKey(runtimeKeyForDeepLinkHost('local'), deps)?.id, 'local');
  assert.equal(resolveHostEntryForRuntimeKey(runtimeKeyForDeepLinkHost('missing'), deps), null);
  // A crafted id stays a host id and cannot select a host by URL.
  assert.equal(runtimeKeyForDeepLinkHost('url:https://a.example.com'), 'host:url:https://a.example.com');
  assert.equal(runtimeKeyForDeepLinkHost(''), '');
  assert.equal(runtimeKeyForDeepLinkHost(null), '');
  for (const hostId of ['host-a', 'local']) assert.equal(runtimeKeyForDeepLinkHost(deepLinkHostForRuntimeKey(runtimeKeyForDeepLinkHost(hostId))), runtimeKeyForDeepLinkHost(hostId));
  assert.equal(deepLinkHostForRuntimeKey('url:https://a.example.com'), '');
});

test('a flat forwarded payload is stamped the same way', () => {
  const stamped = stampForwardedNotification({ title: 't', runtimeKey: 'host:x' }, null);
  assert.equal(stamped.runtimeKey, 'host:x');
});

test('a notification click opens the reply it announced', () => {
  assert.deepEqual(notificationOpenSessionPayload({
    sessionId: 'ses_1',
    directory: '/work/project',
    runtimeKey: 'local',
    messageId: 'msg_1',
  }), { sessionId: 'ses_1', directory: '/work/project', runtimeKey: 'local', messageId: 'msg_1' });
});

test('a notification without a session opens nothing', () => {
  assert.equal(notificationOpenSessionPayload({ title: 'Ready', body: 'Done' }), null);
  assert.deepEqual(notificationOpenSessionPayload({ sessionId: 'ses_1', directory: '  ', messageId: '' }), {
    sessionId: 'ses_1',
    directory: null,
  });
});
test('a forwarded pull request notification keeps the address and folder its click opens', () => {
  const stamped = stampForwardedNotification({ payload: {
    title: 'Merged', kind: 'pull-request', itemUrl: 'https://github.com/acme/app/pull/7', directory: '/work/app',
  } }, 'h1');
  assert.deepEqual(readTrackerItemTarget(stamped), {
    url: 'https://github.com/acme/app/pull/7', directory: '/work/app', runtimeKey: 'host:h1',
  });
});

test('a click target is only a plain web address', () => {
  for (const itemUrl of ['javascript:alert(1)', 'file:///etc/passwd', 'openchamber://session/x', 'https://user:pass@github.com/a/b/pull/1', 'not a url', '', undefined]) {
    assert.equal(readTrackerItemTarget({ itemUrl, directory: '/work/app' }), null, String(itemUrl));
  }
});

test('a host window opens a session or a tracker item through its route', () => {
  assert.equal(withWindowRoute('http://127.0.0.1:3000/', { sessionId: 'ses_a', messageId: 'msg_1' }), 'http://127.0.0.1:3000/?session=ses_a&message=msg_1');
  const opened = new URL(withWindowRoute('openchamber-ui://app/index.html', { trackerItem: { url: 'https://github.com/acme/app/pull/7', directory: '/work/app' } }));
  assert.equal(opened.searchParams.get('item'), 'https://github.com/acme/app/pull/7');
  assert.equal(opened.searchParams.get('itemDir'), '/work/app');
  assert.equal(opened.searchParams.has('session'), false);
  assert.deepEqual(windowRouteEvent({ trackerItem: { url: 'https://github.com/acme/app/pull/7' } }), ['openchamber:open-tracker-item', { url: 'https://github.com/acme/app/pull/7' }]);
  assert.deepEqual(windowRouteEvent({ sessionId: 'ses_a' }), ['openchamber:open-session', { sessionId: 'ses_a' }]);
});

test('a question of a run without a session links to that run, its folder and its host', () => {
  assert.equal(workflowRunDeepLink({ workflowRunId: 'wf_1', directory: '/work/app' }, 'openchamber', 'srv'), 'openchamber://workflow-run/wf_1?dir=%2Fwork%2Fapp&host=srv');
  assert.equal(workflowRunDeepLink({ workflowRunId: 'wf_1', directory: '/work/app', sessionId: 'ses_1' }, 'openchamber'), null);
  assert.equal(workflowRunDeepLink({ workflowRunId: 'wf_1' }, 'openchamber'), null);
  const link = { value: 'wf_1', raw: 'openchamber://workflow-run/wf_1?dir=%2Fwork%2Fapp&host=srv' };
  assert.deepEqual(workflowRunLinkTarget(link), { runId: 'wf_1', directory: '/work/app', runtimeKey: 'host:srv' });
  assert.equal(workflowRunLinkTarget({ value: 'wf_1', raw: 'openchamber://workflow-run/wf_1' }), null);
  assert.equal(workflowRunHostRoute({ runtimeKey: 'host:missing', runId: 'wf_1', directory: '/work/app' }, { hosts: [], localUrl: null, localClientToken: null }), null);
  assert.equal(withWindowRoute('http://localhost:5173/', { workflowRun: { runId: 'wf_1', directory: '/work/app' } }), 'http://localhost:5173/?workflowRun=wf_1&workflowDir=%2Fwork%2Fapp');
  assert.deepEqual(windowRouteEvent({ workflowRun: { runId: 'wf_1', directory: '/work/app' } }), ['openchamber:open-workflow-run', { runId: 'wf_1', directory: '/work/app' }]);
});

test('an extension notification links to that extension and its host and validates the id', () => {
  assert.equal(extensionDeepLink({ guestId: 'codex-forecast' }, 'openchamber', 'srv'), 'openchamber://extension/codex-forecast?host=srv');
  assert.equal(extensionDeepLink({ guestId: 'codex-forecast', sessionId: 'ses_1' }, 'openchamber', 'srv'), null);
  assert.equal(extensionDeepLink({ guestId: 'NotKebab' }, 'openchamber', 'srv'), null);
  assert.equal(notificationTargetDeepLink({ guestId: 'codex-forecast' }, 'openchamber', 'srv'), 'openchamber://extension/codex-forecast?host=srv');
  assert.deepEqual(extensionLinkTarget({ value: 'codex-forecast', raw: 'openchamber://extension/codex-forecast?host=srv' }), { guestId: 'codex-forecast', runtimeKey: 'host:srv' });
  const longId = `a${'b'.repeat(64)}`;
  assert.equal(extensionDeepLink({ guestId: longId }, 'openchamber', 'srv'), `openchamber://extension/${longId}?host=srv`);
  assert.deepEqual(extensionLinkTarget({ value: longId, raw: `openchamber://extension/${longId}` }), { guestId: longId });
  assert.equal(extensionLinkTarget({ value: `${longId}.`, raw: `openchamber://extension/${longId}.` }), null);
  assert.equal(extensionLinkTarget({ value: 'NotKebab', raw: 'openchamber://extension/NotKebab' }), null);
  assert.equal(extensionHostRoute({ runtimeKey: 'host:missing', guestId: 'codex-forecast' }, { hosts: [], localUrl: null, localClientToken: null }), null);
  assert.equal(withWindowRoute('http://localhost:5173/', { extension: { guestId: 'codex-forecast' } }), 'http://localhost:5173/?extension=codex-forecast');
  assert.deepEqual(windowRouteEvent({ extension: { guestId: 'codex-forecast' } }), ['openchamber:open-extension', { guestId: 'codex-forecast' }]);
});

test('an extension notification never reuses a Mini Chat or detached panel window, which cannot open extensions', () => {
  const window = (fields) => ({ isDestroyed: () => false, ...fields });
  const main = window({ __ocRuntimeKey: 'host:host-a' });
  const miniChat = window({ __ocRuntimeKey: 'host:host-b', __ocMiniChat: true });
  const detached = window({ __ocRuntimeKey: 'host:host-b', __ocContextWindowOwnerId: 7 });
  const full = window({ __ocRuntimeKey: 'host:host-b' });
  const reused = (windows, route) => findReusableHostWindowIndex(windows.map((entry) => hostReuseCandidate(entry, route)), 'host-b', reuseDeps);
  const extension = { extension: { guestId: 'codex-forecast' } };

  assert.equal(reused([main, miniChat, detached], extension), -1);
  assert.equal(reused([main, miniChat, detached, full], extension), 3);
  assert.equal(reused([main, miniChat], { sessionId: 'ses_1' }), 1);
  assert.equal(reused([{ ...full, isDestroyed: () => true }], extension), -1);
});
