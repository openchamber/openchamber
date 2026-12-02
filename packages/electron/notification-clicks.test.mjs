import assert from 'node:assert/strict';
import test from 'node:test';

import { createNotificationClicks } from './notification-clicks.mjs';

test('a notification link runs the click it was shown with, once', () => {
  const clicks = createNotificationClicks({ protocol: 'openchamber' });
  const seen = [];
  const link = clicks.link('n 1', () => seen.push('n 1'));
  assert.equal(link, 'openchamber://notification/n%201');
  assert.equal(new URL(link).hostname, 'notification');
  assert.equal(decodeURIComponent(new URL(link).pathname.slice(1)), 'n 1');
  assert.equal(clicks.click('n 1'), true);
  assert.equal(clicks.click('n 1'), false);
  assert.equal(clicks.click('unknown'), false);
  assert.deepEqual(seen, ['n 1']);
});

test('only the latest notifications keep their click', () => {
  const clicks = createNotificationClicks({ protocol: 'openchamber' });
  for (let index = 0; index < 201; index += 1) clicks.link(`n${index}`, () => {});
  assert.equal(clicks.click('n0'), false);
  assert.equal(clicks.click('n200'), true);
});

test('a session notification still names its session, so a click after a restart opens it', () => {
  const clicks = createNotificationClicks({ protocol: 'openchamber' });
  const link = new URL(clicks.link('n1', () => {}, { sessionId: 'ses_1', hostId: 'remote-a' }));
  assert.equal(link.searchParams.get('session'), 'ses_1');
  assert.equal(link.searchParams.get('host'), 'remote-a');
  assert.equal(new URL(clicks.link('n2', () => {}, { hostId: 'remote-a' })).search, '');
  assert.equal(new URL(clicks.link('n3', () => {}, { sessionId: 'ses_1', messageId: 'msg_9' })).searchParams.get('message'), 'msg_9');
});
