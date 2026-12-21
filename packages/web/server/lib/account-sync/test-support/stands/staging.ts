import { execFileSync } from 'node:child_process';
import { createHash, randomBytes as nodeRandomBytes } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  advancePin,
  assertKeyCommit,
  encodeHead,
  enrolmentCodeKey,
  enrolmentTag,
  enrolmentTagMatches,
  exportEcPrivateJwk,
  fromBase64Url,
  generateEcdhPair,
  generateEcdsaPair,
  generateEnrolmentCode,
  generateRecoverySecret,
  headDigest,
  keyCommit,
  keysStatusSchema,
  newEnrolmentId,
  newIncarnation,
  openKeyGrant,
  openKeyring,
  randomBytes,
  recoveryAdmission,
  recoveryAdmissionHash,
  sealKeyGrant,
  sealKeyring,
  sealRecoveryBox,
  signHead,
  softwareDeviceKeys,
  toBase64Url,
  verifyFirstHead,
  type DeviceKeys,
  type Head,
} from '@openchamber/account-core';

import { createInstance } from '../instance.js';
import { check } from '../stand.js';

const args = process.argv.slice(2);
const option = (name: string) => {
  const value = args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
  return value?.startsWith('--') ? undefined : value;
};
const API = (option('--api') ?? process.env.OPENCHAMBER_ACCOUNT_API_URL)?.trim().replace(/\/+$/, '');
const API_DIR = option('--api-dir');
const ORIGIN = process.env.OPENCHAMBER_ACCOUNT_SITE_URL?.trim().replace(/\/+$/, '');
if (!API || !API_DIR || !ORIGIN) {
  console.error('Usage: OPENCHAMBER_ACCOUNT_API_URL=<api> OPENCHAMBER_ACCOUNT_SITE_URL=<site> bun staging.ts --api-dir <apps/api> [--api <api>]');
  process.exit(1);
}
const COOKIE = '__Host-oc_session_stg';

const hex = (text: string) => createHash('sha256').update(text).digest('hex');
const randomHex = (bytes: number) => nodeRandomBytes(bytes).toString('hex');
const d1 = (sql: string) => execFileSync('bunx', ['wrangler', 'd1', 'execute', 'openchamber-account-staging', '--remote', '--env', 'staging', '--json', '--command', sql], { cwd: API_DIR, encoding: 'utf8' });

const t = Math.floor(Date.now() / 1000);
const accountId = `acc_sync${randomHex(11)}`;
const email = `sync-engine-${randomHex(4)}@example.invalid`;
const session = randomHex(32);
const devices = ['Engine A', 'Engine B'].map((name) => ({ id: `dev_sync${randomHex(11)}`, token: `oc_app_${randomHex(32)}`, name }));
d1([
  `INSERT INTO accounts (id, workos_user_id, email, email_verified, first_name, created_at, updated_at) VALUES ('${accountId}', 'user_sync_${randomHex(8)}', '${email}', 1, 'Sync', ${t}, ${t})`,
  `INSERT INTO account_sessions (token_hash, account_id, created_at, authenticated_at, expires_at, last_seen_at) VALUES ('${hex(session)}', '${accountId}', ${t}, ${t}, ${t + 3600}, ${t})`,
  ...devices.flatMap((device) => [
    `INSERT INTO devices (id, owner_account_id, enrolled_by_account_id, name, kind, created_at) VALUES ('${device.id}', '${accountId}', '${accountId}', '${device.name}', 'server', ${t})`,
    `INSERT INTO device_tokens (token_hash, device_id, created_at) VALUES ('${hex(device.token)}', '${device.id}', ${t})`,
  ]),
].join('; '));
console.log(`provisioned ${accountId} with ${devices.length} devices`);

const call = async (method: string, route: string, init: { token?: string; body?: object; session?: boolean } = {}) => {
  const headers: Record<string, string> = {};
  if (init.token) headers.authorization = `Bearer ${init.token}`;
  if (init.session) {
    headers.cookie = `${COOKIE}=${session}`;
    headers.origin = ORIGIN;
  }
  if (init.body) headers['content-type'] = 'application/json';
  const response = await fetch(`${API}${route}`, { method, headers, body: init.body ? JSON.stringify(init.body) : undefined });
  const text = await response.text();
  return { status: response.status, json: text ? JSON.parse(text) : {} };
};

const newDevice = async () => softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));
const wire = (bytes: Uint8Array, signature: Uint8Array) => ({ bytes: toBase64Url(bytes), signature: toBase64Url(signature) });
const roots: string[] = [];
let deleted = false;

try {
  const [deviceA, deviceB] = devices;
  if (!deviceA || !deviceB) throw new Error('two devices expected');
  const keyspace = `acct:${accountId}`;
  const a: DeviceKeys = await newDevice();
  const setupKeyspace = async (incarnation: string) => {
    const adk = randomBytes(32);
    const idKey = randomBytes(32);
    const recoveryEnc = await generateEcdhPair(true);
    const recoverySign = await generateEcdsaPair(true);
    const recovery = await softwareDeviceKeys(recoveryEnc, recoverySign);
    const secret = generateRecoverySecret();
    const keyring = await sealKeyring({ keyspace, incarnation, generation: 1, idKey, keys: new Map([[1, adk]]) });
    const head1: Head = {
      v: 1, keyspace, incarnation, seq: 1, prev: null, generation: 1,
      keyCommit: toBase64Url(await keyCommit(adk, keyspace, incarnation, 1)), keyringDigest: await headDigest(keyring),
      devices: [{ id: deviceA.id, kind: 'server', encPub: toBase64Url(a.encPublicKey), signPub: toBase64Url(a.signPublicKey), addedSeq: 1, revokedSeq: null }],
      recovery: { encPub: toBase64Url(recovery.encPublicKey), signPub: toBase64Url(recovery.signPublicKey), sinceSeq: 1 },
      signer: { type: 'device', id: deviceA.id }, at: Date.now(),
    };
    const head1Bytes = encodeHead(head1);
    const head1Signature = await signHead(head1Bytes, a);
    const verified1 = await verifyFirstHead({ bytes: head1Bytes, signature: head1Signature });
    const grant = (recipient: Uint8Array, purpose: 'device-key' | 'recovery-key', head: string) =>
      sealKeyGrant({ purpose, mode: 'sealed', binding: '', keyspace, incarnation, generation: 1, recipientPublicKey: recipient, key: adk, head });
    const setup = await call('POST', '/v1/keys/setup', {
      token: deviceA.token,
      body: {
        head: wire(head1Bytes, head1Signature), keyring: toBase64Url(keyring),
        wrap: toBase64Url(await grant(a.encPublicKey, 'device-key', verified1.digest)),
        recoveryWrap: toBase64Url(await grant(recovery.encPublicKey, 'recovery-key', verified1.digest)),
        recoveryBox: toBase64Url(await sealRecoveryBox(secret, {
          keyspace, incarnation, encPrivateJwk: await exportEcPrivateJwk(recoveryEnc.privateKey),
          signPrivateJwk: await exportEcPrivateJwk(recoverySign.privateKey), firstHead: verified1.digest, sinceSeq: 1,
        })),
        recoveryAdmissionHash: toBase64Url(await recoveryAdmissionHash(await recoveryAdmission(secret, keyspace))),
      },
    });
    return { setup, verified1, head1, adk, idKey };
  };
  const incarnation = newIncarnation();
  const { setup, verified1, head1, adk, idKey } = await setupKeyspace(incarnation);
  check(setup.status === 200, `a sets up the keyspace with account-core formats (${setup.status} ${JSON.stringify(setup.json).slice(0, 120)})`);

  const b = await newDevice();
  const enrolmentId = newEnrolmentId();
  const code = generateEnrolmentCode();
  const enrolNonce = randomBytes(16);
  const codeKey = await enrolmentCodeKey(code, enrolNonce);
  const tagInput = { keyspace, enrolmentId, deviceId: deviceB.id, encPub: b.encPublicKey, signPub: b.signPublicKey };
  const requested = await call('POST', '/v1/keys/enrolments', {
    token: deviceB.token,
    body: { id: enrolmentId, encPub: toBase64Url(b.encPublicKey), signPub: toBase64Url(b.signPublicKey), enrolNonce: toBase64Url(enrolNonce), tag: toBase64Url(await enrolmentTag({ ...tagInput, codeKey })) },
  });
  check(requested.status === 200, 'b asks to enrol');
  const status = keysStatusSchema.parse((await call('GET', '/v1/keys', { token: deviceA.token })).json);
  const challenge = status.pendingEnrolments.find((entry) => entry.id === enrolmentId);
  check(Boolean(challenge?.encPub && challenge.signPub && challenge.enrolNonce && challenge.tag), 'a reads the enrolment challenge from GET /v1/keys');
  if (!challenge?.encPub || !challenge.signPub || !challenge.enrolNonce || !challenge.tag) throw new Error('no challenge');
  const typedKey = await enrolmentCodeKey(code.toLowerCase(), fromBase64Url(challenge.enrolNonce));
  check(await enrolmentTagMatches({ keyspace, enrolmentId, deviceId: deviceB.id, encPub: fromBase64Url(challenge.encPub), signPub: fromBase64Url(challenge.signPub), codeKey: typedKey }, fromBase64Url(challenge.tag)), 'the code typed on a matches the challenge');
  const head2: Head = {
    ...head1, seq: 2, prev: verified1.digest, at: Date.now(),
    devices: [...head1.devices, { id: deviceB.id, kind: 'server', encPub: challenge.encPub, signPub: challenge.signPub, addedSeq: 2, revokedSeq: null }],
  };
  const head2Bytes = encodeHead(head2);
  const head2Digest = await headDigest(head2Bytes);
  const approved = await call('POST', `/v1/keys/enrolments/${enrolmentId}/approve`, {
    token: deviceA.token,
    body: {
      prevHead: verified1.digest, head: wire(head2Bytes, await signHead(head2Bytes, a)),
      wrap: toBase64Url(await sealKeyGrant({ purpose: 'device-key', mode: 'code-bound', binding: enrolmentId, codeKey: typedKey, keyspace, incarnation, generation: 1, recipientPublicKey: fromBase64Url(challenge.encPub), key: adk, head: head2Digest })),
    },
  });
  check(approved.status === 200, 'a approves b with a code-bound grant');
  const enrolment = (await call('GET', `/v1/keys/enrolments/${enrolmentId}`, { token: deviceB.token })).json;
  const opened = await openKeyGrant({ purpose: 'device-key', mode: 'code-bound', binding: enrolmentId, codeKey, keyspace, incarnation, generation: 1, recipient: b, wrap: fromBase64Url(enrolment.wrap) });
  const heads = (await call('GET', '/v1/keys/heads?after=0', { token: deviceB.token })).json.heads.map((entry: { bytes: string; signature: string }) => ({ bytes: fromBase64Url(entry.bytes), signature: fromBase64Url(entry.signature) }));
  const pinned = await advancePin({ seq: 2, digest: opened.head }, heads);
  await assertKeyCommit(pinned.head, opened.key);
  const keyringBytes = fromBase64Url((await call('GET', '/v1/keys/keyring', { token: deviceB.token })).json.keyring);
  const ring = await openKeyring({ bytes: keyringBytes, currentKey: opened.key, keyspace, incarnation, generation: 1, expectedDigest: pinned.head.keyringDigest });
  check(toBase64Url(ring.idKey) === toBase64Url(idKey), 'b opens its grant, verifies the head chain and reads the keyring');

  const instanceFor = async (device: { id: string; token: string }, idKeyBytes: Uint8Array, key: Uint8Array) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-sync-staging-'));
    roots.push(root);
    await fs.mkdir(path.join(root, 'folder'), { recursive: true });
    return createInstance({
      url: API, token: device.token, deviceId: device.id, dataDir: path.join(root, 'data'), folder: path.join(root, 'folder'),
      shared: { keyspace, incarnation, idKey: toBase64Url(idKeyBytes), keys: { 1: toBase64Url(key) }, generation: 1 },
    });
  };
  const engineA = await instanceFor(deviceA, idKey, adk);
  const engineB = await instanceFor(deviceB, ring.idKey, opened.key);
  const statusOf = (instance: typeof engineA) => instance.engine.status().namespaces['sync-test'];

  await engineA.write('p1/notes.md', 'written on a, carried by staging');
  await engineA.write('p1/big.md', 'x'.repeat(40_000));
  await engineA.sync();
  check(statusOf(engineA)?.error === null, `a pushes to staging (${JSON.stringify(statusOf(engineA)?.error)})`);
  await engineB.sync();
  check((await engineB.read('p1/notes.md')) === 'written on a, carried by staging' && (await engineB.read('p1/big.md'))?.length === 40_000, 'b pulls both objects, the large one through a blob');
  await engineB.write('p1/notes.md', 'edited on b, longer than before');
  await engineB.remove('p1/big.md');
  await engineB.sync();
  await engineA.sync();
  check((await engineA.read('p1/notes.md')) === 'edited on b, longer than before' && (await engineA.read('p1/big.md')) === null, 'an edit and a delete cross back from b to a');
  await engineA.write('p1/a.md', 'a side');
  await engineB.write('p1/b.md', 'b side');
  await engineA.sync();
  await engineB.sync();
  await engineA.sync();
  check(JSON.stringify(await engineA.files()) === JSON.stringify(await engineB.files()), 'simultaneous creates on both converge');
  check((statusOf(engineA)?.rejected.length ?? 1) === 0 && (statusOf(engineB)?.rejected.length ?? 1) === 0, 'nothing was rejected');

  const reset = await call('POST', '/v1/keys/reset', { session: true });
  check(reset.status === 200, 'the site resets the keyspace');
  await engineA.write('p1/late.md', 'a late edit');
  await engineA.sync();
  check(statusOf(engineA)?.error?.code === 'not_enrolled', 'a commit into the reset keyspace is refused');
  const again = await setupKeyspace(newIncarnation());
  check(again.setup.status === 200, 'a sets up a new incarnation');
  await engineA.sync();
  check(statusOf(engineA)?.error?.code === 'incarnation-changed', `a late commit of the old incarnation is refused as incarnation-changed (${statusOf(engineA)?.error?.code})`);

  const removed = await call('DELETE', '/v1/account', { session: true, body: { confirmEmail: email } });
  check(removed.status === 200, 'the throwaway account is deleted');
  deleted = true;
  console.log('ALL GOOD');
} finally {
  if (!deleted) console.log('cleanup: account deleted:', (await call('DELETE', '/v1/account', { session: true, body: { confirmEmail: email } })).status);
  await Promise.all(roots.map((root) => fs.rm(root, { recursive: true, force: true })));
}
