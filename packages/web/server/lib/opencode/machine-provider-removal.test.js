import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'machine-removal-'));
vi.stubEnv('OPENCODE_CONFIG_DIR', root);
vi.stubEnv('OPENCODE_CONFIG', '');
const { configureOpenCodeCredentials } = await import('./auth.js');
const { removeMachineProvider } = await import('./machine-provider-removal.js');
const { removeProviderConfig } = await import('./providers.js');
afterAll(() => { configureOpenCodeCredentials(null); vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

it('leaves shared credentials and other checkouts alone when removing a checkout definition', async () => {
  const remove = vi.fn();
  configureOpenCodeCredentials({ list: async () => [{ id: 'account', integrationID: 'fixture' }], remove });
  const files = ['first', 'second'].map((name) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    const file = path.join(dir, 'opencode.json');
    fs.writeFileSync(file, JSON.stringify({ providers: { fixture: { name } } }));
    return file;
  });
  const dir = path.dirname(files[0]);
  expect(await removeMachineProvider('fixture', dir, () => removeProviderConfig('fixture', dir, 'project'))).toBeNull();
  expect(remove).not.toHaveBeenCalled();
  expect(JSON.parse(fs.readFileSync(files[1])).providers.fixture.name).toBe('second');
});

it('restores the definition for retry when the credential service fails after config removal', async () => {
  const file = path.join(root, 'opencode.json');
  const definition = { name: 'Global', headers: { 'X-Test': 'private-fixture' } };
  fs.writeFileSync(file, JSON.stringify({ providers: { fixture: definition } }));
  const remove = vi.fn().mockRejectedValueOnce(new Error('restarting')).mockResolvedValueOnce(undefined);
  configureOpenCodeCredentials({ list: async () => [{ id: 'account', integrationID: 'fixture' }], remove });
  const erase = () => removeMachineProvider('fixture', null, () => removeProviderConfig('fixture', null, 'user'), async () => new Set([file]));
  expect((await erase()).status).toBe(409);
  expect(JSON.parse(fs.readFileSync(file)).providers.fixture).toEqual(definition);
  expect(await erase()).toBeNull();
  expect(JSON.parse(fs.readFileSync(file)).providers?.fixture).toBeUndefined();
});

it('keeps a global definition and its accounts if a worktree defines the same ID', async () => {
  const file = path.join(root, 'worktree.json');
  fs.writeFileSync(file, JSON.stringify({ provider: { fixture: { name: 'Worktree' } } }));
  const remove = vi.fn();
  const removeConfig = vi.fn();
  configureOpenCodeCredentials({ list: async () => [{ id: 'account', integrationID: 'fixture' }], remove });
  expect((await removeMachineProvider('fixture', null, removeConfig, async () => new Set([file]))).status).toBe(409);
  expect(removeConfig).not.toHaveBeenCalled();
  expect(remove).not.toHaveBeenCalled();
});
