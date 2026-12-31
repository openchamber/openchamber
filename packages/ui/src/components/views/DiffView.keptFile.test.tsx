import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { GitStatus } from '@/lib/api/types';
import type {
  SourceControlAuthStatus, SourceControlReadContext, SourceControlUser,
} from '@/lib/source-control/types';

plugin({ name: 'kept-file-worker-url', setup(build) {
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
const STATUS: GitStatus = { current: 'feature', tracking: null, ahead: 0, behind: 0, isClean: false,
  files: [{ path: 'src/changed.ts', index: ' ', working_dir: 'M' }] };
test('a committed file kept for its comment counts neither as changed nor toward the reviewed total', async () => {
  const { container, unmount } = await mountWorkingDiff();
  const filesTotal = () => [...container.querySelectorAll('span')].find((span) => span.textContent === 'Files')?.nextElementSibling?.textContent;
  try {
    await settle(() => Boolean(container.textContent?.includes('committed.ts') && container.textContent.includes('changed.ts')));
    expect(container.textContent).toContain('1 file changed');
    expect(filesTotal()).toBe('1');

    const { useReviewedFilesStore } = await import('@/stores/useReviewedFilesStore');
    const { buildDiffFileFingerprint, reviewedFilesScopeKey } = await import('@/lib/reviewedFiles');
    const { useGitStore } = await import('@/stores/useGitStore');
    const scopeKey = reviewedFilesScopeKey(useGitStore.getState().runtimeKey, '/repo', { kind: 'working-tree', scope: 'working' });
    const changed = { ...STATUS.files[0], insertions: 0, deletions: 0, isNew: false };
    await act(async () => useReviewedFilesStore.getState().markReviewed(scopeKey, changed.path, buildDiffFileFingerprint(changed)));
    expect(filesTotal()).toBe('1/1');
  } finally {
    await unmount();
  }
}, 30_000);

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

async function mountWorkingDiff() {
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
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    return repositoryResponses(url);
  }, originalFetch);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { OpenCode } = await import('@opencode/client');
  const { SyncProvider } = await import('@/sync/sync-context');
  const sdk = OpenCode.make({ baseUrl: 'http://kept.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../browser/src/api/index');
  const { getSourceControlAuthKey, useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
  useSourceControlAuthStore.setState({
    entries: { [getSourceControlAuthKey(CONTEXT)]: { status: CONNECTED, isLoading: false, hasChecked: true } },
  });
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const github = githubLikeDescriptor();
  useSourceControlProviderRegistry.setState({ ordered: [github], byId: new Map([[github.id, github]]), status: 'ready', holdsList: true });
  const { useDirectoryStore } = await import('@/stores/useDirectoryStore');
  useDirectoryStore.setState({ currentDirectory: '/repo' });
  const { DiffView } = await import('./DiffView');
  const { Toaster } = await import('sonner');
  const { changeCommentFields, fileCommentKey } = await import('@/lib/unfinishedComments');
  const { createTextDiffDataFromPatch } = await import('./diffView/diffData');
  const { diffCommentStore, useKeepCommentedDiff, useKeptComments } = await import('./diffView/keptDiffs');
  const patch = '--- a/src/committed.ts\n+++ b/src/committed.ts\n@@ -1 +1 @@\n-old\n+new\n';
  const diff = createTextDiffDataFromPatch('src/committed.ts', patch, 'patch');
  const committed = { path: 'src/committed.ts', index: ' ', working_dir: 'M', insertions: 1, deletions: 1, isNew: false };
  const Commented = () => {
    const comments = useKeptComments('/repo', committed.path, 'tab:all');
    useKeepCommentedDiff(comments?.place ?? null, committed, diff);
    React.useEffect(() => {
      if (!comments) return;
      changeCommentFields(diffCommentStore, fileCommentKey(comments.line.place), () => ({
        fresh: { selection: { start: 1, end: 1, side: 'additions' as const }, text: 'half a thought' }, edits: {},
      }));
    }, [comments]);
    return null;
  };
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<SyncProvider sdk={sdk} directory="/repo"><I18nProvider><RuntimeAPIContext.Provider value={createWebAPIs()}>
      <Commented />
      <DiffView diffScope="all" />
      <Toaster />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      diffCommentStore.setState({ fields: {} });
      (await import('@/contexts/DiffWorkerProvider')).terminateWorkerPoolsForTests();
      globalThis.fetch = originalFetch;
      await dom.happyDOM.abort();
      for (const [name, value] of originals) {
        if (value) Object.defineProperty(globalThis, name, value);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
}
