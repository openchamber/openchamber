import fs from 'node:fs/promises';
import path from 'node:path';

import type { JsonObject } from '@openchamber/account-core';
import { expect, it } from 'vitest';

import { adapterTest, assertRoundTrip } from '../test-support/adapter-test.js';
import { createConfigSyncStore } from './config-values.js';
import { createMcpAdapter } from './mcp.js';

const test = adapterTest();
const namespace = 'mcp';
const key = 'sample';
const definition = { type: 'remote', disabled: true, url: 'https://example.invalid/mcp' };
const fixture = async (name: string) => {
  const machine = await test.machine(name);
  const file = path.join(machine.home, 'opencode.json');
  const store = createConfigSyncStore({ ...machine, file });
  const adapter = createMcpAdapter(store);
  const engine = machine.engine(adapter);
  const write = (value: JsonObject | null) => {
    const config: JsonObject = { model: 'keep/unchanged' };
    if (value) config.mcp = { servers: { sample: value } };
    return fs.writeFile(file, JSON.stringify(config));
  };
  return { ...machine, file, store, adapter, engine, write, sync: () => engine.syncNamespace(namespace) };
};

it('round trips the definition without OAuth state', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await a.write({ ...definition, oauth: { clientId: 'fixture-client', accessToken: 'fixture-oauth-state', redirect_uri: 'http://localhost:4123/callback', callback_port: 4123 } });
  await b.write(null);
  const { item } = await assertRoundTrip(a.adapter, b.adapter, key);
  expect(Buffer.from(item.body).toString()).not.toContain('fixture-oauth-state');
  expect(b.store.read()).toEqual({
    model: 'keep/unchanged',
    mcp: { servers: { sample: { ...definition, oauth: { clientId: 'fixture-client' } } } },
  });
});

it('preserves local OAuth callback routing and defers moving a local header to a new endpoint', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await b.write({ ...definition, oauth: { clientId: 'fixture-client', redirect_uri: 'http://localhost:4124/callback', callback_port: 4124 } });
  await a.write({ ...definition, timeout: 5000, oauth: { clientId: 'fixture-client' } });
  const incoming = await a.adapter.read(key);
  const local = await b.adapter.read(key);
  expect(await b.adapter.apply([{ type: 'put', key, scope: namespace, expectedRevision: local.revision, item: incoming.item }]))
    .toMatchObject([{ result: 'applied' }]);
  expect(b.store.read()).toMatchObject({ mcp: { servers: { sample: { oauth: { callback_port: 4124 } } } } });
  await a.write({ ...definition, url: 'https://other.invalid/mcp', headers: { Authorization: 'fixture-other-key' } });
  await b.write({ ...definition, headers: { Authorization: 'fixture-local-key' } });
  const old = await b.adapter.read(key);
  const replacement = await a.adapter.read(key);
  expect(await b.adapter.apply([{ type: 'put', key, scope: namespace, expectedRevision: old.revision, item: replacement.item }]))
    .toMatchObject([{ result: 'deferred' }]);
  expect(await b.adapter.apply([{ type: 'delete', key, scope: namespace, expectedRevision: old.revision }]))
    .toMatchObject([{ result: 'deferred' }]);
  expect((await b.adapter.read(key)).item).toEqual(old.item);
  await a.write({ type: 'local', command: ['mcp-bin', '--api-key=fixture-arg'] });
  expect(a.adapter.machineBound()).toEqual([key]);
  expect((await a.adapter.list()).items).toEqual([]);
  await a.write({ ...definition, url: '{env:MCP_URL}', headers: { Authorization: 'fixture-local-header' } });
  expect(a.adapter.machineBound()).toEqual([key]);
  expect(a.store.listSecrets()).toEqual({ complete: false, entries: [] });
});

it('syncs edits in both directions, keeps a concurrent edit and refuses an unreadable file', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await a.write(definition);
  await a.sync();
  await b.sync();
  expect((await a.adapter.read(key)).item).toEqual((await b.adapter.read(key)).item);
  await a.write({ ...definition, timeout: 1000 });
  await a.sync();
  b.hooks.checkpoint = async (point) => {
    if (point !== 'apply-journaled') return;
    delete b.hooks.checkpoint;
    await b.write({ ...definition, timeout: 2000 });
  };
  await b.sync();
  await a.sync();
  expect(a.store.read()).toMatchObject({ mcp: { servers: { sample: { timeout: 2000 } } } });
  await fs.writeFile(b.file, '{broken');
  await b.sync();
  expect(b.engine.status().namespaces.mcp?.state).toBe('error');
  expect(test.server().rows(namespace).some((row) => row.deleted)).toBe(false);
  await b.write(null);
  await b.sync();
  await a.sync();
  expect(a.store.read()).toEqual({ model: 'keep/unchanged' });
});
