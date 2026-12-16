import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import express from 'express';
import { afterEach, expect, it, vi } from 'vitest';

import { isGitIgnored } from '../git/ignored-paths.js';
import { runGitCommand } from '../git/service.js';
import { createProjectSender } from '../machine-work/send-project.js';
import { createMachineFileSeal, MACHINE_FILE_KEY_ROUTE, machineFileKeyProof, openMachineFilePayload, PROJECT_FILES_SEAL_PURPOSE, SEALED_PROJECT_FILES_CAPABILITY, SEALED_PROJECT_FILES_ROUTE, verifyMachineFileKey } from '../node-self/file-seal.js';
import { readIgnoredProjectFile } from '../node-self/project-files.js';
import { registerSatelliteRoutes } from '../node-self/satellite-routes.js';
import { exportPublicKeyJwk, generateEcdhKeyPair } from '../relay/e2ee.js';
import { deriveServerId, signRelayMessage } from '../relay/signing-key.js';
import { createMachineFileSealing } from './file-sealing.js';
import { createNodesHost } from './host.js';
import { createNodeRegistry } from './registry.js';
import { routeCarriesSecrets } from './route-privacy.js';
import { createSatelliteBindings } from './satellites.js';
import { readAnswerText } from './transport.js';

const dirs = [];
const git = async (cwd, ...args) => {
  const result = await runGitCommand(cwd, args);
  expect(result.success, result.stderr).toBe(true);
};
const temp = async () => {
  const directory = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'oc-sealed-files-')));
  dirs.push(directory);
  return directory;
};
const recipient = async (signing = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' })) => {
  const signingPublicJwk = signing.publicKey.export({ format: 'jwk' });
  const encryption = await generateEcdhKeyPair();
  return {
    serverId: deriveServerId({ crypto }, signingPublicJwk),
    signingPublicJwk,
    hostEncPubJwk: await exportPublicKeyJwk(encryption.publicKey),
    hostEncPrivateKey: encryption.privateKey,
    sign: (message) => signRelayMessage({ crypto }, signing.privateKey, message),
  };
};

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(dirs.splice(0).map((dir) => fs.rm(dir, { recursive: true, force: true })));
});

it('verifies the signature and signing key fingerprint before using a recipient key', async () => {
  const first = await recipient();
  const other = await recipient();
  const proof = machineFileKeyProof(first);
  expect(await verifyMachineFileKey(JSON.stringify(proof), first.serverId)).toEqual(first.hostEncPubJwk);
  expect(await verifyMachineFileKey(JSON.stringify(proof), other.serverId)).toBeNull();
  expect(await verifyMachineFileKey(JSON.stringify({ ...proof, serverId: other.serverId }), other.serverId)).toBeNull();
  expect(await verifyMachineFileKey(JSON.stringify({ ...proof, encryptionPublicJwk: other.hostEncPubJwk }), first.serverId)).toBeNull();
});

it('opens an authenticated envelope only with the recipient key and operation', async () => {
  const signing = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const first = await recipient(signing);
  const other = await recipient(signing);
  const payload = { files: [{ path: '.env', content: 'FIXTURE=sensitive' }] };
  const seal = await createMachineFileSeal(first.serverId, first.hostEncPubJwk);
  const { sealed } = await seal(payload, PROJECT_FILES_SEAL_PURPOSE);
  expect(await openMachineFilePayload(first, sealed, PROJECT_FILES_SEAL_PURPOSE)).toEqual(payload);
  await expect(openMachineFilePayload(other, sealed, PROJECT_FILES_SEAL_PURPOSE)).rejects.toThrow();
  await expect(openMachineFilePayload(first, sealed, 'test-other-purpose')).rejects.toThrow();
  const changed = Buffer.from(sealed, 'base64url');
  changed[changed.length - 1] ^= 1;
  await expect(openMachineFilePayload(first, changed.toString('base64url'), PROJECT_FILES_SEAL_PURPOSE)).rejects.toThrow();
});

it('pins on first file use, persists the pin, and rejects a signed replacement key', async () => {
  const directory = await temp();
  const registry = createNodeRegistry({ directory });
  const signing = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const first = await recipient(signing);
  const other = await recipient(signing);
  const { node } = await registry.add({
    name: 'Workshop', source: 'password', routes: [], serverId: first.serverId, clientId: 'fixture', token: 'oc_client_fixture', last: null,
  });
  let identity = first;
  const request = async () => ({ status: 200, body: Readable.from([JSON.stringify(machineFileKeyProof(identity))]) });
  await createMachineFileSealing({ registry, request })(node.id);
  const reopened = createNodeRegistry({ directory });
  expect((await reopened.list())[0].fileKey).toEqual(first.hostEncPubJwk);
  identity = other;
  await expect(createMachineFileSealing({ registry: reopened, request })(node.id)).rejects.toMatchObject({
    code: 'machine_key_changed',
    message: 'Workshop presents a different key than when it was added. Add it again if it was reinstalled.',
  });
  expect((await reopened.list())[0].fileKey).toEqual(first.hostEncPubJwk);
});

it('delivers one-time and kept .env files as ciphertext over plain network HTTP', async () => {
  const root = await temp();
  const source = path.join(root, 'source');
  const checkout = path.join(root, 'checkout');
  const keptCheckout = path.join(root, 'kept');
  const identity = await recipient();
  const repo = 'example.test/team/project';
  const remote = `https://${repo}.git`;
  const token = 'oc_client_fixture';
  const proofCalls = [];
  const posted = [];
  let isOld = false;
  let filesBlocked = false;
  const projects = [checkout, keptCheckout].map((directory) => ({ directory, name: 'Project', identity: repo, defaultBranch: 'main', worktrees: [] }));
  for (const folder of [source, checkout, keptCheckout]) {
    await fs.mkdir(folder);
    await git(folder, 'init', '-q');
    await git(folder, 'remote', 'add', 'origin', remote);
    await fs.writeFile(path.join(folder, '.gitignore'), '.env\n');
  }
  const sourceEnv = path.join(source, '.env');
  const fixedEnv = path.join(checkout, '.env');
  const keptEnv = path.join(keptCheckout, '.env');
  await fs.writeFile(sourceEnv, 'FIXTURE=first\n', { mode: 0o600 });
  const ready = { identity: repo, directory: keptCheckout, state: 'ready', fetchedAt: null, prefix: '' };
  const app = express();
  app.get('/health', (_req, res) => res.json({ serverId: identity.serverId }));
  app.post('/auth/session', express.json(), (req, res) => {
    if (req.body.password !== 'fixture') return res.sendStatus(401);
    return res.cookie('session', 'fixture').sendStatus(200);
  });
  app.post('/api/client-auth/clients', (req, res) => {
    if (req.headers.cookie !== 'session=fixture') return res.sendStatus(401);
    return res.status(201).json({ client: { id: 'fixture-hub', clientKind: 'hub' }, token });
  });
  app.use('/api', (req, res, next) => {
    if (req.headers.authorization === `Bearer ${token}`) return next();
    return res.sendStatus(401);
  });
  app.get('/api/openchamber/node/status', (_req, res) => res.json({
    v: 1, serverId: identity.serverId, name: 'Workshop', version: '2.9.0', platform: process.platform,
    capabilities: isOld ? ['node.hub.v1'] : ['node.hub.v1', SEALED_PROJECT_FILES_CAPABILITY], slots: { total: 1, busy: 0, free: 1 },
  }));
  app.get('/api/openchamber/node/projects', (_req, res) => res.json({ projects }));
  app.get(MACHINE_FILE_KEY_ROUTE, (_req, res, next) => {
    proofCalls.push(true);
    if (isOld) return res.sendStatus(404);
    next();
  });
  app.post(SEALED_PROJECT_FILES_ROUTE, express.json({ limit: '16mb' }), (req, _res, next) => { posted.push(req.body); next(); });
  const isIgnored = (dir, file) => isGitIgnored(runGitCommand, dir, file);
  registerSatelliteRoutes(app, {
    satellites: { apply: async () => [ready] },
    hubOf: async () => ({ hub: 'test-hub', hubLabel: 'Test hub' }),
    isFilesBlocked: () => filesBlocked,
    filesBlockedMessage: 'files are off',
    isIgnored,
    isProjectRoot: async (dir) => projects.some((project) => project.directory === dir),
    git: runGitCommand,
    startSessionWorktree: async () => null,
    getRelayIdentity: async () => identity,
  });

  const lan = Object.values(networkInterfaces()).flat().find((address) => address.family === 'IPv4' && !address.internal);
  const server = app.listen(0, '0.0.0.0');
  await new Promise((resolve, reject) => server.once('listening', resolve).once('error', reject));
  const url = `http://${lan?.address ?? 'localhost.'}:${server.address().port}`;
  const registry = createNodeRegistry({ directory: path.join(root, 'registry') });
  const host = createNodesHost({ registry, hubIdentity: async () => ({ serverId: 'test-hub', label: 'Test hub', version: '2.9.0' }), controlDirectory: null, installSpec: () => '', relayClient: { appVersion: '2.9.0', platform: 'test' }, isBlocked: () => false });
  try {
    expect(routeCarriesSecrets({ kind: 'direct', url })).toBe(false);
    const wrongPairing = { v: 2, pairingId: 'pair_fixture', secret: 'fixture', serverId: 'A'.repeat(43), candidates: [{ type: 'lan', url }] };
    const link = `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(wrongPairing)).toString('base64url')}`;
    await expect(host.add({ method: 'pairing', link })).rejects.toMatchObject({ code: 'server_mismatch' });
    const added = await host.add({ method: 'password', url, password: 'fixture' });
    const node = (await registry.list())[0];
    expect(added.node.id).toBe(node.id);
    expect(node.fileKey).toEqual(identity.hostEncPubJwk);
    expect(proofCalls).toHaveLength(1);
    const prepareMachineFileSeal = createMachineFileSealing({ registry, request: host.request });
    const sender = createProjectSender({ requestNode: host.request, prepareMachineFileSeal });
    const selected = (files) => ({ directory: source, files, target: { kind: 'existing', directory: checkout }, machine: node.name });

    expect(await sender.send(node.id, selected(['.env']))).toMatchObject({ written: 1, kept: [] });
    expect(await fs.readFile(fixedEnv, 'utf8')).toBe('FIXTURE=first\n');
    const bindings = createSatelliteBindings({
      known: registry.list, update: registry.update, prepareMachineFileSeal, reported: () => [ready],
      callJson: async (id, { body, ...request }) => {
        const response = await host.request(id, { ...request, headers: { 'content-type': 'application/json' }, body: Buffer.from(JSON.stringify(body)) });
        return JSON.parse(await readAnswerText(response.body));
      },
      readRemotes: async () => [{ name: 'origin', fetchUrl: remote }],
      readPrefix: async () => '', sourceDirectory: async (dir) => dir,
      isIgnored, readFile: (dir, file) => readIgnoredProjectFile(dir, file, runGitCommand),
      isFilesBlocked: () => false, isBlocked: () => false, filesBlockedMessage: '',
    });
    expect(await bindings.bind(node.id, { directory: source, files: ['.env'] })).toMatchObject([{ state: 'ready' }]);
    expect(await fs.readFile(keptEnv, 'utf8')).toBe('FIXTURE=first\n');
    await fs.writeFile(sourceEnv, 'FIXTURE=updated\n');
    await bindings.reconcile(node.id);
    expect(bindings.views((await registry.list())[0], [ready])).toMatchObject([{ state: 'ready', keptFiles: ['.env'] }]);
    expect(await fs.readFile(keptEnv, 'utf8')).toBe('FIXTURE=first\n');
    await fs.unlink(keptEnv);
    await fs.writeFile(sourceEnv, 'FIXTURE=new\n');
    await bindings.reconcile(node.id);
    expect(await fs.readFile(keptEnv, 'utf8')).toBe('FIXTURE=new\n');
    expect(await sender.send(node.id, selected(['.env']))).toMatchObject({ written: 0, kept: ['.env'] });
    expect(await fs.readFile(fixedEnv, 'utf8')).toBe('FIXTURE=first\n');
    expect(posted).toHaveLength(5);
    for (const body of posted) {
      expect(Object.keys(body)).toEqual(['sealed']);
      expect(body.sealed).not.toContain(Buffer.from('FIXTURE=').toString('base64'));
    }
    const decoded = await openMachineFilePayload(identity, posted[2].sealed, PROJECT_FILES_SEAL_PURPOSE);
    expect(decoded.files[0].content).toBe(Buffer.from('FIXTURE=updated\n').toString('base64'));

    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    vi.stubEnv('OPENCHAMBER_ALLOW_REMOTE_MACHINES', '1');
    await expect(sender.send(node.id, selected(['.env']))).rejects.toMatchObject({ code: 'enterprise_mode' });
    expect(posted).toHaveLength(5);
    vi.unstubAllEnvs();
    filesBlocked = true;
    await expect(sender.send(node.id, selected(['.env']))).rejects.toMatchObject({ code: 'enterprise_mode' });
    filesBlocked = false;
    isOld = true;
    await expect(sender.send(node.id, selected(['.env']))).rejects.toMatchObject({ code: 'insecure_route', message: 'Update OpenChamber on Workshop to send files to it over this connection' });
    expect(await sender.send(node.id, selected([]))).toMatchObject({ written: 0, kept: [] });
    expect(posted).toHaveLength(6);
  } finally {
    host.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});
