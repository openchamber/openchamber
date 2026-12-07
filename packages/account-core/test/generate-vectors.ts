import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  aad,
  concat,
  contextSalt,
  diff3,
  encodeCutover,
  headSchema,
  enrolmentCodeKey,
  enrolmentCommit,
  enrolmentMatchChoices,
  enrolmentMatchCode,
  enrolmentTag,
  envelopeDigest,
  formatRecoveryKit,
  headDigest,
  keyCommit,
  logicalKey,
  mergeFields,
  namespaceDataKey,
  normalizeEnrolmentCode,
  objectId,
  objectIdKey,
  parseCutover,
  randomBytes,
  recoveryAdmission,
  recoveryAdmissionHash,
  sealKeyGrant,
  sealKeyring,
  sealObject,
  sealRecord,
  sealRecoveryBox,
  sealWrap,
  signHead,
  uint32,
  utf8,
  type Head,
  type JsonObject,
  type HeadDevice,
  type ObjectHeader,
} from '../src/index.ts';
import { nodeCompression } from './node-compression.ts';
import { b64, ephemeralPair, flipByte, newDeviceFixture, rawEnvelope, signerOf, type DeviceFixture } from './vector-helpers.ts';

const outDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'vectors');
mkdirSync(outDir, { recursive: true });
const write = <Value,>(name: string, value: Value) => writeFileSync(path.join(outDir, `${name}.json`), `${JSON.stringify(value, null, 2)}\n`);

const KEYSPACE = 'acct:user_01JVECTORS0000000000000000';
const INCARNATION = b64(randomBytes(16));
const ADK = new Map([[1, randomBytes(32)], [2, randomBytes(32)], [3, randomBytes(32)]]);
const adkOf = (generation: number): Uint8Array => {
  const key = ADK.get(generation);
  if (!key) throw new Error(`No key for generation ${generation}`);
  return key;
};
const ID_KEY = randomBytes(32);
const DEVICE_A = 'devA_vectors_000000000001';
const DEVICE_B = 'devB_vectors_000000000002';
const DEVICE_C = 'devC_vectors_000000000003';
const DEVICE_X = 'devX_vectors_000000000099';

const generateBytes = () => {
  const samples = [new Uint8Array(0), new Uint8Array([0]), new Uint8Array([0xff, 0xfe]), new Uint8Array([1, 2, 3]), randomBytes(17)];
  write('bytes', {
    base64url: {
      valid: samples.map((bytes) => ({ hex: Buffer.from(bytes).toString('hex'), text: b64(bytes) })),
      invalid: ['A', 'AA==', 'A+B/', 'AB', 'AAB', 'A A=', '_x'],
    },
    aad: [
      { label: 'openchamber-account-v1 object', fields: [], expected: b64(aad('openchamber-account-v1 object')) },
      { label: 'x', fields: [b64(utf8('ab')), b64(new Uint8Array(0)), b64(new Uint8Array([0, 1]))], expected: b64(aad('x', utf8('ab'), new Uint8Array(0), new Uint8Array([0, 1]))) },
    ],
    uint32: [{ value: 0, hex: '00000000' }, { value: 1, hex: '00000001' }, { value: 4294967295, hex: 'ffffffff' }, { value: 258, hex: '00000102' }],
    contextSalt: { keyspace: KEYSPACE, incarnation: INCARNATION, expected: b64(contextSalt(KEYSPACE, INCARNATION)) },
  });
};

const generateKdf = async () => {
  write('kdf', {
    keyspace: KEYSPACE,
    incarnation: INCARNATION,
    keyCommits: await Promise.all(([1, 2, 3] as const).map(async (generation) => ({
      generation, adk: b64(adkOf(generation)), keyCommit: b64(await keyCommit(adkOf(generation), KEYSPACE, INCARNATION, generation)),
    }))),
  });
};

const generateObjectIds = async () => {
  const cases = [
    { namespace: 'profile', components: ['preferences'] },
    { namespace: 'themes', components: ['night-owl', 'background'] },
    { namespace: 'plans', components: ['path_L1VzZXJz', 'plan/with/slashes'] },
    { namespace: 'memory', components: ['Café', '100%'] },
    { namespace: 'memory', components: ['$dollar', '$kept'] },
    { namespace: 'notes', components: ['$cutover'] },
  ];
  write('object-id', {
    keyspace: KEYSPACE,
    incarnation: INCARNATION,
    idKey: b64(ID_KEY),
    cases: await Promise.all(cases.map(async (entry) => {
      const key = logicalKey(...entry.components);
      return { ...entry, key, oid: await objectId(await objectIdKey(ID_KEY, KEYSPACE, INCARNATION, entry.namespace), key) };
    })),
    reserved: [{ key: '$cutover', namespace: 'notes', oid: await objectId(await objectIdKey(ID_KEY, KEYSPACE, INCARNATION, 'notes'), '$cutover') }],
    nfc: { decomposed: 'Café', composed: 'Café', key: logicalKey('Café') },
  });
};

const header = (k: string, q: number, extra: Partial<ObjectHeader> = {}): ObjectHeader => ({
  k, s: 1, q, t: 1796400000000 + q, d: DEVICE_A, del: false, ct: 'application/json', m: {}, ...extra,
});

const generateEnvelopes = async () => {
  const address = async (namespace: string, k: string) => ({
    keyspace: KEYSPACE, incarnation: INCARNATION, namespace, oid: await objectId(await objectIdKey(ID_KEY, KEYSPACE, INCARNATION, namespace), k),
  });
  const long = utf8(JSON.stringify({ text: 'openchamber '.repeat(400) }));
  const specs = [
    { name: 'plain', namespace: 'profile', k: 'preferences', generation: 1, head: header('preferences', 1), body: utf8('{"theme":"dark"}'), compress: 'never' as const, pad: false },
    { name: 'compressed', namespace: 'notes', k: 'p/long', generation: 2, head: header('p/long', 3, { m: { title: 'Long' } }), body: long, compress: 'auto' as const, pad: false },
    { name: 'padded', namespace: 'secrets', k: 'provider/openai', generation: 1, head: header('provider/openai', 2, { ct: 'text/plain' }), body: utf8('sk-test-0000'), compress: 'never' as const, pad: true },
    { name: 'padded-compressed', namespace: 'notes', k: 'p/both', generation: 1, head: header('p/both', 1), body: long, compress: 'always' as const, pad: true },
    { name: 'delete', namespace: 'notes', k: 'p/gone', generation: 1, head: header('p/gone', 4, { del: true }), body: new Uint8Array(0), compress: 'never' as const, pad: false },
    { name: 'pad-exact-block', namespace: 'secrets', k: 'env/user/X', generation: 1, head: header('env/user/X', 1), body: new Uint8Array(0), compress: 'never' as const, pad: true },
  ];
  const cases = [];
  for (const spec of specs) {
    const nonce = randomBytes(12);
    const addr = await address(spec.namespace, spec.k);
    const headerBytes = utf8(JSON.stringify(spec.head));
    const body = spec.name === 'pad-exact-block' ? new Uint8Array(256 - 4 - 4 - headerBytes.length) : spec.body;
    const envelope = await sealObject({
      key: await namespaceDataKey(adkOf(spec.generation), KEYSPACE, INCARNATION, spec.namespace),
      generation: spec.generation, address: addr, header: spec.head, body, compress: spec.compress, pad: spec.pad,
      compression: nodeCompression, nonce,
    });
    cases.push({
      name: spec.name, namespace: spec.namespace, oid: addr.oid, generation: spec.generation, nonce: b64(nonce),
      header: spec.head, body: b64(body), compress: spec.compress, pad: spec.pad, flags: envelope[1],
      envelope: b64(envelope), digest: await envelopeDigest(envelope), exact: (envelope[1]! & 1) === 0,
    });
  }

  const plain = cases[0]!;
  const plainBytes = Buffer.from(plain.envelope, 'base64url');
  const plainAddress = await address('profile', 'preferences');
  const frame = (headerText: string, body: Uint8Array) => concat(uint32(utf8(headerText).length), utf8(headerText), body);
  const raw = async (name: string, flags: number, frameBytes: Uint8Array, expect: string, generation = 1) => ({
    name, namespace: 'profile', oid: plainAddress.oid, expect,
    envelope: b64(await rawEnvelope(adkOf(generation), plainAddress, flags, generation, randomBytes(12), frameBytes)),
  });
  const goodHeader = JSON.stringify(header('preferences', 1));
  const padded = (inner: Uint8Array, total: number, tail = 0) => {
    const out = new Uint8Array(total);
    out.set(uint32(inner.length), 0);
    out.set(inner, 4);
    if (tail) out[total - 1] = tail;
    return out;
  };
  const otherOid = (await address('profile', 'other')).oid;
  const rejections = [
    { name: 'format byte', namespace: 'profile', oid: plain.oid, envelope: b64(concat(new Uint8Array([2]), plainBytes.subarray(1))), expect: 'unsupported-format' },
    { name: 'unknown flag bit', namespace: 'profile', oid: plain.oid, envelope: b64(concat(new Uint8Array([1, 4]), plainBytes.subarray(2))), expect: 'unsupported-format' },
    { name: 'flags flipped to compressed', namespace: 'profile', oid: plain.oid, envelope: b64(flipByte(plainBytes, 1)), expect: 'bad-ciphertext' },
    { name: 'generation changed', namespace: 'profile', oid: plain.oid, envelope: b64(concat(plainBytes.subarray(0, 2), uint32(2), plainBytes.subarray(6))), expect: 'bad-ciphertext' },
    { name: 'generation zero', namespace: 'profile', oid: plain.oid, envelope: b64(concat(plainBytes.subarray(0, 2), uint32(0), plainBytes.subarray(6))), expect: 'unsupported-format' },
    { name: 'nonce changed', namespace: 'profile', oid: plain.oid, envelope: b64(flipByte(plainBytes, 9)), expect: 'bad-ciphertext' },
    { name: 'ciphertext changed', namespace: 'profile', oid: plain.oid, envelope: b64(flipByte(plainBytes, 20)), expect: 'bad-ciphertext' },
    { name: 'tag changed', namespace: 'profile', oid: plain.oid, envelope: b64(flipByte(plainBytes, plainBytes.length - 1)), expect: 'bad-ciphertext' },
    { name: 'truncated', namespace: 'profile', oid: plain.oid, envelope: b64(plainBytes.subarray(0, 30)), expect: 'unsupported-format' },
    { name: 'moved to another oid', namespace: 'profile', oid: otherOid, envelope: plain.envelope, expect: 'bad-ciphertext' },
    { name: 'moved to another namespace', namespace: 'themes', oid: plain.oid, envelope: plain.envelope, expect: 'bad-ciphertext' },
    { name: 'moved to another keyspace', namespace: 'profile', oid: plain.oid, envelope: plain.envelope, keyspace: 'acct:someone_else', expect: 'bad-ciphertext' },
    { name: 'moved to another incarnation', namespace: 'profile', oid: plain.oid, envelope: plain.envelope, incarnation: b64(randomBytes(16)), expect: 'bad-ciphertext' },
    await raw('header not canonical: spaces', 0, frame(goodHeader.replace(',', ', '), new Uint8Array()), 'unsupported-format'),
    await raw('header not canonical: key order', 0, frame(JSON.stringify({ s: 1, k: 'preferences', q: 1, t: 1, d: DEVICE_A, del: false, ct: 'a', m: {} }), new Uint8Array()), 'unsupported-format'),
    await raw('header duplicate key', 0, frame(goodHeader.replace('"m":{}', '"m":{},"m":{}'), new Uint8Array()), 'unsupported-format'),
    await raw('header unknown field', 0, frame(goodHeader.replace('"m":{}', '"m":{},"x":1'), new Uint8Array()), 'unsupported-format'),
    await raw('header missing field', 0, frame(goodHeader.replace(',"ct":"application/json"', ''), new Uint8Array()), 'unsupported-format'),
    await raw('header q zero', 0, frame(goodHeader.replace('"q":1', '"q":0'), new Uint8Array()), 'unsupported-format'),
    await raw('header bad device id', 0, frame(goodHeader.replace(DEVICE_A, 'short'), new Uint8Array()), 'unsupported-format'),
    await raw('header not JSON', 0, frame('{"k":', new Uint8Array()), 'unsupported-format'),
    await raw('header invalid UTF-8', 0, concat(uint32(2), new Uint8Array([0xc3, 0x28])), 'unsupported-format'),
    await raw('header length too large', 0, concat(uint32(5000), new Uint8Array(5000)), 'unsupported-format'),
    await raw('header length past frame', 0, concat(uint32(100), utf8(goodHeader)), 'unsupported-format'),
    await raw('delete with body', 0, frame(goodHeader.replace('"del":false', '"del":true'), utf8('x')), 'unsupported-format'),
    await raw('padding not zero', 2, padded(frame(goodHeader, new Uint8Array()), 256, 7), 'unsupported-format'),
    await raw('padding wrong size', 2, padded(frame(goodHeader, new Uint8Array()), 512), 'unsupported-format'),
    await raw('padded length past frame', 2, concat(uint32(1000), new Uint8Array(252)), 'unsupported-format'),
    await raw('compressed flag on plain frame', 1, frame(goodHeader, new Uint8Array()), 'unsupported-format'),
    await raw('inflates past the limit', 1, await nodeCompression.gzip(new Uint8Array(9 * 1024 * 1024)), 'unsupported-format'),
  ];
  const acceptance = [
    { name: 'oid derived from k', namespace: 'profile', oid: plain.oid, k: 'preferences', ok: true },
    { name: 'oid of another key', namespace: 'profile', oid: otherOid, k: 'preferences', ok: false },
  ];
  write('envelope', {
    keyspace: KEYSPACE, incarnation: INCARNATION, idKey: b64(ID_KEY),
    adk: { 1: b64(adkOf(1)), 2: b64(adkOf(2)) },
    cases, rejections, acceptance,
  });
};

const generateWraps = async () => {
  const recipient = await newDeviceFixture(DEVICE_A);
  const other = await newDeviceFixture(DEVICE_B);
  const ephemeral = await newDeviceFixture('eph_vectors_00000000000');
  const codeKey = randomBytes(32);
  const head = b64(randomBytes(32));
  const base = { keyspace: KEYSPACE, incarnation: INCARNATION, generation: 3 };
  const cases = [];
  for (const spec of [
    { name: 'sealed device key', mode: 'sealed' as const, purpose: 'device-key' as const, binding: '' },
    { name: 'code-bound device key', mode: 'code-bound' as const, purpose: 'device-key' as const, binding: 'enrol_vectors_0000001' },
    { name: 'sealed recovery key', mode: 'sealed' as const, purpose: 'recovery-key' as const, binding: '' },
  ]) {
    const nonce = randomBytes(12);
    const wrap = await sealKeyGrant({
      ...base, ...spec, recipientPublicKey: Buffer.from(recipient.encPub, 'base64url'), key: adkOf(3), head,
      codeKey: spec.mode === 'code-bound' ? codeKey : undefined, ephemeral: await ephemeralPair(ephemeral.encJwk), nonce,
    });
    cases.push({ ...spec, nonce: b64(nonce), wrap: b64(wrap) });
  }
  const sealed = Buffer.from(cases[0]!.wrap, 'base64url');
  const bound = Buffer.from(cases[1]!.wrap, 'base64url');
  const otherPayload = await sealWrap({
    ...base, purpose: 'device-key', mode: 'sealed', binding: '', recipientPublicKey: Buffer.from(recipient.encPub, 'base64url'),
    payload: utf8(JSON.stringify({ v: 1, keyspace: 'acct:other', incarnation: INCARNATION, generation: 3, key: b64(adkOf(3)), head })),
  });
  const rejections = [
    { name: 'format byte', case: 0, wrap: b64(concat(new Uint8Array([2]), sealed.subarray(1))), expect: 'unsupported-format' },
    { name: 'unknown mode', case: 0, wrap: b64(concat(new Uint8Array([1, 3]), sealed.subarray(2))), expect: 'unsupported-format' },
    { name: 'sealed read as code-bound', case: 1, wrap: cases[0]!.wrap, expect: 'payload-mismatch' },
    { name: 'mode byte flipped', case: 0, wrap: b64(concat(new Uint8Array([1, 2]), sealed.subarray(2))), expect: 'payload-mismatch' },
    { name: 'ephemeral key changed', case: 0, wrap: b64(flipByte(sealed, 40)), expect: 'unsupported-format' },
    { name: 'nonce changed', case: 0, wrap: b64(flipByte(sealed, 70)), expect: 'bad-ciphertext' },
    { name: 'ciphertext changed', case: 0, wrap: b64(flipByte(sealed, sealed.length - 20)), expect: 'bad-ciphertext' },
    { name: 'tag changed', case: 0, wrap: b64(flipByte(sealed, sealed.length - 1)), expect: 'bad-ciphertext' },
    { name: 'truncated', case: 0, wrap: b64(sealed.subarray(0, 90)), expect: 'unsupported-format' },
    { name: 'other purpose', case: 0, wrap: cases[0]!.wrap, override: { purpose: 'recovery-key' }, expect: 'bad-ciphertext' },
    { name: 'other keyspace', case: 0, wrap: cases[0]!.wrap, override: { keyspace: 'acct:other' }, expect: 'bad-ciphertext' },
    { name: 'other incarnation', case: 0, wrap: cases[0]!.wrap, override: { incarnation: b64(randomBytes(16)) }, expect: 'bad-ciphertext' },
    { name: 'other generation', case: 0, wrap: cases[0]!.wrap, override: { generation: 2 }, expect: 'bad-ciphertext' },
    { name: 'other recipient', case: 0, wrap: cases[0]!.wrap, recipient: 'other', expect: 'bad-ciphertext' },
    { name: 'other enrolment id', case: 1, wrap: cases[1]!.wrap, override: { binding: 'enrol_vectors_0000002' }, expect: 'bad-ciphertext' },
    { name: 'wrong code key', case: 1, wrap: cases[1]!.wrap, codeKey: b64(randomBytes(32)), expect: 'bad-ciphertext' },
    { name: 'code-bound tag changed', case: 1, wrap: b64(flipByte(bound, bound.length - 1)), expect: 'bad-ciphertext' },
    { name: 'grant for another keyspace', case: 0, wrap: b64(otherPayload), expect: 'payload-mismatch' },
    { name: 'grant for another head', case: 0, wrap: cases[0]!.wrap, expectedHead: b64(randomBytes(32)), expect: 'payload-mismatch' },
  ];
  write('wrap', { ...base, recipient, other, ephemeral: ephemeral.encJwk, codeKey: b64(codeKey), key: b64(adkOf(3)), head, cases, rejections });
};

type HeadVector = { bytes: string; signature: string; digest: string };

const offCurve = (publicKey: string): string => {
  const raw = new Uint8Array(Buffer.from(publicKey, 'base64url'));
  raw[64] = (raw[64] ?? 0) ^ 1;
  return b64(raw);
};

const generateHeads = async () => {
  const a = await newDeviceFixture(DEVICE_A);
  const b = await newDeviceFixture(DEVICE_B);
  const c = await newDeviceFixture(DEVICE_C);
  const x = await newDeviceFixture(DEVICE_X);
  const recovery1 = await newDeviceFixture('recovery_vectors_0001');
  const recovery2 = await newDeviceFixture('recovery_vectors_0002');
  const keyringDigests = { 1: b64(randomBytes(32)), 2: b64(randomBytes(32)), 3: b64(randomBytes(32)) } as const;
  const device = (fixture: DeviceFixture, addedSeq: number, revokedSeq: number | null = null): HeadDevice => ({
    id: fixture.id, kind: 'server', encPub: fixture.encPub, signPub: fixture.signPub, addedSeq, revokedSeq,
  });
  const recoveryOf = (fixture: DeviceFixture, sinceSeq: number) => ({ encPub: fixture.encPub, signPub: fixture.signPub, sinceSeq });
  const commit = async (generation: number) => b64(await keyCommit(adkOf(generation), KEYSPACE, INCARNATION, generation));
  const make = async (head: Head, signer: DeviceFixture): Promise<HeadVector> => {
    const bytes = utf8(JSON.stringify(headSchema.parse(head)));
    return { bytes: b64(bytes), signature: b64(await signHead(bytes, await signerOf(signer.signJwk))), digest: await headDigest(bytes) };
  };
  const base = (seq: number, prev: string | null, generation: 1 | 2 | 3): Omit<Head, 'devices' | 'recovery' | 'signer'> => ({
    v: 1, keyspace: KEYSPACE, incarnation: INCARNATION, seq, prev, generation, keyCommit: '', keyringDigest: keyringDigests[generation], at: 1796400000000 + seq,
  });
  const h1Head: Head = { ...base(1, null, 1), keyCommit: await commit(1), devices: [device(a, 1)], recovery: recoveryOf(recovery1, 1), signer: { type: 'device', id: a.id } };
  const h1 = await make(h1Head, a);
  const h2Head: Head = { ...h1Head, seq: 2, prev: h1.digest, at: h1Head.at + 1, devices: [device(a, 1), device(b, 2)] };
  const h2 = await make(h2Head, a);
  const h3Head: Head = { ...h2Head, seq: 3, prev: h2.digest, at: h2Head.at + 1, generation: 2, keyCommit: await commit(2), keyringDigest: keyringDigests[2], devices: [device(a, 1), device(b, 2, 3)], signer: { type: 'device', id: a.id } };
  const h3 = await make(h3Head, a);
  const h4Head: Head = { ...h3Head, seq: 4, prev: h3.digest, at: h3Head.at + 1, devices: [...h3Head.devices, device(c, 4)], signer: { type: 'recovery' } };
  const h4 = await make(h4Head, recovery1);
  const h5Head: Head = { ...h4Head, seq: 5, prev: h4.digest, at: h4Head.at + 1, generation: 3, keyCommit: await commit(3), keyringDigest: keyringDigests[3], recovery: recoveryOf(recovery2, 5), signer: { type: 'device', id: c.id } };
  const h5 = await make(h5Head, c);
  const chain = [h1, h2, h3, h4, h5];

  const after = (prev: Head, prevVector: HeadVector, changes: Partial<Head>): Head => ({ ...prev, seq: prev.seq + 1, prev: prevVector.digest, at: prev.at + 1, ...changes });
  const raw = async (text: string, signer: DeviceFixture): Promise<HeadVector> => {
    const bytes = utf8(text);
    return { bytes: b64(bytes), signature: b64(await signHead(bytes, await signerOf(signer.signJwk))), digest: await headDigest(bytes) };
  };
  const h2Text = Buffer.from(h2.bytes, 'base64url').toString('utf8');
  const invalid = [
    { name: 'signed by a device not in the previous head', prev: 0, ...(await make(after(h1Head, h1, { devices: [device(a, 1), device(x, 2)], signer: { type: 'device', id: x.id } }), x)), expect: 'invalid-head' },
    { name: 'signed by a revoked device', prev: 2, ...(await make(after(h3Head, h3, { devices: [...h3Head.devices, device(x, 4)], signer: { type: 'device', id: b.id } }), b)), expect: 'invalid-head' },
    { name: 'signature by another key', prev: 0, ...(await make(after(h1Head, h1, { devices: [device(a, 1), device(b, 2)] }), x)), expect: 'bad-signature' },
    { name: 'recovery-signed with a device key', prev: 2, ...(await make(after(h3Head, h3, { devices: [...h3Head.devices, device(c, 4)], signer: { type: 'recovery' } }), c)), expect: 'bad-signature' },
    { name: 'device removed', prev: 1, ...(await make(after(h2Head, h2, { devices: [device(a, 1)] }), a)), expect: 'invalid-head' },
    { name: 'device key changed', prev: 1, ...(await make(after(h2Head, h2, { devices: [device(a, 1), { ...device(b, 2), encPub: x.encPub }] }), a)), expect: 'invalid-head' },
    { name: 'device kind changed', prev: 1, ...(await make(after(h2Head, h2, { devices: [device(a, 1), { ...device(b, 2), kind: 'mobile' }] }), a)), expect: 'invalid-head' },
    { name: 'revocation cleared', prev: 2, ...(await make(after(h3Head, h3, { devices: [device(a, 1), device(b, 2)] }), a)), expect: 'invalid-head' },
    { name: 'revocation dated to another head', prev: 1, ...(await make(after(h2Head, h2, { generation: 2, keyCommit: await commit(2), keyringDigest: keyringDigests[2], devices: [device(a, 1), device(b, 2, 2)] }), a)), expect: 'invalid-head' },
    { name: 'revocation without a new generation', prev: 1, ...(await make(after(h2Head, h2, { devices: [device(a, 1), device(b, 2, 3)] }), a)), expect: 'invalid-head' },
    { name: 'new recovery without a new generation', prev: 1, ...(await make(after(h2Head, h2, { recovery: recoveryOf(recovery2, 3) }), a)), expect: 'invalid-head' },
    { name: 'generation jumps by two', prev: 1, ...(await make(after(h2Head, h2, { generation: 3, keyCommit: await commit(3), keyringDigest: keyringDigests[3] }), a)), expect: 'invalid-head' },
    { name: 'key commitment changed without a new generation', prev: 1, ...(await make(after(h2Head, h2, { keyCommit: await commit(2) }), a)), expect: 'invalid-head' },
    { name: 'new generation keeps the key commitment', prev: 1, ...(await make(after(h2Head, h2, { generation: 2, keyringDigest: keyringDigests[2] }), a)), expect: 'invalid-head' },
    { name: 'keyring changed without a new generation', prev: 1, ...(await make(after(h2Head, h2, { keyringDigest: keyringDigests[2] }), a)), expect: 'invalid-head' },
    { name: 'added device dated to another head', prev: 1, ...(await make(after(h2Head, h2, { devices: [device(a, 1), device(b, 2), device(c, 2)] }), a)), expect: 'invalid-head' },
    { name: 'sequence skips', prev: 1, ...(await make({ ...after(h2Head, h2, {}), seq: 4 }, a)), expect: 'invalid-head' },
    { name: 'does not extend the previous head', prev: 1, ...(await make({ ...after(h2Head, h2, {}), prev: h1.digest }, a)), expect: 'fork-detected' },
    { name: 'other keyspace', prev: 1, ...(await make(after(h2Head, h2, { keyspace: 'acct:other' }), a)), expect: 'invalid-head' },
    { name: 'other incarnation', prev: 1, ...(await make(after(h2Head, h2, { incarnation: b64(randomBytes(16)) }), a)), expect: 'invalid-head' },
    { name: 'signature bit flipped', prev: 0, bytes: h2.bytes, signature: b64(flipByte(Buffer.from(h2.signature, 'base64url'), 5)), digest: h2.digest, expect: 'bad-signature' },
    { name: 'bytes not canonical', prev: 0, ...(await raw(h2Text.replace('"v":1,', '"v": 1,'), a)), expect: 'unsupported-format' },
    { name: 'unknown field', prev: 0, ...(await raw(h2Text.replace('"v":1,', '"v":1,"x":1,'), a)), expect: 'unsupported-format' },
    { name: 'field changed after signing', prev: 0, bytes: b64(utf8(h2Text.replace(`"at":${h2Head.at}`, `"at":${h2Head.at + 1}`))), signature: h2.signature, digest: h2.digest, expect: 'bad-signature' },
    { name: 'new generation keeps the keyring', prev: 1, ...(await make(after(h2Head, h2, { generation: 2, keyCommit: await commit(2) }), a)), expect: 'invalid-head' },
    { name: 'new recovery key is not a P-256 point', prev: 1, ...(await make(after(h2Head, h2, { generation: 2, keyCommit: await commit(2), keyringDigest: keyringDigests[2], recovery: { ...recoveryOf(recovery2, 3), encPub: offCurve(recovery2.encPub) } }), a)), expect: 'invalid-head' },
    { name: 'new recovery keeps one key', prev: 1, ...(await make(after(h2Head, h2, { generation: 2, keyCommit: await commit(2), keyringDigest: keyringDigests[2], recovery: { encPub: recovery1.encPub, signPub: recovery2.signPub, sinceSeq: 3 } }), a)), expect: 'invalid-head' },
    { name: 'duplicate device ids', prev: 0, ...(await make(after(h1Head, h1, { devices: [device(a, 1), device(a, 2)] }), a)), expect: 'invalid-head' },
  ];
  const firstInvalid = [
    { name: 'first head signed by another key', ...(await make(h1Head, x)), expect: 'bad-signature' },
    { name: 'first head with two devices', ...(await make({ ...h1Head, devices: [device(a, 1), device(b, 1)] }, a)), expect: 'invalid-head' },
    { name: 'first head at generation 2', ...(await make({ ...h1Head, generation: 2, keyCommit: await commit(2) }, a)), expect: 'invalid-head' },
  ];
  const fork2 = await make({ ...h2Head, devices: [device(a, 1), device(x, 2)] }, a);
  const chains = [
    { name: 'pin at 1 reaches 5', pin: { seq: 1, digest: h1.digest }, heads: chain, expectSeq: 5 },
    { name: 'pin at 3 reaches 5', pin: { seq: 3, digest: h3.digest }, heads: chain.slice(2), expectSeq: 5 },
    { name: 'pin at 5 stays', pin: { seq: 5, digest: h5.digest }, heads: chain, expectSeq: 5 },
    { name: 'pinned head replaced', pin: { seq: 2, digest: h2.digest }, heads: [h1, fork2], expect: 'fork-detected' },
    { name: 'two heads share a sequence', pin: { seq: 1, digest: h1.digest }, heads: [h1, h2, fork2], expect: 'fork-detected' },
    { name: 'pinned head missing', pin: { seq: 2, digest: h2.digest }, heads: [h1], expect: 'fork-detected' },
    { name: 'from the first head of a kit', first: h1.digest, heads: chain, expectSeq: 5 },
    { name: 'kit first head differs', first: h2.digest, heads: chain, expect: 'fork-detected' },
  ];
  write('head', {
    keyspace: KEYSPACE, incarnation: INCARNATION, devices: { a, b, c, x }, recovery: [recovery1, recovery2],
    adk: { 1: b64(adkOf(1)), 2: b64(adkOf(2)), 3: b64(adkOf(3)) }, chain, invalid, firstInvalid, chains,
  });
};

const generateKeyring = async () => {
  const nonce = randomBytes(12);
  const orgKeyspace = 'org:org_01JVECTORS:admin';
  const keyring = { keyspace: KEYSPACE, incarnation: INCARNATION, generation: 3, idKey: ID_KEY, keys: new Map([[1, adkOf(1)], [2, adkOf(2)], [3, adkOf(3)]]) };
  const bytes = await sealKeyring(keyring, nonce);
  const org = await newDeviceFixture('org_vectors_0000000001');
  const orgBytes = await sealKeyring({ keyspace: orgKeyspace, incarnation: INCARNATION, generation: 1, idKey: ID_KEY, keys: new Map([[1, adkOf(1)]]), orgKeys: new Map([[1, org.encJwk]]) }, nonce);
  write('keyring', {
    keyspace: KEYSPACE, incarnation: INCARNATION, generation: 3, idKey: b64(ID_KEY), keys: { 1: b64(adkOf(1)), 2: b64(adkOf(2)), 3: b64(adkOf(3)) }, nonce: b64(nonce),
    bytes: b64(bytes), digest: await headDigest(bytes),
    org: { keyspace: orgKeyspace, orgJwk: org.encJwk, bytes: b64(orgBytes), digest: await headDigest(orgBytes) },
    rejections: [
      { name: 'other generation key', bytes: b64(bytes), currentKey: b64(adkOf(2)), generation: 3, expect: 'bad-ciphertext' },
      { name: 'generation byte changed', bytes: b64(concat(bytes.subarray(0, 1), uint32(2), bytes.subarray(5))), currentKey: b64(adkOf(3)), generation: 2, expect: 'bad-ciphertext', digest: await headDigest(concat(bytes.subarray(0, 1), uint32(2), bytes.subarray(5))) },
      { name: 'ciphertext changed', bytes: b64(flipByte(bytes, 30)), currentKey: b64(adkOf(3)), generation: 3, expect: 'bad-ciphertext', digest: await headDigest(flipByte(bytes, 30)) },
      { name: 'not the committed keyring', bytes: b64(bytes), currentKey: b64(adkOf(3)), generation: 3, expect: 'payload-mismatch', digest: b64(randomBytes(32)) },
      { name: 'other keyspace', bytes: b64(bytes), currentKey: b64(adkOf(3)), generation: 3, keyspace: 'acct:other', expect: 'bad-ciphertext' },
      { name: 'other incarnation', bytes: b64(bytes), currentKey: b64(adkOf(3)), generation: 3, incarnation: b64(randomBytes(16)), expect: 'bad-ciphertext' },
    ],
  });
};

const generateEnrolment = async () => {
  const code = '7K2M-9QXR-4HVT';
  const enrolNonce = randomBytes(16);
  const codeKey = await enrolmentCodeKey(code, enrolNonce);
  const device = await newDeviceFixture(DEVICE_B);
  const tagInput = {
    codeKey, keyspace: KEYSPACE, enrolmentId: 'enrol_vectors_0000001', deviceId: DEVICE_B,
    encPub: Buffer.from(device.encPub, 'base64url'), signPub: Buffer.from(device.signPub, 'base64url'),
  };
  write('enrolment', {
    code, normalized: normalizeEnrolmentCode(code), enrolNonce: b64(enrolNonce), codeKey: b64(codeKey),
    keyspace: KEYSPACE, enrolmentId: tagInput.enrolmentId, deviceId: DEVICE_B, encPub: device.encPub, signPub: device.signPub,
    tag: b64(await enrolmentTag(tagInput)),
    otherEncPub: (await newDeviceFixture(DEVICE_X)).encPub,
    normalization: [
      { input: '7k2m 9qxr 4hvt', expected: '7K2M9QXR4HVT' },
      { input: 'oil0-ILO1-xyzw', expected: '01101101XYZW' },
      { input: '7K2M-9QXR-4HVU', expected: null },
      { input: '7K2M-9QXR-4HV', expected: null },
      { input: '7K2M-9QXR-4HVTT', expected: null },
    ],
  });
};

const generateRecovery = async () => {
  const secret = randomBytes(18);
  secret[17] = (secret[17] ?? 0) & 0xf0;
  const kit = await formatRecoveryKit(secret);
  const encPair = await newDeviceFixture('recovery_vectors_0001');
  const nonce = randomBytes(12);
  const contents = { keyspace: KEYSPACE, incarnation: INCARNATION, encPrivateJwk: encPair.encJwk, signPrivateJwk: encPair.signJwk, firstHead: b64(randomBytes(32)), sinceSeq: 1 };
  const box = await sealRecoveryBox(secret, contents, nonce);
  const admission = await recoveryAdmission(secret, KEYSPACE);
  const lastChar = kit.at(-1) === '0' ? '1' : '0';
  write('recovery', {
    keyspace: KEYSPACE, secret: b64(secret), kit, nonce: b64(nonce), contents, box: b64(box),
    admission: b64(admission), admissionHash: b64(await recoveryAdmissionHash(admission)),
    inputs: [
      { input: kit, ok: true },
      { input: kit.toLowerCase().replaceAll('-', ' '), ok: true },
      { input: kit.replace('OCRK1-', ''), ok: true },
      { input: kit.slice(0, -1) + lastChar, ok: false, expect: 'bad-checksum' },
      { input: kit.slice(0, -1), ok: false, expect: 'bad-code' },
    ],
    rejections: [
      { name: 'other keyspace', keyspace: 'acct:other', box: b64(box), expect: 'bad-ciphertext' },
      { name: 'format byte', keyspace: KEYSPACE, box: b64(concat(new Uint8Array([2]), box.subarray(1))), expect: 'unsupported-format' },
      { name: 'ciphertext changed', keyspace: KEYSPACE, box: b64(flipByte(box, 40)), expect: 'bad-ciphertext' },
    ],
  });
};

const generateCutover = async () => {
  const oids = await Promise.all(['a', 'b', 'c'].map(async (key) => objectId(await objectIdKey(ID_KEY, KEYSPACE, INCARNATION, 'notes'), key)));
  const digests = oids.map(() => b64(randomBytes(32)));
  const second: [number, string] = [7, digests[1]!];
  const first: [number, string] = [2, digests[0]!];
  const manifest = { v: 1 as const, generation: 3, objects: { [oids[1]!]: second, [oids[0]!]: first } };
  const bytes = encodeCutover(manifest);
  const candidate = (oid: string, q: number, digest: string, generation: number) => ({ oid, derivedOid: oid, q, digest, generation });
  write('cutover', {
    manifest, bytes: b64(bytes), parsed: parseCutover(bytes),
    acceptance: [
      { name: 'current generation, new object', candidate: candidate(oids[2]!, 1, digests[2]!, 3), context: { currentGeneration: 3, known: null }, expected: { accept: true, seen: false } },
      { name: 'old generation listed', candidate: candidate(oids[1]!, 7, digests[1]!, 2), context: { currentGeneration: 3, known: null }, expected: { accept: true, seen: false } },
      { name: 'old generation, other digest', candidate: candidate(oids[1]!, 7, digests[0]!, 2), context: { currentGeneration: 3, known: null }, expected: { accept: false, reason: 'not-in-cutover' } },
      { name: 'old generation, other q', candidate: candidate(oids[1]!, 8, digests[1]!, 2), context: { currentGeneration: 3, known: null }, expected: { accept: false, reason: 'not-in-cutover' } },
      { name: 'old generation, not listed', candidate: candidate(oids[2]!, 1, digests[2]!, 1), context: { currentGeneration: 3, known: null }, expected: { accept: false, reason: 'not-in-cutover' } },
      { name: 'old generation, stale manifest', candidate: candidate(oids[1]!, 7, digests[1]!, 2), context: { currentGeneration: 4, known: null }, expected: { accept: false, reason: 'not-in-cutover' } },
      { name: 'replayed older q', candidate: candidate(oids[2]!, 4, digests[2]!, 3), context: { currentGeneration: 3, known: { q: 5, digest: digests[0]! } }, expected: { accept: false, reason: 'stale-object' } },
      { name: 'same q other digest', candidate: candidate(oids[2]!, 5, digests[2]!, 3), context: { currentGeneration: 3, known: { q: 5, digest: digests[0]! } }, expected: { accept: false, reason: 'equivocation' } },
      { name: 'same q same digest', candidate: candidate(oids[2]!, 5, digests[2]!, 3), context: { currentGeneration: 3, known: { q: 5, digest: digests[2]! } }, expected: { accept: true, seen: true } },
      { name: 'oid mismatch', candidate: { ...candidate(oids[2]!, 1, digests[2]!, 3), derivedOid: oids[0]! }, context: { currentGeneration: 3, known: null }, expected: { accept: false, reason: 'oid-mismatch' } },
    ],
  });
};

const generateOrgAdmin = async () => {
  const keyspace = 'org:org_01JVECTORS:admin';
  const org = await newDeviceFixture('org_vectors_0000000001');
  const ephemeral = await newDeviceFixture('eph_vectors_00000000001');
  const input = {
    keyspace, incarnation: INCARNATION, generation: 2, kind: 'usage', account: 'user_01JMEMBER', device: DEVICE_B,
    key: 'usage/2026-12', contentType: 'application/json', at: 1796400000000, body: utf8('{"tokens":1200}'),
  };
  const contentKey = randomBytes(32);
  const recordId = randomBytes(16);
  const wrapNonce = randomBytes(12);
  const nonce = randomBytes(12);
  const record = await sealRecord({
    ...input, orgEncPub: Buffer.from(org.encPub, 'base64url'), ephemeral: await ephemeralPair(ephemeral.encJwk), contentKey, recordId, wrapNonce, nonce,
  });
  write('org-admin', {
    ...input, body: b64(input.body), org, ephemeral: ephemeral.encJwk, contentKey: b64(contentKey), recordId: b64(recordId),
    wrapNonce: b64(wrapNonce), nonce: b64(nonce), record: b64(record),
    tampered: [{ name: 'record body changed', record: b64(flipByte(record, record.length - 2)), expect: 'bad-ciphertext' }],
  });
};

const generateMerge = () => {
  const side = (value: JsonObject, t: number, device: string) => ({ value, t, device });
  const fieldCase = (name: string, base: JsonObject | null, local: ReturnType<typeof side>, remote: ReturnType<typeof side>, sets?: string[]) => ({ name, base, local, remote, sets: sets ?? [] });
  const fields = [
    fieldCase('disjoint fields', { a: 1, b: 1 }, side({ a: 2, b: 1 }, 1, DEVICE_A), side({ a: 1, b: 3 }, 2, DEVICE_B)),
    fieldCase('same field, later wins', { a: 1 }, side({ a: 2 }, 5, DEVICE_A), side({ a: 3 }, 4, DEVICE_B)),
    fieldCase('same field, tie on time', { a: 1 }, side({ a: 2 }, 5, DEVICE_A), side({ a: 3 }, 5, DEVICE_B)),
    fieldCase('field removed on one side', { a: 1, b: 2 }, side({ a: 1 }, 1, DEVICE_A), side({ a: 1, b: 2, c: 3 }, 1, DEVICE_B)),
    fieldCase('sets merge', { tags: ['x', 'y'] }, side({ tags: ['x', 'y', 'l'] }, 1, DEVICE_A), side({ tags: ['y', 'r'] }, 1, DEVICE_B), ['tags']),
    fieldCase('no base', null, side({ a: 1, b: 2 }, 1, DEVICE_A), side({ a: 1, c: 3 }, 2, DEVICE_B)),
  ].map((entry) => ({ ...entry, expected: mergeFields(entry) }));
  const text = (...lines: string[]) => lines.map((line) => `${line}\n`).join('');
  const diffs = [
    { name: 'different paragraphs', base: text('a', 'b', 'c', 'd', 'e'), local: text('A', 'b', 'c', 'd', 'e'), remote: text('a', 'b', 'c', 'd', 'E') },
    { name: 'same line', base: text('a', 'b', 'c'), local: text('a', 'L', 'c'), remote: text('a', 'R', 'c') },
    { name: 'same change both sides', base: text('a', 'b'), local: text('a', 'x'), remote: text('a', 'x') },
    { name: 'insert at both ends', base: text('m'), local: text('top', 'm'), remote: text('m', 'bottom') },
    { name: 'no base', base: null, local: text('a'), remote: text('b') },
    { name: 'no trailing newline', base: 'a\nb', local: 'a\nB', remote: 'z\na\nb' },
    { name: 'adjacent lines', base: text('a', 'b', 'c'), local: text('A', 'b', 'c'), remote: text('a', 'B', 'c') },
    { name: 'inserts at the same place', base: text('a', 'b'), local: text('a', 'L', 'b'), remote: text('a', 'R', 'b') },
  ].map((entry) => ({ ...entry, expected: diff3(entry.base, entry.local, entry.remote) }));
  write('merge', { fields, diff3: diffs });
};

const generateEnrolmentMatch = async () => {
  const secret = randomBytes(32);
  const nonce = randomBytes(32);
  const device = await newDeviceFixture(DEVICE_B);
  const other = await newDeviceFixture(DEVICE_X);
  const approver = await newDeviceFixture(DEVICE_A);
  const input = {
    secret, nonce, enrolmentId: 'enrol_vectors_0000001', encPub: Buffer.from(device.encPub, 'base64url'), signPub: Buffer.from(device.signPub, 'base64url'),
    approverSignPub: Buffer.from(approver.signPub, 'base64url'),
  };
  const code = await enrolmentMatchCode(input);
  const seed = randomBytes(16);
  write('enrolment-match', {
    secret: b64(secret), commit: b64(await enrolmentCommit(secret)), nonce: b64(nonce), enrolmentId: input.enrolmentId,
    encPub: device.encPub, signPub: device.signPub, approverSignPub: approver.signPub, code,
    codeWithOtherApprover: await enrolmentMatchCode({ ...input, approverSignPub: Buffer.from(other.signPub, 'base64url') }),
    otherEncPub: other.encPub, codeWithOtherEnc: await enrolmentMatchCode({ ...input, encPub: Buffer.from(other.encPub, 'base64url') }),
    otherSignPub: other.signPub, codeWithOtherSign: await enrolmentMatchCode({ ...input, signPub: Buffer.from(other.signPub, 'base64url') }),
    seed: b64(seed), choices: await enrolmentMatchChoices(code, seed),
  });
};

const main = async () => {
  if (process.argv[2] === 'enrolment-match') {
    await generateEnrolmentMatch();
    return;
  }
  generateBytes();
  await generateKdf();
  await generateObjectIds();
  await generateEnvelopes();
  await generateWraps();
  await generateHeads();
  await generateKeyring();
  await generateEnrolment();
  await generateEnrolmentMatch();
  await generateRecovery();
  await generateCutover();
  await generateOrgAdmin();
  generateMerge();
};

await main();
