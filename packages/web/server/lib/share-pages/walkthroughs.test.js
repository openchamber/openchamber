import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { deriveShareKeys, DOCUMENT_AAD, fromBase64Url, openJson } from './crypto.js';
import { createWalkthroughPublications, parsePublicationRequest } from './walkthroughs.js';

const folders = [];
afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(folders.splice(0).map(folder => fs.rm(folder, { recursive: true, force: true })));
});

const id = 'w'.repeat(22);
const base = 'https://relay.example.test';
const scope = 'project:working-tree:all';
const create = { action: 'create', access: 'pin', hours: 24, scope, title: 'Title', html: '<p>Source</p>' };
const setup = async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-walkthrough-'));
  folders.push(dataDir);
  let time = 123456789;
  const relay = {
    publish: vi.fn(async () => ({ id, url: `https://share.example.test/w/${id}` })),
    states: vi.fn(async () => [{ id, status: 'open' }]),
    update: vi.fn(async () => ({ id })),
    close: vi.fn(async () => ({ id, closed: true })),
  };
  const start = () => {
    const publications = createWalkthroughPublications({ fsPromises: fs, path, dataDir, relay, resolveRelayBase: async () => base, now: () => time });
    return async body => publications(parsePublicationRequest(body));
  };
  return { start, relay, run: start(), advance: ms => { time += ms; } };
};

it.each(['pin', 'public'])('keeps a %s publication encrypted, stable across restarts and revocable', async access => {
  const { start, relay, run } = await setup();
  const link = await run({ ...create, access });
  if (access === 'pin') expect(link.pin).toMatch(/^\d{6}$/);
  else expect(link.pin).toBeNull();
  const keys = await deriveShareKeys(fromBase64Url(new URL(link.url).hash.slice(1)), link.pin ?? 'openchamber-public-walkthrough-v1');
  const [host, blob, meta] = relay.publish.mock.calls[0];
  expect(host).toBe(base);
  expect(meta).toEqual({ access, expiresAt: link.expiresAt, authHash: keys.authHash });
  expect(await openJson(keys.encKey, blob, DOCUMENT_AAD)).toMatchObject({ html: create.html });
  const resumed = start();
  expect(await resumed({ action: 'read', scope })).toEqual(link);
  expect(await resumed({ action: 'read', scope: 'other' })).toBeNull();
  await expect(resumed(create)).rejects.toMatchObject({ statusCode: 409 });
  expect(await resumed({ ...create, action: 'update', id, html: 'revision' })).toEqual(link);
  expect(await openJson(keys.encKey, relay.update.mock.calls[0][2], DOCUMENT_AAD)).toMatchObject({ html: 'revision' });
  relay.close.mockRejectedValueOnce(new Error('offline'));
  await expect(resumed({ action: 'revoke', scope, id })).rejects.toThrow('offline');
  expect(await resumed({ action: 'read', scope })).toEqual(link);
  expect(await resumed({ action: 'revoke', scope, id })).toBeNull();
  expect(await start()({ action: 'read', scope })).toBeNull();
});

it('expires links and rejects updates from stale dialogs', async () => {
  const { run, relay, advance } = await setup();
  await run({ ...create, hours: 1 });
  await expect(run({ ...create, action: 'update', id: 'x'.repeat(22) })).rejects.toMatchObject({ statusCode: 409 });
  relay.states.mockResolvedValueOnce([{ id, status: 'locked' }]);
  expect(await run({ action: 'read', scope })).toMatchObject({ locked: true });
  advance(3600000);
  expect(await run({ action: 'read', scope })).toBeNull();
  await expect(run({ ...create, action: 'update', id })).rejects.toMatchObject({ statusCode: 409 });
  expect(relay.update).not.toHaveBeenCalled();
});

it('checks policy again for an existing publication before sending any data', async () => {
  const { run, relay } = await setup();
  await run(create);
  vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
  vi.stubEnv('OPENCHAMBER_RELAY_URL', '');
  await expect(run({ ...create, action: 'update', id })).rejects.toMatchObject({ statusCode: 403 });
  await expect(run({ ...create, scope: 'new' })).rejects.toMatchObject({ statusCode: 403 });
  expect(relay.publish).toHaveBeenCalledTimes(1);
  expect(relay.update).not.toHaveBeenCalled();
});

it.each([undefined, null, { action: 'read' }, { ...create, hours: 5 }, { ...create, html: '' }, { action: 'revoke', scope, id: 'short' }])('rejects a malformed request %#', body => {
  expect(() => parsePublicationRequest(body)).toThrow(expect.objectContaining({ statusCode: 400 }));
});
