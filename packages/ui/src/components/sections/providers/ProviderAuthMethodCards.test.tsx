import { afterAll, afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { CredentialConnection, SignInMethod } from './providerAuth';

const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator, localStorage: browser.localStorage,
  HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, Event: browser.Event,
  MutationObserver: browser.MutationObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true });
}
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { ProviderAuthMethodCards } = await import('./ProviderAuthMethodCards');
const { ProviderConnectAuth } = await import('./ProviderConnectAuth');
const { toConfigDirectoryKey } = await import('@/stores/config/directories');
const { useConfigStore } = await import('@/stores/useConfigStore');
const { quotaScopeKey, quotaScopeOf, useQuotaStore } = await import('@/stores/useQuotaStore');
const { ProviderAuthMethodsLoading } = await import('./ProviderAuthMethodsLoading');

afterAll(async () => {
  await browser.happyDOM.close();
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

const chatgptSignIn: SignInMethod = { id: 'chatgpt-browser', type: 'oauth', label: 'ChatGPT' };
/** OpenCode Go signs in through the Console's `opencode` integration. */
const consoleSignIn: SignInMethod = { id: 'console', type: 'oauth', label: 'OpenCode Console account' };
const goKey: CredentialConnection = { type: 'credential', id: 'cred_key', label: 'OpenCode Go', method: 'key' };
const consoleAccount: CredentialConnection = { type: 'credential', id: 'cred_console', label: 'Default', method: 'oauth' };
const secondConsoleAccount: CredentialConnection = { ...consoleAccount, id: 'cred_console_second', label: 'Second' };

const { createTestRuntimeAPIs, testThemeContext } = await import('@/contexts/testing/appContexts');
const apis = createTestRuntimeAPIs({ runtime: { platform: 'vscode', isDesktop: false, isVSCode: true } });

const mountProviderAuth = async (content: React.ReactNode) => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await act(async () => root.render(
    <RuntimeAPIContext.Provider value={apis}><ThemeSystemContext.Provider value={testThemeContext}><I18nProvider>
      {content}
    </I18nProvider></ThemeSystemContext.Provider></RuntimeAPIContext.Provider>,
  ));
  return host;
};

const render = async (input: {
  integrationId?: string;
  showApiKey?: boolean;
  signInMethods?: SignInMethod[];
  credentials?: CredentialConnection[];
  activeId?: string | null;
  canAdd?: boolean;
  inUseWithoutCredential?: CredentialConnection['method'] | null;
  renewingId?: string | null;
  renewStates?: Readonly<Record<string, { status: 'renewed' } | { status: 'needs_signin'; methodID?: string } | { status: 'unsupported'; methodID?: string } | { status: 'failed' }>>;
  onRenew?: (account: CredentialConnection) => void;
}) => {
  const host = await mountProviderAuth(
    <ProviderAuthMethodCards
      integrationId={input.integrationId ?? 'opencode-go'}
      showApiKey={input.showApiKey ?? true}
      keyMethod={{ type: 'key' }}
      signInIntegrationId={input.integrationId ?? 'opencode'}
      signInMethods={input.signInMethods ?? [consoleSignIn]}
      credentials={input.credentials ?? []}
      accounts={input.credentials ? {
        activeId: input.activeId ?? null,
        unusedIds: new Set(),
        busyId: null,
        renewingId: input.renewingId ?? null,
        renewStates: input.renewStates,
        canSwitch: false,
        showActive: true,
        onActivate: () => {},
        onRename: () => {},
        onRemove: () => {},
        onRenew: input.onRenew,
      } : undefined}
      canAdd={input.canAdd ?? true}
      inUseWithoutCredential={input.inUseWithoutCredential ?? null}
      directory={null}
      connectKey={async () => {}}
      onKeySaved={() => {}}
      onSignedIn={() => {}}
    />,
  );
  const cards = () => [...host.querySelectorAll('button')].filter((button) => button.querySelector('[aria-live]'));
  const card = (name: string) => {
    const trigger = cards().find((button) => button.textContent?.includes(name));
    if (!trigger) throw new Error(`Missing card: ${name}`);
    return trigger;
  };
  const button = (text: string) => [...host.querySelectorAll('button')].find((node) => node.textContent?.trim() === text);
  return {
    host,
    card,
    cards,
    button,
    keyField: () => host.querySelector('input[type="password"]'),
    click: async (node: HTMLElement | undefined) => {
      if (!node) throw new Error('Missing element');
      await act(async () => node.click());
    },
  };
};

const renderConnectAuth = async (input: {
  providerId?: string;
  connections?: CredentialConnection[];
  connectedProviderIds?: ReadonlySet<string>;
  loading?: boolean;
} = {}) => {
  const openedProviders: string[] = [];
  const host = await mountProviderAuth(
    <ProviderConnectAuth
      providerId={input.providerId ?? 'opencode-go'}
      directory={null}
      integrations={[{
        id: 'opencode',
        name: 'OpenCode Zen',
        methods: [consoleSignIn],
        connections: input.connections ?? [consoleAccount, secondConsoleAccount],
      }]}
      connectedProviderIds={input.connectedProviderIds ?? new Set(['opencode'])}
      loading={input.loading ?? false}
      connectKey={async () => {}}
      onKeySaved={() => {}}
      onSignedIn={() => {}}
      onOpenProvider={(providerId) => openedProviders.push(providerId)}
    />,
  );
  const manageAccounts = [...host.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === 'Manage existing OpenCode accounts',
  );
  return { manageAccounts, openedProviders };
};

test('OpenCode Go opens the Zen accounts page when there is another account to switch to', async () => {
  const { manageAccounts, openedProviders } = await renderConnectAuth();
  if (!manageAccounts) throw new Error('Missing OpenCode account shortcut');
  await act(async () => manageAccounts.click());
  expect(openedProviders).toEqual(['opencode']);
});

for (const { reason, input } of [
  { reason: 'there is no saved account', input: { connections: [] } },
  { reason: 'a single account is saved', input: { connections: [consoleAccount] } },
  { reason: 'only API keys are saved', input: { connections: [goKey, { ...goKey, id: 'cred_key_second' }] } },
  { reason: 'Zen is unavailable', input: { connectedProviderIds: new Set(['opencode-go']) } },
  { reason: 'the form is for OpenCode Zen', input: { providerId: 'opencode' } },
  { reason: 'authentication methods are still loading', input: { loading: true } },
]) {
  test(`the OpenCode account shortcut is hidden when ${reason}`, async () => {
    const { manageAccounts } = await renderConnectAuth(input);
    expect(manageAccounts).toBeUndefined();
  });
}

test('each way to connect is its own card, closed until picked', async () => {
  const view = await render({});

  expect(view.card('API key').textContent).toContain('Not connected');
  expect(view.card('OpenCode Console account').textContent).toContain('Sign in through your browser.');
  expect(view.keyField()).toBeNull();

  await view.click(view.card('API key'));
  expect(view.keyField()).not.toBeNull();
  expect(view.button('Connect')).toBe(undefined);

  await view.click(view.card('OpenCode Console account'));
  expect(view.button('Connect')).not.toBe(undefined);
});

test('a provider with one way to connect starts with that card open', async () => {
  const view = await render({ signInMethods: [] });
  expect(view.keyField()).not.toBeNull();
});

test('each card holds its own accounts and says which kind is in use', async () => {
  const view = await render({ credentials: [goKey, consoleAccount], activeId: 'cred_key' });

  expect(view.card('API key').textContent).toContain('In use');
  expect(view.card('OpenCode Console account').textContent).toContain('Not in use');

  await view.click(view.card('API key'));
  expect(view.host.textContent).toContain('OpenCode Go');
  expect(view.host.textContent).not.toContain('Default');
  // A stored key keeps the empty field behind a button, so it never reads as "replace".
  expect(view.keyField()).toBeNull();
  await view.click(view.button('Add account'));
  expect(view.keyField()).not.toBeNull();

  // Closing the card drops the half-added key, so it reopens on Add account.
  await view.click(view.card('API key'));
  await view.click(view.card('API key'));
  expect(view.keyField()).toBeNull();
});

test('accounts with the same name show the day each was added', async () => {
  // OpenCode's credential ids carry their creation time; two sign-ins to one Console workspace both carry its name.
  const DAY = 86_400_000;
  const noon = Math.floor(Date.now() / DAY) * DAY + DAY / 2;
  const signIn = (addedAt: number): CredentialConnection => ({
    type: 'credential',
    id: `cred_${((BigInt(addedAt) * 0x1000n) & 0xffffffffffffn).toString(16).padStart(12, '0')}pg8JyxEgMM228b`,
    label: 'Default',
    method: 'oauth',
  });
  const added = (addedAt: number) => new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(addedAt);
  const view = await render({ credentials: [goKey, signIn(noon - 43 * DAY), signIn(noon - 23 * DAY)], activeId: null });

  await view.click(view.card('OpenCode Console account'));
  expect(view.host.textContent).toContain(`Signed in · added ${added(noon - 43 * DAY)}`);
  expect(view.host.textContent).toContain(`Signed in · added ${added(noon - 23 * DAY)}`);

  await view.click(view.card('API key'));
  expect(view.host.textContent).not.toContain('API key · added');
});

test('a sign-in card with an account offers another behind Add account', async () => {
  const view = await render({ credentials: [goKey, consoleAccount], activeId: 'cred_key' });

  await view.click(view.card('OpenCode Console account'));
  expect(view.host.textContent).toContain('Default');
  expect(view.button('Connect')).toBe(undefined);
  await view.click(view.button('Add account'));
  expect(view.button('Connect')).not.toBe(undefined);
});

test('a credential OpenCode wants signed in again says so on its card', async () => {
  const expired: CredentialConnection = {
    ...consoleAccount,
    status: { status: 'needs_auth', message: 'Session expired' },
  };
  const view = await render({ credentials: [goKey, expired], activeId: 'cred_key' });
  expect(view.card('OpenCode Console account').textContent).toContain('Sign in again');
});

test('several sign-in methods share one card, since an account does not record which one made it', async () => {
  const view = await render({
    signInMethods: [
      { id: 'chatgpt', type: 'oauth', label: 'Sign in with ChatGPT' },
      { id: 'codex-browser', type: 'oauth', label: 'Codex browser (legacy)' },
    ],
  });
  expect(view.cards().length).toBe(2);

  await view.click(view.card('Sign in with ChatGPT'));
  expect(view.host.textContent).toContain('Codex browser (legacy)');
  expect([...view.host.querySelectorAll('button')].filter((node) => node.textContent?.trim() === 'Connect').length).toBe(2);
});

test('enterprise mode keeps stored accounts and offers nothing new', async () => {
  const view = await render({ credentials: [goKey], activeId: 'cred_key', canAdd: false });

  expect(view.cards().length).toBe(1);
  expect(view.host.textContent).toContain('OpenCode Go');
  expect(view.button('Add account')).toBe(undefined);
  expect(view.keyField()).toBeNull();
});

test('a key OpenCode reads from the environment marks the key card in use', async () => {
  const view = await render({ credentials: [], inUseWithoutCredential: 'key' });
  expect(view.card('API key').textContent).toContain('In use');
  expect(view.card('OpenCode Console account').textContent).toContain('Not connected');
});

test('machine credentials without a card of their kind mark the key card', async () => {
  const view = await render({ signInMethods: [], credentials: [], inUseWithoutCredential: 'external' });
  expect(view.cards().length).toBe(1);
  expect(view.card('API key').textContent).toContain('In use');
});

test('while sign-in methods load, the section holds the place of an open API key card out of reach', async () => {
  const { host: loaded } = await render({ signInMethods: [] });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<I18nProvider><ProviderAuthMethodsLoading integrationId="opencode-go" canAdd /></I18nProvider>));
  cleanups.push(() => { act(() => root.unmount()); host.remove(); });
  const reserved = host.querySelector('[data-reserved-space]');
  expect(reserved?.hasAttribute('inert')).toBe(true);
  expect(reserved?.querySelectorAll('input').length).toBe(1);
  expect(loaded.querySelectorAll('input').length).toBe(1);
  expect(reserved?.querySelectorAll('*').length).toBe(loaded.querySelectorAll('*').length);
});

test('an OAuth account offers Check / renew, shows renewal results, and swaps to in-place Sign in again when renewal fails or is unsupported', async () => {
  const renewedIds: string[] = [];
  const chatgpt = { integrationId: 'openai', signInMethods: [chatgptSignIn] };
  const view = await render({
    ...chatgpt,
    credentials: [goKey, consoleAccount],
    activeId: 'cred_console',
    onRenew: (account) => { renewedIds.push(account.id); },
  });

  await view.click(view.card('ChatGPT'));
  await view.click(view.button('Check / renew'));
  expect(renewedIds).toEqual(['cred_console']);

  const renewedView = await render({
    ...chatgpt,
    credentials: [goKey, consoleAccount],
    activeId: 'cred_console',
    renewStates: { cred_console: { status: 'renewed' } },
    onRenew: () => {},
  });
  await renewedView.click(renewedView.card('ChatGPT'));
  expect(renewedView.host.textContent).toContain('Sign-in renewed.');
  expect(renewedView.button('Check / renew')).not.toBe(undefined);

  const expiredView = await render({
    ...chatgpt,
    credentials: [goKey, consoleAccount],
    activeId: 'cred_console',
    renewStates: { cred_console: { status: 'needs_signin', methodID: 'chatgpt-browser' } },
    onRenew: () => {},
  });
  await expiredView.click(expiredView.card('ChatGPT'));
  expect(expiredView.host.textContent).toContain('Sign-in expired. Sign in again.');
  expect(expiredView.button('Check / renew')).toBe(undefined);
  expect(expiredView.button('Sign in again')).not.toBe(undefined);

  const unsupportedView = await render({
    ...chatgpt,
    credentials: [goKey, consoleAccount],
    activeId: 'cred_console',
    renewStates: { cred_console: { status: 'unsupported', methodID: 'chatgpt-browser' } },
    onRenew: () => {},
  });
  await unsupportedView.click(unsupportedView.card('ChatGPT'));
  expect(unsupportedView.host.textContent).toContain('This sign-in can\'t be renewed here.');
  expect(unsupportedView.button('Sign in again')).not.toBe(undefined);

  const failedView = await render({
    ...chatgpt,
    credentials: [goKey, consoleAccount],
    activeId: 'cred_console',
    renewStates: { cred_console: { status: 'failed' } },
    onRenew: () => {},
  });
  await failedView.click(failedView.card('ChatGPT'));
  expect(failedView.host.textContent).toContain('Couldn\'t check sign-in. Try again.');
  expect(failedView.button('Check / renew')).not.toBe(undefined);

  const enterpriseView = await render({
    ...chatgpt,
    credentials: [consoleAccount],
    activeId: 'cred_console',
    canAdd: false,
    onRenew: () => {},
  });
  expect(enterpriseView.button('Check / renew')).toBe(undefined);

  // Live needs_auth status overrides a stale local "renewed" state.
  const staleRenewedView = await render({
    ...chatgpt,
    credentials: [{ ...consoleAccount, status: { status: 'needs_auth', message: 'Session expired' } }],
    activeId: 'cred_console',
    renewStates: { cred_console: { status: 'renewed' } },
    onRenew: () => {},
  });
  await staleRenewedView.click(staleRenewedView.card('ChatGPT'));
  expect(staleRenewedView.host.textContent).toContain('Session expired');
  expect(staleRenewedView.host.textContent).not.toContain('Sign-in renewed.');
});

test('a sign-in OpenCode renews itself offers no Check / renew, and Sign in again only once it was refused', async () => {
  const healthy = await render({ credentials: [goKey, consoleAccount], activeId: 'cred_console', onRenew: () => {} });
  await healthy.click(healthy.card('OpenCode Console account'));
  expect(healthy.button('Check / renew')).toBe(undefined);
  expect(healthy.button('Sign in again')).toBe(undefined);

  const refused = await render({
    credentials: [goKey, { ...consoleAccount, status: { status: 'needs_auth', message: 'Session expired' } }],
    activeId: 'cred_console',
    onRenew: () => {},
  });
  await refused.click(refused.card('OpenCode Console account'));
  expect(refused.button('Check / renew')).toBe(undefined);
  expect(refused.button('Sign in again')).not.toBe(undefined);
});

test('only a refused Claude Code login in the home Claude Agent uses marks its row signed out', async () => {
  const signedOut = 'Not signed in to Claude Code';
  const previousQuota = useQuotaStore.getState().scopes;
  const { settingsOnlyProviders } = useConfigStore.getState();
  const open = async (loginExpired: 'claude-code' | 'opencode', configDir?: string) => {
    const settings = configDir === undefined ? {} : { settings: { configDir } };
    await act(async () => {
      useQuotaStore.setState((state) => ({ scopes: { ...state.scopes, [quotaScopeKey(null)]: { ...quotaScopeOf(state), results: [{
        providerId: 'claude', providerName: 'Claude', ok: false, configured: true, usage: null, fetchedAt: 1, loginExpired,
      }] } } }));
      useConfigStore.setState({ settingsOnlyProviders: { [toConfigDirectoryKey(null)]: [{ id: 'claude-agent', name: 'Claude Agent', activation: 'enabled', package: 'claude-agent', models: [], ...settings }] } });
    });
    const view = await render({
      integrationId: 'claude-agent', showApiKey: false,
      signInMethods: [{ id: 'claude-login', type: 'external', label: 'Claude Code login (claude auth login)' }],
      credentials: [{ type: 'credential', id: 'cred_claude', label: 'Claude Agent', method: 'external' }],
    });
    expect(view.host.textContent).toContain('claude auth login');
    return view.host.textContent;
  };
  try {
    expect(await open('claude-code')).toContain(signedOut);
    expect(await open('opencode')).not.toContain(signedOut);
    expect(await open('claude-code', '/work/claude-home')).not.toContain(signedOut);
  } finally {
    await act(async () => {
      useQuotaStore.setState({ scopes: previousQuota });
      useConfigStore.setState({ settingsOnlyProviders });
    });
  }
});
