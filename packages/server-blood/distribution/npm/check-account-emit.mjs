import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const express = createRequire(path.resolve(process.argv[3], 'package.json'))('express');
const { registerNotificationEmitRoutes, createPluginNotificationEmitter, NOTIFICATION_EMIT_PATH } = await load('emit-route');
const { createGoalNotifier } = await load('goal-notice');
const { createPullRequestNotifier } = await load('pull-request-notice');
const { readyNoticeDefaults, createWorkDoneQueue } = await load('ready-notice');
const ready = readyNoticeDefaults('en', 'completion', { modelID: 'local-1-2-3', mode: 'deep_review' });
assert.equal(ready.title, 'Deep Review is ready');
assert.equal(ready.body, 'Local 1.2 3 completed the task');
const queue = createWorkDoneQueue();
const done = Promise.withResolvers();
const timeout = setTimeout(() => done.reject(new Error('Missing work done callback')), 2000);
try {
  queue.schedule('a', 0, assert.fail);
  queue.clear();
  queue.schedule('b', 0, assert.fail);
  queue.schedule('b', 0, done.resolve);
  await done.promise;
} finally {
  clearTimeout(timeout);
  queue.clear();
}
const target = await load('session-target');
const { remember, peek, take, forget, forgetAll } = target.createTurnReplies(2);
remember('a', '1');
remember('b', '2');
remember('a', '3');
remember('c', '4');
assert.equal(peek('b'), undefined);
assert.equal(take('a'), '3');
assert.equal(peek('a'), undefined);
assert.equal(forget('c'), undefined);
assert.equal(peek('c'), undefined);
remember('d', '5');
forgetAll();
assert.equal(peek('d'), undefined);
assert.equal(target.buildQuestionDeepLinkUrl(undefined, 'workflow:panel:1/2:ask', '/a b'), '/?workflowRun=1%2F2&workflowDir=%2Fa%20b');
assert.equal(await target.resolveReplyTarget({ id: 'm' }, async () => ({ openchamber: { kind: 'btw', originalSessionID: 'a' } })), undefined);
assert.equal(await target.resolveReplyTarget({ id: 'm' }, async () => ({})), 'm');
const events = [];
const settings = { locale: 'uk', notificationMode: 'always', nativeNotificationsEnabled: true };
const notify = createGoalNotifier({
  readSettings: async () => settings, isWindowFocused: assert.fail, parentIdOf: async () => undefined,
  isSquadWorker: async id => id === 'worker',
  showInOpenClients: payload => events.push(payload),
  sendSettlePush: async payload => events.push(payload),
});
for (const status of ['complete', 'budgetLimited', 'blocked']) {
  await notify({ sessionId: 'worker', status });
  await notify({ sessionId: 'owner', status, goal: { objective: 'test', statusReason: 'verified by audit' } });
}
assert.equal(events.length, 6);
assert.equal(events[0].body, 'test');
settings.notifyOnSubtasks = false;
await notify({ sessionId: 'owner', status: 'complete' });
assert.equal(events.length, 6);
let now = 10000;
const pr = createPullRequestNotifier({
  readSettings: async () => settings, isWindowFocused: assert.fail,
  showInOpenClients: payload => events.push(payload),
  fanoutPush: async (payload, options) => events.push([payload, options]),
  sendToChannels(payload, original) { assert.equal(original, settings); events.push(payload); },
});
await pr({ item: { owner: 'a', repo: 'test', number: 42 }, event: 'merged', url: '/local', directory: '/test' });
assert.equal(events.length, 9);
assert.equal(events[6].tag, events[7][0].tag);
assert.equal(events[7][0].item.directory, '/test');
let payload;
let calls = 0;
const emitter = createPluginNotificationEmitter({
  now: () => now, readSettingsFromDiskMigrated: async () => settings,
  pushPluginNotification: async notice => { payload = notice; },
  emitDesktopNotification(notice) { assert.equal(notice, payload); return true; },
  broadcastUiNotification(notice, options) {
    assert.equal(notice, payload);
    assert.equal(options.desktopNotificationDelivered, true);
    calls++;
  },
});
const app = express();
const routes = registerNotificationEmitRoutes(app, { express, emitter, isAgentToolRequestAuthorized: req => req.headers.plugin === 'yes' });
routes.registerPluginRoute();
assert.throws(() => routes.registerApiRoute(), TypeError);
routes.registerApiRoute((_req, res) => res.sendStatus(401));
const server = app.listen(0, '127.0.0.1');
try {
  await once(server, 'listening');
  const post = async plugin => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}${NOTIFICATION_EMIT_PATH}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', plugin }, body: JSON.stringify({ body: '  test  ' }),
    });
    await response.body?.cancel();
    return response;
  };
  assert.equal((await post('no')).status, 401);
  assert.equal((await emitter.emit({})).status, 400);
  assert.equal((await post('yes')).status, 200);
  assert.equal(payload.body, 'test');
  for (let i = 1; i < 10; i++) await emitter.emit({ title: 'ok' });
  assert.equal(calls, 10);
  now += 9001;
  const capped = await post('yes');
  assert.equal(capped.status, 429);
  assert.equal(capped.headers.get('retry-after'), '1');
  now += 999;
  settings.nativeNotificationsEnabled = false;
  assert.equal((await emitter.emit({ title: 'disabled' })).body.reason, 'notifications-disabled');
  assert.equal(payload.title, 'disabled');
  assert.equal(calls, 10);
  console.log(JSON.stringify({ events, payload, calls }));
} finally {
  await new Promise(resolve => server.close(resolve));
}
