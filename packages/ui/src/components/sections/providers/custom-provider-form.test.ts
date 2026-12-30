import { describe, expect, test } from 'bun:test';
import {
  buildIntegrationKeyRequest,
  createEmptyCustomProviderForm,
  modelDiscoveryResponseSchema,
  modelRowFromDiscovery,
  buildProviderUpsertRequest,
  isConfigDefinedCustomProvider,
  isCustomOpenAICompatibleProvider,
  providerToCustomFormState,
  providerToEditFormState,
  storedProviderEntrySchema,
  customProviderSaveScope,
  resolveProviderConfigScope,
  validateCustomProvider,
  withPickedProtocol,
  type CustomProviderConfig,
  type CustomProviderFormState,
} from './custom-provider-form';

const t = (key: string) => key;

const NO_PRICES = { inputPrice: '', outputPrice: '', cacheReadPrice: '', cacheWritePrice: '', savedPrices: null };

const baseForm = (overrides: Partial<CustomProviderFormState> = {}): CustomProviderFormState => ({
  providerID: 'custom-provider',
  name: 'Custom Provider',
  icon: 'server',
  logo: null,
  protocol: 'openai-chat',
  baseURL: 'https://api.example.com/v1',
  apiKey: 'sk-test',
  models: [{
    row: 'm0',
    id: 'model-a',
    name: 'Model A',
    contextWindow: '',
    maxOutputTokens: '',
    inputCapabilities: ['text'],
    outputCapabilities: ['text'],
    tools: true,
    capabilitiesKnown: { tools: false, input: false, output: false },
    variants: '',
    ...NO_PRICES,
  }],
  headers: [{ row: 'h0', key: '', value: '' }],
  tls: null,
  canonical: null,
  ...overrides,
});

const baseModel = (overrides: Partial<CustomProviderFormState['models'][number]> = {}): CustomProviderFormState['models'][number] => ({
  row: 'm0',
  id: 'model-a',
  name: 'Model A',
  contextWindow: '',
  maxOutputTokens: '',
  inputCapabilities: ['text'],
  outputCapabilities: ['text'],
  tools: true,
  capabilitiesKnown: { tools: false, input: false, output: false },
  variants: '',
  ...NO_PRICES,
  ...overrides,
});

/** The editable fields a model row carries before anyone fills them in. */
const MODEL_ROW_DEFAULTS = {
  contextWindow: '',
  maxOutputTokens: '',
  inputCapabilities: ['text'],
  outputCapabilities: ['text'],
  tools: true,
  capabilitiesKnown: { tools: false, input: false, output: false },
  ...NO_PRICES,
};

describe('client certificate', () => {
  const certificateForm = (tls: CustomProviderFormState['tls']) => validateCustomProvider({
    form: baseForm({ tls }), t, existingProviderIDs: new Set(),
  });

  test('saves file paths as file references and keeps references, PEM text and a literal passphrase as written', () => {
    expect(certificateForm({ cert: ' /etc/company/client.pem ', key: '~/keys/client.key', passphrase: '{env:KEY_PASS}' }).result?.config.settings)
      .toEqual({
        baseURL: 'https://api.example.com/v1',
        tls: { cert: '{file:/etc/company/client.pem}', key: '{file:~/keys/client.key}', passphrase: '{env:KEY_PASS}' },
      });
    const pem = '-----BEGIN CERTIFICATE-----\nabc\n-----END CERTIFICATE-----';
    expect(certificateForm({ cert: pem, key: 'C:\\certs\\client.key', passphrase: ' two words ' }).result?.config.settings.tls)
      .toEqual({ cert: pem, key: '{file:C:\\certs\\client.key}', passphrase: ' two words ' });
  });

  test('cleared fields remove the certificate, and fields never loaded leave the stored one alone', () => {
    expect(certificateForm({ cert: '', key: '', passphrase: '' }).result?.config.settings)
      .toEqual({ baseURL: 'https://api.example.com/v1', tls: null });
    expect(certificateForm(null).result?.config.settings).toEqual({ baseURL: 'https://api.example.com/v1' });
  });

  test('half a certificate or a relative path is refused on the field', () => {
    const half = certificateForm({ cert: '/etc/client.pem', key: '', passphrase: '' });
    expect(half.result).toBeUndefined();
    expect(half.err.tlsKey).toBe('settings.providers.page.custom.error.tls.incomplete');
    const passphraseOnly = certificateForm({ cert: '', key: '', passphrase: 'secret' });
    expect(passphraseOnly.err.tlsCert).toBe('settings.providers.page.custom.error.tls.incomplete');
    expect(passphraseOnly.err.tlsKey).toBe('settings.providers.page.custom.error.tls.incomplete');
    const relative = certificateForm({ cert: 'certs/client.pem', key: '/etc/client.key', passphrase: '' });
    expect(relative.result).toBeUndefined();
    expect(relative.err.tlsCert).toBe('settings.providers.page.custom.error.tls.relativePath');
    expect(relative.err.tlsKey).toBeUndefined();
    expect(certificateForm({ cert: '{file:certs/client.pem}', key: '{env:CLIENT_KEY}', passphrase: '' }).err.tlsCert)
      .toBe('settings.providers.page.custom.error.tls.relativePath');
  });

  test('editing shows the stored paths, never the certificate the live provider resolved', () => {
    const live = { id: 'gw', name: 'Gateway', settings: { baseURL: 'https://gw.example/v1', tls: { cert: '-----BEGIN CERTIFICATE-----', key: '-----BEGIN KEY-----' } } };
    expect(providerToEditFormState(live, null).tls).toBeNull();
    const stored = { settings: { baseURL: 'https://gw.example/v1', tls: { cert: '{file:/etc/client.pem}', key: '{file:/etc/client.key}', passphrase: '{env:P}' } } };
    expect(providerToEditFormState(live, stored).tls).toEqual({ cert: '/etc/client.pem', key: '/etc/client.key', passphrase: '{env:P}' });
  });
});

describe('automatic model list', () => {
  test('editing keeps the gateway path without turning the live catalog into manual models', () => {
    const discovery = { format: 'litellm' as const, path: '/internal/model/info' };
    const form = providerToEditFormState(
      { id: 'campus', name: 'Campus', models: [{ id: 'temporary', name: 'Temporary' }] },
      { discovery, settings: { baseURL: 'https://example.com/v1' } },
    );
    expect(form.models).toEqual([]);
    const saved = validateCustomProvider({ form, t, existingProviderIDs: new Set(), editingProviderID: 'campus', allowExistingAuth: true });
    expect(saved.result?.config).toMatchObject({ discovery, models: {} });
  });
});

describe('canonical provider', () => {
  const canonicalOf = (canonical: CustomProviderFormState['canonical']) => validateCustomProvider({
    form: baseForm({ canonical }), t, existingProviderIDs: new Set(),
  }).result?.config;

  test('a chosen provider is saved, none clears the stored one, and an unread one is left alone', () => {
    expect(canonicalOf('openrouter')?.canonical).toBe('openrouter');
    expect(canonicalOf('')?.canonical).toBeNull();
    expect(canonicalOf(null)).not.toHaveProperty('canonical');
  });

  test('editing starts from the stored choice, and from none when the entry has none', () => {
    const live = { id: 'cc', name: 'Command Code', canonical: 'anthropic', settings: { baseURL: 'https://cc.example/v1' } };
    const stored = storedProviderEntrySchema.parse({ canonical: 'openrouter', settings: { baseURL: 'https://cc.example/v1' } });
    expect(providerToEditFormState(live, stored).canonical).toBe('openrouter');
    expect(providerToEditFormState(live, { settings: { baseURL: 'https://cc.example/v1' } }).canonical).toBe('');
    // A stored entry that could not be read keeps whatever choice it holds.
    expect(providerToEditFormState(live, null).canonical).toBeNull();
    expect(createEmptyCustomProviderForm().canonical).toBe('');
  });
});

describe('validateCustomProvider', () => {
  test('builds trimmed config and auth payloads', () => {
    const result = validateCustomProvider({
      form: baseForm({
        providerID: ' custom-provider ',
        name: ' Custom Provider ',
        baseURL: ' https://api.example.com/v1 ',
        apiKey: ' sk-secret ',
        models: [baseModel({ id: ' model-a ', name: ' Model A ' })],
        headers: [
          { row: 'h0', key: ' X-Test ', value: ' enabled ' },
          { row: 'h1', key: '', value: '' },
        ],
      }),
      t,
      existingProviderIDs: new Set(),
    });

    expect(result.result).toEqual({
      providerID: 'custom-provider',
      icon: 'server',
      logo: { kind: 'keep' },
      name: 'Custom Provider',
      apiKey: 'sk-secret',
      config: {
        package: 'aisdk:@ai-sdk/openai-compatible',
        name: 'Custom Provider',
        settings: {
          baseURL: 'https://api.example.com/v1',
        },
        headers: {
          'X-Test': 'enabled',
        },
        models: {
          'model-a': { modelID: 'model-a', name: 'Model A' },
        },
      } satisfies CustomProviderConfig,
    });
  });

  test('persists reviewed model limits and capabilities', () => {
    const result = validateCustomProvider({
      form: baseForm({
        models: [baseModel({
          contextWindow: '128000',
          maxOutputTokens: '16384',
          inputCapabilities: ['text', 'image'],
          outputCapabilities: ['text'],
          tools: false,
          capabilitiesKnown: { tools: true, input: true, output: true },
        })],
      }),
      t,
      existingProviderIDs: new Set(),
    });

    expect(result.result?.config.models['model-a']).toEqual({
      modelID: 'model-a',
      name: 'Model A',
      limit: { context: 128000, output: 16384 },
      capabilities: { tools: false, input: ['text', 'image'], output: ['text'] },
    });
  });

  test('keeps the selected OpenChamber provider icon in the persistence plan', () => {
    const result = validateCustomProvider({
      form: baseForm({ icon: 'cloud' }),
      t,
      existingProviderIDs: new Set(),
    });

    expect(result.result?.icon).toBe('cloud');
    expect('icon' in (result.result?.config ?? {})).toBe(false);
  });

  test('keeps no icon for a new provider so its own logo still shows', () => {
    expect(createEmptyCustomProviderForm().icon).toBeNull();
    expect(createEmptyCustomProviderForm().logo).toBeNull();
  });

  test('changes the stored logo image only through what the user did in the field', () => {
    const planFor = (logo: CustomProviderFormState['logo']) => validateCustomProvider({
      form: baseForm({ logo }),
      t,
      existingProviderIDs: new Set(),
    }).result?.logo;
    const file = new File(['png'], 'logo.png', { type: 'image/png' });

    // Untouched: a logo kept from before, or uploaded by another client meanwhile, stays.
    expect(planFor(null)).toEqual({ kind: 'keep' });
    expect(planFor(file)).toEqual({ kind: 'upload', file });
    expect(planFor('removed')).toEqual({ kind: 'remove' });
  });

  test('turns a discovered model into a row, the provider winning over models.dev field by field', () => {
    const row = modelRowFromDiscovery({
      id: 'llama-3',
      name: 'llama-3',
      limit: { context: 8192 },
      metadata: {
        providerID: 'meta',
        modelID: 'llama-3',
        name: 'Llama 3',
        limit: { context: 128000, output: 4096 },
        capabilities: { tools: false, input: ['text', 'image'], output: ['text'] },
      },
    });
    expect(row.id).toBe('llama-3');
    expect(row.name).toBe('Llama 3');
    expect(row.contextWindow).toBe('8192');
    expect(row.maxOutputTokens).toBe('4096');
    expect(row.inputCapabilities).toEqual(['text', 'image']);
    expect(row.tools).toBe(false);
    expect(row.metadataSource).toBe('provider-api');
  });

  test('a discovered model keeps only the categories the form saves', () => {
    const row = modelRowFromDiscovery({
      id: 'gw',
      name: 'gw',
      capabilities: { tools: true, input: ['text', 'image', 'application/json'], output: ['embedding'] },
    });
    expect(row.inputCapabilities).toEqual(['text', 'image']);
    // All unrecognized stays an empty list, not Text support.
    expect(row.outputCapabilities).toEqual([]);
  });

  test('a discovered model that reports only tool calls leaves its inputs and outputs unset', () => {
    const row = modelRowFromDiscovery(modelDiscoveryResponseSchema.parse({
      models: [{ id: 'sonnet', name: 'sonnet', capabilities: { tools: false } }],
    }).models[0]);
    expect(row.tools).toBe(false);
    expect(row.capabilitiesKnown).toEqual({ tools: true, input: false, output: false });
  });

  test('a discovered model fills each unreported capability from its catalog match', () => {
    const metadata = {
      providerID: 'openrouter',
      modelID: 'sonnet',
      capabilities: { tools: true, input: ['text', 'image', 'pdf'], output: [] },
    };
    const model = { id: 'sonnet', name: 'Sonnet', metadata, capabilities: { tools: false } };
    const row = modelRowFromDiscovery(model);
    expect(row.tools).toBe(false);
    expect(row.inputCapabilities).toEqual(['text', 'image', 'pdf']);
    expect(row.outputCapabilities).toEqual([]);
    expect(row.capabilitiesKnown).toEqual({ tools: true, input: true, output: true });

    const withExplicitEmpty = modelRowFromDiscovery({ ...model, capabilities: { input: [] } });
    expect(withExplicitEmpty.inputCapabilities).toEqual([]);
    expect(withExplicitEmpty.tools).toBe(true);
  });

  test('a discovered model nothing describes gets text in and out with tool calls', () => {
    const row = modelRowFromDiscovery({ id: 'plain', name: 'plain' });
    expect(row.contextWindow).toBe('');
    expect(row.inputCapabilities).toEqual(['text']);
    expect(row.tools).toBe(true);
    expect(row.metadataSource).toBe(undefined);
  });

  test('supports {env:VAR} credentials without writing an auth key', () => {
    const result = validateCustomProvider({
      form: baseForm({
        apiKey: '{env: CUSTOM_PROVIDER_KEY}',
      }),
      t,
      existingProviderIDs: new Set(),
    });

    expect(result.result?.apiKey).toEqual(undefined);
    expect(result.result?.config.env).toEqual(['CUSTOM_PROVIDER_KEY']);
  });

  test('uses the selected OpenCode provider adapter', () => {
    const result = validateCustomProvider({
      form: baseForm({ protocol: 'openai-responses' }),
      t,
      existingProviderIDs: new Set(),
    });

    expect(result.result?.config.package).toBe('aisdk:@ai-sdk/openai');
  });

  test('rejects missing credentials', () => {
    const result = validateCustomProvider({
      form: baseForm({ apiKey: '   ' }),
      t,
      existingProviderIDs: new Set(),
    });

    expect(result.result).toEqual(undefined);
    expect(result.err.apiKey).toBe('settings.providers.page.custom.error.apiKey.required');
  });

  test('allows empty api key when editing with existing auth', () => {
    const result = validateCustomProvider({
      form: baseForm({ apiKey: '' }),
      t,
      existingProviderIDs: new Set(['custom-provider']),
      editingProviderID: 'custom-provider',
      allowExistingAuth: true,
    });

    expect(result.result?.providerID).toBe('custom-provider');
    expect(result.err.apiKey).toEqual(undefined);
    expect(result.result?.apiKey).toEqual(undefined);
  });

  test('rejects invalid provider id, base URL, and duplicate rows', () => {
    const result = validateCustomProvider({
      form: baseForm({
        providerID: 'Bad ID',
        baseURL: 'ftp://example.com',
        models: [
          baseModel(),
          baseModel({ row: 'm1', name: 'Model A 2' }),
        ],
        headers: [
          { row: 'h0', key: 'Authorization', value: 'one' },
          { row: 'h1', key: 'authorization', value: 'two' },
        ],
      }),
      t,
      existingProviderIDs: new Set(),
    });

    expect(result.result).toEqual(undefined);
    expect(result.err.providerID).toBe('settings.providers.page.custom.error.providerID.format');
    expect(result.err.baseURL).toBe('settings.providers.page.custom.error.baseURL.format');
    expect(result.models[1]).toEqual({
      id: 'settings.providers.page.custom.error.duplicate',
      name: undefined,
    });
    expect(result.headers[1]).toEqual({
      key: 'settings.providers.page.custom.error.duplicate',
      value: undefined,
    });
  });

  test('allows reconnecting a disabled provider id', () => {
    const result = validateCustomProvider({
      form: baseForm(),
      t,
      existingProviderIDs: new Set(['custom-provider']),
      disabledProviders: ['custom-provider'],
    });

    expect(result.result?.providerID).toBe('custom-provider');
    expect(result.err.providerID).toEqual(undefined);
  });

  test('rejects an already-connected provider id on create', () => {
    const result = validateCustomProvider({
      form: baseForm(),
      t,
      existingProviderIDs: new Set(['custom-provider']),
    });

    expect(result.result).toEqual(undefined);
    expect(result.err.providerID).toBe('settings.providers.page.custom.error.providerID.exists');
  });

  test('allows updating the same provider id while editing', () => {
    const result = validateCustomProvider({
      form: baseForm({ apiKey: 'sk-updated' }),
      t,
      existingProviderIDs: new Set(['custom-provider']),
      editingProviderID: 'custom-provider',
    });

    expect(result.result?.providerID).toBe('custom-provider');
    expect(result.err.providerID).toEqual(undefined);
  });
});

describe('request construction', () => {
  test('builds integration key and provider upsert requests', () => {
    const validated = validateCustomProvider({
      form: baseForm(),
      t,
      existingProviderIDs: new Set(),
    });
    const plan = validated.result!;

    expect(buildIntegrationKeyRequest(plan)).toEqual({
      integrationID: 'custom-provider',
      key: 'sk-test',
    });
    expect(buildProviderUpsertRequest(plan)).toEqual({
      providerID: 'custom-provider',
      config: plan.config,
      scope: 'user',
      hasCredential: true,
    });
  });

  test('vouches for a credential only when a key is stored or kept', () => {
    const envPlan = validateCustomProvider({
      form: baseForm({ apiKey: '{env:MY_KEY}' }),
      t,
      existingProviderIDs: new Set(),
    }).result!;
    expect(buildProviderUpsertRequest(envPlan).hasCredential).toBe(false);

    const keptPlan = validateCustomProvider({
      form: baseForm({ apiKey: '' }),
      t,
      existingProviderIDs: new Set(['custom-provider']),
      editingProviderID: 'custom-provider',
      allowExistingAuth: true,
    }).result!;
    expect(buildProviderUpsertRequest(keptPlan).hasCredential).toBe(true);
  });

  test('includes explicit project/custom scope on upsert requests', () => {
    const validated = validateCustomProvider({
      form: baseForm(),
      t,
      existingProviderIDs: new Set(),
    });
    const plan = validated.result!;

    expect(buildProviderUpsertRequest(plan, { scope: 'project' }).scope).toBe('project');
    expect(buildProviderUpsertRequest(plan, { scope: 'custom' }).scope).toBe('custom');
  });

  test('omits the integration key request when using env credentials', () => {
    const validated = validateCustomProvider({
      form: baseForm({ apiKey: '{env:MY_KEY}' }),
      t,
      existingProviderIDs: new Set(),
    });

    expect(buildIntegrationKeyRequest(validated.result!)).toBeNull();
  });
});

describe('provider edit helpers', () => {
  test('detects openai-compatible custom providers and prefills form state', () => {
    expect(isCustomOpenAICompatibleProvider({
      id: 'campus-llm',
      options: { baseURL: 'https://llm.example.edu/v1' },
      models: [],
    })).toBe(true);

    const state = providerToCustomFormState({
      id: 'campus-llm',
      name: 'Campus LLM',
      env: ['CAMPUS_KEY'],
      options: {
        baseURL: 'https://llm.example.edu/v1',
        headers: { 'X-Campus': '1' },
      },
      models: [{ id: 'fast', name: 'Fast' }],
    });

    expect(state.providerID).toBe('campus-llm');
    expect(state.name).toBe('Campus LLM');
    expect(state.baseURL).toBe('https://llm.example.edu/v1');
    expect(state.apiKey).toBe('{env:CAMPUS_KEY}');
    expect(state.protocol).toBe('openai-chat');
    expect(state.models[0]).toEqual({ ...MODEL_ROW_DEFAULTS, row: state.models[0].row, id: 'fast', savedID: 'fast', name: 'Fast', variants: '', savedVariants: {} });
    expect(state.headers[0]).toEqual({ row: state.headers[0].row, key: 'X-Campus', value: '1' });
  });

  test('prefills the protocol from a v1 model api.npm', () => {
    const state = providerToCustomFormState({
      id: 'responses-api',
      options: { baseURL: 'https://api.example.com/v1' },
      models: [{ id: 'gpt', name: 'GPT', api: { npm: '@ai-sdk/openai' } }],
    });

    expect(state.protocol).toBe('openai-responses');
  });

  test('reads a v2 provider: package, settings, headers, modelID', () => {
    const state = providerToCustomFormState({
      id: 'campus-llm',
      name: 'Campus LLM',
      env: ['CAMPUS_KEY'],
      package: 'aisdk:@ai-sdk/anthropic',
      settings: { baseURL: 'https://llm.example.edu/v1' },
      headers: { 'X-Campus': '1' },
      models: { fast: { modelID: 'fast-model', name: 'Fast' } },
    });

    expect(state.protocol).toBe('anthropic-messages');
    expect(state.baseURL).toBe('https://llm.example.edu/v1');
    expect(state.headers[0]).toEqual({ row: state.headers[0].row, key: 'X-Campus', value: '1' });
    expect(state.models[0]).toEqual({ ...MODEL_ROW_DEFAULTS, row: state.models[0].row, id: 'fast', savedID: 'fast', providerModelID: 'fast-model', name: 'Fast', variants: '', savedVariants: {} });
  });

  test('a v2 provider with only a known package still reads as custom', () => {
    expect(isCustomOpenAICompatibleProvider({
      id: 'campus-llm',
      package: 'aisdk:@ai-sdk/openai-compatible',
      models: [],
    })).toBe(true);
  });

  test('requires a config-layer source before treating a provider as editable custom', () => {
    const catalogLike = {
      id: 'openai',
      options: { baseURL: 'https://api.openai.com/v1' },
      models: [{ id: 'gpt-4o', name: 'GPT-4o', api: { npm: '@ai-sdk/openai-compatible' } }],
    };

    expect(isCustomOpenAICompatibleProvider(catalogLike)).toBe(true);
    expect(isConfigDefinedCustomProvider(catalogLike, undefined)).toBe(false);
    expect(isConfigDefinedCustomProvider(catalogLike, {
      user: { exists: false },
      project: { exists: false },
      custom: { exists: false },
    })).toBe(false);
    expect(isConfigDefinedCustomProvider(catalogLike, {
      user: { exists: true },
      project: { exists: false },
    })).toBe(true);
  });

  test('a new provider is saved in the chosen scope, and an edit stays in its own layer', () => {
    expect(customProviderSaveScope('project', null)).toBe('project');
    expect(customProviderSaveScope('user', null)).toBe('user');
    expect(customProviderSaveScope('user', { scope: 'custom', sources: undefined })).toBe('custom');
    expect(customProviderSaveScope('user', { scope: null, sources: { project: { exists: true } } })).toBe('project');
  });

  test('resolveProviderConfigScope follows custom > project > user precedence', () => {
    expect(resolveProviderConfigScope(undefined)).toBe('user');
    expect(resolveProviderConfigScope({
      user: { exists: true },
      project: { exists: false },
      custom: { exists: false },
    })).toBe('user');
    expect(resolveProviderConfigScope({
      user: { exists: true },
      project: { exists: true },
      custom: { exists: false },
    })).toBe('project');
    expect(resolveProviderConfigScope({
      user: { exists: true },
      project: { exists: true },
      custom: { exists: true },
    })).toBe('custom');
    expect(resolveProviderConfigScope({
      user: { exists: false },
      project: { exists: false },
      custom: { exists: true },
    })).toBe('custom');
  });
});

describe('custom provider reasoning levels', () => {
  test('turns typed levels into variants spelled for the protocol', () => {
    const chat = validateCustomProvider({
      form: baseForm({ models: [baseModel({ variants: 'low, medium high,low' })] }),
      t,
      existingProviderIDs: new Set(),
    });
    expect(chat.result?.config.models['model-a'].variants).toEqual([
      { id: 'low', settings: { reasoningEffort: 'low' } },
      { id: 'medium', settings: { reasoningEffort: 'medium' } },
      { id: 'high', settings: { reasoningEffort: 'high' } },
    ]);

    const anthropic = validateCustomProvider({
      form: baseForm({
        protocol: 'anthropic-messages',
        models: [baseModel({ variants: 'max' })],
      }),
      t,
      existingProviderIDs: new Set(),
    });
    expect(anthropic.result?.config.models['model-a'].variants).toEqual([
      { id: 'max', settings: { thinking: { type: 'adaptive', display: 'summarized' }, effort: 'max' } },
    ]);
  });

  test('leaves variants out for a new model without levels', () => {
    const output = validateCustomProvider({ form: baseForm(), t, existingProviderIDs: new Set() });
    expect(output.result?.config.models['model-a']).toEqual({
      modelID: 'model-a',
      name: 'Model A',
    });
  });

  test('edit keeps saved overlays and sends an empty list when levels are cleared', () => {
    const form = providerToCustomFormState({
      id: 'custom-provider',
      name: 'Custom Provider',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: 'https://api.example.com/v1' },
      models: [{
        id: 'model-a',
        name: 'Model A',
        variants: [{ id: 'high', settings: { reasoningEffort: 'high' }, body: { think: true } }],
      }],
    });
    expect(form.models[0].variants).toBe('high');

    const kept = validateCustomProvider({
      form: { ...form, models: [{ ...form.models[0], variants: 'high, low' }] },
      t,
      existingProviderIDs: new Set(['custom-provider']),
      editingProviderID: 'custom-provider',
      allowExistingAuth: true,
    });
    expect(kept.result?.config.models['model-a'].variants).toEqual([
      { id: 'high', settings: { reasoningEffort: 'high' }, body: { think: true } },
      { id: 'low', settings: { reasoningEffort: 'low' } },
    ]);

    const cleared = validateCustomProvider({
      form: { ...form, models: [{ ...form.models[0], variants: '' }] },
      t,
      existingProviderIDs: new Set(['custom-provider']),
      editingProviderID: 'custom-provider',
      allowExistingAuth: true,
    });
    expect(cleared.result?.config.models['model-a'].variants).toEqual([]);
  });
});

describe('live OpenCode 2 provider shape', () => {
  // OpenCode serves an `aisdk:` package through its own implementation, so the
  // provider list never echoes the package the form saved.
  const live = (pkg: string) => ({
    id: 'my-provider',
    name: 'My Provider',
    package: pkg,
    settings: { baseURL: 'https://example.invalid/v1', provider: 'my-provider' },
    models: [{ id: 'm-1', modelID: 'm-1', name: 'M1', package: pkg, variants: [] }],
  });

  test('keeps the saved protocol when editing', () => {
    expect(providerToCustomFormState(live('@opencode/ai/providers/openai-compatible')).protocol).toBe('openai-chat');
    expect(providerToCustomFormState(live('@opencode/ai/providers/openai')).protocol).toBe('openai-responses');
    expect(providerToCustomFormState(live('@opencode/ai/providers/anthropic')).protocol).toBe('anthropic-messages');
  });

  test('recognises the native package without a base URL', () => {
    expect(isCustomOpenAICompatibleProvider({ ...live('@opencode/ai/providers/anthropic'), settings: {} })).toBe(true);
  });
});

describe('edit form from the stored config entry', () => {
  // What OpenCode serves: no `env`, and reasoning levels it generated itself.
  const live = {
    id: 'campus-llm',
    name: 'Campus LLM (live)',
    package: '@opencode/ai/providers/openai-compatible',
    settings: { baseURL: 'https://live.example.com/v1' },
    models: [{
      id: 'fast',
      name: 'Fast',
      variants: [{ id: 'low', settings: { reasoningEffort: 'low' } }, { id: 'high', settings: { reasoningEffort: 'high' } }],
    }],
  };

  const editAndSave = (form: CustomProviderFormState) => validateCustomProvider({
    form,
    t,
    existingProviderIDs: new Set(['campus-llm']),
    editingProviderID: 'campus-llm',
    allowExistingAuth: true,
  }).result?.config;

  test('keeps a stored built-in package until the user changes the protocol', () => {
    const cases: { packageName: string; protocol: CustomProviderFormState['protocol'] }[] = [
      { packageName: '@opencode/ai/providers/openai-compatible', protocol: 'openai-chat' },
      { packageName: '@opencode/ai/providers/openai-compatible/responses', protocol: 'openai-responses' },
      { packageName: '@opencode/ai/providers/openai-compatible-responses', protocol: 'openai-responses' },
      { packageName: '@opencode/ai/providers/openai', protocol: 'openai-responses' },
      { packageName: '@opencode/ai/providers/openai/chat', protocol: 'openai-chat' },
      { packageName: '@opencode/ai/providers/openai/responses', protocol: 'openai-responses' },
      { packageName: '@opencode/ai/providers/anthropic', protocol: 'anthropic-messages' },
      { packageName: '@opencode/ai/providers/anthropic-compatible', protocol: 'anthropic-messages' },
    ];
    for (const { packageName, protocol } of cases) {
      const stored = storedProviderEntrySchema.parse({
        name: 'Campus LLM',
        package: packageName,
        settings: { baseURL: 'https://llm.example.edu/v1' },
        models: { fast: { name: 'Fast' } },
      });
      const form = providerToEditFormState(live, stored);
      expect(form.protocol).toBe(protocol);
      expect(editAndSave({ ...form, name: 'Renamed' })?.package).toBe(packageName);

      const changedProtocol = protocol === 'openai-chat' ? 'anthropic-messages' : 'openai-chat';
      expect(editAndSave({ ...form, protocol: changedProtocol })?.package).toBe(
        changedProtocol === 'anthropic-messages' ? 'aisdk:@ai-sdk/anthropic' : 'aisdk:@ai-sdk/openai-compatible',
      );
    }
  });

  test('keeps a hand-written package the form has no protocol for until the user picks a protocol', () => {
    const stored = storedProviderEntrySchema.parse({
      name: 'Gemini Proxy',
      package: '@opencode/ai/providers/google',
      settings: { baseURL: 'https://gemini.example.com/v1beta' },
      models: { pro: {
        name: 'Pro',
        limit: { context: 1000000 },
        variants: [{ id: 'high', settings: { thinkingConfig: { thinkingLevel: 'high' } } }],
      } },
    });
    const form = providerToEditFormState(live, stored);
    const withContext = (contextWindow: string, variants = form.models[0].variants) => ({
      ...form,
      models: [{ ...form.models[0], contextWindow, variants }],
    });

    expect(editAndSave(withContext('900000'))).toMatchObject({
      package: '@opencode/ai/providers/google',
      models: { pro: {
        limit: { context: 900000 },
        variants: [{ id: 'high', settings: { thinkingConfig: { thinkingLevel: 'high' } } }],
      } },
    });
    expect(editAndSave(withContext('1000000', 'high, low'))?.models.pro.variants).toEqual([
      { id: 'high', settings: { thinkingConfig: { thinkingLevel: 'high' } } },
      { id: 'low' },
    ]);
    expect(editAndSave(withPickedProtocol(form, 'anthropic-messages'))?.package).toBe('aisdk:@ai-sdk/anthropic');
    // The picker shows Chat Completions for it, so picking that adapter back on purpose switches too.
    const pickedBack = withPickedProtocol(withPickedProtocol(form, 'openai-responses'), 'openai-chat');
    expect(editAndSave(pickedBack)?.package).toBe('aisdk:@ai-sdk/openai-compatible');

    // The stored entry not read yet: the package OpenCode reports is the stored one.
    const unread = providerToEditFormState({ ...live, package: '@opencode/ai/providers/google' }, null);
    expect(editAndSave(unread)?.package).toBe('@opencode/ai/providers/google');

    const broken = providerToEditFormState(live, { ...stored, package: 'aisdk:@opencode/ai/providers/anthropic-compatible' });
    expect(editAndSave(broken)?.package).toBe('aisdk:@ai-sdk/openai-compatible');
  });

  test('keeps env and writes back only the levels the user stored', () => {
    const stored = storedProviderEntrySchema.parse({
      name: 'Campus LLM',
      package: 'aisdk:@ai-sdk/openai-compatible',
      env: ['CAMPUS_KEY'],
      settings: { baseURL: 'https://llm.example.edu/v1' },
      models: { fast: { modelID: 'fast', name: 'Fast', variants: [{ id: 'max', body: { think: true } }] } },
    });
    const form = providerToEditFormState(live, stored);

    expect(form.name).toBe('Campus LLM');
    expect(form.baseURL).toBe('https://llm.example.edu/v1');
    expect(form.apiKey).toBe('{env:CAMPUS_KEY}');
    expect(form.models[0].variants).toBe('max');

    const config = editAndSave(form);
    expect(config?.env).toEqual(['CAMPUS_KEY']);
    expect(config?.models.fast).toEqual({ modelID: 'fast', name: 'Fast', variants: [{ id: 'max', body: { think: true } }] });
  });

  test('keeps every stored env name until the user types another one', () => {
    const form = providerToEditFormState(live, storedProviderEntrySchema.parse({ env: ['CAMPUS_KEY', 'BACKUP_KEY'] }));

    expect(form.apiKey).toBe('{env:CAMPUS_KEY}');
    expect(editAndSave({ ...form, name: 'Renamed' })?.env).toEqual(['CAMPUS_KEY', 'BACKUP_KEY']);
    expect(editAndSave({ ...form, apiKey: '{env:OTHER_KEY}' })?.env).toEqual(['OTHER_KEY']);
    expect(editAndSave({ ...form, apiKey: '' })).not.toHaveProperty('env');
  });

  test('renaming a model keeps its provider mapping and leaves a sibling on the same provider model alone', () => {
    const form = providerToEditFormState(live, storedProviderEntrySchema.parse({
      models: {
        fast: { modelID: 'chat-v1', name: 'Fast' },
        high: { modelID: 'chat-v1', name: 'High' },
        plain: { modelID: 'plain', name: 'Plain' },
      },
    }));
    form.models[0].name = 'Quick';
    expect(editAndSave(form)?.models).toEqual({
      fast: { modelID: 'chat-v1', name: 'Quick', variants: [] },
      high: { modelID: 'chat-v1', name: 'High', variants: [] },
      plain: { modelID: 'plain', name: 'Plain', variants: [] },
    });
    form.models[0].id = 'quick';
    form.models[2].id = 'plain-v2';
    expect(editAndSave(form)?.models).toEqual({
      quick: { modelID: 'chat-v1', name: 'Quick', renamedFrom: 'fast', variants: [] },
      high: { modelID: 'chat-v1', name: 'High', variants: [] },
      'plain-v2': { modelID: 'plain-v2', name: 'Plain', renamedFrom: 'plain', variants: [] },
    });
  });

  test('keeps saved limits and capabilities through an edit', () => {
    const stored = storedProviderEntrySchema.parse({
      name: 'Campus LLM',
      settings: { baseURL: 'https://llm.example.edu/v1' },
      models: { vision: {
        name: 'Vision',
        limit: { context: 200000, output: 8192 },
        capabilities: { tools: true, input: ['text', 'image'], output: ['text'] },
      } },
    });
    const form = providerToEditFormState(live, stored);
    const config = editAndSave(form);
    expect(config?.models.vision?.limit).toEqual({ context: 200000, output: 8192 });
    expect(config?.models.vision?.capabilities).toEqual({ tools: true, input: ['text', 'image'], output: ['text'] });
    form.models[0].maxOutputTokens = '';
    expect(editAndSave(form)?.models.vision?.limit).toEqual({ context: 200000, output: null });
  });

  test('a model that overrides only tools leaves its inputs and outputs to the canonical provider', () => {
    const stored = storedProviderEntrySchema.parse({
      name: 'Campus LLM',
      canonical: 'openrouter',
      settings: { baseURL: 'https://llm.example.edu/v1' },
      models: { sonnet: { name: 'Sonnet', capabilities: { tools: false } } },
    });
    const config = editAndSave(providerToEditFormState(live, stored));
    expect(config?.models.sonnet?.capabilities).toEqual({ tools: false });
  });

  test('an inherited input list shows what OpenCode resolved, so turning one modality off keeps the others', () => {
    const inheriting = {
      id: 'campus-llm',
      name: 'Campus LLM',
      settings: { baseURL: 'https://llm.example.edu/v1' },
      models: [{ id: 'sonnet', modelID: 'sonnet', name: 'Sonnet', capabilities: { tools: true, input: ['text', 'image', 'pdf', 'application/json'], output: ['text'] } }],
    };
    const stored = storedProviderEntrySchema.parse({
      canonical: 'openrouter',
      settings: { baseURL: 'https://llm.example.edu/v1' },
      models: { sonnet: { name: 'Sonnet' } },
    });
    const form = providerToEditFormState(inheriting, stored);
    const untouched = editAndSave(form)?.models.sonnet;
    expect(untouched?.name).toBe('Sonnet');
    expect(untouched).not.toHaveProperty('capabilities');

    const withoutImage = {
      ...form.models[0],
      inputCapabilities: form.models[0].inputCapabilities.filter((value) => value !== 'image'),
      capabilitiesKnown: { ...form.models[0].capabilitiesKnown, input: true },
    };
    expect(editAndSave({ ...form, models: [withoutImage] })?.models.sonnet?.capabilities).toEqual({ input: ['text', 'pdf'] });

    const withStoredInput = providerToEditFormState(inheriting, {
      ...stored,
      models: { sonnet: { name: 'Sonnet', capabilities: { input: ['text', '  application/json  '] } } },
    });
    expect(editAndSave(withStoredInput)?.models.sonnet?.capabilities).toEqual({ input: ['text', '  application/json  '] });
    expect(editAndSave(providerToEditFormState(inheriting, null))?.models.sonnet?.capabilities?.input).toEqual(['text', 'image', 'pdf']);
  });

  test('a saved model type loads and saves as it is, image or any other', () => {
    const stored = storedProviderEntrySchema.parse({
      name: 'Campus LLM',
      settings: { baseURL: 'https://llm.example.edu/v1' },
      models: {
        flare: { name: 'Flare', type: 'image' },
        judge: { name: 'Judge', type: 'decision' },
        fast: { name: 'Fast' },
      },
    });
    const form = providerToEditFormState(live, stored);

    expect(form.models.map((model) => [model.id, model.type])).toEqual([['flare', 'image'], ['judge', 'decision'], ['fast', undefined]]);
    const models = editAndSave(form)?.models;
    expect(models?.flare.type).toBe('image');
    expect(models?.judge.type).toBe('decision');
    expect(models?.fast?.type).toBeUndefined();
  });

  test('a stored model without levels saves without the generated ones', () => {
    const stored = storedProviderEntrySchema.parse({
      name: 'Campus LLM',
      settings: { baseURL: 'https://llm.example.edu/v1' },
      models: { fast: { name: 'Fast' } },
    });
    const form = providerToEditFormState(live, stored);

    expect(form.protocol).toBe('openai-chat');
    expect(form.models[0].variants).toBe('');
    // An empty list: the server drops the key, so no levels are written.
    expect(editAndSave(form)?.models.fast.variants).toEqual([]);
  });

  test('falls back to live fields the entry leaves out, never to live levels', () => {
    const form = providerToEditFormState(live, storedProviderEntrySchema.parse({ env: ['CAMPUS_KEY'] }));

    expect(form.name).toBe('Campus LLM (live)');
    expect(form.baseURL).toBe('https://live.example.com/v1');
    expect(form.models.map((model) => [model.id, model.variants, model.savedVariants])).toEqual([['fast', '', undefined]]);
    expect(editAndSave(form)?.models.fast).toEqual({ modelID: 'fast', name: 'Fast' });
  });

  test('without a stored entry the live levels stay out of the save', () => {
    const form = providerToEditFormState(live, null);
    expect(editAndSave(form)?.package).toBe('aisdk:@ai-sdk/openai-compatible');
    expect(editAndSave(form)?.models.fast).toEqual({ modelID: 'fast', name: 'Fast' });
  });
});

describe('custom model prices', () => {
  const live = {
    id: 'gw',
    name: 'Gateway',
    package: '@opencode/ai/providers/openai-compatible',
    settings: { baseURL: 'https://gw.example.com/v1' },
    models: [{ id: 'm', name: 'M', cost: [{ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } }] }],
  };
  const stored = (cost?: unknown) => storedProviderEntrySchema.parse({
    env: ['GW_KEY'],
    models: { m: { modelID: 'm', name: 'M', cost } },
  });
  const save = (form: CustomProviderFormState) => validateCustomProvider({
    form,
    t,
    existingProviderIDs: new Set(['gw']),
    editingProviderID: 'gw',
    allowExistingAuth: true,
  });
  const pricesOf = (form: CustomProviderFormState) => form.models.map(({ inputPrice, outputPrice, cacheReadPrice, cacheWritePrice, savedPrices }) => (
    { inputPrice, outputPrice, cacheReadPrice, cacheWritePrice, saved: savedPrices !== null }
  ));
  const edit = (form: CustomProviderFormState, fields: Partial<CustomProviderFormState['models'][number]>) => (
    { ...form, models: form.models.map((model) => ({ ...model, ...fields })) }
  );

  test('a new model saves the prices typed into it, and none when they stay empty', () => {
    const typed = baseForm({ models: [baseModel({ inputPrice: ' 3 ', outputPrice: '15', cacheReadPrice: '.3' })] });
    expect(save(typed).result?.config.models['model-a'].cost).toEqual({ input: 3, output: 15, cache: { read: 0.3 } });
    expect(save(baseForm()).result?.config.models['model-a']).not.toHaveProperty('cost');
  });

  test('a price the gateway declared arrives in the row and saves like a typed one', () => {
    const discovered = modelDiscoveryResponseSchema.parse({
      models: [{ id: 'glm-4.6', name: 'GLM 4.6', cost: { input: 0.6, output: 2.2, cache: { read: 0.11 } } }],
    }).models[0];
    const form = baseForm({ models: [modelRowFromDiscovery(discovered)] });
    expect(pricesOf(form)).toEqual([{ inputPrice: '0.6', outputPrice: '2.2', cacheReadPrice: '0.11', cacheWritePrice: '', saved: false }]);
    expect(save(form).result?.config.models['glm-4.6'].cost).toEqual({ input: 0.6, output: 2.2, cache: { read: 0.11 } });
  });

  test('an unusable discovered price leaves the row empty and keeps the model', () => {
    const { models } = modelDiscoveryResponseSchema.parse({
      models: [
        { id: 'no-output', name: 'no-output', cost: { input: 1 } },
        { id: 'negative', name: 'negative', cost: { input: 1, output: -2 } },
        { id: 'bad-cache', name: 'bad-cache', cost: { input: 1, output: 2, cache: { read: -1 } } },
        { id: 'tiers', name: 'tiers', cost: [{ input: 1, output: 2 }] },
      ],
    });
    expect(models.map((model) => model.id)).toEqual(['no-output', 'negative', 'bad-cache', 'tiers']);
    const form = baseForm({ models: models.map(modelRowFromDiscovery) });
    expect(pricesOf(form)).toEqual(models.map(() => ({ inputPrice: '', outputPrice: '', cacheReadPrice: '', cacheWritePrice: '', saved: false })));
  });

  test('a model discovered without a price keeps the row empty and saves none', () => {
    const form = baseForm({ models: [modelRowFromDiscovery({ id: 'plain', name: 'plain' })] });
    expect(pricesOf(form)).toEqual([{ inputPrice: '', outputPrice: '', cacheReadPrice: '', cacheWritePrice: '', saved: false }]);
    expect(save(form).result?.config.models.plain).not.toHaveProperty('cost');
  });

  test('editing shows the stored base price, and saves it only once the user changes it', () => {
    const form = providerToEditFormState(live, stored({ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } }));
    expect(pricesOf(form)).toEqual([{ inputPrice: '3', outputPrice: '15', cacheReadPrice: '0.3', cacheWritePrice: '3.75', saved: true }]);
    expect(save(form).result?.config.models.m).not.toHaveProperty('cost');
    expect(save(edit(form, { inputPrice: '2.5' })).result?.config.models.m.cost).toEqual({ input: 2.5, output: 15, cache: { read: 0.3, write: 3.75 } });
    expect(save(edit(form, { id: 'm2' })).result?.config.models.m2.cost).toEqual({ input: 3, output: 15, cache: { read: 0.3, write: 3.75 } });
  });

  test('a stored price the form would refuse does not block saving other fields', () => {
    const form = providerToEditFormState(live, stored({ input: 3, output: 15, cache: { read: -0.25 } }));
    const renamed = save({ ...form, name: 'Renamed gateway' });
    expect(renamed.result?.config.name).toBe('Renamed gateway');
    expect(renamed.result?.config.models.m).not.toHaveProperty('cost');
    expect(save(edit(form, { inputPrice: '4' })).models[0].cacheReadPrice).toBe('settings.providers.page.custom.error.price');
  });

  test('clearing all four removes a stored price', () => {
    const form = providerToEditFormState(live, stored({ input: 3, output: 15 }));
    const cleared = edit(form, { inputPrice: '', outputPrice: '', cacheReadPrice: '', cacheWritePrice: '' });
    expect(save(cleared).result?.config.models.m.cost).toBeNull();
  });

  test('a tiered list shows its base entry, and one with only tiers shows nothing and sends nothing', () => {
    const tier = { tier: { type: 'context', size: 200000 }, input: 6, output: 22.5 };
    expect(pricesOf(providerToEditFormState(live, stored([tier, { input: 3, output: 15 }])))[0])
      .toEqual({ inputPrice: '3', outputPrice: '15', cacheReadPrice: '', cacheWritePrice: '', saved: true });
    for (const cost of [[tier], tier]) {
      const tiersOnly = providerToEditFormState(live, stored(cost));
      expect(pricesOf(tiersOnly)[0]).toEqual({ inputPrice: '', outputPrice: '', cacheReadPrice: '', cacheWritePrice: '', saved: false });
      expect(save(tiersOnly).result?.config.models.m).not.toHaveProperty('cost');
    }
  });

  test('prices OpenCode resolved but the entry does not store are never shown or written', () => {
    for (const form of [providerToEditFormState(live, stored()), providerToEditFormState(live, null)]) {
      expect(pricesOf(form)).toEqual([{ inputPrice: '', outputPrice: '', cacheReadPrice: '', cacheWritePrice: '', saved: false }]);
      expect(save(form).result?.config.models.m).not.toHaveProperty('cost');
    }
  });

  test('input and output are required once any price is set, and each price must be a number of 0 or more', () => {
    const cacheOnly = save(baseForm({ models: [baseModel({ cacheReadPrice: '0.3' })] }));
    expect(cacheOnly.result).toBeUndefined();
    expect(cacheOnly.models[0]).toEqual({
      inputPrice: 'settings.providers.page.custom.error.required',
      outputPrice: 'settings.providers.page.custom.error.required',
    });

    for (const value of ['-1', 'abc', '1,000.5', '1.5,0', 'Infinity', '0x10']) {
      const bad = save(baseForm({ models: [baseModel({ inputPrice: value, outputPrice: '1' })] }));
      expect(bad.result).toBeUndefined();
      expect(bad.models[0].inputPrice).toBe('settings.providers.page.custom.error.price');
    }
    expect(save(baseForm({ models: [baseModel({ inputPrice: '0', outputPrice: '1e-1', cacheWritePrice: '0,15' })] })).result?.config.models['model-a'].cost)
      .toEqual({ input: 0, output: 0.1, cache: { write: 0.15 } });
  });
});
