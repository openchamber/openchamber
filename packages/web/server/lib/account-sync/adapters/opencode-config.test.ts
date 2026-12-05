import fs from 'node:fs/promises';
import path from 'node:path';

import type { JsonObject } from '@openchamber/account-core';
import { expect, it } from 'vitest';

import { adapterTest, assertRoundTrip } from '../test-support/adapter-test.js';
import { createConfigSyncStore } from './config-values.js';
import { createOpenCodeConfigAdapter } from './opencode-config.js';
import { jsonItem } from './support.js';

const test = adapterTest();
const key = 'opencode.json';
const fixture = async (name: string) => {
  const machine = await test.machine(name);
  const file = path.join(machine.home, key);
  const store = createConfigSyncStore({ ...machine, file });
  const adapter = createOpenCodeConfigAdapter(store);
  const engine = machine.engine(adapter);
  const write = (value: JsonObject) => fs.writeFile(file, JSON.stringify(value));
  return { ...machine, file, store, adapter, engine, engineFor: machine.engine, write, sync: () => engine.syncAll() };
};

it('round trips home paths and keeps MCP in the shared file', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await a.write({ instructions: [path.join(a.home, 'instructions.md')] });
  await b.write({ mcp: { servers: { sample: { type: 'remote', url: 'https://example.invalid' } } } });
  await assertRoundTrip(a.adapter, b.adapter, key);
  expect(b.store.read()).toMatchObject({ instructions: [path.join(b.home, 'instructions.md')], mcp: { servers: { sample: { type: 'remote' } } } });
});

it('uses an existing JSONC file when there is no JSON file', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await a.write({ default_agent: 'sample' });
  const jsonc = `${b.file}c`;
  await fs.writeFile(jsonc, '// local config\n{}\n');
  await assertRoundTrip(a.adapter, b.adapter, key);
  expect(b.store.file).toBe(jsonc);
  expect(await fs.readFile(jsonc, 'utf8')).toContain('// local config');
  expect(await fs.stat(b.file).catch(() => null)).toBeNull();
});

it('syncs both directions, defends a failed read, and merges an editor change during apply', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  await a.write({ model: 'test/initial' });
  await a.sync();
  await b.sync();
  expect(b.store.read()).toEqual({ model: 'test/initial' });
  await a.write({ model: 'test/remote' });
  await a.sync();
  b.hooks.checkpoint = async (point) => {
    if (point !== 'apply-journaled') return;
    delete b.hooks.checkpoint;
    await b.write({ model: 'test/initial', default_agent: 'local' });
  };
  await b.sync();
  await a.sync();
  expect(a.store.read()).toEqual({ model: 'test/remote', default_agent: 'local' });
  await fs.writeFile(b.file, '{broken');
  await b.sync();
  expect(b.engine.status().namespaces['opencode-config']?.state).toBe('error');
  expect(test.server().rows('opencode-config').some((row) => row.deleted)).toBe(false);
  await b.write({});
  await b.sync();
  await a.sync();
  expect(a.store.read()).toEqual({});
});

it('treats provider token and cloud key options as secrets', async () => {
  const a = await fixture('a');
  const settings = { authToken: 'fixture-a', bearerToken: 'fixture-b', credentials: { secretAccessKey: 'fixture-c', sessionToken: 'fixture-d' } };
  await a.write({ providers: { sample: { settings } } });
  expect(a.store.listSecrets().entries.map(([, value]) => value).sort()).toEqual(['fixture-a', 'fixture-b', 'fixture-c', 'fixture-d']);
  await a.sync();
  const item = Buffer.from((await test.remote('opencode-config', key))?.item?.body ?? []).toString('utf8');
  expect(item).toContain('$secret');
  for (const value of ['fixture-a', 'fixture-b', 'fixture-c', 'fixture-d']) expect(item).not.toContain(value);
});

it('uploads references, waits for a new secret, and rejects machine-bound paths', async () => {
  const a = await fixture('a');
  const b = await fixture('b');
  const secret = 'fixture-inline-key';
  await a.write({ providers: { sample: { settings: { apiKey: secret } } } });
  const ref = a.store.listSecrets().entries[0]?.[0];
  if (!ref) throw new Error('Fixture reference is unavailable');
  expect(ref).toMatch(/^config\/document\/providers\/sample\/settings\/apiKey\//);
  await a.sync();
  expect((await test.remote('opencode-config', key))?.item).toEqual(jsonItem({ providers: { sample: { settings: { apiKey: { $secret: ref } } } } }));
  await b.sync();
  expect(b.engine.status().namespaces['opencode-config']?.deferred).toHaveLength(1);
  expect(b.store.read()).toEqual({});
  expect(b.store.applySecret({ type: 'put', key: ref, scope: 'config', item: jsonItem({ value: secret }), expectedRevision: null }).result).toBe('applied');
  const pending = (await fs.readdir(b.dataDir)).find((name) => name.startsWith('opencode-config-secrets-'));
  if (!pending) throw new Error('Encrypted secret staging is unavailable');
  const stageFile = path.join(b.dataDir, pending);
  const interruptedStage = await fs.readFile(stageFile, 'utf8');
  expect(interruptedStage).not.toContain(secret);
  const reopened = createConfigSyncStore({ ...b, file: b.file });
  await b.engineFor(createOpenCodeConfigAdapter(reopened)).syncAll();
  expect(b.store.read()).toEqual(a.store.read());
  expect((await a.adapter.read(key)).item).toEqual((await b.adapter.read(key)).item);
  await fs.writeFile(stageFile, interruptedStage);
  expect(reopened.listSecrets().entries).toEqual([[ref, secret]]);
  expect(await fs.stat(stageFile).catch(() => null)).toBeNull();
  await a.write({ instructions: ['/opt/machine-specific/notes.md'] });
  expect(a.adapter.machineBound()).toEqual([key]);
  expect((await a.adapter.list()).scopes[0]?.complete).toBe(false);
});
