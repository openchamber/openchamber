import { describe, expect, test } from 'bun:test';

import {
  advancePin,
  assertKeyCommit,
  diff3,
  encodeHead,
  enrolmentCodeKey,
  enrolmentTag,
  enrolmentTagMatches,
  formatEnrolmentCode,
  formatRecoveryKit,
  generateEcdhPair,
  generateEcdsaPair,
  generateEnrolmentCode,
  generateRecoverySecret,
  headDigest,
  keyCommit,
  logicalKey,
  logicalKeyComponents,
  mergeFields,
  newEnrolmentId,
  newIncarnation,
  openKeyGrant,
  openKeyring,
  parseRecoveryKit,
  randomBytes,
  sealKeyGrant,
  sealKeyring,
  signHead,
  softwareDeviceKeys,
  toBase64Url,
  verifyFirstHead,
  type Head,
} from '../src/index.ts';
import { enrolmentCheckCode } from '../src/enrolment.ts';

const signInDeviceId = () => `dev_${toBase64Url(randomBytes(20)).replace(/[-_]/g, 'a').slice(0, 26)}`;

const newDevice = async () => softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));

describe('ceremony building blocks', () => {
  test('a new device enrolled with a code-bound grant trusts the key only through the head', async () => {
    const keyspace = 'acct:flow_user';
    const incarnation = newIncarnation();
    const adk = randomBytes(32);
    const idKey = randomBytes(32);
    const first = await newDevice();
    const recovery = await newDevice();
    const firstId = signInDeviceId();
    const keyring = await sealKeyring({ keyspace, incarnation, generation: 1, idKey, keys: new Map([[1, adk]]) });
    const head: Head = {
      v: 1, keyspace, incarnation, seq: 1, prev: null, generation: 1,
      keyCommit: toBase64Url(await keyCommit(adk, keyspace, incarnation, 1)), keyringDigest: await headDigest(keyring),
      devices: [{ id: firstId, kind: 'server', encPub: toBase64Url(first.encPublicKey), signPub: toBase64Url(first.signPublicKey), addedSeq: 1, revokedSeq: null }],
      recovery: { encPub: toBase64Url(recovery.encPublicKey), signPub: toBase64Url(recovery.signPublicKey), sinceSeq: 1 },
      signer: { type: 'device', id: firstId }, at: 1,
    };
    const headBytes = encodeHead(head);
    const verified = await verifyFirstHead({ bytes: headBytes, signature: await signHead(headBytes, first) });

    const second = await newDevice();
    const secondId = signInDeviceId();
    const enrolmentId = newEnrolmentId();
    const code = generateEnrolmentCode();
    const enrolNonce = randomBytes(16);
    const codeKey = await enrolmentCodeKey(code, enrolNonce);
    const tagInput = { keyspace, enrolmentId, deviceId: secondId, encPub: second.encPublicKey, signPub: second.signPublicKey };
    const tag = await enrolmentTag({ ...tagInput, codeKey });
    const typedCode = formatEnrolmentCode(code).toLowerCase();
    expect(await enrolmentTagMatches({ ...tagInput, codeKey: await enrolmentCodeKey(typedCode, enrolNonce) }, tag)).toBe(true);
    expect(await enrolmentTagMatches({ ...tagInput, encPub: (await newDevice()).encPublicKey, codeKey }, tag)).toBe(false);
    const shownOnNewDevice = await enrolmentCheckCode({ ...tagInput, codeKey });
    expect(await enrolmentCheckCode({ ...tagInput, codeKey: await enrolmentCodeKey(typedCode, enrolNonce) })).toBe(shownOnNewDevice);
    expect(await enrolmentCheckCode({ ...tagInput, signPub: (await newDevice()).signPublicKey, codeKey })).not.toBe(shownOnNewDevice);

    const next: Head = {
      ...head, seq: 2, prev: verified.digest, at: 2,
      devices: [...head.devices, { id: secondId, kind: 'mobile', encPub: toBase64Url(second.encPublicKey), signPub: toBase64Url(second.signPublicKey), addedSeq: 2, revokedSeq: null }],
    };
    const nextBytes = encodeHead(next);
    const nextSigned = { bytes: nextBytes, signature: await signHead(nextBytes, first) };
    const nextDigest = await headDigest(nextBytes);
    const grant = await sealKeyGrant({
      purpose: 'device-key', mode: 'code-bound', keyspace, incarnation, generation: 1, binding: enrolmentId,
      recipientPublicKey: second.encPublicKey, codeKey, key: adk, head: nextDigest,
    });
    const opened = await openKeyGrant({ purpose: 'device-key', mode: 'code-bound', keyspace, incarnation, generation: 1, binding: enrolmentId, recipient: second, codeKey, wrap: grant });
    expect(opened.head).toBe(nextDigest);
    const pinned = await advancePin({ seq: 2, digest: opened.head }, [{ bytes: headBytes, signature: verified.signature }, nextSigned]);
    await assertKeyCommit(pinned.head, opened.key);
    const ring = await openKeyring({ bytes: keyring, currentKey: opened.key, keyspace, incarnation, generation: 1, expectedDigest: pinned.head.keyringDigest });
    expect(toBase64Url(ring.idKey)).toBe(toBase64Url(idKey));
  });

  test('a recovery kit round-trips through any spelling', async () => {
    const secret = generateRecoverySecret();
    const kit = await formatRecoveryKit(secret);
    expect(kit).toMatch(/^OCRK1(-[0-9A-HJKMNP-TV-Z]{4}){8}$/);
    const sloppy = kit.toLowerCase().replaceAll('0', 'o').replaceAll('1', 'l').replaceAll('-', ' ');
    expect(toBase64Url(await parseRecoveryKit(sloppy))).toBe(toBase64Url(secret));
  });
});

describe('logical keys', () => {
  test('components with slashes, percent signs and a leading dollar round-trip', () => {
    const components = ['$x/y', '100%', 'a/b%2F'];
    const key = logicalKey(...components);
    expect(key.startsWith('$')).toBe(false);
    expect(key.split('/')).toHaveLength(3);
    expect(logicalKeyComponents(key)).toEqual(components);
  });
});

describe('diff3', () => {
  test('edits to different lines of a long document both survive', () => {
    const base = Array.from({ length: 200 }, (_, index) => `line ${index}\n`);
    const local = [...base];
    const remote = [...base];
    local[10] = 'local edit\n';
    local.splice(50, 2);
    remote[150] = 'remote edit\n';
    remote.splice(180, 0, 'remote insert\n');
    const result = diff3(base.join(''), local.join(''), remote.join(''));
    expect(result.clean).toBe(true);
    if (!result.clean) return;
    expect(result.text).toContain('local edit\n');
    expect(result.text).toContain('remote edit\n');
    expect(result.text).toContain('remote insert\n');
    expect(result.text).not.toContain('line 50\n');
  });

  test('an overlapping edit comes back as one region with only that fragment', () => {
    const base = 'a\nb\nc\nd\ne\n';
    const result = diff3(base, 'a\nb\nLOCAL\nd\ne\n', 'a\nb\nREMOTE\nd\nE\n');
    expect(result.clean).toBe(false);
    if (result.clean) return;
    expect(result.regions).toEqual([{ base: ['c\n'], local: ['LOCAL\n'], remote: ['REMOTE\n'] }]);
    expect(result.chunks.at(-1)).toEqual({ type: 'ok', lines: ['d\n', 'E\n'] });
  });
});

describe('org admin heads', () => {
  test('carry the org key, and change it exactly with the generation', async () => {
    const keyspace = 'org:org_flow:admin';
    const incarnation = newIncarnation();
    const admin = await newDevice();
    const recovery = await newDevice();
    const adminId = signInDeviceId();
    const orgKey = async () => toBase64Url((await softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false))).encPublicKey);
    const adk1 = randomBytes(32);
    const first: Head = {
      v: 1, keyspace, incarnation, seq: 1, prev: null, generation: 1,
      keyCommit: toBase64Url(await keyCommit(adk1, keyspace, incarnation, 1)), keyringDigest: toBase64Url(randomBytes(32)),
      devices: [{ id: adminId, kind: 'browser', encPub: toBase64Url(admin.encPublicKey), signPub: toBase64Url(admin.signPublicKey), addedSeq: 1, revokedSeq: null }],
      recovery: { encPub: toBase64Url(recovery.encPublicKey), signPub: toBase64Url(recovery.signPublicKey), sinceSeq: 1 },
      orgEncPub: await orgKey(), signer: { type: 'device', id: adminId }, at: 1,
    };
    const { orgEncPub: _org, ...withoutOrgKey } = first;
    expect(() => encodeHead(withoutOrgKey)).toThrow();
    const firstBytes = encodeHead(first);
    const verified = await verifyFirstHead({ bytes: firstBytes, signature: await signHead(firstBytes, admin) });
    const sign = async (head: Head) => {
      const bytes = encodeHead(head);
      return { bytes, signature: await signHead(bytes, admin) };
    };
    const sameGenerationNewKey = await sign({ ...first, seq: 2, prev: verified.digest, at: 2, orgEncPub: await orgKey() });
    await expect(advancePin({ seq: 1, digest: verified.digest }, [{ bytes: firstBytes, signature: verified.signature }, sameGenerationNewKey])).rejects.toThrow('Org key changes exactly with the generation');
    const rotated = await sign({
      ...first, seq: 2, prev: verified.digest, at: 2, generation: 2, keyCommit: toBase64Url(await keyCommit(randomBytes(32), keyspace, incarnation, 2)),
      keyringDigest: toBase64Url(randomBytes(32)), orgEncPub: await orgKey(),
    });
    expect((await advancePin({ seq: 1, digest: verified.digest }, [{ bytes: firstBytes, signature: verified.signature }, rotated])).head.generation).toBe(2);
  });
});

describe('field merge', () => {
  test('keeps a field named like an object prototype property', () => {
    const side = (value: string) => ({ value: JSON.parse(`{"__proto__":"${value}","constructor":"${value}"}`), t: 1, device: 'device_a_00000000000' });
    const { merged } = mergeFields({ base: null, local: side('local'), remote: { ...side('remote'), t: 2 } });
    expect(JSON.parse(JSON.stringify(merged))).toEqual(JSON.parse('{"__proto__":"remote","constructor":"remote"}'));
  });
});

describe('diff3 boundaries', () => {
  test('edits to neighbouring lines both apply', () => {
    expect(diff3('a\nb\nc\n', 'A\nb\nc\n', 'a\nB\nc\n')).toEqual({ clean: true, text: 'A\nB\nc\n' });
  });

  test('an insert touching another change is a conflict, never a duplicate', () => {
    expect(diff3('a\nb\n', 'X\nA\nb\n', 'X\na\nb\n').clean).toBe(false);
    expect(diff3('a\nb\n', 'A\nX\nb\n', 'a\nX\nb\n').clean).toBe(false);
    expect(diff3('a\nb\n', 'A\nb\n', 'a\nnew\nb\n').clean).toBe(false);
  });
});
