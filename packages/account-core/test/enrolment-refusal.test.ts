import { describe, expect, test } from 'bun:test';

import {
  createKeysApi, encodeHead, enrolmentCodeKey, generateEcdhPair, generateEcdsaPair, generateEnrolmentCode, headDigest, keyCommit,
  newEnrolmentId, newIncarnation, randomBytes, sealKeyGrant, sealKeyring, signHead, softwareDeviceKeys, toBase64Url, type Head,
} from '../src/index.ts';
import { checkEnrolment, type CeremonyContext } from '../src/keys/ceremonies.ts';
import { headToWire } from '../src/keys/keys-api.ts';
import type { AccountKeyState, PendingEnrolment } from '../src/keys/contracts.ts';

const deviceId = () => `dev_${toBase64Url(randomBytes(20)).replace(/[-_]/g, 'a').slice(0, 26)}`;
const newDevice = async () => softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));

async function serviceOnlyApproval(mode: 'sealed' | 'code-bound') {
  const keyspace = 'acct:refusal_user';
  const incarnation = newIncarnation();
  const machine = await newDevice();
  const machineId = deviceId();
  const forger = await newDevice();
  const forgerId = deviceId();
  const adk = randomBytes(32);
  const keyring = await sealKeyring({ keyspace, incarnation, generation: 1, idKey: randomBytes(32), keys: new Map([[1, adk]]) });
  const first: Head = {
    v: 1, keyspace, incarnation, seq: 1, prev: null, generation: 1,
    keyCommit: toBase64Url(await keyCommit(adk, keyspace, incarnation, 1)), keyringDigest: await headDigest(keyring),
    devices: [{ id: forgerId, kind: 'server', encPub: toBase64Url(forger.encPublicKey), signPub: toBase64Url(forger.signPublicKey), addedSeq: 1, revokedSeq: null }],
    recovery: { encPub: toBase64Url(forger.encPublicKey), signPub: toBase64Url(forger.signPublicKey), sinceSeq: 1 },
    signer: { type: 'device', id: forgerId }, at: 1,
  };
  const firstBytes = encodeHead(first);
  const adding: Head = {
    ...first, seq: 2, prev: await headDigest(firstBytes), at: 2,
    devices: [...first.devices, { id: machineId, kind: 'server', encPub: toBase64Url(machine.encPublicKey), signPub: toBase64Url(machine.signPublicKey), addedSeq: 2, revokedSeq: null }],
  };
  const addingBytes = encodeHead(adding);
  const enrolmentId = newEnrolmentId();
  const code = generateEnrolmentCode();
  const enrolNonce = randomBytes(16);
  const wrap = await sealKeyGrant({
    purpose: 'device-key', keyspace, incarnation, generation: 1, recipientPublicKey: machine.encPublicKey, key: adk, head: await headDigest(addingBytes),
    ...(mode === 'sealed' ? { mode: 'sealed' as const, binding: '' } : { mode: 'code-bound' as const, binding: enrolmentId, codeKey: await enrolmentCodeKey(generateEnrolmentCode(), enrolNonce) }),
  });
  const heads = [
    headToWire({ bytes: firstBytes, signature: await signHead(firstBytes, forger) }),
    headToWire({ bytes: addingBytes, signature: await signHead(addingBytes, forger) }),
  ];
  const answers = new Map<string, unknown>([
    [`/v1/keys/enrolments/${enrolmentId}`, { status: 'approved', wrap: toBase64Url(wrap) }],
    ['/v1/keys/heads?after=0', { heads }],
  ]);
  const fetchImpl = Object.assign(async (input: URL | RequestInfo) => {
    const url = new URL(input instanceof Request ? input.url : input);
    const answer = answers.get(`${url.pathname}${url.search}`);
    return answer ? Response.json(answer) : new Response('{}', { status: 404 });
  }, { preconnect: fetch.preconnect });
  const pending: PendingEnrolment = {
    type: 'enrol', keyspace, enrolmentId, code, codeKey: toBase64Url(await enrolmentCodeKey(code, enrolNonce)), expiresAt: Date.now() + 600_000,
    secret: toBase64Url(randomBytes(32)),
  };
  let state: AccountKeyState = { deviceId: machineId, keyspaces: {}, pending };
  const ctx: CeremonyContext = {
    api: createKeysApi({ baseUrl: 'https://api.invalid', token: async () => 'token', fetchImpl }),
    store: { read: async () => state, write: async (next) => { state = next; }, deviceKeys: async () => machine, remove: async () => undefined },
    keyspace, deviceId: machineId, deviceKind: 'server',
  };
  return { ctx, pending, keyspaces: () => state.keyspaces };
}

describe('a new machine and an approval only the account service vouches for', () => {
  test('refuses a sealed approval when nobody compared codes on the machine', async () => {
    const { ctx, pending, keyspaces } = await serviceOnlyApproval('sealed');
    await expect(checkEnrolment(ctx, pending)).rejects.toThrow('A sealed approval needs the codes compared on both devices');
    expect(keyspaces()).toEqual({});
  });

  test('refuses a code-bound approval made without the code the machine shows', async () => {
    const { ctx, pending, keyspaces } = await serviceOnlyApproval('code-bound');
    await expect(checkEnrolment(ctx, pending)).rejects.toThrow();
    expect(keyspaces()).toEqual({});
  });
});
