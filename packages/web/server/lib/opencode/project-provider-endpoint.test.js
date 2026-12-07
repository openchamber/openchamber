import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { afterAll, expect, it, vi } from 'vitest';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'project-provider-'));
vi.stubEnv('XDG_CONFIG_HOME', path.join(root, 'config'));
vi.stubEnv('OPENCHAMBER_DATA_DIR', path.join(root, 'app'));
vi.stubEnv('OPENCODE_CONFIG', '');
const { configureOpenCodeCredentials } = await import('./auth.js');
const { discoverMachineProviderModels } = await import('./machine-provider-discovery.js');
const { providerDiscoveryOwner } = await import('./provider-discovery-owner.js');
afterAll(() => {
  configureOpenCodeCredentials(null);
  vi.unstubAllEnvs();
  fs.rmSync(root, { recursive: true, force: true });
});

it('withholds native, inline and environment credentials when a checkout overrides only the URL', () => {
  const userDir = path.join(root, 'config', 'opencode');
  const checkout = path.join(root, 'override');
  for (const dir of [userDir, checkout]) fs.mkdirSync(dir, { recursive: true });
  const config = (fixture) => JSON.stringify({ providers: { owner: fixture } });
  const url = 'https://machine.invalid/v1';
  const overridden = 'https://project.invalid/v1';
  fs.writeFileSync(path.join(userDir, 'opencode.json'), config({ settings: { baseURL: url, apiKey: 'fixture-key' }, env: ['FIXTURE_KEY'] }));
  fs.writeFileSync(path.join(checkout, 'opencode.json'), config({ settings: { baseURL: overridden } }));
  expect(providerDiscoveryOwner('owner', null)).toMatchObject({ authorized: true, inlineKey: 'fixture-key', env: ['FIXTURE_KEY'] });
  expect(providerDiscoveryOwner('owner', checkout)).toMatchObject({ authorized: false, selectedURL: overridden, inlineKey: undefined, env: [] });
  fs.writeFileSync(path.join(userDir, 'opencode.jsonc'), config({ settings: { baseURL: overridden } }));
  expect(providerDiscoveryOwner('owner', null)).toMatchObject({ inlineKey: undefined, env: [] });
  const override = path.join(userDir, 'opencode.jsonc');
  fs.writeFileSync(override, config({ settings: { apiKey: '' } }));
  expect(providerDiscoveryOwner('owner', null)).toMatchObject({ inlineKey: undefined, env: ['FIXTURE_KEY'] });
  fs.writeFileSync(override, config({ env: [] }));
  expect(providerDiscoveryOwner('owner', null)).toMatchObject({ inlineKey: 'fixture-key', env: [] });
  fs.writeFileSync(override, config({ settings: { apiKey: null }, env: null }));
  expect(providerDiscoveryOwner('owner', null)).toMatchObject({ inlineKey: undefined, env: [] });
});

it('uses a saved project key only for a confirmed checkout, URL and active credential', async () => {
  const providerID = 'fixture';
  const key = 'fixture-only';
  let credentialID = 'cred_first';
  configureOpenCodeCredentials({ list: async () => [{ id: credentialID, integrationID: providerID, active: true, value: { type: 'key', key } }] });
  const endpoint = http.createServer((req, res) => {
    res.writeHead(req.headers.authorization === `Bearer ${key}` ? 200 : 401, { 'content-type': 'application/json' });
    res.end('{"data":[{"id":"fixture-model"}]}');
  });
  endpoint.listen(0, '127.0.0.1');
  try {
    await once(endpoint, 'listening');
    const baseURL = `http://127.0.0.1:${endpoint.address().port}/v1`;
    const writeProject = (name, url) => {
      const dir = path.join(root, name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'opencode.json'), JSON.stringify({ providers: { fixture: { settings: { baseURL: url } } } }));
      return dir;
    };
    const checkout = writeProject('first', baseURL);
    const body = { providerID, baseURL, enrich: false };
    await expect(discoverMachineProviderModels(body, checkout)).rejects.toMatchObject({ statusCode: 401 });
    await discoverMachineProviderModels({ ...body, apiKey: key }, checkout);
    expect((await discoverMachineProviderModels(body, checkout)).models[0].id).toBe('fixture-model');
    await expect(discoverMachineProviderModels(body, writeProject('second', baseURL))).rejects.toMatchObject({ statusCode: 401 });
    const changed = `${baseURL}/other`;
    await expect(discoverMachineProviderModels({ ...body, baseURL: changed }, writeProject('first', changed))).rejects.toMatchObject({ statusCode: 401 });
    writeProject('first', baseURL);
    credentialID = 'cred_replacement';
    await expect(discoverMachineProviderModels(body, checkout)).rejects.toMatchObject({ statusCode: 401 });
  } finally {
    endpoint.closeAllConnections();
    await new Promise((resolve) => endpoint.close(resolve));
  }
});
