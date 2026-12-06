import { beforeEach, describe, expect, test } from 'bun:test';
import {
  encodeHead,
  encodePageContext,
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
  randomBytes,
  safetyCode,
  sealPageDocument,
  signHead,
  softwareDeviceKeys,
  toBase64Url,
  verifyContact,
  wrapPageKey,
  type DeviceKeys,
  type PageContext,
  type PageIdentity,
  type SignedHead,
} from '@openchamber/account-core';

import type { JsonValue } from '@/lib/opencode/model';
import { SharePageRequestError } from '@/lib/share-pages/api';

import { invalidatePhoneAccountPages, markPhoneAccountLeaving } from './phonePageGenerations';
import { createPhonePages } from './phonePages';

const API = 'https://api.test';
const RELAY = 'https://relay.test';

type Account = { accountId: string; incarnation: string; root: string; heads: SignedHead[]; device: { id: string; keys: DeviceKeys } };

const newAccount = async (accountId = `acc_${toBase64Url(randomBytes(8)).replace(/[-_]/g, 'b')}`): Promise<Account> => {
  const incarnation = newIncarnation();
  const recovery = await softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));
  const device = { id: `dev_${toBase64Url(randomBytes(20)).replace(/[-_]/g, 'a').slice(0, 26)}`, keys: await softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false)) };
  const bytes = encodeHead({
    v: 1, keyspace: `acct:${accountId}`, incarnation, seq: 1, prev: null, generation: 1,
    keyCommit: toBase64Url(await keyCommit(randomBytes(32), `acct:${accountId}`, incarnation, 1)), keyringDigest: 'A'.repeat(43),
    devices: [{ id: device.id, kind: 'mobile', encPub: toBase64Url(device.keys.encPublicKey), signPub: toBase64Url(device.keys.signPublicKey), addedSeq: 1, revokedSeq: null }],
    recovery: { encPub: toBase64Url(recovery.encPublicKey), signPub: toBase64Url(recovery.signPublicKey), sinceSeq: 1 },
    signer: { type: 'device', id: device.id }, at: 1,
  });
  return { accountId, incarnation, root: await headDigest(bytes), heads: [{ bytes, signature: await signHead(bytes, device.keys) }], device };
};

const identityOf = (account: Account): PageIdentity => ({
  credential: { accountId: account.accountId, apiUrl: API, token: `token-${account.accountId}`, deviceId: account.device.id },
  deviceId: account.device.id, incarnation: account.incarnation, root: account.root, keys: account.device.keys,
});

type PageDocument = { title: string; html: string; source: { format: 'message'; text: string; summary: null } };

type Wire = { document: string; wrap: string; manifest: { context: string; digest: string; signature: string; deviceId: string }; kind: string; wantsAnswer: boolean; expiresAt: number; status: string; fromAccountId: string };

const sendPage = async (sender: Account, recipient: Account, document: PageDocument) => {
  const contact = await verifyContact(recipient.accountId, recipient.heads, null);
  const context: PageContext = {
    v: 1, shareId: newPageShareId(), kind: 'message', wantsAnswer: true, deadline: Date.now() + 86_400_000,
    from: { accountId: sender.accountId, root: sender.root, deviceId: sender.device.id, name: 'Bohdan' },
    to: { accountId: recipient.accountId, root: recipient.root, headDigest: contact.head.digest },
  };
  const contextBytes = encodePageContext(context);
  const ctx = await pageContextDigest(contextBytes);
  const pageKey = newPageKey();
  const blob = await sealPageDocument(pageKey, ctx, { v: 1, ...document });
  const wrap = await wrapPageKey({ pageKey, context, ctx, incarnation: recipient.incarnation, deviceId: recipient.device.id, encPub: recipient.device.keys.encPublicKey });
  const manifest = await pageManifestMessage(ctx, blob);
  const wire: Wire = {
    document: toBase64Url(blob), wrap: toBase64Url(wrap),
    manifest: { context: toBase64Url(contextBytes), digest: toBase64Url(ctx), signature: toBase64Url(await sender.device.keys.sign(manifest)), deviceId: sender.device.id },
    kind: 'message', wantsAnswer: true, expiresAt: context.deadline, status: 'open', fromAccountId: sender.accountId,
  };
  return { shareId: context.shareId, ctx, pageKey, wire };
};

const json = (body: JsonValue, status = 200) => new Response(JSON.stringify(body), { status });

const setup = async () => {
  const sender = await newAccount();
  const recipient = await newAccount();
  const shares = new Map<string, Wire>();
  const answers = new Map<string, { answer: string; signature: string; deviceId: string }>();
  const people = new Map<string, SignedHead[]>([[sender.accountId, sender.heads]]);
  const calls: string[] = [];
  const failures = new Map<string, number>();
  const hooks: { onShare: (shareId: string) => void; onHeads: () => Promise<void> } = { onShare: () => undefined, onHeads: async () => undefined };
  const fetchImpl: typeof fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? 'GET'} ${url.origin}${url.pathname}`);
    const failure = failures.get(url.pathname);
    if (failure) return json({ error: 'refused' }, failure);
    if (url.origin === API) {
      await hooks.onHeads();
      const heads = people.get(url.pathname.split('/')[3] ?? '');
      return heads ? json({ incarnation: 'x', heads: heads.map((head) => ({ bytes: toBase64Url(head.bytes), signature: toBase64Url(head.signature) })) }) : json({ error: 'not_found' }, 404);
    }
    if (url.pathname === '/a/inbox') {
      return json({ shares: [...shares].map(([shareId, share]) => ({ shareId, fromAccountId: share.fromAccountId, kind: share.kind, wantsAnswer: true, expiresAt: share.expiresAt, createdAt: 1, status: answers.has(shareId) ? 'answered' : 'open' })) });
    }
    const [, , shareId, action] = url.pathname.split('/');
    const share = shares.get(shareId ?? '');
    if (!share) return json({ error: 'not_found' }, 404);
    hooks.onShare(shareId ?? '');
    if (action === 'answer') {
      if (answers.has(shareId ?? '')) return json({ error: 'answered', status: 'answered' }, 409);
      answers.set(shareId ?? '', JSON.parse(String(init?.body)));
      return json({ ok: true, status: 'answered' });
    }
    return json(share);
  }, fetch);
  const secrets = new Map<string, string>();
  const documents = new Map<string, Uint8Array>();
  const gate = { allowed: true, blocked: false };
  const pages = createPhonePages({
    gate: { approve: async () => (gate.allowed ? () => !gate.blocked : null) },
    credentials: async () => [identityOf(recipient).credential],
    identity: async (accountId) => (accountId === recipient.accountId ? identityOf(recipient) : null),
    relayOf: () => RELAY,
    fetch: fetchImpl,
    secrets: {
      read: async (alias) => secrets.get(alias) ?? null,
      write: async (alias, data) => { secrets.set(alias, data); },
      remove: async (alias) => { secrets.delete(alias); },
    },
    documents: {
      get: async (key) => documents.get(key) ?? null,
      put: async (key, bytes) => { documents.set(key, bytes); },
      remove: async (key) => { documents.delete(key); },
    },
  });
  const send = async (from: Account, document: PageDocument = { title: 'Lunch', html: '<p>Pizza?</p>', source: { format: 'message', text: 'Pizza?', summary: null } }) => {
    const sent = await sendPage(from, recipient, document);
    shares.set(sent.shareId, sent.wire);
    return sent;
  };
  return { sender, recipient, pages, send, people, answers, calls, secrets, documents, gate, failures, hooks, shares };
};

let world: Awaited<ReturnType<typeof setup>>;

beforeEach(async () => {
  world = await setup();
});

describe('pages to the phone\'s own account', () => {
  test('opens a new page once, keeps its document sealed, and pins nobody on receipt', async () => {
    const { pages, send, sender, calls, secrets, documents } = world;
    const sent = await send(sender);
    await pages.sync();
    await pages.sync();
    expect(calls.filter((call) => call === `GET ${RELAY}/a/${sent.shareId}`)).toHaveLength(1);
    const [item] = await pages.list();
    expect(item).toMatchObject({ shareId: sent.shareId, title: 'Lunch', via: 'account', opened: true, sender: { label: 'Bohdan', contact: 'unconfirmed', safetyCode: await safetyCode(sender.root), accountId: sender.accountId, root: sender.root } });
    const page = await pages.get(item?.receivedId ?? '');
    expect(page.source).toEqual({ format: 'message', text: 'Pizza?', summary: null });
    expect(await pages.html(item?.receivedId ?? '')).toBe('<p>Pizza?</p>');
    expect(new TextDecoder().decode([...documents.values()][0])).not.toContain('Pizza');
    const [stored] = [...secrets.values()];
    expect(JSON.parse(stored ?? '{}').pins).toEqual({});
  });

  test('answers through the relay with a reply the sender can open, once', async () => {
    const { pages, send, sender, answers } = world;
    const sent = await send(sender);
    await pages.sync();
    const [item] = await pages.list();
    const id = item?.receivedId ?? '';
    const answered = await pages.answer(id, { data: { reply: 'Sushi' }, summary: 'Sushi' });
    expect(answered).toMatchObject({ status: 'answered', answer: { summary: 'Sushi', data: { reply: 'Sushi' } } });
    const stored = answers.get(sent.shareId);
    if (!stored) throw new Error('no answer');
    expect((await openPageAnswer(sent.pageKey, sent.ctx, stored.deviceId, Buffer.from(stored.answer, 'base64url'))).data).toEqual({ reply: 'Sushi' });
    const again = await pages.answer(id, { data: { reply: 'Pizza' }, summary: 'Pizza' }).catch((error: Error) => error);
    expect(again instanceof SharePageRequestError && again.status === 409).toBe(true);
  });

  test('pins the sender only on compare, trusts later pages by that pin, and warns when their keys change', async () => {
    const { pages, send, sender, people, secrets } = world;
    await send(sender);
    await pages.sync();
    const [first] = await pages.list();
    const id = first?.receivedId ?? '';
    const wrong = await pages.compare(id, { accountId: sender.accountId, root: 'other' }).catch((error: Error) => error);
    expect(wrong instanceof SharePageRequestError && wrong.code === 'safety_code_changed').toBe(true);
    expect(JSON.parse([...secrets.values()][0] ?? '{}').pins).toEqual({});
    expect((await pages.compare(id, { accountId: sender.accountId, root: sender.root })).sender?.contact).toBe('confirmed');

    await send(sender);
    await pages.sync();
    expect((await pages.list()).map((page) => page.sender?.contact)).toEqual(['confirmed', 'confirmed']);

    const reset = await newAccount(sender.accountId);
    people.set(sender.accountId, reset.heads);
    await send(reset);
    await pages.sync();
    const changed = (await pages.list()).find((page) => page.sender?.root === reset.root);
    expect(changed?.sender).toMatchObject({ contact: 'keys-changed', previousSafetyCode: await safetyCode(sender.root), safetyCode: await safetyCode(reset.root) });
  });

  test('sign-out removes that account\'s pages, pins and seen record', async () => {
    const { pages, send, sender, recipient, secrets, documents } = world;
    await send(sender);
    await pages.sync();
    await pages.compare((await pages.list())[0]?.receivedId ?? '', { accountId: sender.accountId, root: sender.root });
    await pages.forget(recipient.accountId, recipient.device.id);
    expect(secrets.size).toBe(0);
    expect(documents.size).toBe(0);
    expect(await pages.list()).toEqual([]);
  });

  test('in enterprise mode nothing is fetched', async () => {
    const { pages, send, sender, calls, gate } = world;
    await send(sender);
    gate.blocked = true;
    await pages.sync();
    gate.blocked = false;
    gate.allowed = false;
    await pages.sync();
    expect(calls).toEqual([]);
    expect(await pages.list()).toEqual([]);
  });

  test('a sender whose storage is gone is skipped for good, while the other pages still import', async () => {
    const { pages, send, sender, people, calls } = world;
    const gone = await newAccount();
    await send(gone);
    await send(sender);
    people.delete(gone.accountId);
    await pages.sync();
    expect((await pages.list()).map((page) => page.sender?.accountId)).toEqual([sender.accountId]);
    const before = calls.length;
    await pages.sync();
    expect(calls.slice(before).filter((call) => call.includes(gone.accountId))).toEqual([]);
  });

  test('a rate limit stops the round; what was imported stays, and the rest comes on the next round', async () => {
    const { pages, send, sender, failures } = world;
    const first = await send(sender);
    const second = await send(sender);
    let shares = 0;
    world.hooks.onShare = (shareId) => {
      shares += 1;
      if (shares === 1) failures.set(`/a/${shareId === first.shareId ? second.shareId : first.shareId}`, 429);
    };
    await pages.sync();
    expect(await pages.list()).toHaveLength(1);
    failures.clear();
    await pages.sync();
    expect((await pages.list()).map((page) => page.shareId).sort()).toEqual([first.shareId, second.shareId].sort());
  });

  test('comparing a page from before their keys changed does not move the pin', async () => {
    const { pages, send, sender, people, secrets } = world;
    await send(sender);
    await pages.sync();
    const [old] = await pages.list();
    const reset = await newAccount(sender.accountId);
    people.set(sender.accountId, reset.heads);
    const refusal = await pages.compare(old?.receivedId ?? '', { accountId: sender.accountId, root: sender.root }).catch((error: Error) => error);
    expect(refusal instanceof SharePageRequestError && refusal.code === 'keys_changed_since_page').toBe(true);
    expect(JSON.parse([...secrets.values()][0] ?? '{}').pins).toEqual({});
  });

  test('a sync caught by sign-out writes nothing back', async () => {
    const { pages, send, sender, recipient, secrets, documents } = world;
    await send(sender);
    const syncing = pages.sync();
    invalidatePhoneAccountPages(recipient.accountId);
    await pages.forget(recipient.accountId, recipient.device.id);
    await syncing;
    expect(secrets.size).toBe(0);
    expect(documents.size).toBe(0);
  });

  test('a page whose fields do not decode is refused once, and the rest still import', async () => {
    const { pages, send, sender, calls } = world;
    const broken = await send(sender);
    const good = await send(sender);
    world.shares.set(broken.shareId, { ...broken.wire, document: 'A' });
    await pages.sync();
    expect((await pages.list()).map((page) => page.shareId)).toEqual([good.shareId]);
    const before = calls.length;
    await pages.sync();
    expect(calls.slice(before).filter((call) => call.endsWith(`/a/${broken.shareId}`))).toEqual([]);
  });

  test('an account that is signing out takes no new round, answer or compare until sign-out ends', async () => {
    const { pages, send, sender, recipient, calls } = world;
    await send(sender);
    await pages.sync();
    const [page] = await pages.list();
    const left = markPhoneAccountLeaving(recipient.accountId);
    const before = calls.length;
    await pages.sync();
    expect(calls.slice(before)).toEqual([]);
    expect(await pages.list()).toEqual([]);
    const refused = await pages.answer(page?.receivedId ?? '', { data: { reply: 'x' }, summary: 'x' }).catch((error: Error) => error);
    expect(refused instanceof SharePageRequestError && refused.status === 404).toBe(true);
    left();
    expect(await pages.list()).toHaveLength(1);
  });

  test('a comparison that started before another moved the pin is refused, never restoring the older root', async () => {
    const { pages, send, sender, people, secrets } = world;
    await send(sender);
    await pages.sync();
    const older = (await pages.list())[0]?.receivedId ?? '';
    const reset = await newAccount(sender.accountId);
    people.set(sender.accountId, reset.heads);
    await send(reset);
    await pages.sync();
    const newer = (await pages.list()).find((page) => page.sender?.root === reset.root)?.receivedId ?? '';
    people.set(sender.accountId, sender.heads);
    let raced = false;
    world.hooks.onHeads = async () => {
      if (raced) return;
      raced = true;
      people.set(sender.accountId, reset.heads);
      await pages.compare(newer, { accountId: sender.accountId, root: reset.root });
      people.set(sender.accountId, sender.heads);
    };
    const refusal = await pages.compare(older, { accountId: sender.accountId, root: sender.root }).catch((error: Error) => error);
    expect(refusal instanceof SharePageRequestError && refusal.code === 'safety_code_changed').toBe(true);
    expect(JSON.parse([...secrets.values()][0] ?? '{}').pins[sender.accountId].root).toBe(reset.root);
  });
});

