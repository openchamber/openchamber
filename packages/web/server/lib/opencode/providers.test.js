import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import fs from 'fs';
import os from 'os';
import path from 'path';

import {
  upsertProviderConfig,
  validateCustomProviderConfig,
  getProviderSources,
  removeProviderConfig,
} from './providers.js';
import { OPENCODE_CONFIG_DIR } from './config-files.js';

let projectDir;

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf8');
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

describe('custom provider config persistence', () => {
  beforeEach(() => {
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-provider-'));
  });

  afterEach(() => {
    fs.rmSync(projectDir, { recursive: true, force: true });
  });

  test('discovery works without static models and switching to manual clears it', () => {
    writeJson(path.join(projectDir, '.opencode', 'opencode.json'), {});
    const base = { name: 'Gateway', settings: { baseURL: 'https://example.com/v1' }, env: ['GW_KEY'] };
    const discovery = { format: 'openrouter', path: '/catalog' };
    const save = (fields) => upsertProviderConfig('gateway', { ...base, ...fields }, projectDir, 'project');
    const { path: file } = save({ discovery, models: {} });
    expect(getProviderSources('gateway', projectDir).config.discovery).toEqual(discovery);
    expect(() => save({ discovery: { format: 'openai', path: '//other.example' }, models: {} })).toThrow();
    save({ discovery: null, models: { m: { name: 'My model' } } });
    expect(readJson(file).providers.gateway.discovery).toBeUndefined();
  });

  test('validateCustomProviderConfig rejects invalid endpoint and credentials shape', () => {
    expect(validateCustomProviderConfig('Bad Id', {
      name: 'X',
      options: { baseURL: 'https://api.example.com' },
      models: { m: { name: 'M' } },
    }).ok).toBe(false);

    expect(validateCustomProviderConfig('ok', {
      name: 'X',
      options: { baseURL: 'ftp://api.example.com' },
      models: { m: { name: 'M' } },
    }).error).toContain('http://');

    expect(validateCustomProviderConfig('ok', {
      name: 'X',
      options: { baseURL: 'https://api.example.com' },
      models: {},
    }).ok).toBe(false);
  });

  test('validateCustomProviderConfig rejects missing credentials', () => {
    expect(validateCustomProviderConfig('ok', {
      name: 'X',
      options: { baseURL: 'https://api.example.com' },
      models: { m: { name: 'M' } },
    }).ok).toBe(false);

    expect(validateCustomProviderConfig('ok', {
      name: 'X',
      options: { baseURL: 'https://api.example.com' },
      models: { m: { name: 'M' } },
    }, { hasStoredAuth: true }).ok).toBe(true);

    expect(validateCustomProviderConfig('ok', {
      name: 'X',
      env: ['MY_KEY'],
      options: { baseURL: 'https://api.example.com' },
      models: { m: { name: 'M' } },
    }).ok).toBe(true);
  });

  test('accepts the OpenCode Responses and Anthropic adapter packages', () => {
    for (const npm of ['@ai-sdk/openai', '@ai-sdk/anthropic']) {
      const result = validateCustomProviderConfig('ok', {
        name: 'X',
        npm,
        env: ['MY_KEY'],
        options: { baseURL: 'https://api.example.com/v1' },
        models: { m: { name: 'M' } },
      });
      expect(result.ok).toBe(true);
      expect(result.value.config.package).toBe(`aisdk:${npm}`);
    }
  });

  test('rejects unsupported adapter packages', () => {
    for (const packageName of [
      '@example/unsupported',
      '@opencode/ai/providers/amazon-bedrock',
      'aisdk:@opencode/ai/providers/anthropic-compatible',
    ]) {
      const result = validateCustomProviderConfig('ok', {
        name: 'X',
        package: packageName,
        env: ['MY_KEY'],
        settings: { baseURL: 'https://api.example.com/v1' },
        models: { m: { name: 'M' } },
      });

      expect(result.ok).toBe(false);
      expect(result.error).toContain('@ai-sdk/openai');
    }
  });

  test('a form save keeps a built-in model package when reasoning levels change', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      providers: {
        magpie: {
          name: 'Magpie',
          package: 'aisdk:@ai-sdk/openai-compatible',
          env: ['MAGPIE_KEY'],
          settings: { baseURL: 'https://magpie.example.com/v1' },
          models: {
            'group/claude-opus-5.5': {
              name: 'Opus',
              package: '@opencode/ai/providers/anthropic-compatible',
              variants: [{ id: 'high', settings: { effort: 'high' } }],
            },
          },
        },
      },
    });

    const { config } = getProviderSources('magpie', projectDir);
    upsertProviderConfig('magpie', {
      name: config.name,
      package: config.package,
      env: config.env,
      settings: { baseURL: config.settings.baseURL },
      models: {
        'group/claude-opus-5.5': { name: 'Opus', variants: [{ id: 'max', settings: { effort: 'max' } }] },
      },
    }, projectDir, 'project');

    expect(readJson(configPath).providers.magpie.models['group/claude-opus-5.5']).toEqual({
      modelID: 'group/claude-opus-5.5',
      name: 'Opus',
      package: '@opencode/ai/providers/anthropic-compatible',
      variants: [{ id: 'max', settings: { effort: 'max' } }],
    });
    expect(config.models['group/claude-opus-5.5'].package).toBe('@opencode/ai/providers/anthropic-compatible');
  });

  test('built-in provider packages round-trip through source reads and saves', () => {
    for (const packageName of [
      '@opencode/ai/providers/openai-compatible',
      '@opencode/ai/providers/openai-compatible/responses',
      '@opencode/ai/providers/openai-compatible-responses',
      '@opencode/ai/providers/openai',
      '@opencode/ai/providers/openai/chat',
      '@opencode/ai/providers/openai/responses',
      '@opencode/ai/providers/anthropic',
      '@opencode/ai/providers/anthropic-compatible',
    ]) {
      const configPath = path.join(projectDir, '.opencode', 'opencode.json');
      writeJson(configPath, { providers: { native: {
        name: 'Native',
        package: packageName,
        env: ['NATIVE_KEY'],
        settings: { baseURL: 'https://native.example.com/v1', timeout: 5000 },
        models: { m: { name: 'M' } },
      } } });

      const { config } = getProviderSources('native', projectDir);
      upsertProviderConfig('native', { ...config, name: 'Renamed' }, projectDir, 'project');

      expect(readJson(configPath).providers.native).toEqual({
        name: 'Renamed',
        package: packageName,
        env: ['NATIVE_KEY'],
        settings: { baseURL: 'https://native.example.com/v1', timeout: 5000 },
        models: { m: { modelID: 'm', name: 'M' } },
      });
    }
  });

  test('a form save of a hand-written Gemini entry changes only the edited field', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const entry = {
      name: 'Gemini Proxy',
      package: '@opencode/ai/providers/google',
      env: ['GEMINI_KEY'],
      settings: { baseURL: 'https://gemini.example.com/v1beta' },
      compatibility: { maxTokensField: 'max_tokens' },
      models: {
        pro: {
          modelID: 'pro',
          name: 'Pro',
          releaseDate: '2026-01',
          limit: { context: 1_000_000, output: 65_536 },
          capabilities: { reasoning: { supported: true, effort: ['low', 'high'] }, tools: true, input: ['text'], output: ['text'] },
          variants: [{ id: 'high', settings: { thinkingConfig: { thinkingLevel: 'high' } } }],
          ownNote: 'kept',
        },
      },
      ownNote: 'kept',
    };
    writeJson(configPath, { providers: { gemini: entry } });

    const { config } = getProviderSources('gemini', projectDir);
    const formSave = {
      ...config,
      models: { pro: { ...config.models.pro, limit: { context: 900_000, output: 65_536 } } },
    };
    upsertProviderConfig('gemini', formSave, projectDir, 'project');

    const expected = structuredClone(entry);
    expected.models.pro.limit.context = 900_000;
    expect(readJson(configPath).providers.gemini).toEqual(expected);
  });

  test('a package outside the supported list is accepted only as the one the entry already stores', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const save = (providerId, packageName, scope = 'project') => upsertProviderConfig(providerId, {
      name: 'Gemini Proxy',
      package: packageName,
      env: ['GEMINI_KEY'],
      settings: { baseURL: 'https://gemini.example.com/v1beta' },
      models: { pro: { name: 'Pro' } },
    }, projectDir, scope);
    writeJson(configPath, { providers: { gemini: {
      name: 'Gemini Proxy',
      package: '@opencode/ai/providers/google',
      settings: { baseURL: 'https://gemini.example.com/v1beta' },
      models: { pro: { name: 'Pro' } },
    } } });

    expect(() => save('fresh', '@opencode/ai/providers/google')).toThrow('@ai-sdk/openai');
    expect(() => save('gemini', '@opencode/ai/providers/amazon-bedrock')).toThrow('@ai-sdk/openai');
    expect(() => save('gemini', 'aisdk:@example/evil')).toThrow('@ai-sdk/openai');
    expect(readJson(configPath).providers.fresh).toBeUndefined();
    expect(readJson(configPath).providers.gemini.package).toBe('@opencode/ai/providers/google');

    // Another file holding the entry does not vouch for the package in the file being written.
    const customPath = path.join(projectDir, 'custom-opencode.json');
    const previousEnv = process.env.OPENCODE_CONFIG;
    process.env.OPENCODE_CONFIG = customPath;
    try {
      expect(() => save('gemini', '@opencode/ai/providers/google', 'custom')).toThrow('@ai-sdk/openai');
      expect(fs.existsSync(customPath)).toBe(false);
    } finally {
      if (previousEnv === undefined) delete process.env.OPENCODE_CONFIG;
      else process.env.OPENCODE_CONFIG = previousEnv;
    }

    save('gemini', '@opencode/ai/providers/google');
    expect(readJson(configPath).providers.gemini.package).toBe('@opencode/ai/providers/google');
    save('gemini', 'aisdk:@ai-sdk/openai');
    expect(readJson(configPath).providers.gemini.package).toBe('aisdk:@ai-sdk/openai');
  });

  test('upsertProviderConfig writes and round-trips project config', () => {
    const result = upsertProviderConfig('campus-llm', {
      name: 'Campus LLM',
      npm: '@ai-sdk/openai-compatible',
      options: {
        baseURL: 'https://llm.example.edu/v1',
        headers: { 'X-Campus': '1' },
      },
      models: {
        'fast-model': { name: 'Fast' },
      },
      env: ['CAMPUS_KEY'],
    }, projectDir, 'project');

    expect(result.providerId).toBe('campus-llm');
    expect(fs.existsSync(result.path)).toBe(true);
    expect(result.path.startsWith(projectDir)).toBe(true);

    const written = readJson(result.path);
    expect(written.provider).toBeUndefined();
    expect(written.providers['campus-llm']).toEqual({
      name: 'Campus LLM',
      package: 'aisdk:@ai-sdk/openai-compatible',
      env: ['CAMPUS_KEY'],
      settings: { baseURL: 'https://llm.example.edu/v1' },
      headers: { 'X-Campus': '1' },
      models: {
        'fast-model': { modelID: 'fast-model', name: 'Fast' },
      },
    });

    const sources = getProviderSources('campus-llm', projectDir);
    expect(sources.sources.project.exists).toBe(true);
    expect(sources.sources.project.path).toBe(result.path);
  });

  test('upsertProviderConfig writes, keeps and clears model variants', () => {
    const base = {
      name: 'Campus LLM',
      npm: '@ai-sdk/openai-compatible',
      options: { baseURL: 'https://llm.example.edu/v1' },
      env: ['CAMPUS_KEY'],
    };
    const result = upsertProviderConfig('campus-llm', {
      ...base,
      models: { m: { name: 'M', variants: [{ id: 'low', settings: { reasoningEffort: 'low' } }] } },
    }, projectDir, 'project');
    expect(readJson(result.path).providers['campus-llm'].models.m.variants).toEqual([
      { id: 'low', settings: { reasoningEffort: 'low' } },
    ]);

    upsertProviderConfig('campus-llm', { ...base, models: { m: { name: 'M' } } }, projectDir, 'project');
    expect(readJson(result.path).providers['campus-llm'].models.m.variants).toEqual([
      { id: 'low', settings: { reasoningEffort: 'low' } },
    ]);

    upsertProviderConfig('campus-llm', { ...base, models: { m: { name: 'M', variants: [] } } }, projectDir, 'project');
    expect(readJson(result.path).providers['campus-llm'].models.m).toEqual({ modelID: 'm', name: 'M' });
  });

  test('upsertProviderConfig updates existing entry and clears disabled_providers', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      provider: {
        'campus-llm': {
          npm: '@ai-sdk/openai-compatible',
          name: 'Old',
          options: { baseURL: 'https://old.example.edu/v1' },
          models: { a: { name: 'A' } },
        },
      },
      disabled_providers: ['campus-llm', 'other'],
    });

    upsertProviderConfig('campus-llm', {
      name: 'Campus LLM',
      options: { baseURL: 'https://llm.example.edu/v1' },
      models: { b: { name: 'B' } },
      env: ['CAMPUS_KEY'],
    }, projectDir, 'project');

    const written = readJson(configPath);
    expect(written.provider).toBeUndefined();
    expect(written.providers['campus-llm'].name).toBe('Campus LLM');
    expect(written.providers['campus-llm'].models).toEqual({ b: { modelID: 'b', name: 'B' } });
    expect(written.disabled_providers).toEqual(['other']);
  });

  test.each([true, false])('saving a legacy provider migrates setCacheKey=%s and keeps other settings', (setCacheKey) => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const baseURL = 'https://gateway.example.test/v1';
    const form = { name: 'Gateway', package: 'aisdk:@ai-sdk/openai', env: ['GATEWAY_KEY'], settings: { baseURL }, models: { m: { name: 'M' } } };
    writeJson(configPath, {
      provider: {
        gateway: { npm: '@ai-sdk/openai', options: { baseURL, timeout: 45_000, setCacheKey } },
      },
    });

    upsertProviderConfig('gateway', form, projectDir, 'project');
    const saved = readJson(configPath).providers.gateway;
    expect(saved.package).toBe('aisdk:@ai-sdk/openai');
    expect(saved.settings).toEqual({ baseURL, timeout: 45_000 });
    expect(saved.compatibility).toEqual({ supportsPromptCacheKey: setCacheKey });
    upsertProviderConfig('gateway', form, projectDir, 'project');
    expect(readJson(configPath).providers.gateway).toEqual(saved);
  });

  test('saving a v2 provider removes an old leaked option and keeps explicit compatibility', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const baseURL = 'https://gateway.example.test/v1';
    const compatibility = { supportsPromptCacheKey: false, requireReasoning: true };
    writeJson(configPath, {
      providers: {
        gateway: { settings: { baseURL, setCacheKey: true }, compatibility },
      },
    });

    upsertProviderConfig('gateway', {
      name: 'Gateway', env: ['GATEWAY_KEY'], settings: { baseURL }, models: { m: { name: 'M' } },
    }, projectDir, 'project');
    const saved = readJson(configPath).providers.gateway;
    expect(saved.settings).toEqual({ baseURL });
    expect(saved.compatibility).toEqual(compatibility);
  });

  test('upsertProviderConfig preserves unmanaged provider and model metadata', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      provider: {
        'campus-llm': {
          npm: '@ai-sdk/openai-compatible',
          name: 'Old',
          customProviderField: { owner: 'user' },
          env: ['OLD_KEY'],
          options: {
            baseURL: 'https://old.example.edu/v1',
            headers: { 'X-Old': '1' },
            timeout: 45_000,
          },
          models: {
            retained: {
              name: 'Old retained name',
              reasoning: true,
              attachment: true,
              tool_call: true,
              modalities: { input: ['text', 'image', 'pdf'], output: ['text'] },
              limit: { context: 1_050_000, input: 922_000, output: 128_000 },
              options: { instructions: 'Keep this instruction' },
              variants: {
                low: { reasoningEffort: 'low' },
                high: { reasoningEffort: 'high' },
              },
              customModelField: { source: 'manual' },
            },
            removed: {
              name: 'Remove me',
              reasoning: true,
            },
          },
        },
      },
    });

    upsertProviderConfig('campus-llm', {
      name: 'Campus LLM',
      options: { baseURL: 'https://new.example.edu/v1' },
      models: {
        retained: { name: 'Retained model' },
        added: { name: 'Added model' },
      },
    }, projectDir, 'project', { hasStoredAuth: true });

    // A legacy `provider` entry is rewritten in place into `providers` in v2
    // shape: `npm` -> `package`, `options` -> `settings`, `tool_call`/
    // `modalities` -> `capabilities`, variants map -> variants array. Fields v2
    // accepts but ignores (`reasoning`, `attachment`) are dropped.
    const config = readJson(configPath);
    expect(config.provider).toBeUndefined();
    expect(config.providers['campus-llm']).toEqual({
      name: 'Campus LLM',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: {
        baseURL: 'https://new.example.edu/v1',
        timeout: 45_000,
      },
      models: {
        retained: {
          modelID: 'retained',
          name: 'Retained model',
          settings: { instructions: 'Keep this instruction' },
          capabilities: { tools: true, input: ['text', 'image', 'pdf'], output: ['text'] },
          variants: [
            { id: 'low', settings: { reasoningEffort: 'low' } },
            { id: 'high', settings: { reasoningEffort: 'high' } },
          ],
          limit: { context: 1_050_000, input: 922_000, output: 128_000 },
        },
        added: { modelID: 'added', name: 'Added model' },
      },
    });
  });

  test('renaming a model key carries its hidden fields and leaves a sibling on the same provider model alone', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const sibling = { modelID: 'chat', name: 'Fast', limit: { context: 32000, input: 28000 } };
    const provider = { name: 'Campus LLM', env: ['CAMPUS_KEY'], settings: { baseURL: 'https://llm.example.edu/v1' } };
    const high = {
      modelID: 'chat', name: 'High', settings: { effort: 'high' }, releaseDate: '2026-01-01',
      limit: { context: 16000, output: 4000, input: 12000 },
    };
    writeJson(configPath, { providers: { campus: { ...provider, models: { high, fast: sibling } } } });
    const save = (models) => {
      upsertProviderConfig('campus', { ...provider, models }, projectDir, 'project');
      return readJson(configPath).providers.campus.models;
    };
    const fast = { modelID: 'chat', name: 'Fast', limit: { context: 32000 } };
    const renamed = { ...high, limit: { output: 8000, input: 12000 } };

    const rename = {
      deep: { modelID: 'chat', name: 'High', renamedFrom: 'high', limit: { context: null, output: 8000 } },
      fast,
    };
    expect(save(rename)).toEqual({ deep: renamed, fast: sibling });
    // The same save again, as after a failed key write: the old key is already gone.
    expect(save(rename)).toEqual({ deep: renamed, fast: sibling });

    // A new model that takes the key the renamed one left inherits nothing from it.
    expect(save({
      deeper: { modelID: 'chat', name: 'High', renamedFrom: 'deep' },
      deep: { modelID: 'deep', name: 'New' },
      fast,
    })).toEqual({ deeper: renamed, deep: { modelID: 'deep', name: 'New' }, fast: sibling });
  });

  test('renaming a provider keeps canonical and model compatibility', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      providers: {
        'openai-proxy': {
          canonical: 'openai',
          name: 'Old name',
          package: 'aisdk:@ai-sdk/openai-compatible',
          env: ['PROXY_KEY'],
          settings: { baseURL: 'https://proxy.example.com/v1' },
          models: {
            'gpt-5': {
              modelID: 'gpt-5',
              name: 'GPT-5',
              compatibility: { reasoningField: 'reasoning_content', requireReasoning: true, maxTokensField: 'max_tokens' },
            },
          },
        },
      },
    });

    upsertProviderConfig('openai-proxy', {
      name: 'New name',
      env: ['PROXY_KEY'],
      settings: { baseURL: 'https://proxy.example.com/v1' },
      models: { 'gpt-5': { name: 'GPT-5' } },
    }, projectDir, 'project');

    expect(readJson(configPath).providers['openai-proxy']).toEqual({
      canonical: 'openai',
      name: 'New name',
      package: 'aisdk:@ai-sdk/openai-compatible',
      env: ['PROXY_KEY'],
      settings: { baseURL: 'https://proxy.example.com/v1' },
      models: {
        'gpt-5': {
          modelID: 'gpt-5',
          name: 'GPT-5',
          compatibility: { reasoningField: 'reasoning_content', requireReasoning: true, maxTokensField: 'max_tokens' },
        },
      },
    });
  });

  test('the client certificate is written beside other settings, kept when the payload has none, and removed by null', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      providers: {
        gw: {
          name: 'Gateway',
          package: 'aisdk:@ai-sdk/openai-compatible',
          env: ['GW_KEY'],
          settings: { baseURL: 'https://gw.example.com/v1', timeout: 60000 },
          models: { m: { modelID: 'm', name: 'M' } },
        },
      },
    });
    const save = (settings) => upsertProviderConfig('gw', {
      name: 'Gateway', env: ['GW_KEY'], settings, models: { m: { name: 'M' } },
    }, projectDir, 'project');

    const tls = { cert: '{file:/etc/client.pem}', key: '{file:/etc/client.key}', passphrase: ' two words ' };
    save({ baseURL: 'https://gw.example.com/v1', tls: { ...tls, cert: ` ${tls.cert} ` } });
    expect(readJson(configPath).providers.gw.settings).toEqual({ baseURL: 'https://gw.example.com/v1', timeout: 60000, tls });

    // A form that never read the stored entry sends no certificate.
    save({ baseURL: 'https://gw.example.com/v1' });
    expect(readJson(configPath).providers.gw.settings).toEqual({ baseURL: 'https://gw.example.com/v1', timeout: 60000, tls });

    save({ baseURL: 'https://gw.example.com/v1', tls: null });
    expect(readJson(configPath).providers.gw.settings).toEqual({ baseURL: 'https://gw.example.com/v1', timeout: 60000 });

    expect(() => save({ baseURL: 'https://gw.example.com/v1', tls: { cert: '{file:/etc/client.pem}' } }))
      .toThrow('A client certificate needs both the certificate and the key');
  });

  test('the canonical provider is written, kept when the payload has none, cleared by null, and refused when malformed', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const save = (fields) => upsertProviderConfig('cc', {
      name: 'Command Code',
      env: ['CC_KEY'],
      settings: { baseURL: 'https://cc.example.com/v1' },
      models: { 'anthropic/claude-sonnet-4.5': { name: 'Sonnet' } },
      ...fields,
    }, projectDir, 'project');

    save({ canonical: ' openrouter ' });
    expect(readJson(configPath).providers.cc.canonical).toBe('openrouter');

    // A form that never read the stored entry sends no canonical provider.
    save({});
    expect(readJson(configPath).providers.cc.canonical).toBe('openrouter');

    save({ canonical: 'wafer.ai' });
    expect(readJson(configPath).providers.cc.canonical).toBe('wafer.ai');

    save({ canonical: null });
    expect(readJson(configPath).providers.cc).not.toHaveProperty('canonical');

    for (const canonical of [42, '', '  ', 'open router']) {
      expect(() => save({ canonical })).toThrow('Canonical provider must be a provider ID');
    }
    expect(readJson(configPath).providers.cc).not.toHaveProperty('canonical');
  });

  test('model prices are written, kept when the payload has none, removed by null, and refused when malformed', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const save = (model) => upsertProviderConfig('gw', {
      name: 'Gateway',
      env: ['GW_KEY'],
      settings: { baseURL: 'https://gw.example.com/v1' },
      models: { m: { name: 'M', ...model } },
    }, projectDir, 'project');
    const storedCost = () => readJson(configPath).providers.gw.models.m.cost;

    save({ cost: { input: 3, output: 15, cache: { read: 0.3, write: 3.75 } } });
    expect(storedCost()).toEqual({ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } });

    save({});
    expect(storedCost()).toEqual({ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } });

    save({ cost: { input: 0, output: 0.6, cache: {} } });
    expect(storedCost()).toEqual({ input: 0, output: 0.6 });

    save({ cost: null });
    expect(readJson(configPath).providers.gw.models.m).not.toHaveProperty('cost');

    for (const cost of [{ input: 1 }, { input: -1, output: 2 }, { input: '1', output: 2 }, { input: 1, output: 2, tier: { type: 'context', size: 200000 } }, [{ input: 1, output: 2 }]]) {
      expect(() => save({ cost })).toThrow('Model "m" prices need input and output, each a number of 0 or more');
    }
    expect(readJson(configPath).providers.gw.models.m).not.toHaveProperty('cost');
  });

  test('a new or cleared base price keeps the context tiers of a stored price list or a lone tier', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const tier = { tier: { type: 'context', size: 200000 }, input: 6, output: 22.5, cache: { read: 0.6, write: 7.5 } };
    writeJson(configPath, {
      providers: {
        gw: {
          name: 'Gateway',
          package: 'aisdk:@ai-sdk/openai-compatible',
          env: ['GW_KEY'],
          settings: { baseURL: 'https://gw.example.com/v1' },
          models: { m: { modelID: 'm', name: 'M', cost: [{ input: 3, output: 15 }, tier] } },
        },
      },
    });
    const save = (cost) => upsertProviderConfig('gw', {
      name: 'Gateway', env: ['GW_KEY'], settings: { baseURL: 'https://gw.example.com/v1' }, models: { m: { name: 'M', cost } },
    }, projectDir, 'project');

    save({ input: 2.5, output: 12 });
    expect(readJson(configPath).providers.gw.models.m.cost).toEqual([{ input: 2.5, output: 12 }, tier]);

    save(null);
    expect(readJson(configPath).providers.gw.models.m.cost).toEqual([tier]);

    const config = readJson(configPath);
    config.providers.gw.models.m.cost = tier;
    writeJson(configPath, config);
    save({ input: 2.5, output: 12 });
    expect(readJson(configPath).providers.gw.models.m.cost).toEqual([{ input: 2.5, output: 12 }, tier]);

    config.providers.gw.models.m.cost = tier;
    writeJson(configPath, config);
    save(null);
    expect(readJson(configPath).providers.gw.models.m.cost).toEqual(tier);
  });

  test('a provider with its own connection settings is refused as a canonical source', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const gateway = {
      name: 'Gateway',
      env: ['MTLS_KEY'],
      settings: { baseURL: 'https://mtls.example.com/v1', tls: { cert: '{file:/etc/client.pem}', key: '{file:/etc/client.key}' } },
      models: { fast: { name: 'Fast' } },
    };
    upsertProviderConfig('mtls', gateway, projectDir, 'project');
    const save = (canonical) => upsertProviderConfig('other', {
      name: 'Other',
      env: ['OTHER_KEY'],
      settings: { baseURL: 'https://other.example.com/v1' },
      models: { fast: { name: 'Fast' } },
      canonical,
    }, projectDir, 'project');

    // OpenCode would copy the certificate of `mtls` into `other` and present it to other.example.com.
    expect(() => save('mtls')).toThrow('Provider "mtls" sets its own connection settings');
    expect(readJson(configPath).providers).not.toHaveProperty('other');

    save('openrouter');
    expect(readJson(configPath).providers.other.canonical).toBe('openrouter');
  });

  test('a form save keeps the type of a hand-marked image model', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      providers: {
        wawa: {
          name: 'Wawa',
          package: 'aisdk:@ai-sdk/openai-compatible',
          env: ['WAWA_KEY'],
          settings: { baseURL: 'https://wawa.example.com/v1' },
          models: { flare: { modelID: 'flare', name: 'Flare', type: 'image' } },
        },
      },
    });

    // The form manages no model type, so its payload has none.
    upsertProviderConfig('wawa', {
      name: 'Wawa',
      env: ['WAWA_KEY'],
      settings: { baseURL: 'https://wawa.example.com/v1' },
      models: { flare: { name: 'Flare' } },
    }, projectDir, 'project');

    expect(readJson(configPath).providers.wawa.models.flare).toEqual({ modelID: 'flare', name: 'Flare', type: 'image' });
  });

  test('a form save writes the type it sends, any type OpenCode knows', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      providers: {
        wawa: {
          name: 'Wawa',
          package: 'aisdk:@ai-sdk/openai-compatible',
          env: ['WAWA_KEY'],
          settings: { baseURL: 'https://wawa.example.com/v1' },
          models: { flare: { modelID: 'flare', name: 'Flare', type: 'image' } },
        },
      },
    });

    upsertProviderConfig('wawa', {
      name: 'Wawa',
      env: ['WAWA_KEY'],
      settings: { baseURL: 'https://wawa.example.com/v1' },
      models: { flare: { name: 'Flare', type: 'chat' }, judge: { name: 'Judge', type: 'decision' } },
    }, projectDir, 'project');

    expect(readJson(configPath).providers.wawa.models).toEqual({
      flare: { modelID: 'flare', name: 'Flare', type: 'chat' },
      judge: { modelID: 'judge', name: 'Judge', type: 'decision' },
    });
  });

  test('assigns the OpenAI-compatible image package to OpenAI-protocol image models and clears it when switched back to chat', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    upsertProviderConfig('wawa', {
      name: 'Wawa',
      package: 'aisdk:@ai-sdk/openai-compatible',
      env: ['WAWA_KEY'],
      settings: { baseURL: 'https://wawa.example.com/v1' },
      models: {
        paint: { name: 'Paint', type: 'image' },
        chat: { name: 'Chat' },
      },
    }, projectDir, 'project');

    expect(readJson(configPath).providers.wawa.models).toEqual({
      paint: {
        modelID: 'paint',
        name: 'Paint',
        type: 'image',
        package: '@opencode/ai/providers/openai-compatible/images',
      },
      chat: { modelID: 'chat', name: 'Chat' },
    });

    upsertProviderConfig('wawa', {
      name: 'Wawa',
      package: 'aisdk:@ai-sdk/openai-compatible',
      env: ['WAWA_KEY'],
      settings: { baseURL: 'https://wawa.example.com/v1' },
      models: {
        paint: { name: 'Paint', type: 'chat' },
        chat: { name: 'Chat' },
      },
    }, projectDir, 'project');

    expect(readJson(configPath).providers.wawa.models.paint).toEqual({
      modelID: 'paint',
      name: 'Paint',
      type: 'chat',
    });

    writeJson(configPath, {
      providers: {
        wawa: {
          name: 'Wawa',
          package: 'aisdk:@ai-sdk/openai-compatible',
          env: ['WAWA_KEY'],
          settings: { baseURL: 'https://wawa.example.com/v1' },
          models: {
            customImg: { modelID: 'customImg', name: 'Custom Image', type: 'image', package: '@opencode/ai/providers/openrouter/images' },
          },
        },
      },
    });

    upsertProviderConfig('wawa', {
      name: 'Wawa',
      package: 'aisdk:@ai-sdk/openai-compatible',
      env: ['WAWA_KEY'],
      settings: { baseURL: 'https://wawa.example.com/v1' },
      models: {
        customImg: { name: 'Custom Image Renamed', type: 'image' },
      },
    }, projectDir, 'project');

    expect(readJson(configPath).providers.wawa.models.customImg).toEqual({
      modelID: 'customImg',
      name: 'Custom Image Renamed',
      type: 'image',
      package: '@opencode/ai/providers/openrouter/images',
    });

    upsertProviderConfig('claude-gw', {
      name: 'Claude Gateway',
      package: 'aisdk:@ai-sdk/anthropic',
      env: ['CLAUDE_KEY'],
      settings: { baseURL: 'https://claude.example.com/v1' },
      models: { paint: { name: 'Paint', type: 'image' } },
    }, projectDir, 'project');

    expect(readJson(configPath).providers['claude-gw'].models.paint).toEqual({
      modelID: 'paint',
      name: 'Paint',
      type: 'image',
    });
  });

  test('switching a provider to Anthropic Messages removes only the default image package', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const save = (packageName) => upsertProviderConfig('wawa', {
      name: 'Wawa',
      package: packageName,
      env: ['WAWA_KEY'],
      settings: { baseURL: 'https://wawa.example.com/v1' },
      models: { paint: { name: 'Paint', type: 'image' }, custom: { name: 'Custom', type: 'image' } },
    }, projectDir, 'project');
    const savedPackages = () => {
      const { paint, custom } = readJson(configPath).providers.wawa.models;
      return { paint: paint.package, custom: custom.package };
    };
    const customPackage = '@opencode/ai/providers/openrouter/images';
    const defaultPackage = '@opencode/ai/providers/openai-compatible/images';
    writeJson(configPath, { providers: { wawa: { models: { custom: { package: customPackage } } } } });

    save('aisdk:@ai-sdk/openai');
    expect(savedPackages()).toEqual({ paint: defaultPackage, custom: customPackage });

    save('aisdk:@ai-sdk/anthropic');
    expect(savedPackages()).toEqual({ paint: undefined, custom: customPackage });
  });

  test('accepts a native v2 payload and keeps the entry in providers', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      providers: {
        native: {
          name: 'Native provider',
          package: 'aisdk:@ai-sdk/openai-compatible',
          settings: { baseURL: 'https://old.example.com/v1', timeout: 30_000 },
          models: { model: { modelID: 'model', name: 'Old model' } },
        },
      },
    });

    upsertProviderConfig('native', {
      name: 'Updated provider',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: 'https://new.example.com/v1' },
      models: { model: { name: 'Updated model' } },
    }, projectDir, 'project', { hasStoredAuth: true });

    const written = readJson(configPath);
    expect(written.provider).toBeUndefined();
    expect(written.providers.native).toEqual({
      name: 'Updated provider',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: 'https://new.example.com/v1', timeout: 30_000 },
      models: { model: { modelID: 'model', name: 'Updated model' } },
    });
  });

  test('rewriting one legacy provider entry leaves the other legacy entries alone', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      provider: {
        legacy: { npm: '@ai-sdk/openai-compatible', name: 'Legacy provider', options: { baseURL: 'https://old.example.com/v1' }, models: { model: { name: 'Old model' } } },
        untouched: { npm: '@ai-sdk/openai-compatible', name: 'Untouched', options: { baseURL: 'https://other.example.com/v1' }, models: { model: { name: 'Other model' } } },
      },
    });

    upsertProviderConfig('legacy', {
      name: 'Updated provider',
      options: { baseURL: 'https://new.example.com/v1' },
      models: { model: { name: 'Updated model' } },
    }, projectDir, 'project', { hasStoredAuth: true });

    const written = readJson(configPath);
    expect(written.provider).toEqual({
      untouched: { npm: '@ai-sdk/openai-compatible', name: 'Untouched', options: { baseURL: 'https://other.example.com/v1' }, models: { model: { name: 'Other model' } } },
    });
    expect(written.providers.legacy.name).toBe('Updated provider');
  });

  test('upsert then remove restores absence', () => {
    upsertProviderConfig('temp-provider', {
      name: 'Temp',
      options: { baseURL: 'https://api.example.com/v1' },
      models: { m: { name: 'M' } },
      env: ['TEMP_KEY'],
    }, projectDir, 'project');

    expect(getProviderSources('temp-provider', projectDir).sources.project.exists).toBe(true);
    expect(removeProviderConfig('temp-provider', projectDir, 'project')).toBe(true);
    expect(getProviderSources('temp-provider', projectDir).sources.project.exists).toBe(false);
  });

  test('failed validation does not write config', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    expect(() => upsertProviderConfig('ok', {
      name: 'X',
      options: { baseURL: 'not-a-url' },
      models: { m: { name: 'M' } },
      env: ['X'],
    }, projectDir, 'project')).toThrow(/Base URL/);
    expect(fs.existsSync(configPath)).toBe(false);
  });

  test('upsert with hasStoredAuth allows config without env', () => {
    const result = upsertProviderConfig('keyed-provider', {
      name: 'Keyed',
      options: { baseURL: 'https://api.example.com/v1' },
      models: { m: { name: 'M' } },
    }, projectDir, 'project', { hasStoredAuth: true });

    expect(result.providerId).toBe('keyed-provider');
    expect(result.config.env).toEqual(undefined);
  });

  test('project-scope edit updates project layer without creating a user entry', () => {
    const providerId = `proj-scope-${Date.now()}`;
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');

    upsertProviderConfig(providerId, {
      name: 'Project Scoped',
      options: { baseURL: 'https://project.example.com/v1' },
      models: { m: { name: 'M' } },
    }, projectDir, 'project', { hasStoredAuth: true });

    upsertProviderConfig(providerId, {
      name: 'Project Scoped Updated',
      options: { baseURL: 'https://project.example.com/v2', headers: { 'X-Project': '1' } },
      models: { m: { name: 'M2' } },
    }, projectDir, 'project', { hasStoredAuth: true });

    const written = readJson(configPath);
    expect(written.providers[providerId]).toEqual({
      name: 'Project Scoped Updated',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: 'https://project.example.com/v2' },
      headers: { 'X-Project': '1' },
      models: { m: { modelID: 'm', name: 'M2' } },
    });

    const sources = getProviderSources(providerId, projectDir);
    expect(sources.sources.project.exists).toBe(true);
    expect(sources.sources.user.exists).toBe(false);
    expect(sources.sources.custom.exists).toBe(false);

    for (const userPath of [
      path.join(OPENCODE_CONFIG_DIR, 'opencode.json'),
      path.join(OPENCODE_CONFIG_DIR, 'config.json'),
    ]) {
      if (!fs.existsSync(userPath)) continue;
      const userConfig = readJson(userPath);
      expect(userConfig.provider?.[providerId]).toBeUndefined();
      expect(userConfig.providers?.[providerId]).toBeUndefined();
    }
  });

  test('getProviderSources returns the stored entry from a JSONC config, v2 shape, without the key', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.jsonc');
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, `{
  // v1 spelling, still decoded by OpenCode 2
  "provider": {
    "stored-llm": {
      "name": "Stored",
      "npm": "@ai-sdk/openai-compatible",
      "env": ["STORED_KEY"],
      "options": { "baseURL": "https://stored.example.com/v1", "apiKey": "sk-secret", "timeout": 5 },
      "models": { "m": { "name": "M", "variants": { "high": { "reasoningEffort": "high" } } } },
    },
  },
}`, 'utf8');

    const { config } = getProviderSources('stored-llm', projectDir);
    expect(config).toEqual({
      name: 'Stored',
      package: 'aisdk:@ai-sdk/openai-compatible',
      env: ['STORED_KEY'],
      settings: { baseURL: 'https://stored.example.com/v1', timeout: 5 },
      models: { m: { name: 'M', variants: [{ id: 'high', settings: { reasoningEffort: 'high' } }] } },
    });
    expect(getProviderSources('missing-llm', projectDir).config).toBeNull();
  });

  test('saving the stored entry back keeps env, settings and model fields it does not edit', () => {
    const providerId = 'keep-llm';
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      providers: {
        [providerId]: {
          name: 'Keep',
          package: 'aisdk:@ai-sdk/openai-compatible',
          env: ['KEEP_KEY'],
          settings: { baseURL: 'https://keep.example.com/v1', timeout: 5 },
          body: { store: false },
          models: { m: { modelID: 'm', name: 'M', limit: { context: 1000 } } },
        },
      },
    });

    const { config } = getProviderSources(providerId, projectDir);
    upsertProviderConfig(providerId, {
      name: config.name,
      package: config.package,
      env: config.env,
      settings: { baseURL: config.settings.baseURL },
      models: { m: { name: 'M renamed' } },
    }, projectDir, 'project', { hasStoredAuth: true });

    expect(readJson(configPath).providers[providerId]).toEqual({
      name: 'Keep',
      package: 'aisdk:@ai-sdk/openai-compatible',
      env: ['KEEP_KEY'],
      settings: { baseURL: 'https://keep.example.com/v1', timeout: 5 },
      body: { store: false },
      models: { m: { modelID: 'm', name: 'M renamed', limit: { context: 1000 } } },
    });
  });

  test('persists validated custom model limits and capabilities', () => {
    const providerId = 'metadata-llm';
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');

    upsertProviderConfig(providerId, {
      name: 'Metadata LLM',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: 'https://metadata.example.com/v1' },
      models: {
        vision: {
          modelID: 'vision',
          name: 'Vision',
          limit: { context: 128_000, output: 16_000 },
          capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
        },
      },
    }, projectDir, 'project', { hasStoredAuth: true });

    expect(readJson(configPath).providers[providerId].models.vision).toEqual({
      modelID: 'vision',
      name: 'Vision',
      limit: { context: 128_000, output: 16_000 },
      capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
    });
  });

  test('a saved empty capability list reloads empty', () => {
    const providerId = 'empty-llm';
    upsertProviderConfig(providerId, {
      name: 'Empty LLM',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: 'https://empty.example.com/v1' },
      models: { m: { modelID: 'm', name: 'M', capabilities: { tools: true, input: [], output: [] } } },
    }, projectDir, 'project', { hasStoredAuth: true });

    expect(getProviderSources(providerId, projectDir).config.models.m.capabilities)
      .toEqual({ tools: true, input: [], output: [] });
  });

  test('a save maps MIME modalities and keeps stored entries the form cannot edit', () => {
    const providerId = 'mime-llm';
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    writeJson(configPath, {
      providers: {
        [providerId]: {
          name: 'Mime',
          package: 'aisdk:@ai-sdk/openai-compatible',
          settings: { baseURL: 'https://mime.example.com/v1' },
          models: {
            m: { modelID: 'm', name: 'M', capabilities: { tools: true, input: ['text', 'image/png', 'application/json'], output: ['text'] } },
            j: { modelID: 'j', name: 'J', capabilities: { tools: true, input: ['  application/json  '], output: ['text'] } },
          },
        },
      },
    });

    const { config } = getProviderSources(providerId, projectDir);
    expect(config.models.m.capabilities.input).toEqual(['text', 'image', 'application/json']);
    expect(config.models.j.capabilities.input).toEqual(['  application/json  ']);

    upsertProviderConfig(providerId, { ...config, name: 'Mime renamed' }, projectDir, 'project', { hasStoredAuth: true });
    const saved = readJson(configPath).providers[providerId];
    expect(saved.name).toBe('Mime renamed');
    expect(saved.models.m.capabilities.input).toEqual(['text', 'image', 'application/json']);
    expect(saved.models.j.capabilities.input).toEqual(['  application/json  ']);

    expect(() => upsertProviderConfig(providerId, {
      ...config,
      models: { m: { ...config.models.m, capabilities: { tools: true, input: ['text', 'font/woff'], output: ['text'] } } },
    }, projectDir, 'project', { hasStoredAuth: true })).toThrow('Model "m" input capabilities are invalid');
    for (const entry of ['image/not a MIME', '   ']) {
      expect(() => upsertProviderConfig(providerId, {
        ...config,
        models: { n: { modelID: 'n', name: 'N', capabilities: { tools: true, input: [entry], output: ['text'] } } },
      }, projectDir, 'project', { hasStoredAuth: true })).toThrow('Model "n" input capabilities are invalid');
    }
    expect(readJson(configPath).providers[providerId]).toEqual(saved);
  });

  test('a model that sets only some capabilities keeps the rest unset, on disk and when read back', () => {
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    upsertProviderConfig('partial-llm', {
      name: 'Partial LLM',
      canonical: 'openrouter',
      settings: { baseURL: 'https://partial.example.com/v1' },
      models: { sonnet: { name: 'Sonnet', capabilities: { tools: false } } },
    }, projectDir, 'project', { hasStoredAuth: true });

    expect(readJson(configPath).providers['partial-llm'].models.sonnet.capabilities).toEqual({ tools: false });
    expect(getProviderSources('partial-llm', projectDir).config.models.sonnet.capabilities).toEqual({ tools: false });
  });

  test('a partial capability update keeps stored fields and validates unknowns against the same field', () => {
    const providerId = 'partial-mime-llm';
    const configPath = path.join(projectDir, '.opencode', 'opencode.json');
    const settings = { baseURL: 'https://mime.example.com/v1' };
    const input = ['  application/json  '];
    writeJson(configPath, { providers: { [providerId]: {
      name: 'Mime', settings,
      models: { m: { name: 'M', capabilities: { input, output: [] } } },
    } } });

    const save = (capabilities) => upsertProviderConfig(providerId, {
      name: 'Mime', settings, models: { m: { name: 'M', capabilities } },
    }, projectDir, 'project', { hasStoredAuth: true });

    save({ tools: false });
    expect(readJson(configPath).providers[providerId].models.m.capabilities).toEqual({ input, output: [], tools: false });
    expect(() => save({ output: input })).toThrow('Model "m" output capabilities are invalid');
    save({ input: [] });
    expect(getProviderSources(providerId, projectDir).config.models.m.capabilities).toEqual({ input: [], output: [], tools: false });
  });

  test('a canonical provider a lower layer sets is reported as inherited by the entry above it', () => {
    const providerId = `inherited-${Date.now()}`;
    const customPath = path.join(projectDir, 'custom-opencode.json');
    const projectPath = path.join(projectDir, '.opencode', 'opencode.json');
    const previousEnv = process.env.OPENCODE_CONFIG;
    process.env.OPENCODE_CONFIG = customPath;
    const entry = { name: 'Gateway', settings: { baseURL: 'https://gw.example.com/v1' }, models: { m: { name: 'M' } } };

    try {
      writeJson(projectPath, { providers: { [providerId]: { ...entry, canonical: 'openrouter' } } });
      expect(getProviderSources(providerId, projectDir).inheritedCanonical).toBeNull();

      writeJson(customPath, { providers: { [providerId]: entry } });
      expect(getProviderSources(providerId, projectDir).inheritedCanonical).toEqual({ provider: 'openrouter', path: projectPath });

      writeJson(customPath, { providers: { [providerId]: { ...entry, canonical: 'anthropic' } } });
      expect(getProviderSources(providerId, projectDir).inheritedCanonical).toEqual({ provider: 'openrouter', path: projectPath });
    } finally {
      if (previousEnv === undefined) {
        delete process.env.OPENCODE_CONFIG;
      } else {
        process.env.OPENCODE_CONFIG = previousEnv;
      }
    }
  });

  test('custom-scope edit updates custom layer without creating a user entry', () => {
    const providerId = `custom-scope-${Date.now()}`;
    const customPath = path.join(projectDir, 'custom-opencode.json');
    const previousEnv = process.env.OPENCODE_CONFIG;
    process.env.OPENCODE_CONFIG = customPath;

    try {
      upsertProviderConfig(providerId, {
        name: 'Custom Scoped',
        options: { baseURL: 'https://custom.example.com/v1' },
        models: { m: { name: 'M' } },
      }, projectDir, 'custom', { hasStoredAuth: true });

      upsertProviderConfig(providerId, {
        name: 'Custom Scoped Updated',
        options: { baseURL: 'https://custom.example.com/v2' },
        models: { n: { name: 'N' } },
      }, projectDir, 'custom', { hasStoredAuth: true });

      const written = readJson(customPath);
      expect(written.providers[providerId].name).toBe('Custom Scoped Updated');
      expect(written.providers[providerId].settings.baseURL).toBe('https://custom.example.com/v2');

      const sources = getProviderSources(providerId, projectDir);
      expect(sources.sources.custom.exists).toBe(true);
      expect(sources.sources.user.exists).toBe(false);
      expect(sources.sources.project.exists).toBe(false);

      for (const userPath of [
        path.join(OPENCODE_CONFIG_DIR, 'opencode.json'),
        path.join(OPENCODE_CONFIG_DIR, 'config.json'),
      ]) {
        if (!fs.existsSync(userPath)) continue;
        const userConfig = readJson(userPath);
        expect(userConfig.provider?.[providerId]).toBeUndefined();
        expect(userConfig.providers?.[providerId]).toBeUndefined();
      }
    } finally {
      if (previousEnv === undefined) {
        delete process.env.OPENCODE_CONFIG;
      } else {
        process.env.OPENCODE_CONFIG = previousEnv;
      }
    }
  });
});
