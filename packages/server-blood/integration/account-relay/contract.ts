import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { generateEcdhPair, generateEcdsaPair, softwareDeviceKeys } from '../../../account-core/src/device-keys.ts';
import type { JsonObject } from '../../../account-core/src/json.ts';
import { prepareSetup } from '../../../account-core/src/keys/ceremonies.ts';
import type { AccountKeyState } from '../../../account-core/src/keys/contracts.ts';
import { createKeysApi } from '../../../account-core/src/keys/keys-api.ts';
import { startFixture } from './fixture.ts';

const fixture = startFixture();
const { owner, guest } = fixture;
const relay = 'https://relay.test';
const tls = { ca: readFileSync('/etc/ssl/certs/ca-certificates.crt') };
const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const inbox = (token: string) => fetch(`${relay}/a/inbox`, { headers: bearer(token), tls, redirect: 'error' });
async function enroll(id: string) {
  const post = (path: string, input: JsonObject) => fetch(owner.origin + path, { method: 'POST', body: JSON.stringify(input) });
  const flow = await (await post('/v1/auth/device/start', { installId: crypto.randomUUID() })).json();
  const poll = () => post('/v1/auth/device/token', { deviceCode: flow.deviceCode });
  assert.equal((await poll()).status, 202);
  const approval = await fetch(flow.verificationUriComplete, { method: 'POST', headers: { origin: owner.origin }, redirect: 'error' });
  assert.ok(approval.ok);
  const session = await (await poll()).json();
  assert.equal(session.status, 'approved');
  assert.ok(session.token.startsWith('oc_app_'));
  assert.equal((await poll()).status, 400);
  assert.equal(session.account.id, id);
  const deviceId = session.device.id;
  const request = (path: string, input?: JsonObject) => fetch(owner.origin + path, { headers: bearer(session.token),
    method: input ? 'POST' : 'GET', body: JSON.stringify(input) });
  assert.equal((await (await request('/v1/account')).json()).account.id, id);
  assert.equal((await inbox(session.token)).status, 403);
  const keys = await softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));
  let state: AccountKeyState | null = null;
  const draft = await prepareSetup({
    api: createKeysApi({ baseUrl: owner.origin, token: async () => session.token }),
    deviceId, keyspace: `acct:${id}`, deviceKind: 'server',
    store: { deviceKeys: async () => keys, read: async () => state, write: async value => { state = value; }, remove: async () => { state = null; } },
  });
  await draft.publish();
  assert.equal((await inbox(session.token)).status, 200);
  const channel = () => new WebSocket(`${owner.origin.replace('http:', 'ws:')}/v1/account/channel`,
    ['openchamber.channel', `token.${session.token}`]);
  return { token: session.token, request, deviceId, channel,
    signOut: () => fetch(`${owner.origin}/v1/devices/self`, { method: 'DELETE', headers: bearer(session.token) }) };
}
try {
  const a = await enroll('owner');
  const b = await enroll('guest');
  assert.equal((await inbox(`oc_app_${randomBytes(18).toString('base64url')}`)).status, 401);
  const directory = await (await a.request('/v1/people?email=guest%40example.invalid')).json();
  assert.equal(directory.accountId, 'guest');
  assert.ok(directory.keyspace.heads.length === 1 && directory.keyspace.incarnation === guest.incarnation);
  assert.equal((await inbox(a.token)).status, 200);
  const opaque = (size: number) => randomBytes(size).toString('base64url');
  const shareId = opaque(16);
  const send = async (client: typeof a, path: string, input?: JsonObject) => fetch(relay + path, {
    headers: bearer(client.token), tls, redirect: 'error', method: input ? 'POST' : 'GET', body: JSON.stringify(input),
  });
  const upload = { shareId, kind: 'page', wantsAnswer: true, expiresAt: Date.now() + 600000,
    document: opaque(128), recipientAccountId: 'guest', wraps: { [b.deviceId]: opaque(64) },
    manifest: { deviceId: a.deviceId, signature: opaque(64), context: opaque(100), digest: opaque(32) } };
  guest.delivery = false;
  assert.equal((await send(a, '/a', upload)).status, 403);
  guest.delivery = true;
  assert.ok((await send(a, '/a', upload)).ok);
  assert.equal((await send(a, `/a/${shareId}`)).status, 404);
  assert.equal((await (await send(b, '/a/inbox')).json()).shares[0]?.shareId, shareId);
  const received = await (await send(b, `/a/${shareId}`)).json();
  assert.ok(received.wrap === upload.wraps[b.deviceId] && !received.wraps && received.document === upload.document);
  const answer = { deviceId: b.deviceId, answer: opaque(64), signature: opaque(64) };
  assert.ok((await send(b, `/a/${shareId}/answer`, answer)).ok);
  assert.equal((await send(b, `/a/${shareId}/answer`, answer)).status, 409);
  const readState = async (client: typeof a) => (await (await send(client, '/a/states', { ids: [shareId] })).json()).states[0];
  assert.equal((await readState(b)).status, 'missing');
  const result = await readState(a);
  assert.ok(result.status === 'answered' && result.answeredAt && result.answer.answer === answer.answer);
  assert.equal((await send(a, `/a/${shareId}/close`, { ifUnanswered: true })).status, 409);
  assert.ok((await send(a, `/a/${shareId}/close`, {})).ok);
  console.log('Relay restricted the document to its recipient and the answer to its sender');
  guest.delivery = false;
  assert.equal((await inbox(b.token)).status, 403);
  assert.equal((await (await b.request('/v1/account')).json()).account.pageDelivery, false);
  guest.delivery = true;
  assert.equal((await inbox(b.token)).status, 200);
  assert.ok((await b.signOut()).ok);
  assert.equal((await inbox(b.token)).status, 401);
  assert.equal((await b.request('/v1/account')).status, 401);
  assert.equal((await inbox(a.token)).status, 200);
  const socket = a.channel();
  const signal = AbortSignal.timeout(5000);
  await once(socket, 'open', { signal });
  const notification = once(socket, 'message', { signal });
  owner.revoke(a.deviceId);
  assert.equal(JSON.parse((await notification)[0].data).t, 'revoked');
  assert.equal((await inbox(a.token)).status, 401);
  assert.equal((await a.request('/v1/account')).status, 401);
  console.log('Two device logins, paired Pages access, permission loss, sign-out and revocation passed');
} finally {
  await fixture.stop();
}
