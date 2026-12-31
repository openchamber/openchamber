import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/dispatch-results/${name}.js`)));
  const owner = await load('remote-owner');
  const { createParentDelivery } = await load('parent-delivery');
  const { SUBAGENT_CONTEXT_HOOK, createSubagentContextCallback } = await load('subagent-context');
  const remoteOwner = { hub: 'one', hubLabel: 'One', sessionId: 'parent', chosenByAuto: true };
  const metadata = { openchamber: { kind: 'operator-child', remoteOwner } };
  assert.equal(owner.ownerKeyOfSession({ metadata }), 'remote:one:parent');
  const entry = { sessionId: 'child', parentSessionId: 'parent', id: 'a', messageId: 'minted' };
  const message = owner.takeoverMessage(entry, 'Test', 'Machine');
  const writes = [];
  const outbox = () => ({ async write(row) { writes.push(row); } });
  const now = () => 1711100000000;
  await owner.writeToOutbox(outbox(), { ...entry, remoteOwner }, message, now());
  assert.equal(writes[0].metadata, message.metadata);
  const notify = await owner.createTakeoverReporter({
    outbox, now, machineLabel: () => 'Machine', hasFollower: async () => false,
  })('child', metadata, {});
  assert.equal(writes.length, 1);
  await notify();
  assert.equal(writes[1].wake, false);
  assert.equal(writes[1].final, true);
  delete writes[1].id;
  const second = { ...entry, id: 'b' };
  const group = [entry, second];
  const failed = new Error('disk');
  const sender = createParentDelivery({
    outbox, now, isCurrent: () => true, isSessionArchived: () => true,
    postToParent: async (_, post) => {
      assert.equal(post.resume, false);
      throw Object.assign(new Error('retry'), { status: 409 });
    },
    persist: async ids => {
      assert.deepEqual(ids, ['a', 'b']);
      assert.equal(second.messageId, entry.messageId);
      assert.notEqual(entry.messageId, 'minted');
      second.messageId = 'changed';
      throw failed;
    },
  });
  await assert.rejects(sender.deliver(entry, message, group), error => error === failed);
  assert.equal(entry.messageId, 'minted');
  assert.equal(second.messageId, 'changed');
  let handler;
  const callback = createSubagentContextCallback({ client: assert.fail, resolveDirectory: assert.fail });
  callback.registerRoutes({ post(_, __, run) { handler = run; } }, { json: () => null }, () => false);
  const denied = await handler({}, { status(code) { assert.equal(code, 401); return this; }, json: value => value });
  return { writes, group, denied, SUBAGENT_CONTEXT_HOOK };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Remote owner, takeover, grouped delivery rollback, authorization and OpenCode hook match');
