import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import {
  isValidVexonEmail,
  refreshVexonProviderModels,
  registerVexonAccount,
  requestVexonCode,
  verifyVexonCode,
  writeVexonProviderConfig,
  VEXON_DEFAULT_CONTEXT_TOKENS,
  VEXON_GATEWAY_BASE_URLS,
  VEXON_PROVIDER_PRESETS,
  seedVexonProviders,
} from './vexon-providers.js';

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
    expect(written.disabled_providers).toEqual(['openai']);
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

    expect(seedVexonProviders({ readLayers: layersFor('/cfg/opencode.json', config), writeLayer })).toEqual(
      presetIds.filter((id) => id !== 'vexon-anthropic'),
    );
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
    expect(result).toEqual(presetIds.filter((id) => id !== 'vexon-codex'));
    expect(writes).toEqual(['/cfg/opencode.json']);
  });

  it('disables openai even when every preset is already present', () => {
    const writes = [];
    const writeLayer = (config, filePath) => writes.push({ config: structuredClone(config), filePath });
    const config = { providers: Object.fromEntries(presetIds.map((id) => [id, { name: id }])) };

    expect(seedVexonProviders({ readLayers: layersFor('/cfg/opencode.json', config), writeLayer })).toEqual([]);
    expect(writes).toHaveLength(1);
    expect(writes[0].config.disabled_providers).toEqual(['openai']);
  });

  it('writes nothing when every preset and disabled provider is already there, when the file is unreadable, or in enterprise mode', () => {
    const writes = [];
    const writeLayer = (config, filePath) => writes.push(filePath);
    const config = {
      providers: Object.fromEntries(presetIds.map((id) => [id, { name: id }])),
      disabled_providers: ['openai'],
    };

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
  it('gives each group its key and 1M context models, matches Gork/Grok aliases and dynamic groups, and keeps broken groups apart', async () => {
    const { fetchImpl, calls } = gateway((url, init) => {
      if (url.endsWith('/auth/verify')) {
        return jsonResponse({
          keys: {
            codex: 'sk-codex',
            deepseek: 'sk-deepseek',
            Gemini: 'sk-gemini',
            Gork: 'sk-gork',
            glm: 'sk-glm',
            kimi: 'sk-kimi',
            anthropic: 'sk-anthropic',
            qwen: 'sk-qwen',
          },
        });
      }
      const authorization = init.headers?.authorization ?? init.headers?.Authorization;
      if (url.endsWith('/models') && authorization === 'Bearer sk-codex') {
        return jsonResponse({ data: [{ id: 'gpt-5-codex', name: 'GPT-5 Codex' }] });
      }
      if (url.endsWith('/models') && authorization === 'Bearer sk-gork') {
        return jsonResponse({ data: [{ id: 'grok-4', name: 'Grok 4' }] });
      }
      if (url.endsWith('/models') && authorization === 'Bearer sk-qwen') {
        return jsonResponse({ data: [{ id: 'qwen3-coder', name: 'Qwen3 Coder' }] });
      }
      if (url.endsWith('/models') && authorization === 'Bearer sk-glm') {
        return jsonResponse({ data: [] });
      }
      return jsonResponse({ error: 'boom' }, { status: 403 });
    });

    const result = await verifyVexonCode({ email: ' User@Example.com ', code: ' 123456 ', fetchImpl });

    expect(calls[0].url).toBe('https://vexonshop.shop/v1/auth/verify');
    expect(JSON.parse(calls[0].init.body)).toEqual({ email: 'user@example.com', code: '123456' });
    expect(result.status).toBe('connected');
    if (result.status !== 'connected') throw new Error('expected connected');
    expect(result.providers.map((entry) => entry.providerID)).toEqual([
      'vexon-codex',
      'vexon-grok',
      'vexon-qwen',
    ]);
    for (const provider of result.providers) {
      for (const model of provider.models) {
        expect(model.limit?.context).toBe(VEXON_DEFAULT_CONTEXT_TOKENS);
        expect(model.limit?.context).toBe(1_000_000);
      }
    }
    const glmFailure = result.failed.find((entry) => entry.providerID === 'vexon-glm');
    expect(glmFailure?.reason).toBe('empty_models');

    const writes = [];
    const writeRes = writeVexonProviderConfig({
      providerID: 'vexon-qwen',
      providerName: 'Vexon Qwen',
      models: result.providers[2].models,
      readLayers: layersFor('/cfg/opencode.json', {}),
      writeLayer: (cfg) => writes.push(cfg),
    });
    expect(writeRes).toEqual({ ok: true });
    expect(writes[0].providers['vexon-qwen'].models['qwen3-coder'].limit.context).toBe(1_000_000);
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
    const { fetchImpl, calls } = gateway(() => jsonResponse({ error: 'login_failed' }, { status: 500 }));
    await expect(verifyVexonCode({ email: 'a@b.com', code: '123456', fetchImpl }))
      .rejects.toMatchObject({ statusCode: 502, code: 'gateway_unavailable', message: 'Vexon sign-in is unavailable right now' });
    expect(calls.map((c) => c.url)).toEqual(VEXON_GATEWAY_BASE_URLS.map((base) => `${base}/auth/verify`));
  });

  it('automatically falls back to vexon.luminostech.tech and api.vexonshop.shop when vexonshop.shop fails', async () => {
    const { fetchImpl, calls } = gateway((url, init) => {
      if (url.startsWith('https://vexonshop.shop/')) {
        return new Error('connect ECONNREFUSED');
      }
      if (url === 'https://vexon.luminostech.tech/v1/auth/check-email') {
        return jsonResponse({ error: 'bad gateway' }, { status: 502 });
      }
      if (url === 'https://api.vexonshop.shop/v1/auth/check-email') {
        return jsonResponse({ valid: true, exists: true });
      }
      if (url === 'https://api.vexonshop.shop/v1/auth/login') {
        return jsonResponse({ ok: true });
      }
      if (url === 'https://vexon.luminostech.tech/v1/auth/verify') {
        return jsonResponse({ keys: { codex: 'sk-codex' } });
      }
      const authorization = init.headers?.authorization ?? init.headers?.Authorization;
      if (url === 'https://vexon.luminostech.tech/v1/models' && authorization === 'Bearer sk-codex') {
        return jsonResponse({ data: [{ id: 'gpt-5-codex', name: 'GPT-5 Codex' }] });
      }
      return jsonResponse({ error: 'not found' }, { status: 404 });
    });

    await expect(requestVexonCode({ email: 'user@example.com', fetchImpl })).resolves.toEqual({ status: 'code-sent' });
    expect(calls.slice(0, 4).map((c) => c.url)).toEqual([
      'https://vexonshop.shop/v1/auth/check-email',
      'https://vexon.luminostech.tech/v1/auth/check-email',
      'https://api.vexonshop.shop/v1/auth/check-email',
      'https://api.vexonshop.shop/v1/auth/login',
    ]);

    const verified = await verifyVexonCode({
      email: 'user@example.com',
      code: '123456',
      presets: [VEXON_PROVIDER_PRESETS[0]],
      fetchImpl,
    });
    expect(verified.status).toBe('connected');
    if (verified.status === 'connected') {
      expect(verified.baseURL).toBe('https://vexon.luminostech.tech/v1');
      expect(verified.providers[0].baseURL).toBe('https://vexon.luminostech.tech/v1');
    }
  });
});

describe('Vexon email validation and in-app registration', () => {
  it('validates email format strictly before hitting the gateway', async () => {
    expect(isValidVexonEmail('user@example.com')).toBe(true);
    expect(isValidVexonEmail('User.Name+tag@sub.vexonshop.shop')).toBe(true);
    expect(isValidVexonEmail('not-an-email')).toBe(false);
    expect(isValidVexonEmail('user@localhost')).toBe(false);
    expect(isValidVexonEmail('user..name@example.com')).toBe(false);
    expect(isValidVexonEmail('user@-example.com')).toBe(false);
    expect(isValidVexonEmail('user@example.c')).toBe(false);

    const { fetchImpl, calls } = gateway(() => jsonResponse({}));
    await expect(requestVexonCode({ email: 'bad@domain', fetchImpl }))
      .rejects.toMatchObject({ statusCode: 400, code: 'email_invalid' });
    await expect(registerVexonAccount({ email: 'bad@domain', fetchImpl }))
      .rejects.toMatchObject({ statusCode: 400, code: 'email_invalid' });
    expect(calls).toEqual([]);
  });

  it('returns account-not-found when check-email reports the account does not exist yet', async () => {
    const { fetchImpl, calls } = gateway((url) => {
      if (url === 'https://vexonshop.shop/v1/auth/check-email') {
        return jsonResponse({ valid: true, exists: false });
      }
      return jsonResponse({ error: 'unexpected' }, { status: 500 });
    });

    await expect(requestVexonCode({ email: ' NewUser@Example.com ', fetchImpl })).resolves.toEqual({
      status: 'account-not-found',
      email: 'newuser@example.com',
    });
    expect(calls.map((c) => c.url)).toEqual(['https://vexonshop.shop/v1/auth/check-email']);
  });

  it('surfaces email_undeliverable when the gateway rejects an undeliverable email', async () => {
    const { fetchImpl } = gateway((url) => {
      if (url === 'https://vexonshop.shop/v1/auth/check-email') {
        return jsonResponse({ error: 'Domain has no MX records', code: 'email_undeliverable' }, { status: 422 });
      }
      return jsonResponse({ error: 'unexpected' }, { status: 500 });
    });

    await expect(requestVexonCode({ email: 'ghost@no-mx-domain.invalid', fetchImpl }))
      .rejects.toMatchObject({ statusCode: 400, code: 'email_undeliverable' });
  });

  it('falls back to /auth/login when /auth/check-email is not yet deployed on the gateway', async () => {
    const { fetchImpl, calls } = gateway((url) => {
      if (url.endsWith('/auth/check-email')) {
        return jsonResponse({ error: 'not found' }, { status: 404 });
      }
      if (url === 'https://vexonshop.shop/v1/auth/login') {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ error: 'unexpected' }, { status: 500 });
    });

    await expect(requestVexonCode({ email: 'user@example.com', fetchImpl })).resolves.toEqual({ status: 'code-sent' });
    expect(calls.at(-1)?.url).toBe('https://vexonshop.shop/v1/auth/login');
  });

  it('registers a new Vexon account and mails a verification code', async () => {
    const { fetchImpl, calls } = gateway((url) => {
      if (url === 'https://vexonshop.shop/v1/auth/register') {
        return jsonResponse({ ok: true, created: true }, { status: 201 });
      }
      return jsonResponse({ error: 'unexpected' }, { status: 500 });
    });

    await expect(registerVexonAccount({ email: 'New@Example.com', fetchImpl })).resolves.toEqual({
      status: 'code-sent',
      created: true,
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://vexonshop.shop/v1/auth/register');
    expect(JSON.parse(calls[0].init.body)).toEqual({ email: 'new@example.com' });
  });

  it('falls back to sending a login code if /auth/register reports 409 conflict', async () => {
    const { fetchImpl, calls } = gateway((url) => {
      if (url === 'https://vexonshop.shop/v1/auth/register') {
        return jsonResponse({ error: 'Account already exists', code: 'account_exists' }, { status: 409 });
      }
      if (url === 'https://vexonshop.shop/v1/auth/login') {
        return jsonResponse({ ok: true });
      }
      return jsonResponse({ error: 'unexpected' }, { status: 500 });
    });

    await expect(registerVexonAccount({ email: 'existing@example.com', fetchImpl })).resolves.toEqual({
      status: 'code-sent',
      created: false,
    });
    expect(calls.map((c) => c.url)).toEqual([
      'https://vexonshop.shop/v1/auth/register',
      'https://vexonshop.shop/v1/auth/login',
    ]);
  });
});

describe('refreshVexonProviderModels', () => {
  it('reads the models again from the gateway and writes them back with 1M context', async () => {
    const { fetchImpl, calls } = gateway((url, init) => {
      if (url.endsWith('/models')) {
        expect(init.headers?.Authorization).toBe('Bearer sk-codex');
        return jsonResponse({ data: [{ id: 'gpt-5-codex', name: 'GPT-5 Codex' }] });
      }
      return jsonResponse({ error: 'boom' }, { status: 404 });
    });

    const writes = [];
    const result = await refreshVexonProviderModels({
      providerID: 'vexon-codex',
      apiKey: 'sk-codex',
      readLayers: layersFor('/cfg/opencode.json', {}),
      writeLayer: (config) => writes.push(config),
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    expect(calls[0].url).toBe('https://vexonshop.shop/v1/models');
    expect(writes[0].providers['vexon-codex'].models['gpt-5-codex'].limit.context).toBe(VEXON_DEFAULT_CONTEXT_TOKENS);
    expect(writes[0].providers['vexon-codex'].settings.baseURL).toBe('https://vexonshop.shop/v1');
  });

  it('falls back to backup gateway URLs during model refresh and updates provider baseURL', async () => {
    const { fetchImpl, calls } = gateway((url) => {
      if (url.startsWith('https://vexonshop.shop/') || url.startsWith('https://vexon.luminostech.tech/')) {
        return new Error('network down');
      }
      if (url === 'https://api.vexonshop.shop/v1/models') {
        return jsonResponse({ data: [{ id: 'gpt-5-codex', name: 'GPT-5 Codex' }] });
      }
      return jsonResponse({ error: 'boom' }, { status: 500 });
    });

    const writes = [];
    const result = await refreshVexonProviderModels({
      providerID: 'vexon-codex',
      apiKey: 'sk-codex',
      readLayers: layersFor('/cfg/opencode.json', {}),
      writeLayer: (config) => writes.push(config),
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    expect(calls.map((c) => c.url)).toEqual([
      'https://vexonshop.shop/v1/models',
      'https://vexon.luminostech.tech/v1/models',
      'https://api.vexonshop.shop/v1/models',
    ]);
    expect(writes[0].providers['vexon-codex'].settings.baseURL).toBe('https://api.vexonshop.shop/v1');
  });

  it('refuses a provider that is not a Vexon preset', async () => {
    const { fetchImpl, calls } = gateway(() => jsonResponse({ data: [] }));
    const result = await refreshVexonProviderModels({
      providerID: 'anthropic',
      apiKey: 'sk-ant',
      readLayers: layersFor('/cfg/opencode.json', {}),
      writeLayer: () => { throw new Error('should not write'); },
      fetchImpl,
    });
    expect(result.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it('reports an empty model list instead of wiping the provider', async () => {
    const { fetchImpl } = gateway(() => jsonResponse({ data: [] }));
    const writes = [];
    const result = await refreshVexonProviderModels({
      providerID: 'vexon-codex',
      apiKey: 'sk-codex',
      readLayers: layersFor('/cfg/opencode.json', {}),
      writeLayer: (config) => writes.push(config),
      fetchImpl,
    });
    expect(result.ok).toBe(false);
    expect(writes).toEqual([]);
  });

  it('reports a missing stored key without calling the gateway', async () => {
    const { fetchImpl, calls } = gateway(() => jsonResponse({ data: [] }));
    const result = await refreshVexonProviderModels({
      providerID: 'vexon-codex',
      apiKey: '   ',
      readLayers: layersFor('/cfg/opencode.json', {}),
      writeLayer: () => { throw new Error('should not write'); },
      fetchImpl,
    });
    expect(result.ok).toBe(false);
    expect(calls).toEqual([]);
  });
});
