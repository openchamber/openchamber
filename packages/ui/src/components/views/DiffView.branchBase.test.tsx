import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { GitBranch, GitStatus } from '@/lib/api/types';
import type { DiffScope } from './diffView/types';
import type {
  SourceControlAuthStatus, SourceControlReadContext, SourceControlUser,
} from '@/lib/source-control/types';

plugin({ name: 'branch-base-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({
    contents: `export default ${JSON.stringify(import.meta.resolve('@pierre/diffs/worker/worker.js'))};`,
    loader: 'js',
  }));
} });

const endpoint = { displayUrl: 'https://github.com/team/project', fingerprint: 'fetch' };
const repository = { repositoryId: 'repo-1', configRevision: 'config', bare: false, remotes: [{ name: 'origin', fetch: endpoint, push: endpoint }] };
const BINDING = {
  repository, revision: 4,
  binding: { repositoryId: 'repo-1', configRevision: 'config', revision: 4, state: 'bound',
    providers: [{ provider: 'github', instance: 'github.com', accountId: 'github.com#7', primaryRemote: 'origin', readiness: 'ready', endpoint }],
    remotes: [], auxiliary: [] },
};
const CONTEXT: SourceControlReadContext = {
  provider: 'github', instance: 'github.com', accountId: 'github.com#7', repositoryId: 'repo-1',
  bindingRevision: 4, directory: '/repo', primaryRemote: 'origin',
};
const USER: SourceControlUser = { provider: 'github', instance: 'github.com', id: '7', username: 'octocat' };
const CONNECTED: SourceControlAuthStatus = {
  provider: 'github', instance: 'github.com', status: 'connected', connected: true, user: USER,
  accounts: [{
    id: CONTEXT.accountId, credentialId: CONTEXT.accountId, credentialRevision: 1, providerUserId: 'github.com#7',
    providerUserStatus: 'available', user: USER, current: true, source: 'oauth', status: 'valid',
  }],
};
const STATUS: GitStatus = { current: 'feature', tracking: null, ahead: 0, behind: 0, files: [], isClean: true };
const BRANCHES: GitBranch = {
  all: ['feature', 'main', 'remotes/origin/feature', 'remotes/origin/main'],
  current: 'feature',
  branches: {},
  defaultBranches: { origin: 'main' },
};

test('offers Branch from the scope menu when Git cannot detect a base, then keeps the picker open', async () => {
  const branches: GitBranch = {
    ...BRANCHES,
    all: ['feature', 'main', 'remotes/origin/main'],
    defaultBranches: {},
  };
  const { container, paths, unmount } = await mountBranchDiff((url) => {
    if (url.pathname === '/api/git/branches') return Response.json(branches);
    if (url.pathname === '/api/git/branch-base') return Response.json({ base: null });
    if (url.pathname === '/api/git/range-files') return Response.json({ files: [{ path: 'branch-only.ts', status: 'A' }] });
    if (url.pathname === '/api/git/refresh-remote-ref') return Response.json({ updated: false });
    return repositoryResponses(url);
  }, { diffScope: null, foreign: false });
  try {
    const scopeTrigger = () => container.querySelector<HTMLButtonElement>('button[aria-label="Select change mode"]');
    await settle(() => scopeTrigger()?.textContent?.includes('Changed') ?? false);
    await act(async () => { scopeTrigger()?.click(); });
    await settle(() => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].some((item) => item.textContent?.startsWith('Branch')));
    const branchItem = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((item) => item.textContent?.startsWith('Branch'));
    await act(async () => { branchItem?.click(); });
    await settle(() => container.textContent?.includes('No base branch') ?? false);
    expect(container.querySelector<HTMLButtonElement>('button[aria-label="Base branch"]')).not.toBeNull();
    const baseTrigger = () => container.querySelector<HTMLButtonElement>('button[aria-label="Base branch"]');
    await act(async () => { baseTrigger()?.click(); });
    await settle(() => document.querySelector('[cmdk-item][data-value="refs/heads/main"]') !== null);
    const mainOption = document.querySelector<HTMLElement>('[cmdk-item][data-value="refs/heads/main"]');
    await act(async () => { mainOption?.click(); });
    await settle(() => requestedBases(paths).includes('refs/heads/main'));
    await settle(() => container.textContent?.includes('branch-only.ts') ?? false);
    expect(scopeTrigger()?.textContent).toContain('Branch: 1');
  } finally {
    await unmount();
  }
}, 30_000);

test('opens a scoped-less Changes tab on Branch once a base resolves', async () => {
  const { container, paths, unmount } = await mountBranchDiff((url) => {
    if (url.pathname === '/api/git/branches') return Response.json(BRANCHES);
    if (url.pathname === '/api/git/branch-base') return Response.json({ base: 'origin/main' });
    if (url.pathname === '/api/git/range-files') return Response.json({ files: [] });
    if (url.pathname === '/api/git/refresh-remote-ref') return Response.json({ updated: false });
    return repositoryResponses(url);
  }, { diffScope: null, foreign: false });
  try {
    const scopeTrigger = () => container.querySelector<HTMLButtonElement>('button[aria-label="Select change mode"]');
    await settle(() => scopeTrigger()?.textContent?.includes('Branch') ?? false);
    expect(requestedBases(paths)).toContain('origin/main');
  } finally {
    await unmount();
  }
}, 30_000);

test('picking the current branch\'s own remote-tracking copy compares against it', async () => {
  const { container, paths, unmount } = await mountBranchDiff((url) => {
    if (url.pathname === '/api/git/branches') return Response.json(BRANCHES);
    if (url.pathname === '/api/git/branch-base') return Response.json({ base: 'main' });
    if (url.pathname === '/api/git/range-files') {
      const base = url.searchParams.get('base');
      return Response.json({ files: [base === 'origin/feature' ? { path: 'local-only.txt', status: 'A' } : { path: 'pushed-only.txt', status: 'A' }] });
    }
    if (url.pathname === '/api/git/refresh-remote-ref') return Response.json({ updated: false });
    return repositoryResponses(url);
  });
  try {
    const trigger = () => container.querySelector<HTMLButtonElement>('button[aria-label="Base branch"]');
    await settle(() => (trigger()?.textContent?.includes('origin/main') ?? false) && requestedBases(paths).includes('origin/main'));
    expect(requestedBases(paths)).toEqual(['origin/main']);

    await act(async () => { trigger()?.click(); });
    await settle(() => document.querySelector('[cmdk-item][data-value="refs/remotes/origin/feature"]') !== null);
    const option = document.querySelector<HTMLElement>('[cmdk-item][data-value="refs/remotes/origin/feature"]');
    await act(async () => { option?.click(); });
    await settle(() => (trigger()?.textContent?.includes('origin/feature') ?? false)
      && requestedBases(paths).includes('origin/feature'));

    expect(trigger()?.textContent).toContain('origin/feature');
    expect(requestedBases(paths)).toEqual(['origin/main', 'origin/feature']);
    await settle(() => container.textContent?.includes('local-only.txt') ?? false);
    expect(container.textContent).toContain('local-only.txt');
    expect(container.textContent).not.toContain('pushed-only.txt');
  } finally {
    await unmount();
  }
}, 30_000);

const requestedBases = (paths: string[]) => paths
  .filter((path) => path.startsWith('/api/git/range-files'))
  .map((path) => new URL(path, 'http://localhost').searchParams.get('base'));

async function settle(done: () => boolean) {
  if (done()) return;
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: false });
  await new Promise<void>((resolve) => {
    const observer = new MutationObserver(() => {
      if (!done()) return;
      observer.disconnect();
      resolve();
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  });
  Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', { configurable: true, writable: true, value: true });
}

function repositoryResponses(url: URL): Response | Promise<Response> {
  if (url.pathname === '/api/source-control/binding') return Response.json(BINDING);
  if (url.pathname === '/api/git/status') return Response.json(STATUS);
  if (url.pathname === '/api/git/projects') return Response.json({ projects: [{ directory: '/repo', isGitRepository: true, status: STATUS }] });
  if (url.pathname === '/api/source-control/github/pulls/list') {
    return Response.json({ items: [], page: 1, hasMore: false });
  }
  return new Promise<Response>(() => {});
}

async function mountBranchDiff(
  handle: (url: URL) => Response | Promise<Response>,
  options: { diffScope?: DiffScope | null; foreign?: boolean } = {},
) {
  const initialScope = options.diffScope === undefined ? 'branch' : options.diffScope;
  const foreign = options.foreign !== false;
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Document: dom.Document, Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement,
    HTMLTextAreaElement: dom.HTMLTextAreaElement, HTMLButtonElement: dom.HTMLButtonElement, HTMLDivElement: dom.HTMLDivElement, HTMLPreElement: dom.HTMLPreElement,
    HTMLStyleElement: dom.HTMLStyleElement, SVGElement: dom.SVGElement, ShadowRoot: dom.ShadowRoot, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, IntersectionObserver: dom.IntersectionObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  const paths: string[] = [];
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    paths.push(`${url.pathname}${url.search}`);
    return handle(url);
  }, originalFetch);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { OpenCode } = await import('@opencode/client');
  const { SyncProvider } = await import('@/sync/sync-context');
  const sdk = OpenCode.make({ baseUrl: 'http://branch.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../web/src/api/index');
  const { getSourceControlAuthKey, useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
  useSourceControlAuthStore.setState({
    entries: { [getSourceControlAuthKey(CONTEXT)]: { status: CONNECTED, isLoading: false, hasChecked: true } },
  });
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const github = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [github], byId: new Map([[github.id, github]]), status: 'ready', holdsList: true });
  const { useGitBaseBranchStore } = await import('@/stores/useGitBaseBranchStore');
  useGitBaseBranchStore.setState({ overrides: {} });
  const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
  const previousDirectory = useDirectoryStore.getState().currentDirectory;
  useDirectoryStore.setState({ currentDirectory: '/repo', isHomeReady: true });
  const { useGitStore } = await import('@/stores/useGitStore');
  const previousGit = { directories: useGitStore.getState().directories, activeDirectory: useGitStore.getState().activeDirectory };
  const { DiffView } = await import('./DiffView');
  const { Toaster } = await import('sonner');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const Scoped = () => {
    const [scope, setScope] = React.useState<DiffScope | null>(initialScope);
    return <DiffView {...(foreign ? { directory: '/repo' } : {})} diffScope={scope} onDiffScopeChange={setScope} />;
  };
  await act(async () => {
    root.render(<SyncProvider sdk={sdk} directory="/repo"><I18nProvider><RuntimeAPIContext.Provider value={createWebAPIs()}>
      <Scoped />
      <Toaster />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  return {
    container,
    paths,
    unmount: async () => {
      await act(async () => root.unmount());
      (await import('@/contexts/DiffWorkerProvider')).terminateWorkerPoolsForTests();
      useGitBaseBranchStore.setState({ overrides: {} });
      useDirectoryStore.setState({ currentDirectory: previousDirectory });
      useGitStore.setState(previousGit);
      globalThis.fetch = originalFetch;
      await dom.happyDOM.abort();
      for (const [name, value] of originals) {
        if (value) Object.defineProperty(globalThis, name, value);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
}
