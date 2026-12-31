import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { ANSWER_AAD, DOCUMENT_AAD, deriveShareKeys, fromBase64Url, openJson, sealJson, toBase64Url } from './crypto.js';
import { createSharePagesRuntime } from './runtime.js';
import { parseShareRequest } from './share-input.js';
import { createSharePageStore, shareGroupId } from './store.js';

const directories = [];
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const BASE = 'https://relay.test';

/** A relay that keeps shares in memory, with the browser side of the crypto for tests. */
const createFakeRelay = () => {
  const shares = new Map();
  let counter = 0;
  const failNext = new Set();
  const relay = {
    create: vi.fn(async (base, blob, meta) => {
      if (failNext.has('create')) {
        failNext.delete('create');
        throw Object.assign(new Error('The relay answered 503'), { status: 503 });
      }
      counter += 1;
      const id = `share${String(counter).padStart(17, '0')}`;
      shares.set(id, { blob, meta, status: 'open', opens: [], answer: null, answeredAt: null, closed: false });
      return { id, url: `${base}/p/${id}`, expiresAt: meta.expiresAt };
    }),
    states: vi.fn(async (_base, ids) => ids.map((id) => {
      const share = shares.get(id);
      return share ? { id, ...share, blob: undefined, meta: undefined } : { id, status: 'missing' };
    })),
    // Like the relay: the reply carries the answer the close deleted.
    close: vi.fn(async (_base, id) => {
      const share = shares.get(id);
      if (!share) throw Object.assign(new Error('404'), { status: 404 });
      const deleted = share.closed ? null : share.answer;
      share.closed = true;
      share.answer = null;
      if (share.answeredAt === null) share.status = 'cancelled';
      return { id, status: share.status, closed: true, answer: deleted, answeredAt: share.answeredAt };
    }),
  };
  /** What the viewer does: PIN + key from the link, open, answer. */
  const answer = async (link, pin, value) => {
    const [url, key] = link.split('#');
    const id = url.split('/p/')[1];
    const share = shares.get(id);
    const keys = await deriveShareKeys(fromBase64Url(key), pin);
    expect(keys.authHash).toBe(share.meta.authHash);
    const document = await openJson(keys.encKey, share.blob, DOCUMENT_AAD);
    share.opens.push(1000);
    share.answer = toBase64Url(await sealJson(keys.encKey, { v: 1, submittedAt: 5, ...value }, ANSWER_AAD));
    share.answeredAt = 2000;
    share.status = 'answered';
    return document;
  };
  return { relay, shares, answer, failNext };
};

const createHarness = async ({ dataDir, relayFake = createFakeRelay(), available = () => true, allowed = () => true, postSynthetic = vi.fn(async () => {}), failSaves = () => false, onAnswerDelivered = vi.fn() } = {}) => {
  const directory = dataDir ?? await fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-share-pages-'));
  if (!dataDir) directories.push(directory);
  const diskStore = createSharePageStore({ fsPromises: fs, path, dataDir: directory });
  const store = {
    ...diskStore,
    save: async (group, archive) => {
      if (await failSaves(group)) throw new Error('disk full');
      return diskStore.save(group, archive);
    },
  };
  const broadcast = vi.fn();
  const heartbeats = new Map();
  const setIntervalImpl = (callback, delay) => {
    const handle = { unref() {} };
    heartbeats.set(handle, { callback, delay });
    return handle;
  };
  let clock = new Date(2026, 10, 13, 17, 0).getTime();
  const runtime = createSharePagesRuntime({
    crypto,
    store,
    relay: relayFake.relay,
    postSynthetic,
    onAnswerDelivered,
    broadcast,
    isAvailable: available,
    isRelayBaseAllowed: allowed,
    resolveRelayBase: async () => BASE,
    now: () => clock,
    sleep: async () => {},
    setIntervalImpl,
    clearIntervalImpl: (handle) => heartbeats.delete(handle),
    logger: { warn: () => {} },
  });
  return { runtime, store, broadcast, postSynthetic, onAnswerDelivered, relayFake, directory, heartbeats, advance: (ms) => { clock += ms; } };
};

const share = (input) => parseShareRequest({ recipients: ['Юля', 'Denis'], ...input });

describe('parseShareRequest', () => {
  it('reads the documented shape, JSON text of it, and fields sent as text', () => {
    expect(parseShareRequest('{"recipients":[" Yulia "],"expectAnswer":false}')).toEqual({
      recipients: [{ label: 'Yulia', email: null }], summary: null, expectAnswer: false, expiresInHours: undefined, message: null, plan: null,
    });
    expect(parseShareRequest({ recipients: 'Yulia' }).recipients).toEqual([{ label: 'Yulia', email: null }]);
    const two = [{ label: 'Yulia', email: null }, { label: 'Denis', email: null }];
    expect(parseShareRequest({ recipients: 'Yulia\n Denis \n\n' }).recipients).toEqual(two);
    expect(parseShareRequest({ recipients: '[" Yulia ", "Denis"]' }).recipients).toEqual(two);
    expect(parseShareRequest({ recipients: 'Yulia', expectAnswer: 'false', expiresInHours: '4' })).toMatchObject({ expectAnswer: false, expiresInHours: 4 });
    expect(parseShareRequest({ recipients: 'Yulia', expectAnswer: 'False' }).expectAnswer).toBe(false);
    expect(parseShareRequest({ recipients: 'Yulia', expectAnswer: 'TRUE' }).expectAnswer).toBe(true);
    expect(() => parseShareRequest({ recipients: 'Yulia', expectAnswer: 'yes' })).toThrow(/expectAnswer must be a boolean/);
  });

  it('reads emails, a message and a plan', () => {
    expect(parseShareRequest({ recipients: ['Yulia <Yulia@Example.com>', 'denis@example.com', 'Olha'], message: ' Hi ' })).toMatchObject({
      recipients: [{ label: 'Yulia', email: 'yulia@example.com' }, { label: 'denis@example.com', email: 'denis@example.com' }, { label: 'Olha', email: null }],
      message: 'Hi',
      plan: null,
    });
    expect(parseShareRequest({ recipients: ['Y'], plan: { steps: [{ title: 'One' }, { id: 'x', title: 'Two', detail: 'More' }] } }).plan).toEqual([
      { id: 's1', title: 'One', detail: null }, { id: 'x', title: 'Two', detail: 'More' },
    ]);
    expect(() => parseShareRequest({ recipients: ['Y'], plan: { steps: [{ id: 'a', title: 'One' }, { id: 'a', title: 'Two' }] } })).toThrow(/twice/);
    expect(() => parseShareRequest({ recipients: ['Y'], plan: { steps: [] } })).toThrow(/1 to 60 steps/);
    expect(() => parseShareRequest({ recipients: ['Y'], message: 'x'.repeat(20_001) })).toThrow(/at most 20000/);
    expect(() => parseShareRequest({ recipients: ['a@b.co', 'A <a@b.co>'] })).toThrow(/twice/);
  });

  it('refuses no one, too many, a name twice, and a bad expiry', () => {
    expect(() => parseShareRequest({ recipients: [] })).toThrow(/recipients is required/);
    expect(() => parseShareRequest({ recipients: ' \n ' })).toThrow(/recipients is required/);
    expect(() => parseShareRequest({ recipients: '[Yulia' })).toThrow(/recipients is required/);
    expect(() => parseShareRequest({ recipients: 'Y', expiresInHours: '0' })).toThrow(/at least 1/);
    expect(() => parseShareRequest({ recipients: Array.from({ length: 11 }, (_, index) => `P${index}`) })).toThrow(/limit is 10/);
    expect(() => parseShareRequest({ recipients: ['Yulia', 'yulia'] })).toThrow(/twice/);
    expect(() => parseShareRequest({ recipients: ['Y'], expiresInHours: 0 })).toThrow(/at least 1/);
    expect(() => parseShareRequest({ recipients: ['x'.repeat(61)] })).toThrow(/longer than 60/);
  });
});

describe('share pages runtime', () => {
  it('runs the heartbeat only while a share is live, including after restart', async () => {
    const first = await createHarness();
    await first.runtime.start();
    expect(first.heartbeats.size).toBe(0);
    const publish = async (runtime, callId) => {
      await runtime.createGroup({ sessionId: 'ses_1', callId, title: 'Review', share: share({ recipients: ['Denis'] }) });
      await runtime.uploadDocument('ses_1', callId, { html: '<p>Review</p>' });
    };
    await publish(first.runtime, 'call_1');
    expect([...first.heartbeats.values()].map(({ delay }) => delay)).toEqual([15_000]);

    const { runtime, relayFake, heartbeats, advance } = await createHarness({ dataDir: first.directory, relayFake: first.relayFake });
    await runtime.start();
    expect(heartbeats.size).toBe(1);
    expect(relayFake.relay.states).toHaveBeenCalledTimes(1);
    advance(46_000);
    await [...heartbeats.values()][0].callback();
    expect(relayFake.relay.states).toHaveBeenCalledTimes(2);
    await runtime.cancelRecipient('ses_1', 'call_1', 'r1');
    expect(heartbeats.size).toBe(0);
    await publish(runtime, 'call_2');
    expect(heartbeats.size).toBe(1);
  });

  it('keeps checking a live share if saving its expiry fails during a heartbeat', async () => {
    const savingExpiry = Promise.withResolvers();
    const finishSave = Promise.withResolvers();
    const { runtime, heartbeats, relayFake, advance } = await createHarness({
      failSaves: async (group) => {
        if (group.recipients[0].status !== 'expired') return false;
        savingExpiry.resolve();
        return finishSave.promise;
      },
    });
    await runtime.createGroup({ sessionId: 's', callId: 'c', title: 'Review', share: share({ recipients: ['Denis'] }) });
    await runtime.uploadDocument('s', 'c', { html: '<p>Review</p>' });
    const [remote] = relayFake.shares.values();
    remote.status = 'expired';
    const poll = runtime.poll();
    await savingExpiry.promise;
    await [...heartbeats.values()][0].callback();
    finishSave.resolve(true);
    await poll;
    expect(heartbeats.size).toBe(1);
    expect((await runtime.getGroup('s', 'c')).recipients[0].status).toBe('open');
    remote.status = 'open';
    advance(60_000);
    await [...heartbeats.values()][0].callback();
    expect(relayFake.relay.states).toHaveBeenCalledTimes(2);
  });

  it('uploads one sealed page per recipient, delivers an answer into the session, and closes it', async () => {
    const harness = await createHarness();
    const { runtime, relayFake, postSynthetic, broadcast } = harness;

    const created = await runtime.createGroup({ sessionId: 'ses_1', callId: 'call_1', title: 'Schema', share: share() });
    // Fri 17:00 + two working days.
    expect(created).toEqual({
      recipients: [{ label: 'Юля', status: 'preparing' }, { label: 'Denis', status: 'preparing' }],
      expiresAt: new Date(2026, 10, 17, 17, 0).getTime(),
    });
    const preparing = await runtime.getGroup('ses_1', 'call_1');
    expect(preparing.documentState).toBe('preparing');
    expect(preparing.recipients.map(({ status, link, pin }) => ({ status, link, pin }))).toEqual([
      { status: 'preparing', link: null, pin: null },
      { status: 'preparing', link: null, pin: null },
    ]);

    const uploaded = await runtime.uploadDocument('ses_1', 'call_1', { html: '<p>Pick</p>', title: 'Schema' });
    expect(uploaded.documentState).toBe('ready');
    expect(uploaded.recipients.every(({ status, link, pin }) => status === 'open' && link.includes('#') && /^\d{6}$/.test(pin))).toBe(true);
    expect(relayFake.relay.create.mock.calls[0][2]).toMatchObject({ kind: 'questionnaire', wantsAnswer: true, expiresAt: created.expiresAt });
    expect(await runtime.preview('ses_1', 'call_1')).toEqual({ html: '<p>Pick</p>' });
    await expect(runtime.uploadDocument('ses_1', 'call_1', { html: '<p>Pick</p>' })).rejects.toMatchObject({ statusCode: 409 });

    const [yulia] = uploaded.recipients;
    expect(await relayFake.answer(yulia.link, yulia.pin, { data: { pick: 'B' }, summary: 'Picked B' })).toEqual({ v: 1, title: 'Schema', html: '<p>Pick</p>' });

    await runtime.poll();

    expect(postSynthetic).toHaveBeenCalledTimes(1);
    const [sessionId, message] = postSynthetic.mock.calls[0];
    expect(sessionId).toBe('ses_1');
    expect(message).toMatchObject({
      delivery: 'steer',
      resume: true,
      metadata: { source: 'openchamber-share-answer', callId: 'call_1', recipientId: 'r1', label: 'Юля', title: 'Schema' },
    });
    expect(message.id).toMatch(/^msg_/);
    expect(message.text).toContain('<openchamber-share-answer from="Юля" verified="false" page="Schema">');
    expect(message.text).toContain('Summary: "Picked B"');
    expect(message.text).toContain('Data: {"pick":"B"}');
    expect(message.text).not.toContain(yulia.pin);

    const after = await runtime.getGroup('ses_1', 'call_1');
    expect(after.recipients[0]).toMatchObject({ status: 'answered', answeredAt: 2000, answerSummary: 'Picked B', opens: [1000] });
    expect(after.recipients[1].status).toBe('open');
    expect(relayFake.relay.close).toHaveBeenCalledWith(BASE, yulia.link.split('/p/')[1].split('#')[0]);
    expect(broadcast).toHaveBeenCalledWith({ type: 'openchamber:share-page', properties: { sessionId: 'ses_1', callId: 'call_1' } });

    // Delivered once: the next poll sends nothing again.
    await runtime.poll();
    expect(postSynthetic).toHaveBeenCalledTimes(1);
  });

  it('keeps going past one failed upload and retries it on the next document post', async () => {
    const { runtime, relayFake } = await createHarness();
    await runtime.createGroup({ sessionId: 'ses_1', callId: 'call_2', title: 'T', share: share({ expectAnswer: false }) });
    relayFake.failNext.add('create');

    const first = await runtime.uploadDocument('ses_1', 'call_2', { html: '<p>A</p>' });
    expect(first.recipients.map(({ status }) => status)).toEqual(['failed', 'open']);
    expect(first.recipients[0].error).toContain('503');

    const second = await runtime.uploadDocument('ses_1', 'call_2', { html: '<p>ignored, the first page is kept</p>' });
    expect(second.recipients.map(({ status }) => status)).toEqual(['open', 'open']);
    expect(relayFake.relay.create.mock.calls.at(-1)[2]).toMatchObject({ kind: 'page', wantsAnswer: false });
    expect(await runtime.preview('ses_1', 'call_2')).toEqual({ html: '<p>A</p>' });
  });

  it('seals the document title and source for every recipient, including a retried one', async () => {
    const { runtime, relayFake } = await createHarness();
    await runtime.createGroup({ sessionId: 'ses_1', callId: 'call_src', title: 'Page', share: share() });
    relayFake.failNext.add('create');
    const source = { format: 'html', text: '<h1>Q3</h1>', summary: 'Q3 numbers' };
    const first = await runtime.uploadDocument('ses_1', 'call_src', { title: 'Q3 Budget', html: '<p>A</p>', source: { ...source, extra: 1 } });
    const second = await runtime.uploadDocument('ses_1', 'call_src', { html: '<p>B</p>' });
    for (const recipient of [first.recipients[1], second.recipients[0]]) {
      const [url, key] = recipient.link.split('#');
      const keys = await deriveShareKeys(fromBase64Url(key), recipient.pin);
      const document = await openJson(keys.encKey, relayFake.shares.get(url.split('/p/')[1]).blob, DOCUMENT_AAD);
      expect(document).toEqual({ v: 1, title: 'Q3 Budget', html: '<p>A</p>', source });
    }
  });

  it('withdraws a link, and keeps an answer that already arrived instead', async () => {
    const { runtime, relayFake } = await createHarness();
    await runtime.createGroup({ sessionId: 'ses_1', callId: 'call_3', title: 'T', share: share() });
    const { recipients } = await runtime.uploadDocument('ses_1', 'call_3', { html: '<p>A</p>' });

    const cancelled = await runtime.cancelRecipient('ses_1', 'call_3', 'r2');
    expect(cancelled.recipients[1].status).toBe('cancelled');

    await relayFake.answer(recipients[0].link, recipients[0].pin, { data: 1, summary: 'yes' });
    await expect(runtime.cancelRecipient('ses_1', 'call_3', 'r1')).rejects.toMatchObject({ statusCode: 409 });
    expect((await runtime.getGroup('ses_1', 'call_3')).recipients[0].status).toBe('answered');
  });

  it('keeps an answer pending across a restart and a 404 refusal until OpenCode accepts it', async () => {
    const failing = vi.fn(async () => { throw Object.assign(new Error('down'), { status: 503 }); });
    const first = await createHarness({ postSynthetic: failing });
    await first.runtime.createGroup({ sessionId: 'ses_1', callId: 'call_4', title: 'T', share: share({ recipients: ['Yulia'] }) });
    const { recipients } = await first.runtime.uploadDocument('ses_1', 'call_4', { html: '<p>A</p>' });
    expect(await first.runtime.hasPendingAnswer('ses_1')).toBe(true);
    expect(await first.runtime.hasPendingAnswer('ses_unrelated')).toBe(false);
    await first.relayFake.answer(recipients[0].link, recipients[0].pin, { data: null, summary: 'ok' });
    await first.runtime.poll();
    expect(failing).toHaveBeenCalledTimes(4);
    const messageId = failing.mock.calls[0][1].id;

    const postSynthetic = vi.fn().mockRejectedValueOnce(Object.assign(new Error('refused'), { status: 404 })).mockResolvedValue(undefined);
    const second = await createHarness({ dataDir: first.directory, relayFake: first.relayFake, postSynthetic });
    await second.runtime.start();
    expect(postSynthetic).toHaveBeenCalledTimes(1);
    expect(postSynthetic.mock.calls[0][1].id).toBe(messageId);
    const id = shareGroupId(crypto, 'ses_1', 'call_4');
    expect((await second.store.get(id)).recipients[0]).toMatchObject({ delivery: { delivered: false }, relayClosed: false });
    expect(await second.runtime.hasPendingAnswer('ses_1')).toBe(true);
    await second.runtime.poll();
    expect(postSynthetic.mock.calls[1][1].id).toBe(messageId);
    const group = await second.store.get(id);
    expect(group.recipients[0]).toMatchObject({ delivery: { delivered: true }, relayClosed: true });
    expect(await second.runtime.hasPendingAnswer('ses_1')).toBe(false);
  });

  it('reconciles a transient 409 on the same ID and rotates once on a genuine 409 conflict', async () => {
    const failing = vi.fn(async () => { throw Object.assign(new Error('down'), { status: 503 }); });
    const first = await createHarness({ postSynthetic: failing });
    await first.runtime.createGroup({ sessionId: 'ses_1', callId: 'call_409', title: 'T', share: share({ recipients: ['Yulia'] }) });
    const { recipients } = await first.runtime.uploadDocument('ses_1', 'call_409', { html: '<p>A</p>' });
    await first.relayFake.answer(recipients[0].link, recipients[0].pin, { data: null, summary: 'ok' });
    await first.runtime.poll();
    const conflictingId = failing.mock.calls[0][1].id;

    const posted = [];
    const postSynthetic = vi.fn(async (_sessionId, body) => {
      posted.push(body.id);
      if (body.id === conflictingId) throw Object.assign(new Error('conflict'), { status: 409 });
    });
    const second = await createHarness({ dataDir: first.directory, relayFake: first.relayFake, postSynthetic });
    await second.runtime.start();
    const id = shareGroupId(crypto, 'ses_1', 'call_409');
    expect(posted).toHaveLength(3);
    expect(posted.slice(0, 2)).toEqual([conflictingId, conflictingId]);
    expect(posted[2]).not.toBe(conflictingId);
    expect((await second.store.get(id)).recipients[0]).toMatchObject({ delivery: { delivered: true, messageId: posted[2] }, relayClosed: true });
    expect(second.onAnswerDelivered).toHaveBeenCalledTimes(1);
  });

  it('refuses to share while unavailable, and does not reach a relay it may not use', async () => {
    const off = await createHarness({ available: () => false });
    await expect(off.runtime.createGroup({ sessionId: 's', callId: 'c', title: 'T', share: share() }))
      .rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });

    let allowed = true;
    const harness = await createHarness({ allowed: () => allowed });
    await harness.runtime.createGroup({ sessionId: 's', callId: 'c', title: 'T', share: share() });
    allowed = false;
    await expect(harness.runtime.uploadDocument('s', 'c', { html: '<p>A</p>' })).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode', sent: false });
    await harness.runtime.poll();
    expect(harness.relayFake.relay.create).not.toHaveBeenCalled();
    expect(harness.relayFake.relay.states).not.toHaveBeenCalled();
  });

  it('tells a page that went out before sharing turned off from one that never did', async () => {
    let available = true;
    const harness = await createHarness({ available: () => available });
    await harness.runtime.createGroup({ sessionId: 's', callId: 'sent', title: 'T', share: share({ recipients: ['A'] }) });
    await harness.runtime.uploadDocument('s', 'sent', { html: '<p>A</p>' });
    await harness.runtime.createGroup({ sessionId: 's', callId: 'never', title: 'T', share: share({ recipients: ['A'] }) });
    await harness.runtime.createGroup({ sessionId: 's', callId: 'failed', title: 'T', share: share({ recipients: ['A'] }) });
    harness.relayFake.failNext.add('create');
    await harness.runtime.uploadDocument('s', 'failed', { html: '<p>A</p>' });
    await harness.runtime.resendRecipient('s', 'sent', 'r1');
    available = false;
    await expect(harness.runtime.getGroup('s', 'failed')).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode', sent: false });
    await expect(harness.runtime.getGroup('s', 'sent')).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode', sent: true });
    await expect(harness.runtime.getGroup('s', 'never')).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode', sent: false });
  });

  it('marks a share the relay reports expired, and an upload too late as expired', async () => {
    const { runtime, relayFake, advance } = await createHarness();
    await runtime.createGroup({ sessionId: 's', callId: 'late', title: 'T', share: share({ recipients: ['A'], expiresInHours: 1 }) });
    advance(58 * 60_000);
    await expect(runtime.uploadDocument('s', 'late', { html: '<p>A</p>' })).rejects.toMatchObject({ statusCode: 409 });
    expect((await runtime.getGroup('s', 'late')).recipients[0].status).toBe('expired');

    await runtime.createGroup({ sessionId: 's', callId: 'ok', title: 'T', share: share({ recipients: ['A'] }) });
    await runtime.uploadDocument('s', 'ok', { html: '<p>A</p>' });
    [...relayFake.shares.values()].at(-1).status = 'expired';
    await runtime.poll();
    expect((await runtime.getGroup('s', 'ok')).recipients[0].status).toBe('expired');
  });
});

describe('share pages runtime races', () => {
  it('keeps the delivery a cancel minted when a poll read the share before that cancel took the answer', async () => {
    const harness = await createHarness();
    const { runtime, relayFake, postSynthetic } = harness;
    await runtime.createGroup({ sessionId: 's', callId: 'race', title: 'T', share: share({ recipients: ['A'] }) });
    const { recipients } = await runtime.uploadDocument('s', 'race', { html: '<p>A</p>' });
    await relayFake.answer(recipients[0].link, recipients[0].pin, { data: 1, summary: 'yes' });

    // The poll's state read resolves only after the cancel recorded the answer.
    let releaseStates;
    const statesGate = new Promise((resolve) => { releaseStates = resolve; });
    const realStates = relayFake.relay.states.getMockImplementation();
    relayFake.relay.states.mockImplementationOnce(async (...args) => {
      const states = await realStates(...args);
      await statesGate;
      return states;
    });
    const polling = runtime.poll();
    await expect(runtime.cancelRecipient('s', 'race', 'r1')).rejects.toMatchObject({ statusCode: 409 });
    const minted = (await harness.store.get(shareGroupId(crypto, 's', 'race'))).recipients[0].delivery.messageId;
    releaseStates();
    await polling;
    await runtime.poll();

    expect(postSynthetic).toHaveBeenCalledTimes(1);
    // A retry after a lost response must reuse the id OpenCode may already hold.
    expect(postSynthetic.mock.calls[0][1].id).toBe(minted);
  });
});

describe('share pages runtime review fixes', () => {
  it('keeps an answer submitted between the cancel\'s read and its close, and delivers it', async () => {
    const { runtime, relayFake, postSynthetic } = await createHarness();
    await runtime.createGroup({ sessionId: 's', callId: 'late-answer', title: 'T', share: share({ recipients: ['A'] }) });
    const { recipients } = await runtime.uploadDocument('s', 'late-answer', { html: '<p>A</p>' });
    const realStates = relayFake.relay.states.getMockImplementation();
    relayFake.relay.states.mockImplementationOnce(async (...args) => {
      const states = await realStates(...args);
      await relayFake.answer(recipients[0].link, recipients[0].pin, { data: { pick: 'B' }, summary: 'Picked B' });
      return states;
    });

    await expect(runtime.cancelRecipient('s', 'late-answer', 'r1')).rejects.toMatchObject({ statusCode: 409 });
    expect((await runtime.getGroup('s', 'late-answer')).recipients[0]).toMatchObject({ status: 'answered', answerSummary: 'Picked B' });
    await runtime.poll();
    expect(postSynthetic).toHaveBeenCalledTimes(1);
    expect(postSynthetic.mock.calls[0][1].text).toContain('Data: {"pick":"B"}');
  });

  it('delivers nothing while the answer and its message id are not on disk', async () => {
    let failing = false;
    const harness = await createHarness({ failSaves: () => failing });
    const { runtime, relayFake, postSynthetic, store } = harness;
    await runtime.createGroup({ sessionId: 's', callId: 'disk', title: 'T', share: share({ recipients: ['A'] }) });
    const { recipients } = await runtime.uploadDocument('s', 'disk', { html: '<p>A</p>' });
    await relayFake.answer(recipients[0].link, recipients[0].pin, { data: 1, summary: 'yes' });

    failing = true;
    await runtime.poll();
    expect(postSynthetic).not.toHaveBeenCalled();
    expect(relayFake.relay.close).not.toHaveBeenCalled();
    const inMemory = (await store.get(shareGroupId(crypto, 's', 'disk'))).recipients[0];
    expect(inMemory).toMatchObject({ status: 'open', answer: null, delivery: null });

    failing = false;
    await runtime.poll();
    expect(postSynthetic).toHaveBeenCalledTimes(1);
    const onDisk = JSON.parse(await fs.readFile(path.join(harness.directory, 'share-pages', `${shareGroupId(crypto, 's', 'disk')}.json`), 'utf8'));
    expect(postSynthetic.mock.calls[0][1].id).toBe(onDisk.recipients[0].delivery.messageId);
  });

  it('finishes uploads a restart interrupted, from the stored document', async () => {
    const first = await createHarness();
    await first.runtime.createGroup({ sessionId: 's', callId: 'resume', title: 'T', share: share() });
    // What a crash right after the document was stored leaves on disk.
    const group = await first.store.get(shareGroupId(crypto, 's', 'resume'));
    await first.store.saveDocument(group.id, '<p>stored</p>');
    group.documentState = 'ready';
    await first.store.save(group);

    const second = await createHarness({ dataDir: first.directory });
    await second.runtime.start();
    const view = await second.runtime.getGroup('s', 'resume');
    expect(view.recipients.map(({ status }) => status)).toEqual(['open', 'open']);
    expect(await second.relayFake.answer(view.recipients[0].link, view.recipients[0].pin, { data: null, summary: '' })).toMatchObject({ html: '<p>stored</p>' });
  });

  it('lists everyone still to answer across sessions, until they answer, are cancelled or dismissed', async () => {
    const { runtime, relayFake, advance } = await createHarness();
    await runtime.createGroup({ sessionId: 's1', callId: 'a', title: 'Schema', share: share() });
    advance(5_000);
    const a = await runtime.uploadDocument('s1', 'a', { html: '<p>A</p>' });
    expect(a.recipients[0].sentAt).toBe(a.createdAt + 5_000);
    advance(60_000);
    await runtime.createGroup({ sessionId: 's2', callId: 'b', title: 'Budget', share: share({ recipients: ['Olena'] }) });
    const b = await runtime.uploadDocument('s2', 'b', { html: '<p>B</p>' });
    await runtime.createGroup({ sessionId: 's2', callId: 'read', title: 'FYI', share: share({ recipients: ['Olena'], expectAnswer: false }) });
    await runtime.uploadDocument('s2', 'read', { html: '<p>C</p>' });
    await runtime.setArchived('s1', 'a', true);

    const first = await runtime.listWaiting();
    expect(first.pages.map(({ title, recipients }) => [title, recipients.map(({ label }) => label)])).toEqual([
      ['Budget', ['Olena']],
      ['Schema', ['Юля', 'Denis']],
    ]);
    expect(first.pages[1].recipients[0]).toMatchObject({ delivery: 'link', status: 'open', link: a.recipients[0].link, pin: a.recipients[0].pin });

    await relayFake.answer(a.recipients[0].link, a.recipients[0].pin, { data: 1, summary: 'yes' });
    await runtime.poll();
    await runtime.cancelRecipient('s1', 'a', 'r2');
    expect((await runtime.listWaiting()).pages.map(({ title }) => title)).toEqual(['Budget']);

    advance(5 * 24 * 60 * 60_000);
    const shareId = b.recipients[0].link.split('/p/')[1].split('#')[0];
    relayFake.shares.get(shareId).status = 'expired';
    await runtime.poll();
    expect((await runtime.listWaiting()).pages[0].recipients[0]).toMatchObject({ label: 'Olena', status: 'expired' });
    await expect(runtime.cancelRecipient('s2', 'b', 'r1')).rejects.toMatchObject({ statusCode: 409 });
    await expect(runtime.dismissRecipient('s1', 'a', 'r1')).rejects.toMatchObject({ statusCode: 409 });
    const dismissed = await runtime.dismissRecipient('s2', 'b', 'r1');
    expect(dismissed.recipients[0].status).toBe('expired');
    expect((await runtime.listWaiting()).pages).toEqual([]);
    await runtime.createGroup({ sessionId: 's2', callId: 'draft', title: 'Draft', share: share({ message: 'Unsent' }) });
    const { pages } = await runtime.listSent();
    expect(pages.map(({ title }) => title)).toEqual(['Draft', 'Budget', 'FYI', 'Schema']);
    expect(pages[0].recipients[0]).toMatchObject({ status: 'draft', sentAt: null });
    expect(JSON.stringify(pages)).not.toContain('Unsent');
    expect(pages[1].recipients[0].status).toBe('expired');
    expect(pages[2].expectAnswer).toBe(false);
    expect(pages[3]).toMatchObject({ archivedAt: expect.any(Number), recipients: [
      { status: 'answered', delivered: true, answeredAt: 2000, openedAt: 1000 }, { status: 'cancelled' },
    ] });
    expect(JSON.stringify(pages)).not.toContain('yes');
    const detail = await runtime.getGroup('s1', 'a');
    expect(detail.recipients[0].answer).toEqual({ summary: 'yes', data: 1, submittedAt: 5 });
  });

  it('resends a new link and PIN with a fresh lifetime, withdrawing the old one unless it was answered', async () => {
    const { runtime, relayFake, advance } = await createHarness();
    await runtime.createGroup({ sessionId: 's', callId: 'again', title: 'T', share: share() });
    const before = await runtime.uploadDocument('s', 'again', { html: '<p>A</p>' });
    advance(60 * 60_000);

    const after = await runtime.resendRecipient('s', 'again', 'r1');
    const [old, fresh] = [before.recipients[0], after.recipients[0]];
    expect(fresh.status).toBe('open');
    expect(fresh.link).not.toBe(old.link);
    expect(fresh.expiresAt).toBeGreaterThan(before.expiresAt);
    expect(after.recipients[1].expiresAt).toBe(before.expiresAt);
    const oldId = old.link.split('/p/')[1].split('#')[0];
    expect(relayFake.shares.get(oldId)).toMatchObject({ status: 'cancelled', closed: true });
    expect(await relayFake.answer(fresh.link, fresh.pin, { data: null, summary: '' })).toMatchObject({ html: '<p>A</p>' });

    await relayFake.answer(after.recipients[1].link, after.recipients[1].pin, { data: 2, summary: 'no' });
    await expect(runtime.resendRecipient('s', 'again', 'r2')).rejects.toMatchObject({ statusCode: 409 });
    expect((await runtime.getGroup('s', 'again')).recipients[1].status).toBe('answered');
  });

  it('refuses every card route once sharing is unavailable or its relay no longer allowed', async () => {
    let available = true;
    let allowed = true;
    const { runtime } = await createHarness({ available: () => available, allowed: () => allowed });
    await runtime.createGroup({ sessionId: 's', callId: 'ent', title: 'T', share: share() });
    await runtime.uploadDocument('s', 'ent', { html: '<p>A</p>' });
    for (const flip of [() => { available = false; }, () => { available = true; allowed = false; }]) {
      flip();
      if (available) expect(await runtime.listSent()).toEqual({ pages: [] });
      else await expect(runtime.listSent()).rejects.toMatchObject({ statusCode: 403 });
      for (const call of [
        () => runtime.setArchived('s', 'ent', true),
        () => runtime.getGroup('s', 'ent'),
        () => runtime.preview('s', 'ent'),
        () => runtime.cancelRecipient('s', 'ent', 'r1'),
        () => runtime.resendRecipient('s', 'ent', 'r1'),
        () => runtime.uploadDocument('s', 'ent', { html: '<p>A</p>' }),
      ]) {
        await expect(call()).rejects.toMatchObject({ statusCode: 403, code: 'enterprise_mode' });
      }
    }
  });
});

describe('share pages runtime notification hook', () => {
  it('reports each answer OpenCode admitted once, and none for a 409 replay', async () => {
    const first = await createHarness();
    await first.runtime.createGroup({ sessionId: 's', callId: 'n', title: 'Schema', share: share({ recipients: ['A'] }) });
    const { recipients } = await first.runtime.uploadDocument('s', 'n', { html: '<p>A</p>' });
    await first.relayFake.answer(recipients[0].link, recipients[0].pin, { data: 1, summary: 'yes' });
    await first.runtime.poll();
    await first.runtime.poll();
    expect(first.onAnswerDelivered).toHaveBeenCalledTimes(1);
    expect(first.onAnswerDelivered).toHaveBeenCalledWith({ sessionId: 's', label: 'A', title: 'Schema', summary: 'yes' });

    const replay = await createHarness({ postSynthetic: vi.fn(async () => { throw Object.assign(new Error('dup'), { status: 409 }); }) });
    await replay.runtime.createGroup({ sessionId: 's', callId: 'n', title: 'Schema', share: share({ recipients: ['A'] }) });
    const second = await replay.runtime.uploadDocument('s', 'n', { html: '<p>A</p>' });
    await replay.relayFake.answer(second.recipients[0].link, second.recipients[0].pin, { data: 1, summary: 'yes' });
    await replay.runtime.poll();
    expect(replay.onAnswerDelivered).not.toHaveBeenCalled();
  });
});
