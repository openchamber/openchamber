import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
const { createNotificationEmitters, formatGuestNotificationTitle } = await import(process.argv[2]
  ? pathToFileURL(path.resolve(process.argv[2], 'build/server/lib/notifications/guest-notify.js'))
  : '@openchamber/web/server/lib/notifications/guest-notify.js');
let time = 0;
const guests = ['a', 'b', 'c', 'd', 'e'].map(id => ({
  id, name: 'Inbox', notifyEnabled: true, capabilities: ['notify'], capabilityGrants: ['notify'],
}));
const deliveries = [];
let current;
let disable = true;
const { guestNotificationEmitter: { send } } = createNotificationEmitters({
  listGuests: async () => guests,
  now: () => time,
  async readSettingsFromDiskMigrated() {
    if (disable) guests[0].enabled = false;
    return { notificationMode: 'always' };
  },
  async pushPluginNotification(notice) { deliveries.push(notice); },
  emitDesktopNotification(payload) { current = payload; return true; },
  broadcastUiNotification(payload, options) {
    assert.equal(payload, current);
    assert.equal(payload.showWhenFocused, true);
    assert.equal(payload.tag, deliveries.at(-1).pushTag);
    assert.equal(options.desktopNotificationDelivered, true);
  },
});
const input = { title: ' New ', body: ' message ', tag: 'job' };
assert.equal((await send('a', input)).status, 403);
assert.equal(deliveries.length, 0);
disable = false;
guests[0].enabled = true;
let active = true;
assert.equal((await send('a', input, { verifyActive() { const old = active; active = false; return old; } })).status, 401);
for (const guest of guests.slice(0, 4)) {
  for (let i = 0; i < 5; i++) assert.equal((await send(guest.id, input)).result.delivered, true);
  assert.equal((await send(guest.id, input)).retryAfter, 60);
}
time = 59001;
assert.equal((await send('e', input)).retryAfter, 1);
time = 60000;
assert.equal((await send('e', input)).result.delivered, true);
assert.equal(deliveries.length, 21);
assert.equal(formatGuestNotificationTitle('Inbox', 'inbox: hi'), 'inbox: hi');
console.log(JSON.stringify([deliveries[0], deliveries.at(-1), formatGuestNotificationTitle('Inbox', 'x'.repeat(500))]));
