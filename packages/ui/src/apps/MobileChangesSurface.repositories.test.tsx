import { startCountingRenders, stopCountingRenders } from '@/test/componentRenders';
import React, { act } from 'react';
import { afterEach, expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { MobileChangesInitialDiff } from '@/hooks/useMobileChangesNavigation';
import type { GitStatus } from '@/lib/api/types';
import { changed, comparisonRoutes, connectGitHub, countsOf, createRepositoriesServer, remoteRoutes, staged, status, type Route } from '@/components/views/git/repositoriesServer.fixture';

// Bun does not implement Vite's worker URL imports.
plugin({ name: 'mobile-changes-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({
    contents: `export default ${JSON.stringify(import.meta.resolve('@pierre/diffs/worker/worker.js'))};`,
    loader: 'js',
  }));
} });

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

// The phone's Changes pane over the server of `repositoriesServer.fixture`, given
// the repositories of its project the way its wrapper gives them: by the owner.
// `shown` is the repository the wrapper holds the pane on for a pull request
// picked on the board, whatever the shared selection says.
const mountChanges = async (options: {
  root: string;
  nested?: string[];
  complete?: boolean;
  statuses: Array<[string, GitStatus]>;
  hold?: string[];
  routes?: Route;
  shown?: string;
}) => {
  const { root, nested = [], complete = true, shown } = options;
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage, customElements: dom.customElements, CSSStyleSheet: dom.CSSStyleSheet,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver, IntersectionObserver: dom.IntersectionObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  const domClasses = Object.fromEntries(Object.getOwnPropertyNames(dom)
    .filter((name) => /^(?:HTML\w*|SVG\w*)Element$|^\w*Event$|^(?:Element|Node|Document|DocumentFragment|ShadowRoot|Range|Selection|Text|Comment|NodeFilter|DOMParser)$/.test(name))
    .map((name) => [name, Object.getOwnPropertyDescriptor(dom, name)?.value]));
  for (const [name, value] of Object.entries({ ...domClasses, ...globals })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const server = createRepositoriesServer(root, nested, complete, new Map(options.statuses), options.hold ?? [], options.routes);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(server.respond, originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { OpenCode } = await import('@opencode/client');
  const { SyncProvider } = await import('@/sync/sync-context');
  const sdk = OpenCode.make({ baseUrl: 'http://mobile-repositories.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../browser/src/api/index');
  const { useProjectRepositories } = await import('@/hooks/useProjectRepositories');
  const { useContextWindowStore } = await import('@/lib/contextWindow/store');
  useContextWindowStore.setState({ followedDirectory: root });
  const { MobileChangesPane } = await import('./MobileChangesSurface');
  const { toast } = await import('@/components/ui');
  const reported: string[] = [];
  const original = { success: toast.success, info: toast.info, warning: toast.warning, error: toast.error };
  toast.success = (message, given) => { reported.push(`success: ${String(message)}`); return original.success(message, given); };
  toast.info = (message, given) => { reported.push(`info: ${String(message)}`); return original.info(message, given); };
  toast.warning = (message, given) => { reported.push(`warning: ${String(message)}`); return original.warning(message, given); };
  toast.error = (message, given) => { reported.push(`error: ${String(message)}`); return original.error(message, given); };

  let follow: (link: MobileChangesInitialDiff) => void = () => {};
  const Owned: React.FC = () => {
    const owner = useProjectRepositories(root, { visible: true });
    const [link, setLink] = React.useState<MobileChangesInitialDiff | null>(null);
    follow = setLink;
    return <MobileChangesPane rootDirectory={root} repository={shown ? { ...owner, gitDirectory: shown } : owner} initialDiff={link} visible />;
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
    Object.assign(toast, original);
    useContextWindowStore.setState({ followedDirectory: null });
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, value] of originals) {
      if (value) Object.defineProperty(globalThis, name, value);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  await act(async () => {
    reactRoot.render(<SyncProvider sdk={sdk} directory={root}><I18nProvider><RuntimeAPIContext.Provider value={createWebAPIs()}>
      <Owned />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });

  const repositoryRows = () => [...container.querySelectorAll<HTMLElement>('[data-repository-row]')];
  const rowOf = (directory: string) => repositoryRows().find((row) => row.getAttribute('data-repository-row') === directory);
  // A button of that label among the files listed under one repository's row.
  const buttonIn = (directory: string, label: string) => {
    const marks = [...container.querySelectorAll<HTMLElement>(`[data-repository-row], button[aria-label="${label}"]`)];
    const row = marks.findIndex((mark) => mark.getAttribute('data-repository-row') === directory);
    const next = row < 0 ? undefined : marks[row + 1];
    return next?.hasAttribute('data-repository-row') ? undefined : next;
  };
  const button = (label: string) => container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  const click = (element: HTMLElement | null | undefined) => act(async () => { element?.click(); });
  const activeName = () => container.querySelector('[data-mobile-changes-repository]')?.textContent ?? null;
  const commitTitle = () => [...container.querySelectorAll('h3')].map((node) => node.textContent ?? '').find((text) => text.startsWith('Commit')) ?? null;
  const messageField = () => container.querySelector('textarea');
  const writeDraft = async (text: string) => {
    await until(() => Boolean(messageField()));
    await act(async () => {
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(messageField(), text);
      messageField()?.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };
  const confirm = async (label: string) => {
    const find = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="alertdialog"] button')].find((entry) => entry.textContent?.trim() === label);
    await until(() => Boolean(find()));
    await click(find());
  };
  return {
    container, until, frame, click, repositoryRows, rowOf, buttonIn, button, activeName, commitTitle, messageField, writeDraft, confirm, reported,
    draft: () => messageField()?.value ?? '',
    openLink: (path: string) => act(async () => follow({ path, staged: false })),
    fileReads: server.fileReads,
    posted: server.posted, requests: server.requests, statusReads: server.statusReads, release: server.release, held: server.held,
    statuses: server.statuses,
  };
};

const STAGE = 'Stage src/index.ts';
const UNSTAGE = 'Unstage src/index.ts';
const REVERT = 'Revert changes in src/index.ts';

const project = (root: string): Array<[string, GitStatus]> => [
  [root, status('main', [changed('README.md')])],
  [`${root}/api`, status('main', [changed('src/index.ts')])],
  [`${root}/web`, status('develop', [changed('src/index.ts'), changed('src/app.ts')])],
  [`${root}/docs`, status('main')],
];

test('every repository of the project has its row over its own files, the clean one waits behind a row that opens to name it, and the name of the active one stands where the picker stood', async () => {
  const root = '/phone-list';
  const [api, web, docs] = [`${root}/api`, `${root}/web`, `${root}/docs`];
  const view = await mountChanges({ root, nested: [api, web, docs], statuses: project(root) });
  await view.until(() => view.repositoryRows().length === 3);

  expect(view.repositoryRows().map((row) => row.getAttribute('data-repository-row'))).toEqual([root, api, web]);
  expect(view.rowOf(web)?.textContent).toContain('develop');
  expect(Boolean(view.buttonIn(root, 'Stage README.md'))).toBe(true);
  expect(Boolean(view.buttonIn(api, STAGE))).toBe(true);
  expect(Boolean(view.buttonIn(web, STAGE))).toBe(true);
  expect(Boolean(view.buttonIn(api, 'Stage src/app.ts'))).toBe(false);
  expect(view.activeName()).toBe('phone-list');
  expect(Boolean(view.container.querySelector('[aria-label="Select a repository..."]'))).toBe(false);

  const clean = view.container.querySelector<HTMLElement>('[data-clean-repositories] > button');
  expect(clean?.textContent).toBe('1 more repository without changes');
  await view.click(clean);
  await view.until(() => Boolean(view.rowOf(docs)));
  await view.click(view.rowOf(docs));
  await view.until(() => view.rowOf(docs)?.getAttribute('aria-current') === 'true');
  expect(view.activeName()).toBe('docs');
  expect(view.commitTitle()).toBe('Commit to docs');
  expect(view.repositoryRows().length).toBe(4);
}, 120_000);

test('two repositories sharing a path are staged and discarded apart; a stage or an unstage moves the commit form to its repository and a discard leaves it', async () => {
  const root = '/phone-apart';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const view = await mountChanges({ root, nested: [api, web], statuses: [...project(root).slice(0, 2), [web, status('develop', [changed('src/index.ts'), changed('src/app.ts'), staged('src/ready.ts')])]] });
  await view.until(() => view.repositoryRows().length === 3);

  await view.click(view.buttonIn(api, STAGE));
  await view.until(() => Boolean(view.buttonIn(api, UNSTAGE)));
  expect(view.posted.map((post) => [post.route, post.directory, post.body.paths])).toEqual([['stage', api, ['src/index.ts']]]);
  expect(Boolean(view.buttonIn(web, STAGE))).toBe(true);
  expect(Boolean(view.buttonIn(web, UNSTAGE))).toBe(false);
  expect(view.rowOf(api)?.getAttribute('aria-current')).toBe('true');
  expect(view.commitTitle()).toBe('Commit to api');

  await view.writeDraft('api: change the index');
  await view.until(() => view.button('Commit')?.disabled === false);
  await view.click(view.button('Commit'));
  await view.until(() => view.posted.some((post) => post.route === 'commit'));
  const commit = view.posted.find((post) => post.route === 'commit');
  expect([commit?.directory, commit?.body.message, commit?.body.files]).toEqual([api, 'api: change the index', ['src/index.ts']]);

  await view.click(view.buttonIn(web, REVERT));
  await view.confirm('Revert file');
  await view.until(() => view.posted.some((post) => post.route === 'revert'));
  const revert = view.posted.find((post) => post.route === 'revert');
  expect([revert?.directory, revert?.body.path]).toEqual([web, 'src/index.ts']);
  await view.until(() => !view.buttonIn(web, STAGE));
  expect(Boolean(view.buttonIn(web, 'Stage src/app.ts'))).toBe(true);
  expect([view.activeName(), view.commitTitle()]).toEqual(['api', 'Commit to api']);
  expect(Boolean(view.buttonIn(root, 'Stage README.md'))).toBe(true);

  await view.click(view.buttonIn(web, 'Unstage src/ready.ts'));
  await view.until(() => view.activeName() === 'web');
  expect(view.commitTitle()).toBe('Commit to web');
  expect(view.posted.filter((post) => post.route === 'unstage').map((post) => post.directory)).toEqual([web]);
}, 120_000);

test('a commit started in one repository leaves the draft of the repository opened meanwhile alone, and both drafts stay with their repositories', async () => {
  const root = '/phone-drafts';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const staged = (path: string) => ({ path, index: 'M', working_dir: ' ' });
  const view = await mountChanges({
    root, nested: [api, web], hold: ['/api/git/commit'],
    statuses: [[root, status('main', [changed('README.md')])], [api, status('main', [staged('src/index.ts')])], [web, status('main', [staged('src/index.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 3);

  await view.click(view.rowOf(api));
  await view.until(() => view.commitTitle() === 'Commit to api');
  await view.writeDraft('api: first');
  await view.click(view.rowOf(web));
  await view.until(() => view.commitTitle() === 'Commit to web');
  expect(view.draft()).toBe('');
  await view.writeDraft('web: second');
  await view.click(view.rowOf(api));
  await view.until(() => view.commitTitle() === 'Commit to api');
  expect(view.draft()).toBe('api: first');

  await view.until(() => view.button('Commit')?.disabled === false);
  await view.click(view.button('Commit'));
  await view.until(() => view.held('/api/git/commit') === 1);
  await view.click(view.rowOf(web));
  await view.until(() => view.commitTitle() === 'Commit to web');
  expect(view.draft()).toBe('web: second');
  expect(view.button('Commit')?.disabled).toBe(false);
  view.release('/api/git/commit');
  await view.until(() => !view.buttonIn(api, UNSTAGE));

  expect(view.posted.filter((post) => post.route === 'commit').map((post) => [post.directory, post.body.message])).toEqual([[api, 'api: first']]);
  expect(view.draft()).toBe('web: second');
  expect(view.reported).toEqual(['success: Commit created (in api)']);
  await view.click(view.container.querySelector<HTMLElement>('[data-clean-repositories] > button'));
  await view.until(() => Boolean(view.rowOf(api)));
  await view.click(view.rowOf(api));
  await view.until(() => view.commitTitle() === 'Commit to api');
  expect(view.draft()).toBe('');
}, 120_000);

test('Revert all names the active repository and reverts only it, and is not offered while that repository has nothing to revert', async () => {
  const root = '/phone-revert';
  const [api, web, docs] = [`${root}/api`, `${root}/web`, `${root}/docs`];
  const view = await mountChanges({ root, nested: [api, web, docs], statuses: project(root) });
  await view.until(() => view.repositoryRows().length === 3);
  const revertAll = () => [...view.container.querySelectorAll('button')].find((entry) => entry.textContent?.trim().startsWith('Revert all'));

  expect(revertAll()?.textContent?.trim()).toBe('Revert all in phone-revert');
  await view.click(view.rowOf(web));
  await view.until(() => revertAll()?.textContent?.trim() === 'Revert all in web');
  await view.click(revertAll());
  await view.until(() => Boolean(document.querySelector('[role="dialog"], [role="alertdialog"]')?.textContent?.includes('Revert 2 changed files in web?')));
  await view.confirm('Revert all');
  await view.until(() => view.posted.filter((post) => post.route === 'revert').length === 2);
  await view.until(() => !view.buttonIn(web, STAGE));

  expect(view.posted.map((post) => [post.route, post.directory, post.body.path])).toEqual([['revert', web, 'src/app.ts'], ['revert', web, 'src/index.ts']]);
  expect(Boolean(view.buttonIn(api, STAGE))).toBe(true);
  expect(Boolean(view.buttonIn(root, 'Stage README.md'))).toBe(true);
  expect(Boolean(revertAll())).toBe(false);
}, 120_000);

test('a project with one repository shows no repository row and no name; a folder with one repository inside shows no row and names that repository', async () => {
  const single = await mountChanges({ root: '/phone-one', statuses: [['/phone-one', status('main', [changed('README.md')])]] });
  await single.until(() => Boolean(single.button('Stage README.md')));
  expect(single.repositoryRows().length).toBe(0);
  expect(single.activeName()).toBe(null);
  expect(single.commitTitle()).toBe('Commit');
  expect([...single.container.querySelectorAll('button')].some((entry) => entry.textContent?.trim() === 'Revert all')).toBe(true);
  expect(Boolean(single.container.querySelector('[data-clean-repositories]'))).toBe(false);
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  const folder = await mountChanges({ root: '/phone-folder', nested: ['/phone-folder/only'], statuses: [['/phone-folder/only', status('main', [changed('src/index.ts')])]] });
  await folder.until(() => Boolean(folder.button(STAGE)));
  expect(folder.repositoryRows().length).toBe(0);
  expect(folder.activeName()).toBe('only');
  expect(folder.commitTitle()).toBe('Commit');
  await folder.click(folder.button(STAGE));
  await folder.until(() => Boolean(folder.button(UNSTAGE)));
  expect(folder.posted.map((post) => [post.route, post.directory])).toEqual([['stage', '/phone-folder/only']]);
}, 120_000);

test('a repository project whose search for other repositories failed says so, and Retry searches again', async () => {
  const root = '/phone-failed-search';
  let searchFails = true;
  const view = await mountChanges({
    root,
    nested: [`${root}/api`],
    statuses: [[root, status('main', [changed('README.md')])], [`${root}/api`, status('main', [changed('src/index.ts')])]],
    routes: ({ url }) => (url.pathname === '/api/fs/git-dirs' && searchFails ? Response.json({ error: 'Permission denied' }, { status: 500 }) : undefined),
  });
  const failedRow = () => view.container.querySelector<HTMLElement>('[data-repository-search-failed]');
  await view.until(() => Boolean(failedRow()));

  expect(failedRow()?.textContent).toContain('Couldn\'t look for other repositories');
  expect(view.repositoryRows().map((row) => row.getAttribute('data-repository-row'))).toEqual([root]);
  expect(Boolean(view.button('Stage README.md'))).toBe(true);

  searchFails = false;
  await view.click(failedRow()?.querySelector('button'));
  await view.until(() => view.repositoryRows().length === 2);
  expect(failedRow()).toBeNull();
}, 120_000);

test('the detail screen reads a file of a nested repository from that repository and keeps its comments under the path from the project root', async () => {
  const root = '/phone-detail';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
  const { readComposerDraftTarget } = await import('@/hooks/useComposerAddress');
  const view = await mountChanges({ root, nested: [api, web], statuses: [...project(root).slice(1, 3), [root, status('main', [changed('src/index.ts')])]] });
  await view.until(() => view.repositoryRows().length === 3);
  await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_phone_comment_label' }));
  const target = readComposerDraftTarget(root);
  const note = (fileLabel: string, text: string) => ({
    source: 'diff' as const, fileLabel, startLine: 0, endLine: 0, code: '', language: '', text,
  });
  await act(async () => {
    if (!target) return;
    useInlineCommentDraftStore.getState().addDraft(target, note('web/src/index.ts', 'a note on the web file'));
    useInlineCommentDraftStore.getState().addDraft(target, note('src/index.ts', 'a note on the root file'));
  });
  cleanups.push(() => act(async () => {
    if (target) useInlineCommentDraftStore.getState().clearDrafts(target);
    useSessionUIStore.setState({ currentSessionId: null });
  }));
  // Counted from the tap: the root is active when the pane mounts, and its own files are read ahead.
  const readsOfTheFile = (from: number) => view.fileReads.slice(from).filter((read) => read.endsWith(' src/index.ts'));

  const beforeTheWebFile = view.fileReads.length;
  await view.click(view.buttonIn(web, STAGE)?.closest<HTMLElement>('[role="button"]'));
  await view.until(() => Boolean(view.button('Back')));
  await view.until(() => readsOfTheFile(beforeTheWebFile).length > 0);
  await view.until(() => view.container.textContent?.includes('a note on the web file') === true);
  expect(readsOfTheFile(beforeTheWebFile)).toEqual(['/web src/index.ts']);
  expect(view.container.textContent).not.toContain('a note on the root file');
  expect(view.container.textContent).not.toContain('Separate Git repository');
  expect(view.container.textContent).not.toContain('File is no longer changed');

  await view.click(view.button('Back'));
  await view.until(() => view.repositoryRows().length === 3);
  expect(view.rowOf(web)?.getAttribute('aria-current')).toBe('true');
  expect(view.activeName()).toBe('web');

  const beforeTheRootFile = view.fileReads.length;
  await view.click(view.buttonIn(root, STAGE)?.closest<HTMLElement>('[role="button"]'));
  await view.until(() => view.container.textContent?.includes('a note on the root file') === true && view.fileReads.includes('/ src/index.ts'));
  expect(['', '/ src/index.ts']).toContain(readsOfTheFile(beforeTheRootFile).join());
  expect(view.container.textContent).not.toContain('a note on the web file');
}, 120_000);

test('a file of another repository opens from that repository while the pane is held on the one a pull request was picked in', async () => {
  const root = '/phone-held';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const view = await mountChanges({ root, nested: [api, web], statuses: project(root).slice(0, 3), shown: root });
  await view.until(() => view.repositoryRows().length === 3);

  await view.click(view.buttonIn(web, STAGE)?.closest<HTMLElement>('[role="button"]'));
  await view.until(() => Boolean(view.button('Back')));
  await view.until(() => view.fileReads.includes('/web src/index.ts'));
  await view.frame();
  expect(view.fileReads.filter((read) => read.endsWith(' src/index.ts'))).toEqual(['/web src/index.ts']);
  expect(view.container.textContent).not.toContain('File is no longer changed');
}, 120_000);

test('the row of a repository the search did not list still opens to the note about a repository of its own', async () => {
  const root = '/phone-unlisted';
  const api = `${root}/api`;
  const view = await mountChanges({
    root, nested: [api],
    statuses: [[root, status('main', [{ path: 'vendor/', index: '?', working_dir: '?' }])], [api, status('main', [changed('src/index.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  const folderRow = view.buttonIn(root, 'Stage vendor/')?.closest<HTMLElement>('[role="button"]');

  await view.click(folderRow);
  await view.until(() => view.container.textContent?.includes('Separate Git repository') === true);
  expect(view.fileReads.length).toBeGreaterThan(0);
  expect(view.fileReads.every((read) => read === '/ vendor/')).toBe(true);
}, 120_000);

test('a sync is reported with its repository and refreshes it when another repository is made active while it runs', async () => {
  const root = '/phone-sync';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const execute = '/api/git/network-operations/phone-sync-1/execute';
  const ahead = (path: string): GitStatus => ({ ...status('main', [changed(path)]), tracking: 'origin/main', ahead: 1 });
  const view = await mountChanges({
    root, nested: [api, web], hold: [execute], routes: remoteRoutes('phone-sync'),
    statuses: [[root, status('main', [changed('README.md')])], [api, ahead('src/other.ts')], [web, ahead('src/more.ts')]],
  });
  await view.until(() => view.repositoryRows().length === 3);
  const readsOf = (directory: string) => view.statusReads.filter((read) => read === directory).length;

  await view.click(view.rowOf(api));
  await view.until(() => view.button('Sync Changes')?.disabled === false);
  await view.click(view.button('Sync Changes'));
  await view.until(() => view.held(execute) === 1);
  await view.click(view.rowOf(web));
  await view.until(() => view.rowOf(web)?.getAttribute('aria-current') === 'true');
  const before = readsOf(api);
  view.release(execute);
  await view.until(() => view.reported.length > 0);
  await view.until(() => readsOf(api) > before);

  expect(view.reported).toEqual(['success: Pushed to origin (in api)']);
  expect(view.posted.filter((post) => post.route === 'sync').map((post) => post.directory)).toEqual([api]);
  expect(view.activeName()).toBe('web');
}, 120_000);

test('after a reload, a push still running shows with Check again, and once it ended one Check again reads the repository fresh and frees Sync', async () => {
  const root = '/phone-recovered';
  const operationPath = '/api/git/network-operations/recovered-1';
  const recoveredPlan = {
    state: 'planned' as const, operationId: 'recovered-1', runtimeIdentity: { id: 'runtime-one', platform: 'web' as const },
    target: { operation: 'push' as const, repositoryId: `repository ${root}`, bindingRevision: 0, configRevision: 'config',
      remote: { name: 'origin', endpoint: { displayUrl: 'https://example.com/team/repo.git', fingerprint: 'f'.repeat(43) } },
      sourceRef: 'refs/heads/main', destinationRef: 'refs/heads/main' },
    transport: { mode: 'system' as const, verification: { status: 'unverified' as const, reason: 'system-credentials' as const } },
    completedSteps: [],
  };
  const view = await mountChanges({
    root, hold: [operationPath], routes: remoteRoutes('recovered'),
    statuses: [[root, { ...status('main'), tracking: 'origin/main', ahead: 1 }]],
  });
  const sync = () => view.button('Sync Changes');
  const checkAgain = () => [...view.container.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Check again');
  await view.until(() => Boolean(sync()?.textContent?.includes('↑1')));

  // The push this page started before the reload is only in the recovery
  // record: the client has no tracking for it, so its end clears no cache.
  const { getRuntimeKey } = await import('@/lib/runtime-switch');
  const { gitOperationRecoveryOwner } = await import('@/lib/source-control/git-operation-recovery');
  await act(async () => { await gitOperationRecoveryOwner.remember(getRuntimeKey(), recoveredPlan, root); });
  await view.until(() => view.held(operationPath) === 1);
  view.release(operationPath, Response.json({ ...recoveredPlan, state: 'running', completedSteps: ['validated'] }));
  await view.until(() => Boolean(view.container.textContent?.includes('Running')));
  expect(checkAgain()).toBeDefined();
  expect(sync()?.disabled).toBe(true);
  expect(view.button('More sync actions')?.disabled).toBe(true);

  // The push ends on the server; a status read answered just before it is still cached.
  view.statuses.set(root, { ...status('main'), tracking: 'origin/main', ahead: 0 });
  const { getGitStatus } = await import('@/lib/gitApiHttp');
  await act(async () => { await getGitStatus(root); });
  const reads = view.statusReads.length;
  await view.click(checkAgain());
  await view.until(() => view.held(operationPath) === 1);
  view.release(operationPath, Response.json({ ...recoveredPlan, state: 'succeeded', completedSteps: ['validated', 'transferred'] }));
  await view.until(() => !checkAgain() && sync()?.disabled === false);
  await view.until(() => !sync()?.textContent?.includes('↑'));

  expect(view.statusReads.length).toBeGreaterThan(reads);
  expect(view.container.textContent).not.toContain('Running');
  expect(view.button('More sync actions')?.disabled).toBe(false);
}, 60_000);

test('a link to a file opens it from the repository that holds it, whichever repository is active', async () => {
  const root = '/phone-link';
  const web = `${root}/web`;
  const view = await mountChanges({
    root, nested: [web],
    statuses: [[root, status('main', [changed('src/index.ts')])], [web, status('main', [changed('src/index.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  const location = () => view.container.querySelector('h2')?.parentElement?.textContent ?? '';
  const failed = () => /no longer changed|Separate Git repository|Failed to load/.test(view.container.textContent ?? '');

  await view.click(view.rowOf(web));
  await view.until(() => view.activeName() === 'web');
  const readsOfTheFile = (from = 0) => view.fileReads.slice(from).filter((read) => read.endsWith(' src/index.ts'));
  await view.openLink('src/index.ts');
  await view.until(() => view.fileReads.includes('/ src/index.ts') && location() === 'index.tssrc');
  expect(failed()).toBe(false);
  await view.click(view.button('Back'));

  const beforeTheWebLink = view.fileReads.length;
  await view.openLink('web/src/index.ts');
  await view.until(() => view.fileReads.includes('/web src/index.ts') && location() === 'index.tsweb/src');
  expect(readsOfTheFile(beforeTheWebLink).every((read) => read === '/web src/index.ts')).toBe(true);
  expect(failed()).toBe(false);
  await view.click(view.button('Back'));

  await view.click(view.rowOf(root));
  await view.until(() => view.activeName() === 'phone-link');
  await view.openLink('web/src/index.ts');
  await view.until(() => Boolean(view.button('Back')));
  await view.frame();
  expect(location()).toBe('index.tsweb/src');
  expect(failed()).toBe(false);
  expect(readsOfTheFile(beforeTheWebLink).every((read) => read === '/web src/index.ts')).toBe(true);
}, 120_000);

test('a link to a file opens it from the picked repository under a root Git cannot read', async () => {
  const root = '/phone-unreadable-root';
  const web = `${root}/web`;
  const webStatus = status('main', [changed('src/index.ts')]);
  const unreadable = { error: 'no working tree', code: 'GIT_REPOSITORY_UNREADABLE' };
  const view = await mountChanges({
    root, nested: [web], statuses: [[root, status('main')], [web, webStatus]],
    routes: ({ url, directory, body }) => {
      if (url.pathname === '/api/git/status' && directory === root) return Response.json(unreadable, { status: 500 });
      if (url.pathname !== '/api/git/status/batch') return undefined;
      const lines = [body].flatMap((request) => ('directories' in request && Array.isArray(request.directories) ? request.directories : []))
        .map((entry) => `${JSON.stringify(entry === web ? { directory: entry, isGitRepository: true, status: webStatus } : { directory: entry, ...unreadable })}\n`);
      return new Response(lines.join(''), { headers: { 'content-type': 'application/x-ndjson' } });
    },
  });
  await view.until(() => view.container.textContent?.includes('no working tree') === true);
  const { useGitStore } = await import('@/stores/useGitStore');
  await act(async () => useGitStore.getState().selectNestedRepo(root, web));
  await view.until(() => view.buttonIn(web, STAGE) !== undefined || Boolean(view.button(STAGE)));

  await view.openLink('web/src/index.ts');
  await view.until(() => view.fileReads.includes('/web src/index.ts'));
  expect(view.fileReads.every((read) => read === '/web src/index.ts')).toBe(true);
  expect(view.container.querySelector('h2')?.parentElement?.textContent).toBe('index.tsweb/src');
}, 120_000);

test('a folder whose repositories are never picked automatically lists them and shows nothing bound to the folder until one is active', async () => {
  const root = '/phone-none-active';
  const [one, two] = [`${root}/.one/a`, `${root}/.two/b`];
  const view = await mountChanges({
    root, nested: [one, two],
    statuses: [[one, status('main', [changed('src/index.ts')])], [two, status('main', [changed('src/app.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  const branch = () => view.container.querySelector('.branch-selector__trigger');

  expect(view.activeName()).toBe(null);
  expect(Boolean(branch())).toBe(false);
  expect(Boolean(view.button('Publish'))).toBe(false);
  expect(Boolean(view.button('Git identity'))).toBe(false);
  expect(view.commitTitle()).toBe(null);

  await view.click(view.rowOf(one));
  await view.until(() => view.commitTitle() === 'Commit to .one/a');
  expect(Boolean(branch())).toBe(true);
  expect(view.activeName()).toBe('.one/a');
}, 120_000);

test('a conflict reported for one repository keeps that repository: its dialog aborts there after another repository was made active', async () => {
  const root = '/phone-conflict';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const merging: GitStatus = { ...status('main', [changed('src/index.ts')]), mergeInProgress: { head: 'abc1234', message: 'Merge feature' } };
  const view = await mountChanges({
    root, nested: [api, web], hold: ['/api/git/merge/continue'],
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

  await view.click(view.rowOf(api));
  await view.until(() => Boolean(named('Continue')));
  await view.click(named('Continue'));
  await view.until(() => view.held('/api/git/merge/continue') === 1);
  await view.click(view.rowOf(web));
  await view.until(() => view.activeName() === 'web');
  view.release('/api/git/merge/continue');
  await view.until(() => Boolean(named('Abort Merge')));
  await view.click(named('Abort Merge'));
  await view.until(() => view.posted.some((post) => post.route === 'abort'));

  expect(view.posted.filter((post) => post.route === 'abort').map((post) => post.directory)).toEqual([api]);
}, 120_000);

test('Commit sends the staged paths and asks for nothing more to be staged, so a later edit of a staged file stays out', async () => {
  const root = '/phone-commit-request';
  const view = await mountChanges({ root, statuses: [[root, status('main', [{ path: 'src/index.ts', index: 'M', working_dir: 'M' }, changed('README.md')])]] });
  await view.until(() => Boolean(view.button('Unstage src/index.ts')));

  await view.writeDraft('change the index');
  await view.until(() => view.button('Commit')?.disabled === false);
  await view.click(view.button('Commit'));
  await view.until(() => view.posted.some((post) => post.route === 'commit'));

  expect(view.posted.filter((post) => post.route === 'commit').map((post) => post.body)).toEqual([
    { message: 'change the index', addAll: false, files: ['src/index.ts'], stageFiles: [] },
  ]);
}, 120_000);

test('typing a commit message renders neither the Changes pane nor the rows of its changed files', async () => {
  const root = '/phone-commit-typing';
  const paths = Array.from({ length: 30 }, (_, index) => `src/area-${index % 3}/file-${index}.ts`);
  const counted = ['MobileChangesPane', 'ChangeRow'];
  startCountingRenders();
  cleanups.push(() => { stopCountingRenders(); });
  // The diffs stay unanswered, so only the typing renders while renders are counted.
  const view = await mountChanges({
    root, hold: ['/api/git/file-diff'],
    statuses: [[root, status('main', paths.map((path, index) => (index % 10 === 0 ? staged(path) : changed(path))))]],
  });
  await view.until(() => paths.every((path) => Boolean(view.container.querySelector(`button[aria-label$=" ${path}"]`)))
    && Boolean(view.messageField()) && view.held('/api/git/file-diff') > 0);
  const mounted = stopCountingRenders();
  // Each counted name rendered while the pane mounted, so a zero below is not a renamed component.
  expect(counted.filter((name) => !mounted.has(name))).toEqual([]);

  const message = 'fix: typo';
  startCountingRenders();
  for (let length = 1; length <= message.length; length += 1) await view.writeDraft(message.slice(0, length));
  const renders = stopCountingRenders();

  expect(view.draft()).toBe(message);
  // The commit form renders on each key, so the counter saw the typing and the zeros below are real.
  expect(renders.size).toBeGreaterThan(0);
  expect(counted.map((name) => [name, renders.get(name) ?? 0])).toEqual([
    ['MobileChangesPane', 0], ['ChangeRow', 0],
  ]);
}, 60_000);

test('a comment on a file of the one repository inside a folder is kept under its path from the folder', async () => {
  const root = '/phone-folder-label';
  const only = `${root}/only`;
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
  const { readComposerDraftTarget } = await import('@/hooks/useComposerAddress');
  const view = await mountChanges({ root, nested: [only], statuses: [[only, status('main', [changed('src/index.ts')])]] });
  await view.until(() => Boolean(view.button(STAGE)));
  await act(async () => useSessionUIStore.setState({ currentSessionId: 'ses_phone_folder_label' }));
  const target = readComposerDraftTarget(root);
  const note = (fileLabel: string, text: string) => ({ source: 'diff' as const, fileLabel, startLine: 0, endLine: 0, code: '', language: '', text });
  await act(async () => {
    if (!target) return;
    useInlineCommentDraftStore.getState().addDraft(target, note('only/src/index.ts', 'a note under the folder path'));
    useInlineCommentDraftStore.getState().addDraft(target, note('src/index.ts', 'a note under the bare path'));
  });
  cleanups.push(() => act(async () => {
    if (target) useInlineCommentDraftStore.getState().clearDrafts(target);
    useSessionUIStore.setState({ currentSessionId: null });
  }));

  await view.click(view.button(STAGE)?.closest<HTMLElement>('[role="button"]'));
  await view.until(() => view.container.textContent?.includes('a note under the folder path') === true);
  expect(view.container.textContent).not.toContain('a note under the bare path');
  expect(view.container.querySelector('h2')?.parentElement?.textContent).toBe('index.tsonly/src');
}, 120_000);

test('the question before a discard names the repository when several are listed, and only then', async () => {
  const root = '/phone-discard-question';
  const web = `${root}/web`;
  const question = () => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].map((dialog) => dialog.textContent ?? '').join(' ');
  const view = await mountChanges({
    root, nested: [web],
    statuses: [[root, status('main', [changed('src/index.ts')])], [web, status('main', [changed('src/index.ts')])]],
  });
  await view.until(() => view.repositoryRows().length === 2);
  await view.click(view.buttonIn(web, REVERT));
  await view.until(() => question().includes('This will discard'));
  expect(question()).toContain('This will discard your local changes in src/index.ts in web.');
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  const single = await mountChanges({ root: '/phone-discard-one', statuses: [['/phone-discard-one', status('main', [changed('src/index.ts')])]] });
  await single.until(() => Boolean(single.button(REVERT)));
  await single.click(single.button(REVERT));
  await single.until(() => question().includes('This will discard'));
  expect(question()).toContain('This will discard your local changes in src/index.ts.');
}, 120_000);

test('a folder with one repository that is never picked automatically lists it, and a tap makes it active', async () => {
  const root = '/phone-one-hidden';
  const hidden = `${root}/.tools/kit`;
  const view = await mountChanges({ root, nested: [hidden], statuses: [[hidden, status('main', [changed('src/index.ts')])]] });
  await view.until(() => view.repositoryRows().length === 1);
  expect(view.commitTitle()).toBe(null);
  expect(view.container.textContent).not.toContain('Checking repository');

  await view.click(view.rowOf(hidden));
  await view.until(() => view.activeName() === '.tools/kit');
  await view.until(() => view.commitTitle() === 'Commit');
  expect(view.repositoryRows().length).toBe(0);
  expect(Boolean(view.button(STAGE))).toBe(true);
}, 120_000);

test('the Branch, Commit and pull request modes and the walkthrough ask about the active repository and follow it to the next one', async () => {
  const root = '/phone-modes';
  const [api, web] = [`${root}/api`, `${root}/web`];
  cleanups.push(await connectGitHub());
  const view = await mountChanges({
    root, nested: [api, web],
    statuses: [[root, status('main', [changed('README.md')])], [api, status('feature/api-routes', [changed('src/index.ts')])], [web, status('feature/web-theme', [changed('src/index.ts')])]],
    routes: comparisonRoutes((directory) => (directory === api ? 'feature/api-routes' : directory === web ? 'feature/web-theme' : 'main')),
  });
  await view.until(() => view.repositoryRows().length === 3);
  const chooseMode = async (label: string) => {
    await view.click(view.button('Select change mode'));
    const option = () => [...document.querySelectorAll<HTMLElement>('[role="menuitemradio"]')].find((entry) => entry.textContent === label);
    await view.until(() => Boolean(option()));
    await view.click(option());
  };
  // The directories each mode asked about, from the moment the repository became active.
  const askedBy = async (directory: string, name: string) => {
    const from = view.requests.length;
    const of = (path: string) => view.requests.slice(from).filter((request) => request.startsWith(`${path} `)).map((request) => request.slice(path.length + 1));
    await view.click(view.rowOf(directory));
    await view.until(() => view.activeName() === name);
    await chooseMode('Branch');
    await view.until(() => of('/api/git/range-files').length > 0);
    const logs = of('/api/git/log').length;
    await chooseMode('Commit');
    await view.until(() => of('/api/git/log').length > logs);
    await chooseMode('Pull Requests');
    await view.until(() => of('/api/source-control/github/pulls/list').length > 0);
    await chooseMode('Changes');
    await view.until(() => view.repositoryRows().length === 3);
    await view.click(view.button('Walkthrough'));
    await view.until(() => of('/api/walkthrough').length > 0);
    const heading = view.container.querySelector('h2')?.parentElement?.textContent ?? '';
    await view.click(view.button('Back'));
    await view.until(() => view.repositoryRows().length === 3);
    return {
      branch: [...new Set(of('/api/git/range-files'))], commit: [...new Set(of('/api/git/log'))],
      pullRequests: [...new Set(of('/api/source-control/github/pulls/list'))], walkthrough: [...new Set(of('/api/walkthrough'))], heading,
    };
  };

  expect(await askedBy(api, 'api')).toEqual({ branch: ['/api'], commit: ['/api'], pullRequests: ['/api'], walkthrough: ['/api'], heading: 'Walkthroughapi · Changes' });
  expect(await askedBy(web, 'web')).toEqual({ branch: ['/web'], commit: ['/web'], pullRequests: ['/web'], walkthrough: ['/web'], heading: 'Walkthroughweb · Changes' });
}, 120_000);

test('a file marked reviewed on the detail screen is marked in its own repository only, and the screen moves on into the next repository', async () => {
  const root = '/phone-reviewed';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const view = await mountChanges({ root, nested: [api, web], statuses: project(root).slice(0, 3) });
  await view.until(() => view.repositoryRows().length === 3);
  const readsOfTheFile = () => view.fileReads.filter((read) => read.endsWith(' src/index.ts'));

  await view.click(view.buttonIn(api, STAGE)?.closest<HTMLElement>('[role="button"]'));
  await view.until(() => Boolean(view.button('Mark as reviewed')));
  await view.click(view.button('Mark as reviewed'));
  await view.until(() => readsOfTheFile().includes('/web src/index.ts'));
  expect(readsOfTheFile()).toEqual(['/api src/index.ts', '/web src/index.ts']);

  await view.click(view.button('Back'));
  await view.until(() => view.repositoryRows().length === 3);
  expect([view.activeName(), view.commitTitle()]).toEqual(['web', 'Commit to web']);
  await view.click(view.button('Unreviewed files only'));
  await view.until(() => !view.buttonIn(api, STAGE));
  expect([Boolean(view.buttonIn(web, STAGE)), Boolean(view.buttonIn(web, 'Stage src/app.ts')), Boolean(view.buttonIn(root, 'Stage README.md'))]).toEqual([true, true, true]);
  expect(view.repositoryRows().length).toBe(3);
}, 120_000);

test('with only unreviewed files shown, a repository row counts what is listed under it, and with every file reviewed the rows stay over the note', async () => {
  const root = '/phone-filter';
  const api = `${root}/api`;
  const view = await mountChanges({ root, nested: [api], statuses: [[root, status('main', [changed('README.md'), changed('notes.md')])], [api, status('main', [changed('src/index.ts')])]] });
  await view.until(() => view.repositoryRows().length === 2);
  const { getRuntimeKey } = await import('@/lib/runtime-switch');
  const { buildDiffFileFingerprint, reviewedFilesScopeKey } = await import('@/lib/reviewedFiles');
  const { useReviewedFilesStore } = await import('@/stores/useReviewedFilesStore');
  const { toWorkingFileEntry } = await import('@/components/views/diffView/diffData');
  const review = (directory: string, path: string) => act(async () => {
    useReviewedFilesStore.getState().markReviewed(
      reviewedFilesScopeKey(getRuntimeKey(), directory, { kind: 'working-tree', scope: 'working' }), path,
      buildDiffFileFingerprint(toWorkingFileEntry(changed(path), 'working', countsOf([changed(path)]))),
    );
  });
  const counts = () => [root, api].map((directory) => view.rowOf(directory)?.querySelector('[aria-label$="changed file"], [aria-label$="changed files"]')?.textContent);

  await view.until(() => Boolean(view.buttonIn(api, STAGE)));
  await review(root, 'notes.md');
  expect(counts()).toEqual(['2', '1']);
  await view.click(view.button('Unreviewed files only'));
  await view.until(() => !view.buttonIn(root, 'Stage notes.md'));
  expect(counts()).toEqual(['1', '1']);

  await review(root, 'README.md');
  await review(api, 'src/index.ts');
  await view.until(() => view.container.textContent?.includes('All files reviewed') === true);
  expect(view.repositoryRows().map((row) => row.getAttribute('data-repository-row'))).toEqual([root, api]);
  expect(counts()).toEqual(['0', '0']);
}, 120_000);

test('the row of repositories without changes stays open after a file was opened and closed with Back, and the list is not scrolled to it again', async () => {
  const root = '/phone-clean-kept';
  const [api, web, docs] = [`${root}/api`, `${root}/web`, `${root}/docs`];
  const view = await mountChanges({ root, nested: [api, web, docs], statuses: project(root) });
  await view.until(() => view.repositoryRows().length === 3);
  const clean = () => view.container.querySelector<HTMLElement>('[data-clean-repositories] > button');
  let reveals = 0;
  const scrollIntoView = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = function reveal(this: HTMLElement) {
    if (this.closest('[data-clean-repositories]')) reveals += 1;
  };
  try {
    await view.click(clean());
    await view.until(() => Boolean(view.rowOf(docs)));
    expect(reveals).toBe(1);
    await view.click(view.buttonIn(api, STAGE)?.closest<HTMLElement>('[role="button"]'));
    await view.until(() => Boolean(view.button('Back')));
    expect(view.repositoryRows().length).toBe(0);

    await view.click(view.button('Back'));
    await view.until(() => view.repositoryRows().length >= 3);
    expect(clean()?.getAttribute('aria-expanded')).toBe('true');
    expect(view.repositoryRows().map((row) => row.getAttribute('data-repository-row'))).toEqual([root, api, web, docs]);
    expect(reveals).toBe(1);
  } finally {
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
  }
}, 120_000);

test('a file opened in a repository whose line counts have not arrived yet is read once, whether the counts land after its diff or while the diff is on its way', async () => {
  const counts = '/api/git/status/batch full';
  const diff = '/api/git/file-diff';
  const { useGitStore } = await import('@/stores/useGitStore');
  const stateOf = (directory: string) => useGitStore.getState().directories.get(directory);
  const openIn = async (root: string, hold: string[]) => {
    const web = `${root}/web`;
    const view = await mountChanges({ root, nested: [`${root}/api`, web], statuses: project(root).slice(0, 3), hold });
    await view.until(() => view.repositoryRows().length === 3 && view.held(counts) === 1);
    expect(stateOf(web)?.linesOwed).toBe(true);
    await view.click(view.buttonIn(web, STAGE)?.closest<HTMLElement>('[role="button"]'));
    await view.until(() => Boolean(view.button('Back')));
    return { view, web, readsOfTheFile: () => view.fileReads.filter((read) => read === '/web src/index.ts') };
  };

  const after = await openIn('/phone-counts-after', [counts]);
  await after.view.until(() => stateOf(after.web)?.diffCache.has('src/index.ts') === true);
  after.view.release(counts);
  await after.view.until(() => stateOf(after.web)?.linesOwed === false);
  expect(stateOf(after.web)?.diffCache.has('src/index.ts')).toBe(true);
  expect(after.readsOfTheFile()).toEqual(['/web src/index.ts']);
  await after.view.click(after.view.button('Back'));

  const during = await openIn('/phone-counts-during', [counts, diff]);
  await during.view.until(() => during.view.held(diff) > 0);
  during.view.release(counts);
  await during.view.until(() => stateOf(during.web)?.linesOwed === false && during.view.fileReads.includes('/web src/app.ts'));
  expect(during.readsOfTheFile()).toEqual(['/web src/index.ts']);
  await during.view.until(() => {
    while (during.view.held(diff) > 0) during.view.release(diff);
    return stateOf(during.web)?.diffCache.has('src/index.ts') === true;
  });
  expect(during.readsOfTheFile()).toEqual(['/web src/index.ts']);
}, 120_000);
