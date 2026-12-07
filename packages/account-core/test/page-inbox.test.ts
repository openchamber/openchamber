import { describe, expect, test } from 'bun:test';

import {
  accountRelayOrigin,
  answerReceivedPage,
  encodeHead,
  encodePageContext,
  fetchPageInbox,
  generateEcdhPair,
  generateEcdsaPair,
  headDigest,
  keyCommit,
  newIncarnation,
  newPageKey,
  newPageShareId,
  openPageAnswer,
  pageContextDigest,
  pageManifestMessage,
  PageMalformedError,
  PageRefusedError,
  fetchPageShare,
  randomBytes,
  receivePage,
  sealPageDocument,
  signHead,
  softwareDeviceKeys,
  toBase64Url,
  verifyContact,
  verifyPageAnswer,
  wrapPageKey,
  type DeviceKeys,
  type PageContext,
  type PageIdentity,
  type SignedHead,
} from '../src/index.ts';

const RELAY = 'https://relay.test';

const newDevice = async () => softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));
const newDeviceId = () => `dev_${toBase64Url(randomBytes(20)).replace(/[-_]/g, 'a').slice(0, 26)}`;

type Account = { accountId: string; incarnation: string; root: string; heads: SignedHead[]; devices: { id: string; keys: DeviceKeys }[] };

const newAccount = async (): Promise<Account> => {
  const accountId = `acc_${toBase64Url(randomBytes(8)).replace(/[-_]/g, 'b')}`;
  const incarnation = newIncarnation();
  const recovery = await newDevice();
  const device = { id: newDeviceId(), keys: await newDevice() };
  const bytes = encodeHead({
    v: 1, keyspace: `acct:${accountId}`, incarnation, seq: 1, prev: null, generation: 1,
    keyCommit: toBase64Url(await keyCommit(randomBytes(32), `acct:${accountId}`, incarnation, 1)), keyringDigest: 'A'.repeat(43),
    devices: [{ id: device.id, kind: 'server', encPub: toBase64Url(device.keys.encPublicKey), signPub: toBase64Url(device.keys.signPublicKey), addedSeq: 1, revokedSeq: null }],
    recovery: { encPub: toBase64Url(recovery.encPublicKey), signPub: toBase64Url(recovery.signPublicKey), sinceSeq: 1 },
    signer: { type: 'device', id: device.id }, at: 1,
  });
  const heads = [{ bytes, signature: await signHead(bytes, device.keys) }];
  return { accountId, incarnation, root: await headDigest(bytes), heads, devices: [device] };
};

const identityOf = (account: Account): PageIdentity => {
  const device = account.devices[0];
  if (!device) throw new Error('no device');
  return { credential: { accountId: account.accountId, apiUrl: 'https://api.test', token: `token-${account.accountId}`, deviceId: device.id }, deviceId: device.id, incarnation: account.incarnation, root: account.root, keys: device.keys };
};

const sendPage = async (sender: Account, recipient: Account, addressedTo: Account = recipient) => {
  const contact = await verifyContact(recipient.accountId, recipient.heads, null);
  const senderDevice = sender.devices[0];
  if (!senderDevice) throw new Error('no device');
  const context: PageContext = {
    v: 1, shareId: newPageShareId(), kind: 'message', wantsAnswer: true, deadline: 1_900_000_000_000,
    from: { accountId: sender.accountId, root: sender.root, deviceId: senderDevice.id, name: 'Bohdan' },
    to: { accountId: addressedTo.accountId, root: addressedTo.root, headDigest: contact.head.digest },
  };
  const contextBytes = encodePageContext(context);
  const ctx = await pageContextDigest(contextBytes);
  const pageKey = newPageKey();
  const document = await sealPageDocument(pageKey, ctx, { v: 1, title: 'Hi', html: '<p>Hi</p>' });
  const wraps: Record<string, string> = {};
  for (const device of contact.devices) {
    wraps[device.id] = toBase64Url(await wrapPageKey({ pageKey, context, ctx, incarnation: recipient.incarnation, deviceId: device.id, encPub: Buffer.from(device.encPub, 'base64url') }));
  }
  const manifest = await pageManifestMessage(ctx, document);
  return {
    context, ctx, pageKey, manifest,
    wire: {
      document: toBase64Url(document), wraps,
      manifest: { context: toBase64Url(contextBytes), digest: toBase64Url(ctx), signature: toBase64Url(await senderDevice.keys.sign(manifest)), deviceId: senderDevice.id },
      kind: 'message', wantsAnswer: true, expiresAt: context.deadline, status: 'open', fromAccountId: sender.accountId,
    },
  };
};

const fakeRelay = (shares: Map<string, Awaited<ReturnType<typeof sendPage>>['wire']>, recipient: Account) => {
  const answers = new Map<string, { answer: string; signature: string; deviceId: string }>();
  const calls: string[] = [];
  const fetchImpl = async (input: string | URL, init: RequestInit) => {
    const url = new URL(String(input));
    calls.push(`${init.method ?? 'GET'} ${url.pathname}`);
    expect(init.redirect).toBe('error');
    expect(new Headers(init.headers).get('authorization')).toBe(`Bearer token-${recipient.accountId}`);
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    if (url.pathname === '/a/inbox') {
      return json({ shares: [...shares].map(([shareId, share]) => ({ shareId, fromAccountId: share.fromAccountId, kind: share.kind, wantsAnswer: true, expiresAt: share.expiresAt, createdAt: 1, status: 'open' })) });
    }
    const [, , shareId, action] = url.pathname.split('/');
    const share = shares.get(shareId ?? '');
    if (!share) return json({ error: 'not_found' }, 404);
    if (action === 'answer') {
      if (answers.has(shareId ?? '')) return json({ error: 'answered', status: 'answered' }, 409);
      answers.set(shareId ?? '', JSON.parse(String(init.body)));
      return json({ ok: true, status: 'answered' });
    }
    const wrap = share.wraps[recipient.devices[0]?.id ?? ''];
    return wrap ? json({ ...share, wrap, wraps: undefined }) : json({ error: 'not_found' }, 404);
  };
  return { fetchImpl, answers, calls };
};

describe('received pages on any platform', () => {
  test('lists, opens and answers a page, and the sender verifies the signed answer', async () => {
    const sender = await newAccount();
    const recipient = await newAccount();
    const sent = await sendPage(sender, recipient);
    const relayFake = fakeRelay(new Map([[sent.context.shareId, sent.wire]]), recipient);
    const identity = identityOf(recipient);
    const relay = { base: RELAY, token: identity.credential.token, fetch: relayFake.fetchImpl };

    const [entry] = await fetchPageInbox(relay);
    if (!entry) throw new Error('no entry');
    const received = await receivePage({ relay, identity, shareId: entry.shareId, fromAccountId: entry.fromAccountId, checkSender: async (accountId) => ({ contact: await verifyContact(accountId, sender.heads, null) }) });
    if (received.gone) throw new Error('gone');
    expect(received.opened.document).toEqual({ v: 1, title: 'Hi', html: '<p>Hi</p>' });
    expect(received.opened.context.from.name).toBe('Bohdan');

    expect(await answerReceivedPage(relay, identity, entry.shareId, received.opened, { data: { reply: 'Yes' }, summary: 'Yes', submittedAt: 5 })).toEqual({ ok: true });
    expect(await answerReceivedPage(relay, identity, entry.shareId, received.opened, { data: null, summary: 'Again', submittedAt: 6 })).toEqual({ ok: false, status: 'answered' });
    const stored = relayFake.answers.get(entry.shareId);
    if (!stored) throw new Error('no answer');
    const blob = Buffer.from(stored.answer, 'base64url');
    await verifyPageAnswer(recipient.devices[0]?.keys.signPublicKey ?? new Uint8Array(), sent.manifest, stored.deviceId, blob, Buffer.from(stored.signature, 'base64url'));
    expect((await openPageAnswer(sent.pageKey, sent.ctx, stored.deviceId, blob)).data).toEqual({ reply: 'Yes' });
    expect(relayFake.calls).toEqual(['GET /a/inbox', `GET /a/${entry.shareId}`, `POST /a/${entry.shareId}/answer`, `POST /a/${entry.shareId}/answer`]);
  });

  test('refuses a page addressed to another account, and reports a missing one as gone', async () => {
    const sender = await newAccount();
    const recipient = await newAccount();
    const other = await newAccount();
    const sent = await sendPage(sender, recipient, other);
    const relayFake = fakeRelay(new Map([[sent.context.shareId, sent.wire]]), recipient);
    const identity = identityOf(recipient);
    const relay = { base: RELAY, token: identity.credential.token, fetch: relayFake.fetchImpl };
    const checkSender = async (accountId: string) => ({ contact: await verifyContact(accountId, sender.heads, null) });
    await expect(receivePage({ relay, identity, shareId: sent.context.shareId, fromAccountId: sender.accountId, checkSender })).rejects.toBeInstanceOf(PageRefusedError);
    expect(await receivePage({ relay, identity, shareId: newPageShareId(), fromAccountId: sender.accountId, checkSender })).toEqual({ gone: 'missing' });
  });

  test('a page whose fields do not decode is malformed, while a failed request is not', async () => {
    const share = { document: 'A', wrap: 'AAAA', manifest: { context: 'AAAA', digest: 'AAAA', signature: 'AAAA', deviceId: 'dev_x' }, kind: 'page', wantsAnswer: true, expiresAt: 1, status: 'open', fromAccountId: 'acc_x' };
    const answering = (body: unknown, status = 200) => ({ base: RELAY, token: 't', fetch: (async () => new Response(JSON.stringify(body), { status })) as typeof fetch });
    await expect(fetchPageShare(answering(share), 'share')).rejects.toBeInstanceOf(PageMalformedError);
    await expect(fetchPageShare(answering({ document: 1 }), 'share')).rejects.toBeInstanceOf(PageMalformedError);
    const failed = await fetchPageShare(answering({ error: 'busy' }, 503), 'share').catch((error: Error) => error);
    expect(failed).not.toBeInstanceOf(PageMalformedError);
  });

  test('a stopped request never reaches the network', async () => {
    let fetched = 0;
    const relay = { base: RELAY, token: 't', fetch: async () => { fetched += 1; return new Response('{}'); }, beforeRequest: () => { throw new Error('enterprise'); } };
    await expect(fetchPageInbox(relay)).rejects.toThrow('enterprise');
    expect(fetched).toBe(0);
  });

  test('the account relay is tied to the account API and is https only', () => {
    expect(accountRelayOrigin('https://api.openchamber.dev')).toBe('https://relay.openchamber.dev');
    expect(accountRelayOrigin('https://api.example.test/')).toBeNull();
    expect(accountRelayOrigin('https://api.example.test/', 'https://relay.example.test')).toBe('https://relay.example.test');
    expect(accountRelayOrigin('http://localhost:8787')).toBeNull();
    expect(accountRelayOrigin('https://api.openchamber.dev', 'http://relay.test')).toBeNull();
    expect(accountRelayOrigin('https://api.openchamber.dev', 'https://own.test/x')).toBe('https://own.test');
  });

  test('runs without URL.parse and AbortSignal.timeout, which the iOS 15 WebView lacks', async () => {
    const urlParse = Object.getOwnPropertyDescriptor(URL, 'parse');
    const timeout = Object.getOwnPropertyDescriptor(AbortSignal, 'timeout');
    Reflect.deleteProperty(URL, 'parse');
    Reflect.deleteProperty(AbortSignal, 'timeout');
    try {
      expect(accountRelayOrigin('https://api.openchamber.dev')).toBe('https://relay.openchamber.dev');
      expect(accountRelayOrigin('not a url')).toBeNull();
      let signal: AbortSignal | null | undefined;
      const relay = { base: RELAY, token: 't', fetch: async (_input: string | URL, init: RequestInit) => { signal = init.signal; return new Response(JSON.stringify({ shares: [] })); } };
      expect(await fetchPageInbox(relay)).toEqual([]);
      expect(signal).toBeInstanceOf(AbortSignal);
    } finally {
      if (urlParse) Object.defineProperty(URL, 'parse', urlParse);
      if (timeout) Object.defineProperty(AbortSignal, 'timeout', timeout);
    }
  });
});
