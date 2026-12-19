import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { SourceControlInstanceAliasError, SourceControlInstanceOtherProviderError } from '@/lib/api/types';
import type {
  RuntimeAPIs,
  SourceControlAPI,
  SourceControlAuthStatus,
  SourceControlCapabilities,
  SourceControlIdentity,
} from '@/lib/api/types';
import type { SourceControlProviderDescriptor } from '@/lib/source-control/providers/descriptor';
import { acmeDescriptor, githubLikeDescriptor, gitlabLikeDescriptor } from '@/lib/source-control/providers/descriptor.fixture';
import { useSourceControlProviderRegistry } from '@/lib/source-control/providers/registry';
import { useSourceControlAuthStore } from '@/stores/useSourceControlAuthStore';
import { needsInsecureHttpConfirmation, normalizeInstanceInput } from '@/components/sections/openchamber/sourceControlProviderSettings';

const unexpected = (): never => { throw new Error('Unexpected runtime API access'); };

describe('normalizeInstanceInput', () => {
  const origin = acmeDescriptor();
  const host = githubLikeDescriptor();

  test('reads an origin provider\'s input as an origin', () => {
    expect(normalizeInstanceInput(origin, 'forge.example.com')).toBe('https://forge.example.com');
    expect(normalizeInstanceInput(origin, ' https://Forge.Example.com/ ')).toBe('https://forge.example.com');
    expect(normalizeInstanceInput(origin, 'https://forge.example.com:8443')).toBe('https://forge.example.com:8443');
    expect(normalizeInstanceInput(origin, 'http://localhost:3000')).toBe('http://localhost:3000');
    expect(normalizeInstanceInput(origin, 'http://127.0.0.1')).toBe('http://127.0.0.1');
  });

  test('reads a host provider\'s input as a bare host', () => {
    expect(normalizeInstanceInput(host, 'github.example.com')).toBe('github.example.com');
    expect(normalizeInstanceInput(host, 'https://GitHub.Example.com./')).toBe('github.example.com');
  });

  test('refuses what the descriptor does not allow', () => {
    for (const value of [
      '',
      'http://forge.example.com',
      'https://user:pass@forge.example.com',
      'https://forge.example.com/group',
      'https://forge.example.com/?q=1',
      'https://forge.example.com/#top',
      'ftp://forge.example.com',
    ]) {
      expect(normalizeInstanceInput(origin, value)).toBeNull();
    }
    const strict = acmeDescriptor({ instances: { ...origin.instances, allowLoopbackHttp: false, allowPort: false } });
    expect(normalizeInstanceInput(strict, 'http://localhost')).toBeNull();
    expect(normalizeInstanceInput(strict, 'https://forge.example.com:8443')).toBeNull();
    expect(normalizeInstanceInput(host, 'github.com')).toBeNull();
    expect(normalizeInstanceInput(host, 'https://github.com')).toBeNull();
    expect(normalizeInstanceInput(host, 'https://github.example.com:8443')).toBeNull();
  });

  test('takes plain HTTP on a private network only for a built-in provider, and marks it for confirmation', () => {
    expect(normalizeInstanceInput(origin, 'http://192.168.1.20:3000/')).toBe('http://192.168.1.20:3000');
    expect(normalizeInstanceInput(origin, 'http://gitea.lan')).toBe('http://gitea.lan');
    expect(normalizeInstanceInput(origin, 'http://93.184.216.34')).toBeNull();
    const extension = acmeDescriptor({ extension: { guestId: 'acme', name: 'Acme', version: '1.0.0' } });
    expect(normalizeInstanceInput(extension, 'http://192.168.1.20')).toBeNull();
    expect(normalizeInstanceInput(extension, 'http://localhost:3000')).toBe('http://localhost:3000');
    expect(needsInsecureHttpConfirmation('http://192.168.1.20:3000')).toBe(true);
    expect(needsInsecureHttpConfirmation('http://localhost:3000')).toBe(false);
    expect(needsInsecureHttpConfirmation('https://192.168.1.20')).toBe(false);
  });
});

const capabilitiesFor = (
  identity: SourceControlIdentity,
  available: { device: boolean; pat: boolean; cli: boolean },
): SourceControlCapabilities => ({
  identity, authentication: true, multipleAccounts: true,
  authenticationMethods: {
    device: { available: available.device },
    pat: { available: available.pat },
    cli: { available: available.cli },
  },
  projects: true, issues: true, changeRequests: true, draftChangeRequests: true,
  mergeChangeRequests: true, ci: true,
});

describe('SourceControlProviderCard', () => {
  let dom: Window;
  let root: Root | undefined;
  let container: HTMLElement;
  const globals = new Map<string, PropertyDescriptor | undefined>();
  const savedInstances = new Set<string>();
  const savedTokens: Array<[string, string]> = [];
  // Instances whose token request carried the plain-HTTP confirmation.
  const confirmedInsecureInstances: string[] = [];
  const savedSshUrls: Array<[string, string | null]> = [];
  // What the server holds for each instance's SSH address; null is no address.
  const storedSshUrls = new Map<string, string | null>();
  // What the server holds for each instance's aliases, and an address it refuses as taken.
  const storedAliases = new Map<string, string[]>();
  let takenAlias: string | null = null;
  let instanceReads = 0;
  let activationFails = false;
  let discoveryFails = false;
  let tokenAccepted = true;
  // The provider whose card the server says the instance belongs on, if any.
  let tokenOwner: string | null = null;
  let beforeActivation = async () => {};
  let available = { device: true, pat: true, cli: true };
  let withCliLogin = true;
  // Where the listed login came from: the CLI, or a stored token.
  let accountSource: 'cli' | 'pat' = 'cli';
  let cliDisabled = false;
  // A CLI switch the server keeps while the CLI cannot say whether its login exists.
  let cliUnanswered = false;
  // The instance's host does not answer the status read, so the route names no accounts.
  let hostUnanswered = false;
  // The instance the server lists before anything is added (GitLab's default).
  let listedDefault: SourceControlIdentity[] = [];
  // The provider the mounted card is for: the server lists instances per provider.
  let mountedProvider = 'gitlab';

  const statusFor = (identity: SourceControlIdentity): SourceControlAuthStatus => {
    if (hostUnanswered) {
      return { ...identity, status: 'temporarily-unavailable', connected: false, accounts: [], message: 'Host did not answer' };
    }
    const current = savedInstances.has(identity.instance);
    const user = { ...identity, id: 'user-one', username: 'cli-user' };
    if (cliDisabled) {
      return { ...identity, status: 'disconnected', connected: false, accounts: [], cli: { available: true, disabled: true, active: false } };
    }
    if (cliUnanswered) {
      return { ...identity, status: 'disconnected', connected: false, accounts: [], cli: { available: false, disabled: false, active: true } };
    }
    const accounts = !withCliLogin || identity.instance === 'https://gitlab.com' ? [] : [{
      id: `${identity.instance}#cli:user-one`,
      credentialId: `${identity.instance}#cli:user-one`,
      credentialRevision: 1,
      providerUserId: `${identity.instance}#user-one`,
      providerUserStatus: 'available' as const,
      user,
      current,
      source: accountSource,
      status: 'valid' as const,
    }];
    const cli = { available: accounts.length > 0, disabled: false, active: current, user };
    return current
      ? { ...identity, status: 'connected', connected: true, user, accounts, cli }
      : { ...identity, status: 'disconnected', connected: false, accounts, cli };
  };

  const sourceControl: SourceControlAPI = {
    authInstances: async () => {
      instanceReads += 1;
      if (discoveryFails) throw new Error('Instance discovery failed');
      const withSshUrl = (identity: SourceControlIdentity): SourceControlIdentity => {
        const sshUrl = storedSshUrls.get(identity.instance);
        const aliases = storedAliases.get(identity.instance);
        const withSsh = sshUrl ? { ...identity, instanceSshUrl: sshUrl } : identity;
        return aliases?.length ? { ...withSsh, instanceAliases: aliases } : withSsh;
      };
      return [
        ...listedDefault.map(withSshUrl),
        ...[...savedInstances].map((instance): SourceControlIdentity => withSshUrl({ provider: mountedProvider, instance })),
      ];
    },
    capabilities: async (identity) => capabilitiesFor(identity, available),
    authStatus: async (identity) => statusFor(identity),
    authActivate: async (identity) => {
      await beforeActivation();
      if (activationFails) throw new Error('CLI activation failed');
      savedInstances.add(identity.instance);
      return statusFor(identity);
    },
    authSetToken: async (identity, token) => {
      if (!tokenAccepted) throw Object.assign(new Error('Token rejected'), { code: 'INVALID_TOKEN' });
      if (tokenOwner) throw new SourceControlInstanceOtherProviderError(`${identity.instance} belongs on another card`, tokenOwner);
      savedTokens.push([identity.instance, token]);
      if (identity.insecureHttpConfirmed) confirmedInsecureInstances.push(identity.instance);
      return statusFor(identity);
    },
    authSetSshUrl: async (identity, sshUrl) => {
      savedSshUrls.push([identity.instance, sshUrl]);
      storedSshUrls.set(identity.instance, sshUrl);
      return { sshUrl };
    },
    setInstanceAliases: async (identity, aliases) => {
      const stored = aliases.map((alias) => (alias.includes('://') ? alias : `https://${alias}`));
      const taken = stored.find((alias) => alias === takenAlias);
      if (taken) throw new SourceControlInstanceAliasError(`${taken} is taken`, 'taken', taken);
      storedAliases.set(identity.instance, stored);
      return { aliases: stored };
    },
    providers: unexpected, repositoryContext: unexpected, repositoryBinding: unexpected, resetRepositoryBinding: unexpected,
    repositoryProviderBindingMutate: unexpected, authStart: unexpected, authComplete: unexpected,
    authDisconnect: unexpected,
    authSetCliDisabled: async (_identity, disabled) => {
      cliDisabled = disabled;
      return { disabled };
    },
    changeRequestStatus: unexpected, changeRequestCreate: unexpected, changeRequestUpdate: unexpected, issueUpdate: unexpected,
    changeRequestMerge: unexpected, changeRequestReady: unexpected, changeRequestDraft: unexpected, changeRequestComment: unexpected, changeRequestCommentUpdate: unexpected, changeRequestCommentDelete: unexpected,
    changeRequestStartThread: unexpected, changeRequestReplyToThread: unexpected, changeRequestResolveThread: unexpected,
    changeRequestReviewState: unexpected, changeRequestReviewComment: unexpected, changeRequestReviewCommentUpdate: unexpected,
    changeRequestReviewCommentDelete: unexpected, changeRequestReviewDiscard: unexpected, changeRequestDismissReview: unexpected,
    changeRequestReview: unexpected, issueComment: unexpected, issueCommentUpdate: unexpected, issueCommentDelete: unexpected, changeRequestSetState: unexpected,
    issueSetState: unexpected, changeRequestSetLabels: unexpected, issueSetLabels: unexpected, issueSetAssignees: unexpected,
    discussionComment: unexpected, discussionCommentUpdate: unexpected, discussionCommentDelete: unexpected, discussionSetState: unexpected, discussionSetAnswer: unexpected, discussionSetLabels: unexpected, discussionUpdate: unexpected,
    changeRequestSetReviewers: unexpected, changeRequestSetBase: unexpected, changeRequestUpdateBranch: unexpected, changeRequestRebase: unexpected, refreshProviderReads: unexpected, referenceLabels: unexpected,
    referenceReviewers: unexpected, changeRequestsList: unexpected, changeRequestContext: unexpected,
    issuesList: unexpected, issueGet: unexpected, issueComments: unexpected, projectUpstream: unexpected,
    projectBranches: unexpected, references: unexpected, referenceDetail: unexpected,
    changeRequestListStatuses: unexpected,
  };
  const apis: RuntimeAPIs = {
    runtime: { platform: 'web', isVSCode: false, isDesktop: false }, sourceControl,
    get git() { return unexpected(); }, get terminal() { return unexpected(); },
    get files() { return unexpected(); },
    // The directory store loads with Settings and may persist the home folder it
    // resolves; that write is not part of the card under test.
    settings: { load: unexpected, save: async (changes) => ({ ...changes }) },
    get permissions() { return unexpected(); }, get notifications() { return unexpected(); },
  };

  // The server's GitLab descriptor: every method, the glab CLI, a default instance.
  const gitlab: SourceControlProviderDescriptor = {
    ...gitlabLikeDescriptor(),
    auth: { methods: ['device', 'pat', 'cli'], cliName: 'glab', cliTransport: false, token: { scopes: ['api'] } },
  };
  // A provider the UI has no code for: PAT only, no default instance, a path icon.
  const acme: SourceControlProviderDescriptor = acmeDescriptor();

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    const values = {
      window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
      HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node,
      HTMLInputElement: dom.HTMLInputElement, DocumentFragment: dom.DocumentFragment,
      MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
      MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent, Event: dom.Event,
      CustomEvent: dom.CustomEvent, getComputedStyle: dom.getComputedStyle.bind(dom),
      requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
      cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [key, value] of Object.entries(values)) {
      globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }
    Object.defineProperty(window, '__OPENCHAMBER_API_BASE_URL__', { configurable: true, value: 'https://runtime-a.example' });
    savedInstances.clear();
    savedTokens.length = 0;
    confirmedInsecureInstances.length = 0;
    savedSshUrls.length = 0;
    storedSshUrls.clear();
    storedAliases.clear();
    takenAlias = null;
    instanceReads = 0;
    activationFails = false;
    discoveryFails = false;
    tokenAccepted = true;
    tokenOwner = null;
    beforeActivation = async () => {};
    available = { device: true, pat: true, cli: true };
    withCliLogin = true;
    accountSource = 'cli';
    cliDisabled = false;
    cliUnanswered = false;
    hostUnanswered = false;
    listedDefault = [{ provider: 'gitlab', instance: 'https://gitlab.com' }];
    useSourceControlAuthStore.getState().resetForRuntimeSwitch();
    registerRuntimeAPIs(apis);
    container = document.createElement('div');
    document.body.append(container);
  });

  afterEach(async () => {
    if (root) await act(async () => { root?.unmount(); });
    root = undefined;
    registerRuntimeAPIs(null);
    useSourceControlAuthStore.getState().resetForRuntimeSwitch();
    await dom.happyDOM.close();
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    globals.clear();
  });

  const mount = async (descriptor: SourceControlProviderDescriptor) => {
    mountedProvider = descriptor.id;
    if (!descriptor.instances.defaultInstance) listedDefault = [];
    const { createRoot } = await import('react-dom/client');
    const { SourceControlProviderCard } = await import('./SourceControlProviderCard');
    const { I18nProvider } = await import('@/lib/i18n');
    const { TooltipProvider } = await import('@/components/ui/tooltip');
    const mounted = createRoot(container);
    root = mounted;
    await act(async () => {
      mounted.render(<I18nProvider><TooltipProvider><SourceControlProviderCard descriptor={descriptor} /></TooltipProvider></I18nProvider>);
    });
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-expanded]');
    if (!trigger) throw new Error('Missing provider card trigger');
    await act(async () => { trigger.click(); });
  };

  const buttonLabels = () => [...container.querySelectorAll('button')].map((entry) => entry.textContent?.trim());

  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === label);
    if (!button || button.disabled) throw new Error(`Button unavailable: ${label}`);
    await act(async () => { button.click(); });
  };

  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  // A confirm question renders in a portal, outside the card's own container.
  const clickInDialog = async (label: string) => {
    const button = [...document.body.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === label);
    if (!button || button.disabled) throw new Error(`Dialog button unavailable: ${label}`);
    await act(async () => { button.click(); });
  };

  const addInstance = async (placeholder: string, instance: string) => {
    await click('Add instance');
    const input = container.querySelector<HTMLInputElement>(`input[placeholder="${placeholder}"]`);
    if (!input) throw new Error('Missing instance input');
    await type(input, instance);
    await click('Use instance');
  };

  const passwordInput = () => container.querySelector<HTMLInputElement>('input[type="password"]');

  test('a login-only card shows the service hint or user, with no token or account-switch controls', async () => {
    const hint = 'Run forge auth login on the OpenChamber server';
    const descriptor = acmeDescriptor({
      instances: { ...acme.instances, defaultInstance: 'https://forge.example.com', multiple: false },
      auth: { methods: ['cli'], cliTransport: false, login: { kind: 'service', hint } },
      settings: { fields: [{ id: 'instance', kind: 'instance-url', secret: false }] },
    });
    withCliLogin = false;
    await mount(descriptor);
    expect(container.textContent).toContain(hint);
    expect(passwordInput()).toBeNull();
    await act(async () => { root?.unmount(); });
    withCliLogin = true;
    savedInstances.add('https://forge.example.com');
    await mount(descriptor);
    expect(container.textContent).toContain('cli-user');
    expect(container.textContent).not.toContain(hint);
    expect(passwordInput()).toBeNull();
    expect(buttonLabels()).not.toContain('Add account');
    expect(buttonLabels().some((label) => label?.includes('CLI'))).toBe(false);
  });

  test('names the provider by its label and draws its served mark', async () => {
    await mount(acme);
    expect(container.textContent).toContain('Acme Forge');
    expect(container.querySelector('[data-settings-item="integrations.source-control.acme"] svg path')?.getAttribute('d'))
      .toBe('M12 2L2 22h20L12 2z');
  });

  test('offers only the methods both the descriptor and the instance support', async () => {
    withCliLogin = false;
    await mount(acme);
    await addInstance('https://forge.example.com', 'forge.example.com');
    expect(container.textContent).toContain('forge.example.com');
    // The instance reports device and CLI too, but the descriptor names only a token.
    expect(passwordInput()).not.toBeNull();
    expect(buttonLabels()).not.toContain('Connect GitHub');

    await act(async () => { root?.unmount(); });
    available = { device: true, pat: false, cli: true };
    useSourceControlAuthStore.getState().resetForRuntimeSwitch();
    await mount(gitlab);
    expect(buttonLabels()).toContain('Connect GitLab');
    expect(passwordInput()).toBeNull();
  });

  test('starts the token field empty, sends what was typed, and clears it once saved', async () => {
    withCliLogin = false;
    await mount(acme);
    await addInstance('https://forge.example.com', 'https://forge.example.com');
    const input = passwordInput();
    if (!input) throw new Error('Missing token input');
    expect(input.value).toBe('');
    expect(input.getAttribute('autocomplete')).toBe('new-password');

    tokenAccepted = false;
    await type(input, '  secret-token  ');
    await click('Save changes');
    expect(savedTokens).toEqual([]);
    expect(passwordInput()?.value).toBe('  secret-token  ');
    expect(container.textContent).toContain('did not accept that token');

    tokenAccepted = true;
    await click('Save changes');
    expect(savedTokens).toEqual([['https://forge.example.com', 'secret-token']]);
    expect(passwordInput()?.value ?? '').toBe('');
  });

  test('names the provider whose card an instance belongs on when the server refuses it here', async () => {
    withCliLogin = false;
    const registry = useSourceControlProviderRegistry.getState();
    useSourceControlProviderRegistry.setState({ byId: new Map([['gitlab', gitlab]]) });
    try {
      await mount(acme);
      await addInstance('https://forge.example.com', 'https://forge.example.com');
      const input = passwordInput();
      if (!input) throw new Error('Missing token input');

      tokenOwner = 'gitlab';
      await type(input, 'secret-token');
      await click('Save changes');
      expect(savedTokens).toEqual([]);
      expect(container.textContent).toContain('This server belongs under GitLab. Add accounts for it there.');

      tokenOwner = null;
      await click('Save changes');
      expect(container.textContent).not.toContain('belongs under');
    } finally {
      useSourceControlProviderRegistry.setState({ byId: registry.byId });
    }
  });

  test('links to the provider\'s token page on the instance and names the scopes it needs', async () => {
    withCliLogin = false;
    await mount({ ...acme, auth: { ...acme.auth, token: { scopes: ['repo', 'read:org'], createPath: '/user/settings/applications' } } });
    await addInstance('https://forge.example.com', 'https://forge.example.com');
    expect(buttonLabels()).toContain('Create token');
    expect(container.textContent).toContain('Scopes: repo, read:org');
  });

  test('switches between sign-in methods with one form showing at a time', async () => {
    withCliLogin = false;
    await mount(gitlab);
    const chips = () => [...container.querySelectorAll<HTMLButtonElement>('[role="group"] button[aria-pressed]')];
    // Starts on the first method the descriptor names: the device code, without a token field.
    expect(chips().map((chip) => [chip.textContent, chip.getAttribute('aria-pressed')])).toEqual([
      ['Device code', 'true'], ['Personal access token', 'false'],
    ]);
    expect(buttonLabels()).toContain('Connect GitLab');
    expect(passwordInput()).toBeNull();

    await act(async () => { chips()[1]?.click(); });
    expect(chips()[1]?.getAttribute('aria-pressed')).toBe('true');
    expect(passwordInput()).not.toBeNull();
    expect(buttonLabels()).not.toContain('Connect GitLab');
  });

  test('adding another account starts on the method the existing one came from', async () => {
    accountSource = 'pat';
    await mount(gitlab);
    await addInstance('https://gitlab.example.com', 'https://gitlab.first.example');
    await click('Add account');
    // The last switch is the added instance's; gitlab.com above still shows its own.
    const groups = [...container.querySelectorAll('[role="group"]')];
    const chips = [...(groups.at(-1)?.querySelectorAll<HTMLButtonElement>('button[aria-pressed]') ?? [])];
    expect(chips.map((chip) => [chip.textContent, chip.getAttribute('aria-pressed')])).toEqual([
      ['Device code', 'false'], ['Personal access token', 'true'],
    ]);
  });

  test('shows no method switch when the instance offers one way to connect', async () => {
    withCliLogin = false;
    available = { device: false, pat: true, cli: false };
    await mount(gitlab);
    expect(container.querySelector('[role="group"] button[aria-pressed]')).toBeNull();
    expect(passwordInput()).not.toBeNull();
  });

  test('adds a plain-HTTP private-network instance only after the user allows it', async () => {
    withCliLogin = false;
    await mount(acme);
    await addInstance('https://forge.example.com', 'http://192.168.1.20:3000');
    expect(document.body.textContent).toContain('Connect over plain HTTP?');
    // The form has a Cancel of its own; this one is the dialog's.
    const dialogCancel = [...document.body.querySelectorAll('[role="dialog"] button')]
      .find((entry) => entry.textContent?.trim() === 'Cancel');
    if (!(dialogCancel instanceof HTMLElement)) throw new Error('Missing dialog Cancel');
    await act(async () => { dialogCancel.click(); });
    expect(passwordInput()).toBeNull();

    await click('Use instance');
    await clickInDialog('Allow plain HTTP');
    const input = passwordInput();
    if (!input) throw new Error('Missing token input');
    await type(input, 'secret-token');
    await click('Save changes');
    expect(savedTokens).toEqual([['http://192.168.1.20:3000', 'secret-token']]);
    expect(confirmedInsecureInstances).toEqual(['http://192.168.1.20:3000']);
  });

  test('refuses an instance the descriptor does not accept and keeps the field open', async () => {
    await mount(acme);
    await addInstance('https://forge.example.com', 'http://forge.example.com');
    expect(container.querySelector('input[placeholder="https://forge.example.com"]')).not.toBeNull();
    expect(container.textContent).toContain('Operation failed');
    expect(passwordInput()).toBeNull();
  });

  test('shows the github.com account section only for a descriptor with the special flow', async () => {
    withCliLogin = false;
    const withFlow = githubLikeDescriptor();
    await mount({ ...withFlow, instances: { ...withFlow.instances, legacyFlow: { instance: 'github.com', kind: 'github-com-device' } } });
    expect(buttonLabels()).toContain('Connect GitHub');
    expect(container.textContent).toContain('Other instances');

    await act(async () => { root?.unmount(); });
    useSourceControlAuthStore.getState().resetForRuntimeSwitch();
    await mount(githubLikeDescriptor());
    expect(buttonLabels()).not.toContain('Connect GitHub');
    expect(container.textContent).not.toContain('Other instances');
  });

  test('offers no Add instance for a provider whose settings take no instance address', async () => {
    await mount(acmeDescriptor({ settings: { fields: [{ id: 'token', kind: 'personal-access-token', secret: true }] } }));
    expect(buttonLabels()).not.toContain('Add instance');

    await act(async () => { root?.unmount(); });
    await mount(acme);
    expect(buttonLabels()).toContain('Add instance');
  });

  test('asks for an update instead of a form when the descriptor names a field kind this version cannot draw', async () => {
    await mount(acmeDescriptor({
      settings: { fields: [{ id: 'instance', kind: 'instance-url', secret: false }, { id: 'region', kind: 'unknown', secret: false }] },
    }));
    expect(container.textContent).toContain('Update OpenChamber');
    expect(buttonLabels()).not.toContain('Add instance');
    expect(passwordInput()).toBeNull();
  });

  describe('CLI instance registration', () => {
    const firstInstance = 'https://gitlab.first.example';
    const secondInstance = 'https://gitlab.second.example';
    const identityFor = (instance: string): SourceControlIdentity => ({ provider: 'gitlab', instance });

    test('keeps an activated CLI instance visible when a second custom domain is added', async () => {
      await mount(gitlab);
      await addInstance('https://gitlab.example.com', firstInstance);
      await click('Use glab CLI');

      expect(savedInstances.has(firstInstance)).toBe(true);
      expect(instanceReads).toBe(2);
      expect(useSourceControlAuthStore.getState().identities).toEqual([
        identityFor('https://gitlab.com'), identityFor(firstInstance),
      ]);

      await addInstance('https://gitlab.example.com', secondInstance);
      expect(container.textContent).toContain('gitlab.first.example');
      expect(container.textContent).toContain('gitlab.second.example');
      await click('Use glab CLI');
      expect(instanceReads).toBe(3);
      expect(useSourceControlAuthStore.getState().identities).toEqual([
        identityFor('https://gitlab.com'), identityFor(firstInstance), identityFor(secondInstance),
      ]);

      await act(async () => { root?.unmount(); });
      useSourceControlAuthStore.getState().resetForRuntimeSwitch();
      await mount(gitlab);
      expect(container.textContent).toContain('gitlab.first.example');
      expect(container.textContent).toContain('gitlab.second.example');
    });

    test('keeps a failed activation available for retry without refreshing instances', async () => {
      await mount(gitlab);
      await addInstance('https://gitlab.example.com', firstInstance);
      activationFails = true;
      await click('Use glab CLI');
      expect(savedInstances.size).toBe(0);
      expect(instanceReads).toBe(1);
      expect(container.textContent).toContain('gitlab.first.example');

      activationFails = false;
      await click('Use glab CLI');
      await addInstance('https://gitlab.example.com', secondInstance);
      expect(container.textContent).toContain('gitlab.first.example');
      expect(container.textContent).toContain('gitlab.second.example');
    });

    test('retains the temporary instance when discovery fails after successful activation', async () => {
      await mount(gitlab);
      await addInstance('https://gitlab.example.com', firstInstance);
      discoveryFails = true;
      await click('Use glab CLI');
      expect(savedInstances.has(firstInstance)).toBe(true);
      expect(instanceReads).toBe(2);
      expect(useSourceControlAuthStore.getState().identitiesError).toBe('Instance discovery failed');
      expect(container.textContent).toContain('gitlab.first.example');
      expect(container.textContent).toContain('cli-user');
    });

    test('ignores an activation that finishes after a runtime round trip', async () => {
      await mount(gitlab);
      await addInstance('https://gitlab.example.com', firstInstance);
      let finishActivation = () => {};
      const pendingActivation = new Promise<void>((resolve) => { finishActivation = resolve; });
      beforeActivation = () => pendingActivation;
      await click('Use glab CLI');

      await act(async () => {
        window.dispatchEvent(new Event('openchamber:runtime-endpoint-will-change'));
        Object.defineProperty(window, '__OPENCHAMBER_API_BASE_URL__', { configurable: true, value: 'https://runtime-b.example' });
        useSourceControlAuthStore.getState().resetForRuntimeSwitch();
        window.dispatchEvent(new Event('openchamber:runtime-endpoint-will-change'));
        Object.defineProperty(window, '__OPENCHAMBER_API_BASE_URL__', { configurable: true, value: 'https://runtime-a.example' });
        finishActivation();
      });

      expect(instanceReads).toBe(1);
      expect(useSourceControlAuthStore.getState().entries).toEqual({});
      expect(useSourceControlAuthStore.getState().identities).toEqual([]);
    });

    test('lets the user turn off a kept CLI switch while the CLI cannot answer', async () => {
      cliUnanswered = true;
      await mount(gitlab);
      await addInstance('https://gitlab.example.com', 'https://gitlab.example.com');

      await click('Disable glab');

      expect(cliDisabled).toBe(true);
      expect(buttonLabels()).toContain('Enable glab');
    });

    test('recovers through Retry on the open card after the host stops answering for a while', async () => {
      savedInstances.add(firstInstance);
      listedDefault = [];
      await mount(gitlab);
      const header = () => container.querySelector('button[aria-expanded]')?.textContent ?? '';
      expect(header()).toContain('cli-user');
      expect(buttonLabels()).not.toContain('Retry');

      hostUnanswered = true;
      await act(async () => {
        await useSourceControlAuthStore.getState().refreshStatus(sourceControl, identityFor(firstInstance), { force: true });
      });
      expect(header()).toContain('Operation failed');
      expect(container.textContent).not.toContain('Not connected');
      // The account stays listed, and the header no longer presents it as connected.
      expect(header()).not.toContain('cli-user');
      expect(container.textContent).toContain('cli-user');

      await click('Retry');
      expect(container.textContent).toContain('cli-user');
      expect(buttonLabels()).toContain('Retry');

      hostUnanswered = false;
      await click('Retry');
      expect(header()).toContain('cli-user');
      expect(container.textContent).not.toContain('Operation failed');
      expect(buttonLabels()).not.toContain('Retry');
    });

    test('offers the CLI switch only for a provider whose descriptor names a CLI', async () => {
      cliDisabled = true;
      await mount(gitlab);
      expect(buttonLabels()).toContain('Enable glab');

      await act(async () => { root?.unmount(); });
      useSourceControlAuthStore.getState().resetForRuntimeSwitch();
      await mount({ ...gitlab, auth: { ...gitlab.auth, methods: ['device', 'pat'], cliName: undefined } });
      expect(buttonLabels()).not.toContain('Enable glab');
    });
  });

  test('saves an instance SSH address where the descriptor asks for one', async () => {
    const base = acmeDescriptor();
    const descriptor = acmeDescriptor({
      settings: { fields: [base.settings.fields[0], { id: 'sshUrl', kind: 'instance-url', secret: false }, base.settings.fields[1]] },
    });
    await mount(descriptor);
    await addInstance('https://forge.example.com', 'https://forge.example.com');

    const input = container.querySelector<HTMLInputElement>('input[aria-label="SSH URL"]');
    if (!input) throw new Error('Missing SSH URL input');
    await type(input, 'ssh://git@forge-ssh.example.com:2222');
    await click('Save changes');

    expect(savedSshUrls).toEqual([['https://forge.example.com', 'ssh://git@forge-ssh.example.com:2222']]);
  });

  test('saves other addresses of an added instance and names one the server refuses', async () => {
    savedInstances.add('https://forge.example.com');
    await mount(acmeDescriptor());

    const input = container.querySelector<HTMLInputElement>('input[aria-label="Other addresses"]');
    if (!input) throw new Error('Missing aliases input');
    const save = async () => {
      const button = input.parentElement?.querySelector('button');
      if (!button || button.disabled) throw new Error('Aliases save unavailable');
      await act(async () => { button.click(); });
    };

    takenAlias = 'https://mirror.example.com';
    await type(input, 'git.example.com, mirror.example.com');
    await save();
    expect(container.textContent).toContain('mirror.example.com is already the address of another instance.');
    expect(storedAliases.size).toBe(0);

    await type(input, 'git.example.com');
    await save();
    expect(useSourceControlAuthStore.getState().identities.find((identity) => identity.instance === 'https://forge.example.com'))
      .toEqual({ provider: 'acme', instance: 'https://forge.example.com', instanceAliases: ['https://git.example.com'] });
    expect(input.value).toBe('git.example.com');
    expect(container.textContent).not.toContain('is already the address');
  });

  test('offers no other addresses for a default instance or one no account made known yet', async () => {
    await mount(gitlabLikeDescriptor());
    expect(container.querySelector('input[aria-label="Other addresses"]')).toBeNull();

    await act(async () => { root?.unmount(); });
    useSourceControlAuthStore.getState().resetForRuntimeSwitch();
    await mount(acmeDescriptor());
    await addInstance('https://forge.example.com', 'https://forge.example.com');
    expect(container.querySelector('input[aria-label="Other addresses"]')).toBeNull();

    // An extension may declare several default instances; the second one takes none either.
    await act(async () => { root?.unmount(); });
    useSourceControlAuthStore.getState().resetForRuntimeSwitch();
    const base = acmeDescriptor();
    const second = 'https://forge-b.example.com';
    savedInstances.add(second);
    await mount(acmeDescriptor({
      instances: { ...base.instances, defaultInstance: 'https://forge-a.example.com', defaultInstances: ['https://forge-a.example.com', second] },
    }));
    expect(container.textContent).toContain('forge-b.example.com');
    expect(container.querySelector('input[aria-label="Other addresses"]')).toBeNull();
  });

  test('says the save did not take while the instance list cannot be refreshed', async () => {
    savedInstances.add('https://forge.example.com');
    await mount(acmeDescriptor());
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Other addresses"]');
    if (!input) throw new Error('Missing aliases input');
    discoveryFails = true;
    await type(input, 'git.example.com');
    await act(async () => { input.parentElement?.querySelector('button')?.click(); });
    expect(storedAliases.get('https://forge.example.com')).toEqual(['https://git.example.com']);
    expect(container.textContent).toContain('Operation failed');
  });

  test('asks before clearing a saved instance SSH address, keeping it when declined and clearing it on confirmation', async () => {
    const base = gitlabLikeDescriptor();
    const descriptor: SourceControlProviderDescriptor = {
      ...base,
      settings: { fields: [...base.settings.fields, { id: 'sshUrl', kind: 'instance-url', secret: false }] },
    };
    const instance = 'https://gitlab.com';
    const sshUrl = 'ssh://git@gitlab-ssh.example.com:2222';
    storedSshUrls.set(instance, sshUrl);
    await mount(descriptor);

    const input = container.querySelector<HTMLInputElement>('input[aria-label="SSH URL"]');
    if (!input) throw new Error('Missing SSH URL input');
    expect(input.value).toBe(sshUrl);

    await type(input, '');
    await click('Save changes');
    expect(document.body.textContent).toContain('Clear the SSH URL?');
    expect(savedSshUrls).toEqual([]);

    await clickInDialog('Cancel');
    expect(savedSshUrls).toEqual([]);
    expect(useSourceControlAuthStore.getState().identities).toEqual([{ provider: 'gitlab', instance, instanceSshUrl: sshUrl }]);

    await click('Save changes');
    await clickInDialog('Clear SSH URL');
    expect(savedSshUrls).toEqual([[instance, null]]);
    expect(useSourceControlAuthStore.getState().identities).toEqual([{ provider: 'gitlab', instance }]);
  });
});
