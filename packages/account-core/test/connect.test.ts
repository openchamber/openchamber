import { describe, expect, test } from 'bun:test';

import {
  aad,
  buildConnectProof,
  connectProofMessage,
  fromBase64Url,
  generateEcdhPair,
  generateEcdsaPair,
  checkRoutes,
  signDirectRoute,
  dialableRoutes,
  relayRouteMessage,
  sha256,
  signRelayRoute,
  softwareDeviceKeys,
  toBase64Url,
  verifyConnectProof,
  verifyRelayRoute,
  type ConnectProof,
  type DeviceKeys,
  type MemberSet,
} from '../src/index.ts';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const newDevice = async () => softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));

const proofFields = {
  keyspace: 'acct:acc_1', incarnation: 'inc_1', grant: 'oc_grant_abc', instanceId: 'ins_1', machineDeviceId: 'dev_machine',
  requesterDeviceId: 'dev_phone', nonce: 'AAAAAAAAAAAAAAAAAAAAAA', at: 1_700_000_000_000,
};

const jwk = { kty: 'EC', crv: 'P-256', x: 'xxxx', y: 'yyyy' };
const routeFields = {
  keyspace: 'acct:acc_1', incarnation: 'inc_1', instanceId: 'ins_1', machineDeviceId: 'dev_machine', serverId: 'srv_1',
  relayUrl: 'wss://relay.example', hostEncPubJwk: jwk,
};

describe('connect proof message', () => {
  test('is the SHA-256 of the labelled fields, at as decimal text', async () => {
    const expected = await sha256(aad('openchamber-account-v1 connect', 'acct:acc_1', 'inc_1', 'oc_grant_abc', 'ins_1', 'dev_machine', 'dev_phone',
      'AAAAAAAAAAAAAAAAAAAAAA', '1700000000000'));
    expect(hex(await connectProofMessage(proofFields))).toBe(hex(expected));
    expect(hex(expected)).toBe('f7a22836fae16854104ed848fdbaa713674f6964d5c904caa23171f8077a67d7');
  });

  test('the relay route message covers a canonical JWK whatever the key order', async () => {
    const reordered = { y: 'yyyy', x: 'xxxx', crv: 'P-256', kty: 'EC' };
    const expected = await sha256(aad('openchamber-account-v1 relay route', 'acct:acc_1', 'inc_1', 'ins_1', 'dev_machine', 'srv_1', 'wss://relay.example',
      '{"kty":"EC","crv":"P-256","x":"xxxx","y":"yyyy"}'));
    expect(hex(await relayRouteMessage({ ...routeFields, hostEncPubJwk: reordered }))).toBe(hex(expected));
    expect(hex(expected)).toBe('91e19d7ec5f0033c67cdf28f1383eff058d1b78deeb1914894e2c68074d75215');
  });
});

type Fixture = { members: MemberSet & { deviceId: string }; phone: DeviceKeys; machine: DeviceKeys };

const fixture = async (): Promise<Fixture> => {
  const phone = await newDevice();
  const machine = await newDevice();
  const device = (id: string, keys: DeviceKeys) => ({ id, kind: 'mobile', encPub: toBase64Url(keys.encPublicKey), signPub: toBase64Url(keys.signPublicKey), revoked: false });
  return { phone, machine, members: { deviceId: 'dev_phone', keyspace: 'acct:acc_1', incarnation: 'inc_1', devices: [device('dev_phone', phone), device('dev_machine', machine)] } };
};

const target = { grant: 'oc_grant_abc', instanceId: 'ins_1', machineDeviceId: 'dev_machine' };
const NOW = 1_700_000_000_000;

const proofOf = async (f: Fixture, now = NOW): Promise<ConnectProof> => {
  const proof = await buildConnectProof({ ...target, members: f.members, sign: (message) => f.phone.sign(message), now });
  if (!proof) throw new Error('no proof');
  return proof;
};

const neverSeen = () => false;

describe('connect proof', () => {
  test('a member device proves itself to the machine', async () => {
    const f = await fixture();
    const proof = await proofOf(f);
    expect(fromBase64Url(proof.nonce)).toHaveLength(16);
    expect(await verifyConnectProof({ ...target, members: f.members, proof, now: NOW + 60_000, seenNonce: neverSeen })).toEqual({ ok: true });
  });

  test('a device without keys builds no proof', async () => {
    const f = await fixture();
    expect(await buildConnectProof({ ...target, members: f.members, sign: async () => null, now: NOW })).toBeNull();
  });

  test('refusals', async () => {
    const f = await fixture();
    const proof = await proofOf(f);
    const check = (overrides: Partial<Parameters<typeof verifyConnectProof>[0]>) =>
      verifyConnectProof({ ...target, members: f.members, proof, now: NOW, seenNonce: neverSeen, ...overrides });
    const revoked = { ...f.members, devices: f.members.devices.map((device) => (device.id === 'dev_phone' ? { ...device, revoked: true } : device)) };
    const flipped = fromBase64Url(proof.sig);
    flipped[10] = (flipped[10] ?? 0) ^ 1;

    expect(await check({ members: { ...f.members, devices: f.members.devices.filter((device) => device.id !== 'dev_phone') } })).toEqual({ ok: false, reason: 'not_member' });
    expect(await check({ members: revoked })).toEqual({ ok: false, reason: 'revoked' });
    expect(await check({ instanceId: 'ins_other' })).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await check({ grant: 'oc_grant_other' })).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await check({ members: { ...f.members, incarnation: 'inc_2' } })).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await check({ proof: { ...proof, sig: toBase64Url(flipped) } })).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await check({ proof: { ...proof, deviceId: 'dev_machine' } })).toEqual({ ok: false, reason: 'bad_signature' });
    expect(await check({ now: NOW + 5 * 60_000 + 1 })).toEqual({ ok: false, reason: 'stale' });
    expect(await check({ now: NOW - 5 * 60_000 - 1 })).toEqual({ ok: false, reason: 'stale' });
    expect(await check({ seenNonce: () => true })).toEqual({ ok: false, reason: 'replayed' });
  });

  test('a signature over another label does not pass', async () => {
    const f = await fixture();
    const nonce = 'AAAAAAAAAAAAAAAAAAAAAA';
    const wrongLabel = await sha256(aad('openchamber-account-v1 relay route', 'acct:acc_1', 'inc_1', target.grant, target.instanceId, target.machineDeviceId,
      'dev_phone', nonce, String(NOW)));
    const proof = { deviceId: 'dev_phone', nonce, at: NOW, sig: toBase64Url(await f.phone.sign(wrongLabel)) };
    expect(await verifyConnectProof({ ...target, members: f.members, proof, now: NOW, seenNonce: neverSeen })).toEqual({ ok: false, reason: 'bad_signature' });
  });
});

describe('relay route signature', () => {
  test('verifies with the machine device key and fails on any change', async () => {
    const f = await fixture();
    const sig = await signRelayRoute((message) => f.machine.sign(message), routeFields);
    if (!sig) throw new Error('no signature');
    const { keyspace: _keyspace, incarnation: _incarnation, ...route } = routeFields;
    const revoked = { ...f.members, devices: f.members.devices.map((device) => (device.id === 'dev_machine' ? { ...device, revoked: true } : device)) };

    expect(await verifyRelayRoute({ members: f.members, sig, route })).toBe(true);
    expect(await verifyRelayRoute({ members: f.members, sig, route: { ...route, relayUrl: 'wss://evil.example' } })).toBe(false);
    expect(await verifyRelayRoute({ members: f.members, sig, route: { ...route, hostEncPubJwk: { ...jwk, x: 'zzzz' } } })).toBe(false);
    expect(await verifyRelayRoute({ members: f.members, sig, route: { ...route, instanceId: 'ins_other' } })).toBe(false);
    expect(await verifyRelayRoute({ members: f.members, sig, route: { ...route, machineDeviceId: 'dev_phone' } })).toBe(false);
    expect(await verifyRelayRoute({ members: revoked, sig, route })).toBe(false);
    expect(await verifyRelayRoute({ members: f.members, sig: 'not-a-signature', route })).toBe(false);
  });

  test('a machine list keeps only the routes its machine signed and marks a machine whose signed route failed', async () => {
    const f = await fixture();
    const sign = (message: Uint8Array) => f.machine.sign(message);
    const sig = await signRelayRoute(sign, routeFields);
    const lanUrl = 'http://192.168.1.10:2606';
    const lanSig = await signDirectRoute(sign, { keyspace: routeFields.keyspace, incarnation: routeFields.incarnation, instanceId: 'ins_1', machineDeviceId: 'dev_machine', url: lanUrl });
    const relay = { kind: 'relay' as const, relayUrl: routeFields.relayUrl, serverId: routeFields.serverId, hostEncPubJwk: jwk };
    const direct = { kind: 'direct' as const, url: lanUrl, sig: lanSig };
    const machines = [
      { id: 'dev_machine', instanceId: 'ins_1', routes: [direct, { ...relay, sig }] },
      { id: 'dev_machine', instanceId: 'ins_1', routes: [{ ...relay, sig: null }] },
      { id: 'dev_machine', instanceId: 'ins_1', routes: [{ ...relay, relayUrl: 'wss://evil.example', sig }] },
      { id: 'dev_machine', instanceId: null, routes: [{ ...relay, sig }] },
      { id: 'dev_machine', instanceId: 'ins_1', routes: [{ ...direct, url: 'http://203.0.113.7:2606' }, { ...relay, sig }] },
      { id: 'dev_machine', instanceId: 'ins_1', routes: [{ kind: 'direct' as const, url: lanUrl }, { ...relay, sig }] },
      { id: 'dev_machine', instanceId: 'ins_1', routes: [{ kind: 'direct' as const, url: lanUrl, sig: null }] },
      { id: 'dev_machine', instanceId: 'ins_1', routes: [] },
    ];
    const checked = await checkRoutes(f.members, machines);
    expect(checked.map((machine) => machine.routes.map((route) => route.kind))).toEqual([['direct', 'relay'], [], [], [], ['relay'], ['relay'], [], []]);
    expect(checked.map((machine) => machine.routeCheck)).toEqual(['verified', 'refused', 'refused', 'refused', 'refused', 'verified', 'none', 'none']);
  });

  test('a device without keys still lists routes but dials none it could not check', async () => {
    const f = await fixture();
    const sig = await signRelayRoute((message) => f.machine.sign(message), routeFields);
    const relay = { kind: 'relay' as const, relayUrl: routeFields.relayUrl, serverId: routeFields.serverId, hostEncPubJwk: jwk, sig };
    const [listed] = await checkRoutes(null, [{ id: 'dev_machine', instanceId: 'ins_1', routes: [relay] }]);
    expect(listed?.routeCheck).toBe('unchecked');
    expect(listed?.routes).toEqual([relay]);
    expect(listed ? dialableRoutes(listed) : null).toEqual([]);
    const [verified] = await checkRoutes(f.members, [{ id: 'dev_machine', instanceId: 'ins_1', routes: [relay] }]);
    expect(verified ? dialableRoutes(verified) : null).toEqual([relay]);
  });

  test('a device without keys signs nothing', async () => {
    expect(await signRelayRoute(async () => null, routeFields)).toBeNull();
  });
});
