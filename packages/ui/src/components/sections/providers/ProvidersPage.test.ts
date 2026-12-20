import { describe, expect, test } from 'bun:test';
import type { ConnectionInfo, IntegrationInfo } from '@opencode/client';
import {
  findIntegrationForProvider,
  getCredentialConnections,
  getHiddenSharedSignInProviders,
  getKeyIntegrationId,
  getKeyMethod,
  getProviderConnections,
  getProviderCardStatus,
  getSignInIntegrationId,
  getSignInMethods,
  getUnusedAccountIds,
  providerHasCredentials,
  providerHoldsStoredLogin,
  providerPageSections,
  shouldShowApiKeyAuth,
  shouldShowModelsSection,
  usesMachineCredentials,
} from './providerAuth';

const integration = (overrides: Partial<IntegrationInfo> = {}): IntegrationInfo => ({
  id: 'anthropic',
  name: 'Anthropic',
  methods: [],
  connections: [],
  ...overrides,
});

const credential: ConnectionInfo = { type: 'credential', id: 'cred_1', label: 'API key', method: 'key' };
const envConnection: ConnectionInfo = { type: 'env', name: 'ANTHROPIC_API_KEY' };

describe('integration method helpers', () => {
  test('findIntegrationForProvider matches a provider to the integration of the same id', () => {
    const list = [integration(), integration({ id: 'openai', name: 'OpenAI' })];
    expect(findIntegrationForProvider(list, 'openai')?.name).toBe('OpenAI');
    expect(findIntegrationForProvider(list, 'unknown')).toBe(undefined);
  });

  test('shouldShowApiKeyAuth hides the API key form for oauth-only integrations', () => {
    expect(shouldShowApiKeyAuth(integration({ methods: [{ type: 'oauth', id: 'login', label: 'Cursor OAuth' }] }))).toBe(false);
    expect(shouldShowApiKeyAuth(integration({
      methods: [{ type: 'key', label: 'API Key' }, { type: 'oauth', id: 'chatgpt', label: 'ChatGPT' }],
    }))).toBe(true);
    expect(shouldShowApiKeyAuth(integration({ methods: [{ type: 'key' }] }))).toBe(true);
    // A provider OpenCode has no integration for (a custom one from
    // opencode.json) is still keyed by an API key.
    expect(shouldShowApiKeyAuth(undefined)).toBe(true);
  });

  test('getSignInMethods keeps oauth and external methods, in declared order', () => {
    const methods: IntegrationInfo['methods'] = [
      { type: 'key', label: 'API Key' },
      { type: 'oauth', id: 'browser', label: 'OAuth' },
      { type: 'env', names: ['OPENAI_API_KEY'] },
      { type: 'external', id: 'aws-profile', label: 'AWS profile' },
      { type: 'oauth', id: 'device', label: 'Device' },
    ];
    expect(getSignInMethods(integration({ methods })).map((method) => method.id)).toEqual(['browser', 'aws-profile', 'device']);
    expect(getSignInMethods(undefined)).toEqual([]);
  });

  test('getKeyMethod returns the key method when the integration accepts one', () => {
    expect(getKeyMethod(integration({ methods: [{ type: 'key', label: 'API Key' }] }))?.label).toBe('API Key');
    expect(getKeyMethod(integration({ methods: [{ type: 'oauth', id: 'a', label: 'A' }] }))).toBe(undefined);
  });

  test('getCredentialConnections keeps only removable stored credentials', () => {
    expect(getCredentialConnections(integration({ connections: [credential, envConnection] })))
      .toEqual([credential]);
    expect(getCredentialConnections(integration({ connections: [envConnection] }))).toEqual([]);
  });
});

describe('Console sign-in for OpenCode Go', () => {
  test('OpenCode Go signs in through the Console integration; others use their own', () => {
    expect(getSignInIntegrationId('opencode-go')).toBe('opencode');
    expect(getSignInIntegrationId('anthropic')).toBe('anthropic');
  });

  test('a Console sign-in counts as OpenCode Go credentials', () => {
    const list = [
      integration({ id: 'opencode-go', name: 'OpenCode Go' }),
      integration({ id: 'opencode', name: 'OpenCode Console', connections: [credential] }),
    ];
    expect(getProviderConnections(list, 'opencode-go')).toEqual([credential]);
    expect(getProviderConnections(list, 'anthropic')).toBe(undefined);
    expect(getProviderConnections([integration({ connections: [envConnection] })], 'anthropic')).toEqual([envConnection]);
  });

  test('a Go key joins the Console accounts while a Console sign-in serves OpenCode Go', () => {
    // OpenCode reads Go's credentials from the Console integration then, so a key kept apart is never used.
    expect(getKeyIntegrationId({ id: 'opencode-go', integrationID: 'opencode' })).toBe('opencode');
    expect(getKeyIntegrationId({ id: 'opencode-go', integrationID: 'opencode-go' })).toBe('opencode-go');
    // Another provider the Console routes keeps its own key apart from the Console account.
    expect(getKeyIntegrationId({ id: 'anthropic', integrationID: 'opencode' })).toBe('anthropic');
    expect(getKeyIntegrationId({ id: 'anthropic' })).toBe('anthropic');
  });

  test('a Go key stranded under its own integration counts as out of use only where nothing can move it', () => {
    const signIn: ConnectionInfo = { type: 'credential', id: 'cred_console', label: 'Default', method: 'oauth' };
    const strandedSignIn: ConnectionInfo = { type: 'credential', id: 'cred_old', label: 'Old', method: 'oauth' };
    const listed = [credential, strandedSignIn, signIn, envConnection];
    expect([...getUnusedAccountIds(listed, [signIn], false)]).toEqual(['cred_1', 'cred_old']);
    expect([...getUnusedAccountIds(listed, [signIn], true)]).toEqual(['cred_old']);
  });
});

describe('provider credential state helpers', () => {
  test('providerHasCredentials requires a connection or an inline options.apiKey', () => {
    // Built-in catalog entry with no credential signal at all.
    expect(providerHasCredentials({ connections: [] })).toBe(false);
    expect(providerHasCredentials({})).toBe(false);

    // A stored credential is the ordinary "logged in" signal.
    expect(providerHasCredentials({ connections: [credential] })).toBe(true);
  });

  test('providerHasCredentials counts an env connection', () => {
    // Bedrock/Azure/Vertex resolve credentials from environment variables;
    // OpenCode reports those as env connections on the integration.
    expect(providerHasCredentials({ connections: [envConnection] })).toBe(true);
  });

  test('providerHasCredentials treats options.apiKey as a usable credential', () => {
    // Config-defined providers write the key straight into opencode.json, so
    // they never get an integration connection.
    expect(providerHasCredentials({ connections: [], optionsApiKey: 'sk-config' })).toBe(true);
    expect(providerHasCredentials({ connections: [], optionsApiKey: '' })).toBe(false);
    expect(providerHasCredentials({ connections: [], optionsApiKey: '   ' })).toBe(false);
    expect(providerHasCredentials({ connections: [], optionsApiKey: null })).toBe(false);
  });

  test('OAuth-only provider without credentials hides models', () => {
    const hasCredentials = providerHasCredentials({ connections: [] });
    expect(hasCredentials).toBe(false);
    expect(shouldShowModelsSection({
      modelCount: 1,
      integrationsLoaded: true,
      hasCredentials,
    })).toBe(false);
  });

  test('provider with a stored credential shows Connected and models', () => {
    const hasCredentials = providerHasCredentials({ connections: [credential] });
    expect(hasCredentials).toBe(true);
    expect(shouldShowModelsSection({
      modelCount: 3,
      integrationsLoaded: true,
      hasCredentials,
    })).toBe(true);
  });

  test('editable custom provider keeps models visible even with no credentials signal', () => {
    // Config-defined custom providers (e.g. local LM Studio/Ollama style)
    // are user-editable in place; a stale 'Credentials missing' must not
    // hide their models section.
    const hasCredentials = providerHasCredentials({ connections: [], optionsApiKey: null });
    expect(hasCredentials).toBe(false);
    expect(shouldShowModelsSection({
      modelCount: 1,
      integrationsLoaded: true,
      hasCredentials: false,
      isEditableCustomProvider: true,
    })).toBe(true);
    expect(shouldShowModelsSection({
      modelCount: 1,
      integrationsLoaded: true,
      hasCredentials: false,
      isEditableCustomProvider: false,
    })).toBe(false);
  });

  test('a credential write flips the page out of the missing-credentials state', () => {
    // Pre-save: the integration reports no connection.
    const before = providerHasCredentials({ connections: [] });
    expect(before).toBe(false);
    expect(shouldShowModelsSection({
      modelCount: 2,
      integrationsLoaded: true,
      hasCredentials: before,
    })).toBe(false);

    // After the integration refetch, the stored credential shows up.
    const after = providerHasCredentials({ connections: [credential] });
    expect(after).toBe(true);
    expect(shouldShowModelsSection({
      modelCount: 2,
      integrationsLoaded: true,
      hasCredentials: after,
    })).toBe(true);
  });

  test('models stay visible while integrations are still loading', () => {
    expect(shouldShowModelsSection({
      modelCount: 4,
      integrationsLoaded: false,
      hasCredentials: false,
    })).toBe(true);
  });
});

describe('getProviderCardStatus', () => {
  const second: ConnectionInfo = { type: 'credential', id: 'cred_2', label: 'Work', method: 'oauth' };
  const status = (integrations: IntegrationInfo[] | null, optionsApiKey?: string | null) =>
    getProviderCardStatus({ integrations, providerId: 'anthropic', optionsApiKey });

  test('shows nothing until integrations load', () => {
    expect(status(null)).toBe(null);
  });

  test('counts accounts only when there is more than one to switch between', () => {
    expect(status([integration({ connections: [credential, second, envConnection] })])).toEqual({ kind: 'accounts', count: 2 });
    expect(status([integration({ connections: [credential, envConnection] })])).toEqual({ kind: 'connected' });
  });

  test('an inline config key counts as connected', () => {
    expect(status([integration()], 'sk-inline')).toEqual({ kind: 'connected' });
  });

  test('separates environment-only connections from missing sign-in', () => {
    expect(status([integration({ connections: [envConnection] })])).toEqual({ kind: 'environment' });
    expect(status([integration()])).toEqual({ kind: 'signInNeeded' });
  });

  test('a connection OpenCode flagged for a new sign-in outranks every other status', () => {
    const expired: ConnectionInfo = { ...second, status: { status: 'needs_auth', message: 'Signed out of OpenCode Console.' } };
    expect(status([integration({ connections: [credential, expired] })])).toEqual({ kind: 'reauthNeeded' });
  });

  test('a provider with no integration gets no status instead of a false warning', () => {
    expect(status([integration({ id: 'openai' })])).toBe(null);
  });

  test('a stored login with no model says so, and a needed new sign-in outranks it', () => {
    const noModels = (connections: ConnectionInfo[]) => getProviderCardStatus({
      integrations: [integration({ connections })],
      providerId: 'anthropic',
      noModels: true,
    });
    expect(noModels([credential])).toEqual({ kind: 'noModels' });
    expect(noModels([{ ...credential, status: { status: 'needs_auth', message: 'Signed out.' } }])).toEqual({ kind: 'reauthNeeded' });
  });
});

describe('providerHoldsStoredLogin', () => {
  test('reads the integration OpenCode uses for the provider', () => {
    const consoleLogin = integration({ id: 'opencode', connections: [credential] });
    expect(providerHoldsStoredLogin([consoleLogin], { id: 'opencode-go', integrationID: 'opencode' })).toBe(true);
    expect(providerHoldsStoredLogin([consoleLogin], { id: 'opencode-go' })).toBe(false);
  });

  test('a login the provider page would not list does not count', () => {
    const consoleLogin = integration({ id: 'opencode', connections: [credential] });
    expect(providerHoldsStoredLogin([consoleLogin], { id: 'console-openai', integrationID: 'opencode' })).toBe(false);
  });

  test('an environment key or an unread list is no stored login', () => {
    expect(providerHoldsStoredLogin([integration({ connections: [envConnection] })], { id: 'anthropic' })).toBe(false);
    expect(providerHoldsStoredLogin(null, { id: 'anthropic' })).toBe(false);
  });
});

describe('getHiddenSharedSignInProviders', () => {
  const opencodeGo = integration({ id: 'opencode-go', name: 'OpenCode Go', connections: [] });
  const accountA: ConnectionInfo = { type: 'credential', id: 'cred_a', label: 'Go Account', method: 'oauth' };
  const accountB: ConnectionInfo = { type: 'credential', id: 'cred_b', label: 'Free Account', method: 'oauth' };

  test('keeps OpenCode Go reachable when omitted from provider.list with multiple Console accounts', () => {
    const list = [
      integration({ id: 'opencode', name: 'OpenCode Console', connections: [accountB, accountA] }),
      opencodeGo,
    ];
    expect(getHiddenSharedSignInProviders(list, new Set(['opencode']))).toEqual([
      {
        id: 'opencode-go',
        name: 'OpenCode Go',
        activation: 'enabled',
        package: '',
        integrationID: 'opencode',
        models: [],
      },
    ]);
  });

  test('keeps OpenCode Go reachable when it holds its own stranded credential', () => {
    const list = [
      integration({ id: 'opencode', name: 'OpenCode Console', connections: [accountB] }),
      integration({ id: 'opencode-go', name: 'OpenCode Go', connections: [credential] }),
    ];
    expect(getHiddenSharedSignInProviders(list, new Set(['opencode'])).map((provider) => provider.id)).toEqual(['opencode-go']);
  });

  test('omits OpenCode Go when only one Console account exists or it is already present/disabled', () => {
    const single = [
      integration({ id: 'opencode', name: 'OpenCode Console', connections: [accountB] }),
      opencodeGo,
    ];
    const multi = [
      integration({ id: 'opencode', name: 'OpenCode Console', connections: [accountB, accountA] }),
      opencodeGo,
    ];
    expect(getHiddenSharedSignInProviders(single, new Set(['opencode']))).toEqual([]);
    expect(getHiddenSharedSignInProviders(multi, new Set(['opencode', 'opencode-go']))).toEqual([]);
    expect(getHiddenSharedSignInProviders(null, new Set())).toEqual([]);
  });

  test('does not synthesize cards for providers that sign in through their own integration', () => {
    const list = [integration({ id: 'anthropic', name: 'Anthropic', connections: [accountA, accountB] })];
    expect(getHiddenSharedSignInProviders(list, new Set())).toEqual([]);
  });
});

describe('Vertex with Application Default Credentials', () => {
  // What OpenCode serves for Vertex signed in with
  // `gcloud auth application-default login` and a project in config.
  const vertexIntegration = integration({
    id: 'google-vertex',
    name: 'Vertex',
    methods: [{ type: 'key' }, { type: 'env', names: ['GOOGLE_VERTEX_API_KEY'] }],
  });
  const vertexPackage = '@opencode/ai/providers/google-vertex';
  const vertex = { id: 'google-vertex', package: vertexPackage, settings: { project: 'my-project', location: 'global' } };

  test('a project OpenCode resolved means credentials on the machine', () => {
    expect(usesMachineCredentials(vertex)).toBe(true);
    expect(usesMachineCredentials({ ...vertex, settings: { location: 'global' } })).toBe(false);
    expect(usesMachineCredentials({ ...vertex, settings: { project: '' } })).toBe(false);
    expect(usesMachineCredentials({ id: 'anthropic', package: '@opencode/ai/providers/anthropic', settings: { project: 'my-project' } })).toBe(false);
    expect(usesMachineCredentials(undefined)).toBe(false);
  });

  test('a config alias on the Vertex package counts like Vertex itself', () => {
    expect(usesMachineCredentials({ ...vertex, id: 'vertex-eu' })).toBe(true);
    expect(usesMachineCredentials({ ...vertex, package: '@opencode/ai/providers/openai-compatible' })).toBe(true);
    expect(usesMachineCredentials({ ...vertex, id: 'other', package: '@opencode/ai/providers/openai-compatible' })).toBe(false);
  });

  test('shows From environment and the models section instead of a sign-in prompt', () => {
    const machineCredentials = usesMachineCredentials(vertex);
    expect(getProviderCardStatus({ integrations: [vertexIntegration], providerId: 'google-vertex', machineCredentials }))
      .toEqual({ kind: 'environment' });
    const hasCredentials = providerHasCredentials({ connections: [], machineCredentials });
    expect(hasCredentials).toBe(true);
    expect(shouldShowModelsSection({ modelCount: 2, integrationsLoaded: true, hasCredentials })).toBe(true);
  });

  test('a stored key still counts as a connected account', () => {
    const keyed = integration({ ...vertexIntegration, connections: [credential] });
    expect(getProviderCardStatus({ integrations: [keyed], providerId: 'google-vertex', machineCredentials: true }))
      .toEqual({ kind: 'connected' });
  });
});

test('reading where a provider is defined never adds a section above its shown models', () => {
  const page = { canUploadLogo: true, locked: false, isEditableCustomProvider: false };
  for (const canBeConfigDefined of [true, false]) {
    for (const isEditableCustomProvider of canBeConfigDefined ? [true, false] : [false]) {
      const before = providerPageSections({ ...page, canBeConfigDefined, sources: 'loading' });
      const after = providerPageSections({ ...page, canBeConfigDefined, isEditableCustomProvider, sources: 'loaded' });
      expect(after.models).toBe(true);
      if (before.models) expect(after.logo).toBe(before.logo);
    }
  }
  expect(providerPageSections({ ...page, canBeConfigDefined: false, sources: 'loading' })).toEqual({ logo: true, models: true });
  expect(providerPageSections({ ...page, canBeConfigDefined: true, sources: 'failed' })).toEqual({ logo: false, models: true });
  expect(providerPageSections({ ...page, canUploadLogo: false, canBeConfigDefined: true, sources: 'loading' })).toEqual({ logo: false, models: true });
});
