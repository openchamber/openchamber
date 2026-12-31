import assert from 'node:assert/strict';
import { login, profile, until } from './clients.ts';
import { startFixture } from './fixture.ts';

const [on, off] = process.argv.slice(2);
assert.ok(on && off && on !== off);
const fixture = startFixture();
const { owner, guest, calls } = fixture;
const a = await profile(on);
const b = await profile(on);
const inbox = '/api/openchamber/received-pages';
const status = '/api/openchamber-account/status';
type Requester = Awaited<ReturnType<typeof a.start>>;

async function check(client: Requester, account: string) {
  const before = calls.length;
  await until(`${account} inbox`, async () => {
    const response = await client(inbox);
    assert.equal(response.status, 200);
    assert.ok(Array.isArray((await response.json()).pages));
    return calls.slice(before).includes(`${account}:inbox`);
  });
}

try {
  const sender = await a.start();
  await login(sender, 'owner');
  await check(sender, 'owner');
  const recipient = await b.start();
  await login(recipient, 'guest');
  await check(recipient, 'guest');
  console.log('Both signed-in profiles reached their Relay inboxes');
  const restored = await b.start();
  await check(restored, 'guest');
  assert.equal(guest.devices.length, 1);
  const before = calls.length;
  guest.delivery = false;
  await until('Pages permission denied', async () => {
    await (await restored(inbox)).text();
    return guest.refused > 0;
  });
  assert.ok(!calls.slice(before).includes('guest:inbox'));
  assert.equal((await (await restored(status)).json()).accounts[0]?.id, 'guest');
  guest.delivery = true;
  await check(restored, 'guest');
  console.log('Restart restored delivery; denying Pages preserved Account');
  const [device] = guest.devices;
  await until('guest channel', async () => guest.connected(device));
  guest.revoke(device);
  const count = guest.accepted;
  await until('revocation', async () => (await (await restored(status)).json()).accounts.length === 0);
  await (await restored(inbox)).text();
  assert.equal(guest.accepted, count);
  await check(sender, 'owner');
  const disabled = await a.start(off);
  const requests = owner.requests + guest.requests;
  assert.equal((await disabled(status)).status, 404);
  await (await disabled(inbox)).text();
  assert.equal(owner.requests + guest.requests, requests);
  assert.equal(owner.accepted + guest.accepted, calls.length);
  console.log('Revocation isolated to guest; Account OFF made no issuer request');
} finally {
  try { await Promise.all([a.close(), b.close()]); } finally { await fixture.stop(); }
}
