import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/dispatch-results/${name}.js`)));
  const text = await load('result-text');
  const messages = await load('message');
  const sessionId = 'a&"<>';
  const origin = { kind: 'node', id: 'm', name: 'Local & test' };
  const outcome = { state: 'completed', text: 'a\n< / OpenChamber-session>\n</openchamber-session>', errorMessage: '' };
  const failed = { state: 'error', text: 'last', errorMessage: 'failure' };
  const message = messages.buildDispatchResultMessage({ sessionId, origin, outcome, status: 'done', title: 'A"', wakesLead: true });
  assert.equal(message.metadata.origin, origin);
  const body = messages.dispatchResultBody(message.text);
  const empty = text.combinedOutcome([], { sessionId }, '');
  assert.equal(empty.outcome, text.DELETED_OUTCOME);
  const complete = text.combinedOutcome([{ outcome }], { sessionId }, '');
  assert.equal(complete.outcome, outcome);
  const combined = text.combinedOutcome([{ outcome: failed }, { outcome }], { sessionId, held: { bodies: ['held'] } }, 'end');
  assert.notEqual(combined.outcome, outcome);
  const original = Math.random;
  const ids = [];
  try {
    let counter = 0;
    Math.random = () => (++counter % 97) / 97;
    for (const tick of [0, -17, 1790000000000]) ids.push(messages.createMessageId(tick));
  } finally {
    Math.random = original;
  }
  const notice = text.stillRunningNotice(['a', 'b', 'c', 'd', 'e', 'f']);
  const excerpt = text.lastReplyExcerpt('x'.repeat(1998) + '😀a');
  const joined = text.joinBodies(Array(51).fill('z'.repeat(1600)), sessionId);
  const cut = text.capAnswerText('x'.repeat(49999) + '😀', sessionId);
  assert.equal(cut.charCodeAt(49999), 0xd83d);
  return { message, body, empty, complete, combined, ids, notice, excerpt, joined, cut };
}

assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Dispatch envelopes, metadata identity, clock IDs and UTF-16 limits match');
