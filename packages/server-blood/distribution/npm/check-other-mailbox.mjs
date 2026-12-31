import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/pools/${name}.js`)));
  const { createPoolMailbox, receivePoolKnowledge, workerNotice, reply } = await load('mailbox');
  const { parseSquadInput } = await load('input');
  const { changes, answerInput, messageInput } = await load('contracts');
  const errors = [];
  for (const [action, schema, value] of [
    ['squad.configure', changes, { tasks: [{ key: 'valid', brief: 12, extra: true }] }],
    ['squad.answer', answerInput, { key: 'bad key', decision: 'approve', helper: { key: 'a' } }],
    ['squad.message', messageInput, { to: { role: 5 }, text: ' ', a: 1, b: 2, c: 3, d: 4, e: 5 }],
  ]) {
    assert.throws(() => parseSquadInput(action, schema, value), e => {
      errors.push(e.message);
      return e.statusCode === 400 && e.message.includes('Example:');
    });
  }
  const route = { hub: 'central', runId: 'pool_a', directory: '/test', requestId: 'one', agentKey: 'agent' };
  const posted = [], lengths = [], actions = [], outputs = [], acks = [];
  const enabled = async () => true;
  const mailbox = createPoolMailbox(async (...args) => { posted.push(args); }, enabled);
  const body = '😀'.repeat(130000);
  const receive = receivePoolKnowledge(() => assert.fail('Unexpected fallback'), {
    workerAction(...args) { actions.push(args); return { body }; },
    recordOutput(...args) { outputs.push(args); },
  }, () => ({
    async call(node, { action, input }) {
      assert.equal(node, 'remote');
      assert.equal(action, 'workflow-agent.pool-reply');
      lengths.push(input.chunk?.text.length);
      mailbox.answer('other', { ...input, error: 'foreign' });
      mailbox.answer(route.hub, reply.parse(input));
    },
  }), enabled);
  const store = {
    async write(entry) { assert.equal(await receive(entry, { id: 'remote', agents: true }), 'delivered'); },
    async ack(hub, ids) { acks.push([hub, ids.length]); },
  };
  const old = mailbox.bind('ses', route, () => store);
  const release = mailbox.bind('ses', route, () => store);
  old();
  assert.equal(mailbox.active('ses'), true);
  const notice = workerNotice.parse({ ...route, id: 'msg_abcdefgh', text: 'received', sessionId: 'ses', fence: 'one', kind: 'message' });
  await assert.rejects(mailbox.notice(route.hub, { ...notice, fence: 'two' }), { statusCode: 403 });
  await mailbox.notice(route.hub, notice);
  assert.equal(posted[0][1].resume, true);
  await mailbox.recordOutput(route.runId, 'ses', 'job', 27);
  assert.equal(outputs.length, 1);
  const send = action => mailbox.exchange('ses', route.runId, {}, action, 'one');
  assert.equal((await send('squad.status')).body, body);
  assert.deepEqual(lengths, [120000, 120000, 20011]);
  assert.equal((await send('squad.knowledge')).body, body);
  assert.equal(lengths.length, 4);
  assert.equal(acks.length, 2);
  release();
  assert.equal(mailbox.active('ses'), false);
  const unbind = mailbox.bind('ses', route, () => ({
    ...store, async write({ id }) {
      mailbox.answer(route.hub, { id, chunk: { index: 1, last: true, text: '{}' } });
    },
  }));
  await assert.rejects(send('squad.status'), /No current squad answer/);
  unbind();
  return { errors, posted, actions, outputs, acks, lengths };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Squad diagnostics, claim replacement, remote output, chunk ordering and acknowledgements match');
