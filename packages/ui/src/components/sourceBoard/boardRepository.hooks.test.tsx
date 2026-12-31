import React, { act } from 'react';
import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot, type Root } from 'react-dom/client';
import type { RuntimeAPIs, SourceControlBindingRead } from '@/lib/api/types';

const dom = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
  Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
  Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
  MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => { resolve = yes; });
  return { promise, resolve };
}

let discovery = deferred<Response>();
const scans: string[] = [];
globalThis.fetch = Object.assign((input: RequestInfo | URL) => {
  const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
  if (url.pathname === '/api/fs/git-dirs') {
    scans.push(url.searchParams.get('path') ?? '');
    return discovery.promise;
  }
  return new Promise<Response>(() => {});
}, globalThis.fetch);

const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
const { createWebAPIs } = await import('../../../../web/src/api/index');
const { useGitStore } = await import('@/stores/useGitStore');
const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { repositoryBindingOwner } = await import('@/lib/source-control/repository-binding');
const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
const { useBoardRepository, useLinkRepository } = await import('./boardRepository');

const ROOT = '/work';
const CHILD = '/work/sdk';
const LINK = 'https://github.com/acme/sdk/issues/12';
const binding = (directory: string): SourceControlBindingRead => {
  const endpoint = { displayUrl: `https://github.com/acme/${directory === ROOT ? 'root' : 'sdk'}.git`, fingerprint: directory };
  return {
    status: 'bound', revision: 1,
    repository: { repositoryId: directory, configRevision: '1', bare: false, remotes: [{ name: 'origin', fetch: endpoint, push: endpoint }] },
    binding: {
      repositoryId: directory, configRevision: '1', revision: 1, state: 'bound', remotes: [], auxiliary: [],
      providers: [{ provider: 'github', instance: 'github.com', accountId: 'account', primaryRemote: 'origin', readiness: 'ready', endpoint }],
    },
  };
};

let renderer: Root;
let host: HTMLDivElement;
let childBinding = deferred<SourceControlBindingRead>();
let current: ReturnType<typeof useLinkRepository>;
const base = createWebAPIs();
const apis = {
  ...base,
  git: {
    ...base.git,
    checkIsGitRepository: async () => true,
    getGitStatus: async () => ({ current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true }),
  },
  sourceControl: {
    ...base.sourceControl,
    repositoryBinding: async (directory: string) => directory === ROOT ? binding(ROOT) : childBinding.promise,
  },
};
function Harness({ url = LINK, root = ROOT }: { url?: string; root?: string }) {
  current = useLinkRepository(root, url);
  return null;
}
const render = (node: React.ReactNode) => act(async () => {
  renderer.render(<RuntimeAPIContext.Provider value={apis}>{node}</RuntimeAPIContext.Provider>);
});
const discovered = () => Response.json({ repositories: [{ path: CHILD }] });

beforeEach(() => {
  discovery = deferred<Response>();
  childBinding = deferred<SourceControlBindingRead>();
  scans.length = 0;
  useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  repositoryBindingOwner.reset();
  useDirectoryStore.setState({ homeDirectory: '/home/me' });
  const descriptor = githubLikeDescriptor();
  descriptor.features.referenceSearch = true;
  useSourceControlProviderRegistry.setState({ ordered: [descriptor], byId: new Map([[descriptor.id, descriptor]]), status: 'ready', holdsList: true });
  host = document.createElement('div');
  document.body.append(host);
  renderer = createRoot(host);
});

afterEach(async () => {
  await act(async () => {
    renderer.unmount();
    discovery.resolve(Response.json({ repositories: [] }));
    childBinding.resolve(binding(CHILD));
  });
  host.remove();
});

test('a cold scan waits before resolving a submodule link, then waits for its binding', async () => {
  await render(<Harness />);
  expect(scans).toEqual([ROOT]);
  expect(current.status).toBe('pending');
  await act(async () => { discovery.resolve(discovered()); });
  expect(current.status).toBe('pending');
  await act(async () => { childBinding.resolve(binding(CHILD)); });
  expect(current).toMatchObject({ status: 'ready', directory: CHILD });
});

test('warm discovery still waits for cold candidate bindings', async () => {
  useGitStore.setState({ nestedReposByRoot: new Map([[ROOT, { repositories: [CHILD], completeness: 'complete' as const, entries: new Map() }]]) });
  await render(<Harness />);
  expect(current.status).toBe('pending');
  await act(async () => { childBinding.resolve(binding(CHILD)); });
  expect(current).toMatchObject({ status: 'ready', directory: CHILD });
});

test('the root opens its own link without waiting for discovery', async () => {
  await render(<Harness url="https://github.com/acme/root/issues/12" />);
  expect(current).toMatchObject({ status: 'ready', directory: ROOT });
  expect(useGitStore.getState().nestedReposByRoot.get(ROOT)).toBeUndefined();
});

test('a failed scan stays retryable and never resolves an unknown link to the root', async () => {
  useGitStore.setState({ nestedReposByRoot: new Map([[ROOT, null]]) });
  await render(<Harness />);
  expect(current.status).toBe('failed');
  await act(async () => { current.retry(); });
  expect(scans).toEqual([ROOT]);
  await act(async () => { discovery.resolve(discovered()); });
  await act(async () => { childBinding.resolve(binding(CHILD)); });
  expect(current).toMatchObject({ status: 'ready', directory: CHILD });
});

for (const cached of [false, true]) {
  test(`home is never scanned or offered nested repositories, cached discovery: ${cached}`, async () => {
    useDirectoryStore.setState({ homeDirectory: ROOT });
    if (cached) useGitStore.setState({ nestedReposByRoot: new Map([[ROOT, { repositories: [CHILD], completeness: 'complete' as const, entries: new Map() }]]) });
    let board: ReturnType<typeof useBoardRepository>;
    function Home() {
      board = useBoardRepository(ROOT, { path: null, all: undefined });
      current = useLinkRepository(ROOT, LINK);
      return null;
    }
    await render(<Home />);
    expect(board!.repositories).toEqual([ROOT]);
    expect(current).toMatchObject({ status: 'ready', directory: ROOT });
    await act(async () => { board!.retry(); current.retry(); });
    expect(scans).toEqual([]);
  });
}

test('a cold link survives a remembered submodule resolving after slow discovery and retry', async () => {
  const effectiveDirectory = await import('@/hooks/useEffectiveDirectory');
  mock.module('@/hooks/useEffectiveDirectory', () => ({ ...effectiveDirectory, useEffectiveDirectory: () => ROOT }));
  const sync = await import('@/sync/sync-context');
  mock.module('@/sync/sync-context', () => ({ ...sync, useSession: () => undefined }));
  const { MobileSourceBoard } = await import('./SourceBoardView');
  const { I18nProvider } = await import('@/lib/i18n');
  const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const { useSourceBoardStore } = await import('@/stores/useSourceBoardStore');
  const requests: string[] = [];
  const external: string[] = [];
  const originalOpen = window.open;
  window.open = (url) => { external.push(String(url)); return null; };
  useProjectsStore.setState({ projects: [{ id: 'project', path: ROOT }], activeProjectId: 'project' });
  useSourceBoardStore.getState().update({ repositoryByProject: { project: CHILD }, allRepositoriesByProject: { project: false } });
  useSourceBoardStore.getState().focusRepositoryItem('project', 'issue', LINK);
  const runtime: RuntimeAPIs = {
    ...apis,
    sourceControl: {
      ...apis.sourceControl,
      references: async (context, options) => {
        if (options.query) requests.push(context.directory);
        return {
          connected: true, repo: { owner: 'acme', repo: context.directory === ROOT ? 'root' : 'sdk', source: 'origin', url: 'https://github.com/acme/sdk' },
          cursor: null, hasMore: false, total: context.directory === CHILD && options.query ? 1 : 0,
          items: context.directory === CHILD && options.query ? [{
            kind: 'issue' as const, provider: 'github', number: 12, title: 'Submodule issue', url: LINK,
            body: '', bodyTruncated: false, createdAt: null, updatedAt: null, author: null,
            labels: [], commentCount: 0, sourceRepo: { owner: 'acme', repo: 'sdk', source: 'origin' as const },
            state: 'open' as const,
          }] : [],
        };
      },
    },
  };
  try {
    await act(async () => {
      renderer.render(<I18nProvider><ThemeSystemProvider><RuntimeAPIContext.Provider value={runtime}>
        <MobileSourceBoard onLeave={() => {}} onClose={() => {}} />
      </RuntimeAPIContext.Provider></ThemeSystemProvider></I18nProvider>);
    });
    expect(requests).toEqual([]);
    expect(external).toEqual([]);
    await act(async () => { useGitStore.setState({ nestedReposByRoot: new Map([[ROOT, null]]) }); });
    expect(host.textContent).toContain('Could not scan for Git repositories');
    expect(external).toEqual([]);
    const retry = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
    expect(retry).toBeDefined();
    await act(async () => { retry!.click(); });
    expect(scans).toEqual([ROOT]);
    await act(async () => { discovery.resolve(discovered()); });
    expect(requests).toEqual([]);
    await act(async () => { childBinding.resolve(binding(CHILD)); });
    expect(requests).toEqual([CHILD]);
    expect(external).toEqual([]);
    expect(host.textContent).toContain('Submodule issue');
    expect(useSourceBoardStore.getState().repositoryFocus).toBeNull();
    await act(async () => { useSourceBoardStore.getState().focusRepositoryItem('project', 'issue', LINK); });
    expect(useSourceBoardStore.getState().repositoryFocus).toBeNull();
    expect(host.textContent).toContain('Submodule issue');
  } finally {
    window.open = originalOpen;
  }
});

test('a board without a pinned link can retry discovery while listing the root', async () => {
  const { MobileSourceBoard } = await import('./SourceBoardView');
  const { I18nProvider } = await import('@/lib/i18n');
  const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const { useSourceBoardStore } = await import('@/stores/useSourceBoardStore');
  useProjectsStore.setState({ projects: [{ id: 'project', path: ROOT }], activeProjectId: 'project' });
  useSourceBoardStore.getState().clearRepositoryFocus();
  useSourceBoardStore.getState().update({ projectId: 'project', tab: 'repository', repositoryByProject: { project: ROOT } });
  useGitStore.setState({ nestedReposByRoot: new Map([[ROOT, null]]) });
  const reads: string[] = [];
  const runtime: RuntimeAPIs = { ...apis, sourceControl: { ...apis.sourceControl,
    repositoryBinding: async (directory) => {
      const read = binding(directory);
      if (read.binding) read.binding.providers = read.binding.providers.map((provider) => ({ ...provider, accountId: 'ordinary-board' }));
      return read;
    },
    references: async (context) => {
    reads.push(context.directory);
    return { connected: true, repo: { owner: 'acme', repo: 'root', source: 'origin', url: 'https://github.com/acme/root' }, items: [], cursor: null, hasMore: false, total: 0 };
  } } };
  await act(async () => {
    renderer.render(<I18nProvider><ThemeSystemProvider><RuntimeAPIContext.Provider value={runtime}>
      <MobileSourceBoard onLeave={() => {}} onClose={() => {}} />
    </RuntimeAPIContext.Provider></ThemeSystemProvider></I18nProvider>);
  });
  expect(reads).toContain(ROOT);
  expect(host.textContent).toContain('Could not scan for Git repositories');
  const retry = [...host.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
  expect(retry).toBeDefined();
  await act(async () => { retry!.click(); });
  expect(scans).toEqual([ROOT]);
  await act(async () => { discovery.resolve(discovered()); });
  expect(host.textContent).not.toContain('Could not scan for Git repositories');
});

test('changing project keeps the kind picked after entering the repository side from a tracker', async () => {
  const { MobileSourceBoard } = await import('./SourceBoardView');
  const { I18nProvider } = await import('@/lib/i18n');
  const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const { useSourceBoardStore } = await import('@/stores/useSourceBoardStore');
  const { useTrackerAuthStore } = await import('@/stores/useTrackerAuthStore');
  const { useTrackerRegistry } = await import('@/lib/trackers/registry');
  const { linearLikeTrackerDescriptor } = await import('@/lib/trackers/descriptor.fixture');
  const jira = linearLikeTrackerDescriptor({ id: 'ext-jira', name: 'Jira' });
  useTrackerRegistry.setState({ ordered: [jira], byId: new Map([[jira.id, jira]]), status: 'ready', holdsList: true });
  useTrackerAuthStore.getState().setStatus('ext-jira', { connected: true, account: { id: 'mona', name: 'Mona', current: true } });
  useProjectsStore.setState({ projects: [{ id: 'project', path: ROOT }, { id: 'second', path: CHILD }], activeProjectId: 'project' });
  useSourceBoardStore.getState().clearRepositoryFocus();
  useSourceBoardStore.getState().update({ projectId: 'project', tab: 'tracker:ext-jira', repositoryByProject: { project: ROOT } });
  const runtime: RuntimeAPIs = { ...apis, sourceControl: { ...apis.sourceControl,
    repositoryBinding: async (directory) => binding(directory),
    references: async () => ({
      connected: true, repo: { owner: 'acme', repo: 'root', source: 'origin', url: 'https://github.com/acme/root' },
      items: [], cursor: null, hasMore: false, total: 0,
    }),
  } };
  const settle = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  const activeKind = () => host.querySelector('[role="tab"][aria-selected="true"]')?.closest('[data-sortable-tab-id]')?.getAttribute('data-sortable-tab-id');
  const pick = async (kind: string) => {
    const tab = host.querySelector<HTMLElement>(`[data-sortable-tab-id="${kind}"] [role="tab"]`);
    if (!tab) throw new Error(`Expected the ${kind} tab`);
    await act(async () => { tab.click(); await settle(); });
  };
  await act(async () => {
    renderer.render(<I18nProvider><ThemeSystemProvider><RuntimeAPIContext.Provider value={runtime}>
      <MobileSourceBoard onLeave={() => {}} onClose={() => {}} />
    </RuntimeAPIContext.Provider></ThemeSystemProvider></I18nProvider>);
    await settle();
  });
  expect(activeKind()).toBe('tracker:ext-jira');
  await pick('pull');
  expect(activeKind()).toBe('pull');
  await pick('issue');
  expect(activeKind()).toBe('issue');
  await act(async () => {
    useSourceBoardStore.getState().update({ projectId: 'second', tab: 'repository' });
    await settle();
  });
  await act(async () => { await settle(); });
  expect(activeKind()).toBe('issue');
});

test('a link pasted in a folder of repositories is read through the repository it names', async () => {
  const { useReadReferenceLink, useReferenceScope } = await import('@/components/references/useAttachReferences');
  const MULTI = '/multi';
  const APP = '/multi/app';
  const SDK = '/multi/sdk';
  const bound = (directory: string): SourceControlBindingRead => {
    const read = binding(directory);
    const endpoint = { displayUrl: `https://github.com/acme/${directory === APP ? 'app' : 'sdk'}.git`, fingerprint: directory };
    read.repository.remotes = [{ name: 'origin', fetch: endpoint, push: endpoint }];
    if (read.binding) read.binding.providers = read.binding.providers.map((provider) => ({ ...provider, endpoint, accountId: `${directory}-account` }));
    return read;
  };
  const reads: string[] = [];
  const runtime: RuntimeAPIs = {
    ...apis,
    git: { ...apis.git, checkIsGitRepository: async (directory) => directory !== MULTI },
    sourceControl: {
      ...apis.sourceControl,
      repositoryBinding: async (directory) => bound(directory),
      issueComments: async () => [],
      issueGet: async (context, number, project) => {
        reads.push(`${context.accountId} ${project?.owner}/${project?.name}`);
        const url = `https://github.com/${project?.owner}/${project?.name}`;
        return {
          provider: 'github', instance: 'github.com', id: String(number), number, title: 'Issue', url: `${url}/issues/${number}`, state: 'open',
          project: { provider: 'github', instance: 'github.com', id: url, owner: project?.owner ?? '', name: project?.name ?? '', url },
        };
      },
    },
  };
  let scope: ReturnType<typeof useReferenceScope>;
  let read: ReturnType<typeof useReadReferenceLink>;
  function Composer() {
    scope = useReferenceScope(MULTI);
    read = useReadReferenceLink(scope.folders);
    return null;
  }
  await act(async () => {
    renderer.render(<RuntimeAPIContext.Provider value={runtime}><Composer /></RuntimeAPIContext.Provider>);
  });
  await act(async () => { discovery.resolve(Response.json({ repositories: [{ path: APP }, { path: SDK }] })); });
  expect(scans).toEqual([MULTI]);
  expect(scope!).toMatchObject({ directory: MULTI, directories: [APP, SDK], folders: [APP, SDK] });

  const issue = (repo: string) => ({ source: 'repository', provider: 'github', instance: 'github.com', owner: 'acme', repo, kind: 'issue', number: 12 } as const);
  await act(async () => { await read!(issue('sdk'), 'https://github.com/acme/sdk/issues/12'); });
  await act(async () => { await read!(issue('elsewhere'), 'https://github.com/acme/elsewhere/issues/12'); });
  expect(reads).toEqual([`${SDK}-account acme/sdk`, `${APP}-account acme/elsewhere`]);
});

test('the composer reads a folder that is a repository as its own and never scans under it', async () => {
  const { useReferenceScope } = await import('@/components/references/useAttachReferences');
  let scope: ReturnType<typeof useReferenceScope>;
  function Composer() {
    scope = useReferenceScope(ROOT);
    return null;
  }
  await render(<Composer />);
  expect(scope!).toMatchObject({ directory: ROOT, directories: null, folders: [ROOT] });
  expect(scans).toEqual([]);
});

test('a board discovery failure keeps the root readable and exposes a retry', async () => {
  useGitStore.setState({ nestedReposByRoot: new Map([[ROOT, null]]) });
  let board: ReturnType<typeof useBoardRepository>;
  function Board() {
    board = useBoardRepository(ROOT, { path: null, all: undefined });
    return null;
  }
  await render(<Board />);
  expect(board!).toMatchObject({ status: 'ready', directory: ROOT, discoveryFailed: true });
  await act(async () => { board!.retry(); });
  expect(scans).toEqual([ROOT]);
  await act(async () => { discovery.resolve(discovered()); });
  expect(board!).toMatchObject({ status: 'ready', directory: ROOT, discoveryFailed: false, choosable: true });
});
