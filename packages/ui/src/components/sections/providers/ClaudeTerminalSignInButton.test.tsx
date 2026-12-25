import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import type { CreateTerminalOptions, TerminalHandlers } from '@/lib/api/types';
import type { CredentialConnection } from './providerAuth';

const browser = new Window({ url: 'http://localhost' });
const requests: Array<{ method: string; path: string; home: string | null; directory: string | null }> = [];
let stored: string[] = [];
let refuseRemoval = false;
let command: string | null = 'env -u CLAUDE_CONFIG_DIR claude auth login';
const serve = async (input: RequestInfo | URL, init?: RequestInit) => {
  const request = input instanceof Request ? input : null;
  const url = new URL(request?.url ?? String(input), 'http://localhost');
  const directory = new Headers(init?.headers ?? request?.headers).get('x-opencode-directory');
  requests.push({
    method: init?.method ?? request?.method ?? 'GET', path: url.pathname, home: url.searchParams.get('home'),
    directory: directory && decodeURIComponent(directory),
  });
  if (url.pathname === '/api/location') return Response.json({ directory: '/repo', project: { directory: '/repo' } });
  if (url.pathname === '/api/session') return Response.json({ data: [] });
  if (url.pathname === '/api/environment/claude-sign-in') return Response.json({ command });
  if (url.pathname === '/api/credential/cred_claude' && refuseRemoval) return new Response(null, { status: 500 });
  if (url.pathname.endsWith('/connect/external') || url.pathname.startsWith('/api/credential/')) return new Response(null, { status: 204 });
  return Response.json({ location: { directory: '/repo' }, data: { id: 'claude-agent', name: 'Claude Agent', methods: [], connections: stored.map((id) => ({ type: 'credential', id, label: 'Work', method: 'external' })) } });
};
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator, localStorage: browser.localStorage,
  HTMLElement: browser.HTMLElement, Element: browser.Element, Node: browser.Node, Event: browser.Event,
  MutationObserver: browser.MutationObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  fetch: serve,
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true });
}
Object.defineProperty(browser, 'fetch', { value: serve, configurable: true });

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { ThemeSystemContext } = await import('@/contexts/theme-system-context');
const { createTestRuntimeAPIs, testThemeContext } = await import('@/contexts/testing/appContexts');
const { connectMobileWorkspaceOpener } = await import('@/lib/mobileWorkspaceTabs');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { useTerminalStore } = await import('@/stores/useTerminalStore');
const { ProviderAuthMethodCards } = await import('./ProviderAuthMethodCards');
const { useProviderAccountRenewal } = await import('./useProviderAccountRenewal');

afterAll(async () => {
  await browser.happyDOM.close();
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const cleanups: Array<() => void> = [];
beforeEach(() => {
  requests.length = 0;
  stored = ['cred_claude'];
  refuseRemoval = false;
  command = 'env -u CLAUDE_CONFIG_DIR claude auth login';
  useDirectoryStore.setState({ currentDirectory: '/repo' });
});
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
  useTerminalStore.getState().clearAll();
});

const nextFrame = () => new Promise<void>((resolve) => { requestAnimationFrame(() => resolve()); });
const accountChanges = () => requests
  .filter(({ method, path }) => method !== 'GET' && /^\/api\/(integration|credential)\//.test(path))
  .map(({ method, path }) => `${method} ${path}`);

const signedOut = (message: string, url?: string): CredentialConnection => ({
  type: 'credential', id: 'cred_claude', label: 'Work', method: 'external', status: { status: 'needs_auth', message, url },
});
const DEFAULT_HOME = 'Claude Code is not logged in. Run `claude auth login` in a terminal.';

const render = async (credential: CredentialConnection, { isVSCode = false, directory = null }: { isVSCode?: boolean; directory?: string | null } = {}) => {
  const created: CreateTerminalOptions[] = [];
  let handlers: TerminalHandlers | null = null;
  const apis = createTestRuntimeAPIs({
    runtime: { platform: isVSCode ? 'vscode' : 'web', isDesktop: false, isVSCode },
    terminal: {
      createSession: async (options) => {
        created.push(options);
        return { sessionId: options.sessionId ?? 'session', cols: 80, rows: 24, status: 'running', mode: 'command' };
      },
      connect: (_sessionId, next) => { handlers = next; return { close: () => {} }; },
      sendInput: async () => {}, resize: async () => {}, close: async () => {},
    },
  });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(
    <RuntimeAPIContext.Provider value={apis}><ThemeSystemContext.Provider value={testThemeContext}><I18nProvider>
      <ProviderAuthMethodCards
        integrationId="claude-agent"
        showApiKey={false}
        keyMethod={{ type: 'key' }}
        signInIntegrationId="claude-agent"
        signInMethods={[{ id: 'claude-login', type: 'external', label: 'Claude Agent' }]}
        credentials={[credential]}
        accounts={{
          activeId: credential.id, unusedIds: new Set(), busyId: null, canSwitch: false, showActive: true,
          onActivate: () => {}, onRename: () => {}, onRemove: () => {},
        }}
        canAdd
        inUseWithoutCredential={null}
        directory={directory}
        connectKey={async () => {}}
        onKeySaved={() => {}}
        onSignedIn={() => {}}
      />
    </I18nProvider></ThemeSystemContext.Provider></RuntimeAPIContext.Provider>,
  ));
  await act(nextFrame);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  const button = () => [...host.querySelectorAll('button')].find((node) => node.getAttribute('aria-label') === 'Sign in again to Work');
  return {
    host,
    created,
    exit: async (exitCode: number) => act(async () => {
      handlers?.onEvent({ type: 'exit', exitCode });
      await nextFrame();
    }),
    button,
    offered: () => Boolean(button()),
  };
};

test('runs the server\'s command for the home OpenCode named and reconnects the account once it succeeds', async () => {
  command = "env CLAUDE_CONFIG_DIR='/work/claude home' claude auth login";
  const opened: unknown[] = [];
  cleanups.push(connectMobileWorkspaceOpener((request) => { opened.push(request); }));
  const view = await render(signedOut('Claude Code is not logged in. Run `CLAUDE_CONFIG_DIR="/work/claude home" claude auth login` in a terminal.'));

  expect(requests.find(({ path }) => path === '/api/environment/claude-sign-in')?.home).toBe('/work/claude home');
  await act(async () => view.button()?.click());
  expect(view.created).toHaveLength(1);
  expect(view.created[0]).toMatchObject({ cwd: '/repo', mode: 'command', command });
  expect(opened).toEqual([{ tab: 'terminal', closeSurface: true }]);

  await view.exit(0);
  expect(accountChanges()).toEqual([
    'POST /api/integration/claude-agent/connect/external',
    'DELETE /api/credential/cred_claude',
  ]);
});

test('signing in to an account that is not in use leaves the one in use, even if the old login cannot be removed', async () => {
  cleanups.push(connectMobileWorkspaceOpener(() => {}));
  stored = ['cred_in_use', 'cred_claude'];
  refuseRemoval = true;
  const view = await render(signedOut(DEFAULT_HOME));
  await act(async () => view.button()?.click());
  await view.exit(0);
  expect(accountChanges()).toEqual([
    'POST /api/integration/claude-agent/connect/external',
    'POST /api/credential/cred_in_use/activate',
    'DELETE /api/credential/cred_claude',
  ]);
});

test('an account removed during the sign-in does not come back', async () => {
  cleanups.push(connectMobileWorkspaceOpener(() => {}));
  const view = await render(signedOut(DEFAULT_HOME));
  await act(async () => view.button()?.click());
  stored = [];
  await view.exit(0);
  expect(accountChanges()).toEqual([]);
});

test('account changes go to the machine whose accounts the page shows', async () => {
  const directory = '/nodes/0123456789ab/repo';
  const account: CredentialConnection = { type: 'credential', id: 'cred_work', label: 'Work', method: 'oauth' };
  const refresh = () => {};
  const Accounts = () => {
    const { handleActivateAccount, handleRenameAccount, handleRemoveAccount, handleRenewAccount, handleReplacedAccount } = useProviderAccountRenewal({
      providerId: 'openai', directory, refreshIntegrations: refresh, refreshProviderSources: refresh,
    });
    return (
      <>
        <button onClick={() => void handleActivateAccount(account)}>Use</button>
        <button onClick={() => void handleRenameAccount(account, 'Team')}>Rename</button>
        <button onClick={() => void handleRemoveAccount(account)}>Remove</button>
        <button onClick={() => void handleRenewAccount(account)}>Renew</button>
        <button onClick={() => void handleReplacedAccount(account, 'cred_in_use')}>Replace</button>
      </>
    );
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  cleanups.push(() => {
    act(() => root.unmount());
    host.remove();
  });
  await act(async () => root.render(<I18nProvider><Accounts /></I18nProvider>));
  for (const button of host.querySelectorAll('button')) {
    await act(async () => {
      button.click();
      await nextFrame();
    });
  }

  expect(accountChanges()).toEqual([
    'POST /api/credential/cred_work/activate',
    'PATCH /api/credential/cred_work',
    'DELETE /api/credential/cred_work',
    'DELETE /api/credential/cred_work',
    'POST /api/credential/cred_in_use/activate',
  ]);
  const accountRequests = requests.filter(({ path }) => /^\/api\/(?:credential|provider\/accounts)\//.test(path));
  expect(accountRequests.map(({ path }) => path)).toContain('/api/provider/accounts/cred_work/renew');
  expect(accountRequests.every((request) => request.directory === directory)).toBe(true);
});

test('a sign-in that failed leaves the account as it was', async () => {
  cleanups.push(connectMobileWorkspaceOpener(() => {}));
  const view = await render(signedOut(DEFAULT_HOME));
  await act(async () => view.button()?.click());
  await view.exit(1);
  expect(accountChanges()).toEqual([]);
});

test('keeps only the written command where the app cannot reach that login', async () => {
  expect((await render(signedOut(DEFAULT_HOME), { isVSCode: true })).offered()).toBe(false);
  expect((await render(signedOut(DEFAULT_HOME), { directory: '/nodes/0123456789ab/repo' })).offered()).toBe(false);
  expect((await render(signedOut('Something else is wrong.'))).offered()).toBe(false);
  await render(signedOut('Install Claude Code.', 'https://example.com/setup'));
  expect(requests.filter(({ path }) => path === '/api/environment/claude-sign-in')).toEqual([]);
  command = null;
  const unreachable = await render(signedOut(DEFAULT_HOME));
  expect(unreachable.offered()).toBe(false);
  expect(unreachable.host.textContent).toContain('claude auth login');
});
