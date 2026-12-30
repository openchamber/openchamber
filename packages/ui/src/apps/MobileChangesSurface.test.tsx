import React, { act } from 'react';
import { expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { OpenCode, type FileDiffInfo } from '@opencode/client';
import { SyncProvider } from '@/sync/sync-context';
import { opencodeClient } from '@/lib/opencode/client';
import { markAmbiguousTransportFailure } from '@/lib/relay/transport-error';
import { useSessionUIStore } from '@/sync/session-ui-store';
import type { GitLogEntry, GitStatus } from '@/lib/api/types';
import type { MobileChangesInitialDiff } from '@/hooks/useMobileChangesNavigation';
import type {
  ChangeRequest, ChangeRequestStatus, PageResult, Project, SourceControlAuthStatus, SourceControlIdentity, SourceControlUser,
} from '@/lib/source-control/types';

// Pull requests are read through the checkout's bound GitHub context, so the
// repository here is bound to an account the auth store knows as valid.
const ACCOUNT_ID = 'github.com#7';
const ENDPOINT = { displayUrl: 'https://github.com/fork/project', fingerprint: 'origin-fetch' };
const USER: SourceControlUser = { provider: 'github', instance: 'github.com', id: '7', username: 'octocat' };
const CONNECTED: SourceControlAuthStatus = {
  provider: 'github', instance: 'github.com', status: 'connected', connected: true, user: USER,
  accounts: [{
    id: ACCOUNT_ID, credentialId: ACCOUNT_ID, credentialRevision: 1, providerUserId: 'github.com#7',
    providerUserStatus: 'available', user: USER, current: true, source: 'oauth', status: 'valid',
  }],
};

// The server emits neutral DTOs; the published pull request lives in the upstream project.
const GITHUB: SourceControlIdentity = { provider: 'github', instance: 'github.com' };
const UPSTREAM: Project = { ...GITHUB, id: 'upstream/project', owner: 'upstream', name: 'project', url: 'https://github.com/upstream/project' };
const PUBLISHED_PR: ChangeRequest = {
  ...GITHUB, id: 'upstream/project#42', number: 42, project: UPSTREAM, title: 'Published PR',
  url: 'https://github.com/upstream/project/pull/42', state: 'open', draft: false, head: 'feature', base: 'main',
};

// The Changes pane now reads session messages for the turn scope, so the surface
// must render under a sync runtime. This stub answers the bootstrap with an empty list.
const SYNC_SDK = OpenCode.make({
  baseUrl: 'http://opencode.test',
  fetch: async () => new Response('[]', { headers: { 'content-type': 'application/json' } }),
});

// Git's patch for a rename with unchanged content: headers, no hunks.
const pureRenamePatch = (from: string, to: string) =>
  `diff --git a/${from} b/${to}\nsimilarity index 100%\nrename from ${from}\nrename to ${to}\n`;

test('mobile comparisons drill into files, retry, resume, change source, and yield to external working diffs', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const commits: GitLogEntry[] = ['a', 'b'].map((letter) => ({
    hash: letter.repeat(40), date: '2026-09-09T09:22:00Z', message: `Commit ${letter}`,
    refs: '', body: '', author_name: 'Test Author', author_email: 'test@example.com',
    filesChanged: 1, insertions: 0, deletions: 0, parents: [],
  }));
  const requests: URL[] = [];
  const originalFetch = globalThis.fetch;
  let failBranchDiff = true;
  let nestedIsRepository = true;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/fs/home' || url.pathname === '/api/session-folders') return new Promise<Response>(() => {});
    requests.push(url);
    switch (url.pathname) {
      case '/api/git/remotes': return Response.json([]);
      // The identity strip beside the branch reads these on mount.
      case '/api/git/identities': return Response.json([]);
      case '/api/git/global-identity': return Response.json(null);
      case '/api/source-control/binding': return Response.json({
        status: 'bound', revision: 1,
        repository: { supported: true, repositoryId: 'repo', configRevision: 'rev', bare: false,
          remotes: [{ name: 'origin', fetch: ENDPOINT, push: ENDPOINT }] },
        binding: { repositoryId: 'repo', configRevision: 'rev', revision: 1, state: 'bound',
          providers: [{ provider: 'github', instance: 'github.com', accountId: ACCOUNT_ID, primaryRemote: 'origin', readiness: 'ready', endpoint: ENDPOINT }],
          remotes: [], auxiliary: [] },
      });
      case '/api/git/branch-base': return Response.json({ base: null });
      case '/api/git/range-files': return Response.json({ files: url.searchParams.get('base') === 'refs/heads/parent'
        ? [{ path: 'parent.png', status: 'M' }, { path: 'docs/moved.md', previousPath: 'docs/orig.md', status: 'R' }]
        : [{ path: 'branch.png', status: 'M' }] });
      case '/api/git/range-diff':
        if (url.searchParams.get('path') === 'docs/moved.md') return Response.json({ diff: pureRenamePatch('docs/orig.md', 'docs/moved.md') });
        return failBranchDiff
          ? Response.json({ error: 'Branch diff failed' }, { status: 500 })
          : Response.json({ diff: 'Binary files a/branch.png and b/branch.png differ' });
      case '/api/git/log': return Response.json({ all: commits, latest: commits[0], total: commits.length });
      case '/api/git/commit-files': return Response.json({ files: url.searchParams.get('hash')?.[0] === 'a'
        ? [{ path: 'commit-a.png', previousPath: 'old.png', changeType: 'R', insertions: 0, deletions: 0, isBinary: true }]
        : [{ path: 'commit-b.md', previousPath: 'old.md', changeType: 'R', insertions: 0, deletions: 0, isBinary: false }] });
      case '/api/git/commit-diff': return Response.json({ diff: url.searchParams.get('path') === 'commit-b.md'
        ? pureRenamePatch('old.md', 'commit-b.md')
        : 'Binary files a/old.png and b/commit.png differ' });
      case '/api/git/file-diff':
        if (url.searchParams.get('path') === 'nested/' && nestedIsRepository) {
          return Response.json({ error: 'Path is a separate Git repository: nested/', code: 'nested_repository' }, { status: 422 });
        }
        // A staged pure rename: the file-version read answers equal versions and no patch.
        if (url.searchParams.get('path') === 'docs/moved.md') return Response.json({ path: 'docs/moved.md', original: 'same\n', modified: 'same\n', isBinary: false });
        return Response.json({ path: url.searchParams.get('path'), original: '', modified: '', isBinary: true });
      // The bound status contract echoes the branch it answered for.
      case '/api/source-control/github/pr/status': return Response.json({ identity: GITHUB, project: UPSTREAM,
        branch: url.searchParams.get('branch') ?? '', changeRequest: PUBLISHED_PR } satisfies ChangeRequestStatus);
      case '/api/source-control/github/pulls/list':
        return Response.json({ items: [PUBLISHED_PR], page: 1, hasMore: false } satisfies PageResult<ChangeRequest>);
      case '/api/walkthrough/pr-diff': return new Response('diff --git a/published.png b/published.png\nindex 1111111..2222222 100644\nBinary files a/published.png and b/published.png differ\n', { headers: { 'content-type': 'text/plain' } });
      default: throw new Error(`Unexpected request ${url.pathname}`);
    }
  }, originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  const { getSourceControlAuthKey, useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
  useSourceControlAuthStore.setState({
    entries: { [getSourceControlAuthKey({ provider: 'github', instance: 'github.com' })]: { status: CONNECTED, isLoading: false, hasChecked: true } },
  });
  // Change-request diffs exist only for providers the server serves.
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const servedGitHub = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [servedGitHub], byId: new Map([[servedGitHub.id, servedGitHub]]), status: 'ready', holdsList: true });
  const { MobileChangesPane } = await import('./MobileChangesSurface');
  const apis = createWebAPIs();
  const status: GitStatus = { current: 'feature', tracking: null, ahead: 0, behind: 0, files: [], isClean: true, diffStats: { staged: {}, working: {} } };
  const seed = (directory: string, nextStatus = status) => {
    useGitStore.getState().setActiveDirectory(directory);
    const previous = useGitStore.getState().getDirectoryState(directory);
    if (!previous) throw new Error('Missing repository state');
    const now = Date.now();
    const directories = new Map(useGitStore.getState().directories);
    directories.set(directory, {
      ...previous, status: nextStatus, isGitRepo: true,
      branches: { all: ['feature', 'main', 'parent', 'remotes/origin/main'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } },
      log: { all: commits, latest: commits[0], total: 2 }, identity: { userName: 'Test Author', userEmail: 'test@example.com' },
      lastStatusFetch: now, lastBranchesFetch: now, lastLogFetch: now, lastIdentityFetch: now, lastRepoCheckAt: now,
    });
    useGitStore.setState({ directories });
  };
  seed('/repo');
  let directory = '/repo';
  let visible = true;
  let initialDiff: { path: string; staged: boolean } | null = null;
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = () => act(async () => {
    root.render(<SyncProvider sdk={SYNC_SDK} directory={directory}><I18nProvider><RuntimeAPIContext.Provider value={apis}>
      <MobileChangesPane rootDirectory={directory}
        repository={{ rootIsGitRepo: true, gitDirectory: directory, nestedRepos: null, nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: true, unreadable: null }}
        visible={visible} initialDiff={initialDiff} />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  const click = async (selector: string) => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing ${selector}`);
    await act(async () => { element.click(); });
  };
  const chooseMode = async (label: string) => {
    await click('[aria-label="Select change mode"]');
    const option = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((element) => element.textContent === label);
    if (!option) throw new Error(`Missing mode ${label}`);
    await act(async () => { option.click(); });
  };
  const openFile = async (path: string) => {
    // A renamed row names both sides (`old → new`), so match on the destination.
    const button = [...container.querySelectorAll('[title]')]
      .find((node) => {
        const title = node.getAttribute('title') ?? '';
        return title === path || title.endsWith(` \u2192 ${path}`);
      })
      ?.closest('button');
    if (!button) throw new Error(`Missing file ${path}`);
    await act(async () => { button.click(); });
  };
  const comparisonRequests = () => requests.filter((url) => /\/(range-files|range-diff|commit-files|commit-diff)$/.test(url.pathname));
  const checkoutControl = () => [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'feature');

  try {
    await render();
    const modeTrigger = container.querySelector('[aria-label="Select change mode"]');
    const syncButton = container.querySelector('[aria-label="Publish"]');
    if (!modeTrigger || !syncButton) throw new Error('Missing Changes controls');
    expect(modeTrigger?.textContent).toBe('Changes');
    expect(container.querySelector('h2')).toBeNull();
    expect(checkoutControl()).toBeDefined();
    expect(syncButton).not.toBeNull();
    expect(modeTrigger?.closest('header')?.contains(syncButton)).toBe(false);
    expect(modeTrigger && syncButton && (modeTrigger.compareDocumentPosition(syncButton) & Node.DOCUMENT_POSITION_FOLLOWING)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await chooseMode('Branch');
    expect(container.querySelector('[aria-label="Sync Changes"]')).toBeNull();
    expect(checkoutControl()).toBeUndefined();
    // With nothing chosen, the base is detected: the reflog has no answer
    // here, so the open pull request's base or the default branch names the
    // bound remote's copy.
    expect(container.querySelector('[aria-label="Base branch"]')?.textContent).toContain('origin/main');
    expect(requests.some((url) => url.pathname === '/api/git/range-files' && url.searchParams.get('base') === 'origin/main')).toBe(true);
    await click('[aria-label="Base branch"]');
    await click('[data-value="refs/heads/main"]');
    expect(container.querySelector('[title="branch.png"]')).not.toBeNull();
    await openFile('branch.png');
    expect(container.textContent).toContain('Branch diff failed');
    expect(requests.filter((url) => url.pathname === '/api/git/file-diff')).toHaveLength(0);
    failBranchDiff = false;
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
    if (!retry) throw new Error('Missing diff retry');
    await act(async () => { retry.click(); });
    expect(container.textContent).toContain('Content of this file cannot be viewed.');
    expect(container.textContent).toContain('Branch · main');

    const beforeHide = comparisonRequests().length;
    visible = false;
    await render();
    await act(async () => { seed('/repo'); });
    expect(comparisonRequests()).toHaveLength(beforeHide);
    visible = true;
    await render();
    expect(container.querySelector('h2')?.textContent).toBe('branch.png');
    await click('[aria-label="Back"]');
    await click('[aria-label="Base branch"]');
    await click('[data-value="refs/heads/parent"]');
    expect(container.querySelector('[title="branch.png"]')).toBeNull();
    expect(container.querySelector('[title="parent.png"]')).not.toBeNull();
    // A pure rename names its source and says the content is unchanged, instead of an empty body.
    await openFile('docs/moved.md');
    expect(container.querySelector('h2')?.textContent).toBe('moved.md');
    expect(container.textContent).toContain('docs/orig.md → docs');
    expect(container.textContent).toContain('Renamed from docs/orig.md — content unchanged');
    const renameRequest = [...requests].reverse().find((url) => url.pathname === '/api/git/range-diff');
    expect(renameRequest?.searchParams.get('previousPath')).toBe('docs/orig.md');
    await click('[aria-label="Back"]');

    await chooseMode('Commit');
    expect(container.querySelector('[aria-label="Sync Changes"]')).toBeNull();
    expect(checkoutControl()).toBeUndefined();
    // A renamed entry names both sides: the row reads `old → new`.
    expect(container.querySelector('[title="old.png \u2192 commit-a.png"]')).not.toBeNull();
    await click('[aria-label="Select commit"]');
    await click(`[data-value="${'b'.repeat(40)}"]`);
    expect(container.querySelector('[title="commit-a.png"]')).toBeNull();
    await openFile('commit-b.md');
    expect(container.textContent).toContain('Commit · bbbbbbbb');
    expect(container.textContent).toContain('Renamed from old.md — content unchanged');
    const commitRequest = [...requests].reverse().find((url) => url.pathname === '/api/git/commit-diff');
    expect(commitRequest?.searchParams.get('hash')).toBe('b'.repeat(40));
    expect(commitRequest?.searchParams.get('previousPath')).toBe('old.md');
    expect(requests.filter((url) => url.pathname === '/api/git/range-diff').every((url) => url.searchParams.get('includeWorkingTree') === 'true')).toBe(true);

    await click('[aria-label="Back"]');
    await chooseMode('Pull Requests');
    expect(container.querySelector('[aria-label="Sync Changes"]')).toBeNull();
    expect(container.querySelector('[title="published.png"]')).not.toBeNull();
    await openFile('published.png');
    expect(container.textContent).toContain('Pull Requests · #42');
    expect(container.textContent).toContain('Content of this file cannot be viewed.');
    const prRequest = requests.find((url) => url.pathname === '/api/walkthrough/pr-diff');
    expect(JSON.parse(prRequest?.searchParams.get('source') ?? '')).toEqual({ kind: 'pr', number: 42, sourceRepo: { owner: 'upstream', repo: 'project' } });
    expect(prRequest?.searchParams.get('accountId')).toBe(ACCOUNT_ID);
    expect(prRequest?.searchParams.get('repositoryId')).toBe('repo');
    expect(requests.filter((url) => url.pathname === '/api/git/file-diff')).toHaveLength(0);

    await act(async () => { seed('/repo', { ...status, isClean: false, files: [{ path: 'working.png', index: 'M', working_dir: ' ' }] }); });
    initialDiff = { path: 'working.png', staged: true };
    await render();
    expect(container.querySelector('h2')?.textContent).toBe('working.png');
    const workingRequest = [...requests].reverse().find((url) => url.pathname === '/api/git/file-diff');
    expect(workingRequest?.searchParams.get('staged')).toBe('true');
    await click('[aria-label="Back"]');
    expect(container.querySelector('[aria-label="Select change mode"]')?.textContent).toBe('Changes');
    expect(container.querySelector('[aria-label="Publish"]')).not.toBeNull();
    expect(checkoutControl()).toBeDefined();

    // A working-tree pure rename reads as one too, from its equal file versions.
    await act(async () => { seed('/repo', { ...status, isClean: false, files: [{ path: 'docs/moved.md', previousPath: 'docs/orig.md', index: 'R', working_dir: ' ' }] }); });
    initialDiff = { path: 'docs/moved.md', staged: true };
    await render();
    expect(container.textContent).toContain('Renamed from docs/orig.md — content unchanged');
    const workingRenameRequest = [...requests].reverse().find((url) => url.pathname === '/api/git/file-diff');
    expect(workingRenameRequest?.searchParams.get('previousPath')).toBe('docs/orig.md');
    await click('[aria-label="Back"]');

    // A nested-repository answer must not outlive the read that produced it.
    await act(async () => { seed('/repo', { ...status, isClean: false, files: [{ path: 'nested/', index: '?', working_dir: '?' }] }); });
    initialDiff = { path: 'nested/', staged: false };
    await render();
    expect(container.textContent).toContain('Separate Git repository');
    await click('[aria-label="Back"]');
    nestedIsRepository = false;
    initialDiff = { path: 'nested/', staged: false };
    await render();
    expect(container.querySelector('h2')?.textContent).toBe('nested');
    expect(container.textContent).not.toContain('Separate Git repository');
    expect(container.textContent).toContain('Content of this file cannot be viewed.');
    await click('[aria-label="Back"]');
    await act(async () => { seed('/repo', { ...status, isClean: false, files: [{ path: 'working.png', index: 'M', working_dir: ' ' }] }); });

    await chooseMode('Branch');
    initialDiff = { path: 'working.png', staged: true };
    await render();
    expect(container.querySelector('h2')?.textContent).toBe('working.png');

    await act(async () => { seed('/repo-two'); });
    directory = '/repo-two';
    await render();
    expect(container.querySelector('[aria-label="Select change mode"]')?.textContent).toBe('Changes');
    expect(container.querySelector('h2')).toBeNull();
    expect(requests.some((url) => url.pathname === '/api/git/file-diff' && url.searchParams.get('directory') === '/repo-two')).toBe(false);
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
  // One scenario loads the Changes surface and walks every mode in happy-dom.
  // It takes about a second on an idle machine, but the full suite runs four
  // test processes at once, and there it crossed the 5 second default on Windows.
}, 30_000);

test('mobile Changes offers Branch without a recorded base and keeps its picker open', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const requests: URL[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/fs/home' || url.pathname === '/api/session-folders') return new Promise<Response>(() => {});
    requests.push(url);
    switch (url.pathname) {
      case '/api/git/remotes': return Response.json([]);
      case '/api/git/identities': return Response.json([]);
      case '/api/git/global-identity': return Response.json(null);
      case '/api/git/branch-base': return Response.json({ base: null });
      case '/api/git/branches': return Response.json({ all: ['feature', 'main', 'remotes/origin/main'], current: 'feature', branches: {}, defaultBranches: {} });
      case '/api/git/range-files': return Response.json({ files: [{ path: 'branch-only.ts', status: 'A' }] });
      case '/api/source-control/binding': return Response.json({
        status: 'bound', revision: 1,
        repository: { supported: true, repositoryId: 'repo-no-base', configRevision: 'rev', bare: false,
          remotes: [{ name: 'origin', fetch: ENDPOINT, push: ENDPOINT }] },
        binding: { repositoryId: 'repo-no-base', configRevision: 'rev', revision: 1, state: 'bound',
          providers: [{ provider: 'github', instance: 'github.com', accountId: ACCOUNT_ID, primaryRemote: 'origin', readiness: 'ready', endpoint: ENDPOINT }],
          remotes: [], auxiliary: [] },
      });
      case '/api/source-control/github/pr/status': return Response.json({ identity: GITHUB, project: UPSTREAM, branch: 'feature', changeRequest: null } satisfies ChangeRequestStatus);
      case '/api/source-control/github/pulls/list': return Response.json({ items: [], page: 1, hasMore: false } satisfies PageResult<ChangeRequest>);
      default: return new Response('{}', { status: 404 });
    }
  }, originalFetch);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  const { getSourceControlAuthKey, useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
  useSourceControlAuthStore.setState({
    entries: { [getSourceControlAuthKey({ provider: 'github', instance: 'github.com' })]: { status: CONNECTED, isLoading: false, hasChecked: true } },
  });
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const servedGitHub = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [servedGitHub], byId: new Map([[servedGitHub.id, servedGitHub]]), status: 'ready', holdsList: true });
  const { MobileChangesPane } = await import('./MobileChangesSurface');
  const apis = createWebAPIs();
  const directory = '/repo-no-base';
  const status: GitStatus = { current: 'feature', tracking: null, ahead: 0, behind: 0, files: [], isClean: true, diffStats: { staged: {}, working: {} } };
  const previousGit = { directories: useGitStore.getState().directories, activeDirectory: useGitStore.getState().activeDirectory };
  useGitStore.getState().setActiveDirectory(directory);
  const previous = useGitStore.getState().getDirectoryState(directory);
  if (!previous) throw new Error('Missing repository state');
  const now = Date.now();
  const directories = new Map(useGitStore.getState().directories);
  directories.set(directory, {
    ...previous, status, isGitRepo: true,
    branches: { all: ['feature', 'main', 'remotes/origin/main'], current: 'feature', branches: {}, defaultBranches: {} },
    log: { all: [], latest: null, total: 0 }, identity: { userName: 'Test Author', userEmail: 'test@example.com' },
    lastStatusFetch: now, lastBranchesFetch: now, lastLogFetch: now, lastIdentityFetch: now, lastRepoCheckAt: now,
  });
  useGitStore.setState({ directories });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const until = async (done: () => boolean) => {
    if (done()) return;
    await new Promise<void>((resolve) => {
      const observer = new MutationObserver(() => {
        if (!done()) return;
        observer.disconnect();
        resolve();
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    });
  };
  try {
    await act(async () => {
      root.render(<SyncProvider sdk={SYNC_SDK} directory={directory}><I18nProvider><RuntimeAPIContext.Provider value={apis}>
        <MobileChangesPane rootDirectory={directory}
          repository={{ rootIsGitRepo: true, gitDirectory: directory, nestedRepos: null, nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: true, unreadable: null }}
          visible />
      </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
    });
    const trigger = container.querySelector<HTMLElement>('[aria-label="Select change mode"]');
    if (!trigger) throw new Error('Missing change mode trigger');
    await act(async () => { trigger.click(); });
    await until(() => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].some((item) => item.textContent === 'Branch'));
    const branchItem = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((item) => item.textContent === 'Branch');
    await act(async () => { branchItem?.click(); });
    await until(() => container.textContent?.includes('Select a base branch') === true);
    expect(container.querySelector('[aria-label="Base branch"]')).not.toBeNull();
    const baseTrigger = container.querySelector<HTMLElement>('[aria-label="Base branch"]');
    await act(async () => { baseTrigger?.click(); });
    await until(() => document.querySelector('[cmdk-item][data-value="refs/heads/main"]') !== null);
    const mainOption = document.querySelector<HTMLElement>('[cmdk-item][data-value="refs/heads/main"]');
    await act(async () => { mainOption?.click(); });
    await until(() => requests.some((url) => url.pathname === '/api/git/range-files' && url.searchParams.get('base') === 'refs/heads/main'));
    await until(() => container.textContent?.includes('branch-only.ts') === true);
  } finally {
    await act(async () => root.unmount());
    useGitStore.setState(previousGit);
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}, 30_000);

const mountWorkingChanges = async (
  files: GitStatus['files'],
  revert: (init: RequestInit | undefined, url: URL) => Promise<Response>,
  readStatus: () => Promise<void> = async () => {},
) => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/fs/home' || url.pathname === '/api/session-folders') return new Promise<Response>(() => {});
    switch (url.pathname) {
      case '/api/git/remotes': return Response.json([]);
      case '/api/git/remote-url': return Response.json({ url: null });
      case '/api/git/branches': return Response.json({ all: ['feature', 'main'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } });
      case '/api/git/status':
        await readStatus();
        return Response.json({ current: 'feature', tracking: null, ahead: 0, behind: 0, files: [], isClean: true, diffStats: { staged: {}, working: {} } });
      case '/api/git/file-diff': return Response.json({ path: url.searchParams.get('path'), original: '', modified: '', isBinary: true });
      case '/api/git/revert': return revert(init, url);
      case '/api/source-control/binding': return Response.json({ revision: 1, repository: { supported: true, repositoryId: 'repo', configRevision: 'rev', bare: false, remotes: [] }, binding: null });
      default: throw new Error(`Unexpected request ${url.pathname}`);
    }
  }, originalFetch);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  // Change-request diffs exist only for providers the server serves.
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const servedGitHub = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [servedGitHub], byId: new Map([[servedGitHub.id, servedGitHub]]), status: 'ready', holdsList: true });
  const { MobileChangesPane } = await import('./MobileChangesSurface');
  const apis = createWebAPIs();
  const dirtyStatus: GitStatus = {
    current: 'feature', tracking: null, ahead: 0, behind: 0, isClean: false,
    files,
    diffStats: { staged: {}, working: {} },
  };
  useGitStore.getState().setActiveDirectory('/repo');
  const previous = useGitStore.getState().getDirectoryState('/repo');
  if (!previous) throw new Error('Missing repository state');
  const now = Date.now();
  const directories = new Map(useGitStore.getState().directories);
  directories.set('/repo', {
    ...previous, status: dirtyStatus, isGitRepo: true, isLoadingStatus: false,
    branches: { all: ['feature', 'main'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } },
    log: { all: [], latest: null, total: 0 }, identity: { userName: 'Test Author', userEmail: 'test@example.com' },
    lastStatusFetch: now, lastBranchesFetch: now, lastLogFetch: now, lastIdentityFetch: now, lastRepoCheckAt: now,
  });
  useGitStore.setState({ directories });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const unmount = async () => {
    await act(async () => root.unmount());
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
  try {
    await act(async () => {
      root.render(<SyncProvider sdk={SYNC_SDK} directory="/repo"><I18nProvider><RuntimeAPIContext.Provider value={apis}>
        <MobileChangesPane rootDirectory="/repo"
          repository={{ rootIsGitRepo: true, gitDirectory: '/repo', nestedRepos: null, nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: true, unreadable: null }}
          visible />
      </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
    });
  } catch (error) {
    await unmount();
    throw error;
  }
  return { container, unmount };
};

// Revert All used to launch one POST /api/git/revert per changed path at once.
// The server serializes reverts per repository, so the extra requests only hold
// browser connections away from reads. This drives the real Changes surface and
// counts transport calls in flight at the fetch boundary.
test('bounds Revert All fan-out to two in-flight revert requests', async () => {
  const files = Array.from({ length: 8 }, (_, index) => `src/file-${index}.ts`);
  let revertCalls = 0;
  let activeReverts = 0;
  let peakReverts = 0;
  let releaseReverts: () => void = () => {};
  const revertGate = new Promise<void>((resolve) => { releaseReverts = () => resolve(); });
  const { container, unmount } = await mountWorkingChanges(files.map((path) => ({ path, index: ' ', working_dir: 'M' })), async () => {
    revertCalls += 1;
    activeReverts += 1;
    peakReverts = Math.max(peakReverts, activeReverts);
    await revertGate;
    activeReverts -= 1;
    return Response.json({ success: true });
  });
  try {
    const revertAll = [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Revert all');
    if (!revertAll) throw new Error('Missing Revert all');
    await act(async () => { revertAll.click(); });
    const confirm = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => button.textContent?.trim() === 'Revert all');
    if (!confirm) throw new Error('Missing Revert all confirmation');
    await act(async () => { confirm.click(); });
    // Two paths hold the only in-flight slots; the other six wait for one.
    expect(revertCalls).toBe(2);
    expect(peakReverts).toBeLessThanOrEqual(2);
    await act(async () => { releaseReverts(); });
    expect(revertCalls).toBe(files.length);
    expect(peakReverts).toBeLessThanOrEqual(2);
    expect(container.textContent).not.toContain('Revert all');
  } finally {
    await unmount();
  }
}, 30_000);

// The phone can switch to another saved server while Revert all waits on its
// reverts or on the status read after them. The batch belongs to the server it
// was confirmed on, so the new server gets none of its reverts and no result.
for (const stage of ['reverts', 'status read'] as const) test(`a server switch during Revert All's ${stage} sends the new server no revert and shows no result`, async () => {
  const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { toast } = await import('@/components/ui');
  const files = Array.from({ length: 8 }, (_, index) => `src/file-${index}.ts`);
  const revertOrigins: string[] = [];
  const reverts = deferred<void>();
  const statusRead = deferred<void>();
  const status = deferred<void>();
  const { container, unmount } = await mountWorkingChanges(files.map((path) => ({ path, index: ' ', working_dir: 'M' })), async (_init, url) => {
    revertOrigins.push(url.origin);
    await reverts.promise;
    return Response.json({ success: true });
  }, async () => {
    statusRead.resolve();
    await status.promise;
  });
  const success = spyOn(toast, 'success').mockImplementation(() => 'toast');
  const switchServer = () => act(async () => { switchRuntimeEndpoint({ apiBaseUrl: 'http://other-server.test', runtimeKey: 'server:other', clientToken: null }); });
  try {
    const revertAll = [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Revert all');
    if (!revertAll) throw new Error('Missing Revert all');
    await act(async () => { revertAll.click(); });
    const confirm = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => button.textContent?.trim() === 'Revert all');
    if (!confirm) throw new Error('Missing Revert all confirmation');
    await act(async () => { confirm.click(); });
    expect(revertOrigins).toEqual(['http://localhost', 'http://localhost']);
    if (stage === 'reverts') await switchServer();
    await act(async () => { reverts.resolve(); });
    if (stage === 'status read') {
      await act(async () => { await statusRead.promise; });
      await switchServer();
    }
    await act(async () => { status.resolve(); });
    expect(revertOrigins).toEqual(Array(stage === 'reverts' ? 2 : 8).fill('http://localhost'));
    expect(success).not.toHaveBeenCalled();
  } finally {
    success.mockRestore();
    await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null }); });
    await unmount();
  }
}, 30_000);

// The phone can switch away and come back while its first reverts are still
// out. The queued paths stay unsent, and once the reverts already sent have
// answered, the first server's status is read again so the pane is usable,
// also when reselecting the repository starts a background read meanwhile.
for (const losesReply of [false, true]) test(`returning during Revert All leaves the first server usable ${losesReply ? 'after the relay reply is lost' : 'after the replies arrive'}`, async () => {
  const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { useGitStore } = await import('@/stores/useGitStore');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const files = Array.from({ length: 8 }, (_, index) => `src/file-${index}.ts`);
  const homeKey = getRuntimeKey();
  const revertOrigins: string[] = [];
  const reverts = deferred<void>();
  const status = deferred<void>();
  const changed = files.map((path) => ({ path, index: ' ', working_dir: 'M' }));
  let holdStatus = false;
  let heldStatusReads = 0;
  const { container, unmount } = await mountWorkingChanges(changed, async (_init, url) => {
    revertOrigins.push(url.origin);
    await reverts.promise;
    if (losesReply) throw markAmbiguousTransportFailure(new Error('relay tunnel closed'));
    return Response.json({ success: true });
  }, async () => {
    if (!holdStatus) return;
    heldStatusReads += 1;
    await status.promise;
  });
  const checkouts: string[] = [];
  const serve = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/git/checkout') checkouts.push(url.origin);
    if (losesReply && url.pathname === '/api/git/status') {
      if (!url.searchParams.has('afterIndexWrites')) {
        return Response.json({ current: 'feature', tracking: null, ahead: 0, behind: 0, files: changed, isClean: false });
      }
      expect(url.origin).toBe('http://localhost');
      heldStatusReads += 1;
      await status.promise;
    }
    return serve(input, init);
  }, serve);
  const git = createWebAPIs().git;
  const loading = () => useGitStore.getState().directories.get('/repo')?.isLoadingStatus;
  const control = (text: string) => [...container.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.textContent?.trim() === text);
  // The sync controls wait for the repository binding before they start.
  const untilUsable = async () => {
    for (let frame = 0; frame < 100 && (loading() || control('Publish')?.disabled); frame += 1) {
      await act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))); });
    }
    expect([control('feature')?.disabled, control('Publish')?.disabled]).toEqual([false, false]);
  };
  try {
    await untilUsable();
    const revertAll = [...container.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Revert all');
    if (!revertAll) throw new Error('Missing Revert all');
    await act(async () => { revertAll.click(); });
    const confirm = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => button.textContent?.trim() === 'Revert all');
    if (!confirm) throw new Error('Missing Revert all confirmation');
    await act(async () => { confirm.click(); });
    expect(revertOrigins).toEqual(['http://localhost', 'http://localhost']);
    await act(async () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'http://other-server.test', runtimeKey: 'server:phone-away', clientToken: null });
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    });
    expect(getRuntimeKey()).toBe(homeKey);
    const readStatus = () => useGitStore.getState().fetchStatus('/repo', git, { force: true });
    if (losesReply) {
      await act(async () => { await readStatus(); });
      expect(useGitStore.getState().getDirectoryState('/repo')?.status?.files).toHaveLength(files.length);
    } else {
      holdStatus = true;
      await act(async () => { void readStatus(); });
      expect(heldStatusReads).toBe(1);
      expect(loading()).toBe(true);
    }
    await act(async () => { reverts.resolve(); });
    expect(heldStatusReads).toBe(losesReply ? 1 : 2);
    // Reselecting the repository starts the repository list's forced silent read, which takes over from the repair read.
    await act(async () => { void useGitStore.getState().fetchStatus('/repo', git, { silent: true, throwOnError: true, force: true }); });
    expect([control('feature')?.disabled, control('Publish')?.disabled]).toEqual([true, true]);
    await act(async () => { status.resolve(); });
    await untilUsable();
    expect(loading()).toBe(false);
    expect(container.querySelector('button[aria-label^="Revert changes in "]')).toBeNull();
    expect(revertOrigins).toEqual(['http://localhost', 'http://localhost']);
    expect(checkouts).toEqual([]);
  } finally {
    status.resolve();
    await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null }); });
    await unmount();
  }
}, 30_000);

const lateSteps = [
  { step: "Revert and switch's reverts", held: '/api/git/revert', action: 'Revert and switch' },
  { step: "Revert and switch's checkout", held: '/api/git/checkout', action: 'Revert and switch' },
  { step: "Revert and switch's failed checkout", held: '/api/git/checkout', action: 'Revert and switch', fails: true },
  { step: "Commit and switch's commit", held: '/api/git/commit', action: 'Commit and switch' },
  { step: "Commit and switch's status refresh", held: '/api/git/status', action: 'Commit and switch' },
] as const;
for (const { step, held, action, ...outcome } of lateSteps) test(`an answer to ${step} after a server switch sends the new server nothing and shows no result`, async () => {
  const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { toast } = await import('@/components/ui');
  const files = Array.from({ length: 8 }, (_, index) => `src/file-${index}.ts`);
  const answer = deferred<void>();
  let heldCalls = 0;
  const { container, unmount } = await mountWorkingChanges(files.map((path) => ({ path, index: ' ', working_dir: 'M' })), async () => Response.json({ success: true }));
  const requests: URL[] = [];
  const serve = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    requests.push(url);
    if (url.pathname === held) {
      heldCalls += 1;
      await answer.promise;
    }
    if (url.pathname === '/api/git/checkout') return 'fails' in outcome ? Response.json({ error: 'Checkout failed' }, { status: 500 }) : Response.json({ success: true, branch: 'main' });
    if (url.pathname === '/api/git/commit') return Response.json({ success: true, commit: 'abc', branch: 'feature', summary: { changes: 8, insertions: 8, deletions: 0 } });
    return serve(input, init);
  }, serve);
  const shown = [spyOn(toast, 'success').mockImplementation(() => 'toast'), spyOn(toast, 'error').mockImplementation(() => 'toast')];
  const dialogButton = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => (button.textContent?.trim() || button.getAttribute('aria-label')) === label);
  try {
    const branchButton = [...container.querySelectorAll<HTMLElement>('button')].find((button) => button.textContent?.trim() === 'feature');
    if (!branchButton) throw new Error('Missing branch selector');
    await act(async () => { branchButton.click(); });
    const mainRow = [...document.querySelectorAll<HTMLElement>('button, [role="option"]')].find((row) => row.textContent?.trim() === 'main');
    if (!mainRow) throw new Error('Missing main branch row');
    await act(async () => { mainRow.click(); });
    if (action === 'Commit and switch') {
      const message = document.querySelector<HTMLInputElement>('[role="dialog"] input');
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(message, 'Save changes');
        message?.dispatchEvent(new Event('input', { bubbles: true }));
      });
    }
    const confirm = dialogButton(action);
    if (!confirm) throw new Error(`Missing ${action}`);
    await act(async () => { confirm.click(); });
    expect(heldCalls).toBeGreaterThan(0);
    await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: 'http://other-server.test', runtimeKey: 'server:other', clientToken: null }); });
    const toastsBefore = shown.map((spy) => spy.mock.calls.length);
    const sent = requests.length;
    await act(async () => { answer.resolve(); });
    expect(requests.slice(sent).filter((url) => url.origin === 'http://other-server.test' && url.pathname.startsWith('/api/git/')).map((url) => url.pathname)).toEqual([]);
    expect(shown.flatMap((spy, index) => spy.mock.calls.slice(toastsBefore[index]))).toEqual([]);
  } finally {
    shown.forEach((spy) => spy.mockRestore());
    await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null }); });
    await unmount();
  }
}, 30_000);

test('a branch created after a server switch sends no checkout and shows no result', async () => {
  const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { toast } = await import('@/components/ui');
  const answer = deferred<void>();
  const { container, unmount } = await mountWorkingChanges([{ path: 'src/file-0.ts', index: ' ', working_dir: 'M' }], async () => Response.json({ success: true }));
  const requests: string[] = [];
  const serve = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    requests.push(`${init?.method ?? 'GET'} ${pathname}`);
    if (pathname === '/api/git/branches' && init?.method === 'POST') return answer.promise.then(() => Response.json({ success: true, branch: 'topic' }));
    return pathname === '/api/git/checkout' ? Response.json({ success: true, branch: 'topic' }) : serve(input, init);
  }, serve);
  const shown = [spyOn(toast, 'success').mockImplementation(() => 'toast'), spyOn(toast, 'error').mockImplementation(() => 'toast')];
  const name = () => document.querySelector<HTMLInputElement>('input[placeholder="New branch name"]');
  try {
    await act(async () => { [...container.querySelectorAll<HTMLElement>('button')].find((button) => button.textContent?.trim() === 'feature')?.click(); });
    await act(async () => { [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((row) => row.textContent?.trim() === 'Create new branch...')?.click(); });
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(name(), 'topic');
      name()?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => { document.querySelector<HTMLElement>('button[aria-label="Create"]')?.click(); });
    expect(requests).toContain('POST /api/git/branches');
    await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: 'http://other-server.test', runtimeKey: 'server:other', clientToken: null }); });
    const sent = requests.length;
    await act(async () => { answer.resolve(); });
    expect({ requests: requests.slice(sent).filter((request) => request.includes(' /api/git/')), toasts: shown.flatMap((spy) => spy.mock.calls) }).toEqual({ requests: [], toasts: [] });
  } finally {
    shown.forEach((spy) => spy.mockRestore());
    answer.resolve();
    await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null }); });
    await unmount();
  }
}, 30_000);

// Both files show under Staged and under Changes. The row leaves the conflict
// check to the server's live index: the status shown here can predate a staged
// resolution, so it never asks for the staged version to go.
test('a Changes row revert asks the server to keep what is staged, conflicted or not', async () => {
  for (const [index, working] of [['M', 'M'], ['U', 'U']]) {
    const reverts: unknown[] = [];
    const { container, unmount } = await mountWorkingChanges([{ path: 'notes.txt', index, working_dir: working }], async (init) => {
      reverts.push(JSON.parse(String(init?.body)));
      return Response.json({ success: true });
    });
    try {
      // Only the Changes row offers a revert; the Staged row does not.
      const revertRow = [...container.querySelectorAll<HTMLElement>('button[aria-label="Revert changes in notes.txt"]')];
      expect(revertRow).toHaveLength(1);
      await act(async () => { revertRow[0].click(); });
      const confirm = [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((button) => button.textContent?.trim() === 'Revert file');
      if (!confirm) throw new Error('Missing Revert file confirmation');
      await act(async () => { confirm.click(); });
      expect(reverts).toEqual([{ path: 'notes.txt', scope: 'unstaged' }]);
    } finally {
      await unmount();
    }
  }
}, 30_000);

// The desktop Diff view computes the last turn's changes on request from the
// session's snapshots. The mobile Changes surface mirrors it: a Last turn scope
// in the selector, a fetch keyed on the current session, and a read-only list
// whose status letters and counts come from the turn diff rather than from git.
test('mobile changes last turn scope lists the turn diffs, opens one, and shows the empty copy', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  const status: GitStatus = { current: 'feature', tracking: null, ahead: 0, behind: 0, files: [{ path: 'src/working.png', index: ' ', working_dir: 'M' }], isClean: false, diffStats: { staged: {}, working: {} } };
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/fs/home' || url.pathname === '/api/session-folders') return new Promise<Response>(() => {});
    switch (url.pathname) {
      case '/api/git/remotes': return Response.json([]);
      case '/api/git/identities': return Response.json([]);
      case '/api/git/global-identity': return Response.json(null);
      case '/api/git/remote-url': return Response.json({ url: null });
      case '/api/git/branch-base': return Response.json({ base: null });
      case '/api/git/status': return Response.json(status);
      case '/api/git/branches': return Response.json({ all: ['feature', 'main'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } });
      case '/api/source-control/binding': return Response.json({
        status: 'bound', revision: 1,
        repository: { supported: true, repositoryId: 'repo', configRevision: 'rev', bare: false,
          remotes: [{ name: 'origin', fetch: ENDPOINT, push: ENDPOINT }] },
        binding: { repositoryId: 'repo', configRevision: 'rev', revision: 1, state: 'bound',
          providers: [{ provider: 'github', instance: 'github.com', accountId: ACCOUNT_ID, primaryRemote: 'origin', readiness: 'ready', endpoint: ENDPOINT }],
          remotes: [], auxiliary: [] },
      });
      default: return Response.json({});
    }
  }, originalFetch);

  const turnDiffs = spyOn(opencodeClient, 'getSessionTurnDiff').mockResolvedValue([
    { file: 'src/added.ts', status: 'added', additions: 1, deletions: 0,
      patch: 'diff --git a/src/added.ts b/src/added.ts\nindex 1111111..2222222 100644\nBinary files a/src/added.ts and b/src/added.ts differ\n' },
    { file: 'src/modified.ts', status: 'modified', additions: 1, deletions: 1,
      patch: 'diff --git a/src/modified.ts b/src/modified.ts\nindex 3333333..4444444 100644\nBinary files a/src/modified.ts and b/src/modified.ts differ\n' },
  ]);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  // Change-request diffs exist only for providers the server serves.
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const servedGitHub = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [servedGitHub], byId: new Map([[servedGitHub.id, servedGitHub]]), status: 'ready', holdsList: true });
  const { MobileChangesPane } = await import('./MobileChangesSurface');
  const webApis = createWebAPIs();
  // The chip's way to Changes reads status and the file through these, not through this test's fetch.
  const apis = { ...webApis, git: { ...webApis.git,
    getGitStatus: async () => status,
    getGitFileDiff: async (_directory: string, { path }: { path: string }) => ({ path, original: '', modified: '', isBinary: true, submodule: null }),
  } };
  useGitStore.getState().setActiveDirectory('/repo');
  const previous = useGitStore.getState().getDirectoryState('/repo');
  if (!previous) throw new Error('Missing repository state');
  const now = Date.now();
  const directories = new Map(useGitStore.getState().directories);
  directories.set('/repo', {
    ...previous, status, isGitRepo: true,
    branches: { all: ['feature', 'main'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } },
    log: { all: [], latest: null, total: 0 }, identity: { userName: 'Test Author', userEmail: 'test@example.com' },
    lastStatusFetch: now, lastBranchesFetch: now, lastLogFetch: now, lastIdentityFetch: now, lastRepoCheckAt: now,
  });
  useGitStore.setState({ directories });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const click = async (selector: string) => {
    const element = document.querySelector<HTMLElement>(selector);
    if (!element) throw new Error(`Missing ${selector}`);
    await act(async () => { element.click(); });
  };
  const chooseMode = async (label: string) => {
    await click('[aria-label="Select change mode"]');
    const option = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((element) => element.textContent === label);
    if (!option) throw new Error(`Missing mode ${label}`);
    await act(async () => { option.click(); });
  };
  const openFile = async (path: string) => {
    // A renamed row names both sides (`old → new`), so match on the destination.
    const button = [...container.querySelectorAll('[title]')]
      .find((node) => {
        const title = node.getAttribute('title') ?? '';
        return title === path || title.endsWith(` \u2192 ${path}`);
      })
      ?.closest('button');
    if (!button) throw new Error(`Missing file ${path}`);
    await act(async () => { button.click(); });
  };
  const renderPane = (initialDiff: MobileChangesInitialDiff | null, rootDirectory = '/repo') => act(async () => {
    root.render(<SyncProvider sdk={SYNC_SDK} directory="/repo"><I18nProvider><RuntimeAPIContext.Provider value={apis}>
      <MobileChangesPane rootDirectory={rootDirectory}
        repository={{ rootIsGitRepo: true, gitDirectory: rootDirectory, nestedRepos: null, nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: true, unreadable: null }}
        visible initialDiff={initialDiff} />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  try {
    await renderPane(null);
    await act(async () => { useSessionUIStore.setState({ currentSessionId: 'ses_turn' }); });
    // The selector offers Last turn and choosing it asks the client for the turn.
    await chooseMode('Last turn');
    expect(turnDiffs.mock.calls[0]).toEqual(['ses_turn', { directory: '/repo' }]);
    expect(container.querySelector('[title="src/added.ts"]')).not.toBeNull();
    expect(container.querySelector('[title="src/modified.ts"]')).not.toBeNull();
    // Status letters and counts are the turn diff's, not the working tree's.
    const added = container.querySelector('[title="src/added.ts"]')?.closest('button');
    const modified = container.querySelector('[title="src/modified.ts"]')?.closest('button');
    expect(added?.textContent).toContain('A');
    expect(added?.textContent).toContain('+1');
    expect(modified?.textContent).toContain('M');
    expect(modified?.textContent).toContain('+1 −1');
    await openFile('src/added.ts');
    expect(container.querySelector('h2')?.textContent).toBe('added.ts');
    expect(container.textContent).toContain('Last turn');
    expect(container.textContent).toContain('Content of this file cannot be viewed.');
    await click('[aria-label="Back"]');
    // An empty turn renders the desktop's empty copy rather than a blank list.
    turnDiffs.mockResolvedValue([]);
    await chooseMode('Changes');
    await chooseMode('Last turn');
    expect(container.textContent).toContain('No last turn changes to display');
    // A failed read says so with a retry instead of claiming the turn was empty.
    turnDiffs.mockRejectedValue(new Error('snapshot unavailable'));
    await chooseMode('Changes');
    await chooseMode('Last turn');
    expect(container.textContent).toContain('Failed to load diff');
    expect(container.textContent).toContain('snapshot unavailable');
    expect(container.textContent).not.toContain('No last turn changes to display');
    turnDiffs.mockResolvedValue([
      { file: 'src/retried.ts', status: 'modified', additions: 2, deletions: 0,
        patch: 'diff --git a/src/retried.ts b/src/retried.ts\nindex 5555555..6666666 100644\nBinary files a/src/retried.ts and b/src/retried.ts differ\n' },
    ]);
    const retry = [...container.querySelectorAll('button')].find((button) => button.textContent === 'Retry');
    if (!retry) throw new Error('Missing Retry');
    await act(async () => { retry.click(); });
    expect(container.querySelector('[title="src/retried.ts"]')).not.toBeNull();
    // A chip's file opens from Last turn when the turn has it.
    await renderPane({ path: '/repo/src/retried.ts', staged: false, scope: 'turn' });
    expect(container.querySelector('h2')?.textContent).toBe('retried.ts');
    expect(container.textContent).toContain('Last turn');
    // A historical chip selects the snapshot belonging to its user turn.
    turnDiffs.mockResolvedValue([
      { file: 'src/older.ts', status: 'modified', additions: 2, deletions: 1,
        patch: 'diff --git a/src/older.ts b/src/older.ts\nindex 1111111..2222222 100644\nBinary files a/src/older.ts and b/src/older.ts differ\n' },
    ]);
    const olderChip: MobileChangesInitialDiff = { path: '/repo/src/older.ts', staged: false, scope: 'turn', turnId: 'user-older', sessionId: 'ses_pinned', directory: '/repo' };
    await renderPane(olderChip);
    expect(turnDiffs.mock.calls.some(([id, options]) => id === 'ses_pinned' && options?.from === 'user-older' && options.directory === '/repo')).toBe(true);
    expect(container.querySelector('h2')?.textContent).toBe('older.ts');
    expect(container.textContent).toContain('Earlier turn');
    expect(container.querySelector('[title="src/retried.ts"]')).toBeNull();
    await click('[aria-label="Back"]');
    // Another project on screen drops the older turn with its folder; the
    // request stays consumed, so nothing pins the pane back to it.
    await renderPane(olderChip, '/other');
    await renderPane(olderChip);
    expect(container.querySelector('[aria-label="Select change mode"]')?.textContent).toBe('Changes');
    // A new click on the chip selects that turn again.
    await renderPane({ ...olderChip });
    expect(container.querySelector('h2')?.textContent).toBe('older.ts');
    await click('[aria-label="Back"]');
    const callsBeforeLastTurn = turnDiffs.mock.calls.length;
    await chooseMode('Last turn');
    expect(turnDiffs.mock.calls.slice(callsBeforeLastTurn).some(([id, options]) => id === 'ses_turn' && !options?.from)).toBe(true);
    expect(container.querySelector('[aria-label="Select change mode"]')?.textContent).toBe('Last turn');
    // Without the file the same request lands on Changes, on that file, also
    // when the chip came from another chat than the one on screen.
    await renderPane({ path: '/repo/src/working.png', staged: false, scope: 'turn', turnId: 'user-older', sessionId: 'ses_pinned', directory: '/repo' });
    expect(container.querySelector('h2')?.textContent).toBe('working.png');
    expect(container.textContent).not.toContain('Last turn');
    await click('[aria-label="Back"]');
    expect(container.querySelector('[aria-label="Select change mode"]')?.textContent).toBe('Changes');
  } finally {
    await act(async () => root.unmount());
    turnDiffs.mockRestore();
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}, 30_000);


// The turn fetch is async, so the scope's first paint happens before any effect
// can flip a loading flag. The list must decide loading during render instead of
// showing the empty copy, which is only correct once a fetch has settled.
test('mobile changes last turn scope paints loading before the turn fetch settles', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  const status: GitStatus = { current: 'feature', tracking: null, ahead: 0, behind: 0, files: [], isClean: true, diffStats: { staged: {}, working: {} } };
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/fs/home' || url.pathname === '/api/session-folders') return new Promise<Response>(() => {});
    switch (url.pathname) {
      case '/api/git/remotes': return Response.json([]);
      case '/api/git/identities': return Response.json([]);
      case '/api/git/global-identity': return Response.json(null);
      case '/api/git/remote-url': return Response.json({ url: null });
      case '/api/git/branch-base': return Response.json({ base: null });
      case '/api/git/status': return Response.json(status);
      case '/api/git/branches': return Response.json({ all: ['feature', 'main'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } });
      case '/api/source-control/binding': return Response.json({ status: 'unbound', revision: 1, repository: { supported: true, repositoryId: 'repo', configRevision: 'rev', bare: false, remotes: [] } });
      default: return Response.json({});
    }
  }, originalFetch);

  let releaseTurn: (files: FileDiffInfo[]) => void = () => {};
  const pendingTurn = new Promise<FileDiffInfo[]>((resolve) => { releaseTurn = resolve; });
  const turnDiffs = spyOn(opencodeClient, 'getSessionTurnDiff').mockImplementation(() => pendingTurn);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  // Change-request diffs exist only for providers the server serves.
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const servedGitHub = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [servedGitHub], byId: new Map([[servedGitHub.id, servedGitHub]]), status: 'ready', holdsList: true });
  const { MobileChangesPane } = await import('./MobileChangesSurface');
  const apis = createWebAPIs();
  useGitStore.getState().setActiveDirectory('/repo');
  const previous = useGitStore.getState().getDirectoryState('/repo');
  if (!previous) throw new Error('Missing repository state');
  const now = Date.now();
  const directories = new Map(useGitStore.getState().directories);
  directories.set('/repo', {
    ...previous, status, isGitRepo: true,
    branches: { all: ['feature', 'main'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } },
    log: { all: [], latest: null, total: 0 }, identity: { userName: 'Test Author', userEmail: 'test@example.com' },
    lastStatusFetch: now, lastBranchesFetch: now, lastLogFetch: now, lastIdentityFetch: now, lastRepoCheckAt: now,
  });
  useGitStore.setState({ directories });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const chooseMode = async (label: string) => {
    const trigger = document.querySelector<HTMLElement>('[aria-label="Select change mode"]');
    if (!trigger) throw new Error('Missing mode trigger');
    await act(async () => { trigger.click(); });
    const option = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((element) => element.textContent === label);
    if (!option) throw new Error(`Missing mode ${label}`);
    await act(async () => { option.click(); });
  };
  try {
    await act(async () => {
      root.render(<SyncProvider sdk={SYNC_SDK} directory="/repo"><I18nProvider><RuntimeAPIContext.Provider value={apis}>
        <MobileChangesPane rootDirectory="/repo"
          repository={{ rootIsGitRepo: true, gitDirectory: '/repo', nestedRepos: null, nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: true, unreadable: null }}
          visible />
      </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
    });
    await act(async () => { useSessionUIStore.setState({ currentSessionId: 'ses_turn' }); });
    // The fetch is still in flight here: the first paint must be loading, never
    // the "no changes" copy.
    await chooseMode('Last turn');
    expect(container.textContent).toContain('Loading changes...');
    expect(container.textContent).not.toContain('No last turn changes to display');
    await act(async () => {
      releaseTurn([{ file: 'src/late.ts', status: 'modified', additions: 2, deletions: 1,
        patch: 'diff --git a/src/late.ts b/src/late.ts\nindex 5555555..6666666 100644\nBinary files a/src/late.ts and b/src/late.ts differ\n' }]);
    });
    expect(container.querySelector('[title="src/late.ts"]')).not.toBeNull();
    expect(container.textContent).not.toContain('Loading changes...');
  } finally {
    await act(async () => root.unmount());
    turnDiffs.mockRestore();
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}, 30_000);

// The working list swaps the resolution header for the comparison chrome.
// The nested repository picker has to survive that swap: once auto-selection
// resolves a nested repository there is no other way to switch repositories.
test('names the active repository where the repository picker stood when the project lists more than one, and nothing for a project of one', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const commits: GitLogEntry[] = ['a'].map((letter) => ({
    hash: letter.repeat(40), date: '2026-09-09T09:22:00Z', message: `Commit ${letter}`,
    refs: '', body: '', author_name: 'Test Author', author_email: 'test@example.com',
    filesChanged: 1, insertions: 0, deletions: 0, parents: [],
  }));
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/fs/home' || url.pathname === '/api/session-folders') return new Promise<Response>(() => {});
    switch (url.pathname) {
      case '/api/git/remotes': return Response.json([]);
      case '/api/git/identities': return Response.json([]);
      case '/api/git/global-identity': return Response.json(null);
      case '/api/source-control/binding': return Response.json({
        status: 'bound', revision: 1,
        repository: { supported: true, repositoryId: 'repo', configRevision: 'rev', bare: false,
          remotes: [{ name: 'origin', fetch: ENDPOINT, push: ENDPOINT }] },
        binding: { repositoryId: 'repo', configRevision: 'rev', revision: 1, state: 'bound',
          providers: [], remotes: [], auxiliary: [] },
      });
      case '/api/git/branch-base': return Response.json({ base: null });
      case '/api/git/log': return Response.json({ all: commits, latest: commits[0], total: commits.length });
      default: throw new Error(`Unexpected request ${url.pathname}`);
    }
  }, originalFetch);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  // Change-request diffs exist only for providers the server serves.
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const servedGitHub = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [servedGitHub], byId: new Map([[servedGitHub.id, servedGitHub]]), status: 'ready', holdsList: true });
  const { MobileChangesPane } = await import('./MobileChangesSurface');
  const apis = createWebAPIs();
  const status: GitStatus = { current: 'feature', tracking: null, ahead: 0, behind: 0, files: [], isClean: true, diffStats: { staged: {}, working: {} } };
  const seed = (directory: string) => {
    useGitStore.getState().setActiveDirectory(directory);
    const previous = useGitStore.getState().getDirectoryState(directory);
    if (!previous) throw new Error('Missing repository state');
    const now = Date.now();
    const directories = new Map(useGitStore.getState().directories);
    directories.set(directory, {
      ...previous, status, isGitRepo: true,
      branches: { all: ['feature', 'main'], current: 'feature', branches: {}, defaultBranches: { origin: 'main' } },
      log: { all: commits, latest: commits[0], total: commits.length }, identity: { userName: 'Test Author', userEmail: 'test@example.com' },
      lastStatusFetch: now, lastBranchesFetch: now, lastLogFetch: now, lastIdentityFetch: now, lastRepoCheckAt: now,
    });
    useGitStore.setState({ directories });
  };
  seed('/root/one');
  seed('/repo');
  seed('/repo/sub');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const { deriveProjectRepositories } = await import('@/lib/projectRepositories');
  type Listed = { rootIsGitRepo: boolean; gitDirectory: string; nestedRepos: string[] | null; nestedRepoSelection: string | null; repositoryOptions: string[] | null; repositoriesKnown: boolean };
  const render = (rootDirectory: string, repository: Listed) => act(async () => {
    const listed = deriveProjectRepositories({
      root: rootDirectory, rootIsGitRepo: repository.rootIsGitRepo, nestedRepos: repository.nestedRepos ?? [], completeness: 'complete',
      searchesNested: true, activeDirectory: repository.gitDirectory, failedReads: new Set(),
      stateOf: (directory) => {
        const state = useGitStore.getState().directories.get(directory);
        return state ? { isGitRepo: state.isGitRepo, repoUnreadable: state.repoUnreadable, status: state.status } : undefined;
      },
    });
    root.render(<SyncProvider sdk={SYNC_SDK} directory={rootDirectory}><I18nProvider><RuntimeAPIContext.Provider value={apis}>
      <MobileChangesPane rootDirectory={rootDirectory} repository={{ unreadable: null, ...repository, ...listed }} visible />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  const named = () => container.querySelector('[data-mobile-changes-repository]')?.textContent ?? null;
  const picker = () => container.querySelector('[aria-label="Select a repository..."]');
  try {
    await render('/root', { rootIsGitRepo: false, gitDirectory: '/root/one', nestedRepos: ['/root/one', '/root/two'], nestedRepoSelection: '/root/one', repositoryOptions: ['/root/one', '/root/two'], repositoriesKnown: true });
    expect(named()).toBe('one');
    expect(picker()).toBeNull();

    // A root that is a repository is named itself, with what is nested listed under it.
    await render('/repo', { rootIsGitRepo: true, gitDirectory: '/repo', nestedRepos: ['/repo/sub'], nestedRepoSelection: null, repositoryOptions: ['/repo', '/repo/sub'], repositoriesKnown: true });
    expect(named()).toBe('repo');

    // The nested repository (a submodule) made active is the one named.
    await render('/repo', { rootIsGitRepo: true, gitDirectory: '/repo/sub', nestedRepos: ['/repo/sub'], nestedRepoSelection: '/repo/sub', repositoryOptions: ['/repo', '/repo/sub'], repositoriesKnown: true });
    expect(named()).toBe('sub');
    expect(picker()).toBeNull();

    // A root repository with nothing nested names no repository.
    await render('/repo', { rootIsGitRepo: true, gitDirectory: '/repo', nestedRepos: null, nestedRepoSelection: null, repositoryOptions: null, repositoriesKnown: true });
    expect(named()).toBeNull();
    expect(picker()).toBeNull();
  } finally {
    await act(async () => root.unmount());
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}, 30_000);

type MobileChangesOpenHarness = {
  opened: Array<[string, string]>;
  filesOpened: () => number;
  container: HTMLElement;
  render: (chip: MobileChangesInitialDiff, visible?: boolean, closing?: boolean) => Promise<void>;
  onStatusRead: (read: (() => Promise<GitStatus>) | null) => void;
  onFileRead: (read: (() => Promise<{ path: string; content: string }>) | null) => void;
  deleteFile: (path: string | null) => void;
  unmount: () => Promise<void>;
  finish: () => Promise<void>;
};

const mountMobileChangesOpen = async ({ isGitRepo, discoveryFailed = false }: { isGitRepo: boolean; discoveryFailed?: boolean }): Promise<MobileChangesOpenHarness> => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    Event: dom.Event, CustomEvent: dom.CustomEvent, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  let statusRead: (() => Promise<GitStatus>) | null = null;
  let fileRead: (() => Promise<{ path: string; content: string }>) | null = null;
  let deleted: string | null = null;
  const status: GitStatus = { current: 'main', tracking: null, ahead: 0, behind: 0, files: [{ path: 'src/working-only.ts', index: ' ', working_dir: 'M' }], isClean: false, diffStats: { staged: {}, working: {} } };
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/fs/home' || url.pathname === '/api/session-folders') return new Promise<Response>(() => {});
    switch (url.pathname) {
      case '/api/git/remotes': return Response.json([]);
      case '/api/git/identities': return Response.json([]);
      case '/api/git/global-identity': return Response.json(null);
      case '/api/git/remote-url': return Response.json({ url: null });
      case '/api/git/branch-base': return Response.json({ base: null });
      case '/api/git/status': return Response.json(status);
      case '/api/git/branches': return Response.json({ all: ['main'], current: 'main', branches: {}, defaultBranches: {} });
      default: return Response.json({});
    }
  }, originalFetch);

  // The turn the chip came from lists a different file, so this one falls past
  // the turn scope as well.
  const turnDiffs = spyOn(opencodeClient, 'getSessionTurnDiff').mockResolvedValue([
    { file: 'src/other.ts', status: 'modified', additions: 1, deletions: 0,
      patch: 'diff --git a/src/other.ts b/src/other.ts\nindex 1111111..2222222 100644\nBinary files a/src/other.ts and b/src/other.ts differ\n' },
  ]);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../web/src/api/index');
  const { useGitStore } = await import('@/stores/useGitStore');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { MobileChangesPane } = await import('./MobileChangesSurface');
  const webApis = createWebAPIs();
  const apis = {
    ...webApis,
    git: {
      ...webApis.git,
      getGitStatus: async () => statusRead ? statusRead() : status,
      getGitFileDiff: async (_directory: string, { path }: { path: string }) => ({ path, original: '', modified: '', isBinary: true, submodule: null }),
    },
    files: {
      ...webApis.files,
      statFile: async (path: string) => {
        if (path === deleted) throw new Error('File not found');
        return { path, isFile: true, size: 5 };
      },
      readFile: async (path: string) => fileRead ? fileRead() : { path, content: 'note\n' },
    },
  };
  const opened: Array<[string, string]> = [];
  let filesOpened = 0;
  const originalOpen = useUIStore.getState().openContextFile;
  useUIStore.setState({ openContextFile: (directory: string, filePath: string) => { opened.push([directory, filePath]); } });
  useSessionUIStore.setState({ currentSessionId: 'ses_turn' });
  useGitStore.getState().setActiveDirectory('/repo');
  const previous = useGitStore.getState().getDirectoryState('/repo');
  if (!previous) throw new Error('Missing repository state');
  const now = Date.now();
  const directories = new Map(useGitStore.getState().directories);
  directories.set('/repo', {
    ...previous, status: isGitRepo ? status : null, isGitRepo, branches: null, log: { all: [], latest: null, total: 0 },
    identity: null, lastStatusFetch: now - 1000, lastBranchesFetch: now, lastLogFetch: now, lastIdentityFetch: now, lastRepoCheckAt: now,
  });
  useGitStore.setState({ directories });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = async (chip: MobileChangesInitialDiff, visible = true, closing = false) => {
    await act(async () => {
      const { DedicatedMobileAppProvider } = await import('./mobileAppContext');
      root.render(<SyncProvider sdk={SYNC_SDK} directory="/repo"><I18nProvider><RuntimeAPIContext.Provider value={apis}>
        <DedicatedMobileAppProvider actions={{
          openChanges: () => {}, openFiles: () => { filesOpened += 1; },
          openSourceBoard: () => {}, openPlan: () => {}, openSharedPage: () => {},
        }}>
          <MobileChangesPane rootDirectory="/repo"
            repository={{ rootIsGitRepo: isGitRepo, gitDirectory: isGitRepo ? '/repo' : null, nestedRepos: isGitRepo || discoveryFailed ? null : [], nestedRepoSelection: null,
              repositoryOptions: isGitRepo ? ['/repo'] : null, repositoriesKnown: true, unreadable: null }}
            visible={visible} closing={closing} initialDiff={chip} />
        </DedicatedMobileAppProvider>
      </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
    });
    await act(async () => {});
  };
  const unmount = () => act(async () => root.unmount());
  const finish = async () => {
    await unmount();
    useUIStore.setState({ openContextFile: originalOpen });
    turnDiffs.mockRestore();
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  };
  return {
    opened, filesOpened: () => filesOpened, container, render, unmount, finish,
    onStatusRead: (read) => { statusRead = read; },
    onFileRead: (read) => { fileRead = read; },
    deleteFile: (path) => { deleted = path; },
  };
};

// A chip whose file no repository holds, in a project that is not a repository:
// there is no status entry to land on, so the tap used to end on an empty
// Changes list. It opens the file itself instead, and only brings the Files
// surface forward when the open happened.
test('mobile changes opens the file itself when no repository and no changed list holds it', async () => {
  const harness = await mountMobileChangesOpen({ isGitRepo: false });
  try {
    await harness.render({
      path: '/repo/notes/idea.md', staged: false, scope: 'turn', turnId: 'user-note', sessionId: 'ses_turn', directory: '/repo',
    });
    expect(harness.opened).toEqual([['/repo', '/repo/notes/idea.md']]);
    expect(harness.filesOpened()).toBe(1);

    harness.deleteFile('/repo/notes/gone.md');
    await harness.render({
      path: '/repo/notes/gone.md', staged: false, scope: 'turn', turnId: 'user-note', sessionId: 'ses_turn', directory: '/repo',
    });
    expect(harness.opened).toEqual([['/repo', '/repo/notes/idea.md']]);
    expect(harness.filesOpened()).toBe(1);
  } finally {
    await harness.finish();
  }
}, 30_000);

const ideaChip = (overrides: Partial<MobileChangesInitialDiff> = {}): MobileChangesInitialDiff => ({
  path: '/repo/notes/idea.md', staged: false, scope: 'turn', turnId: 'user-note', sessionId: 'ses_turn', directory: '/repo', ...overrides,
});

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: Error) => void = () => {};
  const promise = new Promise<T>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
};

const expectWorkingList = ({ container, opened, filesOpened }: MobileChangesOpenHarness) => {
  expect(container.querySelector('[aria-label="Select change mode"]')?.textContent).toBe('Changes');
  expect(container.querySelector('[title="src/working-only.ts"]')).not.toBeNull();
  expect(container.querySelector('[title="src/other.ts"]')).toBeNull();
  expect(opened).toEqual([]);
  expect(filesOpened()).toBe(0);
};

test('mobile changes shows the working list when the status read fails or the open is refused', async () => {
  const harness = await mountMobileChangesOpen({ isGitRepo: true });
  try {
    harness.onStatusRead(async () => { throw new Error('Status failed'); });
    await harness.render(ideaChip());
    expectWorkingList(harness);

    harness.onStatusRead(null);
    harness.deleteFile('/repo/notes/gone.md');
    await harness.render(ideaChip({ path: '/repo/notes/gone.md' }));
    expectWorkingList(harness);

    await harness.render(ideaChip({ path: 'idea.md', directory: '/repo/packages/app' }));
    expect(harness.opened).toEqual([['/repo/packages/app', '/repo/packages/app/idea.md']]);
    expect(harness.filesOpened()).toBe(1);
  } finally {
    await harness.finish();
  }
}, 30_000);

test('mobile changes opens a file outside the session folder or the project, and says so when it is gone', async () => {
  const harness = await mountMobileChangesOpen({ isGitRepo: true });
  try {
    harness.deleteFile('/elsewhere/gone.md');
    await harness.render(ideaChip({ path: '/elsewhere/gone.md' }));
    expectWorkingList(harness);

    await harness.render(ideaChip({ path: '/elsewhere/idea.md' }));
    expect(harness.opened).toEqual([['/repo', '/elsewhere/idea.md']]);
    expect(harness.filesOpened()).toBe(1);

    await harness.render(ideaChip({ directory: '/repo/packages/app' }));
    expect(harness.opened.at(-1)).toEqual(['/repo/packages/app', '/repo/notes/idea.md']);
    expect(harness.filesOpened()).toBe(2);
  } finally {
    await harness.finish();
  }
}, 30_000);

test('a failed status read of an older tap does not drop a newer one on the same path', async () => {
  const harness = await mountMobileChangesOpen({ isGitRepo: true });
  const shared = deferred<GitStatus>();
  let reads = 0;
  try {
    harness.onStatusRead(() => { reads += 1; return shared.promise; });
    await harness.render(ideaChip({ turnId: 'user-older' }));
    await harness.render(ideaChip({ turnId: 'user-newer' }));
    expect(reads).toBe(1);
    expect(harness.opened).toEqual([]);

    harness.onStatusRead(null);
    await act(async () => { shared.reject(new Error('Status failed')); });
    expect(harness.opened).toEqual([['/repo', '/repo/notes/idea.md']]);
    expect(harness.filesOpened()).toBe(1);
  } finally {
    await harness.finish();
  }
}, 30_000);

test('a status read the tap started and that fails ends on the working list without another read', async () => {
  const harness = await mountMobileChangesOpen({ isGitRepo: true });
  let reads = 0;
  try {
    harness.onStatusRead(async () => {
      reads += 1;
      harness.onStatusRead(null);
      throw new Error('Status failed');
    });
    await harness.render(ideaChip());
    expect(reads).toBe(1);
    expectWorkingList(harness);
  } finally {
    await harness.finish();
  }
}, 30_000);

test('a chip keeps the discovery error and its Retry when nested repositories could not be read', async () => {
  const harness = await mountMobileChangesOpen({ isGitRepo: false, discoveryFailed: true });
  try {
    await harness.render(ideaChip());
    expect(harness.opened).toEqual([]);
    expect(harness.filesOpened()).toBe(0);
    expect([...harness.container.querySelectorAll('button')].some((button) => button.textContent === 'Retry')).toBe(true);
  } finally {
    await harness.finish();
  }
}, 30_000);

test('a delayed status read opens nothing after Changes is closed', async () => {
  const harness = await mountMobileChangesOpen({ isGitRepo: true });
  const status = deferred<GitStatus>();
  const chip = ideaChip();
  try {
    harness.onStatusRead(() => status.promise);
    await harness.render(chip);
    await harness.render(chip, false);
    await act(async () => { status.reject(new Error('Status failed')); });
    harness.onStatusRead(null);
    await harness.render(chip);
    expectWorkingList(harness);
  } finally {
    await harness.finish();
  }
}, 30_000);

const delayedReads = (['closed', 'closing', 'left', 'unmounted', 'replaced'] as const)
  .flatMap((how) => [{ how, content: 'note\n' }, { how, content: '\u0000\u0001binary' }]);

for (const { how, content } of delayedReads) test(`a delayed ${content.startsWith('note') ? 'readable' : 'binary'} file read opens and shows nothing once the tap is ${how}`, async () => {
  const harness = await mountMobileChangesOpen({ isGitRepo: true });
  const { toast } = await import('@/components/ui');
  const toastError = spyOn(toast, 'error').mockImplementation(() => 'toast');
  const reading = deferred<{ path: string; content: string }>();
  const chip = ideaChip();
  let reads = 0;
  try {
    harness.onFileRead(() => { reads += 1; return reading.promise; });
    await harness.render(chip);
    expect(reads).toBe(1);
    switch (how) {
      case 'closed':
        await harness.render(chip, false);
        await harness.render(chip);
        break;
      case 'closing': await harness.render(chip, true, true); break;
      case 'left': {
        const trigger = harness.container.querySelector<HTMLElement>('[aria-label="Select change mode"]');
        await act(async () => { trigger?.click(); });
        const option = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((element) => element.textContent === 'Changes');
        await act(async () => { option?.click(); });
        break;
      }
      case 'unmounted': await harness.unmount(); break;
      case 'replaced': await harness.render(ideaChip({ path: '/repo/src/working-only.ts' })); break;
    }
    await act(async () => { reading.resolve({ path: chip.path, content }); });
    expect(harness.opened).toEqual([]);
    expect(harness.filesOpened()).toBe(0);
    expect(toastError).not.toHaveBeenCalled();
    if (how === 'closed' || how === 'closing' || how === 'left') expectWorkingList(harness);
    if (how === 'replaced') expect(harness.container.querySelector('h2')?.textContent).toBe('working-only.ts');
  } finally {
    toastError.mockRestore();
    await harness.finish();
  }
}, 30_000);
