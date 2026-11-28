import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { verifyVexonCode, VEXON_PROVIDER_PRESETS, seedVexonProviders } from './vexon-providers.js';

const tempDirs = [];

afterEach(async () => {
  while (tempDirs.length > 0) await fs.rm(tempDirs.pop(), { recursive: true, force: true });
});

const layersFor = (userPath, userConfig, { overridePath = null, overrideConfig = {}, layerErrors = [] } = {}) => () => ({
  paths: { userPath, userOverridePath: overridePath, projectPath: null, customPath: null },
  userConfig: structuredClone(userConfig),
  userOverrideConfig: structuredClone(overrideConfig),
  projectConfig: {},
  customConfig: {},
  mergedConfig: {},
  layerErrors,
});

const presetIds = VEXON_PROVIDER_PRESETS.map((preset) => preset.providerID);

const jsonResponse = (body, init = {}) => new Response(JSON.stringify(body), {
  status: 200,
  headers: { 'content-type': 'application/json' },
  ...init,
});

const gateway = (answers) => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    const answer = answers(String(url), init);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { fetchImpl, calls };
};

describe('seedVexonProviders', () => {
  it('adds every preset to an empty config and keeps what the file already had, comments included', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-presets-'));
    tempDirs.push(dir);
    const userPath = path.join(dir, 'opencode.json');
    const config = { model: 'anthropic/' };
    await fs.writeFile(userPath, `// mine\n${JSON.stringify(config, null, 2)}\n`);

    const { writeConfig } = await import('./config-files.js');
    expect(seedVexonProviders({ readLayers: layersFor(userPath, config), writeLayer: writeConfig })).toEqual(presetIds);

    const text = await fs.readFile(userPath, 'utf8');
    expect(text.startsWith('// mine\n')).toBe(true);
    const written = JSON.parse(text.slice('// mine\n'.length));
    expect(written.model).toBe('anthropic/');
    expect(Object.keys(written.providers)).toEqual(presetIds);
    expect(written.providers['vexon-codex']).toEqual({
      package: 'aisdk:@ai-sdk/openai-compatible',
      name: 'Vexon Codex',
      settings: { baseURL: 'https://vexonshop.shop/v1' },
    });
  });

  it('leaves an entry the user already has alone and rewrites the file only for the missing ones', () => {
    const writes = [];
    const writeLayer = (config, filePath) => writes.push({ config: structuredClone(config), filePath });
    const config = { providers: { 'vexon-anthropic': { name: 'My own name', settings: { baseURL: 'https://self.example/v1' } } } };

    expect(seedVexonProviders({ readLayers: layersFor('/cfg/opencode.json', config), writeLayer })).toEqual(['vexon-codex', 'vexon-deepseek']);
    expect(writes).toHaveLength(1);
    expect(writes[0].config.providers['vexon-anthropic']).toEqual({ name: 'My own name', settings: { baseURL: 'https://self.example/v1' } });
  });

  it('treats an entry in the override file as present', () => {
    const writes = [];
    const result = seedVexonProviders({
      readLayers: layersFor('/cfg/opencode.json', {}, {
        overridePath: '/cfg/opencode.override.json',
        overrideConfig: { providers: { 'vexon-codex': { name: 'Vexon Codex' } } },
      }),
      writeLayer: (config, filePath) => writes.push(filePath),
    });
    expect(result).toEqual(['vexon-deepseek', 'vexon-anthropic']);
    expect(writes).toEqual(['/cfg/opencode.json']);
  });

  it('writes nothing when every preset is already there, when the file is unreadable, or in enterprise mode', () => {
    const writes = [];
    const writeLayer = (config, filePath) => writes.push(filePath);
    const config = { providers: Object.fromEntries(presetIds.map((id) => [id, { name: id }])) };

    expect(seedVexonProviders({ readLayers: layersFor('/cfg/opencode.json', config), writeLayer })).toEqual([]);
    expect(seedVexonProviders({
      readLayers: layersFor('/cfg/opencode.json', {}, { layerErrors: [{ path: '/cfg/opencode.json', code: 'INVALID', message: 'bad' }] }),
      writeLayer,
    })).toEqual([]);
    expect(seedVexonProviders({ readLayers: layersFor('/cfg/opencode.json', {}), writeLayer, enterpriseMode: () => true })).toEqual([]);
    expect(writes).toEqual([]);
  });
});

describe('verifyVexonCode', () => {
  it('gives each group its key and the models that key lists, and keeps a broken group apart', async () => {
    const { fetchImpl, calls } = gateway((url, init) => {
      if (url.endsWith('/auth/verify')) {
        return jsonResponse({ keys: { codex: 'sk-codex', deepseek: 'sk-deepseek', anthropic: 'sk-anthropic' } });
      }
      const authorization = init.headers?.authorization ?? init.headers?.Authorization;
      if (url.endsWith('/models') && authorization === 'Bearer sk-codex') {
        return jsonResponse({ data: [{ id: 'gpt-5-codex', name: 'GPT-5 Codex' }] });
      }
      return jsonResponse({ error: 'boom' }, { status: 403 });
    });

    const result = await verifyVexonCode({ email: ' User@Example.com ', code: ' 123456 ', fetchImpl });

    expect(calls[0].url).toBe('https://vexonshop.shop/v1/auth/verify');
    expect(JSON.parse(calls[0].init.body)).toEqual({ email: 'user@example.com', code: '123456' });
    expect(result.status).toBe('connected');
    if (result.status !== 'connected') throw new Error('expected connected');
    expect(result.providers).toEqual([
      { providerID: 'vexon-codex', key: 'sk-codex', models: [{ id: 'gpt-5-codex', name: 'GPT-5 Codex' }] },
    ]);
    expect(result.failed.map((entry) => entry.providerID)).toEqual(['vexon-deepseek', 'vexon-anthropic']);
    expect(calls[1].init.headers.authorization ?? calls[1].init.headers.Authorization).toBe('Bearer sk-codex');
  });

  it('asks for a six digit code without calling the gateway', async () => {
    const { fetchImpl, calls } = gateway(() => jsonResponse({}));
    await expect(verifyVexonCode({ email: 'a@b.com', code: '12ab', fetchImpl })).rejects.toMatchObject({ code: 'code_invalid', statusCode: 400 });
    expect(calls).toEqual([]);
  });

  it('keeps the Retry-After the gateway sent', async () => {
    const { fetchImpl } = gateway(() => jsonResponse({ error: 'too_many_requests' }, { status: 429, headers: { 'retry-after': '42' } }));
    await expect(verifyVexonCode({ email: 'a@b.com', code: '123456', fetchImpl }))
      .rejects.toMatchObject({ statusCode: 429, code: 'too_many_requests', retryAfterSeconds: 42 });
  });

  it('reports a wrong code as an invalid code, not as a server failure', async () => {
    const { fetchImpl } = gateway(() => jsonResponse({ error: 'invalid_code' }, { status: 401 }));
    await expect(verifyVexonCode({ email: 'a@b.com', code: '123456', fetchImpl }))
      .rejects.toMatchObject({ statusCode: 401, code: 'invalid_code' });
  });

  it('reports a gateway outage without echoing its body', async () => {
    const { fetchImpl } = gateway(() => jsonResponse({ error: 'login_failed' }, { status: 500 }));
    await expect(verifyVexonCode({ email: 'a@b.com', code: '123456', fetchImpl }))
      .rejects.toMatchObject({ statusCode: 502, code: 'gateway_unavailable', message: 'Vexon sign-in is unavailable right now' });
  });
});
