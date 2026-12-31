import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const api = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications/push-fanout.js'))
  : '@openchamber/web/server/lib/notifications/push-fanout.js');
const web = [];
const phone = [];
const claim = { nid: 'id' };
const log = [];
let visible = false;
const send = api.createPushFanout({
  pushTags: {
    isCurrent: (_, value) => claim === value,
    countBadge: () => 3,
    recordDelivery: (value, mobile) => { assert.equal(value, claim); log.push(mobile); },
    clearEntriesForPush: (tag, mobile) => mobile ? ['a', 'b'] : [],
  },
  readSettings: async () => ({ suppressMobilePushWhileDesktopActive: true }),
  isAnyInteractiveClientVisible(suppress) { assert.equal(suppress, true); return visible; },
  sendPushToAllUiSessions(payload, options) { web.push([payload, options]); return false; },
  sendApnsToAllUiSessions(payload, options) { phone.push([payload, options]); return true; },
});
const payload = { title: 'Result', body: 'browser', phoneBody: 'phone', tag: 'job', claim,
  data: { type: 'plugin', url: api.extensionWebRoute('inbox-1') } };
assert.equal(await send({ ...payload, claim: { ...claim } }), false);
assert.equal(web.length, 0);
assert.equal(await send(payload), true);
assert.equal(phone[0][0].sealed.url, 'openchamber://extension/inbox-1');
assert.equal(phone[0][0].data.clear, 'a,b');
assert.equal(web[0][0].data.nid, 'id');
const item = { url: 'https://example.test/a?b=c', directory: '/a b' };
assert.equal(await send({ ...payload, item }), true);
assert.equal(phone[1][0].sealed.url, api.itemPhoneLink(item));
assert.equal(web[1][0].data.url, api.itemWebRoute(item));
visible = true;
assert.equal(await send(payload), false);
assert.deepEqual(log, [true, true, false]);
assert.equal(phone.length, 2);
assert.equal(api.extensionPhoneLink('/?extension=bad.id'), null);
console.log(JSON.stringify({ web, phone, run: api.workflowRunPhoneLink('/?workflowRun=a%20b&session=s%2F1') }));
