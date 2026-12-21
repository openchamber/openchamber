import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, expect, it, vi } from 'vitest';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'provider-create-'));
vi.stubEnv('XDG_CONFIG_HOME', root);
vi.stubEnv('OPENCHAMBER_DATA_DIR', path.join(root, 'app'));
vi.stubEnv('OPENCODE_CONFIG', '');
const { createMachineProvider, RemovedProviderCreation, RolledBackProviderCreation } = await import('./machine-provider-create.js');
const { configureOpenCodeCredentials } = await import('./auth.js');
const list = vi.fn();
configureOpenCodeCredentials({ list });
const { getProviderSources, removeProviderConfig } = await import('./providers.js');
afterAll(() => {
  configureOpenCodeCredentials(null);
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

it('resumes its own creation when the credential service was unavailable during rollback', async () => {
  const providerID = 'test-interrupted';
  const body = { providerID, attempt: randomUUID(), key: 'fixture', config: {
    name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible', settings: { baseURL: 'https://fixture.invalid' }, models: { fixture: { name: 'Fixture' } },
  } };
  const client = { integration: { list: async () => ({ data: [] }), connect: { key: vi.fn() } } };
  list.mockResolvedValue([]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'));
  client.integration.connect.key.mockRejectedValueOnce(new Error('offline'));
  await expect(createMachineProvider(body, client, null)).rejects.toThrow('offline');
  expect(getProviderSources(providerID, null).sources.user.exists).toBe(true);
  expect(await createMachineProvider({ ...body, attempt: randomUUID() }, client, null)).toBe(false);
  expect(await createMachineProvider(body, client, null)).toBe(true);
  list.mockResolvedValue([{ id: 'cred_fixture', integrationID: providerID, active: true, value: { type: 'key', key: body.key } }]);
  expect(await createMachineProvider(body, client, null)).toBe(true);
  expect(await createMachineProvider({ ...body, key: 'different' }, client, null)).toBe(false);
  expect(client.integration.connect.key).toHaveBeenCalledTimes(2);
  removeProviderConfig(providerID, null);
  list.mockResolvedValue([]);
  await expect(createMachineProvider(body, client, null)).rejects.toBeInstanceOf(RemovedProviderCreation);
  expect(await createMachineProvider({ ...body, attempt: randomUUID() }, client, null)).toBe(true);
  expect(removeProviderConfig(providerID, null)).toBe(true);
  await expect(createMachineProvider(body, client, null)).rejects.toBeInstanceOf(RemovedProviderCreation);
  expect(getProviderSources(providerID, null).sources.user.exists).toBe(false);
});

it('does not recreate an interrupted provider that was removed in another window', async () => {
  const providerID = 'removed-before-sign-in';
  const body = { providerID, attempt: randomUUID(), key: 'fixture', config: {
    name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible', settings: { baseURL: 'https://fixture.invalid' }, models: { fixture: { name: 'Fixture' } },
  } };
  const key = vi.fn().mockRejectedValueOnce(new Error('offline'));
  const client = { integration: { list: async () => ({ data: [] }), connect: { key } } };
  list.mockResolvedValue([]).mockResolvedValueOnce([]).mockRejectedValueOnce(new Error('offline'));
  await expect(createMachineProvider(body, client, null)).rejects.toThrow('offline');
  expect(removeProviderConfig(providerID, null)).toBe(true);
  await expect(createMachineProvider(body, client, null)).rejects.toBeInstanceOf(RemovedProviderCreation);
  expect(getProviderSources(providerID, null).sources.user.exists).toBe(false);
  expect(key).toHaveBeenCalledTimes(1);
  expect(await createMachineProvider({ ...body, attempt: randomUUID() }, client, null)).toBe(true);
});

it('stops before the next key write when enterprise policy changes during registration', async () => {
  const providerID = 'test-policy-change';
  const body = { providerID, attempt: randomUUID(), key: 'fixture', config: {
    name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible', settings: { baseURL: 'https://fixture.invalid' }, models: { fixture: { name: 'Fixture' } },
  } };
  const key = vi.fn(async () => {
    vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
    throw new Error('integration not found');
  });
  list.mockResolvedValue([]);
  await expect(createMachineProvider(body, { integration: { list: async () => ({ data: [] }), connect: { key } } }, null)).rejects.toBeInstanceOf(RolledBackProviderCreation);
  expect(key).toHaveBeenCalledTimes(1);
  expect(getProviderSources(providerID, null).sources.user.exists).toBe(false);
});
