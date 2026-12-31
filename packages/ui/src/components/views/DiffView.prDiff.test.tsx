import { createHash } from 'node:crypto';
import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { GitStatus } from '@/lib/api/types';
import type {
  ChangeRequest, PageResult, Project, SourceControlAuthStatus, SourceControlIdentity, SourceControlReadContext, SourceControlUser,
} from '@/lib/source-control/types';

// Bun does not implement Vite's worker URL imports.
plugin({ name: 'pr-diff-worker-url', setup(build) {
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
const IDENTITY: SourceControlIdentity = { provider: 'github', instance: 'github.com' };
const PROJECT: Project = { ...IDENTITY, id: 'team/project', owner: 'team', name: 'project', url: 'https://github.com/team/project' };
const PR: ChangeRequest = {
  ...IDENTITY, id: 'team/project#17', number: 17, project: PROJECT, title: 'PR 17',
  url: 'https://github.com/team/project/pull/17', state: 'open', draft: false, base: 'main', head: 'feature-17',
};

const STATUS: GitStatus = { current: 'feature-17', tracking: null, ahead: 0, behind: 0, files: [], isClean: true };

test('the pull request diff on a host without change-request diffs says so and offers no retry', async () => {
  const { container, paths, unmount } = await mountPullRequestDiff(async (url) => {
    // As the server refuses a host without the diff read.
    if (url.pathname.startsWith('/api/walkthrough/')) {
      return Response.json({ error: 'This source control provider does not offer change request walkthroughs', code: 'UNSUPPORTED_WALKTHROUGH_PROVIDER' }, { status: 422 });
    }
    return repositoryResponses(url);
  }, { changeRequestPatch: false });
  try {
    await settle(() => container.textContent?.includes("GitHub doesn't serve pull request diffs") ?? false);
    expect(container.textContent).toContain("GitHub doesn't serve pull request diffs");
    expect(container.textContent).not.toContain('does not offer change request walkthroughs');
    expect([...container.querySelectorAll('button')].map((button) => button.textContent)).not.toContain('Retry');
    // The diff is not asked of the host.
    expect(paths.filter((path) => path.startsWith('/api/walkthrough/'))).toEqual([]);
  } finally {
    await unmount();
  }
}, 30_000);

const ORIGINAL = 'b3JpZ2luYWw=';
const MODIFIED = 'bW9kaWZpZWQ=';
const stored = (base64: string) => `data:application/octet-stream;base64,${base64}`;
const blobId = (base64: string) => {
  const bytes = Buffer.from(base64, 'base64');
  return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
};
const VERSIONS = { original: stored(ORIGINAL), modified: stored(MODIFIED), originalBlob: blobId(ORIGINAL), modifiedBlob: blobId(MODIFIED) };
const INDEX = `index ${blobId(ORIGINAL).slice(0, 7)}..${blobId(MODIFIED).slice(0, 7)} 100644`;
const binaryPatch = (path: string, index = INDEX) => `diff --git a/${path} b/${path}\n${index}\nBinary files a/${path} and b/${path} differ\n`;
const SVG_PATCH = `diff --git a/logo.svg b/logo.svg\n${INDEX}\n--- a/logo.svg\n+++ b/logo.svg\n@@ -1 +1 @@\n-<svg>old</svg>\n+<svg>new</svg>\n`;

// Opens every file of a pull request with this patch, whose versions read answers with `versions`.
async function openPullRequestFiles(patch: string, versions: () => Response) {
  const view = await mountPullRequestDiff(async (url) => {
    if (url.pathname === '/api/walkthrough/pr-diff') return new Response(patch, { headers: { 'content-type': 'text/plain' } });
    if (url.pathname === '/api/walkthrough/pr-file') {
      return url.searchParams.get('binary') === 'true' ? versions() : Response.json({ error: 'File is not text' }, { status: 422 });
    }
    return repositoryResponses(url);
  });
  const expandAll = () => [...view.container.querySelectorAll('button')].find((button) => button.textContent === 'Expand all');
  await settle(() => expandAll() !== undefined && view.container.querySelector('[data-diff-virtual-content] [title]') !== null);
  // The list measures its rows in the first frame; a reader clicks after it is painted.
  await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)); });
  await act(async () => { expandAll()?.click(); });
  return view;
}

test('a changed image in the pull request diff shows both versions', async () => {
  const { container, unmount } = await openPullRequestFiles(binaryPatch('shot.png'), () => Response.json(VERSIONS));
  try {
    await settle(() => container.querySelectorAll('img').length >= 2);
    expect([...container.querySelectorAll('img')].map((image) => image.getAttribute('src'))).toEqual([ORIGINAL, MODIFIED].map((base64) => `data:image/png;base64,${base64}`));
    expect(container.textContent).not.toContain('Content of this file cannot be viewed');
  } finally {
    await unmount();
  }
}, 30_000);

for (const { when, patch, versions } of [
  { when: 'the versions read is refused', patch: binaryPatch('shot.png'), versions: () => Response.json({ error: 'provider refused' }, { status: 413 }) },
  { when: 'a side is missing', patch: binaryPatch('shot.png'), versions: () => Response.json({ ...VERSIONS, modified: '', modifiedBlob: null }) },
  { when: 'the head moved after the patch was read', patch: binaryPatch('shot.png'), versions: () => Response.json({ ...VERSIONS, modified: stored(ORIGINAL), modifiedBlob: blobId(ORIGINAL) }) },
  { when: 'the patch names no blobs', patch: binaryPatch('shot.png', 'old mode 100644\nnew mode 100755'), versions: () => Response.json(VERSIONS) },
  { when: 'the server does not identify the versions', patch: binaryPatch('shot.png'), versions: () => Response.json({ original: VERSIONS.original, modified: VERSIONS.modified }) },
]) {
  test(`an image keeps the binary placeholder when ${when}`, async () => {
    const { container, unmount } = await openPullRequestFiles(patch, versions);
    try {
      await settle(() => container.textContent?.includes('Content of this file cannot be viewed') ?? false);
      expect(container.textContent).toContain('Content of this file cannot be viewed');
      expect(container.textContent).not.toContain('provider refused');
      expect(container.querySelectorAll('img')).toHaveLength(0);
    } finally {
      await unmount();
    }
  }, 30_000);
}

test('an SVG whose versions read is refused shows its text patch', async () => {
  const { container, unmount } = await openPullRequestFiles(SVG_PATCH, () => Response.json({ error: 'provider refused' }, { status: 413 }));
  try {
    await settle(() => container.querySelector('diffs-container') !== null);
    expect(container.querySelector('diffs-container')).not.toBeNull();
    expect(container.textContent).not.toContain('provider refused');
  } finally {
    await unmount();
  }
}, 30_000);

test('an SVG patch the pull request moved past does not expand into the newer text', async () => {
  const { container, paths, unmount } = await openPullRequestFiles(SVG_PATCH, () => Response.json({ ...VERSIONS, modified: stored(ORIGINAL), modifiedBlob: blobId(ORIGINAL) }));
  const fileReads = () => paths.filter((path) => path.startsWith('/api/walkthrough/pr-file'));
  try {
    await settle(() => container.querySelector('diffs-container') !== null);
    expect(fileReads()).toHaveLength(1);
    // Rows are drawn in a worker the test does not run, so it places the separator the reader clicks.
    const separator = document.createElement('div');
    separator.setAttribute('data-separator', '');
    const line = document.createElement('div');
    line.setAttribute('data-line-index', '0,0');
    container.querySelector('diffs-container')?.parentElement?.append(separator, line);
    await act(async () => { separator.click(); });
    await settle(() => document.querySelector('[data-sonner-toast]') !== null);
    expect(document.querySelector('[data-sonner-toast]')?.textContent).toContain('Failed to load diff');
    expect(fileReads()).toHaveLength(2);
    expect(fileReads().every((path) => path.includes('binary=true'))).toBe(true);
    expect(container.querySelector('diffs-container')).not.toBeNull();
  } finally {
    await unmount();
  }
}, 30_000);

test('a refused office document read still reports its error', async () => {
  const { container, unmount } = await openPullRequestFiles(binaryPatch('book.xlsx'), () => Response.json({ error: 'provider refused' }, { status: 413 }));
  try {
    await settle(() => container.textContent?.includes('provider refused') ?? false);
    expect(container.textContent).toContain('provider refused');
  } finally {
    await unmount();
  }
}, 30_000);

// Resolves on the document change that makes `done` true. React commits on its own meanwhile, as it does in the app.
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

// Git, status and the rest stay unanswered: the pull request scope does not wait on them.
function repositoryResponses(url: URL): Response | Promise<Response> {
  if (url.pathname === '/api/source-control/binding') return Response.json(BINDING);
  if (url.pathname === '/api/git/status') return Response.json(STATUS);
  if (url.pathname === '/api/git/projects') return Response.json({ projects: [{ directory: '/repo', isGitRepository: true, status: STATUS }] });
  if (url.pathname === '/api/source-control/github/pulls/list') {
    return Response.json({ items: [PR], page: 1, hasMore: false } satisfies PageResult<ChangeRequest>);
  }
  return new Promise<Response>(() => {});
}

async function mountPullRequestDiff(handle: (url: URL) => Response | Promise<Response>, { changeRequestPatch = true }: { changeRequestPatch?: boolean } = {}) {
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
  // OpenCode stays unanswered: the walkthrough's pull request scope does not need it.
  const sdk = OpenCode.make({ baseUrl: 'http://walkthrough.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../browser/src/api/index');
  const { getSourceControlAuthKey, useSourceControlAuthStore } = await import('@/stores/useSourceControlAuthStore');
  useSourceControlAuthStore.setState({
    entries: { [getSourceControlAuthKey(CONTEXT)]: { status: CONNECTED, isLoading: false, hasChecked: true } },
  });
  const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
  const { githubLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
  const github = githubLikeDescriptor();
  const descriptor = { ...github, features: { ...github.features, changeRequestPatch } };
  useSourceControlProviderRegistry.setState({ ordered: [descriptor], byId: new Map([[descriptor.id, descriptor]]), status: 'ready', holdsList: true });
  // Opened on a pull request from the board, through the project's folder.
  const { usePullRequestSelectionStore } = await import('@/stores/usePullRequestSelectionStore');
  usePullRequestSelectionStore.getState().requestDiff('/repo', { kind: 'pr', number: 17, sourceRepo: { owner: 'team', repo: 'project' } });
  const { DiffView } = await import('./DiffView');
  const { Toaster } = await import('sonner');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<SyncProvider sdk={sdk} directory="/repo"><I18nProvider><RuntimeAPIContext.Provider value={createWebAPIs()}>
      <DiffView directory="/repo" diffScope="pr" />
      <Toaster />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  return {
    container,
    paths,
    unmount: async () => {
      await act(async () => root.unmount());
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
