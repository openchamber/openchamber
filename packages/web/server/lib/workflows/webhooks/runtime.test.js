import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { createSavedWorkflows } from '../saved.js';
import { createWorkflowTriggers } from '../triggers/runtime.js';
import { createTriggerStore, triggerKeyOf } from '../triggers/store.js';
import { createWorkflowWebhooks } from './runtime.js';
import { createWebhookStore } from './store.js';

const GITHUB = "export const meta = { name: 'on-pr', description: 'On a pull request', triggers: [{ webhook: 'github', events: ['pull_request.opened'], readOnly: true }] }\nreturn args.trigger\n";
const LINEAR = "export const meta = { name: 'on-issue', description: 'On an issue', triggers: [{ webhook: 'linear' }] }\nreturn args.trigger\n";

const folders = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => fs.rm(folder, { recursive: true, force: true })));
});

// The relay's side of the mailbox contract (openchamber-website apps/relay/src/hooks/crypto.ts).
const sealForHost = async (hostPublicJwk, receivedAt, headers, body, aad) => {
  const subtle = globalThis.crypto.subtle;
  const hostPublic = await subtle.importKey('jwk', hostPublicJwk, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ephemeral = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const ephemeralRaw = new Uint8Array(await subtle.exportKey('raw', ephemeral.publicKey));
  const shared = await subtle.deriveBits({ name: 'ECDH', public: hostPublic }, ephemeral.privateKey, 256);
  const ikm = await subtle.importKey('raw', shared, 'HKDF', false, ['deriveKey']);
  const key = await subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: ephemeralRaw, info: new TextEncoder().encode('openchamber-hook-v1') }, ikm, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  const head = Buffer.from(JSON.stringify({ v: 1, receivedAt, headers }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(head.length);
  const iv = crypto.randomBytes(12);
  const sealed = Buffer.from(await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(aad) }, key, Buffer.concat([length, head, body])));
  return Buffer.concat([Buffer.from([1]), ephemeralRaw, iv, sealed]).toString('base64url');
};

const githubHeaders = (secret, body, { event = 'pull_request', delivery = 'delivery-1' } = {}) => ({
  'content-type': 'application/json',
  'x-github-event': event,
  'x-github-delivery': delivery,
  'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`,
});

const setup = async ({ openRuns = 0, blocked = false, openCodeUp = true, failStarts = 0 } = {}) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'wf-hooks-data-'));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'wf-hooks-project-'));
  folders.push(dataDir, directory);
  const started = [];
  const state = { open: openRuns, failStarts };
  const saved = createSavedWorkflows({ fsPromises: fs, path });
  const triggerStore = createTriggerStore({ fsPromises: fs, path, dataDir });
  let webhooks = null;
  const triggers = createWorkflowTriggers({
    store: triggerStore,
    webhookPayloads: { expand: (payload) => webhooks.payloads.expand(payload), release: (payload) => webhooks.payloads.release(payload) },
    saved,
    startRun: async (input) => {
      if (state.failStarts > 0) {
        state.failStarts -= 1;
        throw new Error('the run could not be saved');
      }
      started.push(input);
      return { runId: `wf_run${started.length}aaaaaaaa` };
    },
    openRuns: async () => state.open,
    isEnabled: async () => true,
    events: { has: async () => false, start: async () => {}, stop: async () => {}, stopRestored: async () => {} },
  });

  const encryption = await globalThis.crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const hostEncPubJwk = await globalThis.crypto.subtle.exportKey('jwk', encryption.publicKey);
  const relayState = { hooks: [], waiting: [], acked: [], dropped: {} };
  const relay = {
    serverId: async () => 'S'.repeat(43),
    sync: async (_base, _key, hooks) => {
      relayState.hooks = hooks;
      const pending = {};
      for (const event of relayState.waiting) pending[event.hookId] = (pending[event.hookId] ?? 0) + 1;
      const dropped = relayState.dropped;
      relayState.dropped = {};
      return { pending, dropped };
    },
    collect: async (_base, want) => relayState.waiting.filter((event) => want[event.hookId]),
    ack: async (_base, ids) => {
      relayState.acked.push(...ids);
      relayState.waiting = relayState.waiting.filter((event) => !ids.includes(event.id));
    },
  };
  webhooks = createWorkflowWebhooks({
    store: createWebhookStore({ fsPromises: fs, path, dataDir }),
    triggerStore,
    saved,
    fireWebhook: triggers.fireWebhook,
    isEnabled: async () => true,
    isBlocked: () => blocked,
    relay,
    relayBase: async () => 'https://relay.example.test',
    identity: async () => ({ hostEncPubJwk, hostEncPrivateKey: encryption.privateKey }),
    github: async () => { throw new Error('no GitHub here'); },
    isOwnReply: (_provider, json) => json?.comment?.body === 'own reply',
    timers: { setInterval: () => ({ unref() {} }), clearInterval: () => {} },
  });
  if (openCodeUp) await webhooks.start();
  const write = async (name, text) => {
    await fs.mkdir(path.join(directory, '.openchamber', 'workflows'), { recursive: true });
    await fs.writeFile(path.join(directory, '.openchamber', 'workflows', `${name}.js`), text);
  };
  const turnOn = async (name) => {
    const listed = (await triggers.describe(directory)).find((workflow) => workflow.name === name);
    await triggers.setEnabled({ directory, name, enabled: true, fingerprint: listed.fingerprint });
    await webhooks.onApprovalChanged(directory, name);
    await webhooks.poll();
    return (await webhooks.describe(directory)).get(name);
  };
  const hookId = async (name) => (await webhooks.describe(directory)).get(name).directPath.split('/').pop();
  const deliver = async (name, body, headers, via = 'direct') => webhooks.accept(await hookId(name), { headers, body: Buffer.from(body), receivedAt: Date.now() }, via);
  const relayDeliver = async (name, body, headers, { receivedAt = Date.now(), id = crypto.randomBytes(16).toString('base64url') } = {}) => {
    const hook = await hookId(name);
    relayState.waiting.push({ id, hookId: hook, receivedAt, blob: await sealForHost(hostEncPubJwk, receivedAt, headers, Buffer.from(body), `${'S'.repeat(43)}.${hook}.${id}`) });
    return id;
  };
  return { triggers, triggerStore, webhooks, started, state, write, turnOn, deliver, relayDeliver, relayState, directory, dataDir };
};

describe('workflow webhooks', () => {
  it('starts nothing before OpenCode answers: a direct delivery is told to come again and relay events stay there', async () => {
    const { write, deliver, webhooks, relayDeliver, relayState, started, triggers, directory } = await setup({ openCodeUp: false });
    await write('on-pr', GITHUB);
    const listed = (await triggers.describe(directory))[0];
    await triggers.setEnabled({ directory, name: 'on-pr', enabled: true, fingerprint: listed.fingerprint });
    await webhooks.onApprovalChanged(directory, 'on-pr');
    const { secret } = (await webhooks.describe(directory)).get('on-pr');
    const body = JSON.stringify({ action: 'opened' });
    expect(await deliver('on-pr', body, githubHeaders(secret, body))).toMatchObject({ status: 503, settled: false });
    await relayDeliver('on-pr', body, githubHeaders(secret, body, { delivery: 'late' }));
    await webhooks.poll();
    expect([started.length, relayState.waiting.length]).toEqual([0, 1]);
    await webhooks.start();
    await webhooks.poll();
    expect([started.length, relayState.waiting.length]).toEqual([1, 0]);
  });

  it('gives a turned-on workflow an address and a secret, and starts a read-only run with the body in args', async () => {
    const { write, turnOn, deliver, started, relayState } = await setup();
    await write('on-pr', GITHUB);
    const hook = await turnOn('on-pr');
    expect(hook.relayUrl).toMatch(/^https:\/\/relay\.example\.test\/h\/S{43}\/[A-Za-z0-9_-]{22}$/);
    expect(hook.secret).toMatch(/^[0-9a-f]{64}$/);
    expect(relayState.hooks).toEqual([{ id: hook.relayUrl.split('/').pop(), accepting: true }]);

    const body = JSON.stringify({ action: 'opened', number: 7 });
    const result = await deliver('on-pr', body, githubHeaders(hook.secret, body));
    expect(result).toMatchObject({ status: 202, body: { outcome: 'started' } });
    expect(started).toHaveLength(1);
    expect(started[0]).toMatchObject({ readOnly: true, trigger: { kind: 'webhook' } });
    expect(started[0].args.trigger).toMatchObject({ kind: 'webhook', provider: 'github', event: 'pull_request', action: 'opened', deliveryId: 'delivery-1', body: { action: 'opened', number: 7 } });
    // The signature never reaches the script.
    expect(started[0].args.trigger.headers['x-hub-signature-256']).toBeUndefined();
  });

  it('drops a repeated delivery id, refuses a bad signature, and answers a ping without a run', async () => {
    const { write, turnOn, deliver, started } = await setup();
    await write('on-pr', GITHUB);
    const { secret } = await turnOn('on-pr');
    const body = JSON.stringify({ action: 'opened' });
    expect((await deliver('on-pr', body, githubHeaders(secret, body))).status).toBe(202);
    expect(await deliver('on-pr', body, githubHeaders(secret, body))).toMatchObject({ status: 200, body: { outcome: 'duplicate' } });
    expect(await deliver('on-pr', body, githubHeaders('wrong-secret', body, { delivery: 'delivery-2' }))).toMatchObject({ status: 401, body: { outcome: 'refused' } });
    expect(await deliver('on-pr', '{"zen":"hi"}', githubHeaders(secret, '{"zen":"hi"}', { event: 'ping', delivery: 'p' }))).toMatchObject({ status: 200, body: { outcome: 'ping' } });
    expect(await deliver('on-pr', '{"action":"closed"}', githubHeaders(secret, '{"action":"closed"}', { delivery: 'delivery-3' }))).toMatchObject({ status: 202, body: { outcome: 'filtered' } });
    expect(started).toHaveLength(1);
  });

  it('does not start the workflow for a comment its own reply posted', async () => {
    const { write, turnOn, deliver, started } = await setup();
    await write('on-comment', "export const meta = { name: 'on-comment', description: 'On a comment', triggers: [{ webhook: 'github', events: ['issue_comment.created'] }] }\nreturn 1\n");
    const { secret } = await turnOn('on-comment');
    const own = JSON.stringify({ action: 'created', comment: { body: 'own reply' } });
    expect(await deliver('on-comment', own, githubHeaders(secret, own, { event: 'issue_comment', delivery: 'c-1' }))).toMatchObject({ status: 202, body: { outcome: 'filtered' } });
    const person = JSON.stringify({ action: 'created', comment: { body: 'a question' } });
    expect(await deliver('on-comment', person, githubHeaders(secret, person, { event: 'issue_comment', delivery: 'c-2' }))).toMatchObject({ status: 202, body: { outcome: 'started' } });
    expect(started).toHaveLength(1);
  });

  it('queues deliveries while runs are open, answers 429 when 20 wait, and starts a queued one when a run ends', async () => {
    const { write, turnOn, deliver, started, state, triggers, triggerStore, directory } = await setup({ openRuns: 1 });
    await write('on-pr', GITHUB);
    const { secret } = await turnOn('on-pr');
    const send = (index) => {
      const body = JSON.stringify({ action: 'opened', number: index });
      return deliver('on-pr', body, githubHeaders(secret, body, { delivery: `d-${index}` }));
    };
    for (let index = 0; index < 20; index += 1) expect((await send(index)).body.outcome).toBe('queued');
    expect(await send(20)).toMatchObject({ status: 429, body: { outcome: 'full' } });
    // The full one was not marked seen: the sender may deliver it again later.
    state.open = 0;
    await triggers.drain(triggerKeyOf(directory, 'on-pr'));
    expect(started.length).toBeGreaterThan(0);
    expect(started[0].args.trigger.body).toEqual({ action: 'opened', number: 0 });
    expect((await triggerStore.get(triggerKeyOf(directory, 'on-pr'))).queue).toHaveLength(0);
  });

  it('answers 503 without queueing once the file changed after it was turned on', async () => {
    const { write, turnOn, deliver, started } = await setup();
    await write('on-pr', GITHUB);
    const { secret } = await turnOn('on-pr');
    await write('on-pr', `${GITHUB}// edited\n`);
    const body = JSON.stringify({ action: 'opened' });
    expect(await deliver('on-pr', body, githubHeaders(secret, body))).toMatchObject({ status: 503, body: { outcome: 'outdated' } });
    expect(started).toHaveLength(0);
  });

  it('collects an event sealed on the relay, starts the run, and acknowledges it', async () => {
    const { write, turnOn, relayDeliver, webhooks, started, relayState } = await setup();
    await write('on-pr', GITHUB);
    const { secret } = await turnOn('on-pr');
    const body = JSON.stringify({ action: 'opened', number: 9 });
    const eventId = await relayDeliver('on-pr', body, githubHeaders(secret, body, { delivery: 'relay-1' }));
    await webhooks.poll();
    expect(started).toHaveLength(1);
    expect(started[0].args.trigger).toMatchObject({ via: 'relay', deliveryId: 'relay-1', body: { number: 9 } });
    expect(relayState.acked).toEqual([eventId]);
  });

  it('leaves an event on the relay when the queue is full, and shows events the relay dropped', async () => {
    const { write, turnOn, relayDeliver, webhooks, relayState, deliver, directory } = await setup({ openRuns: 1 });
    await write('on-pr', GITHUB);
    const { secret } = await turnOn('on-pr');
    for (let index = 0; index < 20; index += 1) {
      const body = JSON.stringify({ action: 'opened', number: index });
      await deliver('on-pr', body, githubHeaders(secret, body, { delivery: `d-${index}` }));
    }
    const body = JSON.stringify({ action: 'opened' });
    await relayDeliver('on-pr', body, githubHeaders(secret, body, { delivery: 'late' }));
    relayState.dropped = { [relayState.hooks[0].id]: 3 };
    await webhooks.poll();
    expect(relayState.waiting).toHaveLength(1);
    const { log } = (await webhooks.describe(directory)).get('on-pr');
    expect(log[0]).toMatchObject({ outcome: 'expired', reason: expect.stringContaining('3 events') });
  });

  it('needs the pasted secret for a service that makes its own, and checks its timestamp', async () => {
    const { write, turnOn, deliver, webhooks, directory, started } = await setup();
    await write('on-issue', LINEAR);
    const hook = await turnOn('on-issue');
    expect(hook).toMatchObject({ secret: null, secretFromService: true });
    const sign = (secret, body) => ({ 'linear-signature': crypto.createHmac('sha256', secret).update(body).digest('hex'), 'linear-delivery': crypto.randomUUID() });
    const fresh = JSON.stringify({ action: 'create', type: 'Issue', webhookTimestamp: Date.now() });
    expect(await deliver('on-issue', fresh, sign('lin_wh_secret', fresh))).toMatchObject({ status: 401, body: { reason: expect.stringContaining('No secret') } });
    await webhooks.setSecret({ directory, name: 'on-issue', secret: 'lin_wh_secret' });
    const stale = JSON.stringify({ action: 'create', type: 'Issue', webhookTimestamp: Date.now() - 10 * 60_000 });
    expect(await deliver('on-issue', stale, sign('lin_wh_secret', stale))).toMatchObject({ status: 401 });
    expect(await deliver('on-issue', fresh, sign('lin_wh_secret', fresh))).toMatchObject({ status: 202, body: { outcome: 'started' } });
    expect(started[0].args.trigger).toMatchObject({ event: 'Issue', action: 'create' });
  });

  it('replaces the address and secret at once, and refuses everything in enterprise mode without the policy key', async () => {
    const { write, turnOn, webhooks, directory } = await setup();
    await write('on-pr', GITHUB);
    const before = await turnOn('on-pr');
    await webhooks.rotate({ directory, name: 'on-pr' });
    const after = (await webhooks.describe(directory)).get('on-pr');
    expect(after.directPath).not.toBe(before.directPath);
    expect(after.secret).not.toBe(before.secret);
    const old = await webhooks.accept(before.directPath.split('/').pop(), { headers: {}, body: Buffer.from('{}'), receivedAt: Date.now() }, 'direct');
    expect(old.status).toBe(404);

    const blocked = await setup({ blocked: true });
    await blocked.write('on-pr', GITHUB);
    await blocked.turnOn('on-pr');
    expect(await blocked.deliver('on-pr', '{}', {})).toMatchObject({ status: 403, body: { code: 'enterprise_mode' } });
  });

  it('checks a signed timestamp against when the relay took the event, so a machine that slept still runs it', async () => {
    const { write, turnOn, relayDeliver, webhooks, directory, started } = await setup();
    await write('on-issue', LINEAR);
    await turnOn('on-issue');
    await webhooks.setSecret({ directory, name: 'on-issue', secret: 'lin_wh_secret' });
    const receivedAt = Date.now() - 3 * 60 * 60_000;
    const body = JSON.stringify({ action: 'create', type: 'Issue', webhookTimestamp: receivedAt });
    await relayDeliver('on-issue', body, { 'linear-signature': crypto.createHmac('sha256', 'lin_wh_secret').update(body).digest('hex'), 'linear-delivery': 'l-1' }, { receivedAt });
    await webhooks.poll();
    expect(started).toHaveLength(1);
  });

  it('runs a relay event without a delivery id once, even when the relay offers it again', async () => {
    const GENERIC = "export const meta = { name: 'any', description: 'Any sender', triggers: [{ webhook: 'generic' }] }\nreturn 1\n";
    const { write, turnOn, relayDeliver, webhooks, started, relayState } = await setup();
    await write('any', GENERIC);
    await turnOn('any');
    const id = await relayDeliver('any', '{"n":1}', {});
    const { blob, hookId, receivedAt } = relayState.waiting[0];
    await webhooks.poll();
    relayState.waiting.push({ id, hookId, receivedAt, blob });
    await webhooks.poll();
    expect(started).toHaveLength(1);
    expect(relayState.waiting).toHaveLength(0);
  });

  it('reads a GitHub delivery sent as a form, so its event filter and body work like JSON', async () => {
    const { write, turnOn, deliver, started } = await setup();
    await write('on-pr', GITHUB);
    const { secret } = await turnOn('on-pr');
    const form = (action, number) => `payload=${encodeURIComponent(JSON.stringify({ action, number }))}`;
    const headers = (body, delivery) => ({ ...githubHeaders(secret, body, { delivery }), 'content-type': 'application/x-www-form-urlencoded' });
    const closed = form('closed', 1);
    expect(await deliver('on-pr', closed, headers(closed, 'f-1'))).toMatchObject({ status: 202, body: { outcome: 'filtered' } });
    const opened = form('opened', 2);
    expect(await deliver('on-pr', opened, headers(opened, 'f-2'))).toMatchObject({ status: 202, body: { outcome: 'started' } });
    expect(started[0].args.trigger).toMatchObject({ action: 'opened', body: { action: 'opened', number: 2 } });
  });

  it('keeps a queued event when its run cannot be saved, and starts it on the next try', async () => {
    const { write, turnOn, deliver, started, state, triggers, triggerStore, directory } = await setup({ openRuns: 1 });
    await write('on-pr', GITHUB);
    const { secret } = await turnOn('on-pr');
    const body = JSON.stringify({ action: 'opened', number: 5 });
    expect((await deliver('on-pr', body, githubHeaders(secret, body))).body.outcome).toBe('queued');
    state.open = 0;
    state.failStarts = 1;
    await triggers.drain(triggerKeyOf(directory, 'on-pr'));
    expect(started).toHaveLength(0);
    expect((await triggerStore.get(triggerKeyOf(directory, 'on-pr'))).queue).toHaveLength(1);
    await triggers.drain(triggerKeyOf(directory, 'on-pr'));
    expect(started.map((run) => run.args.trigger.body.number)).toEqual([5]);
  });
});
