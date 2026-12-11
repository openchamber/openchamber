import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import type { RuntimeAPIs, TrackerAPI, TrackerAuthStatus, TrackerDescriptor } from '@/lib/api/types';
import { acmeTrackerDescriptor, linearLikeTrackerDescriptor } from '@/lib/trackers/descriptor.fixture';
import type { TrackerSettingsExtension } from './TrackerSettings';
import type { InstalledGuest } from '@/lib/guests/types';
import { useTrackerAuthStore } from '@/stores/useTrackerAuthStore';

const unexpected = (): never => { throw new Error('Unexpected runtime API access'); };

const connectedStatus: TrackerAuthStatus = {
  connected: true,
  account: { id: 'org-a', name: 'Acme Org', instance: 'https://acme.atlassian.net', user: { name: 'Ada', avatarUrl: null }, current: true },
  accounts: [
    { id: 'org-a', name: 'Acme Org', instance: 'https://acme.atlassian.net', user: { name: 'Ada', avatarUrl: null }, current: true },
    { id: 'org-b', name: 'Beta Org', instance: 'https://beta.atlassian.net', user: { name: 'Ada B', avatarUrl: null }, current: false },
  ],
};

describe('TrackerSettings', () => {
  let dom: Window;
  let root: Root | undefined;
  let container: HTMLElement;
  const globals = new Map<string, PropertyDescriptor | undefined>();
  const calls: string[] = [];
  let status: TrackerAuthStatus = { connected: false };
  let statusFailures = 0;
  let connectFailure: { ok: false; code: 'TOKEN_REFUSED'; message: string | null } | null = null;
  let pollTick: (() => void) | null = null;

  const trackers: TrackerAPI = {
    providers: unexpected,
    authStatus: async (provider) => {
      calls.push(`status:${provider}`);
      if (statusFailures > 0) {
        statusFailures -= 1;
        throw new Error('offline');
      }
      return status;
    },
    authStart: async (provider, origin, options) => {
      calls.push(`start:${provider}:${origin}${options?.accountId ? `@${options.accountId}` : ''}`);
      return { authorizationUrl: 'https://tracker.example/authorize', expiresIn: 600, attempt: 'attempt-1' };
    },
    authCancel: async (provider, attempt) => { calls.push(`cancel:${provider}:${attempt}`); },
    authDisconnect: async (provider) => { calls.push(`disconnect:${provider}`); status = { connected: false }; return { removed: true }; },
    authActivate: async (provider, accountId) => { calls.push(`activate:${provider}:${accountId}`); return status; },
    mappingGet: async (provider) => {
      calls.push(`mapping:${provider}`);
      return { connected: true, defaultProjectPath: null, containers: [{ id: 'team-1', key: 'ENG', name: 'Engineering', projectPath: null }] };
    },
    preferencesGet: async (provider) => { calls.push(`preferences:${provider}`); return { sessionComments: false }; },
    authConnectToken: async (provider, input) => {
      calls.push(`token:${provider}:${input.instance ?? ''}:${input.token}:${input.username ?? ''}${input.accountId ? `@${input.accountId}` : ''}`);
      if (connectFailure) return connectFailure;
      status = connectedStatus;
      return { ok: true };
    },
    authSaveOAuthClient: async (provider, input) => {
      calls.push(`client:${provider}:${input.instance ?? ''}:${input.clientId}:${input.clientSecret ?? ''}`);
      return { ok: true };
    },
    list: unexpected, refreshListReads: unexpected, refreshItemReads: unexpected, get: unexpected, states: unexpected, savedFilters: unexpected, updateState: unexpected,
    commentCreate: unexpected, mappingSet: unexpected, sessionStatusPost: unexpected, preferencesSet: unexpected,
  };
  const apis: RuntimeAPIs = {
    runtime: { platform: 'web', isVSCode: false, isDesktop: false }, trackers,
    get sourceControl() { return unexpected(); },
    get git() { return unexpected(); }, get terminal() { return unexpected(); },
    get files() { return unexpected(); },
    // `useDirectoryStore` writes the home directory once on import, debounced;
    // that write can land during any test, so settings saves are accepted.
    settings: { load: unexpected, save: async () => ({}) },
    get permissions() { return unexpected(); }, get notifications() { return unexpected(); },
  };

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    const values = {
      window: dom, document: dom.document, navigator: dom.navigator,
      localStorage: dom.localStorage, sessionStorage: dom.sessionStorage,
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
    // The browser sign-in is watched on an interval; the test runs each tick by hand.
    pollTick = null;
    Object.defineProperty(window, 'setInterval', {
      configurable: true,
      value: (callback: () => void, delay: number) => {
        if (delay === 1_500) pollTick = callback;
        return delay;
      },
    });
    Object.defineProperty(window, 'clearInterval', {
      configurable: true,
      value: (id: number) => { if (id === 1_500) pollTick = null; },
    });
    Object.defineProperty(window, 'open', { configurable: true, value: () => null });
    calls.length = 0;
    status = { connected: false };
    statusFailures = 0;
    connectFailure = null;
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    registerRuntimeAPIs(apis);
    container = document.createElement('div');
    document.body.append(container);
  });

  afterEach(async () => {
    if (root) await act(async () => { root?.unmount(); });
    root = undefined;
    registerRuntimeAPIs(null);
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    await dom.happyDOM.close();
    for (const [key, descriptor] of globals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    globals.clear();
  });

  const mount = async (descriptor: TrackerDescriptor, extension?: TrackerSettingsExtension) => {
    const { createRoot } = await import('react-dom/client');
    const { TrackerSettings } = await import('./TrackerSettings');
    const { I18nProvider } = await import('@/lib/i18n');
    const { TooltipProvider } = await import('@/components/ui/tooltip');
    const mounted = createRoot(container);
    root = mounted;
    await act(async () => {
      mounted.render(<I18nProvider><TooltipProvider><TrackerSettings descriptor={descriptor} extension={extension} /></TooltipProvider></I18nProvider>);
    });
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-expanded]');
    if (!trigger) throw new Error('Missing tracker card trigger');
    await act(async () => { trigger.click(); });
  };

  const buttonLabels = () => [...container.querySelectorAll('button')].map((entry) => entry.textContent?.trim());

  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === label);
    if (!button || button.disabled) throw new Error(`Button unavailable: ${label}`);
    await act(async () => { button.click(); });
  };

  test('connects through the browser and stops waiting once the account appears', async () => {
    await mount(linearLikeTrackerDescriptor());
    expect(calls).toEqual(['status:linear']);
    expect(container.textContent).toContain('Linear');

    await click('Connect');
    expect(calls).toContain('start:linear:web');
    expect(container.textContent).toContain('Waiting');
    expect(pollTick).not.toBeNull();

    status = connectedStatus;
    await act(async () => { pollTick?.(); });
    expect(pollTick).toBeNull();
    expect(container.textContent).toContain('Acme Org');
    expect(buttonLabels()).toContain('Disconnect');
  });

  test('keeps waiting for the browser sign-in when the opening status read failed', async () => {
    statusFailures = 1;
    await mount(linearLikeTrackerDescriptor());
    await click('Connect');
    expect(pollTick).not.toBeNull();

    // The first poll is the first answer: the tracker is checked now, and still not connected.
    await act(async () => { pollTick?.(); });
    expect(pollTick).not.toBeNull();

    status = connectedStatus;
    await act(async () => { pollTick?.(); });
    expect(pollTick).toBeNull();
    expect(container.textContent).toContain('Acme Org');
  });

  test('switches to another account and offers another sign-in where the tracker keeps several', async () => {
    status = connectedStatus;
    await mount(linearLikeTrackerDescriptor());
    expect(container.textContent).toContain('Beta Org');
    expect(buttonLabels()).toContain('Add workspace');

    await click('Switch to');
    expect(calls).toContain('activate:linear:org-b');
  });

  test('adds an account on a second server, prefilled with the active one, and names each account\'s server', async () => {
    status = { ...connectedStatus, connect: { ...connect, instance: 'https://acme.atlassian.net' } };
    await mount(youtrack({ authMethods: ['token'] }), extensionOf({ ...tokenAndOauth, authMethods: ['token'], oauth: undefined }));
    expect(container.textContent).toContain('On https://acme.atlassian.net');
    expect(container.textContent).toContain('On https://beta.atlassian.net');

    await click('Add account');
    const address = inputs().find((input) => input.placeholder === 'https://youtrack.example.com');
    if (!address) throw new Error('Missing server address field');
    expect(address.value).toBe('https://acme.atlassian.net');
    await type(address, 'https://second.atlassian.net');
    const tokenField = inputs().find((input) => input.type === 'password');
    if (!tokenField) throw new Error('Missing token field');
    await type(tokenField, 'secret-2');
    await click('Connect');
    expect(calls).toContain('token:ext-youtrack:https://second.atlassian.net:secret-2:');
  });

  test('shows neither other accounts nor a second sign-in for a tracker with one account', async () => {
    status = connectedStatus;
    const linear = linearLikeTrackerDescriptor();
    await mount(linearLikeTrackerDescriptor({ capabilities: { ...linear.capabilities, multipleAccounts: false } }));
    expect(container.textContent).not.toContain('Beta Org');
    expect(buttonLabels()).not.toContain('Add workspace');
    expect(buttonLabels()).not.toContain('Switch to');
  });

  test('reads project mapping and session comments only where the capabilities offer them', async () => {
    status = connectedStatus;
    await mount(linearLikeTrackerDescriptor());
    expect(calls).toContain('mapping:linear');
    expect(calls).toContain('preferences:linear');
    expect(container.querySelector('[data-settings-item="integrations.linear.mapping"]')).not.toBeNull();
    expect(container.querySelector('[data-settings-item="integrations.linear.session-comments"]')).not.toBeNull();

    await act(async () => { root?.unmount(); });
    calls.length = 0;
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    const linear = linearLikeTrackerDescriptor();
    await mount(linearLikeTrackerDescriptor({
      capabilities: { ...linear.capabilities, projectMapping: false, sessionComments: false },
    }));
    expect(calls).toEqual(['status:linear']);
  });

  test('disconnects the tracker it shows', async () => {
    status = connectedStatus;
    await mount(linearLikeTrackerDescriptor());
    await click('Disconnect');
    expect(calls).toContain('disconnect:linear');
    expect(buttonLabels()).toContain('Connect');
  });

  test('names a tracker without its own words by its served name and asks for an update when it cannot sign in here', async () => {
    await mount(acmeTrackerDescriptor());
    expect(calls).toEqual(['status:acme-tickets']);
    expect(container.textContent).toContain('Acme Tickets');
    expect(container.querySelector('[data-settings-item="integrations.acme-tickets"]')).not.toBeNull();
    expect(buttonLabels()).not.toContain('Connect');
    expect(container.textContent).toContain('Update OpenChamber');
  });

  const type = async (input: HTMLInputElement, value: string) => {
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const inputs = () => [...container.querySelectorAll<HTMLInputElement>('input')];

  const youtrackGuest: InstalledGuest = { id: 'youtrack', name: 'YouTrack Bridge', icon: 'bug', version: '1.0.0', capabilities: { requested: ['service'], granted: ['service'] } };
  const youtrack = (overrides: Partial<TrackerDescriptor> = {}): TrackerDescriptor => acmeTrackerDescriptor({
    id: 'ext-youtrack', name: 'YouTrack', authMethods: ['oauth', 'token'],
    capabilities: { ...acmeTrackerDescriptor().capabilities, multipleAccounts: true, projectMapping: true },
    ...overrides,
  });
  const extensionOf = (tracker: TrackerSettingsExtension['tracker']): TrackerSettingsExtension => ({ guest: youtrackGuest, tracker });
  const tokenAndOauth: TrackerSettingsExtension['tracker'] = {
    label: 'YouTrack', instances: { kind: 'user', label: 'Server address', placeholder: 'https://youtrack.example.com' },
    authMethods: ['oauth', 'token'], token: { scheme: 'bearer', username: false, scopes: ['YouTrack'], createPath: '/tokens' }, oauth: { scopes: ['YouTrack'] },
  };
  const connect = { instance: null, instances: { kind: 'user' as const, label: 'Server address', placeholder: 'https://youtrack.example.com' }, hasClient: false, redirectUri: 'http://localhost/api/tracker/ext-youtrack/oauth/callback' };

  test('an extension tracker asks for the server, offers the token and the client forms, and connects with a token', async () => {
    status = { connected: false, connect };
    await mount(youtrack(), extensionOf(tokenAndOauth));
    expect(container.textContent).toContain('YouTrack Bridge');
    expect(container.textContent).toContain('Server address');
    // One way in at a time: the browser sign-in first, with the client fields and the redirect URL.
    for (const label of ['Browser sign-in', 'API token', 'Connect']) expect(buttonLabels()).toContain(label);
    expect(container.textContent).toContain('Client ID');
    expect(container.textContent).not.toContain('The token needs:');
    expect(inputs().some((input) => input.readOnly && input.value === 'http://localhost/api/tracker/ext-youtrack/oauth/callback')).toBe(true);
    expect(container.textContent).not.toContain('Update OpenChamber');

    await click('API token');
    expect(container.textContent).not.toContain('Client ID');
    expect(container.textContent).toContain('The token needs:');
    // The token needs the server first.
    await click('Connect');
    expect(calls.some((call) => call.startsWith('token:'))).toBe(false);
    const address = inputs().find((input) => input.placeholder === 'https://youtrack.example.com');
    if (!address) throw new Error('Missing server address field');
    await type(address, 'https://yt.example.com');
    // The token link is made on the typed server.
    expect(buttonLabels()).toContain('Create token');
    const tokenField = inputs().filter((entry) => entry.type === 'password').at(-1);
    if (!tokenField) throw new Error('Missing token field');
    await type(tokenField, 'secret-1');
    await click('Connect');
    expect(calls).toContain('token:ext-youtrack:https://yt.example.com:secret-1:');
    expect(container.textContent).toContain('Acme Org');
    expect(buttonLabels()).toContain('Disconnect');
    // Another account's form opens only on request.
    expect(inputs().some((input) => input.type === 'password')).toBe(false);
    await click('Add account');
    expect(inputs().some((input) => input.type === 'password')).toBe(true);
    await click('Cancel');
    expect(inputs().some((input) => input.type === 'password')).toBe(false);
  });

  test('a refused token is said in the tracker\'s name, and a written-off account asks to connect again', async () => {
    status = { connected: false, connect: { ...connect, instance: 'https://yt.example.com' } };
    connectFailure = { ok: false, code: 'TOKEN_REFUSED', message: null };
    await mount(youtrack({ authMethods: ['token'] }), extensionOf({ ...tokenAndOauth, authMethods: ['token'], oauth: undefined }));
    // The server is known: no address field, and the one button is Connect.
    expect(inputs().some((input) => input.placeholder === 'https://youtrack.example.com')).toBe(false);
    expect(buttonLabels()).toContain('Connect');
    const tokenField = inputs().find((input) => input.type === 'password');
    if (!tokenField) throw new Error('Missing token field');
    await type(tokenField, 'bad');
    await click('Connect');
    expect(calls).toContain('token:ext-youtrack::bad:');
    expect(buttonLabels()).toContain('Connect');

    await act(async () => { root?.unmount(); });
    root = undefined;
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    // The server reports a written-off account as disconnected with the account listed.
    status = {
      connected: false,
      accounts: [{ id: 'u-1', name: 'Mona', user: { name: 'Mona', avatarUrl: null }, current: false, status: 'invalid', invalidReason: 'unauthorized', method: 'token' }],
      connect: { ...connect, instance: 'https://yt.example.com' },
    };
    await mount(youtrack({ authMethods: ['token'] }), extensionOf({ ...tokenAndOauth, authMethods: ['token'], oauth: undefined }));
    expect(container.textContent).toContain('Account needs attention');
    expect(container.textContent).toContain('Mona');
    expect(container.textContent).toContain('YouTrack refused');
    expect(container.textContent).toContain('On https://yt.example.com');
    // Removing it frees the server for a new token; the token form stays beside it.
    expect(buttonLabels()).toContain('Disconnect');
    expect(buttonLabels()).toContain('Connect');
  });

  test('shows the reason a provider gives for an account that needs attention', async () => {
    const accounts = [
      { id: 'org-a', name: 'Acme Org', user: { name: 'Ada', avatarUrl: null }, current: true, status: 'valid' as const, health: { state: 'needs-attention' as const, reason: 'The API token was revoked', checkedAt: 1 } },
      { id: 'org-b', name: 'Beta Org', user: { name: 'Ada B', avatarUrl: null }, current: false },
    ];
    status = { connected: true, account: accounts[0], accounts };
    await mount(linearLikeTrackerDescriptor({ capabilities: { ...linearLikeTrackerDescriptor().capabilities, multipleAccounts: true } }));
    expect(container.textContent).toContain('Account needs attention');
    expect(container.textContent).toContain('The API token was revoked');
    // The other account keeps its ordinary row; the report belongs to one account.
    expect(container.textContent).toContain('Beta Org');
    // The warning is display only: the account stays usable and can sign in again.
    expect(buttonLabels()).toContain('Reconnect');
    await click('Reconnect');
    expect(calls).toContain('start:linear:web');
    expect(pollTick).not.toBeNull();
  });

  test('reconnects a warned account that is not the current one', async () => {
    const accounts = [
      { id: 'org-a', name: 'Acme Org', user: { name: 'Ada', avatarUrl: null }, current: true },
      { id: 'org-b', name: 'Beta Org', user: { name: 'Ada B', avatarUrl: null }, current: false, health: { state: 'needs-attention' as const, reason: 'The API token was revoked', checkedAt: 1 } },
    ];
    status = { connected: true, account: accounts[0], accounts };
    await mount(linearLikeTrackerDescriptor({ capabilities: { ...linearLikeTrackerDescriptor().capabilities, multipleAccounts: true } }));
    expect(container.textContent).toContain('The API token was revoked');
    expect(buttonLabels()).toContain('Reconnect');
    await click('Reconnect');
    expect(calls.some((call) => call.startsWith('activate:'))).toBe(false);
    expect(calls).toContain('start:linear:web');
  });

  test('reconnect opens the warned account\'s token form without activating it', async () => {
    const health = { state: 'needs-attention' as const, reason: 'The API token was revoked', checkedAt: 1 };
    const account = { id: 'u-1', login: 'mona', name: 'Mona', user: { name: 'Mona', avatarUrl: null }, current: true, method: 'token' as const, health };
    status = {
      connected: true,
      account,
      accounts: [account],
      connect: { ...connect, instance: 'https://yt.example.com' },
    };
    await mount(
      youtrack({ authMethods: ['token'], capabilities: { ...acmeTrackerDescriptor().capabilities, multipleAccounts: false } }),
      extensionOf({ ...tokenAndOauth, authMethods: ['token'], oauth: undefined, token: { scheme: 'basic', username: true, scopes: ['YouTrack'], createPath: '/tokens' } }),
    );
    expect(container.textContent).toContain('The API token was revoked');
    await click('Reconnect');
    expect(calls.some((call) => call.startsWith('activate:'))).toBe(false);
    // The single account's form opens even though it is not a new account.
    expect(inputs().some((input) => input.type === 'password')).toBe(true);
    expect(container.textContent).toContain('The API token was revoked');

    const tokenField = inputs().find((input) => input.type === 'password');
    if (!tokenField) throw new Error('Missing token field');
    await type(tokenField, 'fresh');
    await click('Connect');
    // The token is sent as a reconnect of that account, so the server refuses anyone else.
    expect(calls).toContain('token:ext-youtrack::fresh:mona@u-1');
    expect(calls.some((call) => call.startsWith('activate:'))).toBe(false);
  });

  test('reconnect for another account keeps it and its warning when cancelled or refused', async () => {
    const accounts = [
      { id: 'org-a', name: 'Acme Org', user: { name: 'Ada', avatarUrl: null }, current: true },
      { id: 'org-b', login: 'ada-b', name: 'Beta Org', user: { name: 'Ada B', avatarUrl: null }, current: false, method: 'token' as const, health: { state: 'needs-attention' as const, reason: 'The API token was revoked', checkedAt: 1 } },
    ];
    status = { connected: true, account: accounts[0], accounts, connect: { ...connect, instance: 'https://yt.example.com' } };
    await mount(
      youtrack({ authMethods: ['token'] }),
      extensionOf({ ...tokenAndOauth, authMethods: ['token'], oauth: undefined, token: { scheme: 'bearer', username: false, scopes: ['YouTrack'], createPath: '/tokens' } }),
    );
    await click('Reconnect');
    expect(calls.some((call) => call.startsWith('activate:'))).toBe(false);
    expect(inputs().some((input) => input.type === 'password')).toBe(true);
    await click('Cancel');
    expect(inputs().some((input) => input.type === 'password')).toBe(false);
    expect(container.textContent).toContain('The API token was revoked');

    connectFailure = { ok: false, code: 'TOKEN_REFUSED', message: null };
    await click('Reconnect');
    const tokenField = inputs().find((input) => input.type === 'password');
    if (!tokenField) throw new Error('Missing token field');
    await type(tokenField, 'bad');
    await click('Connect');
    expect(calls).toContain('token:ext-youtrack::bad:@org-b');
    expect(calls.some((call) => call.startsWith('activate:'))).toBe(false);
    expect(container.textContent).toContain('The API token was revoked');
    expect(container.textContent).toContain('Acme Org');
  });

  test('the browser sign-in saves the client the user typed before it starts', async () => {
    status = { connected: false, connect: { ...connect, instance: 'https://yt.example.com' } };
    await mount(youtrack({ authMethods: ['oauth'] }), extensionOf({ ...tokenAndOauth, authMethods: ['oauth'], token: undefined }));
    expect(buttonLabels()).toContain('Connect');
    expect(buttonLabels()).not.toContain('API token');
    await click('Connect');
    // Without a client nothing starts.
    expect(calls.some((call) => call.startsWith('start:'))).toBe(false);
    const [clientIdField, clientSecretField] = inputs();
    await type(clientIdField, 'client-1');
    await type(clientSecretField, 'shh');
    await click('Connect');
    expect(calls).toContain('client:ext-youtrack::client-1:shh');
    expect(calls).toContain('start:ext-youtrack:web');
    expect(container.textContent).toContain('Waiting');
  });

  test('a mistyped browser-sign-in site can be corrected and its client re-saved before any account exists', async () => {
    status = { connected: false, connect: { ...connect, instance: 'https://typo.example.com', hasClient: true, clients: ['https://typo.example.com'] } };
    await mount(youtrack({ authMethods: ['oauth'] }), extensionOf({ ...tokenAndOauth, authMethods: ['oauth'], token: undefined }));
    // The saved client pins a site, but no account exists, so the address stays editable.
    const address = inputs().find((input) => input.placeholder === 'https://youtrack.example.com');
    if (!address) throw new Error('Missing server address field');
    expect(container.textContent).not.toContain('Client ID');
    await type(address, 'https://yt.example.com');
    // A client saved for another site is not used for this one: the user re-saves it here.
    expect(container.textContent).toContain('Client ID');
    const [clientIdField, clientSecretField] = inputs().filter((input) => (input.type === 'text' || input.type === 'password')
      && !input.readOnly && !input.hidden && !input.getAttribute('aria-hidden')
      && input.placeholder !== 'https://youtrack.example.com');
    if (!clientIdField || !clientSecretField) throw new Error('Missing client fields');
    await type(clientIdField, 'client-1');
    await type(clientSecretField, 'shh');
    await click('Connect');
    expect(calls).toContain('client:ext-youtrack:https://yt.example.com:client-1:shh');
    expect(calls).toContain('start:ext-youtrack:web');
  });

  test('another account\'s browser sign-in stops waiting on Cancel', async () => {
    status = { ...connectedStatus, connect: { ...connect, instance: 'https://yt.example.com' } };
    await mount(youtrack({ authMethods: ['oauth'] }), extensionOf({ ...tokenAndOauth, authMethods: ['oauth'], token: undefined }));
    await click('Add account');
    // The mapping selects carry hidden inputs; the server and client fields are the visible text ones.
    const clientIdField = inputs().filter((input) => input.type === 'text' && !input.readOnly && !input.hidden && !input.getAttribute('aria-hidden')).at(-1);
    if (!clientIdField) throw new Error('Missing client id field');
    await type(clientIdField, 'client-1');
    await click('Connect');
    expect(calls).toContain('start:ext-youtrack:web');
    expect(container.textContent).toContain('Waiting');
    await click('Cancel');
    expect(container.textContent).not.toContain('Waiting');
    expect(buttonLabels()).toContain('Add account');
    expect(pollTick).toBeNull();
    // Cancel withdraws the sign-in on the server too, so a late callback connects nothing.
    expect(calls).toContain('cancel:ext-youtrack:attempt-1');
  });

  test('a browser reconnect of another account names it, and its new sign-in ends the wait', async () => {
    const health = { state: 'needs-attention' as const, reason: 'The API token was revoked', checkedAt: 1 };
    const accounts = [
      { id: 'org-a', name: 'Acme Org', user: { name: 'Ada', avatarUrl: null }, current: true, authorizedAt: 1 },
      { id: 'org-b', name: 'Beta Org', user: { name: 'Ada B', avatarUrl: null }, current: false, authorizedAt: 1, method: 'oauth' as const, health },
    ];
    status = { connected: true, account: accounts[0], accounts, connect: { ...connect, instance: 'https://yt.example.com', hasClient: true } };
    await mount(youtrack({ authMethods: ['oauth'] }), extensionOf({ ...tokenAndOauth, authMethods: ['oauth'], token: undefined }));
    await click('Reconnect');
    await click('Connect');
    expect(calls).toContain('start:ext-youtrack:web@org-b');
    expect(container.textContent).toContain('Waiting');

    // The current account stays; only the reconnected account's sign-in time moves.
    const renewed = { id: 'org-b', name: 'Beta Org', user: { name: 'Ada B', avatarUrl: null }, current: false, authorizedAt: 2, method: 'oauth' as const };
    status = { connected: true, account: accounts[0], accounts: [accounts[0], renewed], connect: { ...connect, instance: 'https://yt.example.com', hasClient: true } };
    await act(async () => { pollTick?.(); });
    expect(pollTick).toBeNull();
    expect(container.textContent).not.toContain('The API token was revoked');
    expect(calls.some((call) => call.startsWith('activate:') || call.startsWith('cancel:'))).toBe(false);
  });

  test('a tracker the extension signs in shows its hint while signed out, and its account without Disconnect', async () => {
    const hint = 'Connect your account in the YouTrack panel';
    const serviceOnly = extensionOf({ ...tokenAndOauth, authMethods: [], token: undefined, oauth: undefined, login: { hint } });
    status = { connected: false, connect: { ...connect, instance: 'https://yt.example.com' } };
    await mount(youtrack({ authMethods: [] }), serviceOnly);
    expect(container.textContent).toContain(hint);
    expect(container.textContent).not.toContain('Update OpenChamber');
    expect(buttonLabels()).not.toContain('Connect');
    expect(buttonLabels()).not.toContain('Disconnect');

    await act(async () => { root?.unmount(); });
    root = undefined;
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    // A status the service could not answer is no sign-out: the card says what failed instead of the hint.
    statusFailures = 1;
    await mount(youtrack({ authMethods: [] }), serviceOnly);
    expect(container.textContent).toContain('offline');
    expect(container.textContent).not.toContain(hint);
    expect(container.textContent).not.toContain('Update OpenChamber');

    await act(async () => { root?.unmount(); });
    root = undefined;
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    await mount(youtrack({ authMethods: [] }), serviceOnly);
    expect(container.textContent).toContain(hint);
    // Signing in happens in the extension, so the card asks again each time it opens.
    await act(async () => { root?.unmount(); });
    root = undefined;
    const signedIn = { id: 'u-9', name: 'Mona', user: { name: 'Mona', avatarUrl: null }, current: true, status: 'valid' as const, method: 'service' as const };
    status = { connected: true, account: signedIn, accounts: [signedIn], connect: { ...connect, instance: 'https://yt.example.com' } };
    await mount(youtrack({ authMethods: [] }), serviceOnly);
    expect(container.textContent).toContain('Mona');
    expect(container.textContent).not.toContain(hint);
    expect(buttonLabels()).not.toContain('Disconnect');
    expect(calls).toContain('mapping:ext-youtrack');

    await act(async () => { root?.unmount(); });
    root = undefined;
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    // A written-off token account beside the extension's sign-in is still removed here.
    const writtenOff = { id: 'u-1', name: 'Old token', user: { name: 'Old token', avatarUrl: null }, current: false, status: 'invalid' as const, method: 'token' as const };
    status = { connected: true, account: signedIn, accounts: [writtenOff, signedIn], connect: { ...connect, instance: 'https://yt.example.com' } };
    const tokenAndLogin = extensionOf({ ...tokenAndOauth, authMethods: ['token'], oauth: undefined, login: { hint } });
    await mount(youtrack({ authMethods: ['token'] }), tokenAndLogin);
    await click('Disconnect');
    expect(calls).toContain('disconnect:ext-youtrack');

    await act(async () => { root?.unmount(); });
    root = undefined;
    useTrackerAuthStore.getState().resetForRuntimeSwitch();
    // A card account pins the server, so signing in to the extension is not the way back: the hint stays off.
    status = { connected: false, accounts: [writtenOff], connect: { ...connect, instance: 'https://yt.example.com' } };
    await mount(youtrack({ authMethods: ['token'] }), tokenAndLogin);
    expect(container.textContent).toContain('Account needs attention');
    expect(container.textContent).not.toContain(hint);
  });
});
