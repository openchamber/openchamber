import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/guests/${name}.js`)).href);
  const marks = await load('marks');
  const mentions = await load('mentions');
  const guest = { id: 'notes', service: { entry: 'index.js' }, marks: true, mentions: { label: 'Notes' },
    capabilityGrants: ['service', 'marks'] };
  assert.equal(marks.mayGuestShowMarks(guest), true);
  assert.equal(mentions.isMentionGuest(guest), true);
  let token = 'first';
  const map = marks.createGuestMarks({ guestIdOfToken: value => value === token ? guest.id : null });
  const target = { sessionId: 'one' };
  const mark = { text: 'build', tone: 'info', icon: 'tools' };
  const put = (where, value, permit) => map.set(guest.id, token, where, value, permit);
  assert.equal(put(target, mark), 'changed');
  assert.equal(map.list(guest.id)[0].target, target);
  assert.equal(map.list(guest.id)[0].mark, mark);
  assert.equal(put(target, { ...mark, url: null }, () => assert.fail()), 'unchanged');
  assert.equal(put(target, null, () => false), 'limited');
  for (let i = 1; i < 200; i++) assert.equal(put({ directory: '/work', branch: String(i) }, mark), 'changed');
  assert.equal(put({ directory: '/work' }, mark, () => assert.fail()), 'full');
  assert.equal(put(target, null), 'changed');
  token = 'second';
  assert.equal(map.dropEnded(guest.id), true);
  assert.equal(map.set(guest.id, 'first', target, mark), 'ended');
  assert.deepEqual(map.list(guest.id), []);
  const calls = [];
  const callService = async request => {
    calls.push(request);
    if (request.guestId === 'broken') throw new Error('unavailable');
    return { status: 200, body: JSON.stringify({ items: [{}, { id: '1', title: ' Item ' }], text: ' Value ' }) };
  };
  const groups = await mentions.searchGuestMentions({ guests: [{ ...guest, id: 'broken' }, guest, { ...guest, enabled: false }],
    query: 'Item', directory: null, persistPath: 'settings', callService });
  assert.deepEqual(groups, [{ guestId: 'notes', label: 'Notes', items: [{ id: '1', title: 'Item' }] }]);
  const params = { guest, id: '1', persistPath: 'settings', callService };
  assert.equal(await mentions.resolveGuestMention(params), 'Value');
  await assert.rejects(mentions.resolveGuestMention({ ...params, callService: async () => ({ status: 200, body: '{}' }) }),
    { code: 'MENTION_FAILED' });
  return { calls, groups };
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => resolve(reference, path)));
console.log('Guest marks identity, limits, process replacement and partial mention search match');
