import crypto from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createEnvironmentStore } from '../environment/store.js';
import { createMachineFileSeal, openMachineFilePayload } from '../node-self/file-seal.js';
import { NODE_SECRET_ANSWER_CAPABILITY } from '../node-self/status.js';
import { createSavedSecrets, createSecretFiles, createSecretRequests } from '../openchamber-control/secret-request.js';
import { createSecretLeases } from '../openchamber-control/secret-run.js';
import { exportPublicKeyJwk, generateEcdhKeyPair } from '../relay/e2ee.js';
import { consumeRelayProof, relayProofHeaders } from '../relay/provenance.js';
import { deriveServerId } from '../relay/signing-key.js';
import { isSecureOrLocalConnection } from '../security/client-address.js';
import { registerHubSecretRoutes, registerMachineSecretRoutes, secretAnswerPurpose } from './secret-answer.js';

const NODE = 'a1b2c3d4e5f6';
const HUB_HEADER = 'x-fixture-hub';
const directories = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(directories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const machineIdentity = async () => {
  const signing = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const encryption = await generateEcdhKeyPair();
  return {
    serverId: deriveServerId({ crypto }, signing.publicKey.export({ format: 'jwk' })),
    hostEncPubJwk: await exportPublicKeyJwk(encryption.publicKey),
    hostEncPrivateKey: encryption.privateKey,
  };
};

// A hub and its machine in one process: the hub reaches the machine's app with its own token (here a header), as `requestNode` does.
const createStand = async ({ capabilities = [NODE_SECRET_ANSWER_CAPABILITY], live = { reach: 'online', status: { capabilities } }, demandStatus = async () => live.status, last = undefined } = {}) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-secret-answer-'));
  directories.push(directory);
  const events = new EventEmitter();
  const store = createEnvironmentStore({ filePath: path.join(directory, 'environment.json'), savesSecrets: true });
  const requests = createSecretRequests({
    isEnabled: async () => true,
    files: createSecretFiles({ directory: path.join(directory, 'secrets') }),
    onWaitChange: (change) => events.emit(change.type),
    leases: createSecretLeases(),
    saved: createSavedSecrets({ store, projectIdFor: async () => 'path_app' }),
  });
  const identity = await machineIdentity();

  const machine = express();
  registerMachineSecretRoutes(machine, express, {
    secrets: { secretFields: requests.fields, isSecretWaiting: requests.isWaiting, answerSecret: requests.answer, forgetSavedSecret: requests.forgetSaved },
    hubOf: async (req) => (req.get(HUB_HEADER) ? { hub: 'hub-server', hubLabel: 'Hub' } : null),
    openSealed: (sealed, purpose) => openMachineFilePayload(identity, sealed, purpose),
  });

  const sentToMachine = [];
  const hub = express();
  registerHubSecretRoutes(hub, express, {
    requestNode: async (_nodeId, { method, path: route, headers, body }) => {
      sentToMachine.push(body ? body.toString('utf8') : '');
      const call = request(machine)[method.toLowerCase()](route).set({ ...headers, [HUB_HEADER]: '1' });
      const answer = await (body ? call.send(body.toString('utf8')) : call);
      return { status: answer.status, body: Readable.from([Buffer.from(answer.text ?? '')]) };
    },
    prepareMachineFileSeal: async () => createMachineFileSeal(identity.serverId, identity.hostEncPubJwk),
    knownNodes: async () => [{ id: NODE, name: 'build-box', ...(last && { last }) }],
    liveOf: () => live,
    demandStatus,
    hubOf: async () => null,
    logger: { warn: () => undefined },
  });

  return { hub, machine, identity, requests, store, sentToMachine, directory, waitForCard: () => once(events, 'waiting') };
};

const printToken = {
  program: process.execPath,
  args: ['-e', 'console.log("token-length=" + process.env.API_TOKEN.length)'],
  reason: 'To log in to the staging API.',
  inputs: [{ env: 'API_TOKEN', label: 'Staging API token' }],
};
const FAKE_TOKEN = 'fixture-token-not-real-1234';

describe('a secret card answered from the hub', () => {
  it('seals the value to the machine, runs its command with it, and saves and forgets it there', async () => {
    const stand = await createStand();
    const pending = stand.requests.run(printToken, { sessionId: 'ses_1', callId: 'call_1', directory: stand.directory, authorized: true });
    await stand.waitForCard();

    const fields = await request(stand.hub).get(`/api/openchamber/nodes/${NODE}/secret/fields`).query({ sessionId: 'ses_1', callId: 'call_1' });
    expect(fields.status).toBe(200);
    expect(fields.body.card).toMatchObject({ fields: ['API_TOKEN'], saved: [], canSave: true, canSaveGlobally: true });

    const answer = await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`)
      .send({ sessionId: 'ses_1', callId: 'call_1', values: { API_TOKEN: FAKE_TOKEN }, remember: [], save: ['API_TOKEN'], saveGlobally: [], saved: [] });
    expect(answer.status).toBe(200);
    const result = await pending;
    expect(result.stdout.trim()).toBe(`token-length=${FAKE_TOKEN.length}`);
    expect(result.saved).toEqual(['API_TOKEN']);
    expect(stand.store.projectSecrets('path_app')).toEqual({ API_TOKEN: FAKE_TOKEN });
    // Only the sealed form crossed to the machine.
    expect(stand.sentToMachine.join('\n')).not.toContain(FAKE_TOKEN);

    const second = stand.requests.run(printToken, { sessionId: 'ses_2', callId: 'call_1', directory: stand.directory, authorized: true });
    await stand.waitForCard();
    const forgotten = await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/forget-saved`).send({ sessionId: 'ses_2', callId: 'call_1', env: 'API_TOKEN' });
    expect(forgotten.status).toBe(200);
    expect(forgotten.body).toMatchObject({ fields: ['API_TOKEN'], saved: [] });
    expect(stand.store.projectSecrets('path_app')).toEqual({});
    await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`).send({ sessionId: 'ses_2', callId: 'call_1', declined: true }).expect(200);
    await expect(second).resolves.toMatchObject({ answer: { status: 'declined' } });
  });

  it('lists a secret.request only while it waits, so a window that missed the answer stops asking', async () => {
    const stand = await createStand();
    const read = () => request(stand.hub).get(`/api/openchamber/nodes/${NODE}/secret/fields`).query({ sessionId: 'ses_1', callId: 'call_1' });
    const before = await read();
    expect([before.status, before.body.code]).toEqual([404, 'not_waiting']);

    const pending = stand.requests.request({ label: 'Staging API token', reason: 'To log in to the staging API.' }, { sessionId: 'ses_1', callId: 'call_1', directory: stand.directory });
    await stand.waitForCard();
    const waiting = await read();
    expect([waiting.status, waiting.body]).toEqual([200, { card: null }]);

    // Answered in the machine's own window, past the hub.
    await stand.requests.answer({ sessionId: 'ses_1', callId: 'call_1', value: FAKE_TOKEN });
    await expect(pending).resolves.toMatchObject({ answer: { status: 'saved' } });
    const after = await read();
    expect([after.status, after.body.code]).toEqual([404, 'not_waiting']);
  });

  it('saves for all projects from the hub', async () => {
    const stand = await createStand();
    const pending = stand.requests.run(printToken, { sessionId: 'ses_1', callId: 'call_1', directory: stand.directory, authorized: true });
    await stand.waitForCard();
    await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`)
      .send({ sessionId: 'ses_1', callId: 'call_1', values: { API_TOKEN: FAKE_TOKEN }, remember: [], save: [], saveGlobally: ['API_TOKEN'], saved: [] })
      .expect(200);
    expect((await pending).saved).toEqual(['API_TOKEN']);
    expect(stand.store.projectSecrets('path_app')).toEqual({});
    expect(stand.store.userSecrets()).toEqual({ API_TOKEN: FAKE_TOKEN });
  });

  it('opens a sealed answer only for the call it was sealed for', async () => {
    const stand = await createStand();
    stand.requests.run(printToken, { sessionId: 'ses_1', callId: 'call_2', directory: stand.directory, authorized: true });
    await stand.waitForCard();
    const seal = await createMachineFileSeal(stand.identity.serverId, stand.identity.hostEncPubJwk);
    const { sealed } = await seal({ values: { API_TOKEN: FAKE_TOKEN } }, secretAnswerPurpose('ses_1', 'call_1'));
    const answer = await request(stand.machine).post('/api/openchamber/node/secret/answer').set(HUB_HEADER, '1').send({ sessionId: 'ses_1', callId: 'call_2', sealed });
    expect(answer.status).toBe(400);
    expect(answer.body.code).toBe('invalid_sealed_answer');
    expect(stand.requests.fields({ sessionId: 'ses_1', callId: 'call_2' }).fields).toEqual(['API_TOKEN']);
  });

  it('refuses a caller that is not a hub on the machine', async () => {
    const stand = await createStand();
    const fields = await request(stand.machine).get('/api/openchamber/node/secret/fields').query({ sessionId: 'ses_1', callId: 'call_1' });
    const answer = await request(stand.machine).post('/api/openchamber/node/secret/answer').send({ sessionId: 'ses_1', callId: 'call_1', sealed: 'x' });
    const forget = await request(stand.machine).post('/api/openchamber/node/secret/forget-saved').send({ sessionId: 'ses_1', callId: 'call_1', env: 'API_TOKEN' });
    expect([fields.status, answer.status, forget.status]).toEqual([403, 403, 403]);
    expect([fields.body.code, answer.body.code, forget.body.code]).toEqual(['hub_only', 'hub_only', 'hub_only']);
  });

  it('refuses on the hub when its policy keeps files on the computer, and sends nothing', async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    vi.stubEnv('OPENCHAMBER_ALLOW_REMOTE_MACHINES', '1');
    const stand = await createStand();
    const fields = await request(stand.hub).get(`/api/openchamber/nodes/${NODE}/secret/fields`).query({ sessionId: 'ses_1', callId: 'call_1' });
    const answer = await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`).send({ sessionId: 'ses_1', callId: 'call_1', value: FAKE_TOKEN });
    expect([fields.status, answer.status]).toEqual([403, 403]);
    expect([fields.body.code, answer.body.code]).toEqual(['enterprise_mode', 'enterprise_mode']);
    expect(stand.sentToMachine).toEqual([]);
  });

  it('refuses on the machine when its policy keeps files on the computer', async () => {
    const stand = await createStand();
    stand.requests.run(printToken, { sessionId: 'ses_1', callId: 'call_1', directory: stand.directory, authorized: true });
    await stand.waitForCard();
    const seal = await createMachineFileSeal(stand.identity.serverId, stand.identity.hostEncPubJwk);
    const { sealed } = await seal({ values: { API_TOKEN: FAKE_TOKEN } }, secretAnswerPurpose('ses_1', 'call_1'));
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    vi.stubEnv('OPENCHAMBER_ALLOW_REMOTE_MACHINES', '1');
    const fields = await request(stand.machine).get('/api/openchamber/node/secret/fields').set(HUB_HEADER, '1').query({ sessionId: 'ses_1', callId: 'call_1' });
    const answer = await request(stand.machine).post('/api/openchamber/node/secret/answer').set(HUB_HEADER, '1').send({ sessionId: 'ses_1', callId: 'call_1', sealed });
    expect([fields.status, answer.status]).toEqual([403, 403]);
    expect([fields.body.code, answer.body.code]).toEqual(['enterprise_mode', 'enterprise_mode']);
    expect(stand.requests.fields({ sessionId: 'ses_1', callId: 'call_1' }).fields).toEqual(['API_TOKEN']);
  });

  it('asks for an update on a machine older than hub answers, and sends nothing', async () => {
    const stand = await createStand({ capabilities: ['node.hub.v1'] });
    const fields = await request(stand.hub).get(`/api/openchamber/nodes/${NODE}/secret/fields`).query({ sessionId: 'ses_1', callId: 'call_1' });
    const answer = await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`).send({ sessionId: 'ses_1', callId: 'call_1', value: FAKE_TOKEN });
    expect([fields.status, answer.status]).toEqual([409, 409]);
    expect(fields.body).toEqual({ error: 'Update OpenChamber on build-box to answer this card from here', code: 'needs_update' });
    expect(stand.sentToMachine).toEqual([]);

    const tooOldForStatus = await createStand({ live: { reach: 'needs_update', status: null } });
    await request(tooOldForStatus.hub).get(`/api/openchamber/nodes/${NODE}/secret/fields`).query({ sessionId: 'ses_1', callId: 'call_1' }).expect(409);
  });

  it('probes a machine the hub has not confirmed yet before it asks for an update, whatever its record says', async () => {
    const live = { reach: 'checking', status: null };
    const probes = [];
    const stand = await createStand({
      live,
      last: { capabilities: ['node.hub.v1'] },
      demandStatus: async (nodeId) => {
        probes.push(nodeId);
        Object.assign(live, { reach: 'online', status: { capabilities: [NODE_SECRET_ANSWER_CAPABILITY] } });
        return live.status;
      },
    });
    stand.requests.run(printToken, { sessionId: 'ses_1', callId: 'call_1', directory: stand.directory, authorized: true });
    await stand.waitForCard();
    const fields = await request(stand.hub).get(`/api/openchamber/nodes/${NODE}/secret/fields`).query({ sessionId: 'ses_1', callId: 'call_1' });
    expect(fields.status).toBe(200);
    expect(fields.body.card).toMatchObject({ fields: ['API_TOKEN'] });
    expect(probes).toEqual([NODE]);
  });

  it('tells the window to try again when a probe cannot reach the machine, and sends nothing', async () => {
    const stand = await createStand({ live: { reach: 'unreachable', status: null }, demandStatus: async () => null });
    const fields = await request(stand.hub).get(`/api/openchamber/nodes/${NODE}/secret/fields`).query({ sessionId: 'ses_1', callId: 'call_1' });
    expect(fields.status).toBe(502);
    expect(fields.body.code).toBe('machine_unreachable');
    expect(stand.sentToMachine).toEqual([]);
  });

  it('takes no typed value from a browser that reached the hub over plain HTTP, sends the machine nothing of it, and keeps the card waiting', async () => {
    const stand = await createStand();
    const pending = stand.requests.run(printToken, { sessionId: 'ses_1', callId: 'call_1', directory: stand.directory, authorized: true });
    await stand.waitForCard();

    const fields = await request(stand.hub).get(`/api/openchamber/nodes/${NODE}/secret/fields`).set('X-Forwarded-Proto', 'http').query({ sessionId: 'ses_1', callId: 'call_1' });
    expect([fields.status, fields.body.card?.fields]).toEqual([200, ['API_TOKEN']]);
    const typed = { sessionId: 'ses_1', callId: 'call_1', values: { API_TOKEN: FAKE_TOKEN }, remember: [], save: [], saveGlobally: [], saved: [] };
    const answer = await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`).set('X-Forwarded-For', '192.168.1.20').send(typed);
    const appended = await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`).set('X-Forwarded-Proto', ['https', 'http']).send({ sessionId: 'ses_1', callId: 'call_1', value: FAKE_TOKEN });
    expect([answer.status, appended.status]).toEqual([403, 403]);
    expect([answer.body.code, appended.body.code]).toEqual(['insecure_connection', 'insecure_connection']);
    expect(stand.sentToMachine).toEqual(['']);
    expect(stand.requests.isWaiting({ sessionId: 'ses_1', callId: 'call_1' })).toBe(true);

    await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`).send(typed).expect(200);
    expect((await pending).stdout.trim()).toBe(`token-length=${FAKE_TOKEN.length}`);
  });

  it('lets a browser over plain HTTP decline a machine card', async () => {
    const stand = await createStand();
    const pending = stand.requests.run(printToken, { sessionId: 'ses_1', callId: 'call_1', directory: stand.directory, authorized: true });
    await stand.waitForCard();
    await request(stand.hub).post(`/api/openchamber/nodes/${NODE}/secret/answer`).set('X-Forwarded-Proto', 'http').send({ sessionId: 'ses_1', callId: 'call_1', declined: true }).expect(200);
    await expect(pending).resolves.toMatchObject({ answer: { status: 'declined' } });
  });
});

describe('isSecureOrLocalConnection', () => {
  const peer = (remoteAddress, headers = {}, extra = {}) => ({ headers, socket: { remoteAddress, ...extra } });

  it.each([
    ['a browser on this computer', peer('127.0.0.1', { host: '127.0.0.1:3000' }), true],
    ['a browser on this computer by name', peer('127.0.0.1', { host: 'localhost:3000' }), true],
    ['a browser on this computer over IPv6', peer('::1', { host: '[::1]:3000' }), true],
    ['a local plain-HTTP proxy that keeps the LAN Host and adds no forwarding headers', peer('127.0.0.1', { host: '192.168.1.36:3631' }), false],
    ['a loopback connection without a Host', peer('127.0.0.1'), false],
    ['TLS that ends at this server', peer('192.168.1.20', {}, { encrypted: true }), true],
    ['a local proxy that says the browser used HTTPS', peer('127.0.0.1', { 'x-forwarded-proto': 'https', 'x-forwarded-for': '203.0.113.9' }), true],
    ['proxies that all saw HTTPS', peer('127.0.0.1', { 'x-forwarded-proto': 'https, https' }), true],
    ['a local proxy that says the browser used plain HTTP', peer('127.0.0.1', { 'x-forwarded-proto': 'http' }), false],
    ['a proxy that appended plain HTTP after the browser claimed HTTPS', peer('127.0.0.1', { 'x-forwarded-proto': 'https, http' }), false],
    ['a proxy that appended HTTPS after a plain HTTP hop', peer('127.0.0.1', { 'x-forwarded-proto': 'http, https' }), false],
    ['the protocol header sent twice, once plain HTTP', peer('127.0.0.1', { 'x-forwarded-proto': ['https', 'http'] }), false],
    ['an empty protocol entry', peer('127.0.0.1', { 'x-forwarded-proto': 'https,' }), false],
    ['a local proxy that says HTTPS in the standard Forwarded header', peer('127.0.0.1', { forwarded: 'for=203.0.113.9;proto=https' }), true],
    ['proxies that all saw HTTPS in Forwarded, one quoted', peer('127.0.0.1', { forwarded: 'for=203.0.113.9;Proto="https", for=10.0.0.2;proto=https' }), true],
    ['a Forwarded hop that saw plain HTTP', peer('127.0.0.1', { forwarded: 'for=203.0.113.9;proto=https, for=10.0.0.2;proto=http' }), false],
    ['a Forwarded hop that does not say its protocol', peer('127.0.0.1', { forwarded: 'for=203.0.113.9;proto=https, for=10.0.0.2' }), false],
    ['a Forwarded hop that names two protocols, HTTPS first', peer('127.0.0.1', { forwarded: 'for=203.0.113.9;proto=https;proto=http' }), false],
    ['a Forwarded protocol only inside a quoted value', peer('127.0.0.1', { forwarded: 'for="203.0.113.9;proto=https"' }), false],
    ['a Forwarded quoted value with an escaped quote before a plain HTTP protocol', peer('127.0.0.1', { forwarded: 'for="x\\";proto=https";proto=http' }), false],
    ['a Forwarded quoted value left open', peer('127.0.0.1', { forwarded: 'for="203.0.113.9;proto=https' }), false],
    ['a Forwarded quoted value holding a comma in a hop that saw HTTPS', peer('127.0.0.1', { forwarded: 'for="_proxy, east";proto=https' }), true],
    ['Forwarded says HTTPS but X-Forwarded-Proto says plain HTTP', peer('127.0.0.1', { forwarded: 'proto=https', 'x-forwarded-proto': 'http' }), false],
    ['another computer that claims HTTPS in Forwarded itself', peer('192.168.1.20', { forwarded: 'proto=https' }), false],
    ['a local proxy that does not say how the browser came', peer('127.0.0.1', { 'x-forwarded-for': '192.168.1.20' }), false],
    ['another computer over plain HTTP', peer('192.168.1.20'), false],
    ['another computer that claims HTTPS itself', peer('192.168.1.20', { 'x-forwarded-proto': 'https' }), false],
    ['no peer address', peer(undefined), false],
  ])('%s', (_name, req, expected) => {
    expect(isSecureOrLocalConnection(req)).toBe(expected);
  });

  it('counts the relay, which is encrypted end to end', () => {
    const req = { headers: { ...relayProofHeaders(), 'x-forwarded-for': '203.0.113.9' }, socket: { remoteAddress: '127.0.0.1' } };
    consumeRelayProof(req);
    expect(isSecureOrLocalConnection(req)).toBe(true);
  });

  it('trusts a proxy the administrator names', () => {
    vi.stubEnv('OPENCHAMBER_TRUSTED_PROXIES', '10.0.0.5');
    expect(isSecureOrLocalConnection(peer('10.0.0.5', { 'x-forwarded-proto': 'https' }))).toBe(true);
    expect(isSecureOrLocalConnection(peer('10.0.0.5'))).toBe(false);
  });
});
