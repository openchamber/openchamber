import { bytesEqual, fromBase64Url, randomBytes, toBase64Url } from '../bytes.ts';
import { ecdhSharedSecret, ecdsaSign, exportEcPrivateJwk, exportRawPublicKey, generateEcdhPair, generateEcdsaPair, importEcdhPrivateJwk, importEcdsaPrivateJwk, publicKeyFromPrivateJwk, type DeviceKeys, type SharedSecretSource, type Signer } from '../device-keys.ts';
import {
  enrolmentCheckCode, enrolmentCodeKey, enrolmentCommit, enrolmentMatchCode, enrolmentTag, enrolmentTagMatches, ENROLMENT_NONCE_BYTES, ENROLMENT_SECRET_BYTES, formatEnrolmentCode,
  generateEnrolmentCode, normalizeEnrolmentCode,
} from '../enrolment.ts';
import { AccountCoreError } from '../errors.ts';
import { advancePin, assertKeyCommit, encodeHead, headDigest, parseHead, signHead, verifyChainFrom, verifyChainFromFirst, verifyFirstHead, type Head, type HeadDevice, type VerifiedHead } from '../head.ts';
import { newEnrolmentId, newIncarnation } from '../ids.ts';
import { keyCommit } from '../kdf.ts';
import { openKeyring, sealKeyring, type Keyring } from '../keyring.ts';
import { formatRecoveryKit, generateRecoverySecret, openRecoveryBox, parseRecoveryKit, recoveryAdmission, recoveryAdmissionHash, sealRecoveryBox } from '../recovery.ts';
import { openKeyGrant, sealKeyGrant, WRAP_MODE_SEALED } from '../wrap.ts';

import type { AccountKeyState, AccountKeyStore, KeyspaceRecord, PendingEnrolment, PublishedCeremony } from './contracts.ts';
import { headToWire, KeysApiError, type CutoverCommit, type KeysApi, type PendingEnrolmentWire, type RotateBody } from './keys-api.ts';


type DeviceKind = 'server' | 'mobile' | 'browser';

export type CeremonyContext = {
  api: KeysApi;
  store: AccountKeyStore;
  keyspace: string;
  deviceId: string;
  deviceKind: DeviceKind;
  now?: () => number;
  afterPublish?: (ceremony: 'setup' | 'restore' | 'rotate' | 'enrol' | 'approve') => Promise<void> | void;
};

export type Unlocked = {
  keyspace: string;
  incarnation: string;
  head: VerifiedHead;
  keyring: Keyring;
};

type CeremonyErrorCode =
  | 'keys-unreadable'
  | 'not-set-up'
  | 'already-set-up'
  | 'not-enrolled'
  | 'revoked'
  | 'incarnation-changed'
  | 'fork-detected'
  | 'bad-code'
  | 'wrong-code'
  | 'enrolment-ended'
  | 'bad-kit'
  | 'wrong-kit'
  | 'old-kit'
  | 'head-changed'
  | 'rotation-required'
  | 'busy';

export class CeremonyError extends Error {
  readonly code: CeremonyErrorCode;

  constructor(code: CeremonyErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CeremonyError';
    this.code = code;
  }
}

const fail = (code: CeremonyErrorCode, message: string, cause?: unknown): never => {
  throw new CeremonyError(code, message, cause === undefined ? undefined : { cause });
};

const nowOf = (ctx: CeremonyContext) => (ctx.now ?? Date.now)();

export const ceremonyErrorOf = (error: Error): CeremonyError | null => {
  if (error instanceof CeremonyError) return error;
  if (error instanceof AccountCoreError && (error.code === 'fork-detected' || error.code === 'invalid-head' || error.code === 'bad-signature')) {
    return new CeremonyError('fork-detected', error.message, { cause: error });
  }
  if (error instanceof KeysApiError) {
    if (error.code === 'head_changed') return new CeremonyError('head-changed', 'The account keys changed meanwhile', { cause: error });
    if (error.code === 'rotation_required') return new CeremonyError('rotation-required', 'A removed device has to be locked out first', { cause: error });
    if (error.code === 'not_enrolled') return new CeremonyError('not-enrolled', 'This device is not part of the account storage', { cause: error });
  }
  return null;
};

const deviceKeysOf = async (ctx: CeremonyContext, create: boolean): Promise<DeviceKeys> =>
  (await ctx.store.deviceKeys(create)) ?? fail('keys-unreadable', 'This device has no keys for the account');

const emptyState = (ctx: CeremonyContext): AccountKeyState => ({ deviceId: ctx.deviceId, keyspaces: {}, pending: null });

const readState = async (ctx: CeremonyContext) => (await ctx.store.read()) ?? emptyState(ctx);

const sealSelfWrap = async (keys: DeviceKeys, keyspace: string, incarnation: string, generation: number, key: Uint8Array, head: string) =>
  toBase64Url(await sealKeyGrant({
    purpose: 'device-key', mode: 'sealed', recipientPublicKey: keys.encPublicKey, keyspace, incarnation, generation, binding: '', key, head,
  }));

const sealGrant = async (recipient: string, keyspace: string, incarnation: string, generation: number, key: Uint8Array, head: string, purpose: 'device-key' | 'recovery-key') =>
  toBase64Url(await sealKeyGrant({
    purpose, mode: 'sealed', recipientPublicKey: fromBase64Url(recipient), keyspace, incarnation, generation, binding: '', key, head,
  }));

const signHeadDocument = async (head: Head, signer: Signer): Promise<VerifiedHead> => {
  const bytes = encodeHead(head);
  const signature = await signHead(bytes, signer);
  return { head, bytes, signature, digest: await headDigest(bytes) };
};

const nextHead = (prev: VerifiedHead, changes: Partial<Head>, signer: Head['signer'], at: number): Head => ({
  ...prev.head,
  ...changes,
  seq: prev.head.seq + 1,
  prev: prev.digest,
  signer,
  at,
});

const keyringDigest = (bytes: Uint8Array) => headDigest(bytes);

const commitOf = async (key: Uint8Array, keyspace: string, incarnation: string, generation: number) =>
  toBase64Url(await keyCommit(key, keyspace, incarnation, generation));

const currentKey = (unlocked: Unlocked): Uint8Array =>
  unlocked.keyring.keys.get(unlocked.keyring.generation) ?? fail('keys-unreadable', 'The keyring misses its current key');

const loadKeyring = async (ctx: CeremonyContext, head: Head, key: Uint8Array, bytes?: Uint8Array): Promise<Keyring> => {
  const keyring = bytes ?? (await ctx.api.keyring()).keyring;
  return openKeyring({ bytes: keyring, currentKey: key, keyspace: head.keyspace, incarnation: head.incarnation, generation: head.generation, expectedDigest: head.keyringDigest });
};

const saveRecord = async (ctx: CeremonyContext, record: KeyspaceRecord, pending: AccountKeyState['pending'] = null) => {
  const state = await readState(ctx);
  await ctx.store.write({ ...state, keyspaces: { ...state.keyspaces, [ctx.keyspace]: record }, pending });
};

const setPending = async (ctx: CeremonyContext, pending: AccountKeyState['pending']) => {
  const state = await readState(ctx);
  await ctx.store.write({ ...state, pending });
};

const assertMember = (head: Head, deviceId: string) => {
  const entry = head.devices.find((device) => device.id === deviceId);
  if (!entry) fail('not-enrolled', 'This device is not in the account storage');
  if (entry && entry.revokedSeq !== null) fail('revoked', 'This device was removed from the account');
};

export const firstHeadDigest = async (api: Pick<CeremonyContext['api'], 'heads'>, pin: VerifiedHead): Promise<string> => {
  const heads = await api.heads(0);
  const first = heads.find((signed) => parseHead(signed.bytes).seq === 1) ?? fail('fork-detected', 'The first head is missing');
  const verifiedFirst = await verifyFirstHead(first);
  const reached = await verifyChainFrom(verifiedFirst, heads.filter((signed) => parseHead(signed.bytes).seq <= pin.head.seq));
  if (reached.digest !== pin.digest) fail('fork-detected', 'The chain does not lead to the pinned head');
  return verifiedFirst.digest;
};


export const unlock = async (ctx: CeremonyContext): Promise<Unlocked> => {
  const state = await readState(ctx);
  const record = state.keyspaces[ctx.keyspace] ?? fail('not-enrolled', 'This device has no key for the account storage');
  const keys = await deviceKeysOf(ctx, false);
  let own: { key: Uint8Array; head: string };
  try {
    own = await openKeyGrant({
      wrap: fromBase64Url(record.selfWrap), recipient: keys, mode: 'sealed', purpose: 'device-key',
      keyspace: ctx.keyspace, incarnation: record.incarnation, generation: record.generation, binding: '',
    });
  } catch (error) {
    return fail('keys-unreadable', 'The saved key does not open with this device key', error);
  }
  const newest = await advancePin(record.pin, await ctx.api.heads(record.pin.seq - 1));
  assertMember(newest.head, ctx.deviceId);
  let key = own.key;
  if (newest.head.generation !== record.generation) {
    await saveRecord(ctx, { ...record, pin: { seq: newest.head.seq, digest: newest.digest } }, state.pending);
    const wrap = await ctx.api.wrap();
    ({ key } = await openKeyGrant({
      wrap: wrap.wrap, recipient: keys, mode: 'sealed', purpose: 'device-key',
      keyspace: ctx.keyspace, incarnation: record.incarnation, generation: newest.head.generation, binding: '',
    }));
  }
  await assertKeyCommit(newest.head, key);
  const keyring = await loadKeyring(ctx, newest.head, key);
  if (newest.digest !== record.pin.digest || newest.head.generation !== record.generation) {
    const selfWrap = newest.head.generation === record.generation
      ? record.selfWrap
      : await sealSelfWrap(keys, ctx.keyspace, record.incarnation, newest.head.generation, key, newest.digest);
    await saveRecord(ctx, { incarnation: record.incarnation, generation: newest.head.generation, selfWrap, pin: { seq: newest.head.seq, digest: newest.digest } }, state.pending);
  }
  return { keyspace: ctx.keyspace, incarnation: record.incarnation, head: newest, keyring };
};


export const settlePublished = async (ctx: CeremonyContext, pending: PublishedCeremony): Promise<'adopted' | 'dropped'> => {
  const status = await ctx.api.status();
  let landed = false;
  if (status.head && status.incarnation === pending.incarnation && status.head.seq >= pending.head.seq) {
    const heads = await ctx.api.heads(pending.head.seq - 1);
    const at = heads.find((signed) => parseHead(signed.bytes).seq === pending.head.seq);
    landed = at !== undefined && await headDigest(at.bytes) === pending.head.digest;
  }
  if (!landed) {
    await setPending(ctx, null);
    return 'dropped';
  }
  await saveRecord(ctx, { incarnation: pending.incarnation, generation: pending.generation, selfWrap: pending.selfWrap, pin: pending.head });
  return 'adopted';
};

const publish = async <Answer>(ctx: CeremonyContext, pending: PublishedCeremony, send: () => Promise<Answer>): Promise<void> => {
  await setPending(ctx, pending);
  try {
    await send();
    await ctx.afterPublish?.(pending.type);
  } catch (error) {
    if (error instanceof KeysApiError && (error.code === 'offline' || error.status >= 500 || (error.status >= 200 && error.status < 300))) throw error;
    if (await settlePublished(ctx, pending) === 'adopted') return;
    throw error;
  }
  await saveRecord(ctx, { incarnation: pending.incarnation, generation: pending.generation, selfWrap: pending.selfWrap, pin: pending.head });
};


type RecoveryMaterial = {
  secret: Uint8Array;
  kit: string;
  encryption: CryptoKeyPair;
  signing: CryptoKeyPair;
  encPub: string;
  signPub: string;
};

const newRecoveryMaterial = async (): Promise<RecoveryMaterial> => {
  const secret = generateRecoverySecret();
  const encryption = await generateEcdhPair(true);
  const signing = await generateEcdsaPair(true);
  return {
    secret,
    kit: await formatRecoveryKit(secret),
    encryption,
    signing,
    encPub: toBase64Url(await exportRawPublicKey(encryption.publicKey)),
    signPub: toBase64Url(await exportRawPublicKey(signing.publicKey)),
  };
};

const sealBox = async (material: RecoveryMaterial, keyspace: string, incarnation: string, firstHead: string, sinceSeq: number) => {
  const contents = {
    keyspace, incarnation, firstHead, sinceSeq,
    encPrivateJwk: await exportEcPrivateJwk(material.encryption.privateKey),
    signPrivateJwk: await exportEcPrivateJwk(material.signing.privateKey),
  };
  const box = await sealRecoveryBox(material.secret, contents);
  const reopened = await openRecoveryBox(material.secret, keyspace, box);
  if (reopened.signPrivateJwk.d !== contents.signPrivateJwk.d || reopened.firstHead !== firstHead) fail('keys-unreadable', 'The recovery box did not open again');
  const admission = await recoveryAdmission(material.secret, keyspace);
  return { box: toBase64Url(box), admissionHash: toBase64Url(await recoveryAdmissionHash(admission)) };
};

const kitCheckCharacters = (kit: string): string => kit.replace(/-/g, '').slice(-4);

export const kitCheckMatches = (kit: string, typed: string): boolean =>
  typed.replace(/[\s-]/g, '').toUpperCase().replace(/[IL]/g, '1').replace(/O/g, '0') === kitCheckCharacters(kit);


type PreparedSetup = { kit: string; publish: () => Promise<Unlocked> };

export const prepareSetup = async (ctx: CeremonyContext): Promise<PreparedSetup> => {
  const status = await ctx.api.status();
  if (status.state === 'ready') fail('already-set-up', 'The account storage is already set up');
  const keys = await deviceKeysOf(ctx, true);
  const incarnation = newIncarnation();
  const adk = randomBytes(32);
  const idKey = randomBytes(32);
  const recovery = await newRecoveryMaterial();
  const keyringBytes = await sealKeyring({ keyspace: ctx.keyspace, incarnation, generation: 1, idKey, keys: new Map([[1, adk]]) });
  const device: HeadDevice = {
    id: ctx.deviceId, kind: ctx.deviceKind, encPub: toBase64Url(keys.encPublicKey), signPub: toBase64Url(keys.signPublicKey), addedSeq: 1, revokedSeq: null,
  };
  const signed = await signHeadDocument({
    v: 1, keyspace: ctx.keyspace, incarnation, seq: 1, prev: null, generation: 1,
    keyCommit: await commitOf(adk, ctx.keyspace, incarnation, 1),
    keyringDigest: await keyringDigest(keyringBytes),
    devices: [device],
    recovery: { encPub: recovery.encPub, signPub: recovery.signPub, sinceSeq: 1 },
    signer: { type: 'device', id: ctx.deviceId },
    at: nowOf(ctx),
  }, keys);
  await verifyFirstHead(signed);
  const wrap = await sealSelfWrap(keys, ctx.keyspace, incarnation, 1, adk, signed.digest);
  const recoveryWrap = await sealGrant(recovery.encPub, ctx.keyspace, incarnation, 1, adk, signed.digest, 'recovery-key');
  const box = await sealBox(recovery, ctx.keyspace, incarnation, signed.digest, 1);

  return {
    kit: recovery.kit,
    publish: async () => {
      await publish(ctx, { type: 'setup', keyspace: ctx.keyspace, incarnation, generation: 1, head: { seq: 1, digest: signed.digest }, selfWrap: wrap },
        () => ctx.api.setup({ head: headToWire(signed), keyring: toBase64Url(keyringBytes), wrap, recoveryWrap, recoveryBox: box.box, recoveryAdmissionHash: box.admissionHash }));
      return { keyspace: ctx.keyspace, incarnation, head: signed, keyring: await loadKeyring(ctx, signed.head, adk, keyringBytes) };
    },
  };
};


type StartedEnrolment = { code: string; expiresAt: number; enrolmentId: string; check: string };

const checkShownHere = async (ctx: CeremonyContext, pending: PendingEnrolment): Promise<string> => {
  const keys = await deviceKeysOf(ctx, false);
  return enrolmentCheckCode({
    codeKey: fromBase64Url(pending.codeKey), keyspace: ctx.keyspace, enrolmentId: pending.enrolmentId, deviceId: ctx.deviceId,
    encPub: keys.encPublicKey, signPub: keys.signPublicKey,
  });
};

export type EnrolmentClaim = { enrolmentId: string; deviceId: string; encPub: string; signPub: string; code: string };

export const enrolmentClaimHere = async (ctx: CeremonyContext): Promise<EnrolmentClaim | null> => {
  const pending = (await readState(ctx)).pending;
  if (pending?.type !== 'enrol' || pending.keyspace !== ctx.keyspace || pending.expiresAt <= nowOf(ctx)) return null;
  const keys = await deviceKeysOf(ctx, false);
  return {
    enrolmentId: pending.enrolmentId, deviceId: ctx.deviceId, encPub: toBase64Url(keys.encPublicKey), signPub: toBase64Url(keys.signPublicKey),
    code: formatEnrolmentCode(pending.code),
  };
};

export const startEnrolment = async (ctx: CeremonyContext, presetCode?: string): Promise<StartedEnrolment> => {
  const status = await ctx.api.status();
  if (status.state !== 'ready') fail('not-set-up', 'The account storage is not set up yet');
  if (status.enrolled) fail('already-set-up', 'This device is already part of the account storage');
  const keys = await deviceKeysOf(ctx, true);
  const enrolmentId = newEnrolmentId();
  const enrolNonce = randomBytes(ENROLMENT_NONCE_BYTES);
  let code = generateEnrolmentCode();
  if (presetCode !== undefined) {
    try {
      code = normalizeEnrolmentCode(presetCode);
    } catch {
      fail('bad-code', 'The code is 12 letters and digits');
    }
  }
  const codeKey = await enrolmentCodeKey(code, enrolNonce);
  const tag = await enrolmentTag({ codeKey, keyspace: ctx.keyspace, enrolmentId, deviceId: ctx.deviceId, encPub: keys.encPublicKey, signPub: keys.signPublicKey });
  const secret = randomBytes(ENROLMENT_SECRET_BYTES);
  const pending: PendingEnrolment = {
    type: 'enrol', keyspace: ctx.keyspace, enrolmentId, codeKey: toBase64Url(codeKey), code, expiresAt: nowOf(ctx) + 10 * 60_000, secret: toBase64Url(secret),
  };
  await setPending(ctx, pending);
  let expiresAt: number;
  try {
    ({ expiresAt } = await ctx.api.createEnrolment({
      id: enrolmentId, encPub: toBase64Url(keys.encPublicKey), signPub: toBase64Url(keys.signPublicKey), enrolNonce: toBase64Url(enrolNonce), tag: toBase64Url(tag),
      commit: toBase64Url(await enrolmentCommit(secret)),
    }));
  } catch (error) {
    await setPending(ctx, null);
    throw error;
  }
  const settled = { ...pending, expiresAt: expiresAt * 1000 };
  await setPending(ctx, settled);
  return { code: formatEnrolmentCode(code), expiresAt: settled.expiresAt, enrolmentId, check: await checkShownHere(ctx, settled) };
};

type EnrolmentProgress =
  | { state: 'waiting'; code: string; expiresAt: number; enrolmentId: string; check: string; match: string | null; matchConfirmed: boolean }
  | { state: 'done'; unlocked: Unlocked }
  | { state: 'ended'; reason: 'denied' | 'expired' | 'failed' | 'cancelled' | 'gone' };

export const checkEnrolment = async (ctx: CeremonyContext, pending: PendingEnrolment): Promise<EnrolmentProgress> => {
  let answer: Awaited<ReturnType<KeysApi['enrolment']>>;
  try {
    answer = await ctx.api.enrolment(pending.enrolmentId);
  } catch (error) {
    if (error instanceof KeysApiError && error.status === 404) {
      await setPending(ctx, null);
      return { state: 'ended', reason: 'gone' };
    }
    throw error;
  }
  const waiting = async (current: PendingEnrolment): Promise<EnrolmentProgress> => ({
    state: 'waiting', code: formatEnrolmentCode(current.code), expiresAt: current.expiresAt, enrolmentId: current.enrolmentId,
    check: await checkShownHere(ctx, current), match: await matchShownHere(ctx, current), matchConfirmed: current.matchConfirmed === true,
  });
  if (answer.status === 'pending') {
    let current = pending;
    if (answer.challenge && pending.secret && !pending.challenge) {
      const approverSignPub = await approverKeyOf(ctx, answer.challenge.deviceId);
      if (approverSignPub) {
        current = { ...pending, challenge: { nonce: answer.challenge.nonce, deviceId: answer.challenge.deviceId, approverSignPub } };
        await setPending(ctx, current);
      }
    }
    if (current.challenge && current.secret && !answer.reveal && answer.challenge?.nonce === current.challenge.nonce) {
      await ctx.api.revealEnrolment(current.enrolmentId, current.secret);
    }
    return waiting(current);
  }
  if (answer.status !== 'approved' || !answer.wrap) {
    await setPending(ctx, null);
    return { state: 'ended', reason: answer.status === 'approved' ? 'gone' : answer.status };
  }
  const keys = await deviceKeysOf(ctx, false);
  const heads = await ctx.api.heads(0);
  const parsed = await Promise.all(heads.map(async (signed) => ({ signed, head: parseHead(signed.bytes), digest: await headDigest(signed.bytes) })));
  const first = parsed.find((entry) => entry.head.seq === 1) ?? fail('fork-detected', 'The first head is missing');
  const newest = await verifyChainFrom(await verifyFirstHead(first.signed), heads);
  const me = newest.head.devices.find((device) => device.id === ctx.deviceId) ?? fail('not-enrolled', 'The approval did not add this device');
  if (me.revokedSeq !== null) fail('revoked', 'This device was removed from the account');
  const adding = parsed.find((entry) => entry.head.seq === me.addedSeq) ?? fail('fork-detected', 'The head that added this device is missing');
  const sealed = answer.wrap[1] === WRAP_MODE_SEALED;
  if (sealed) {
    const pinned = pending.challenge ?? fail('not-enrolled', 'A sealed approval needs the codes compared on both devices');
    if (pending.matchConfirmed !== true) return waiting(pending);
    const authority = parsed.find((entry) => entry.head.seq === adding.head.seq - 1) ?? fail('fork-detected', 'The head before the approval is missing');
    const signer = adding.head.signer;
    const signerKey = signer.type === 'device' ? authority.head.devices.find((device) => device.id === signer.id)?.signPub : undefined;
    if (signer.type !== 'device' || signer.id !== pinned.deviceId || signerKey !== pinned.approverSignPub) {
      fail('fork-detected', 'The approval was not made by the device whose code was compared');
    }
  }
  const grant = await openKeyGrant({
    wrap: answer.wrap, recipient: keys, purpose: 'device-key', keyspace: ctx.keyspace, incarnation: adding.head.incarnation, generation: adding.head.generation,
    expectedHead: adding.digest,
    ...(sealed ? { mode: 'sealed' as const, binding: '' } : { mode: 'code-bound' as const, codeKey: fromBase64Url(pending.codeKey), binding: pending.enrolmentId }),
  });
  await assertKeyCommit(adding.head, grant.key);
  await ctx.afterPublish?.('enrol');
  let key = grant.key;
  if (newest.head.generation !== adding.head.generation) {
    const wrap = await ctx.api.wrap();
    ({ key } = await openKeyGrant({
      wrap: wrap.wrap, recipient: keys, mode: 'sealed', purpose: 'device-key',
      keyspace: ctx.keyspace, incarnation: newest.head.incarnation, generation: newest.head.generation, binding: '',
    }));
    await assertKeyCommit(newest.head, key);
  }
  const keyring = await loadKeyring(ctx, newest.head, key);
  const selfWrap = await sealSelfWrap(keys, ctx.keyspace, newest.head.incarnation, newest.head.generation, key, newest.digest);
  await saveRecord(ctx, { incarnation: newest.head.incarnation, generation: newest.head.generation, selfWrap, pin: { seq: newest.head.seq, digest: newest.digest } });
  return { state: 'done', unlocked: { keyspace: ctx.keyspace, incarnation: newest.head.incarnation, head: newest, keyring } };
};

const approverKeyOf = async (ctx: CeremonyContext, deviceId: string): Promise<string | null> => {
  const heads = await ctx.api.heads(0);
  const first = heads.find((signed) => parseHead(signed.bytes).seq === 1);
  if (!first) return null;
  const newest = await verifyChainFrom(await verifyFirstHead(first), heads);
  const device = newest.head.devices.find((candidate) => candidate.id === deviceId && candidate.revokedSeq === null);
  return device?.signPub ?? null;
};

const matchShownHere = async (ctx: CeremonyContext, pending: PendingEnrolment): Promise<string | null> => {
  if (!pending.challenge || !pending.secret) return null;
  const own = await deviceKeysOf(ctx, false);
  return enrolmentMatchCode({
    secret: fromBase64Url(pending.secret), nonce: fromBase64Url(pending.challenge.nonce), enrolmentId: pending.enrolmentId,
    encPub: own.encPublicKey, signPub: own.signPublicKey, approverSignPub: fromBase64Url(pending.challenge.approverSignPub),
  });
};

export const confirmMatchHere = async (ctx: CeremonyContext): Promise<void> => {
  const state = await readState(ctx);
  const pending = state.pending;
  if (pending?.type !== 'enrol' || !pending.challenge) return fail('not-enrolled', 'There is no code to confirm');
  await setPending(ctx, { ...pending, matchConfirmed: true });
};

export const cancelEnrolment = async (ctx: CeremonyContext, pending: PendingEnrolment): Promise<EnrolmentProgress | null> => {
  const outcome = await ctx.api.cancelEnrolment(pending.enrolmentId);
  if (outcome === 'approved') return checkEnrolment(ctx, pending);
  await setPending(ctx, null);
  return null;
};


const headKind = (kind: string | undefined): DeviceKind => (kind === 'mobile' ? 'mobile' : kind === 'browser' ? 'browser' : 'server');

type ApproveResult = { ok: true; unlocked: Unlocked } | { ok: false; reason: 'wrong-code'; attemptsLeft: boolean };

export const approveEnrolment = async (
  ctx: CeremonyContext, unlocked: Unlocked, enrolment: PendingEnrolmentWire, typedCode: string, kind: string | undefined,
  { reportMismatch = true, stillWanted }: { reportMismatch?: boolean; stillWanted?: () => boolean } = {},
): Promise<ApproveResult> => {
  let code: string;
  try {
    code = normalizeEnrolmentCode(typedCode);
  } catch {
    return fail('bad-code', 'The code is 12 letters and digits');
  }
  if (!enrolment.encPub || !enrolment.signPub || !enrolment.enrolNonce || !enrolment.tag) return fail('not-enrolled', 'This device cannot see the enrolment');
  const encPub = fromBase64Url(enrolment.encPub);
  const signPub = fromBase64Url(enrolment.signPub);
  const codeKey = await enrolmentCodeKey(code, fromBase64Url(enrolment.enrolNonce));
  const tagInput = { codeKey, keyspace: ctx.keyspace, enrolmentId: enrolment.id, deviceId: enrolment.deviceId, encPub, signPub };
  if (!await enrolmentTagMatches(tagInput, fromBase64Url(enrolment.tag))) {
    if (!reportMismatch) return { ok: false, reason: 'wrong-code', attemptsLeft: true };
    const status = await ctx.api.failEnrolment(enrolment.id).catch(() => 'pending');
    return { ok: false, reason: 'wrong-code', attemptsLeft: status === 'pending' };
  }
  if (stillWanted && !stillWanted()) return { ok: false, reason: 'wrong-code', attemptsLeft: true };
  return admit(ctx, unlocked, enrolment, kind, { mode: 'code-bound', codeKey });
};

export const enrolmentCheckFor = async (ctx: CeremonyContext, enrolment: PendingEnrolmentWire, typedCode: string): Promise<string | null> => {
  let code: string;
  try {
    code = normalizeEnrolmentCode(typedCode);
  } catch {
    return fail('bad-code', 'The code is 12 letters and digits');
  }
  if (!enrolment.encPub || !enrolment.signPub || !enrolment.enrolNonce || !enrolment.tag) return fail('not-enrolled', 'This device cannot see the enrolment');
  const input = {
    codeKey: await enrolmentCodeKey(code, fromBase64Url(enrolment.enrolNonce)), keyspace: ctx.keyspace, enrolmentId: enrolment.id, deviceId: enrolment.deviceId,
    encPub: fromBase64Url(enrolment.encPub), signPub: fromBase64Url(enrolment.signPub),
  };
  return await enrolmentTagMatches(input, fromBase64Url(enrolment.tag)) ? enrolmentCheckCode(input) : null;
};

type MatchApproveResult = { ok: true; unlocked: Unlocked } | { ok: false; reason: 'mismatch' | 'not-revealed' };

export type PinnedRequest = { id: string; deviceId: string; encPub: string; signPub: string; commit: string; nonce: Uint8Array };

export const pinRequest = (enrolment: PendingEnrolmentWire, nonce: Uint8Array): PinnedRequest | null =>
  enrolment.encPub && enrolment.signPub && enrolment.commit
    ? { id: enrolment.id, deviceId: enrolment.deviceId, encPub: enrolment.encPub, signPub: enrolment.signPub, commit: enrolment.commit, nonce }
    : null;

export const enrolmentMatchFor = async (ctx: CeremonyContext, pinned: PinnedRequest, reveal: string | null | undefined): Promise<string | null> => {
  if (!reveal) return null;
  const secret = fromBase64Url(reveal);
  if (secret.length !== ENROLMENT_SECRET_BYTES || !bytesEqual(await enrolmentCommit(secret), fromBase64Url(pinned.commit))) return null;
  const own = await deviceKeysOf(ctx, false);
  return enrolmentMatchCode({
    secret, nonce: pinned.nonce, enrolmentId: pinned.id, encPub: fromBase64Url(pinned.encPub), signPub: fromBase64Url(pinned.signPub),
    approverSignPub: own.signPublicKey,
  });
};

export const approveByMatch = async (
  ctx: CeremonyContext, unlocked: Unlocked, current: PendingEnrolmentWire, pinned: PinnedRequest, chosen: string, kind: string | undefined,
): Promise<MatchApproveResult> => {
  if (current.id !== pinned.id || current.encPub !== pinned.encPub || current.signPub !== pinned.signPub || current.commit !== pinned.commit) {
    return { ok: false, reason: 'mismatch' };
  }
  const expected = await enrolmentMatchFor(ctx, pinned, current.reveal);
  if (expected === null) return { ok: false, reason: 'not-revealed' };
  if (chosen !== expected) {
    await ctx.api.denyEnrolment(pinned.id).catch(() => undefined);
    return { ok: false, reason: 'mismatch' };
  }
  return admit(ctx, unlocked, { ...current, encPub: pinned.encPub, signPub: pinned.signPub }, kind, { mode: 'sealed' });
};

const admit = async (
  ctx: CeremonyContext, unlocked: Unlocked, enrolment: PendingEnrolmentWire, kind: string | undefined,
  grantMode: { mode: 'code-bound'; codeKey: Uint8Array } | { mode: 'sealed' },
): Promise<{ ok: true; unlocked: Unlocked }> => {
  if (!enrolment.encPub || !enrolment.signPub) return fail('not-enrolled', 'This device cannot see the enrolment');
  const encPub = fromBase64Url(enrolment.encPub);
  const keys = await deviceKeysOf(ctx, false);
  const prev = unlocked.head;
  if (prev.head.devices.some((device) => device.id === enrolment.deviceId)) fail('already-set-up', 'That device is already in the account storage');
  const signed = await signHeadDocument(nextHead(prev, {
    devices: [...prev.head.devices, {
      id: enrolment.deviceId, kind: headKind(kind), encPub: enrolment.encPub, signPub: enrolment.signPub, addedSeq: prev.head.seq + 1, revokedSeq: null,
    }],
  }, { type: 'device', id: ctx.deviceId }, nowOf(ctx)), keys);
  const wrap = await sealKeyGrant({
    purpose: 'device-key', recipientPublicKey: encPub, keyspace: ctx.keyspace, incarnation: unlocked.incarnation,
    generation: prev.head.generation, key: currentKey(unlocked), head: signed.digest,
    ...(grantMode.mode === 'code-bound' ? { mode: 'code-bound' as const, codeKey: grantMode.codeKey, binding: enrolment.id } : { mode: 'sealed' as const, binding: '' }),
  });
  await ctx.api.approve(enrolment.id, { prevHead: prev.digest, head: headToWire(signed), wrap: toBase64Url(wrap) });
  await ctx.afterPublish?.('approve');
  const state = await readState(ctx);
  const record = state.keyspaces[ctx.keyspace];
  if (record) await saveRecord(ctx, { ...record, pin: { seq: signed.head.seq, digest: signed.digest } }, state.pending);
  return { ok: true, unlocked: { ...unlocked, head: signed } };
};


export const restoreFromKit = async (ctx: CeremonyContext, kitText: string): Promise<Unlocked> => {
  let secret: Uint8Array;
  try {
    secret = await parseRecoveryKit(kitText);
  } catch (error) {
    return fail('bad-kit', 'This is not a recovery kit code', error);
  }
  let opened: Awaited<ReturnType<KeysApi['openRecovery']>>;
  try {
    opened = await ctx.api.openRecovery(await recoveryAdmission(secret, ctx.keyspace));
  } catch (error) {
    if (error instanceof KeysApiError && error.code === 'bad_admission') return fail('wrong-kit', 'This kit does not belong to this account', error);
    if (error instanceof KeysApiError && error.code === 'no_recovery') return fail('not-set-up', 'The account storage is not set up', error);
    throw error;
  }
  let box: Awaited<ReturnType<typeof openRecoveryBox>>;
  try {
    box = await openRecoveryBox(secret, ctx.keyspace, opened.recoveryBox);
  } catch (error) {
    return fail('wrong-kit', 'The recovery box does not open with this kit', error);
  }
  const newest = await verifyChainFromFirst(box.firstHead, opened.heads);
  if (newest.head.incarnation !== box.incarnation) fail('old-kit', 'This kit belongs to an account storage that was reset');
  const recoveryEncPub = await publicKeyFromPrivateJwk(box.encPrivateJwk, 'ecdh');
  const recoverySignPub = await publicKeyFromPrivateJwk(box.signPrivateJwk, 'ecdsa');
  if (toBase64Url(recoveryEncPub) !== newest.head.recovery.encPub || toBase64Url(recoverySignPub) !== newest.head.recovery.signPub) {
    fail('old-kit', 'A newer recovery kit replaced this one');
  }
  const recoveryEnc = await importEcdhPrivateJwk(box.encPrivateJwk);
  const recipient: SharedSecretSource = { encPublicKey: recoveryEncPub, deriveSharedSecret: (peer) => ecdhSharedSecret(recoveryEnc, peer) };
  const { key } = await openKeyGrant({
    wrap: opened.recoveryWrap, recipient, mode: 'sealed', purpose: 'recovery-key',
    keyspace: ctx.keyspace, incarnation: newest.head.incarnation, generation: newest.head.generation, binding: '',
  });
  await assertKeyCommit(newest.head, key);
  const keyring = await loadKeyring(ctx, newest.head, key, opened.keyring);
  const keys = await deviceKeysOf(ctx, true);
  const incarnation = newest.head.incarnation;
  const listed = newest.head.devices.find((device) => device.id === ctx.deviceId);
  if (listed && listed.revokedSeq !== null) fail('revoked', 'This device was removed from the account; sign in again to restore');
  if (listed) {
    if (listed.encPub !== toBase64Url(keys.encPublicKey)) fail('keys-unreadable', 'The account lists this device with other keys');
    const selfWrap = await sealSelfWrap(keys, ctx.keyspace, incarnation, newest.head.generation, key, newest.digest);
    await saveRecord(ctx, { incarnation, generation: newest.head.generation, selfWrap, pin: { seq: newest.head.seq, digest: newest.digest } });
    return { keyspace: ctx.keyspace, incarnation, head: newest, keyring };
  }
  const recoverySign = await importEcdsaPrivateJwk(box.signPrivateJwk);
  const signed = await signHeadDocument(nextHead(newest, {
    devices: [...newest.head.devices, {
      id: ctx.deviceId, kind: ctx.deviceKind, encPub: toBase64Url(keys.encPublicKey), signPub: toBase64Url(keys.signPublicKey), addedSeq: newest.head.seq + 1, revokedSeq: null,
    }],
  }, { type: 'recovery' }, nowOf(ctx)), { sign: (message) => ecdsaSign(recoverySign, message) });
  const wrap = await sealSelfWrap(keys, ctx.keyspace, incarnation, newest.head.generation, key, signed.digest);
  await publish(ctx, { type: 'restore', keyspace: ctx.keyspace, incarnation, generation: newest.head.generation, head: { seq: signed.head.seq, digest: signed.digest }, selfWrap: wrap },
    () => ctx.api.addSelf({ prevHead: newest.digest, head: headToWire(signed), wrap }));
  return { keyspace: ctx.keyspace, incarnation, head: signed, keyring };
};


type CutoverInput = { keyspace: string; incarnation: string; deviceId: string; keyring: Keyring };
export type CutoverBuilder = (input: CutoverInput) => Promise<{ namespace: string; baseVersion: number; cutover: CutoverCommit }[]>;

type RotationPlan = { revocations: string[]; newKit: RecoveryMaterial | null };

export const rotate = async (ctx: CeremonyContext, unlocked: Unlocked, plan: RotationPlan, buildCutovers: CutoverBuilder): Promise<Unlocked> => {
  const keys = await deviceKeysOf(ctx, false);
  const prev = unlocked.head;
  const { incarnation } = unlocked;
  const seq = prev.head.seq + 1;
  const generation = prev.head.generation + 1;
  const adk = randomBytes(32);
  const keyring: Keyring = { ...unlocked.keyring, generation, keys: new Map([...unlocked.keyring.keys, [generation, adk]]) };
  const keyringBytes = await sealKeyring(keyring);
  const revoked = new Set(plan.revocations);
  if (revoked.has(ctx.deviceId)) fail('revoked', 'This device was removed from the account');
  const devices = prev.head.devices.map((device) => (device.revokedSeq === null && revoked.has(device.id) ? { ...device, revokedSeq: seq } : device));
  const recovery = plan.newKit ? { encPub: plan.newKit.encPub, signPub: plan.newKit.signPub, sinceSeq: seq } : prev.head.recovery;
  const signed = await signHeadDocument(nextHead(prev, {
    generation,
    keyCommit: await commitOf(adk, ctx.keyspace, incarnation, generation),
    keyringDigest: await keyringDigest(keyringBytes),
    devices,
    recovery,
  }, { type: 'device', id: ctx.deviceId }, nowOf(ctx)), keys);
  const remaining = devices.filter((device) => device.revokedSeq === null);
  const wraps = await Promise.all(remaining.map(async (device) => ({
    deviceId: device.id,
    wrap: await sealGrant(device.encPub, ctx.keyspace, incarnation, generation, adk, signed.digest, 'device-key'),
  })));
  const recoveryWrap = await sealGrant(recovery.encPub, ctx.keyspace, incarnation, generation, adk, signed.digest, 'recovery-key');
  const newRecovery = plan.newKit ? await sealBox(plan.newKit, ctx.keyspace, incarnation, await firstHeadDigest(ctx.api, prev), seq) : null;
  const namespaces = await buildCutovers({ keyspace: ctx.keyspace, incarnation, deviceId: ctx.deviceId, keyring });
  const selfWrap = await sealSelfWrap(keys, ctx.keyspace, incarnation, generation, adk, signed.digest);
  const body: RotateBody = { prevHead: prev.digest, head: headToWire(signed), keyring: toBase64Url(keyringBytes), wraps, recoveryWrap, namespaces };
  if (newRecovery) body.newRecovery = { recoveryBox: newRecovery.box, recoveryAdmissionHash: newRecovery.admissionHash };
  await publish(ctx, { type: 'rotate', keyspace: ctx.keyspace, incarnation, generation, head: { seq, digest: signed.digest }, selfWrap }, () => ctx.api.rotate(body));
  return { keyspace: ctx.keyspace, incarnation, head: signed, keyring };
};

export const prepareNewKit = newRecoveryMaterial;
export type NewKitMaterial = RecoveryMaterial;
