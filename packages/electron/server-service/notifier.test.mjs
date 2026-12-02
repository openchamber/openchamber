import assert from 'node:assert/strict';
import test from 'node:test';
import { notifierLine } from './notifier.mjs';

test('a notification for a session opens that session when clicked', () => {
  const line = notifierLine({ title: ' Agent finished ', body: 'Release notes are ready', sessionId: 'ses_a/b' });
  assert.ok(line.endsWith('\n'));
  assert.deepEqual(JSON.parse(line), { title: 'Agent finished', body: 'Release notes are ready', url: 'openchamber://session/ses_a%2Fb', tag: 'ses_a/b' });
});

test('a notification without a session or title still has a title and opens nothing', () => {
  assert.deepEqual(JSON.parse(notifierLine({ body: 'Update ready', tag: 'update' })), { title: 'OpenChamber', body: 'Update ready', url: null, tag: 'update' });
});
