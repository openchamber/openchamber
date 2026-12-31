import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
const { createNotificationTriggerRuntime } = await import(process.argv[2]
  ? pathToFileURL(resolve(process.argv[2], 'build/server/lib/notifications/runtime.js'))
  : '@openchamber/web/server/lib/notifications/runtime.js');
const server = createServer((req, res) => {
  const id = req.url.split('?')[0].split('/').at(-1);
  res.setHeader('content-type', 'application/json');
  res.end(JSON.stringify({ id, title: ' Sample ', directory: '/fixture' }));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const events = [];
  const runtime = createNotificationTriggerRuntime({
    buildOpenCodeUrl: path => `http://127.0.0.1:${server.address().port}${path}`,
    getOpenCodeAuthHeaders: () => ({}),
    readSettingsFromDisk: async () => ({ nativeNotificationsEnabled: true, notifyOnWaitingOnYou: true }),
    buildTemplateVariables: async () => ({ session_name: ' Session ' }),
    extractLastMessageText: event => event.properties.info.parts?.[0]?.text,
    fetchLastAssistantMessageText: async () => 'fallback',
    prepareNotificationLastMessage: async ({ message }) => message,
    resolveNotificationTemplate: (pattern, variables) => pattern.replace('{last_message}', variables.last_message),
    shouldApplyResolvedTemplateMessage: () => true,
    emitDesktopNotification(value) { events.push(['desktop', value.tag, value.title, value.body]); return true; },
    broadcastUiNotification(value, state) { events.push(['ui', value.tag, state.desktopNotificationDelivered]); },
    sendPushToAllUiSessions(value) { events.push(['web', value.tag, value.data.url]); return true; },
    async sendApnsToAllUiSessions(value) { events.push(['phone', value.tag, value.body]); return true; },
    deliverToExtensionChannels({ notification: item }) { events.push(['extension', item.kind, item.sessionName, item.directory]); },
  });
  const send = (type, sessionID, extra) => runtime.maybeSendPushForTrigger({ type, properties: { sessionID, ...extra } });
  const ready = { type: 'message.updated', properties: { turnEnded: true, info: { sessionID: 'ready', id: 'm', finish: 'stop', role: 'assistant' } } };
  await runtime.maybeSendPushForTrigger(ready, { verdict: Promise.resolve({ messageId: 'm', kind: 'waitingOnYou', isCurrent: () => true }) });
  await runtime.maybeSendPushForTrigger(ready);
  assert.equal(events.filter(([type]) => type === 'desktop').length, 1);
  runtime.rememberPublication('fail', 'msg', 'previous');
  assert.equal(runtime.peekTurnReply('fail'), 'msg');
  await send('session.error', 'fail', { error: { message: 'problem' } });
  assert.equal(runtime.peekTurnReply('fail'), undefined);
  await send('form.created', 'ignore', { form: { id: 'early' } });
  await send('form.settled', 'ignore', { formID: 'early' });
  await send('form.created', 'ask', { form: { id: 'a', title: 'Plan mode', fields: [{ description: 'Answer?' }] } });
  await send('permission.asked', 'perm', { id: 'p', action: 'read', resources: ['notes'], message: 'Held by safety net' });
  await sleep(700);
  await send('permission.replied', 'perm', { requestID: 'p' });
  await send('permission.asked', 'perm', { id: 'p' });
  await runtime.notifyAutoReviewEnded({ status: 'clean', sessionId: 'review' });
  runtime.notifyShareAnswer({ sessionId: 'page', title: 'Title', label: 'A', summary: 'first' });
  runtime.notifyShareAnswer({ sessionId: 'page', title: 'Title', label: 'B', summary: 'second' });
  await runtime.clearSessionPushNotifications('page', { turnStart: true });
  await sleep(2200);
  assert.deepEqual(events.filter(([type]) => type === 'desktop').map(([, tag]) => tag).sort(),
    ['ready-ready', 'error-fail', 'question-ask', 'permission-perm:p', 'review-review', 'share-page'].sort());
  assert.equal(events.filter(([type]) => type === 'extension').length, 6);
  runtime.forgetTurnReplies();
  console.log(JSON.stringify(events.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))));
} finally {
  server.close();
  server.closeAllConnections();
}
