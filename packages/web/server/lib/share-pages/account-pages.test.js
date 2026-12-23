import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AccountCoreError,
  encodeHead,
  generateEcdhPair,
  generateEcdsaPair,
  headDigest,
  keyCommit,
  encodePageContext,
  newIncarnation,
  newPageKey,
  pageContextDigest,
  pageManifestMessage,
  sealPageDocument,
  wrapPageKey,
  randomBytes,
  signHead,
  softwareDeviceKeys,
  toBase64Url,
} from '@openchamber/account-core';

import { AccountPagesError, createAccountPagesClient } from './account-client.js';
import { createAccountInbox } from './account-inbox.js';
import { createAccountSender } from './account-send.js';
import { createContactStore } from './contacts.js';
import { createReceivedPagesRuntime } from './received-runtime.js';
import { createReceivedPageStore, receivedPageId } from './received-store.js';
import { resolveAccountRelayUrl } from '../openchamber-account/endpoint.js';
import { createRenderPageAction } from '../openchamber-control/render-page.js';
import { createSharePagesRuntime } from './runtime.js';
import { parseShareRequest } from './share-input.js';
import { createSharePageStore } from './store.js';

const BASE = 'https://relay.test';
const directories = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});
const tempDir = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-account-pages-'));
  directories.push(directory);
  return directory;
};

const newDevice = async () => softwareDeviceKeys(await generateEcdhPair(false), await generateEcdsaPair(false));
const newDeviceId = () => `dev_${toBase64Url(randomBytes(20)).replace(/[-_]/g, 'a').slice(0, 26)}`;

const buildChain = async (accountId, devices) => {
  const incarnation = newIncarnation();
  const recovery = await newDevice();
  const commit = toBase64Url(await keyCommit(randomBytes(32), `acct:${accountId}`, incarnation, 1));
  const heads = [];
  let prev = null;
  for (let count = 1; count <= devices.length; count++) {
    const head = {
      v: 1, keyspace: `acct:${accountId}`, incarnation, seq: count, prev, generation: 1, keyCommit: commit, keyringDigest: 'A'.repeat(43),
      devices: devices.slice(0, count).map((device, index) => ({
        id: device.id, kind: 'server', encPub: toBase64Url(device.keys.encPublicKey), signPub: toBase64Url(device.keys.signPublicKey), addedSeq: index + 1, revokedSeq: null,
      })),
      recovery: { encPub: toBase64Url(recovery.encPublicKey), signPub: toBase64Url(recovery.signPublicKey), sinceSeq: 1 },
      signer: { type: 'device', id: devices[0].id }, at: count,
    };
    const bytes = encodeHead(head);
    heads.push({ bytes, signature: await signHead(bytes, devices[0].keys) });
    prev = await headDigest(bytes);
  }
  return { incarnation, heads, root: await headDigest(heads[0].bytes) };
};

const newAccount = async (deviceCount, name) => {
  const accountId = `acc_${toBase64Url(randomBytes(8)).replace(/[-_]/g, 'b')}`;
  const devices = [];
  for (let index = 0; index < deviceCount; index++) devices.push({ id: newDeviceId(), keys: await newDevice() });
  return { accountId, name, devices, ...(await buildChain(accountId, devices)) };
};

const keysFor = (account, deviceIndex = 0) => {
  const device = account.devices[deviceIndex];
  return {
    status: () => [{ accountId: account.accountId, keys: 'ready' }],
    pageIdentity: async () => ({
      credential: { accountId: account.accountId, apiUrl: 'https://api.test', token: `token-${device.id}`, deviceId: device.id },
      deviceId: device.id, incarnation: account.incarnation, root: account.root, keys: device.keys,
    }),
    onChannel: () => () => {},
  };
};

const failure = (status, error) => Object.assign(new Error(`The service answered ${status}`), { status, code: error ?? null });

const createService = () => {
  const people = new Map();
  const accounts = new Map();
  const shares = new Map();
  const calls = [];
  const failNext = [];
  const deferred = new Map();
  const land = () => {
    for (const [shareId, share] of deferred) shares.set(shareId, share);
    deferred.clear();
  };
  const take = (name) => {
    calls.push(name);
    const index = failNext.findIndex((entry) => entry.name === name);
    if (index >= 0) {
      const [entry] = failNext.splice(index, 1);
      if (entry.before) throw failure(entry.status, entry.error);
      return entry;
    }
    return null;
  };
  const stateOf = (share) => ({ shareId: share.shareId, status: share.status, opens: share.opens ?? [], answeredAt: share.answeredAt, answer: share.answer });
  const client = {
    relayOf: () => BASE,
    deliveryAvailable: vi.fn(async () => true),
    lookup: vi.fn(async (_credential, email) => {
      take('lookup');
      const account = people.get(email);
      return account ? { accountId: account.accountId, name: account.name, incarnation: account.incarnation, heads: account.heads } : null;
    }),
    heads: vi.fn(async (_credential, accountId) => {
      take('heads');
      const account = accounts.get(accountId);
      if (!account) throw failure(404, 'not_found');
      return { incarnation: account.incarnation, heads: account.heads };
    }),
    send: vi.fn(async (credential, upload) => {
      const after = take('send');
      if (shares.has(upload.shareId)) return { shareId: upload.shareId, expiresAt: upload.expiresAt };
      (after?.defer ? deferred : shares).set(upload.shareId, {
        ...upload, wraps: new Map(Object.entries(upload.wraps).map(([id, wrap]) => [id, Buffer.from(wrap, 'base64url')])),
        fromAccountId: credential.accountId, status: 'open', answer: null, answeredAt: null, visibleTo: [upload.recipientAccountId], wrapFor: {},
      });
      if (after) throw failure(after.status, after.error);
      return { shareId: upload.shareId, expiresAt: upload.expiresAt };
    }),
    inbox: vi.fn(async (credential) => {
      take('inbox');
      return [...shares.values()].filter((share) => share.visibleTo.includes(credential.accountId)).map((share) => ({
        shareId: share.shareId, fromAccountId: share.fromAccountId, kind: share.kind, wantsAnswer: share.wantsAnswer,
        expiresAt: share.expiresAt, createdAt: 1, status: share.status,
      }));
    }),
    share: vi.fn(async (credential, shareId) => {
      take('share');
      const share = shares.get(shareId);
      const wrap = share?.wraps.get(share.wrapFor[credential.deviceId] ?? credential.deviceId);
      if (!share || !wrap) return { gone: 'missing' };
      return {
        document: share.document, wrap, manifest: share.manifest, kind: share.kind, wantsAnswer: share.wantsAnswer,
        expiresAt: share.expiresAt, status: share.status, fromAccountId: share.fromAccountId,
      };
    }),
    answer: vi.fn(async (_credential, shareId, signed) => {
      take('answer');
      const share = shares.get(shareId);
      if (share.status !== 'open') return { ok: false, status: share.status };
      Object.assign(share, { answer: signed, status: 'answered', answeredAt: 3000 });
      return { ok: true };
    }),
    states: vi.fn(async (_credential, ids) => {
      take('states');
      return ids.map((shareId) => {
        const share = shares.get(shareId);
        return share ? stateOf(share) : { shareId, status: 'missing', opens: null, answeredAt: null, answer: null };
      });
    }),
    close: vi.fn(async (_credential, shareId) => {
      take('close');
      const share = shares.get(shareId);
      if (!share) throw failure(404, 'not_found');
      const deleted = { ...stateOf(share), status: share.status === 'open' ? 'cancelled' : share.status };
      Object.assign(share, { status: deleted.status, answer: null, closed: true });
      return deleted;
    }),
    closeIfUnanswered: vi.fn(async (_credential, shareId) => {
      take('closeIfUnanswered');
      const share = shares.get(shareId);
      if (!share) throw failure(404, 'not_found');
      if (share.status === 'answered') return { closed: null, answered: stateOf(share) };
      share.status = 'cancelled';
      return { closed: stateOf(share), answered: null };
    }),
  };
  const publish = (account, email) => {
    accounts.set(account.accountId, account);
    if (email) people.set(email, account);
  };
  return { client, shares, calls, people, accounts, publish, failNext, land };
};

const createSender = async ({ service, account, enterprise = { on: false } }) => {
  const dataDir = await tempDir();
  const postSynthetic = vi.fn(async () => {});
  const clock = { now: new Date(2026, 10, 13, 17, 0).getTime() };
  const store = createSharePageStore({ fsPromises: fs, path, dataDir });
  const contacts = createContactStore({ fsPromises: fs, path, dataDir });
  const linkRelay = {
    create: vi.fn(async (base, _blob, meta) => ({ id: 'link00000000000000000', url: `${base}/p/link00000000000000000`, expiresAt: meta.expiresAt })),
    states: vi.fn(async () => []),
    close: vi.fn(async () => null),
  };
  const runtime = createSharePagesRuntime({
    crypto,
    store,
    relay: linkRelay,
    accounts: createAccountSender({
      keys: () => keysFor(account),
      client: service.client,
      contacts,
      sealed: store,
      ownName: () => 'Bohdan T',
      isEnterpriseMode: () => enterprise.on,
      now: () => clock.now,
      logger: { warn: () => {} },
    }),
    postSynthetic,
    isAvailable: () => true,
    isRelayBaseAllowed: () => true,
    resolveRelayBase: async () => 'https://links.test',
    now: () => clock.now,
    sleep: async () => {},
    setIntervalImpl: () => ({ unref() {} }),
    clearIntervalImpl: () => {},
    logger: { warn: () => {} },
  });
  let calls = 0;
  const send = async (share, html = '<p>Page</p>') => {
    calls += 1;
    const callId = `call_${calls}`;
    await runtime.createGroup({ sessionId: 'ses_1', callId, title: 'Question', share: parseShareRequest(share) });
    if (html !== null) await runtime.uploadDocument('ses_1', callId, { html, source: { format: 'html', text: html } });
    return callId;
  };
  const view = (callId) => runtime.getGroup('ses_1', callId);
  const useLink = (callId) => runtime.chooseContact('ses_1', callId, 'r1', { action: 'use-link' });
  return { runtime, postSynthetic, send, view, useLink, clock, contacts, dataDir, own: account.accountId, linkRelay };
};

const keysForMany = (accounts, ready) => ({
  status: () => accounts.filter((account) => ready.has(account.accountId)).map((account) => ({ accountId: account.accountId, keys: 'ready' })),
  pageIdentity: async (accountId) => (ready.has(accountId) ? keysFor(accounts.find((account) => account.accountId === accountId)).pageIdentity() : null),
  onChannel: () => () => {},
});

const createRecipient = async ({ service, account, deviceIndex = 0, enterprise = { on: false }, dataDir, keys }) => {
  const directory = dataDir ?? await tempDir();
  const store = createReceivedPageStore({ fsPromises: fs, path, dataDir: directory });
  const contacts = createContactStore({ fsPromises: fs, path, dataDir: directory });
  const inbox = createAccountInbox({
    crypto,
    client: service.client,
    contacts,
    store,
    files: { fsPromises: fs, path, dataDir: directory },
    isEnterpriseMode: () => enterprise.on,
    now: () => new Date(2026, 10, 13, 18, 0).getTime(),
    logger: { warn: () => {} },
    setIntervalImpl: () => ({ unref() {} }),
    clearIntervalImpl: () => {},
  });
  inbox.attach(keys ?? keysFor(account, deviceIndex));
  const received = createReceivedPagesRuntime({
    crypto,
    store,
    relay: {},
    isAvailable: () => true,
    isEnterpriseMode: () => enterprise.on,
    allowedBases: async () => [BASE],
    inbox,
    now: () => new Date(2026, 10, 13, 18, 0).getTime(),
    logger: { warn: () => {} },
  });
  const sync = async () => {
    await inbox.sync(account.accountId);
    return (await received.list()).pages;
  };
  return { inbox, received, sync, contacts, dataDir: directory };
};

const setup = async ({ recipientDevices = 1 } = {}) => {
  const service = createService();
  const sender = await newAccount(1, 'Bohdan');
  const yulia = await newAccount(recipientDevices, 'Yulia');
  service.publish(sender, 'bohdan@example.com');
  service.publish(yulia, 'yulia@example.com');
  return { service, senderAccount: sender, yulia, sender: await createSender({ service, account: sender }) };
};

const recipientOf = async (sender, callId) => (await sender.view(callId)).recipients[0];

describe('pages to a person in another account', () => {
  it('refuses emails when account delivery is unavailable and leaves PIN links available', async () => {
    const { service, sender } = await setup();
    service.client.deliveryAvailable.mockResolvedValue(false);
    const render = createRenderPageAction({ isEnabled: () => true, sharePages: sender.runtime });
    const context = { sessionId: 'ses_1', callId: 'refused' };
    await expect(render({ html: '<p>Page</p>', share: { recipients: ['Yulia <yulia@example.com>'] } }, context)).rejects.toMatchObject({
      statusCode: 403, code: 'account_delivery_unavailable', message: "Pages go to people by link with a PIN for now; sending to an account isn't available yet",
    });
    expect(service.client.lookup).not.toHaveBeenCalled();
    expect(service.client.send).not.toHaveBeenCalled();
    const link = await sender.send({ recipients: ['Yulia'] });
    expect(await recipientOf(sender, link)).toMatchObject({ status: 'open', delivery: 'link', pin: expect.stringMatching(/^\d{6}$/) });
  });

  it('delivers a first account page without approval and reports delivery after the relay accepts it', async () => {
    const { service, sender, yulia } = await setup();
    const render = createRenderPageAction({ isEnabled: () => true, sharePages: sender.runtime });
    const input = { html: '<p>Page</p>', share: { recipients: ['Yulia <yulia@example.com>'] } };
    const context = { sessionId: 'ses_1', callId: 'account' };
    expect((await render(input, context)).shared.recipients).toEqual([{ label: 'Yulia', status: 'preparing' }]);
    service.publish(await newAccount(1, 'Someone else'), 'yulia@example.com');
    await sender.runtime.uploadDocument(context.sessionId, context.callId, input);
    expect(await recipientOf(sender, context.callId)).toMatchObject({ status: 'open', delivery: 'account', pin: null, link: null });
    expect(await sender.contacts.get(sender.own, yulia.accountId)).toMatchObject({ root: yulia.root });
    expect(service.client.send).toHaveBeenCalledTimes(1);
    expect([...service.shares.values()][0].recipientAccountId).toBe(yulia.accountId);
    expect(service.client.lookup).toHaveBeenCalledTimes(1);
    const sent = await render(input, context);
    expect(sent.shared.recipients).toEqual([{ label: 'Yulia', status: 'sent' }]);
    expect(sent.note).toContain('Yulia: delivered to their OpenChamber account');
  });

  it('rejects an ineligible recipient before creating a card and offers a link if the relay refuses the upload', async () => {
    const { service, sender } = await setup();
    const render = createRenderPageAction({ isEnabled: () => true, sharePages: sender.runtime });
    const input = { html: '<p>Page</p>', share: { recipients: ['Yulia <yulia@example.com>'] } };
    const context = { sessionId: 'ses_1', callId: 'refused' };
    const message = "Pages can't go to this person's account; share a link with a PIN instead";
    service.client.lookup.mockResolvedValueOnce(null);
    await expect(render(input, context)).rejects.toMatchObject({ statusCode: 403, code: 'delivery_not_allowed', message });
    await expect(sender.view(context.callId)).rejects.toMatchObject({ statusCode: 404 });
    await render(input, context);
    service.client.send.mockRejectedValueOnce(new AccountPagesError('refused', 403, { error: 'delivery_not_allowed' }));
    await sender.runtime.uploadDocument(context.sessionId, context.callId, input);
    expect(await recipientOf(sender, context.callId)).toMatchObject({ status: 'no-account', pin: null, link: null });
    expect(service.shares.size).toBe(0);
    const result = await render(input, context);
    expect(result.note).toContain(message);
    expect(result.note).not.toMatch(/delivered/i);
    expect((await sender.useLink(context.callId)).recipients[0]).toMatchObject({ status: 'open', delivery: 'link' });
  });

  it('offers a PIN link when the pinned account keys change and refuses a rolled-back chain', async () => {
    const { service, sender, yulia } = await setup({ recipientDevices: 2 });
    await sender.send({ recipients: ['yulia@example.com'] });
    service.publish({ ...yulia, heads: yulia.heads.slice(0, 1) }, 'yulia@example.com');
    const rolledBack = await sender.send({ recipients: ['yulia@example.com'] });
    expect(await recipientOf(sender, rolledBack)).toMatchObject({ status: 'failed', error: expect.stringContaining('rollback') });
    service.publish({ ...yulia, ...(await buildChain(yulia.accountId, yulia.devices)) }, 'yulia@example.com');
    const changed = await sender.send({ recipients: ['yulia@example.com'] });
    expect(await recipientOf(sender, changed)).toMatchObject({ status: 'confirm' });
    expect(service.client.send).toHaveBeenCalledTimes(1);
    expect((await sender.useLink(changed)).recipients[0]).toMatchObject({ status: 'open', delivery: 'link' });
  });

  it('delivers a verified answer once, and drops a forged one, one from a device the page did not go to, and a second one', async () => {
    const { service, sender, yulia } = await setup({ recipientDevices: 2 });
    const callId = await sender.send({ recipients: ['Yulia <yulia@example.com>'] });
    const [shareId] = service.shares.keys();

    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    expect(page).toMatchObject({ via: 'account', status: 'open', title: 'Question', sender: { label: 'Bohdan T', contact: 'unconfirmed' } });
    await recipient.received.answer(page.receivedId, { summary: 'Yes', data: { choice: 'a' } });

    const valid = service.shares.get(shareId).answer;
    service.shares.get(shareId).answer = { ...valid, signature: await (await newDevice()).sign(randomBytes(32)) };
    await sender.runtime.poll();
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'failed' });
    expect(sender.postSynthetic).not.toHaveBeenCalled();

    const second = await sender.send({ recipients: ['yulia@example.com'] });
    const secondShare = [...service.shares.keys()].find((id) => id !== shareId);
    const share = service.shares.get(secondShare);
    const stranger = { id: newDeviceId(), keys: await newDevice() };
    const strangerBlob = randomBytes(64);
    Object.assign(share, { status: 'answered', answeredAt: 1, answer: { answer: strangerBlob, deviceId: stranger.id, signature: await stranger.keys.sign(randomBytes(32)) } });
    await sender.runtime.poll();
    expect(await recipientOf(sender, second)).toMatchObject({ status: 'failed' });

    const third = await sender.send({ recipients: ['yulia@example.com'] });
    await recipient.sync();
    const thirdPage = (await recipient.received.list()).pages.find((entry) => entry.status === 'open' && entry.receivedId !== page.receivedId);
    await recipient.received.answer(thirdPage.receivedId, { summary: 'Fine', data: { choice: 'b' } });
    await sender.runtime.poll();
    expect(await recipientOf(sender, third)).toMatchObject({ status: 'answered', answerSummary: 'Fine' });
    expect(sender.postSynthetic).toHaveBeenCalledTimes(1);
    const text = sender.postSynthetic.mock.calls[0][1].text;
    expect(text).toContain('verified="true" delivery="account"');
    expect(text).toContain('"choice":"b"');

    const thirdShare = [...service.shares.values()].find((entry) => entry.closed && entry.shareId !== shareId && entry.shareId !== secondShare);
    Object.assign(thirdShare, { status: 'open', answer: null, closed: false });
    const otherDevice = await createRecipient({ service, account: yulia, deviceIndex: 1 });
    const otherPage = (await otherDevice.sync()).find((entry) => entry.status === 'open');
    await otherDevice.received.answer(otherPage.receivedId, { summary: 'No', data: { choice: 'c' } });
    expect(thirdShare.answer.deviceId).toBe(yulia.devices[1].id);
    await sender.runtime.poll();
    expect(await recipientOf(sender, third)).toMatchObject({ status: 'answered', answerSummary: 'Fine' });
    expect(sender.postSynthetic).toHaveBeenCalledTimes(1);
  });

  it('never opens a page addressed to another account or wrapped for another device', async () => {
    const { service, sender, senderAccount, yulia } = await setup({ recipientDevices: 2 });
    const denis = await newAccount(1, 'Denis');
    service.publish(denis, 'denis@example.com');
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    const share = [...service.shares.values()][0];

    share.visibleTo.push(denis.accountId);
    share.wrapFor[denis.devices[0].id] = yulia.devices[0].id;
    const intruder = await createRecipient({ service, account: denis });
    expect(await intruder.sync()).toEqual([]);

    share.wrapFor[yulia.devices[1].id] = yulia.devices[0].id;
    const otherDevice = await createRecipient({ service, account: yulia, deviceIndex: 1 });
    expect(await otherDevice.sync()).toEqual([]);

    const owner = await createRecipient({ service, account: yulia });
    expect(await owner.sync()).toHaveLength(1);

    const context = { ...JSON.parse(Buffer.from(share.manifest.context).toString('utf8')), shareId: toBase64Url(randomBytes(16)) };
    const contextBytes = encodePageContext(context);
    const ctx = await pageContextDigest(contextBytes);
    const pageKey = newPageKey();
    const document = await sealPageDocument(pageKey, ctx, { v: 1, title: 'Readdressed', html: '<p>x</p>' });
    const intruderDevice = denis.devices[0];
    const wrap = await wrapPageKey({ pageKey, context, ctx, incarnation: denis.incarnation, deviceId: intruderDevice.id, encPub: intruderDevice.keys.encPublicKey });
    service.shares.set(context.shareId, {
      ...share, shareId: context.shareId, document, wraps: new Map([[intruderDevice.id, wrap]]), visibleTo: [denis.accountId], wrapFor: {}, status: 'open', answer: null,
      manifest: { ...share.manifest, context: contextBytes, digest: ctx, signature: await senderAccount.devices[0].keys.sign(await pageManifestMessage(ctx, document)) },
    });
    expect(await intruder.sync()).toEqual([]);
  });

  it('makes no directory or relay call in enterprise mode', async () => {
    const service = createService();
    const senderAccount = await newAccount(1, 'Bohdan');
    const yulia = await newAccount(1, 'Yulia');
    service.publish(senderAccount, 'bohdan@example.com');
    service.publish(yulia, 'yulia@example.com');
    const enterprise = { on: false };
    const sender = await createSender({ service, account: senderAccount, enterprise });
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    const recipient = await createRecipient({ service, account: yulia, enterprise });
    const [page] = await recipient.sync();

    enterprise.on = true;
    service.calls.length = 0;
    await expect(sender.runtime.createGroup({ sessionId: 'ses_1', callId: 'call_e', title: 'Q', share: parseShareRequest({ recipients: ['yulia@example.com'] }) }))
      .rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });
    await sender.runtime.poll();
    await expect(sender.runtime.cancelRecipient('ses_1', callId, 'r1')).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });
    await recipient.inbox.sync(yulia.accountId);
    await expect(recipient.received.answer(page.receivedId, { summary: 'Yes' })).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });
    expect((await recipient.received.list()).pages).toEqual([]);
    expect(service.calls).toEqual([]);
  });

  it('keeps a message as a draft until it is sent from the card, with the edited text', async () => {
    const { service, sender, yulia } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'], message: 'Can you look at **this**?' }, null);
    expect(await sender.view(callId)).toMatchObject({ kind: 'message', message: 'Can you look at **this**?', recipients: [{ status: 'draft' }] });
    await expect(sender.runtime.uploadDocument('ses_1', callId, { html: '<p>x</p>' })).rejects.toMatchObject({ statusCode: 409 });
    expect(service.client.send).not.toHaveBeenCalled();

    await sender.runtime.sendMessage('ses_1', callId, { message: 'Can you look at this today?' });
    await sender.runtime.uploadDocument('ses_1', callId, { html: '<p>Can you look at this today?</p>', source: { format: 'html', text: 'ignored' } });
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'open' });

    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    expect(await recipient.received.get(page.receivedId)).toMatchObject({ kind: 'message', source: { format: 'message', text: 'Can you look at this today?' } });
    await recipient.received.answer(page.receivedId, { summary: 'Sure', data: { reply: 'Sure, after lunch' } });
    await sender.runtime.poll();
    expect(sender.postSynthetic.mock.calls[0][1].text).toContain('Reply: "Sure, after lunch"');
  });

  it('binds another eligible email to an account already pinned under a different email', async () => {
    const { service, sender, yulia } = await setup();
    await sender.send({ recipients: ['yulia@example.com'] });
    service.publish(yulia, 'other@example.com');
    const callId = await sender.send({ recipients: ['other@example.com'] });
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'open' });
    expect((await sender.contacts.get(sender.own, yulia.accountId)).emails).toEqual(['yulia@example.com', 'other@example.com']);
  });

  it('refuses a head that does not extend the stored pin', async () => {
    const { service, sender, yulia } = await setup({ recipientDevices: 2 });
    service.publish({ ...yulia, heads: yulia.heads.slice(0, 1) }, 'yulia@example.com');
    await sender.send({ recipients: ['yulia@example.com'] });
    const fork = await buildChain(yulia.accountId, yulia.devices);
    service.publish({ ...yulia, heads: [yulia.heads[0], fork.heads[1]] }, 'yulia@example.com');
    expect(await recipientOf(sender, await sender.send({ recipients: ['yulia@example.com'] }))).toMatchObject({ status: 'failed' });
    expect(service.client.send).toHaveBeenCalledTimes(1);
  });

  it('keeps the sealed share across a failed post and posts the same one again', async () => {
    const { service, sender } = await setup();
    service.failNext.push({ name: 'send', status: 503, error: 'unavailable' });
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'failed' });
    const [shareId] = service.shares.keys();
    const sealedFiles = (await fs.readdir(path.join(sender.dataDir, 'share-pages'))).filter((name) => name.endsWith('.sealed'));
    expect(sealedFiles).toHaveLength(1);
    await sender.runtime.uploadDocument('ses_1', callId, {});
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'open' });
    expect(service.client.send.mock.calls.map(([, upload]) => upload.shareId)).toEqual([shareId, shareId]);
    expect((await fs.readdir(path.join(sender.dataDir, 'share-pages'))).filter((name) => name.endsWith('.sealed'))).toEqual([]);
  });

  it('records an answer the atomic close refused to delete before saying they answered', async () => {
    const { service, sender, yulia } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    await recipient.received.answer(page.receivedId, { summary: 'Done', data: { choice: 'a' } });
    await expect(sender.runtime.cancelRecipient('ses_1', callId, 'r1')).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('answered') });
    expect(service.client.states).not.toHaveBeenCalled();
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'answered', answerSummary: 'Done' });
  });

  it('checks enterprise mode before every account request, so flipping it mid-batch stops the next call', async () => {
    const enterprise = { on: false };
    const seen = [];
    const fetchImpl = async (url) => {
      seen.push(String(url));
      if (String(url).endsWith('/v1/account')) return Response.json({ account: { pageDelivery: true } });
      if (String(url).endsWith('/a/inbox')) {
        return new Response(JSON.stringify({ shares: ['s1aaaaaaaaaaaaaaaaaaaa', 's2aaaaaaaaaaaaaaaaaaaa'].map((shareId) => ({ shareId, fromAccountId: 'acc_x', kind: 'page', wantsAnswer: true, expiresAt: 9e12, createdAt: 1, status: 'open' })) }), { status: 200 });
      }
      enterprise.on = true;
      return new Response(JSON.stringify({ error: 'not_found' }), { status: 404 });
    };
    const client = createAccountPagesClient({ fetchImpl, relayFor: () => BASE, isEnterpriseMode: () => enterprise.on });
    const yulia = await newAccount(1, 'Yulia');
    const dataDir = await tempDir();
    const inbox = createAccountInbox({
      crypto, client, contacts: createContactStore({ fsPromises: fs, path, dataDir }), store: createReceivedPageStore({ fsPromises: fs, path, dataDir }),
      files: { fsPromises: fs, path, dataDir }, isEnterpriseMode: () => enterprise.on, logger: { warn: () => {} }, setIntervalImpl: () => ({ unref() {} }),
    });
    inbox.attach({ ...keysFor(yulia), status: () => [] });
    await inbox.sync(yulia.accountId);
    expect(seen).toEqual([`https://api.test/v1/account`, `${BASE}/a/inbox`, `${BASE}/a/s1aaaaaaaaaaaaaaaaaaaa`]);
    await expect(client.heads({ accountId: 'a', apiUrl: 'https://api.test', token: 't', deviceId: 'd' }, 'acc_x')).rejects.toMatchObject({ code: 'enterprise_mode' });
    expect(seen).toHaveLength(3);
  });

  it('sends account requests only to the account relay tied to the account API', async () => {
    const apiUrl = 'https://api.example.test';
    const relayUrl = 'https://relay.example.test';
    const env = { OPENCHAMBER_ACCOUNT_API_URL: apiUrl };
    expect(resolveAccountRelayUrl('https://api.openchamber.dev', {})).toBe('https://relay.openchamber.dev');
    expect(resolveAccountRelayUrl(apiUrl, { ...env, OPENCHAMBER_ACCOUNT_RELAY_URL: 'http://relay.example.test' })).toBeNull();
    const seen = [];
    const client = createAccountPagesClient({
      fetchImpl: async (url, init) => {
        seen.push([String(url), init.redirect, init.headers.get('authorization')]);
        return new Response(JSON.stringify({ shares: [] }), { status: 200 });
      },
      relayFor: (url) => resolveAccountRelayUrl(url, env),
      isEnterpriseMode: () => false,
    });
    const credential = { accountId: 'a', apiUrl, token: 'tok', deviceId: 'd' };
    await expect(client.inbox(credential)).rejects.toMatchObject({ code: 'no_account_relay', message: expect.stringContaining('OPENCHAMBER_ACCOUNT_RELAY_URL') });
    expect(seen).toEqual([]);
    env.OPENCHAMBER_ACCOUNT_RELAY_URL = `${relayUrl}/x`;
    await client.inbox(credential);
    await expect(client.inbox({ ...credential, apiUrl: 'https://elsewhere.test' })).rejects.toMatchObject({ code: 'no_account_relay' });
    expect(seen).toEqual([[`${relayUrl}/a/inbox`, 'error', 'Bearer tok']]);
  });

  it('reads the signed-in account capability and requires explicit directory permission for a recipient', async () => {
    const credential = { accountId: 'a', apiUrl: 'https://api.test', token: 'tok', deviceId: 'd' };
    let account = {};
    let directory = {};
    let lookupStatus = 200;
    const client = createAccountPagesClient({
      fetchImpl: async (url) => {
        if (String(url) === 'https://api.test/v1/account') return Response.json({ account });
        expect(String(url)).toBe('https://api.test/v1/people?email=yulia%40example.com');
        return Response.json({ accountId: 'acc_yulia', keyspace: { incarnation: 'inc', heads: [] }, ...directory }, { status: lookupStatus });
      },
      relayFor: () => BASE,
      isEnterpriseMode: () => false,
    });
    await expect(client.deliveryAvailable(credential)).resolves.toBe(false);
    account = { pageDelivery: true };
    await expect(client.deliveryAvailable(credential)).resolves.toBe(true);
    await expect(client.lookup(credential, 'yulia@example.com')).resolves.toBeNull();
    directory = { deliveryAllowed: false };
    await expect(client.lookup(credential, 'yulia@example.com')).resolves.toBeNull();
    directory = { deliveryAllowed: true };
    await expect(client.lookup(credential, 'yulia@example.com')).resolves.toMatchObject({ accountId: 'acc_yulia' });
    lookupStatus = 403;
    await expect(client.lookup(credential, 'yulia@example.com')).resolves.toBeNull();
  });

  it('never fetches an imported or refused share again, after a restart too, and keeps account pages from pushing out link pages', async () => {
    const { service, sender, yulia } = await setup();
    const denis = await newAccount(1, 'Denis');
    service.publish(denis, 'denis@example.com');
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    const share = [...service.shares.values()][0];
    share.visibleTo.push(denis.accountId);
    const intruder = await createRecipient({ service, account: denis });
    expect(await intruder.sync()).toEqual([]);
    const owner = await createRecipient({ service, account: yulia });
    const [page] = await owner.sync();
    const fetches = () => service.client.share.mock.calls.length;
    const before = fetches();
    await (await createRecipient({ service, account: denis, dataDir: intruder.dataDir })).sync();
    const store = createReceivedPageStore({ fsPromises: fs, path, dataDir: owner.dataDir });
    await store.list();
    const evicted = await store.get(page.receivedId);
    expect(evicted).not.toBeNull();
    const link = { ...evicted, id: receivedPageId(crypto, BASE, 'link0000000000000000000'), shareId: 'link0000000000000000000', via: 'link', account: null, updatedAt: 0 };
    await store.save(link);
    await store.save({ ...evicted, updatedAt: 0 });
    for (let index = 0; index < 101; index++) {
      await store.save({ ...evicted, id: receivedPageId(crypto, BASE, `acct${index}`), shareId: `acct${index}`, updatedAt: index + 1 });
    }
    expect(await store.get(link.id)).not.toBeNull();
    expect(await store.get(page.receivedId)).toBeNull();
    await (await createRecipient({ service, account: yulia, dataDir: owner.dataDir })).sync();
    expect(fetches()).toBe(before);
  });

  it('treats a share whose post failed as maybe posted: polls it, keeps the sealed copy until posted is saved, and withdraws it atomically', async () => {
    const { service, sender, yulia } = await setup();
    const sealedFiles = async () => (await fs.readdir(path.join(sender.dataDir, 'share-pages'))).filter((name) => name.endsWith('.sealed'));
    service.failNext.push({ name: 'send', status: 504, error: 'timeout' });
    const first = await sender.send({ recipients: ['yulia@example.com'] });
    expect(await recipientOf(sender, first)).toMatchObject({ status: 'failed' });
    expect(await sealedFiles()).toHaveLength(1);
    await sender.runtime.poll();
    expect(await recipientOf(sender, first)).toMatchObject({ status: 'open', error: null });
    expect(await sealedFiles()).toEqual([]);

    const recipient = await createRecipient({ service, account: yulia });
    const before = (await recipient.sync()).map((entry) => entry.receivedId);
    service.failNext.push({ name: 'send', status: 504, error: 'timeout' });
    const second = await sender.send({ recipients: ['yulia@example.com'] });
    expect(await recipientOf(sender, second)).toMatchObject({ status: 'failed' });
    const page = (await recipient.sync()).find((entry) => !before.includes(entry.receivedId));
    await recipient.received.answer(page.receivedId, { summary: 'Late', data: { choice: 'x' } });
    await expect(sender.runtime.cancelRecipient('ses_1', second, 'r1')).rejects.toMatchObject({ statusCode: 409, message: expect.stringContaining('answered') });
    expect(await recipientOf(sender, second)).toMatchObject({ status: 'answered', answerSummary: 'Late' });
    expect(service.client.close).not.toHaveBeenCalled();
  });

  it('uses the atomic close for resend and use-link, never the destructive one', async () => {
    const { service, sender } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.runtime.resendRecipient('ses_1', callId, 'r1');
    expect(service.client.closeIfUnanswered).toHaveBeenCalledTimes(1);
    service.failNext.push({ name: 'send', status: 504, error: 'timeout' });
    const failed = await sender.send({ recipients: ['yulia@example.com'] });
    expect(await recipientOf(sender, failed)).toMatchObject({ status: 'failed' });
    const linked = await sender.runtime.chooseContact('ses_1', failed, 'r1', { action: 'use-link' });
    expect(linked.recipients[0]).toMatchObject({ delivery: 'link', status: 'open' });
    expect(service.client.closeIfUnanswered).toHaveBeenCalledTimes(2);
    expect([...service.shares.values()].filter((share) => share.status === 'open')).toHaveLength(1);
    expect(service.client.close).not.toHaveBeenCalled();
  });

  it('does not report the background fetch as opened', async () => {
    const { service, sender } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    [...service.shares.values()][0].opens = [{ deviceId: 'dev_x', at: 5 }];
    await sender.runtime.poll();
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'open', opens: [] });
  });

  it('serves account pages only to their signed-in account and device and forgets them at sign-out', async () => {
    const { service, sender, yulia } = await setup();
    const olha = await newAccount(1, 'Olha');
    service.publish(olha, 'olha@example.com');
    await sender.send({ recipients: ['yulia@example.com'] });
    await sender.send({ recipients: ['olha@example.com'] });
    const ready = new Set([yulia.accountId, olha.accountId]);
    const both = await createRecipient({ service, account: yulia, keys: keysForMany([yulia, olha], ready) });
    await both.inbox.sync(olha.accountId);
    const pages = await both.sync();
    expect(pages).toHaveLength(2);
    ready.delete(olha.accountId);
    const visible = (await both.received.list()).pages;
    expect(visible).toHaveLength(1);
    const hidden = pages.find((page) => page.receivedId !== visible[0].receivedId);
    await expect(both.received.setArchived(hidden.receivedId, true)).rejects.toMatchObject({ statusCode: 404 });
    await both.inbox.forgetAccount(olha.accountId);
    ready.add(olha.accountId);
    expect((await both.received.list()).pages).toHaveLength(1);
    const seen = JSON.parse(await fs.readFile(path.join(both.dataDir, 'share-pages', 'account-inbox.json'), 'utf8'));
    expect(Object.values(seen.shares).map((entry) => entry.own)).toEqual([yulia.accountId]);
  });

  it('keeps a maybe posted share pollable when checking its answer fails for a moment, and never closes it unchecked', async () => {
    const { service, sender, yulia } = await setup();
    service.failNext.push({ name: 'send', status: 504, error: 'timeout' });
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    await recipient.received.answer(page.receivedId, { summary: 'Yes', data: { choice: 'a' } });
    service.failNext.push({ name: 'heads', status: 503, error: 'unavailable', before: true });
    await sender.runtime.poll();
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'failed' });
    expect(service.client.close).not.toHaveBeenCalled();
    expect(service.client.closeIfUnanswered).not.toHaveBeenCalled();
    expect([...service.shares.values()][0].answer).not.toBeNull();
    expect(sender.postSynthetic).not.toHaveBeenCalled();
    await sender.runtime.poll();
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'answered', answerSummary: 'Yes' });
    expect(sender.postSynthetic).toHaveBeenCalledTimes(1);
  });

  it('keeps account pages out of the link namespace: a pasted link never returns or changes one', async () => {
    const { service, sender, yulia } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    expect(page.receivedId).toMatch(/^ra_/);
    const [shareId] = service.shares.keys();
    const linked = await recipient.received.register(`${BASE}/p/${shareId}#${'A'.repeat(43)}`);
    expect(linked.receivedId).toMatch(/^rp_/);
    expect(linked.receivedId).not.toBe(page.receivedId);
    expect(await recipient.received.get(page.receivedId)).toMatchObject({ via: 'account', opened: true });
  });

  it('closes the fallback link when it is cancelled after a maybe posted account share', async () => {
    const { service, sender } = await setup();
    service.failNext.push({ name: 'send', status: 504, error: 'timeout' });
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    const linked = await sender.runtime.chooseContact('ses_1', callId, 'r1', { action: 'use-link' });
    expect(linked.recipients[0]).toMatchObject({ delivery: 'link', status: 'open' });
    await sender.runtime.cancelRecipient('ses_1', callId, 'r1');
    expect(sender.linkRelay.close).toHaveBeenCalledWith(BASE.replace('relay', 'links'), 'link00000000000000000');
  });

  it('keeps a withdrawn maybe posted share until its deadline, closes it when the late upload lands, and delivers an answer that came first', async () => {
    const { service, sender, yulia } = await setup();
    service.failNext.push({ name: 'send', status: 504, error: 'timeout', defer: true });
    const late = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.runtime.cancelRecipient('ses_1', late, 'r1');
    expect(await recipientOf(sender, late)).toMatchObject({ status: 'cancelled' });
    service.land();
    const [lateShare] = service.shares.values();
    expect(lateShare.status).toBe('open');
    await sender.runtime.poll();
    expect(lateShare.status).toBe('cancelled');
    await sender.runtime.poll();
    expect(service.client.closeIfUnanswered).toHaveBeenCalledTimes(2);

    service.failNext.push({ name: 'send', status: 504, error: 'timeout', defer: true });
    const withdrawn = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.runtime.cancelRecipient('ses_1', withdrawn, 'r1');
    service.land();
    const recipient = await createRecipient({ service, account: yulia });
    const page = (await recipient.sync()).find((entry) => entry.status === 'open');
    await recipient.received.answer(page.receivedId, { summary: 'Before the close', data: { choice: 'late' } });
    await sender.runtime.poll();
    expect(await recipientOf(sender, withdrawn)).toMatchObject({ status: 'answered', answerSummary: 'Before the close' });
    expect(sender.postSynthetic.mock.calls.at(-1)[1].text).toContain('"choice":"late"');

    service.failNext.push({ name: 'send', status: 504, error: 'timeout', defer: true });
    const never = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.runtime.cancelRecipient('ses_1', never, 'r1');
    await sender.runtime.poll();
    const groupOf = async (callId) => {
      for (const name of await fs.readdir(path.join(sender.dataDir, 'share-pages'))) {
        if (!name.startsWith('sp_') || !name.endsWith('.json')) continue;
        const group = JSON.parse(await fs.readFile(path.join(sender.dataDir, 'share-pages', name), 'utf8'));
        if (group.callId === callId) return group;
      }
      return null;
    };
    expect((await groupOf(never)).recipients[0].withdrawing).toHaveLength(1);
    sender.clock.now += 30 * 24 * 60 * 60_000;
    await sender.runtime.poll();
    expect((await groupOf(never)).recipients[0].withdrawing).toEqual([]);
  });

  it('refuses a page whose fields do not decode, once, instead of fetching it again', async () => {
    const { service, sender, yulia } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    service.client.share.mockImplementationOnce(async () => {
      throw new AccountCoreError('unsupported-format', 'Invalid base64url length');
    });
    const recipient = await createRecipient({ service, account: yulia });
    expect(await recipient.sync()).toEqual([]);
    expect(await recipient.sync()).toEqual([]);
    expect(service.client.share).toHaveBeenCalledTimes(1);
  });

  it('describes an answer from a withdrawn account share by that share, even after the person switched to a link', async () => {
    const { service, sender, yulia } = await setup();
    service.failNext.push({ name: 'send', status: 504, error: 'timeout', defer: true });
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    const linked = await sender.runtime.chooseContact('ses_1', callId, 'r1', { action: 'use-link' });
    expect(linked.recipients[0]).toMatchObject({ delivery: 'link', status: 'open' });
    service.land();
    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    await recipient.received.answer(page.receivedId, { summary: 'From my account', data: { choice: 'acct' } });
    await sender.runtime.poll();
    expect(await recipientOf(sender, callId)).toMatchObject({ delivery: 'link', status: 'answered', answerSummary: 'From my account' });
    const text = sender.postSynthetic.mock.calls.at(-1)[1].text;
    expect(text).toContain('verified="true" delivery="account"');
    expect(text).not.toContain('verified="false"');
  });
});

