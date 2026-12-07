import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { afterAll, expect, it, vi } from 'vitest';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'provider-endpoint-'));
vi.stubEnv('OPENCODE_CONFIG_DIR', root);
vi.stubEnv('OPENCODE_CONFIG', '');
const { machineProviderLabels } = await import('./machine-provider-labels.js');
const { changeMachineProviderEndpoint } = await import('./machine-provider-endpoint.js');
afterAll(() => { vi.unstubAllEnvs(); fs.rmSync(root, { recursive: true, force: true }); });

it('leaves the account and both project definitions alone when their endpoints differ', async () => {
  const dirs = ['a', 'b'].map((name) => {
    const directory = path.join(root, name);
    fs.mkdirSync(directory);
    fs.writeFileSync(path.join(directory, 'opencode.json'), JSON.stringify({ providers: {
      example: { settings: { baseURL: `https://${name}.invalid` }, models: { one: { name: 'One' } } },
    } }));
    return directory;
  });
  const read = () => dirs.map((directory) => fs.readFileSync(path.join(directory, 'opencode.json'), 'utf8'));
  const before = read();
  const body = { providerID: 'example', version: machineProviderLabels('example', dirs[0]).version,
    attempt: randomUUID(), baseURL: 'https://replacement.invalid', key: 'fixture' };
  const client = { project: { list: async () => [{ canonical: dirs[0], sandboxes: [dirs[1]] }] } };
  expect(await changeMachineProviderEndpoint(body, dirs[0], client, [])).toBe('conflict');
  expect(await changeMachineProviderEndpoint({ ...body, baseURL: 'https://b.invalid' }, dirs[0], client, [])).toBe('conflict');
  const overlay = { type: 'document', info: { providers: { example: { headers: { 'X-Fixture': 'test-only' } } } } };
  const runtime = { project: { list: async () => [] }, config: { get: async () => [overlay] } };
  expect(await changeMachineProviderEndpoint(body, dirs[0], runtime, [])).toBe('conflict');
  expect(read()).toEqual(before);
});
