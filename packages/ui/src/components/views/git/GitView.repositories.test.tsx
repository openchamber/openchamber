import { startCountingRenders, stopCountingRenders } from '@/test/componentRenders';
import React, { act } from 'react';
import { afterEach, expect, spyOn, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { GitStatus } from '@/lib/api/types';
import type { PendingDiffScope } from '@/stores/useUIStore';
import { changed, comparisonRoutes, connectGitHub, createRepositoriesServer, remoteRoutes, staged, status, type Posted, type Route } from './repositoriesServer.fixture';

// Bun does not implement Vite's worker URL imports.
plugin({ name: 'git-view-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({
    contents: `export default ${JSON.stringify(import.meta.resolve('@pierre/diffs/worker/worker.js'))};`,
    loader: 'js',
  }));
} });

// The success toasts the panel raises, in order. No toaster is mounted in these tests.
const recordToasts = async () => {
  const { toast } = await import('@/components/ui');
  const reported: string[] = [];
  const original = { success: toast.success, info: toast.info, warning: toast.warning, error: toast.error };
  toast.success = (message, options) => { reported.push(`success: ${String(message)}`); return original.success(message, options); };
  toast.info = (message, options) => { reported.push(`info: ${String(message)}`); return original.info(message, options); };
  toast.warning = (message, options) => {
    reported.push(`warning: ${String(message)}${options?.description ? `: ${String(options.description)}` : ''}`);
    return original.warning(message, options);
  };
  toast.error = (message, options) => { reported.push(`error: ${String(message)}`); return original.error(message, options); };
  cleanups.push(() => { Object.assign(toast, original); });
  return reported;
};

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const mountGitView = async (options: {
  root: string;
  nested?: string[];
  complete?: boolean;
  statuses: Array<[string, GitStatus]>;
  hold?: string[];
  routes?: Route;
  view?: 'git' | 'pull-request';
  wide?: boolean;
}) => {
  const { root, nested = [], complete } = options;
  const dom = new Window({ url: 'http://localhost' });
  // happy-dom lays nothing out; a panel this wide shows the changes tree beside the diff.
  // Every window shares happy-dom's element classes, so the width goes back after the test.
  if (options.wide) {
    const clientWidth = Object.getOwnPropertyDescriptor(dom.HTMLElement.prototype, 'clientWidth');
    Object.defineProperty(dom.HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 1200 });
    cleanups.push(() => {
      if (clientWidth) Object.defineProperty(dom.HTMLElement.prototype, 'clientWidth', clientWidth);
      else Reflect.deleteProperty(dom.HTMLElement.prototype, 'clientWidth');
    });
  }
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage, customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver, IntersectionObserver: dom.IntersectionObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  const domClasses = Object.fromEntries(Object.getOwnPropertyNames(dom)
    .filter((name) => /^(?:HTML\w*|SVG\w*)Element$|^\w*Event$|^(?:Element|Node|Document|DocumentFragment|ShadowRoot|Range|Selection|Text|Comment|NodeFilter|DOMParser|DOMRect)$/.test(name))
    .map((name) => [name, Object.getOwnPropertyDescriptor(dom, name)?.value]));
  // The DOM globals stay after the test: a repository read still out when the
  // view unmounted can settle in a later task, and React reads `window` for it.
  for (const [name, value] of Object.entries({ ...domClasses, ...globals })) {
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const server = createRepositoriesServer(root, nested, complete, new Map(options.statuses), options.hold ?? [], options.routes);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(server.respond, originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { OpenCode } = await import('@opencode/client');
  const { SyncProvider } = await import('@/sync/sync-context');
  const sdk = OpenCode.make({ baseUrl: 'http://git-repositories.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../../web/src/api/index');
  const { useContextWindowStore } = await import('@/lib/contextWindow/store');
  useContextWindowStore.setState({ followedDirectory: root });
  const { GitView } = await import('../GitView');
  const { PullRequestView } = await import('../PullRequestView');

  // The mode menu lives in the panel's toolbar, outside this view; the panel hands the chosen mode down as `diffScope`.
  let chooseScope: (scope: PendingDiffScope | null) => void = () => {};
  const Scoped: React.FC = () => {
    const [scope, setScope] = React.useState<PendingDiffScope | null>(null);
    chooseScope = setScope;
    return options.view === 'pull-request' ? <PullRequestView /> : <GitView isActive diffScope={scope} />;
  };
  const container = document.createElement('div');
  document.body.append(container);
  const reactRoot = createRoot(container);
  const frame = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))); });
  const until = async (reached: () => boolean) => {
    const deadline = performance.now() + 20_000;
    while (!reached() && performance.now() < deadline) await frame();
    expect(reached()).toBe(true);
  };
  cleanups.push(async () => {
    await act(async () => reactRoot.unmount());
    globalThis.fetch = originalFetch;
    useContextWindowStore.setState({ followedDirectory: null });
    await dom.happyDOM.abort();
  });
  // A runtime switch remounts the app below a key that changes with each switch, as App.tsx does.
  let runtimeEpoch = 0;
  const render = () => act(async () => {
    reactRoot.render(<SyncProvider key={runtimeEpoch} sdk={sdk} directory={root}><I18nProvider><RuntimeAPIContext.Provider value={createWebAPIs()}>
      <Scoped />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  await render();

  const repositoryRows = () => [...container.querySelectorAll<HTMLElement>('[data-repository-row]')];
  const rowOf = (directory: string) => repositoryRows().find((row) => row.getAttribute('data-repository-row') === directory);
  const stageButtonIn = (directory: string, path: string) => {
    const marks = [...container.querySelectorAll<HTMLElement>(`[data-repository-row], button[aria-label="Stage ${path}"]`)];
    const row = marks.findIndex((mark) => mark.getAttribute('data-repository-row') === directory);
    const next = row < 0 ? undefined : marks[row + 1];
    return next?.hasAttribute('data-repository-row') ? undefined : next;
  };
  const commitTitle = () => [...container.querySelectorAll('h3, span')].map((node) => node.textContent ?? '').find((text) => text.startsWith('Commit')) ?? null;
  const click = (element: HTMLElement | null | undefined) => act(async () => { element?.click(); });
  const messageField = () => container.querySelector('textarea');
  const draft = () => messageField()?.value ?? '';
  const activate = async (directory: string) => {
    await click(rowOf(directory)?.querySelector<HTMLElement>('button:not([aria-expanded])'));
    await until(() => rowOf(directory)?.getAttribute('aria-current') === 'true');
  };
  const writeDraft = async (text: string) => {
    if (!messageField()) {
      await click([...container.querySelectorAll<HTMLElement>('button[aria-expanded="false"]')].find((button) => button.textContent?.startsWith('Commit')));
    }
    await until(() => Boolean(messageField()));
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(messageField(), text);
      messageField()?.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const frames = async (count: number) => {
    for (let index = 0; index < count; index += 1) await frame();
  };
  const repositoryOf = (element: Element | null | undefined): string | null => {
    let found: string | null = null;
    for (const mark of container.querySelectorAll('[data-repository-row], [data-in-repository-probe]')) {
      if (mark === element) return found;
      found = mark.getAttribute('data-repository-row') ?? found;
    }
    return null;
  };
  const fileHeaders = () => [...container.querySelectorAll<HTMLElement>('[role="button"][aria-expanded]')];
  const headerIn = (directory: string, path: string) => fileHeaders().find((header) => {
    header.setAttribute('data-in-repository-probe', '');
    const owner = repositoryOf(header);
    header.removeAttribute('data-in-repository-probe');
    return owner === directory && Boolean(header.querySelector(`button[aria-label$=" ${path}"]`));
  });
  const expandedFiles = () => fileHeaders().filter((header) => header.getAttribute('aria-expanded') === 'true').map((header) => {
    header.setAttribute('data-in-repository-probe', '');
    const owner = repositoryOf(header);
    header.removeAttribute('data-in-repository-probe');
    return `${(owner ?? '').slice(root.length) || '/'} ${header.querySelector('button[aria-label^="Stage "], button[aria-label^="Unstage "]')?.getAttribute('aria-label')?.replace(/^(Stage|Unstage) /, '')}`;
  });
  return {
    container, dom, posted: server.posted, requests: server.requests, fileReads: server.fileReads, statusReads: server.statusReads, statuses: server.statuses, release: server.release, held: server.held,
    until, frames, repositoryRows, rowOf, stageButtonIn, scope: (next: PendingDiffScope) => act(async () => chooseScope(next)), commitTitle, click, messageField, draft, activate, writeDraft, button,
    repositoryOf, headerIn, expandedFiles, remount: () => { runtimeEpoch += 1; return render(); }, unmount: () => act(async () => reactRoot.render(null)),
  };
};

test('two repositories sharing a path are staged apart, and the one acted in becomes the one a commit goes to', async () => {
  const root = '/project-two-repositories';
  const view = await mountGitView({
    root,
    nested: [`${root}/api`, `${root}/web`, `${root}/docs`],
    complete: true,
    statuses: [
      [root, status('main', [changed('README.md')])],
      [`${root}/api`, status('feature/api', [changed('src/index.ts')])],
      [`${root}/web`, status('main', [changed('src/index.ts')])],
      [`${root}/docs`, status('main')],
    ],
  });
  await view.until(() => view.repositoryRows().length === 3);

  expect(view.repositoryRows().map((row) => row.getAttribute('data-repository-row'))).toEqual([root, `${root}/api`, `${root}/web`]);
  expect(view.container.querySelectorAll('button[aria-label="Stage src/index.ts"]').length).toBe(2);
  expect(view.rowOf(root)?.getAttribute('aria-current')).toBe('true');
  expect(view.commitTitle()).toBe('Commit to project-two-repositories');
  expect(view.container.querySelector('[data-git-header-repository]')?.textContent).toBe('project-two-repositories');
  expect(view.container.querySelector('[data-clean-repositories]')?.textContent).toContain('1 more repository without changes');

  await view.click(view.stageButtonIn(`${root}/api`, 'src/index.ts'));
  await view.until(() => view.posted.some((post) => post.route === 'stage'));

  expect(view.posted).toEqual([{ route: 'stage', directory: `${root}/api`, body: { paths: ['src/index.ts'] } }]);
  await view.until(() => view.rowOf(`${root}/api`)?.getAttribute('aria-current') === 'true');
  expect(view.rowOf(root)?.getAttribute('aria-current')).toBeNull();
  expect(view.commitTitle()).toBe('Commit to api');
  expect(view.container.querySelector('[data-git-header-repository]')?.textContent).toBe('api');
  expect(view.container.querySelectorAll('button[aria-label="Unstage src/index.ts"]').length).toBe(1);
  expect(view.stageButtonIn(`${root}/web`, 'src/index.ts')).toBeDefined();

  await view.until(() => Boolean(view.container.querySelector('textarea')));
  const message = view.container.querySelector('textarea');
  await act(async () => {
    Object.getOwnPropertyDescriptor(view.dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(message, 'api: change');
    message?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const commitButton = () => view.container.querySelector<HTMLButtonElement>('button[aria-label="Commit"]');
  await view.until(() => commitButton()?.disabled === false);
  await view.click(commitButton());
  await view.until(() => view.posted.some((post) => post.route === 'commit'));

  const commit = view.posted.find((post) => post.route === 'commit');
  expect(commit?.directory).toBe(`${root}/api`);
  expect(commit?.body.message).toBe('api: change');
  expect(commit?.body.files).toEqual(['src/index.ts']);
}, 60_000);

test('a project with one repository shows no repository row and no repository name', async () => {
  const root = '/project-one-repository';
  const view = await mountGitView({ root, complete: true, statuses: [[root, status('main', [changed('README.md')])]] });
  await view.until(() => Boolean(view.container.querySelector('button[aria-label="Stage README.md"]')));

  expect(view.repositoryRows()).toEqual([]);
  expect(Boolean(view.container.querySelector('[data-git-header-repository]'))).toBe(false);
  expect(Boolean(view.container.querySelector('[data-clean-repositories]'))).toBe(false);
  expect(Boolean(view.container.querySelector('[data-repository-search-incomplete]'))).toBe(false);
  expect(view.commitTitle()).toBe('Commit');
}, 60_000);

test('the list says the search was cut short only when it was', async () => {
  const statusesOf = (root: string): Array<[string, GitStatus]> => [
    [root, status('main', [changed('README.md')])],
    [`${root}/api`, status('main', [changed('src/index.ts')])],
  ];
  const incomplete = '/project-incomplete-search';
  const cut = await mountGitView({ root: incomplete, nested: [`${incomplete}/api`], complete: false, statuses: statusesOf(incomplete) });
  await cut.until(() => cut.repositoryRows().length === 2);
  expect(cut.container.querySelector('[data-repository-search-incomplete]')?.textContent).toContain('did not look through every folder');
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  for (const [root, complete] of [['/project-complete-search', true], ['/project-unknown-search', undefined]] as const) {
    const whole = await mountGitView({ root, nested: [`${root}/api`], complete, statuses: statusesOf(root) });
    await whole.until(() => whole.repositoryRows().length === 2);
    expect(Boolean(whole.container.querySelector('[data-repository-search-incomplete]'))).toBe(false);
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
  }
}, 60_000);

test('a repository project whose search for other repositories failed says so, and Retry searches again', async () => {
  const root = '/project-failed-search';
  let searchFails = true;
  const view = await mountGitView({
    root,
    nested: [`${root}/api`],
    complete: true,
    statuses: [[root, status('main', [changed('README.md')])], [`${root}/api`, status('main', [changed('src/index.ts')])]],
    routes: ({ url }) => (url.pathname === '/api/fs/git-dirs' && searchFails ? Response.json({ error: 'Permission denied' }, { status: 500 }) : undefined),
  });
  const failedRow = () => view.container.querySelector<HTMLElement>('[data-repository-search-failed]');
  await view.until(() => Boolean(failedRow()));

  expect(failedRow()?.textContent).toContain('Couldn\'t look for other repositories');
  expect(view.repositoryRows().map((row) => row.getAttribute('data-repository-row'))).toEqual([root]);
  expect(Boolean(view.container.querySelector('button[aria-label="Stage README.md"]'))).toBe(true);

  searchFails = false;
  await view.click(failedRow()?.querySelector('button'));
  await view.until(() => view.repositoryRows().length === 2);
  expect(failedRow()).toBeNull();
}, 60_000);

test('Revert all acts in the active repository, names it, and is not offered when it has nothing to revert', async () => {
  const root = '/project-revert-all';
  const view = await mountGitView({
    root,
    nested: [`${root}/api`, `${root}/docs`],
    complete: true,
    statuses: [
      [root, status('main', [changed('README.md')])],
      [`${root}/api`, status('main', [changed('src/index.ts'), changed('src/server.ts')])],
      [`${root}/docs`, status('main')],
    ],
  });
  await view.until(() => view.repositoryRows().length === 2);
  const buttons = (text: string) => [...document.querySelectorAll<HTMLElement>('button')].filter((button) => button.textContent?.trim() === text);
  const revertButtons = () => [...view.container.querySelectorAll<HTMLElement>('button')]
    .map((button) => button.textContent?.trim() ?? '').filter((text) => text.startsWith('Revert all'));

  expect(revertButtons()).toEqual(['Revert all in project-revert-all']);
  await view.click(buttons('Revert all in project-revert-all')[0]);
  await view.until(() => buttons('Revert all').length === 1);
  expect(document.body.textContent).toContain('Revert 1 changed file in project-revert-all? This cannot be undone.');

  await view.click(buttons('Revert all')[0]);
  await view.until(() => view.posted.some((post) => post.route === 'revert'));
  await view.until(() => revertButtons().length === 0);
  expect(view.posted.filter((post) => post.route === 'revert').map((post) => [post.directory, post.body.path])).toEqual([[root, 'README.md']]);
  expect(view.container.querySelectorAll('button[aria-label^="Stage src/"]').length).toBe(2);

  await view.click(view.rowOf(`${root}/api`)?.querySelector<HTMLElement>('button:not([aria-expanded])'));
  await view.until(() => view.rowOf(`${root}/api`)?.getAttribute('aria-current') === 'true');
  expect(revertButtons()).toEqual(['Revert all in api']);

  await view.click(view.container.querySelector<HTMLElement>('[data-clean-repositories] > button'));
  await view.click(view.rowOf(`${root}/docs`));
  await view.until(() => view.rowOf(`${root}/docs`)?.getAttribute('aria-current') === 'true');
  expect(revertButtons()).toEqual([]);
  expect(view.container.querySelectorAll('button[aria-label^="Stage src/"]').length).toBe(2);
  expect(view.posted.filter((post) => post.route === 'revert').length).toBe(1);
}, 60_000);

// A held request still ends when its caller aborts it, as a real request does.
const heldUntil = (answered: Promise<void>, init?: RequestInit) => Promise.race([answered, new Promise((_, reject) => {
  init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
})]);

// The desktop window can switch to another server while Revert all waits on
// its first reverts, or switch away and come back. The paths still queued
// belong to the visit Revert all was confirmed in, so none of them is sent
// after the switch. Once the reverts already sent have answered, the window
// is left usable: on the other server, and on the first one after coming back.
const revertSwitchRoutes = [
  { route: 'to another server', replies: [0, 1] },
  { route: 'away and back, the first reply first', replies: [0, 1] },
  { route: 'away and back, the second reply first', replies: [1, 0] },
] as const;
for (const [index, { route, replies }] of revertSwitchRoutes.entries()) test(`Revert all sends no queued revert after a switch ${route}, and leaves the Git view usable`, async () => {
  const root = `/project-revert-switch-${index}`;
  const view = await mountGitView({
    root,
    statuses: [[root, status('main', Array.from({ length: 8 }, (_, index) => changed(`src/file-${index}.ts`)))]],
  });
  const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { useGitStore } = await import('@/stores/useGitStore');
  const { createWebAPIs } = await import('../../../../../web/src/api/index');
  const homeKey = getRuntimeKey();
  cleanups.push(() => act(async () => {
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  }));
  const revertOrigins: string[] = [];
  const revertReplies: Array<() => void> = [];
  const checkouts: string[] = [];
  let holdStatus = false;
  let heldStatusReads = 0;
  let answerStatus: () => void = () => {};
  const statusAnswers = new Promise<void>((resolve) => { answerStatus = resolve; });
  cleanups.push(() => { answerStatus(); revertReplies.forEach((reply) => reply()); });
  const serve = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/git/checkout') checkouts.push(url.origin);
    if (url.pathname === '/api/git/revert') {
      revertOrigins.push(url.origin);
      await new Promise<void>((resolve) => { revertReplies.push(resolve); });
    }
    if (holdStatus && url.pathname.startsWith('/api/git/status')) {
      heldStatusReads += 1;
      await heldUntil(statusAnswers, init);
    }
    return serve(input, init);
  }, serve);
  const buttons = (text: string) => [...document.querySelectorAll<HTMLElement>('button')].filter((button) => button.textContent?.trim() === text);
  const stageButtons = () => view.container.querySelectorAll('button[aria-label^="Stage src/"]').length;
  const loading = () => useGitStore.getState().directories.get(root)?.isLoadingStatus;
  await view.until(() => buttons('Revert all').length === 1);
  await view.click(buttons('Revert all')[0]);
  await view.until(() => buttons('Revert all').length === 2);
  await view.click(buttons('Revert all')[1]);
  await view.until(() => revertReplies.length === 2);
  await act(async () => {
    holdStatus = route === 'to another server';
    switchRuntimeEndpoint({ apiBaseUrl: 'http://other-server.test', runtimeKey: `server:${route}`, clientToken: null });
    useGitStore.getState().resetForRuntimeSwitch(`server:${route}`);
  });
  await view.remount();
  if (route === 'to another server') {
    await view.until(() => heldStatusReads > 0);
  } else {
    // Coming back after the first server's status cache (1.2 s) expired, as a person would.
    const realNow = Date.now.bind(Date);
    const later = spyOn(Date, 'now').mockImplementation(() => realNow() + 1300);
    cleanups.push(() => later.mockRestore());
    await act(async () => {
      switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
      useGitStore.getState().resetForRuntimeSwitch(homeKey);
    });
    await view.remount();
    await view.until(() => stageButtons() === 8 && loading() === false);
    holdStatus = true;
    // The Git view's own read, sent past its cache, is the one in flight when the old replies land.
    void useGitStore.getState().fetchStatus(root, createWebAPIs().git, { force: true });
    await view.until(() => heldStatusReads === 1 && loading() === true);
  }
  const readsBeforeReplies = heldStatusReads;
  await act(async () => { replies.forEach((index) => revertReplies[index]()); });
  await view.until(() => view.posted.filter((post) => post.route === 'revert').length === 2);
  if (route === 'to another server') {
    await view.frames(5);
    expect(heldStatusReads).toBe(readsBeforeReplies);
  } else {
    await view.until(() => heldStatusReads === 2);
  }
  await act(async () => { answerStatus(); });
  await view.until(() => stageButtons() === 6 && loading() === false);
  await view.frames(5);
  expect(revertOrigins).toEqual(['http://localhost', 'http://localhost']);
  expect(checkouts).toEqual([]);
  if (route !== 'to another server') expect(heldStatusReads).toBe(2);
}, 60_000);

test('a Revert all status refresh from another server shows no result', async () => {
  const root = '/project-late-revert-refresh';
  const view = await mountGitView({
    root,
    statuses: [[root, status('main', [changed('src/file-0.ts'), changed('src/file-1.ts')])]],
  });
  const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { useGitStore } = await import('@/stores/useGitStore');
  cleanups.push(() => act(async () => {
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  }));
  const toasts = await recordToasts();
  const elsewhere: string[] = [];
  let holding = false;
  let heldRequests = 0;
  let answer: () => void = () => {};
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  cleanups.push(() => answer());
  const serve = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.origin !== 'http://localhost') elsewhere.push(url.pathname);
    else if (holding && url.pathname === '/api/git/status') {
      heldRequests += 1;
      await heldUntil(answered, init);
    }
    return serve(input, init);
  }, serve);
  const buttons = (text: string) => [...document.querySelectorAll<HTMLElement>('button')].filter((button) => button.textContent?.trim() === text);
  await view.until(() => view.container.querySelectorAll('button[aria-label^="Stage src/"]').length === 2);
  holding = true;
  await view.until(() => buttons('Revert all').length === 1);
  await view.click(buttons('Revert all')[0]);
  await view.until(() => buttons('Revert all').length === 2);
  await view.click(buttons('Revert all')[1]);
  await view.until(() => heldRequests > 0);
  toasts.splice(0);
  await act(async () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://other-server.test', runtimeKey: 'server:late-revert', clientToken: null });
    useGitStore.getState().resetForRuntimeSwitch('server:late-revert');
  });
  await view.remount();
  await view.until(() => elsewhere.includes('/api/git/status'));
  // The other server's own view reads its repositories in several passes and
  // lists them again on its own schedule; the late answer goes through once
  // that view has gone quiet, and its own listing is not the answer's doing.
  for (let quiet = 0, seen = -1; quiet < 30; seen = elsewhere.length) {
    await view.frames(1);
    quiet = elsewhere.length === seen ? quiet + 1 : 0;
  }
  const asked = elsewhere.length;
  await act(async () => { answer(); });
  await view.frames(10);
  expect(toasts).toEqual([]);
  expect(elsewhere.slice(asked).filter((path) => path !== '/api/git/projects')).toEqual([]);
}, 60_000);

// Switches the window to another server with the view unmounted, as App.tsx
// does, then answers the held request; every Git request after that is the
// answer's own.
const answerOnAnotherServer = async (view: Awaited<ReturnType<typeof mountGitView>>, answer: () => void) => {
  const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { useGitStore } = await import('@/stores/useGitStore');
  cleanups.push(() => act(async () => {
    switchRuntimeEndpoint({ apiBaseUrl: '', clientToken: null });
    useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  }));
  await view.unmount();
  await act(async () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://other-server.test', runtimeKey: 'server:other', clientToken: null });
    useGitStore.getState().resetForRuntimeSwitch('server:other');
  });
  const sent = view.requests.length;
  await act(async () => answer());
  await view.frames(10);
  return view.requests.slice(sent).filter((request) => request.startsWith('/api/git/'));
};

// Opens the Git view on the other server, or on the first one again, as a switch in App.tsx does.
const openOnServer = async (view: Awaited<ReturnType<typeof mountGitView>>, server: 'first' | 'other') => {
  const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  const { useGitStore } = await import('@/stores/useGitStore');
  await view.unmount();
  await act(async () => {
    switchRuntimeEndpoint(server === 'first' ? { apiBaseUrl: '', clientToken: null } : { apiBaseUrl: 'http://other-server.test', runtimeKey: 'server:other', clientToken: null });
    useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  });
  await view.remount();
};

// Holds every answer `holds` picks from now on, after the server has seen its
// request, until `answer` runs.
const holdFrom = (holds: (path: string, init?: RequestInit) => boolean) => {
  let answer: () => void = () => {};
  const answered = new Promise<void>((resolve) => { answer = resolve; });
  const hold = { held: 0, answer: () => answer() };
  const serve = globalThis.fetch;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const response = await serve(input, init);
    if (!holds(new URL(input instanceof Request ? input.url : String(input), 'http://localhost').pathname, init)) return response;
    hold.held += 1;
    return answered.then(() => response);
  }, serve);
  return hold;
};

for (const action of ['Create branch', 'Check out']) test(`${action} answered after a switch to another server sends nothing more and shows nothing`, async () => {
  const root = `/project-late-${action.replace(' ', '-')}`;
  const view = await mountGitView({
    root, statuses: [[root, status('main')]],
    routes: ({ url }) => (url.pathname === '/api/git/branches' || url.pathname === '/api/git/checkout' ? Response.json({ all: ['main', 'feature'], current: 'main', branches: {}, success: true, branch: 'topic' }) : undefined),
  });
  const toasts = await recordToasts();
  const held = holdFrom((path, init) => (action === 'Check out' || init?.method === 'POST') && path === (action === 'Check out' ? '/api/git/checkout' : '/api/git/branches'));
  const pressed = (label: string) => [...document.querySelectorAll<HTMLElement>('button, [role="option"]')].find((entry) => entry.textContent?.trim() === label);
  for (const label of ['main', action === 'Check out' ? 'feature' : 'Create new branch...']) {
    await view.until(() => Boolean(pressed(label)));
    await view.click(pressed(label));
  }
  if (action === 'Create branch') {
    const name = document.querySelector<HTMLInputElement>('input[placeholder="New branch name"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(view.dom.HTMLInputElement.prototype, 'value')?.set?.call(name, 'topic');
      name?.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await view.click(document.querySelector<HTMLElement>('button[aria-label="Create"]'));
  }
  await view.until(() => held.held === 1);
  expect({ late: await answerOnAnotherServer(view, held.answer), toasts }).toEqual({ late: [], toasts: [] });
}, 60_000);

test('a Commit-mode Revert answered after a switch to another server shows and refreshes nothing', async () => {
  const root = '/project-late-history-revert';
  const entry = { hash: 'c'.repeat(40), date: '2026-01-01T00:00:00Z', message: 'Add the change', refs: '', body: '', author_name: 'Dev', author_email: 'dev@example.com', filesChanged: 1, insertions: 1, deletions: 0, parents: ['b'.repeat(40)] };
  const view = await mountGitView({
    root, statuses: [[root, status('main')]], hold: ['/api/git/revert-commit'],
    routes: ({ url }) => (url.pathname === '/api/git/log' ? Response.json({ all: [entry], latest: entry, total: 1 }) : url.pathname === '/api/git/revert-commit' ? Response.json({ success: true, conflict: false }) : undefined),
  });
  const toasts = await recordToasts();
  const pressed = (label: string) => [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find((item) => item.textContent?.trim() === label);
  const row = () => [...view.container.querySelectorAll<HTMLElement>('button')].find((item) => item.textContent?.includes('Add the change'));
  await view.scope('commit');
  await view.until(() => Boolean(row()));
  await act(async () => { row()?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 10, clientY: 10 })); });
  for (const label of ['Revert', 'Confirm']) {
    await view.until(() => Boolean(pressed(label)));
    await view.click(pressed(label));
  }
  await view.until(() => view.held('/api/git/revert-commit') === 1);
  expect({ late: await answerOnAnotherServer(view, () => view.release('/api/git/revert-commit')), toasts }).toEqual({ late: [], toasts: [] });
}, 60_000);

for (const late of ['commit', 'refresh after a failed commit']) test(`Commit and sync whose ${late} answers after a switch to another server sends and shows nothing`, async () => {
  const root = `/project-late-${late.length}`;
  const api = `${root}/api`;
  const toasts = await recordToasts();
  const view = await mountGitView({ root, nested: [api, `${root}/web`], complete: true, statuses: publishingProject(root), hold: ['/api/git/commit'], routes: remoteRoutes('late-push') });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(api);
  await view.writeDraft('api: change');
  await view.until(() => view.button('Commit and sync')?.disabled === false);
  await view.click(view.button('Commit and sync'));
  await view.until(() => view.held('/api/git/commit') === 1);
  let answer = () => view.release('/api/git/commit');
  if (late !== 'commit') {
    // A commit hook outlasts the 1.2 s status cache, so the refresh reads again.
    const now = Date.now;
    Date.now = () => now() + 1300;
    cleanups.push(() => { Date.now = now; });
    const refresh = holdFrom((path) => path.startsWith('/api/git/status'));
    await act(async () => view.release('/api/git/commit', Response.json({ error: 'The hook refused the commit' }, { status: 500 })));
    await view.until(() => refresh.held > 0);
    answer = refresh.answer;
  }
  toasts.splice(0);
  expect({ late: await answerOnAnotherServer(view, answer), toasts }).toEqual({ late: [], toasts: [] });
}, 120_000);

const commitBoxProject = (root: string): Array<[string, GitStatus]> => [
  [root, status('main', [changed('README.md')])],
  [`${root}/api`, { ...status('main', [staged('src/index.ts'), changed('src/other.ts')]), tracking: 'origin/main' }],
  [`${root}/web`, status('main', [changed('src/app.ts')])],
];

test('a commit started in one repository leaves the draft and the commit box of the repository opened meanwhile alone', async () => {
  const root = '/project-commit-box';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const view = await mountGitView({ root, nested: [api, web], complete: true, statuses: commitBoxProject(root), hold: ['/api/git/commit'] });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(web);
  await view.writeDraft('web: draft');
  await view.activate(api);
  await view.writeDraft('api: change');
  await view.until(() => view.button('Commit')?.disabled === false);

  await view.click(view.button('Commit'));
  await view.until(() => view.held('/api/git/commit') === 1);
  await view.activate(web);
  expect(view.draft()).toBe('web: draft');
  expect(view.messageField()?.disabled).toBe(false);
  expect(view.container.textContent).not.toContain('Committing');

  view.release('/api/git/commit', Response.json({ error: 'The hook refused the commit' }, { status: 500 }));
  await view.frames(8);
  expect(view.draft()).toBe('web: draft');
  await view.activate(api);
  await view.until(() => view.messageField()?.disabled === false);
  expect(view.draft()).toBe('api: change');
  expect(view.posted.filter((post) => post.route === 'commit')).toEqual([]);

  await view.until(() => view.button('Commit')?.disabled === false);
  const readsBefore = view.statusReads.filter((directory) => directory === api).length;
  await view.click(view.button('Commit'));
  await view.until(() => view.held('/api/git/commit') === 1);
  await view.activate(web);
  view.release('/api/git/commit');
  await view.until(() => view.statusReads.filter((directory) => directory === api).length > readsBefore);
  await view.frames(8);
  expect(view.draft()).toBe('web: draft');
  expect(view.messageField()?.disabled).toBe(false);
  expect(view.posted.filter((post) => post.route === 'commit').map((post) => [post.directory, post.body.message])).toEqual([[api, 'api: change']]);

  await view.activate(api);
  expect(view.draft()).toBe('');
  await view.activate(web);
  expect(view.draft()).toBe('web: draft');
}, 90_000);

test('a commit message generated for one repository appears in that repository only', async () => {
  const root = '/project-generated-message';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const view = await mountGitView({
    root, nested: [api, web], complete: true, statuses: commitBoxProject(root), hold: ['/api/small-model/generate'],
    routes: ({ url }) => {
      if (url.pathname === '/api/git/log') return Response.json({ all: [], latest: null, total: 0 });
      if (url.pathname === '/api/magic-prompts') return Response.json({ version: 1, overrides: {} });
      if (url.pathname === '/api/git/diff') return Response.json({ diff: '' });
      return undefined;
    },
  });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(web);
  await view.writeDraft('web: draft');
  await view.activate(api);
  await view.until(() => view.button('Generate commit message')?.disabled === false);

  await view.click(view.button('Generate commit message'));
  await view.until(() => view.held('/api/small-model/generate') === 1);
  await view.activate(web);
  expect(Boolean(view.button('Generate commit message')?.querySelector('.animate-spin'))).toBe(false);
  view.release('/api/small-model/generate', Response.json({ text: JSON.stringify({ subject: 'feat: describe the api change', highlights: [] }) }));
  await view.frames(8);
  expect(view.draft()).toBe('web: draft');

  await view.activate(api);
  await view.until(() => view.draft() !== '');
  expect(view.draft()).toBe('feat: describe the api change');
  await view.activate(web);
  expect(view.draft()).toBe('web: draft');
}, 90_000);

test('commit and sync pushes and refreshes the repository it was pressed in, whichever is open when the commit returns', async () => {
  const root = '/project-commit-and-sync';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const endpoint = { displayUrl: 'https://example.com/team/repo.git', fingerprint: 'f'.repeat(64) };
  const view = await mountGitView({
    root, nested: [api, web], complete: true, statuses: commitBoxProject(root), hold: ['/api/git/commit'],
    routes: ({ url, directory, body, posted }) => {
      if (url.pathname === '/api/source-control/binding') {
        return Response.json({
          status: 'missing', revision: 0, binding: null,
          repository: { repositoryId: `repository ${directory}`, configRevision: 'config', bare: false, remotes: [{ name: 'origin', fetch: endpoint, push: endpoint }] },
        });
      }
      if (url.pathname === '/api/git/contributor-destinations') return Response.json({ kind: 'ordinary' });
      if (url.pathname === '/api/git/branches') return Response.json({ all: ['main'], current: 'main', branches: { main: { commit: 'abc1234' } } });
      if (url.pathname === '/api/git/log') return Response.json({ all: [], latest: null, total: 0 });
      if (url.pathname === '/api/git/network-operations') {
        posted.push({ route: 'push', directory: body.directory ?? null, body });
        return Response.json({ error: 'The remote refused the push', code: 'INVALID_REQUEST' }, { status: 400 });
      }
      return undefined;
    },
  });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(web);
  await view.writeDraft('web: draft');
  await view.activate(api);
  await view.writeDraft('api: change');
  await view.until(() => view.button('Commit and sync')?.disabled === false);

  await view.click(view.button('Commit and sync'));
  await view.until(() => view.held('/api/git/commit') === 1);
  await view.activate(web);
  view.release('/api/git/commit');
  await view.until(() => view.posted.some((post) => post.route === 'push'));
  const afterPush = () => view.requests.slice(view.requests.indexOf('/api/git/network-operations ') + 1);
  await view.until(() => afterPush().includes('/api/git/log /api'));
  expect(afterPush().filter((request) => request.startsWith('/api/git/log '))).toEqual(['/api/git/log /api']);

  expect(view.posted.filter((post) => post.route === 'push').map((post) => post.directory)).toEqual([api]);
  expect(view.posted.filter((post) => post.route === 'commit').map((post) => post.directory)).toEqual([api]);
  expect(view.draft()).toBe('web: draft');
  expect(view.messageField()?.disabled).toBe(false);
  await view.activate(api);
  await view.until(() => view.messageField()?.disabled !== true);
  expect(view.draft()).toBe('');
}, 90_000);

test('typing a commit message renders neither the Git view nor the rows of its changed files', async () => {
  const root = '/project-commit-typing';
  const paths = Array.from({ length: 30 }, (_, index) => `src/area-${index % 3}/file-${index}.ts`);
  const counted = ['GitViewBody', 'ChangesTreeFileRow', 'ChangesTreeDirectoryRow'];
  startCountingRenders();
  cleanups.push(() => { stopCountingRenders(); });
  // The diffs stay unanswered, so only the typing renders while renders are counted.
  const view = await mountGitView({
    root, wide: true, hold: ['/api/git/diff', '/api/git/file-diff'],
    statuses: [[root, status('main', paths.map((path, index) => (index % 10 === 0 ? staged(path) : changed(path))))]],
  });
  const fileRows = () => view.container.querySelectorAll('button.oc-file-tree-row:not([aria-expanded])').length;
  await view.until(() => fileRows() === paths.length && Boolean(view.messageField()) && view.held('/api/git/diff') > 0 && view.held('/api/git/file-diff') > 0);
  const mounted = stopCountingRenders();
  // Each counted name rendered while the view mounted, so a zero below is not a renamed component.
  expect(counted.filter((name) => !mounted.has(name))).toEqual([]);

  const message = 'fix: typo';
  startCountingRenders();
  for (let length = 1; length <= message.length; length += 1) await view.writeDraft(message.slice(0, length));
  const renders = stopCountingRenders();

  expect(view.draft()).toBe(message);
  // The commit box renders on each key, so the counter saw the typing and the zeros below are real.
  expect(renders.size).toBeGreaterThan(0);
  expect(counted.map((name) => [name, renders.get(name) ?? 0])).toEqual([
    ['GitViewBody', 0], ['ChangesTreeFileRow', 0], ['ChangesTreeDirectoryRow', 0],
  ]);
}, 60_000);

const sharedPathProject = (root: string): Array<[string, GitStatus]> => [
  [root, status('main', [changed('README.md'), changed('src/index.ts')])],
  [`${root}/web`, status('main', [changed('src/index.ts')])],
  [`${root}/docs`, status('main')],
];

test('find reveals a match in another repository without making that repository active, and a click on its file does', async () => {
  const root = '/project-find-reveal';
  const web = `${root}/web`;
  const view = await mountGitView({
    root, nested: [web], complete: true,
    statuses: [[root, status('main', [changed('README.md')])], [web, status('main', [changed('src/app.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  await view.activate(web);
  await view.writeDraft('web: draft');

  const { shortcutRegistry } = await import('@/lib/shortcuts');
  await act(async () => {
    for (const handler of shortcutRegistry.getAll('find_in_file')) handler(new KeyboardEvent('keydown', { key: 'f', metaKey: true }));
  });
  await view.until(() => Boolean(view.container.querySelector('[data-diff-find-bar] input')));
  const field = view.container.querySelector<HTMLInputElement>('[data-diff-find-bar] input');
  await act(async () => {
    Object.getOwnPropertyDescriptor(view.dom.HTMLInputElement.prototype, 'value')?.set?.call(field, 'changed in the root');
    field?.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await view.until(() => view.expandedFiles().includes('/ README.md'));

  expect(view.rowOf(web)?.getAttribute('aria-current')).toBe('true');
  expect(view.rowOf(root)?.getAttribute('aria-current')).toBeNull();
  expect(view.commitTitle()).toBe('Commit to web');
  expect(view.draft()).toBe('web: draft');

  await view.click(view.headerIn(root, 'README.md'));
  await view.click(view.headerIn(root, 'README.md'));
  await view.until(() => view.rowOf(root)?.getAttribute('aria-current') === 'true');
  expect(view.commitTitle()).toBe('Commit to project-find-reveal');
}, 90_000);

test('a file asked for by its path from the project root opens in the repository that holds it', async () => {
  const root = '/project-requested-file';
  const web = `${root}/web`;
  const view = await mountGitView({ root, nested: [web, `${root}/docs`], complete: true, statuses: sharedPathProject(root) });
  await view.until(() => view.repositoryRows().length === 2);
  const { useUIStore } = await import('@/stores/useUIStore');

  await act(async () => useUIStore.setState({ pendingDiffFile: 'web/src/index.ts', pendingDiffStaged: false, pendingDiffScope: 'working' }));
  await view.until(() => view.expandedFiles().length > 0);
  expect(view.expandedFiles()).toEqual(['/web src/index.ts']);
  expect(view.rowOf(web)?.getAttribute('aria-current')).toBe('true');
}, 90_000);

test('a file asked for in the root is not answered by the same path in a nested repository', async () => {
  const root = '/project-requested-root-file';
  const web = `${root}/web`;
  const view = await mountGitView({
    root, nested: [web], complete: true,
    statuses: [[root, status('main', [staged('src/index.ts')])], [web, status('main', [changed('src/index.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  await view.activate(web);
  const { useUIStore } = await import('@/stores/useUIStore');

  await act(async () => useUIStore.setState({ pendingDiffFile: 'src/index.ts', pendingDiffStaged: false, pendingDiffScope: 'working' }));
  await view.until(() => view.expandedFiles().length > 0);
  expect(view.expandedFiles()).toEqual(['/ src/index.ts']);
  expect(view.rowOf(root)?.getAttribute('aria-current')).toBe('true');
}, 90_000);

test('a comment on a file of a nested repository is kept under its path from the project root', async () => {
  const root = '/project-comment-label';
  const web = `${root}/web`;
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
  const { readComposerDraftTarget } = await import('@/hooks/useComposerAddress');
  const view = await mountGitView({ root, nested: [web, `${root}/docs`], complete: true, statuses: sharedPathProject(root) });
  await view.until(() => view.repositoryRows().length === 2);
  await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_comment_label' }));
  const target = readComposerDraftTarget(root);
  expect(target).not.toBeNull();
  const note = (fileLabel: string, text: string) => ({
    source: 'diff' as const, fileLabel, startLine: 0, endLine: 0, code: '', language: '', text, origin: { kind: 'working-tree' as const },
  });
  await act(async () => {
    if (!target) return;
    useInlineCommentDraftStore.getState().addDraft(target, note('web/src/index.ts', 'a note on the web file'));
    useInlineCommentDraftStore.getState().addDraft(target, note('src/index.ts', 'a note on the root file'));
  });
  const holdersOf = (text: string) => [...view.container.querySelectorAll<HTMLElement>('p, span, div')]
    .filter((node) => node.childElementCount === 0 && node.textContent === text)
    .map((node) => {
      node.setAttribute('data-in-repository-probe', '');
      const owner = view.repositoryOf(node);
      node.removeAttribute('data-in-repository-probe');
      return owner;
    });
  await view.until(() => holdersOf('a note on the web file').length > 0);

  expect(holdersOf('a note on the web file')).toEqual([web]);
  expect(holdersOf('a note on the root file')).toEqual([root]);
  await act(async () => {
    if (target) useInlineCommentDraftStore.getState().clearDrafts(target);
    useSessionUIStore.setState({ currentSessionId: null });
  });
}, 90_000);

test('a folder that is no repository with one clean repository inside shows no repository row and names that repository in the header', async () => {
  const root = '/project-plain-folder';
  const only = `${root}/only`;
  const view = await mountGitView({ root, nested: [only], complete: true, statuses: [[only, status('main')]] });
  await view.until(() => view.container.textContent?.includes('Working tree clean') === true);

  expect(view.repositoryRows()).toEqual([]);
  expect(Boolean(view.container.querySelector('[data-clean-repositories]'))).toBe(false);
  expect(view.container.querySelector('[data-git-header-repository]')?.textContent).toBe('only');
}, 90_000);

test('a discard in a repository that is not active goes to that repository and leaves the active one, and a stage or an unstage there makes it active', async () => {
  const root = '/project-nested-actions';
  const web = `${root}/web`;
  const view = await mountGitView({
    root, nested: [web, `${root}/docs`], complete: true,
    statuses: [[root, status('main', [changed('README.md'), changed('src/index.ts')])], [web, status('main', [changed('src/index.ts'), staged('src/ready.ts')])], [`${root}/docs`, status('main')]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  const current = () => view.repositoryRows().find((row) => row.getAttribute('aria-current') === 'true')?.getAttribute('data-repository-row');
  const hunks = () => view.posted.filter((post) => post.route === 'hunk').map((post) => [post.directory, post.body.path, post.body.action]);
  const hunkButton = (label: string) => view.container.querySelector<HTMLElement>(`button[aria-label="${label}"]`);
  const confirm = async (label: string) => {
    const button = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="alertdialog"] button')].find((entry) => entry.textContent?.trim() === label);
    await view.until(() => Boolean(button()));
    await view.click(button());
  };
  // The repository's next status read ends after anything the action switched could have shown.
  const afterReadOf = async (directory: string, act: () => Promise<void>) => {
    const reads = view.statusReads.filter((read) => read === directory).length;
    await act();
    await view.until(() => view.statusReads.filter((read) => read === directory).length > reads);
  };

  await view.click(view.headerIn(web, 'src/index.ts'));
  await view.until(() => Boolean(hunkButton('Stage hunk 1')));
  await view.activate(root);
  await view.click(hunkButton('Stage hunk 1'));
  await view.until(() => current() === web);
  expect(hunks()).toEqual([[web, 'src/index.ts', 'stage']]);

  await view.activate(root);
  await afterReadOf(web, async () => {
    await view.click(hunkButton('Discard hunk 1'));
    await confirm('Discard');
    await view.until(() => hunks().length === 2);
  });
  expect(hunks()[1]).toEqual([web, 'src/index.ts', 'discard']);
  expect([current(), view.commitTitle()]).toEqual([root, 'Commit to project-nested-actions']);

  const discard = () => view.headerIn(web, 'src/index.ts')?.querySelector<HTMLElement>('button[aria-label="Revert changes in src/index.ts"]');
  await act(async () => view.headerIn(web, 'src/index.ts')?.focus());
  await view.until(() => Boolean(discard()));
  await view.click(discard());
  await confirm('Revert file');
  await view.until(() => !view.headerIn(web, 'src/index.ts'));
  expect(view.posted.filter((post) => post.route === 'revert').map((post) => [post.directory, post.body.path])).toEqual([[web, 'src/index.ts']]);
  expect([current(), view.commitTitle()]).toEqual([root, 'Commit to project-nested-actions']);
  expect(Boolean(view.headerIn(root, 'src/index.ts'))).toBe(true);

  await view.click(view.button('Unstage src/ready.ts'));
  await view.until(() => current() === web);
  expect(view.commitTitle()).toBe('Commit to web');
}, 90_000);

test('a stage that fails can be retried without changing the other repository', async () => {
  const root = '/project-failed-stage';
  const [api, web] = [`${root}/api`, `${root}/web`];
  let refuseApiStage = true;
  const view = await mountGitView({
    root, nested: [api, web], complete: true,
    statuses: [[root, status('main')], [api, status('main', [changed('src/index.ts')])], [web, status('main', [changed('src/index.ts')])]],
    routes: ({ url, directory, body, posted }) => {
      if (url.pathname !== '/api/git/stage' || directory !== api || !refuseApiStage) return undefined;
      posted.push({ route: 'stage refused', directory, body });
      return Response.json({ error: 'The index is locked' }, { status: 500 });
    },
  });
  await view.until(() => view.repositoryRows().length === 3);
  const unstageIn = (directory: string) => {
    const marks = [...view.container.querySelectorAll<HTMLElement>('[data-repository-row], button[aria-label="Unstage src/index.ts"]')];
    const row = marks.findIndex((mark) => mark.getAttribute('data-repository-row') === directory);
    const next = row < 0 ? undefined : marks[row + 1];
    return next?.hasAttribute('data-repository-row') ? undefined : next;
  };

  await view.click(view.stageButtonIn(web, 'src/index.ts'));
  await view.until(() => view.posted.some((post) => post.route === 'stage'));
  await view.click(view.stageButtonIn(api, 'src/index.ts'));
  await view.until(() => view.posted.some((post) => post.route === 'stage refused'));
  // The status reconcile 15 s later would put the file back by itself; the rollback does it at once.
  await view.frames(10);

  expect(Boolean(view.stageButtonIn(api, 'src/index.ts'))).toBe(true);
  expect(unstageIn(api)).toBeUndefined();
  expect(unstageIn(web)).toBeDefined();
  expect(view.stageButtonIn(web, 'src/index.ts')).toBeUndefined();

  refuseApiStage = false;
  await view.click(view.stageButtonIn(api, 'src/index.ts'));
  await view.until(() => Boolean(unstageIn(api)));
  expect(view.posted.filter((post) => post.route === 'stage').map((post) => post.directory)).toEqual([web, api]);
  expect(unstageIn(web)).toBeDefined();
}, 90_000);

test('a fetch is reported and refreshed in the repository it started in, whichever is open when it returns', async () => {
  const root = '/project-fetch-elsewhere';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const endpoint = { displayUrl: 'https://example.com/team/repo.git', fingerprint: 'f'.repeat(43) };
  const execute = '/api/git/network-operations/operation-fetch-one/execute';
  const planOf = (body: Posted['body']) => {
    const { directory: _directory, transportMode, operation, fetchScope, ...request } = { transportMode: 'system', operation: 'fetch', fetchScope: 'remote', ...body };
    return {
      operationId: 'operation-fetch-one', runtimeIdentity: { id: 'runtime-one', platform: 'web' },
      transport: { mode: transportMode, verification: { status: 'unverified', reason: 'system-credentials' } },
      target: { operation, fetchScope, ...request, force: true },
      completedSteps: new Array<string>(), state: 'planned',
    };
  };
  const plans: Array<ReturnType<typeof planOf>> = [];
  const reported = await recordToasts();
  const view = await mountGitView({
    root, nested: [api, web], complete: true, statuses: commitBoxProject(root), hold: [execute],
    routes: ({ url, directory, body, posted }) => {
      if (url.pathname === '/api/source-control/binding') {
        return Response.json({
          status: 'missing', revision: 0, binding: null,
          repository: { repositoryId: `repository ${directory}`, configRevision: 'config', bare: false, remotes: [{ name: 'origin', fetch: endpoint, push: endpoint }] },
        });
      }
      if (url.pathname === '/api/git/remotes') return Response.json([{ name: 'origin', fetchUrl: endpoint.displayUrl, pushUrl: endpoint.displayUrl }]);
      if (url.pathname === '/api/git/branches') return Response.json({ all: ['main'], current: 'main', branches: { main: { commit: 'abc1234' } } });
      if (url.pathname === '/api/git/log') return Response.json({ all: [], latest: null, total: 0 });
      if (url.pathname === '/api/git/network-operations') {
        posted.push({ route: 'fetch', directory: body.directory ?? null, body });
        plans.push(planOf(body));
        return Response.json(plans.at(-1));
      }
      return undefined;
    },
  });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(api);
  await view.until(() => view.button('More sync actions')?.disabled === false);

  await view.click(view.button('More sync actions'));
  const fetchItem = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) => entry.textContent?.includes('Fetch from'));
  await view.until(() => Boolean(fetchItem()));
  await view.click(fetchItem());
  await view.until(() => view.held(execute) === 1);
  await view.activate(web);
  view.release(execute, Response.json({ ...plans[0], state: 'succeeded', completedSteps: ['validated', 'transferred'] }));
  const afterFetch = () => view.requests.slice(view.requests.indexOf(`${execute} `) + 1);
  await view.until(() => afterFetch().includes('/api/git/log /api'));

  expect(view.posted.filter((post) => post.route === 'fetch').map((post) => post.directory)).toEqual([api]);
  expect(reported).toEqual(['success: Fetched from origin (in api)']);
  expect(view.rowOf(web)?.getAttribute('aria-current')).toBe('true');
}, 90_000);

test('a folder that is no repository with two clean repositories inside lists them and names the active one', async () => {
  const root = '/project-plain-folder-two';
  const [one, two] = [`${root}/one`, `${root}/two`];
  const view = await mountGitView({ root, nested: [one, two], complete: true, statuses: [[one, status('main')], [two, status('main')]] });
  await view.until(() => Boolean(view.container.querySelector('[data-clean-repositories]')));

  expect(view.container.querySelector('[data-clean-repositories]')?.textContent).toContain('2 repositories without changes');
  expect(view.container.querySelector('[data-git-header-repository]')?.textContent).toBe('one');
  expect(view.container.textContent).toContain('Working tree clean');
}, 30_000);

const publishingProject = (root: string): Array<[string, GitStatus]> => [
  [root, status('main', [changed('README.md')])],
  [`${root}/api`, { ...status('main', [staged('src/index.ts'), changed('src/other.ts')]), tracking: 'origin/main', ahead: 1 }],
  [`${root}/web`, { ...status('main', [staged('src/app.ts'), changed('src/more.ts')]), tracking: 'origin/main', ahead: 1 }],
];

test('a push remembered for one repository is not reused for a push in another', async () => {
  const root = '/project-remembered-push';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const reported = await recordToasts();
  const view = await mountGitView({ root, nested: [api, web], complete: true, statuses: publishingProject(root), hold: ['/api/git/commit'], routes: remoteRoutes('remembered') });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(api);
  await view.writeDraft('api: change');
  await view.until(() => view.button('Commit and sync')?.disabled === false);
  await view.click(view.button('Commit and sync'));
  await view.until(() => view.held('/api/git/commit') === 1);
  await view.activate(web);
  view.release('/api/git/commit');
  await view.until(() => view.requests.includes('/api/git/network-operations/remembered-1/execute '));
  await view.until(() => view.requests.slice(view.requests.indexOf('/api/git/network-operations/remembered-1/execute ')).includes('/api/git/log /api'));

  await view.writeDraft('web: change');
  await view.until(() => view.button('Commit and sync')?.disabled === false);
  await view.click(view.button('Commit and sync'));
  await view.until(() => view.held('/api/git/commit') === 1);
  view.release('/api/git/commit');
  await view.until(() => view.posted.filter((post) => post.route === 'push').length === 2);

  expect(view.posted.filter((post) => post.route === 'commit').map((post) => post.directory)).toEqual([api, web]);
  expect(view.posted.filter((post) => post.route === 'push').map((post) => post.directory)).toEqual([api, web]);
  await view.until(() => reported.length === 4);
  // The push line is worded by the hour and the weekday; what is owed here is the repository it names.
  expect([reported[0], reported[2]]).toEqual(['success: Commit created (in api)', 'success: Commit created']);
  expect([reported[1], reported[3]].map((line) => [line.startsWith('success: '), line.endsWith(' (in api)'), line.includes(' (in ')])).toEqual([[true, true, true], [true, false, false]]);
}, 120_000);

test('a sync finishes, is reported and refreshes its repository when another repository is opened while it runs', async () => {
  const root = '/project-sync-elsewhere';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const execute = '/api/git/network-operations/sync-elsewhere-1/execute';
  const reported = await recordToasts();
  const view = await mountGitView({ root, nested: [api, web], complete: true, statuses: publishingProject(root), hold: [execute], routes: remoteRoutes('sync-elsewhere') });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(api);
  await view.until(() => view.button('Sync Changes')?.disabled === false);

  await view.click(view.button('Sync Changes'));
  await view.until(() => view.held(execute) === 1);
  await view.activate(web);
  view.release(execute);
  const afterSync = () => view.requests.slice(view.requests.indexOf(`${execute} `) + 1);
  await view.until(() => afterSync().includes('/api/git/log /api'));

  expect(view.posted.filter((post) => post.route === 'sync').map((post) => post.directory)).toEqual([api]);
  expect(reported).toEqual(['success: Pushed to origin (in api)']);
  expect(view.rowOf(web)?.getAttribute('aria-current')).toBe('true');
}, 120_000);

test('a request for a file that is no change ends with the next read of its repository, or as soon as the user picks a repository', async () => {
  const root = '/project-request-expires';
  const web = `${root}/web`;
  const view = await mountGitView({
    root, nested: [web], complete: true,
    statuses: [[root, status('main', [changed('README.md')])], [web, status('main', [changed('src/app.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  const { useUIStore } = await import('@/stores/useUIStore');
  const { sessionEvents } = await import('@/lib/sessionEvents');
  const readsOf = (directory: string) => view.statusReads.filter((read) => read === directory).length;
  const ask = (path: string) => act(async () => useUIStore.setState({ pendingDiffFile: path, pendingDiffStaged: false, pendingDiffScope: 'working' }));
  const change = async (paths: string[]) => {
    view.statuses.set(web, status('main', paths.map(changed)));
    await act(async () => sessionEvents.requestGitRefresh({ directory: web }));
    await view.until(() => view.rowOf(web)?.textContent?.endsWith(String(paths.length)) === true);
    await view.frames(8);
  };

  const before = readsOf(web);
  await ask('web/src/gone.ts');
  await view.until(() => view.rowOf(web)?.getAttribute('aria-current') === 'true');
  await view.until(() => readsOf(web) > before);
  await view.frames(8);
  await change(['src/app.ts', 'src/gone.ts']);
  expect(view.expandedFiles()).toEqual([]);

  const unread = readsOf(web);
  await ask('web/src/later.ts');
  await view.frames(4);
  await view.activate(root);
  expect(readsOf(web)).toBe(unread);
  await change(['src/app.ts', 'src/gone.ts', 'src/later.ts']);
  expect(view.expandedFiles()).toEqual([]);
  expect(view.rowOf(root)?.getAttribute('aria-current')).toBe('true');

  await ask('web/src/app.ts');
  await view.until(() => view.expandedFiles().length === 1);
  expect(view.expandedFiles()).toEqual(['/web src/app.ts']);
  expect(view.rowOf(web)?.getAttribute('aria-current')).toBe('true');
}, 120_000);

test('commit and sync is not offered while its repository has a network operation running; commit is', async () => {
  const root = '/project-commit-during-fetch';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const execute = '/api/git/network-operations/during-fetch-1/execute';
  const view = await mountGitView({ root, nested: [api, web], complete: true, statuses: publishingProject(root), hold: [execute], routes: remoteRoutes('during-fetch') });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(api);
  await view.writeDraft('api: change');
  await view.until(() => view.button('Commit and sync')?.disabled === false);

  await view.click(view.button('More sync actions'));
  const fetchItem = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) => entry.textContent?.includes('Fetch from'));
  await view.until(() => Boolean(fetchItem()));
  await view.click(fetchItem());
  await view.until(() => view.held(execute) === 1);

  expect(view.button('Commit and sync')?.disabled).toBe(true);
  expect(view.button('Commit')?.disabled).toBe(false);
  view.release(execute);
  await view.until(() => view.button('Commit and sync')?.disabled === false);
}, 120_000);

test('a discovered folder that turns out to be no repository does not switch the repository list on', async () => {
  const root = '/project-folder-no-repository';
  const view = await mountGitView({ root, nested: [`${root}/notes`], complete: true, statuses: [[root, status('main', [changed('README.md')])]] });
  await view.until(() => Boolean(view.container.querySelector('button[aria-label="Stage README.md"]')));
  await view.frames(20);

  expect(view.repositoryRows().map((row) => row.getAttribute('data-repository-row'))).toEqual([]);
  expect(Boolean(view.container.querySelector('[data-git-header-repository]'))).toBe(false);
  expect(view.commitTitle()).toBe('Commit');
}, 120_000);

test('a sync that is refused before it starts still refreshes its repository', async () => {
  const root = '/project-sync-refused';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const reported = await recordToasts();
  const remote = remoteRoutes('sync-refused');
  let refuses = false;
  const view = await mountGitView({
    root, nested: [api, web], complete: true, statuses: publishingProject(root),
    routes: (request) => {
      if (refuses && request.url.pathname === '/api/source-control/binding') {
        return Response.json({ status: 'missing', revision: 0, binding: null, repository: { repositoryId: `repository ${request.directory}`, configRevision: 'config', bare: false, remotes: [] } });
      }
      return remote(request);
    },
  });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(api);
  await view.until(() => view.button('Sync Changes')?.disabled === false);
  refuses = true;
  const pressedAt = view.requests.length;

  await view.click(view.button('Sync Changes'));
  await view.until(() => reported.length > 0);
  await view.until(() => view.requests.slice(pressedAt).includes('/api/git/log /api'));
  expect(reported).toEqual(['info: This repository has no remote to publish to.']);
  expect(view.posted.filter((post) => post.route === 'sync')).toEqual([]);
}, 120_000);

test('a sync is cancelled when the branch of its own repository changes before anything is sent', async () => {
  const root = '/project-sync-branch-changed';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const destinations = '/api/git/contributor-destinations';
  const reported = await recordToasts();
  const view = await mountGitView({ root, nested: [api, web], complete: true, statuses: publishingProject(root), hold: [destinations], routes: remoteRoutes('sync-branch-changed') });
  await view.until(() => view.repositoryRows().length === 3);
  await view.activate(api);
  await view.until(() => view.button('Sync Changes')?.disabled === false);
  const { sessionEvents } = await import('@/lib/sessionEvents');

  await view.click(view.button('Sync Changes'));
  await view.until(() => view.held(destinations) === 1);
  const before = view.statuses.get(api);
  if (before) view.statuses.set(api, { ...before, current: 'other', tracking: 'origin/other' });
  await act(async () => sessionEvents.requestGitRefresh({ directory: api }));
  await view.until(() => view.rowOf(api)?.textContent?.includes('other') === true);
  view.release(destinations);
  await view.until(() => reported.length > 0);

  expect(reported).toEqual(['info: The branch or its remotes changed in the meantime. Nothing was pushed; choose where to push again.']);
  expect(view.posted.filter((post) => post.route === 'sync')).toEqual([]);
}, 120_000);

test('a file staged in a repository that was not the active one stays staged when a status read answers before the stage does', async () => {
  const root = '/project-stage-read-race';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const view = await mountGitView({
    root, nested: [api, web], complete: true, hold: ['/api/git/stage'],
    statuses: [[root, status('main', [changed('README.md')])], [api, status('main', [changed('src/index.ts')])], [web, status('main', [changed('src/index.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 3);
  await view.until(() => Boolean(view.stageButtonIn(api, 'src/index.ts')));
  const readsOf = (directory: string) => view.statusReads.filter((read) => read === directory).length;
  const before = readsOf(api);

  await view.click(view.stageButtonIn(api, 'src/index.ts'));
  await view.until(() => view.held('/api/git/stage') === 1);
  await view.until(() => readsOf(api) > before);
  await view.frames(8);
  view.release('/api/git/stage');
  await view.until(() => view.posted.some((post) => post.route === 'stage'));
  const inOrder = () => [...view.container.querySelectorAll('button[aria-label$="tage src/index.ts"]')].map((button) => button.getAttribute('aria-label'));
  const soon = performance.now() + 3000;
  while (inOrder()[0] !== 'Unstage src/index.ts' && performance.now() < soon) await view.frames(1);

  expect(inOrder()).toEqual(['Unstage src/index.ts', 'Stage src/index.ts']);
}, 120_000);

test('a conflict reported for one repository keeps that repository: its dialog aborts there after another repository was made active', async () => {
  const root = '/project-conflict-elsewhere';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const merging: GitStatus = { ...status('main', [changed('src/index.ts')]), mergeInProgress: { head: 'abc1234', message: 'Merge feature' } };
  const view = await mountGitView({
    root, nested: [api, web], complete: true, hold: ['/api/git/merge/continue'],
    statuses: [[root, status('main', [changed('README.md')])], [api, merging], [web, status('main', [changed('src/index.ts')])]],
    routes: ({ url, directory, posted }) => {
      if (url.pathname === '/api/git/merge/continue') return Response.json({ success: false, conflict: true, conflictFiles: ['src/index.ts'] });
      if (url.pathname === '/api/git/conflict-details') return Response.json({ error: 'not read here' }, { status: 500 });
      if (url.pathname !== '/api/git/merge/abort') return undefined;
      posted.push({ route: 'abort', directory, body: {} });
      return Response.json({ success: true });
    },
  });
  await view.until(() => view.repositoryRows().length === 3);
  const named = (label: string) => [...document.querySelectorAll<HTMLElement>('button')].find((entry) => entry.textContent?.trim() === label);

  await view.activate(api);
  await view.until(() => Boolean(named('Continue')));
  await view.click(named('Continue'));
  await view.until(() => view.held('/api/git/merge/continue') === 1);
  await view.activate(web);
  view.release('/api/git/merge/continue');
  await view.until(() => Boolean(named('Abort Merge')));
  await view.click(named('Abort Merge'));
  await view.until(() => view.posted.some((post) => post.route === 'abort'));

  expect(view.posted.filter((post) => post.route === 'abort').map((post) => post.directory)).toEqual([api]);
}, 120_000);

test('Commit sends the staged paths and asks for nothing more to be staged, so a later edit of a staged file stays out', async () => {
  const root = '/project-commit-request';
  const view = await mountGitView({ root, statuses: [[root, status('main', [{ path: 'src/index.ts', index: 'M', working_dir: 'M' }, changed('README.md')])]] });
  await view.until(() => Boolean(view.container.querySelector('button[aria-label="Unstage src/index.ts"]')));

  await view.writeDraft('change the index');
  await view.until(() => view.button('Commit')?.disabled === false);
  await view.click(view.button('Commit'));
  await view.until(() => view.posted.some((post) => post.route === 'commit'));

  expect(view.posted.filter((post) => post.route === 'commit').map((post) => post.body)).toEqual([
    { message: 'change the index', addAll: false, files: ['src/index.ts'], stageFiles: [] },
  ]);
}, 120_000);

test('the question before a discard names the repository when several are listed, and only then', async () => {
  const question = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].map((dialog) => dialog.textContent ?? '').join(' ');
  const ask = async (view: Awaited<ReturnType<typeof mountGitView>>, directory: string) => {
    const discard = () => view.headerIn(directory, 'src/index.ts')?.querySelector<HTMLElement>('button[aria-label="Revert changes in src/index.ts"]');
    await act(async () => view.headerIn(directory, 'src/index.ts')?.focus());
    await view.until(() => Boolean(discard()));
    await view.click(discard());
    await view.until(() => question().includes('This will discard'));
  };
  const root = '/project-discard-question';
  const web = `${root}/web`;
  const listed = await mountGitView({ root, nested: [web, `${root}/docs`], complete: true, statuses: sharedPathProject(root) });
  await listed.until(() => listed.repositoryRows().length === 2);
  await ask(listed, web);
  expect(question()).toContain('This will discard your local changes in src/index.ts in web.');
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  const one = '/project-discard-one';
  const single = await mountGitView({ root: one, statuses: [[one, status('main', [changed('src/index.ts')])]] });
  await single.until(() => Boolean(single.container.querySelector('button[aria-label="Stage src/index.ts"]')));
  const header = () => single.container.querySelector<HTMLElement>('[role="button"][aria-expanded]');
  await act(async () => header()?.focus());
  await single.until(() => Boolean(single.container.querySelector('button[aria-label="Revert changes in src/index.ts"]')));
  await single.click(single.container.querySelector<HTMLElement>('button[aria-label="Revert changes in src/index.ts"]'));
  await single.until(() => question().includes('This will discard'));
  expect(question()).toContain('This will discard your local changes in src/index.ts.');
}, 120_000);

test('a comment on a file of the one repository inside a folder is kept under its path from the folder', async () => {
  const root = '/project-folder-label';
  const only = `${root}/only`;
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
  const { readComposerDraftTarget } = await import('@/hooks/useComposerAddress');
  const view = await mountGitView({ root, nested: [only], complete: true, statuses: [[only, status('main', [changed('src/index.ts')])]] });
  await view.until(() => Boolean(view.container.querySelector('button[aria-label="Stage src/index.ts"]')));
  await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_folder_label' }));
  const target = readComposerDraftTarget(root);
  const note = (fileLabel: string, text: string) => ({
    source: 'diff' as const, fileLabel, startLine: 0, endLine: 0, code: '', language: '', text, origin: { kind: 'working-tree' as const },
  });
  await act(async () => {
    if (!target) return;
    useInlineCommentDraftStore.getState().addDraft(target, note('only/src/index.ts', 'a note under the folder path'));
    useInlineCommentDraftStore.getState().addDraft(target, note('src/index.ts', 'a note under the bare path'));
  });
  await view.until(() => view.container.textContent?.includes('a note under the folder path') === true);

  expect(view.container.textContent).not.toContain('a note under the bare path');
  expect(view.container.querySelector('[data-git-header-repository]')?.textContent).toBe('only');
  await act(async () => {
    if (target) useInlineCommentDraftStore.getState().clearDrafts(target);
    useSessionUIStore.setState({ currentSessionId: null });
  });
}, 120_000);

const item = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((entry) => entry.textContent?.trim() === label);
const pressIn = (title: string, label: string) => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')]
  .filter((dialog) => dialog.textContent?.includes(title))
  .flatMap((dialog) => [...dialog.querySelectorAll<HTMLButtonElement>('button')])
  .find((entry) => entry.textContent?.trim() === label);

test('stash and retry acts in the repository the merge was refused in, after another repository became active', async () => {
  const root = '/project-stash-retry';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const { useUIStore } = await import('@/stores/useUIStore');
  const remote = remoteRoutes('stash-retry');
  const view = await mountGitView({
    root, nested: [api, web], complete: true, hold: ['/api/git/merge'],
    statuses: [[root, status('main', [changed('README.md')])], [api, status('feature', [changed('src/index.ts')])], [web, status('main', [changed('src/app.ts')])]],
    routes: (request) => {
      const { url, directory, posted } = request;
      if (url.pathname === '/api/git/branches') {
        const current = directory === api ? 'feature' : 'main';
        return Response.json({ all: ['feature', 'main'], current, branches: { main: { commit: 'abc1234' }, feature: { commit: 'def5678' } } });
      }
      if (url.pathname === '/api/git/branch-base') return Response.json({ base: 'main' });
      if (url.pathname === '/api/git/merge') return Response.json({ error: 'Your local changes would be overwritten by merge' }, { status: 500 });
      if (url.pathname === '/api/git/stashes') return Response.json({ stashes: [] });
      if (url.pathname !== '/api/git/stash') return remote(request);
      posted.push({ route: 'stash', directory, body: {} });
      return Response.json({ success: true });
    },
  });
  await view.until(() => view.repositoryRows().length === 3);

  await view.activate(api);
  await view.click(view.button('Repository views'));
  await view.until(() => Boolean(item('Update branch')));
  await view.click(item('Update branch'));
  await view.until(() => pressIn('Update branch', 'Merge')?.disabled === false);
  await view.click(pressIn('Update branch', 'Merge'));
  await view.until(() => view.held('/api/git/merge') === 1);
  await act(async () => useUIStore.setState({ pendingDiffFile: 'web/src/app.ts', pendingDiffStaged: false, pendingDiffScope: 'working' }));
  await view.until(() => view.rowOf(web)?.getAttribute('aria-current') === 'true');
  view.release('/api/git/merge');
  await view.until(() => Boolean(pressIn('Uncommitted Changes', 'Merge')));
  await view.click(pressIn('Uncommitted Changes', 'Merge'));
  await view.until(() => view.posted.some((post) => post.route === 'stash'));

  expect(view.posted.filter((post) => post.route === 'stash').map((post) => post.directory)).toEqual([api]);
}, 120_000);

for (const [operation, late] of [['Merge', 'binding'], ['Merge', 'plan'], ['Rebase', 'plan']] as const) test(`Update branch whose remote ${late} answers after a switch away and back runs no fetch, ref lookup or ${operation.toLowerCase()}`, async () => {
  const root = `/project-late-update-${operation}-${late}`;
  const remote = remoteRoutes(`late-update-${operation}-${late}`);
  const view = await mountGitView({
    root, complete: true, statuses: [[root, status('feature')]],
    routes: (request) => {
      if (request.url.pathname === '/api/git/branches') {
        return Response.json({ all: ['feature', 'main', 'remotes/origin/main'], current: 'feature', branches: { main: { commit: 'abc1234' }, feature: { commit: 'def5678' } } });
      }
      if (request.url.pathname === '/api/git/branch-base') return Response.json({ base: 'main' });
      return remote(request);
    },
  });
  cleanups.push(() => openOnServer(view, 'first'));
  await view.until(() => Boolean(view.button('Repository views')));
  await view.click(view.button('Repository views'));
  await view.until(() => Boolean(item('Update branch')));
  await view.click(item('Update branch'));
  if (operation === 'Rebase') {
    const rebase = () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((button) => button.textContent?.trim().startsWith('Rebase') && button.textContent.trim() !== 'Rebase');
    await view.until(() => Boolean(rebase()));
    await view.click(rebase());
  }
  await view.until(() => Boolean(pressIn('Update branch', 'main')));
  await view.click(pressIn('Update branch', 'main'));
  const remoteMain = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((entry) => entry.textContent?.trim() === 'origin/main');
  await view.until(() => Boolean(remoteMain()));
  await view.click(remoteMain());
  await view.until(() => pressIn('Update branch', operation)?.disabled === false);
  let holding = true;
  const held = holdFrom((path) => holding && path === (late === 'binding' ? '/api/source-control/binding' : '/api/git/network-operations'));
  await view.click(pressIn('Update branch', operation));
  await view.until(() => held.held === 1);
  holding = false;
  const asked: string[] = [];
  const serve = globalThis.fetch;
  globalThis.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname.endsWith('/execute') || url.searchParams.has('to') || /^\/api\/git\/(merge|rebase)$/.test(url.pathname)) asked.push(url.pathname);
    return serve(input, init);
  }, serve);
  await openOnServer(view, 'other');
  await openOnServer(view, 'first');
  const planned = view.posted.length;
  await act(async () => held.answer());
  await view.frames(20);
  expect({ asked, planned: view.posted.length - planned }).toEqual({ asked: [], planned: 0 });
}, 60_000);

// Two servers with the same session ID and repository path, each with a merge in conflict.
const mountMergeInConflict = async (root: string) => {
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const conflicted: GitStatus = { ...status('main', [changed('src/index.ts')]), mergeInProgress: { head: 'abc1234', message: 'Merge feature' } };
  const view = await mountGitView({
    root, complete: true, statuses: [[root, conflicted]],
    routes: ({ url }) => {
      if (url.pathname === '/api/git/merge/continue') return Response.json({ success: false, conflict: true, conflictFiles: ['src/index.ts'] });
      if (url.pathname === '/api/git/conflict-details') return Response.json({ error: 'not read here' }, { status: 500 });
      if (url.pathname === '/api/git/merge/abort') return Response.json({ success: true });
      return undefined;
    },
  });
  cleanups.push(async () => {
    await act(async () => useSessionUIStore.setState({ currentSessionId: null }));
    await openOnServer(view, 'first');
  });
  await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_shared_id' }));
  const named = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((entry) => entry.textContent?.trim() === label);
  const press = async (label: string) => {
    await view.until(() => named(label)?.disabled === false);
    await view.click(named(label));
  };
  return { view, press, dialogOpen: () => Boolean(named('Abort Merge')), mergeShown: () => Boolean(named('Continue')) };
};

for (const answer of ['abort', 'conflict'] as const) test(`a late ${answer} on one server leaves the saved conflict of another server with the same session and path alone`, async () => {
  const { view, press, dialogOpen, mergeShown } = await mountMergeInConflict(`/project-conflict-record-${answer}`);
  const route = answer === 'abort' ? '/api/git/merge/abort' : '/api/git/merge/continue';
  let holding = true;
  const held = holdFrom((path) => holding && path === route);
  await press('Continue');
  if (answer === 'abort') await press('Abort Merge');
  await view.until(() => held.held === 1);
  holding = false;

  await openOnServer(view, 'other');
  await view.until(mergeShown);
  await view.frames(5);
  expect(dialogOpen()).toBe(false);
  if (answer === 'abort') {
    await press('Continue');
    await view.until(dialogOpen);
  }
  await act(async () => held.answer());
  await view.frames(5);
  await openOnServer(view, 'other');
  await view.until(mergeShown);
  await view.frames(5);
  expect(dialogOpen()).toBe(answer === 'abort');
}, 60_000);

test('a conflict dialog reopened after a switch away and back closes when the abort sent before the switch lands', async () => {
  const root = '/project-conflict-return';
  const { view, press, dialogOpen, mergeShown } = await mountMergeInConflict(root);
  const held = holdFrom((path) => path === '/api/git/merge/abort');
  await press('Continue');
  await press('Abort Merge');
  await view.until(() => held.held === 1);
  await openOnServer(view, 'other');
  await openOnServer(view, 'first');
  await view.until(() => mergeShown() && dialogOpen());
  await view.frames(5);
  expect(dialogOpen()).toBe(true);

  view.statuses.set(root, status('main'));
  await act(async () => held.answer());
  await view.until(() => !dialogOpen());
  await openOnServer(view, 'first');
  await view.until(() => view.container.textContent?.includes('Working tree clean') === true);
  expect(dialogOpen()).toBe(false);
}, 60_000);

test('a conflict dialog reopened after the merge ended elsewhere closes with the next status read, though the status did not change', async () => {
  const root = '/project-conflict-ended-elsewhere';
  const { view, press, dialogOpen, mergeShown } = await mountMergeInConflict(root);
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { sessionEvents } = await import('@/lib/sessionEvents');
  const openSession = (id: string) => act(async () => useSessionUIStore.setState({ currentSessionId: id }));
  await press('Continue');
  await view.until(dialogOpen);
  await view.click([...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((entry) => entry.textContent?.trim() === 'Close' || entry.getAttribute('aria-label') === 'Close'));
  await view.until(() => !dialogOpen());
  view.statuses.set(root, status('main'));
  await act(async () => sessionEvents.requestGitRefresh({ directory: root }));
  await view.until(() => !mergeShown());

  await openSession('ses_other_id');
  await view.frames(5);
  await openSession('ses_shared_id');
  expect(dialogOpen()).toBe(true);
  await act(async () => sessionEvents.requestGitRefresh({ directory: root }));
  await view.until(() => !dialogOpen());
}, 60_000);

type Stash = { hash: string; message: string };

// Each stash and retry names its stash with an id of its own; the assertions compare the rest.
const messagesOf = (list: Stash[]) => list.map((entry) => entry.message.replace(/ \[[0-9a-f]{8}\]$/, ''));

const DROP_NEEDS_SINGLE = 'Dropping a stash by hash needs it to be the only stash listed, but several stashes are listed; the stash is still listed.';
const DROP_NEEDS_NEWER_GIT = 'Dropping a stash by hash needs Git 2.33.1 or later; this Git is 2.33.0; the stash is still listed.';

// Update branch on `feature` with README.md changed, through the stash dialog.
// `stashes` is the list every worktree shares, newest first; `push` adds to it
// and returns whether it stashed anything.
const updateBranchWithStash = async (root: string, stashes: Stash[], push: (message: string) => boolean, { listFailsBeforePush = false, listFailsAfterPush = false, pushFails = false, retryFails = false, retryConflicts = false, applyFails = false, dropError = '', operation = 'Merge', across = false } = {}) => {
  const popped: string[] = [];
  const applied: (string | undefined)[] = [];
  const dropAttempts: (string | undefined)[] = [];
  let merges = 0;
  let pushed = false;
  let late: string[] = [];
  let revisionAtApply = -1;
  const { useGitStore } = await import('@/stores/useGitStore');
  const indexRevision = () => useGitStore.getState().directories.get(root)?.indexRevision ?? 0;
  const remote = remoteRoutes(root);
  const toasts = await recordToasts();
  const view = await mountGitView({
    root, complete: true,
    statuses: [[root, status('feature', [changed('README.md')])]],
    routes: (request) => {
      const { url, body } = request;
      if (url.pathname === '/api/git/branches') {
        return Response.json({ all: ['feature', 'main'], current: 'feature', branches: { main: { commit: 'abc1234' }, feature: { commit: 'def5678' } } });
      }
      if (url.pathname === '/api/git/branch-base') return Response.json({ base: 'main' });
      if (url.pathname === '/api/git/stashes') {
        if (pushed ? listFailsAfterPush : listFailsBeforePush) return Response.json({ error: 'Failed to list stashes' }, { status: 500 });
        return Response.json({ stashes: stashes.map((entry, index) => ({ ...entry, ref: `stash@{${index}}`, relativeTime: 'now' })) });
      }
      if (url.pathname === '/api/git/stash') {
        pushed = true;
        const message = body.message ?? '';
        const created = push(message);
        // A failed push may still have stashed: the reply can be lost on its way back.
        if (pushFails) return Response.json({ error: 'Bad Gateway' }, { status: 502 });
        return Response.json({ success: true, created, message, output: '' });
      }
      if (url.pathname === `/api/git/${operation.toLowerCase()}`) {
        merges += 1;
        if (merges === 1) return Response.json({ error: 'Your local changes would be overwritten by merge' }, { status: 500 });
        if (retryFails) return Response.json({ error: 'fatal: refusing to merge unrelated histories' }, { status: 500 });
        if (retryConflicts) return Response.json({ success: false, conflict: true, conflictFiles: ['README.md'] });
        return Response.json({ success: true, conflict: false });
      }
      if (url.pathname === '/api/git/stash/apply') {
        revisionAtApply = indexRevision();
        applied.push(body.ref);
        if (applyFails) return Response.json({ error: 'error: could not restore untracked files from stash' }, { status: 500 });
        if (!stashes.some((entry) => body.ref === entry.hash)) return Response.json({ error: 'Unknown stash hash' }, { status: 400 });
        return Response.json({ success: true, ref: body.ref });
      }
      if (url.pathname === '/api/git/stash/drop') {
        dropAttempts.push(body.ref);
        if (dropError || stashes.length !== 1) return Response.json({ error: dropError || DROP_NEEDS_SINGLE }, { status: 500 });
        const index = stashes.findIndex((entry) => body.ref === entry.hash);
        if (index < 0) return Response.json({ error: 'This stash is no longer in the list' }, { status: 500 });
        popped.push(...messagesOf(stashes.splice(index, 1)));
        return Response.json({ success: true, ref: body.ref });
      }
      return remote(request);
    },
  });
  await view.until(() => Boolean(view.button('Stage README.md')));

  await view.click(view.button('Repository views'));
  await view.until(() => Boolean(item('Update branch')));
  await view.click(item('Update branch'));
  if (operation === 'Rebase') {
    const rebase = () => [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((button) => button.textContent?.trim().startsWith('Rebase') && button.textContent.trim() !== 'Rebase');
    await view.until(() => Boolean(rebase()));
    await view.click(rebase());
  }
  await view.until(() => pressIn('Update branch', operation)?.disabled === false);
  await view.click(pressIn('Update branch', operation));
  await view.until(() => Boolean(pressIn('Uncommitted Changes', operation)));
  const held = across ? holdFrom((path) => (pushFails ? pushed && path === '/api/git/stashes' : path === '/api/git/stash')) : null;
  await view.click(pressIn('Uncommitted Changes', operation));
  if (held) {
    await view.until(() => held.held === 1);
    toasts.splice(0);
    late = await answerOnAnotherServer(view, held.answer);
  }
  // The dialog closes when the retry ends, and stays with its Merge button back when the retry fails.
  await view.until(() => !document.querySelector('[aria-label="Restore stashed changes after operation"]') || Boolean(pressIn('Uncommitted Changes', operation)));
  return { popped, applied, dropAttempts, merges, toasts, revisionAtApply, indexRevision, late };
};

for (const pushFails of [false, true]) test(`stash and retry whose ${pushFails ? 'lookup after a failed stash' : 'stash'} answers after a switch to another server sends and shows nothing`, async () => {
  const stashes: Stash[] = [];
  const { merges, applied, dropAttempts, toasts, late } = await updateBranchWithStash(`/project-stash-switch-${pushFails}`, stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    return true;
  }, { across: true, pushFails });
  expect({ merges, applied, dropAttempts, toasts, late }).toEqual({ merges: 1, applied: [], dropAttempts: [], toasts: [], late: [] });
}, 60_000);

test('stash and retry applies its own stash once and drops it when cleanup is available', async () => {
  const stashes: Stash[] = [];
  const hash = 'a'.repeat(40);
  const { applied, dropAttempts, toasts } = await updateBranchWithStash('/project-stash-cleanup', stashes, (message) => {
    stashes.unshift({ hash, message: `On feature: ${message}` });
    return true;
  });

  expect(applied).toEqual([hash]);
  expect(dropAttempts).toEqual([hash]);
  expect(stashes).toEqual([]);
  expect(toasts).toEqual(['success: Merged main into feature', 'success: Stashed changes restored']);
}, 120_000);

test('stash and retry restores its own changes and keeps both stashes when another worktree stashed right after it', async () => {
  const stashes: Stash[] = [];
  const { popped, applied, dropAttempts, toasts } = await updateBranchWithStash('/project-stash-restore', stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    stashes.unshift({ hash: 'b'.repeat(40), message: 'On other-task: Other worktree stash' });
    return true;
  });

  expect(popped).toEqual([]);
  expect(applied).toEqual(['a'.repeat(40)]);
  expect(dropAttempts).toEqual(applied);
  expect(messagesOf(stashes)).toEqual(['On other-task: Other worktree stash', 'On feature: Auto-stash before merge with main']);
  expect(toasts).toEqual(['success: Merged main into feature', `warning: Stashed changes restored: ${DROP_NEEDS_SINGLE}`]);
}, 120_000);

// Another worktree updates against the same branch at the same moment: its auto-stash
// lands between this retry's two list reads with the same operation and branch label.
const sameLabelStashLandsToo = (stashes: Stash[]) => (message: string) => {
  stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
  stashes.unshift({ hash: 'b'.repeat(40), message: 'On other-task: Auto-stash before merge with main [0000beef]' });
  return true;
};

test('stash and retry keeps its stash when another worktree auto-stashed against the same branch meanwhile', async () => {
  const stashes: Stash[] = [];
  const { popped, applied, toasts } = await updateBranchWithStash('/project-stash-same-label', stashes, sameLabelStashLandsToo(stashes));

  expect(popped).toEqual([]);
  expect(applied).toEqual(['a'.repeat(40)]);
  expect(messagesOf(stashes)).toEqual(['On other-task: Auto-stash before merge with main', 'On feature: Auto-stash before merge with main']);
  expect(toasts).toEqual(['success: Merged main into feature', `warning: Stashed changes restored: ${DROP_NEEDS_SINGLE}`]);
}, 120_000);

test('stash and retry keeps its stash when the merge fails and another worktree auto-stashed against the same branch meanwhile', async () => {
  const stashes: Stash[] = [];
  const { popped, applied, toasts } = await updateBranchWithStash('/project-stash-same-label-failed', stashes, sameLabelStashLandsToo(stashes), { retryFails: true });

  expect(popped).toEqual([]);
  expect(applied).toEqual(['a'.repeat(40)]);
  expect(messagesOf(stashes)).toEqual(['On other-task: Auto-stash before merge with main', 'On feature: Auto-stash before merge with main']);
  expect(toasts).toEqual([`warning: Stashed changes restored: ${DROP_NEEDS_SINGLE}`, 'error: fatal: refusing to merge unrelated histories']);
}, 120_000);

for (const operation of ['Merge', 'Rebase']) test(`stash and retry applies and drops nothing when the retried ${operation.toLowerCase()} conflicts`, async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, merges, toasts } = await updateBranchWithStash(`/project-stash-conflict-${operation}`, stashes, sameLabelStashLandsToo(stashes), { retryConflicts: true, operation });

  expect(merges).toBe(2);
  expect(applied).toEqual([]);
  expect(dropAttempts).toEqual([]);
  expect(stashes.map(({ hash }) => hash)).toEqual(['b'.repeat(40), 'a'.repeat(40)]);
  expect(toasts).toEqual(['info: Restore the stash manually']);
}, 120_000);

test('stash and retry restores no stash and says to restore by hand when two new stashes carry its name', async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, toasts } = await updateBranchWithStash('/project-stash-ambiguous', stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    stashes.unshift({ hash: 'd'.repeat(40), message: `On feature: ${message}` });
    return true;
  });

  expect(applied).toEqual([]);
  expect(dropAttempts).toEqual([]);
  expect(stashes.map((entry) => entry.hash)).toEqual(['d'.repeat(40), 'a'.repeat(40)]);
  expect(toasts).toEqual(['success: Merged main into feature', 'info: Restore the stash manually']);
}, 120_000);

// The push stashes nothing, and another worktree's stash with the same label lands between the two list reads.
const otherWorktreeStashesInstead = (stashes: Stash[]) => () => {
  stashes.unshift({ hash: 'b'.repeat(40), message: 'On other-task: Auto-stash before merge with main [0000beef]' });
  return false;
};

test('stash and retry restores no stash when its push stashed nothing, though another worktree auto-stashed against the same branch meanwhile', async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, toasts } = await updateBranchWithStash('/project-stash-nothing', stashes, otherWorktreeStashesInstead(stashes));

  expect(applied).toEqual([]);
  expect(dropAttempts).toEqual([]);
  expect(messagesOf(stashes)).toEqual(['On other-task: Auto-stash before merge with main']);
  expect(toasts).toEqual(['success: Merged main into feature']);
}, 120_000);

test('stash and retry restores no stash when its push stashed nothing and the merge then fails, though another worktree auto-stashed against the same branch meanwhile', async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, toasts } = await updateBranchWithStash('/project-stash-nothing-failed', stashes, otherWorktreeStashesInstead(stashes), { retryFails: true });

  expect(applied).toEqual([]);
  expect(dropAttempts).toEqual([]);
  expect(messagesOf(stashes)).toEqual(['On other-task: Auto-stash before merge with main']);
  expect(toasts).toEqual(['error: fatal: refusing to merge unrelated histories']);
}, 120_000);

test('stash and retry still merges when the stash list cannot be read after the push, and says to restore the stash by hand', async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, merges, toasts } = await updateBranchWithStash('/project-stash-unlisted', stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    return true;
  }, { listFailsAfterPush: true });

  expect(merges).toBe(2);
  expect(applied).toEqual([]);
  expect(dropAttempts).toEqual([]);
  expect(messagesOf(stashes)).toEqual(['On feature: Auto-stash before merge with main']);
  expect(toasts).toEqual(['success: Merged main into feature', 'info: Restore the stash manually']);
}, 120_000);

test('stash and retry says to restore the stash by hand when the stash list cannot be read after the push and the merge then fails', async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, merges, toasts } = await updateBranchWithStash('/project-stash-unlisted-failed', stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    return true;
  }, { listFailsAfterPush: true, retryFails: true });

  expect(merges).toBe(2);
  expect(applied).toEqual([]);
  expect(dropAttempts).toEqual([]);
  expect(messagesOf(stashes)).toEqual(['On feature: Auto-stash before merge with main']);
  expect(toasts).toEqual(['info: Restore the stash manually', 'error: fatal: refusing to merge unrelated histories']);
}, 120_000);

test('stash and retry keeps the stash when apply fails and does not suggest reapplying partial changes', async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, merges, toasts } = await updateBranchWithStash('/project-stash-apply-failed', stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    return true;
  }, { retryFails: true, applyFails: true });

  expect(merges).toBe(2);
  expect(applied).toEqual(['a'.repeat(40)]);
  expect(dropAttempts).toEqual([]);
  expect(messagesOf(stashes)).toEqual(['On feature: Auto-stash before merge with main']);
  expect(toasts).toEqual(['error: error: could not restore untracked files from stash', 'error: fatal: refusing to merge unrelated histories']);
}, 120_000);

for (const retryFails of [false, true]) test(`stash and retry restores once when older Git cannot drop its stash (merge fails: ${retryFails})`, async () => {
  const root = `/project-stash-drop-unsupported-${retryFails}`;
  const stashes: Stash[] = [];
  const { applied, dropAttempts, toasts, revisionAtApply, indexRevision } = await updateBranchWithStash(root, stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    return true;
  }, { retryFails, dropError: DROP_NEEDS_NEWER_GIT });

  expect(applied).toEqual(['a'.repeat(40)]);
  expect(dropAttempts).toEqual(applied);
  expect(stashes.map(({ hash }) => hash)).toEqual(applied);
  expect(toasts).toEqual(retryFails
    ? [`warning: Stashed changes restored: ${DROP_NEEDS_NEWER_GIT}`, 'error: fatal: refusing to merge unrelated histories']
    : ['success: Merged main into feature', `warning: Stashed changes restored: ${DROP_NEEDS_NEWER_GIT}`]);
  expect(indexRevision()).toBe(revisionAtApply + 1);
}, 120_000);

test('stash and retry says to restore the stash by hand when the reply to its push is lost after the stash was made', async () => {
  const stashes: Stash[] = [];
  const { popped, merges, toasts } = await updateBranchWithStash('/project-stash-reply-lost', stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    return true;
  }, { pushFails: true });

  expect(merges).toBe(1);
  expect(popped).toEqual([]);
  expect(messagesOf(stashes)).toEqual(['On feature: Auto-stash before merge with main']);
  expect(toasts).toEqual(['error: Bad Gateway', 'info: Restore the stash manually']);
}, 120_000);

test('stash and retry gives no hint to restore when its push fails and stashed nothing, though an older auto-stash against the same branch is listed', async () => {
  const stashes: Stash[] = [{ hash: 'c'.repeat(40), message: 'On feature: Auto-stash before merge with main [0000beef]' }];
  const { merges, toasts } = await updateBranchWithStash('/project-stash-push-failed', stashes, () => false, { pushFails: true });

  expect(merges).toBe(1);
  expect(messagesOf(stashes)).toEqual(['On feature: Auto-stash before merge with main']);
  expect(toasts).toEqual(['error: Bad Gateway']);
}, 120_000);

test('stash and retry says to restore the stash by hand when its push fails and the stash list cannot be read after it', async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, merges, toasts } = await updateBranchWithStash('/project-stash-push-unknown', stashes, () => false, { pushFails: true, listFailsAfterPush: true });

  expect(merges).toBe(1);
  expect(applied).toEqual([]);
  expect(dropAttempts).toEqual([]);
  expect(toasts).toEqual(['error: Bad Gateway', 'info: Restore the stash manually']);
}, 120_000);

test('stash and retry stashes nothing and does not merge when the stash list cannot be read before the push', async () => {
  const stashes: Stash[] = [];
  const { applied, dropAttempts, merges, toasts } = await updateBranchWithStash('/project-stash-unlisted-before', stashes, (message) => {
    stashes.unshift({ hash: 'a'.repeat(40), message: `On feature: ${message}` });
    return true;
  }, { listFailsBeforePush: true });

  expect(merges).toBe(1);
  expect(applied).toEqual([]);
  expect(dropAttempts).toEqual([]);
  expect(stashes).toEqual([]);
  expect(toasts).toEqual(['error: Failed to list stashes']);
}, 120_000);

test('a folder whose repositories are never picked automatically lists them with no header and no commit box, and a click on one makes it active', async () => {
  const root = '/project-none-active';
  const [one, two] = [`${root}/.one/a`, `${root}/.two/b`];
  const view = await mountGitView({
    root, nested: [one, two], complete: true,
    statuses: [[one, status('main', [changed('src/index.ts')])], [two, status('main', [changed('src/app.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  const branch = () => view.container.querySelector('.branch-selector__trigger');
  const named = () => view.container.querySelector('[data-git-header-repository]')?.textContent ?? null;

  expect(view.repositoryRows().map((row) => row.getAttribute('data-repository-row'))).toEqual([one, two]);
  expect(Boolean(branch())).toBe(false);
  expect(view.commitTitle()).toBe(null);
  expect(view.container.textContent).not.toContain('Checking repository');

  await view.click(view.rowOf(one)?.querySelector<HTMLElement>('button:not([aria-expanded])'));
  await view.until(() => named() === '.one/a');
  await view.until(() => view.commitTitle() === 'Commit to .one/a');
  expect(Boolean(branch())).toBe(true);
  expect(Boolean(view.stageButtonIn(one, 'src/index.ts'))).toBe(true);
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  const alone = '/project-one-hidden';
  const hidden = `${alone}/.tools/kit`;
  const single = await mountGitView({ root: alone, nested: [hidden], complete: true, statuses: [[hidden, status('main', [changed('src/index.ts')])]] });
  await single.until(() => single.repositoryRows().length === 1);
  expect(single.commitTitle()).toBe(null);
  await single.click(single.rowOf(hidden)?.querySelector<HTMLElement>('button:not([aria-expanded])'));
  await single.until(() => single.container.querySelector('[data-git-header-repository]')?.textContent === '.tools/kit');
  await single.until(() => Boolean(single.container.querySelector('button[aria-label="Stage src/index.ts"]')));
  expect(single.repositoryRows().length).toBe(0);
}, 120_000);

test('the Branch, Commit and pull request modes ask about the active repository and follow it to the next one', async () => {
  const root = '/project-modes';
  const [api, web] = [`${root}/api`, `${root}/web`];
  cleanups.push(await connectGitHub());
  const view = await mountGitView({
    root, nested: [api, web], complete: true,
    statuses: [[root, status('main', [changed('README.md')])], [api, status('feature/api-routes', [changed('src/index.ts')])], [web, status('feature/web-theme', [changed('src/index.ts')])]],
    routes: comparisonRoutes((directory) => (directory === api ? 'feature/api-routes' : directory === web ? 'feature/web-theme' : 'main')),
  });
  await view.until(() => view.repositoryRows().length === 3);
  // The directories each mode asked about, from the moment the repository became active.
  const askedBy = async (directory: string) => {
    const from = view.requests.length;
    const of = (path: string) => view.requests.slice(from).filter((request) => request.startsWith(`${path} `)).map((request) => request.slice(path.length + 1));
    await view.activate(directory);
    await view.scope('branch');
    await view.until(() => of('/api/git/range-files').length > 0);
    const logs = of('/api/git/log').length;
    await view.scope('commit');
    await view.until(() => of('/api/git/log').length > logs);
    await view.scope('pr');
    await view.until(() => of('/api/source-control/github/pulls/list').length > 0);
    await view.scope('working');
    await view.until(() => view.repositoryRows().length === 3);
    return {
      base: [...new Set(of('/api/git/branch-base'))], branch: [...new Set(of('/api/git/range-files'))],
      commit: [...new Set(of('/api/git/log'))], pullRequests: [...new Set(of('/api/source-control/github/pulls/list'))],
    };
  };

  expect(await askedBy(api)).toEqual({ base: ['/api'], branch: ['/api'], commit: ['/api'], pullRequests: ['/api'] });
  expect(await askedBy(web)).toEqual({ base: ['/web'], branch: ['/web'], commit: ['/web'], pullRequests: ['/web'] });
}, 120_000);

test('Branch keeps the base picker open when Git cannot detect a base', async () => {
  const root = '/project-manual-base';
  const branch = 'review/from-commit';
  const comparison = comparisonRoutes(() => branch);
  const view = await mountGitView({
    root, complete: true, statuses: [[root, status(branch)]],
    routes: (request) => request.url.pathname === '/api/git/branch-base'
      ? Response.json({ base: null })
      : comparison(request),
  });
  await view.until(() => view.container.textContent?.includes('Working tree clean') === true);
  const { useUIStore } = await import('@/stores/useUIStore');
  const lastScope = useUIStore.getState().lastGitPanelScope;
  cleanups.push(() => { useUIStore.setState({ lastGitPanelScope: lastScope }); });

  await view.scope('commit');
  await view.until(() => view.button('Select change mode') !== null);
  await view.click(view.button('Select change mode'));
  await view.until(() => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].some((item) => item.textContent?.startsWith('Branch')));
  const branchItem = [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((item) => item.textContent?.startsWith('Branch'));
  await view.click(branchItem);
  await view.until(() => view.container.textContent?.includes('Select a base branch') === true);
  await view.click(view.button('Base branch'));
  await view.click(document.querySelector<HTMLElement>('[data-value="refs/heads/main"]'));
  await view.until(() => view.container.textContent?.includes('index.ts') === true);
  expect(view.button('Select change mode')?.textContent).toBe('Branch: 1');
}, 60_000);

test('Branch falls back to Changed when the checkout has a detached HEAD', async () => {
  const root = '/project-detached-base';
  const comparison = comparisonRoutes(() => 'main');
  const view = await mountGitView({
    root, complete: true, statuses: [[root, status('HEAD')]],
    routes: (request) => {
      if (request.url.pathname === '/api/git/branch-base') return Response.json({ base: null });
      if (request.url.pathname === '/api/git/branches') {
        return Response.json({ all: ['main'], current: 'abc1234', branches: { main: { commit: 'abc1234' } } });
      }
      return comparison(request);
    },
  });
  await view.until(() => view.container.textContent?.includes('Working tree clean') === true);

  await view.scope('branch');
  await view.until(() => view.requests.some((request) => request.startsWith('/api/git/branch-base ')));
  await view.until(() => view.container.textContent?.includes('Working tree clean') === true);
}, 60_000);

test('a file marked reviewed is marked in its own repository only, and the mark moves on to the next unreviewed file, into the next repository', async () => {
  const root = '/project-reviewed';
  const web = `${root}/web`;
  const view = await mountGitView({ root, nested: [web, `${root}/docs`], complete: true, statuses: sharedPathProject(root) });
  await view.until(() => view.repositoryRows().length === 2);
  const check = (directory: string, path: string) => view.headerIn(directory, path)?.closest('[data-review-file-path]')
    ?.querySelector<HTMLElement>('button[aria-label="Mark as reviewed"], button[aria-label="Unmark as reviewed"]');
  const reviewed = (directory: string, path: string) => check(directory, path)?.getAttribute('aria-label') === 'Unmark as reviewed';
  const current = () => view.repositoryRows().find((row) => row.getAttribute('aria-current') === 'true')?.getAttribute('data-repository-row');

  await view.click(view.headerIn(root, 'src/index.ts'));
  await act(async () => view.headerIn(root, 'src/index.ts')?.focus());
  await view.until(() => Boolean(check(root, 'src/index.ts')));
  await view.click(check(root, 'src/index.ts'));

  await view.until(() => view.expandedFiles().join() === '/web src/index.ts');
  expect(current()).toBe(web);
  const marks = async (directory: string, path: string) => {
    await act(async () => view.headerIn(directory, path)?.focus());
    await view.until(() => Boolean(check(directory, path)));
    return reviewed(directory, path);
  };
  expect([await marks(root, 'src/index.ts'), await marks(web, 'src/index.ts'), await marks(root, 'README.md')]).toEqual([true, false, false]);
}, 90_000);

test('a file marked reviewed in a repository that is not active stays marked when the panel reads that repository again', async () => {
  const root = '/project-reviewed-kept';
  const api = `${root}/api`;
  const counted = (paths: string[]): GitStatus => ({
    ...status('main', paths.map(changed)),
    diffStats: { staged: {}, working: Object.fromEntries(paths.map((path) => [path, { insertions: 3, deletions: 1 }])) },
  });
  const project: Array<[string, GitStatus]> = [[root, counted(['README.md'])], [api, counted(['src/index.ts'])]];
  const check = (view: Awaited<ReturnType<typeof mountGitView>>) => view.headerIn(api, 'src/index.ts')?.closest('[data-review-file-path]')
    ?.querySelector<HTMLElement>('button[aria-label="Mark as reviewed"], button[aria-label="Unmark as reviewed"]');

  const first = await mountGitView({ root, nested: [api], complete: true, statuses: project });
  await first.until(() => first.repositoryRows().length === 2);
  await first.click(first.headerIn(api, 'src/index.ts'));
  await act(async () => first.headerIn(api, 'src/index.ts')?.focus());
  await first.until(() => Boolean(check(first)));
  await first.click(check(first));
  await first.until(() => check(first)?.getAttribute('aria-label') === 'Unmark as reviewed');
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  // A new window on the same runtime: nothing is read yet, the root is active, and `api` is read light first.
  const { useGitStore } = await import('@/stores/useGitStore');
  const { getRuntimeKey } = await import('@/lib/runtime-switch');
  useGitStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  useGitStore.getState().selectNestedRepo(root, root);
  const again = await mountGitView({ root, nested: [api], complete: true, statuses: project });
  await again.until(() => again.headerIn(api, 'src/index.ts')?.textContent?.includes('+3') === true);
  expect(again.rowOf(api)?.getAttribute('aria-current')).not.toBe('true');
  await act(async () => again.headerIn(api, 'src/index.ts')?.focus());
  await again.until(() => Boolean(check(again)));
  expect(check(again)?.getAttribute('aria-label')).toBe('Unmark as reviewed');
}, 120_000);

test('a file is marked reviewed where the status never carries line counts', async () => {
  const root = '/project-no-counts';
  const web = `${root}/web`;
  const uncounted = (answer: GitStatus): GitStatus => ({ ...answer, diffStats: undefined });
  const view = await mountGitView({
    root, nested: [web], complete: true,
    statuses: [[root, uncounted(status('main', [changed('README.md')]))], [web, uncounted(status('main', [changed('src/index.ts')]))]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  const check = (directory: string, path: string) => view.headerIn(directory, path)?.closest('[data-review-file-path]')
    ?.querySelector<HTMLElement>('button[aria-label="Mark as reviewed"], button[aria-label="Unmark as reviewed"]');
  const shows = async (directory: string, path: string) => {
    await act(async () => view.headerIn(directory, path)?.focus());
    await view.until(() => Boolean(check(directory, path)));
    return check(directory, path)?.getAttribute('aria-label');
  };

  await view.click(view.headerIn(root, 'README.md'));
  expect(await shows(root, 'README.md')).toBe('Mark as reviewed');
  await view.click(check(root, 'README.md'));
  await view.until(() => view.expandedFiles().includes('/web src/index.ts'));
  expect(await shows(root, 'README.md')).toBe('Unmark as reviewed');
  expect(await shows(web, 'src/index.ts')).toBe('Mark as reviewed');
  await view.click(check(web, 'src/index.ts'));
  await view.until(() => !view.expandedFiles().includes('/web src/index.ts'));
  expect(await shows(web, 'src/index.ts')).toBe('Unmark as reviewed');
}, 120_000);

test('a diff opened in a repository whose line counts have not arrived yet is read once, when they arrive', async () => {
  const root = '/project-early-open';
  const web = `${root}/web`;
  const counts = '/api/git/status full /web';
  const { useGitStore } = await import('@/stores/useGitStore');
  const view = await mountGitView({ root, nested: [web, `${root}/docs`], complete: true, statuses: sharedPathProject(root), hold: [counts] });
  await view.until(() => view.repositoryRows().length === 2 && view.held(counts) === 1);
  const diffReads = () => view.requests.filter((request) => request === '/api/git/diff /web');
  expect(useGitStore.getState().directories.get(web)?.linesOwed).toBe(true);

  await view.click(view.headerIn(web, 'src/index.ts'));
  await view.until(() => view.expandedFiles().includes('/web src/index.ts'));
  await view.until(() => {
    while (view.held(counts) > 0) view.release(counts);
    return useGitStore.getState().directories.get(web)?.linesOwed === false && diffReads().length > 0;
  });
  expect(diffReads()).toEqual(['/api/git/diff /web']);
}, 120_000);

test('a diff on its way is not read again when its repository becomes active and the rest of its files are read ahead', async () => {
  const root = '/project-read-ahead';
  const web = `${root}/web`;
  const diff = '/api/git/diff';
  const { useGitStore } = await import('@/stores/useGitStore');
  const view = await mountGitView({
    root, nested: [web], complete: true, hold: [diff],
    statuses: [[root, status('main', [changed('README.md')])], [web, status('main', [changed('src/index.ts'), changed('src/app.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2 && useGitStore.getState().directories.get(web)?.linesOwed === false);
  const diffReads = () => view.requests.filter((request) => request === '/api/git/diff /web');

  await view.click(view.headerIn(web, 'src/index.ts'));
  await view.until(() => diffReads().length > 0 && view.fileReads.includes('/web src/app.ts'));
  expect(view.fileReads.filter((read) => read === '/web src/index.ts')).toEqual([]);
  expect(diffReads()).toEqual(['/api/git/diff /web']);
}, 120_000);

test('turning off Show all repositories keeps only the active repository in the list and keeps the header picker', async () => {
  const { useUIStore } = await import('@/stores/useUIStore');
  const root = '/project-single-mode';
  const web = `${root}/web`;
  const view = await mountGitView({
    root, nested: [web], complete: true,
    statuses: [[root, status('main', [changed('README.md')])], [web, status('feat', [changed('src/index.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  expect(view.container.querySelector('[data-git-header-repository]')?.tagName).toBe('BUTTON');

  await act(async () => { useUIStore.getState().setGitShowAllRepositories(false); });
  await view.until(() => view.repositoryRows().length === 0);
  expect(view.container.querySelector('[data-git-header-repository]')?.tagName).toBe('BUTTON');
  expect(view.container.querySelector('[data-git-header-repository]')?.textContent).toBe('project-single-mode');
  await act(async () => { useUIStore.getState().setGitShowAllRepositories(true); });
}, 90_000);

test('turn scope keeps its own surface in a directory that is not a repository', async () => {
  const root = '/project-not-a-repository';
  const view = await mountGitView({ root, complete: true, statuses: [] });
  // Working scope in a non-repo directory still shows the repository empty state.
  await view.until(() => view.container.textContent?.includes('This directory is not a Git repository') === true);

  // A turn diff comes from the session's tool parts, not from git: the turn
  // scope must render its own surface instead of the repository empty state.
  await view.scope('turn');
  await view.until(() => view.container.textContent?.includes('No last turn changes to display') === true);
  expect(view.container.textContent?.includes('This directory is not a Git repository')).toBe(false);

  // Other scopes keep the guard: back to working, the empty state returns.
  await view.scope('working');
  await view.until(() => view.container.textContent?.includes('This directory is not a Git repository') === true);
}, 60_000);

// A chip clicked in a project that is no repository, while the search for repositories inside it is still out.
const clickTurnChip = async (root: string, diffs: Array<{ file: string; patch: string; status: 'modified'; additions: number; deletions: number }>, nested: string[] = [], file = `${root}/src/b.ts`) => {
  const { opencodeClient } = await import('@/lib/opencode/client');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { useUIStore } = await import('@/stores/useUIStore');
  const turnRead = spyOn(opencodeClient, 'getSessionTurnDiff').mockImplementation(async () => diffs);
  const before = useSessionUIStore.getState().currentSessionId;
  cleanups.push(() => {
    turnRead.mockRestore();
    useSessionUIStore.setState({ currentSessionId: before });
    useUIStore.setState({ pendingTurnDiffFile: null, pendingFileFocusPath: null });
  });
  useSessionUIStore.setState({ currentSessionId: 'chip-session' });
  useUIStore.setState({ pendingFileFocusPath: null });
  const view = await mountGitView({
    root, nested, complete: true, statuses: nested.map((directory) => [directory, status('main')]), hold: ['/api/fs/git-dirs'],
    routes: ({ url }) => {
      if (url.pathname === '/api/fs/stat') return Response.json({ path: file, isFile: true, size: 6 });
      return url.pathname === '/api/fs/read' ? new Response('hello\n') : undefined;
    },
  });
  await view.until(() => view.held('/api/fs/git-dirs') > 0);
  await act(async () => useUIStore.getState().setPendingTurnDiffFile({
    file, sessionId: 'chip-session', turnId: 'turn-one', panelSessionId: 'chip-session',
  }));
  await view.until(() => turnRead.mock.calls.length > 0);
  await view.frames(5);
  return { view, pending: () => useUIStore.getState().pendingTurnDiffFile, openedFile: () => useUIStore.getState().pendingFileFocusPath };
};
const notARepository = 'This directory is not a Git repository';

test('a chip reveals its file of the turn diff while the search for repositories is still out, and the file stays open when a repository is found', async () => {
  const root = '/project-chip-listed';
  const diffOf = (file: string) => ({
    file, status: 'modified' as const, additions: 1, deletions: 0,
    patch: `--- a/${file}\n+++ b/${file}\n@@ -1,1 +1,2 @@\n first line\n+added line\n`,
  });
  const { view, pending, openedFile } = await clickTurnChip(root, [diffOf('src/a.ts'), diffOf('src/b.ts')], [`${root}/api`]);
  const expanded = () => [...view.container.querySelectorAll('[role="button"][aria-expanded="true"]')].map((header) => header.textContent ?? '');
  await view.until(() => expanded().length > 0);

  expect(expanded()).toHaveLength(1);
  expect(expanded()[0]).toContain('b.ts');
  expect(view.held('/api/fs/git-dirs')).toBeGreaterThan(0);
  expect(pending()).toBeNull();
  expect(openedFile()).toBeNull();

  const { useGitStore } = await import('@/stores/useGitStore');
  await act(async () => view.release('/api/fs/git-dirs'));
  await view.until(() => useGitStore.getState().nestedRepoSelection.get(root) === `${root}/api`);
  await view.frames(5);
  expect(expanded()).toHaveLength(1);
  expect(expanded()[0]).toContain('b.ts');
}, 60_000);

test('a chip whose turn diff is empty waits for the search for repositories, then opens its file', async () => {
  const root = '/project-chip-unlisted';
  const { view, pending, openedFile } = await clickTurnChip(root, []);
  expect(pending()).not.toBeNull();
  expect(openedFile()).toBeNull();
  expect(view.container.textContent).toContain('No last turn changes to display');

  await act(async () => view.release('/api/fs/git-dirs'));
  await view.until(() => openedFile() === `${root}/src/b.ts`);
  await view.until(() => pending() === null);
  expect(view.container.textContent).toContain('No last turn changes to display');
  expect(view.container.textContent).not.toContain(notARepository);

  await view.scope('working');
  await view.until(() => view.container.textContent?.includes(notARepository) === true);
}, 60_000);

test('a chip of a file outside the project opens it without waiting for the search for repositories', async () => {
  const { view, pending, openedFile } = await clickTurnChip('/project-chip-outside', [], [], '/shared/docs/plan.md');
  await view.until(() => openedFile() === '/shared/docs/plan.md');
  await view.until(() => pending() === null);
  expect(view.held('/api/fs/git-dirs')).toBeGreaterThan(0);
  expect(view.container.textContent).toContain('No last turn changes to display');
}, 60_000);

test('a chip whose turn diff is empty goes to Changed when the search for repositories fails', async () => {
  const { view, pending, openedFile } = await clickTurnChip('/project-chip-failed-search', []);
  expect(pending()).not.toBeNull();

  await act(async () => view.release('/api/fs/git-dirs', Response.json({ error: 'Permission denied' }, { status: 500 })));
  await view.until(() => pending() === null);
  await view.until(() => view.container.textContent?.includes('No last turn changes to display') === false);
  expect(openedFile()).toBeNull();
}, 60_000);
