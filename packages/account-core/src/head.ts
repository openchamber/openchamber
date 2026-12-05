import { z } from 'zod';

import { aad, bytesEqual, fromBase64Url, toBase64Url } from './bytes.ts';
import { ecdsaVerify, importEcdhPublicKey, importEcdsaPublicKey, PUBLIC_KEY_BYTES, type Signer } from './device-keys.ts';
import { AccountCoreError, fail } from './errors.ts';
import { isDeviceId, isKeyspaceId, isOrgAdminKeyspace } from './ids.ts';
import { base64UrlBytesSchema, encodeCanonicalJson, parseCanonicalJson, positiveUint32Schema, sequenceSchema, timestampSchema } from './json.ts';
import { keyCommit, LABEL, sha256 } from './kdf.ts';

const publicKeySchema = base64UrlBytesSchema(PUBLIC_KEY_BYTES);
const digestSchema = base64UrlBytesSchema(32);

export const headDeviceSchema = z.strictObject({
  id: z.string().refine(isDeviceId, 'Invalid device id'),
  kind: z.enum(['server', 'mobile', 'browser']),
  encPub: publicKeySchema,
  signPub: publicKeySchema,
  addedSeq: sequenceSchema,
  revokedSeq: sequenceSchema.nullable(),
});
export type HeadDevice = z.infer<typeof headDeviceSchema>;

export const headRecoverySchema = z.strictObject({
  encPub: publicKeySchema,
  signPub: publicKeySchema,
  sinceSeq: sequenceSchema,
});
export type HeadRecovery = z.infer<typeof headRecoverySchema>;

export const headSchema = z.strictObject({
  v: z.literal(1),
  keyspace: z.string().refine(isKeyspaceId, 'Invalid keyspace id'),
  incarnation: base64UrlBytesSchema(16),
  seq: sequenceSchema,
  prev: digestSchema.nullable(),
  generation: positiveUint32Schema,
  keyCommit: digestSchema,
  keyringDigest: digestSchema,
  devices: z.array(headDeviceSchema).min(1).max(1000),
  recovery: headRecoverySchema,
  orgEncPub: publicKeySchema.optional(),
  signer: z.discriminatedUnion('type', [
    z.strictObject({ type: z.literal('device'), id: z.string().refine(isDeviceId, 'Invalid device id') }),
    z.strictObject({ type: z.literal('recovery') }),
  ]),
  at: timestampSchema,
});
export type Head = z.infer<typeof headSchema>;

export type SignedHead = { bytes: Uint8Array; signature: Uint8Array };
export type VerifiedHead = { head: Head; digest: string; bytes: Uint8Array; signature: Uint8Array };
export type HeadPin = { seq: number; digest: string };

const invalid = (message: string): never => fail('invalid-head', message);

const checkHeadInvariants = (head: Head): Head => {
  const ids = new Set(head.devices.map((device) => device.id));
  if (ids.size !== head.devices.length) invalid('Device ids repeat');
  if ((head.seq === 1) !== (head.prev === null)) invalid('Only the first head has no previous head');
  for (const device of head.devices) {
    if (device.addedSeq > head.seq) invalid('Device added after this head');
    if (device.revokedSeq !== null && (device.revokedSeq > head.seq || device.revokedSeq <= device.addedSeq)) invalid('Bad revocation sequence');
  }
  if (head.recovery.sinceSeq > head.seq) invalid('Recovery set after this head');
  if (isOrgAdminKeyspace(head.keyspace) !== (head.orgEncPub !== undefined)) invalid('Only an org admin keyspace carries an org key');
  if (head.signer.type === 'device' && !ids.has(head.signer.id)) invalid('Signer is not a listed device');
  return head;
};

export const encodeHead = (head: Head): Uint8Array => encodeCanonicalJson(headSchema, checkHeadInvariants(head));

export const parseHead = (bytes: Uint8Array): Head => checkHeadInvariants(parseCanonicalJson(bytes, headSchema));

export const headDigest = async (bytes: Uint8Array): Promise<string> => toBase64Url(await sha256(bytes));

const headMessage = (bytes: Uint8Array): Uint8Array => aad(`${LABEL} head`, bytes);

export const signHead = (bytes: Uint8Array, signer: Signer): Promise<Uint8Array> => signer.sign(headMessage(bytes));

const signerKey = (head: Head, authority: Head): Uint8Array => {
  if (head.signer.type === 'recovery') return fromBase64Url(authority.recovery.signPub);
  const signerId = head.signer.id;
  const device = authority.devices.find((candidate) => candidate.id === signerId);
  if (!device) return invalid('Signer is not a device of the previous head');
  if (device.revokedSeq !== null) return invalid('Signer is revoked');
  return fromBase64Url(device.signPub);
};

const verifySignature = async (signed: SignedHead, head: Head, authority: Head): Promise<void> => {
  if (!await ecdsaVerify(signerKey(head, authority), signed.signature, headMessage(signed.bytes))) {
    fail('bad-signature', 'Head signature does not verify');
  }
};

const assertPoints = async (head: Head, before: Head | null): Promise<void> => {
  const known = new Set(before ? [before.recovery.encPub, before.recovery.signPub, before.orgEncPub, ...before.devices.flatMap((device) => [device.encPub, device.signPub])] : []);
  const checks: [string | undefined, 'ecdh' | 'ecdsa'][] = [
    [head.recovery.encPub, 'ecdh'], [head.recovery.signPub, 'ecdsa'], [head.orgEncPub, 'ecdh'],
    ...head.devices.flatMap((device): [string, 'ecdh' | 'ecdsa'][] => [[device.encPub, 'ecdh'], [device.signPub, 'ecdsa']]),
  ];
  for (const [key, kind] of checks) {
    if (key === undefined || known.has(key)) continue;
    try {
      await (kind === 'ecdh' ? importEcdhPublicKey : importEcdsaPublicKey)(fromBase64Url(key));
    } catch {
      invalid('A public key is not a P-256 point');
    }
  }
};

export const verifyFirstHead = async (signed: SignedHead): Promise<VerifiedHead> => {
  const head = parseHead(signed.bytes);
  if (head.seq !== 1 || head.prev !== null) invalid('Not a first head');
  if (head.generation !== 1) invalid('The first head is generation 1');
  if (head.devices.length !== 1) invalid('The first head lists one device');
  const [device] = head.devices;
  if (!device || device.addedSeq !== 1 || device.revokedSeq !== null) invalid('The first device is added at 1');
  if (head.recovery.sinceSeq !== 1) invalid('The first recovery is set at 1');
  if (head.signer.type !== 'device' || head.signer.id !== device?.id) invalid('The first head is signed by its device');
  await assertPoints(head, null);
  await verifySignature(signed, head, head);
  return { head, digest: await headDigest(signed.bytes), bytes: signed.bytes, signature: signed.signature };
};

const sameRecovery = (left: HeadRecovery, right: HeadRecovery): boolean =>
  left.encPub === right.encPub && left.signPub === right.signPub && left.sinceSeq === right.sinceSeq;

const checkTransition = (prev: VerifiedHead, head: Head): void => {
  const before = prev.head;
  if (head.keyspace !== before.keyspace || head.incarnation !== before.incarnation) invalid('Keyspace or incarnation changed');
  if (head.seq !== before.seq + 1) invalid('Sequence does not follow');
  if (head.prev !== prev.digest) fail('fork-detected', 'Head does not extend the previous head');
  if (head.devices.length < before.devices.length) invalid('Devices were removed');
  let revokedNow = false;
  before.devices.forEach((device, index) => {
    const next = head.devices[index];
    if (!next || next.id !== device.id || next.kind !== device.kind || next.encPub !== device.encPub
      || next.signPub !== device.signPub || next.addedSeq !== device.addedSeq) {
      invalid('A device changed');
    }
    if (device.revokedSeq !== null && next?.revokedSeq !== device.revokedSeq) invalid('A revocation changed');
    if (device.revokedSeq === null && next?.revokedSeq !== null) {
      if (next?.revokedSeq !== head.seq) invalid('A revocation is dated to another head');
      revokedNow = true;
    }
  });
  for (const added of head.devices.slice(before.devices.length)) {
    if (added.addedSeq !== head.seq || added.revokedSeq !== null) invalid('An added device is dated to another head');
  }
  const recoveryChanged = !sameRecovery(before.recovery, head.recovery);
  if (recoveryChanged && head.recovery.sinceSeq !== head.seq) invalid('A new recovery is dated to another head');
  if (recoveryChanged && (head.recovery.encPub === before.recovery.encPub || head.recovery.signPub === before.recovery.signPub)) {
    invalid('A new recovery replaces both recovery keys');
  }
  const bumped = head.generation === before.generation + 1;
  if (!bumped && head.generation !== before.generation) invalid('Generation jumps');
  if ((revokedNow || recoveryChanged) && !bumped) invalid('A revocation or a new recovery needs a new generation');
  if ((head.keyCommit !== before.keyCommit) !== bumped) invalid('Key commitment changes exactly with the generation');
  if ((head.keyringDigest !== before.keyringDigest) !== bumped) invalid('Keyring changes exactly with the generation');
  if (head.orgEncPub !== undefined && (head.orgEncPub !== before.orgEncPub) !== bumped) invalid('Org key changes exactly with the generation');
};

export const verifyNextHead = async (prev: VerifiedHead, signed: SignedHead): Promise<VerifiedHead> => {
  const head = parseHead(signed.bytes);
  checkTransition(prev, head);
  await assertPoints(head, prev.head);
  await verifySignature(signed, head, prev.head);
  return { head, digest: await headDigest(signed.bytes), bytes: signed.bytes, signature: signed.signature };
};

type ParsedSigned = { signed: SignedHead; head: Head; digest: string };

const orderHeads = async (heads: SignedHead[]): Promise<ParsedSigned[]> => {
  const parsed = await Promise.all(heads.map(async (signed) => ({ signed, head: parseHead(signed.bytes), digest: await headDigest(signed.bytes) })));
  parsed.sort((left, right) => left.head.seq - right.head.seq);
  const unique: ParsedSigned[] = [];
  for (const entry of parsed) {
    const last = unique.at(-1);
    if (last && last.head.seq === entry.head.seq) {
      if (last.digest !== entry.digest) fail('fork-detected', 'Two heads share a sequence number');
      continue;
    }
    unique.push(entry);
  }
  return unique;
};

const verifyOrdered = async (anchor: VerifiedHead, ordered: ParsedSigned[]): Promise<VerifiedHead> => {
  let current = anchor;
  for (const entry of ordered) {
    if (entry.head.seq < current.head.seq) continue;
    if (entry.head.seq === current.head.seq) {
      if (entry.digest !== current.digest) fail('fork-detected', 'A verified head was replaced');
      continue;
    }
    current = await verifyNextHead(current, entry.signed);
  }
  return current;
};

export const verifyChainFrom = async (anchor: VerifiedHead, heads: SignedHead[]): Promise<VerifiedHead> =>
  verifyOrdered(anchor, await orderHeads(heads));

export const verifyChainFromFirst = async (firstDigest: string, heads: SignedHead[]): Promise<VerifiedHead> => {
  const ordered = await orderHeads(heads);
  const first = ordered[0];
  if (!first || first.head.seq !== 1) return invalid('The chain does not start at the first head');
  if (first.digest !== firstDigest) return fail('fork-detected', 'First head is not the expected one');
  return verifyOrdered(await verifyFirstHead(first.signed), ordered);
};

export const advancePin = async (pin: HeadPin, heads: SignedHead[]): Promise<VerifiedHead> => {
  const ordered = await orderHeads(heads);
  const pinned = ordered.find((entry) => entry.head.seq === pin.seq);
  if (!pinned) return fail('fork-detected', 'The pinned head is missing');
  if (pinned.digest !== pin.digest) return fail('fork-detected', 'The pinned head was replaced');
  const anchor = { head: pinned.head, digest: pinned.digest, bytes: pinned.signed.bytes, signature: pinned.signed.signature };
  return verifyOrdered(anchor, ordered);
};

export const assertKeyCommit = async (head: Head, key: Uint8Array): Promise<void> => {
  const commit = await keyCommit(key, head.keyspace, head.incarnation, head.generation);
  if (!bytesEqual(commit, fromBase64Url(head.keyCommit))) fail('key-commit-mismatch', 'Key does not match the head');
};

export const isEnrolled = (head: Head, deviceId: string): boolean =>
  head.devices.some((device) => device.id === deviceId && device.revokedSeq === null);

export const isHeadError = (error: Error): boolean =>
  error instanceof AccountCoreError && (error.code === 'invalid-head' || error.code === 'fork-detected' || error.code === 'bad-signature');
