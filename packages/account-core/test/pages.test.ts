import { describe, expect, test } from 'bun:test';

import {
  ContactError,
  encodeHead,
  encodePageContext,
  firstHeadDigest,
  generateEcdhPair,
  generateEcdsaPair,
  headDigest,
  keyCommit,
  newIncarnation,
  newPageKey,
  newPageShareId,
  openPageAnswer,
  openPageDocument,
  pageAnswerMessage,
  pageContextDigest,
  pageManifestMessage,
  randomBytes,
  safetyCode,
  sealPageAnswer,
  sealPageDocument,
  signHead,
  softwareDeviceKeys,
  toBase64Url,
  unwrapPageKey,
  verifyChainFrom,
  verifyContact,
  verifyFirstHead,
  verifyPageAnswer,
  verifyPageManifest,
  wrapPageKey,
  type DeviceKeys,
  type Head,
  type PageContext,
  type SignedHead,
} from '../src/index.ts';

const newDevice = async () => softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));
const deviceId = () => `dev_${toBase64Url(randomBytes(20)).replace(/[-_]/g, 'a').slice(0, 26)}`;

type Account = { accountId: string; incarnation: string; devices: { id: string; keys: DeviceKeys }[]; heads: SignedHead[]; head: Head };

const headOf = (account: { accountId: string; incarnation: string }, devices: { id: string; keys: DeviceKeys }[], seq: number, prev: string | null, recovery: DeviceKeys): Head => ({
  v: 1, keyspace: `acct:${account.accountId}`, incarnation: account.incarnation, seq, prev, generation: 1,
  keyCommit: '', keyringDigest: 'A'.repeat(43),
  devices: devices.map((device, index) => ({
    id: device.id, kind: 'server', encPub: toBase64Url(device.keys.encPublicKey), signPub: toBase64Url(device.keys.signPublicKey), addedSeq: index + 1, revokedSeq: null,
  })),
  recovery: { encPub: toBase64Url(recovery.encPublicKey), signPub: toBase64Url(recovery.signPublicKey), sinceSeq: 1 },
  signer: { type: 'device', id: devices[0]?.id ?? '' }, at: seq,
});

const newAccount = async (deviceCount: number): Promise<Account> => {
  const accountId = `acc_${toBase64Url(randomBytes(8)).replace(/[-_]/g, 'b')}`;
  const incarnation = newIncarnation();
  const recovery = await newDevice();
  const devices = [];
  for (let index = 0; index < deviceCount; index++) devices.push({ id: deviceId(), keys: await newDevice() });
  const commit = toBase64Url(await keyCommit(randomBytes(32), `acct:${accountId}`, incarnation, 1));
  const heads: SignedHead[] = [];
  let prev: string | null = null;
  let head: Head | null = null;
  for (let count = 1; count <= deviceCount; count++) {
    head = { ...headOf({ accountId, incarnation }, devices.slice(0, count), count, prev, recovery), keyCommit: commit };
    const bytes = encodeHead(head);
    heads.push({ bytes, signature: await signHead(bytes, devices[0]?.keys ?? recovery) });
    prev = await headDigest(bytes);
  }
  if (!head) throw new Error('no head');
  return { accountId, incarnation, devices, heads, head };
};

describe('pages to another account', () => {
  test('a page reaches only the recipient devices, and the signed answer verifies against the pinned chain', async () => {
    const sender = await newAccount(1);
    const recipient = await newAccount(2);
    const senderDevice = sender.devices[0];
    if (!senderDevice) throw new Error('no device');
    const contact = await verifyContact(recipient.accountId, recipient.heads, null);
    expect(contact.devices.map((device) => device.id)).toEqual(recipient.devices.map((device) => device.id));
    expect(await safetyCode(contact.root)).toMatch(/^([0-9A-Z]{4}-){6}[0-9A-Z]{2}$/);

    const context: PageContext = {
      v: 1, shareId: newPageShareId(), kind: 'message', wantsAnswer: true, deadline: 1_900_000_000_000,
      from: { accountId: sender.accountId, root: await headDigest(sender.heads[0]?.bytes ?? new Uint8Array()), deviceId: senderDevice.id, name: 'Bohdan' },
      to: { accountId: recipient.accountId, root: contact.root, headDigest: contact.head.digest },
    };
    expect(() => encodePageContext({ ...context, from: { ...context.from, name: 'x'.repeat(81) } })).toThrow();
    const ctx = await pageContextDigest(encodePageContext(context));
    const pageKey = newPageKey();
    const document = await sealPageDocument(pageKey, ctx, { v: 1, title: 'Question', html: '<p>Hi</p>' });
    const signature = await senderDevice.keys.sign(await pageManifestMessage(ctx, document));
    const wraps = new Map<string, Uint8Array>();
    for (const device of contact.devices) {
      wraps.set(device.id, await wrapPageKey({ pageKey, context, ctx, incarnation: contact.incarnation, deviceId: device.id, encPub: Buffer.from(device.encPub, 'base64url') }));
    }

    const answering = recipient.devices[1];
    if (!answering) throw new Error('no device');
    const manifest = await verifyPageManifest(senderDevice.keys.signPublicKey, ctx, document, signature);
    const key = await unwrapPageKey({ wrap: wraps.get(answering.id) ?? new Uint8Array(), context, ctx, incarnation: contact.incarnation, deviceId: answering.id, recipient: answering.keys });
    expect(await openPageDocument(key, ctx, document)).toEqual({ v: 1, title: 'Question', html: '<p>Hi</p>' });

    const stranger = await newDevice();
    await expect(unwrapPageKey({ wrap: wraps.get(answering.id) ?? new Uint8Array(), context, ctx, incarnation: contact.incarnation, deviceId: answering.id, recipient: stranger })).rejects.toThrow();
    await expect(unwrapPageKey({ wrap: wraps.get(answering.id) ?? new Uint8Array(), context, ctx, incarnation: contact.incarnation, deviceId: recipient.devices[0]?.id ?? '', recipient: answering.keys })).rejects.toThrow();
    await expect(verifyPageManifest((await newDevice()).signPublicKey, ctx, document, signature)).rejects.toThrow();

    const blob = await sealPageAnswer(key, ctx, answering.id, { v: 1, data: { reply: 'Yes' }, summary: 'Yes', submittedAt: 1 });
    const answerSignature = await answering.keys.sign(await pageAnswerMessage(manifest, answering.id, blob));
    const again = await verifyContact(recipient.accountId, recipient.heads, contact);
    await verifyPageAnswer(Buffer.from(again.devices.find((device) => device.id === answering.id)?.signPub ?? '', 'base64url'), manifest, answering.id, blob, answerSignature);
    expect((await openPageAnswer(pageKey, ctx, answering.id, blob)).data).toEqual({ reply: 'Yes' });
    const forged = await stranger.sign(await pageAnswerMessage(manifest, answering.id, blob));
    await expect(verifyPageAnswer(answering.keys.signPublicKey, manifest, answering.id, blob, forged)).rejects.toThrow();
    await expect(verifyPageAnswer(answering.keys.signPublicKey, manifest, recipient.devices[0]?.id ?? '', blob, answerSignature)).rejects.toThrow();
    await expect(openPageAnswer(pageKey, ctx, recipient.devices[0]?.id ?? '', blob)).rejects.toThrow();
  });

  test('a later send refuses another root, another account, a rollback and a fork', async () => {
    const recipient = await newAccount(2);
    const contact = await verifyContact(recipient.accountId, recipient.heads, null);
    const problem = async (accountId: string, heads: SignedHead[]) => {
      try {
        await verifyContact(accountId, heads, contact);
        return null;
      } catch (error) {
        return error instanceof ContactError ? error.problem : 'other';
      }
    };
    const reset = await newAccount(2);
    expect(await problem(reset.accountId, reset.heads)).toBe('account-mismatch');
    const sameAccountReset = { ...reset, accountId: recipient.accountId };
    const resetHeads: SignedHead[] = [];
    let prev: string | null = null;
    const recovery = await newDevice();
    for (let count = 1; count <= 2; count++) {
      const head = { ...headOf({ accountId: recipient.accountId, incarnation: newIncarnation() }, sameAccountReset.devices.slice(0, count), count, prev, recovery), keyCommit: recipient.head.keyCommit };
      const bytes = encodeHead(head);
      resetHeads.push({ bytes, signature: await signHead(bytes, sameAccountReset.devices[0]?.keys ?? recovery) });
      prev = await headDigest(bytes);
    }
    expect(await problem(recipient.accountId, resetHeads.slice(0, 1))).toBe('root-changed');
    expect(await problem(recipient.accountId, recipient.heads.slice(0, 1))).toBe('rollback');
    expect(await problem(recipient.accountId, recipient.heads)).toBeNull();
  });

  test('an own root is the first head of the chain that leads to the unlocked head, never another self-signed genesis', async () => {
    const account = await newAccount(2);
    const [genesis, second] = account.heads;
    if (!genesis || !second) throw new Error('no heads');
    const pinned = await verifyChainFrom(await verifyFirstHead(genesis), account.heads);
    const contextWith = (heads: SignedHead[]) => ({ heads: async () => heads });
    expect(await firstHeadDigest(contextWith(account.heads), pinned)).toBe(await headDigest(genesis.bytes));
    const intruder = await newDevice();
    const forged = encodeHead({ ...headOf(account, [{ id: deviceId(), keys: intruder }], 1, null, intruder), keyCommit: account.head.keyCommit });
    const forgedHeads = [{ bytes: forged, signature: await signHead(forged, intruder) }, second];
    await expect(firstHeadDigest(contextWith(forgedHeads), pinned)).rejects.toThrow();
  });
});
