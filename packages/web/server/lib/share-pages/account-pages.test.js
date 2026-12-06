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

import { createAccountPagesClient } from './account-client.js';
import { createAccountInbox } from './account-inbox.js';
import { createAccountSender } from './account-send.js';
import { chooseContactBundle } from './contact-bundle.js';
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
  const choose = async (callId, action, override = {}) => {
    const { confirm } = (await view(callId)).recipients[0];
    return runtime.chooseContact('ses_1', callId, 'r1', { action, accountId: confirm?.accountId, root: confirm?.root, ...override });
  };
  return { runtime, postSynthetic, send, view, choose, clock, contacts, dataDir, own: account.accountId, linkRelay };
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
  it('reports each recipient’s current send state in the render tool result', async () => {
    const { service, sender, yulia } = await setup();
    const first = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.choose(first, 'compared');
    const bee = await newAccount(1, 'Bee');
    service.publish(bee, 'bee@example.com');
    const render = createRenderPageAction({ isEnabled: () => true, sharePages: sender.runtime });
    const input = {
      html: '<p>Page</p>',
      share: { recipients: ['Yulia <yulia@example.com>', 'Bee <bee@example.com>', 'Olha <olha@example.com>'] },
    };
    const context = { sessionId: 'ses_1', callId: 'mixed' };
    const preparing = await render(input, context);
    expect(preparing.shared.recipients).toEqual([
      { label: 'Yulia', status: 'preparing' },
      { label: 'Bee', status: 'preparing' },
      { label: 'Olha', status: 'preparing' },
    ]);
    expect(preparing.note).toContain('Bee: being prepared; the card shows when it\'s sent');

    await sender.runtime.uploadDocument(context.sessionId, context.callId, input);
    const current = await render(input, context);
    expect(current.shared.recipients).toEqual([
      { label: 'Yulia', status: 'sent' },
      { label: 'Bee', status: 'confirm' },
      { label: 'Olha', status: 'no-account', email: 'olha@example.com' },
    ]);
    expect(current.note).toContain('Yulia: sent');
    expect(current.note).toContain('Bee: awaiting your approval: compare Bee\'s safety code and send from the card');
    expect(current.note).toContain('Olha: needs a decision: no OpenChamber account for olha@example.com; send a link from the card');
    expect(current.note).not.toMatch(/delivered/i);

    service.publish({ ...yulia, ...(await buildChain(yulia.accountId, yulia.devices)) }, 'yulia@example.com');
    const changed = { ...context, callId: 'changed' };
    await render(input, changed);
    await sender.runtime.uploadDocument(changed.sessionId, changed.callId, input);
    expect((await render(input, changed)).note).toContain('Yulia: awaiting your approval: compare Yulia\'s safety code and send from the card');

    const draft = await render(
      { share: { recipients: ['Bee <bee@example.com>'], message: 'Hello' } },
      { ...context, callId: 'draft' },
    );
    expect(draft.shared.recipients).toEqual([{ label: 'Bee', status: 'draft' }]);
    expect(draft.note).toContain('Bee: draft: nothing is sent until you press Send in the card');
  });

  it('holds a first contact for a person\'s choice, seals nothing before it, and sends after it', async () => {
    const { service, sender } = await setup();
    const callId = await sender.send({ recipients: ['Yulia <yulia@example.com>'] });
    const held = await recipientOf(sender, callId);
    expect(held).toMatchObject({ delivery: 'account', email: 'yulia@example.com', status: 'confirm', link: null, pin: null, confirm: { reason: 'first-contact', previousSafetyCode: null } });
    expect(held.confirm.safetyCode).toMatch(/^([0-9A-Z]{4}-){6}[0-9A-Z]{2}$/);
    expect(service.client.send).not.toHaveBeenCalled();

    const sent = await sender.choose(callId, 'send-anyway');
    expect(sent.recipients[0]).toMatchObject({ status: 'open', contact: 'unconfirmed', confirm: null });
    expect(service.client.send).toHaveBeenCalledTimes(1);

    const again = await sender.send({ recipients: ['yulia@example.com'] });
    expect(await recipientOf(sender, again)).toMatchObject({ status: 'open', contact: 'unconfirmed' });
    expect(service.client.send).toHaveBeenCalledTimes(2);

    const code = (await recipientOf(sender, again)).contactCode;
    expect(code).toEqual({ accountId: held.confirm.accountId, root: held.confirm.root, safetyCode: held.confirm.safetyCode, status: 'current' });
    await expect(sender.choose(again, 'compared', { accountId: code.accountId, root: 'other' })).rejects.toMatchObject({ statusCode: 409, code: 'safety_code_changed' });
    await sender.choose(again, 'compared', { accountId: code.accountId, root: code.root });
    expect(await recipientOf(sender, again)).toMatchObject({ contact: 'confirmed' });
  });

  it('sends every page waiting on one person\'s first contact with one comparison, and none when one of them is not', async () => {
    const { service, sender } = await setup();
    const bee = await newAccount(1, 'Bee');
    service.publish(bee, 'bee@example.com');
    const first = await sender.send({ recipients: ['Yulia <yulia@example.com>'] });
    const second = await sender.send({ recipients: ['Yulia <yulia@example.com>'], expectAnswer: false });
    const toBee = await sender.send({ recipients: ['Bee <bee@example.com>'] });
    const { confirm } = await recipientOf(sender, first);
    expect((await recipientOf(sender, second)).confirm).toMatchObject({ accountId: confirm.accountId, root: confirm.root });
    const choice = { action: 'compared', accountId: confirm.accountId, root: confirm.root };
    const waitingCalls = async () => (await sender.runtime.listWaiting()).pages.map((page) => page.callId).sort();
    expect(await waitingCalls()).toEqual([first, second, toBee].sort());

    const mixed = [{ callId: first, recipientId: 'r1' }, { callId: toBee, recipientId: 'r1' }];
    await expect(chooseContactBundle(sender.runtime, 'ses_1', mixed, choice)).rejects.toMatchObject({ statusCode: 409, code: 'safety_code_changed' });
    expect(await recipientOf(sender, first)).toMatchObject({ status: 'confirm' });
    expect(service.client.send).not.toHaveBeenCalled();

    const sent = await chooseContactBundle(sender.runtime, 'ses_1', [{ callId: first, recipientId: 'r1' }, { callId: second, recipientId: 'r1' }], choice);
    expect(sent.pages.map(({ callId, page }) => [callId, page.recipients[0].status, page.recipients[0].contact])).toEqual([[first, 'open', 'confirmed'], [second, 'open', 'confirmed']]);
    expect(service.client.send).toHaveBeenCalledTimes(2);
    expect(await recipientOf(sender, toBee)).toMatchObject({ status: 'confirm' });
    expect(await waitingCalls()).toEqual([first, toBee].sort());
  });

  it('offers comparing only for a page the relay took', async () => {
    const { service, sender } = await setup();
    service.client.send.mockImplementationOnce(async () => { throw Object.assign(new Error('busy'), { status: 503 }); });
    const share = { recipients: ['Yulia <yulia@example.com>'] };
    const callId = await sender.send(share);
    await sender.choose(callId, 'send-anyway');
    expect(await recipientOf(sender, callId)).toMatchObject({ contactCode: null });
    const render = createRenderPageAction({ isEnabled: () => true, sharePages: sender.runtime });
    const result = await render({ html: '<p>Page</p>', share }, { sessionId: 'ses_1', callId });
    expect(result.shared.recipients).toEqual([{ label: 'Yulia', status: 'failed' }]);
    expect(result.note).toContain('Yulia: failed; see the card');
  });

  it('holds changed keys for comparing, refuses a rollback, waits on a person without an account, and turns to a link only when asked', async () => {
    const { service, sender, yulia } = await setup({ recipientDevices: 2 });
    const first = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.choose(first, 'compared');
    expect(await recipientOf(sender, first)).toMatchObject({ status: 'open', contact: 'confirmed' });

    const reset = { ...yulia, ...(await buildChain(yulia.accountId, yulia.devices)) };
    service.publish(reset, 'yulia@example.com');
    const changed = await sender.send({ recipients: ['yulia@example.com'] });
    const held = await recipientOf(sender, changed);
    expect(held).toMatchObject({ status: 'confirm', confirm: { reason: 'keys-changed' } });
    expect(held.confirm.previousSafetyCode).not.toBe(held.confirm.safetyCode);
    await expect(sender.choose(changed, 'send-anyway')).rejects.toMatchObject({ statusCode: 409, code: 'compare_required' });
    const sends = service.client.send.mock.calls.length;
    await sender.choose(changed, 'compared');
    expect(await recipientOf(sender, changed)).toMatchObject({ status: 'open', contact: 'confirmed', contactCode: { status: 'current' } });
    expect(service.client.send).toHaveBeenCalledTimes(sends + 1);
    const older = await recipientOf(sender, first);
    expect(older.contactCode).toMatchObject({ root: expect.not.stringMatching(held.confirm.root), status: 'superseded' });
    await expect(sender.choose(first, 'compared', { accountId: older.contactCode.accountId, root: older.contactCode.root })).rejects.toMatchObject({ statusCode: 409, code: 'safety_code_changed' });
    await expect(sender.choose(first, 'compared', { accountId: older.contactCode.accountId, root: held.confirm.root })).rejects.toMatchObject({ statusCode: 409, code: 'safety_code_changed' });

    service.publish({ ...reset, heads: reset.heads.slice(0, 1) }, 'yulia@example.com');
    const rolledBack = await sender.send({ recipients: ['yulia@example.com'] });
    expect(await recipientOf(sender, rolledBack)).toMatchObject({ status: 'failed', error: expect.stringContaining('rollback') });
    expect(service.client.send).toHaveBeenCalledTimes(sends + 1);

    const nobody = await sender.send({ recipients: ['Olha <olha@example.com>'] });
    expect(await recipientOf(sender, nobody)).toMatchObject({ status: 'no-account', delivery: 'account' });
    const linked = await sender.choose(nobody, 'use-link');
    expect(linked.recipients[0]).toMatchObject({ delivery: 'link', status: 'open', link: expect.stringContaining('/p/') });
  });

  it('delivers a verified answer once, and drops a forged one, one from a device the page did not go to, and a second one', async () => {
    const { service, sender, yulia } = await setup({ recipientDevices: 2 });
    const callId = await sender.send({ recipients: ['Yulia <yulia@example.com>'] });
    await sender.choose(callId, 'send-anyway');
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
    expect(text).toContain('verified="true" contact="unconfirmed" delivery="account"');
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
    await sender.choose(callId, 'send-anyway');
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
    await sender.choose(callId, 'send-anyway');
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
    expect(service.calls).toEqual([]);

    await sender.runtime.sendMessage('ses_1', callId, { message: 'Can you look at this today?' });
    await sender.runtime.uploadDocument('ses_1', callId, { html: '<p>Can you look at this today?</p>', source: { format: 'html', text: 'ignored' } });
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'confirm' });
    await sender.choose(callId, 'send-anyway');

    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    expect(await recipient.received.get(page.receivedId)).toMatchObject({ kind: 'message', source: { format: 'message', text: 'Can you look at this today?' } });
    await recipient.received.answer(page.receivedId, { summary: 'Sure', data: { reply: 'Sure, after lunch' } });
    await sender.runtime.poll();
    expect(sender.postSynthetic.mock.calls[0][1].text).toContain('Reply: "Sure, after lunch"');
  });

  it('treats an email with no binding as a first contact, even when the directory points it at an account pinned under another email', async () => {
    const { service, sender, yulia } = await setup();
    const first = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.choose(first, 'compared');
    service.publish(yulia, 'other@example.com');
    const callId = await sender.send({ recipients: ['other@example.com'] });
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'confirm', confirm: { reason: 'first-contact', accountId: yulia.accountId, root: yulia.root } });
    await sender.choose(callId, 'send-anyway');
    expect((await sender.contacts.get(sender.own, yulia.accountId)).emails).toEqual(['yulia@example.com', 'other@example.com']);
  });

  it('refuses a choice made on a safety code other than the pending one', async () => {
    const { service, sender, yulia } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    await expect(sender.choose(callId, 'send-anyway', { root: 'A'.repeat(43) })).rejects.toMatchObject({ statusCode: 409, code: 'safety_code_changed' });
    const replaced = { ...yulia, ...(await buildChain(yulia.accountId, yulia.devices)) };
    service.publish(replaced, 'yulia@example.com');
    await expect(sender.choose(callId, 'send-anyway')).rejects.toMatchObject({ statusCode: 409, code: 'safety_code_changed' });
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'confirm', confirm: { root: replaced.root } });
    expect(service.client.send).not.toHaveBeenCalled();
    expect(await sender.contacts.get(sender.own, yulia.accountId)).toBeNull();
  });

  it('pins a sender only when the recipient says the codes match, for the root they saw', async () => {
    const { service, sender, senderAccount, yulia } = await setup();
    const first = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.choose(first, 'send-anyway');
    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    expect(page.sender).toMatchObject({ label: 'Bohdan T', contact: 'unconfirmed', accountId: senderAccount.accountId, root: senderAccount.root });
    expect(await recipient.contacts.get(yulia.accountId, senderAccount.accountId)).toBeNull();
    await sender.send({ recipients: ['yulia@example.com'] });
    expect((await recipient.sync()).map((entry) => entry.sender.contact)).toEqual(['unconfirmed', 'unconfirmed']);
    await expect(recipient.received.compareSender(page.receivedId, { root: 'A'.repeat(43) })).rejects.toMatchObject({ code: 'safety_code_changed' });
    await recipient.received.compareSender(page.receivedId, { root: senderAccount.root });
    expect(await recipient.contacts.get(yulia.accountId, senderAccount.accountId)).toMatchObject({ root: senderAccount.root, confirmed: true });
    expect((await recipient.received.list()).pages.map((entry) => entry.sender.contact)).toEqual(['confirmed', 'confirmed']);
  });

  it('serializes contact writes and refuses a stale root or a head that does not extend the pin', async () => {
    const dataDir = await tempDir();
    const contacts = createContactStore({ fsPromises: fs, path, dataDir });
    const [one, two] = await Promise.all([newAccount(2, 'One'), newAccount(1, 'Two')]);
    const verified = (account, heads = account.heads) => ({ accountId: account.accountId, root: account.root, incarnation: account.incarnation, head: { seq: heads.length, digest: '' }, devices: [], newest: null });
    const firstHead = { ...verified(one, one.heads.slice(0, 1)), head: { seq: 1, digest: await headDigest(one.heads[0].bytes) } };
    await Promise.all([
      contacts.pin('own', firstHead, { email: 'one@x.io', emailOwner: null, label: 'One', name: null, confirmed: false, replaces: null }),
      contacts.pin('own', { ...verified(two), head: { seq: 1, digest: await headDigest(two.heads[0].bytes) } }, { email: 'two@x.io', emailOwner: null, label: 'Two', name: null, confirmed: false, replaces: null }),
    ]);
    expect(await contacts.byEmail('own', 'one@x.io')).toMatchObject({ accountId: one.accountId });
    expect(await contacts.byEmail('own', 'two@x.io')).toMatchObject({ accountId: two.accountId });
    await expect(contacts.markConfirmed('own', one.accountId, two.root)).rejects.toMatchObject({ code: 'safety_code_changed' });
    await expect(contacts.pin('own', { ...firstHead, root: two.root }, { email: null, emailOwner: null, label: 'x', name: null, confirmed: true, replaces: null })).rejects.toMatchObject({ code: 'safety_code_changed' });
    await expect(contacts.pin('own', { ...firstHead, accountId: 'acc_third', root: two.root }, { email: 'two@x.io', emailOwner: null, label: 'x', name: null, confirmed: false, replaces: null })).rejects.toMatchObject({ code: 'safety_code_changed' });
    const fork = await buildChain(one.accountId, one.devices);
    expect(await contacts.resolve('own', { accountId: one.accountId, heads: [one.heads[0], fork.heads[1]], email: null, name: null })).toMatchObject({ outcome: 'refused' });
    expect((await contacts.get('own', one.accountId)).head.seq).toBe(1);
    const [ready, replaced] = await Promise.all([
      contacts.resolve('own', { accountId: one.accountId, heads: one.heads, email: 'one@x.io', name: null }),
      contacts.pin('own', { ...verified(one), root: fork.root, head: { seq: 1, digest: await headDigest(fork.heads[0].bytes) } }, { email: null, emailOwner: null, label: 'One', name: null, confirmed: true, replaces: one.root }),
    ]);
    expect(replaced).toBeUndefined();
    expect(ready).toMatchObject({ outcome: 'ready', contact: { head: { seq: 2 } } });
    expect(ready.contact.devices.map((device) => device.id)).toEqual(one.devices.map((device) => device.id));
    expect(await contacts.resolve('own', { accountId: one.accountId, heads: one.heads, email: 'one@x.io', name: null })).toMatchObject({ outcome: 'keys-changed' });
    expect(await contacts.get('own', one.accountId)).toMatchObject({ root: fork.root, emails: ['one@x.io'] });
  });

  it('keeps the sealed share across a failed post and posts the same one again', async () => {
    const { service, sender } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    service.failNext.push({ name: 'send', status: 503, error: 'unavailable' });
    await sender.choose(callId, 'send-anyway');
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
    await sender.choose(callId, 'send-anyway');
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
    expect(seen).toEqual([`${BASE}/a/inbox`, `${BASE}/a/s1aaaaaaaaaaaaaaaaaaaa`]);
    await expect(client.heads({ accountId: 'a', apiUrl: 'https://api.test', token: 't', deviceId: 'd' }, 'acc_x')).rejects.toMatchObject({ code: 'enterprise_mode' });
    expect(seen).toHaveLength(2);
  });

  it('sends account requests only to the account relay tied to the account API', async () => {
    expect(resolveAccountRelayUrl('https://api.openchamber.dev', {})).toBe('https://relay.openchamber.dev');
    expect(resolveAccountRelayUrl('https://api-staging.openchamber.dev', {})).toBe('https://relay-staging.openchamber.dev');
    expect(resolveAccountRelayUrl('http://localhost:8787', {})).toBeNull();
    expect(resolveAccountRelayUrl('https://api.openchamber.dev', { OPENCHAMBER_ACCOUNT_RELAY_URL: 'http://relay.test' })).toBeNull();
    expect(resolveAccountRelayUrl('https://api.openchamber.dev', { OPENCHAMBER_ACCOUNT_RELAY_URL: 'https://own.test/x' })).toBe('https://own.test');
    const seen = [];
    const client = createAccountPagesClient({
      fetchImpl: async (url, init) => {
        seen.push([String(url), init.redirect, init.headers.get('authorization')]);
        return new Response(JSON.stringify({ shares: [] }), { status: 200 });
      },
      relayFor: (apiUrl) => resolveAccountRelayUrl(apiUrl, {}),
      isEnterpriseMode: () => false,
    });
    await client.inbox({ accountId: 'a', apiUrl: 'https://api-staging.openchamber.dev', token: 'tok', deviceId: 'd' });
    expect(seen).toEqual([['https://relay-staging.openchamber.dev/a/inbox', 'error', 'Bearer tok']]);
    await expect(client.inbox({ accountId: 'a', apiUrl: 'https://elsewhere.test', token: 'tok', deviceId: 'd' })).rejects.toMatchObject({ code: 'no_account_relay' });
  });

  it('never fetches an imported or refused share again, after a restart too, and keeps account pages from pushing out link pages', async () => {
    const { service, sender, yulia } = await setup();
    const denis = await newAccount(1, 'Denis');
    service.publish(denis, 'denis@example.com');
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.choose(callId, 'send-anyway');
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
    const first = await sender.send({ recipients: ['yulia@example.com'] });
    service.failNext.push({ name: 'send', status: 504, error: 'timeout' });
    await sender.choose(first, 'send-anyway');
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
    await sender.choose(callId, 'send-anyway');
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
    await sender.choose(callId, 'send-anyway');
    [...service.shares.values()][0].opens = [{ deviceId: 'dev_x', at: 5 }];
    await sender.runtime.poll();
    expect(await recipientOf(sender, callId)).toMatchObject({ status: 'open', opens: [] });
  });

  it('serves account pages only to their signed-in account and device, scopes a comparison to it, and forgets them at sign-out', async () => {
    const { service, sender, senderAccount, yulia } = await setup();
    const olha = await newAccount(1, 'Olha');
    service.publish(olha, 'olha@example.com');
    const toYulia = await sender.send({ recipients: ['yulia@example.com'] });
    await sender.choose(toYulia, 'send-anyway');
    const toOlha = await sender.send({ recipients: ['olha@example.com'] });
    await sender.choose(toOlha, 'send-anyway');
    const ready = new Set([yulia.accountId, olha.accountId]);
    const both = await createRecipient({ service, account: yulia, keys: keysForMany([yulia, olha], ready) });
    await both.inbox.sync(olha.accountId);
    const pages = await both.sync();
    expect(pages).toHaveLength(2);
    await both.received.compareSender(pages[0].receivedId, { root: senderAccount.root });
    const contacts = (await both.received.list()).pages.map((entry) => entry.sender.contact).sort();
    expect(contacts).toEqual(['confirmed', 'unconfirmed']);

    ready.delete(olha.accountId);
    expect((await both.received.list()).pages).toHaveLength(1);
    await both.inbox.forgetAccount(olha.accountId);
    ready.add(olha.accountId);
    expect((await both.received.list()).pages).toHaveLength(1);
    const seen = JSON.parse(await fs.readFile(path.join(both.dataDir, 'share-pages', 'account-inbox.json'), 'utf8'));
    expect(Object.values(seen.shares).map((entry) => entry.own)).toEqual([yulia.accountId]);
  });

  it('keeps a maybe posted share pollable when checking its answer fails for a moment, and never closes it unchecked', async () => {
    const { service, sender, yulia } = await setup();
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    service.failNext.push({ name: 'send', status: 504, error: 'timeout' });
    await sender.choose(callId, 'send-anyway');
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
    await sender.choose(callId, 'send-anyway');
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
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    service.failNext.push({ name: 'send', status: 504, error: 'timeout' });
    await sender.choose(callId, 'send-anyway');
    const linked = await sender.runtime.chooseContact('ses_1', callId, 'r1', { action: 'use-link' });
    expect(linked.recipients[0]).toMatchObject({ delivery: 'link', status: 'open' });
    await sender.runtime.cancelRecipient('ses_1', callId, 'r1');
    expect(sender.linkRelay.close).toHaveBeenCalledWith(BASE.replace('relay', 'links'), 'link00000000000000000');
  });

  it('keeps a withdrawn maybe posted share until its deadline, closes it when the late upload lands, and delivers an answer that came first', async () => {
    const { service, sender, yulia } = await setup();
    const late = await sender.send({ recipients: ['yulia@example.com'] });
    service.failNext.push({ name: 'send', status: 504, error: 'timeout', defer: true });
    await sender.choose(late, 'send-anyway');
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
    await sender.choose(callId, 'send-anyway');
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
    const callId = await sender.send({ recipients: ['yulia@example.com'] });
    service.failNext.push({ name: 'send', status: 504, error: 'timeout', defer: true });
    await sender.choose(callId, 'send-anyway');
    const linked = await sender.runtime.chooseContact('ses_1', callId, 'r1', { action: 'use-link' });
    expect(linked.recipients[0]).toMatchObject({ delivery: 'link', status: 'open' });
    service.land();
    const recipient = await createRecipient({ service, account: yulia });
    const [page] = await recipient.sync();
    await recipient.received.answer(page.receivedId, { summary: 'From my account', data: { choice: 'acct' } });
    await sender.runtime.poll();
    expect(await recipientOf(sender, callId)).toMatchObject({ delivery: 'link', status: 'answered', answerSummary: 'From my account' });
    const text = sender.postSynthetic.mock.calls.at(-1)[1].text;
    expect(text).toContain('verified="true" contact="unconfirmed" delivery="account"');
    expect(text).not.toContain('verified="false"');
  });
});

