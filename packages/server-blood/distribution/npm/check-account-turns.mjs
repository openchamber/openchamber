import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const load = name => import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications', `${name}.js`))
  : `@openchamber/web/server/lib/notifications/${name}.js`);
const { createAssistantReplies } = await load('assistant-replies');
const { createTurnDecisions, pushesHere } = await load('turn-push');
const { createPluginPush, resolvePluginPushTag } = await load('plugin-push');
const { createPushTags } = await load('push-tags');
const verdict = Promise.resolve(null);
const idle = { type: 'session.idle', properties: { sessionID: 's' } };
const replies = createAssistantReplies(async (event, options) => {
  assert.equal(event, idle);
  assert.equal(options.verdict, verdict);
});
replies.rememberAssistantStep({ role: 'assistant', sessionID: 's', id: 'm', mode: 'agent', modelID: 'model' });
assert.deepEqual(replies.withRememberedStep({ id: 'm' }), { id: 'm', agent: 'agent', mode: 'agent', modelID: 'model' });
const other = { id: 'n' };
assert.equal(replies.withRememberedStep(other), other);
replies.rememberPublication('s', 'answer', 'text');
await replies.recoveredPublication('s', '/root', (event, directory, id) => {
  assert.equal(directory, '/root');
  assert.equal(id, 'answer');
  return verdict;
}, idle);
assert.deepEqual(replies.take('s'), { id: 'answer', text: 'text' });
const calls = [];
let remote;
const decisions = createTurnDecisions(async (id, space, stamp, kind, replyId) => {
  calls.push([id, space, stamp, kind, replyId]);
  return { deadlineAt: 123, async confirm() { return true; }, async settled() { calls.push('settled'); } };
}, subscribe => {
  subscribe({ nodeId: 'n', sessionId: 's', messageId: 'm', turnId: 't', kind: 'ready', replyId: 'r', announcedAt: 1 });
  return () => {};
}, (payload, space) => { remote = { payload, space }; }, () => 2);
assert.equal(pushesHere(remote.space, remote.payload), true);
assert.equal(pushesHere(remote.space, idle), false);
remote.payload.properties.turnEndedAt = 3;
assert.equal(decisions.start(remote.payload, 's', remote.space, 3, assert.fail), 'r');
await decisions.push(remote.payload, 's', remote.space, async deadline => { calls.push(deadline); return true; });
assert.equal(calls[0][2], remote.payload.properties.turnMessage);
assert.deepEqual(calls.slice(1), [123, 'settled']);
const pushTags = createPushTags(null, null);
const seen = [];
const push = createPluginPush({
  pushTags, readSettings: async () => ({ notificationMode: 'always' }), isWindowFocused: assert.fail,
  readSessionSummary: async id => ({ found: true, name: id }), phoneBodyOf: () => '', buildSessionDeepLinkUrl: id => id,
  async fanoutPush(notice) {
    assert.equal(pushTags.open.get(notice.tag), notice.claim);
    seen.push(notice.tag);
  },
});
for (let i = 0; i < 12; i++) await push({ title: 'notice', tag: `item-${i}`, sessionId: 's' });
assert.equal(pushTags.open.size, 10);
assert.deepEqual([...pushTags.open.keys()], seen.slice(2));
console.log(JSON.stringify({ calls, seen, scoped: resolvePluginPushTag('named', 'scope') }));
