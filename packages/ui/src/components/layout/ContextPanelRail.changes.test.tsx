import React, { act } from 'react';
import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { GitStatus } from '@/lib/api/types';
import { changed, createRepositoriesServer, status } from '@/components/views/git/repositoriesServer.fixture';

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const untracked = (path: string): GitStatus['files'][number] => ({ path, index: '?', working_dir: '?' });

// The rail as the app mounts it, over the server behind `fetch`. `panel` puts a
// surface that shows every repository beside it, the way the open Git panel does.
const mountRail = async (options: { root: string; nested?: string[]; statuses: Array<[string, GitStatus]>; hold?: string[] }) => {
  const { root, nested = [] } = options;
  const dom = new Window({ url: 'http://localhost' });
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
  const server = createRepositoriesServer(root, nested, true, new Map(options.statuses), options.hold ?? [], undefined);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(server.respond, originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { OpenCode } = await import('@opencode/client');
  const { SyncProvider } = await import('@/sync/sync-context');
  const sdk = OpenCode.make({ baseUrl: 'http://context-rail.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../browser/src/api/index');
  const { useContextWindowStore } = await import('@/lib/contextWindow/store');
  const { useGitStore } = await import('@/stores/useGitStore');
  const { sessionEvents } = await import('@/lib/sessionEvents');
  const { useProjectRepositories } = await import('@/hooks/useProjectRepositories');
  const { ContextPanelRail } = await import('./ContextPanelRail');
  useContextWindowStore.setState({ followedDirectory: root });

  const Panel: React.FC = () => {
    useProjectRepositories(root);
    return null;
  };
  const container = document.createElement('div');
  document.body.append(container);
  const reactRoot = createRoot(container);
  const apis = createWebAPIs();
  const frame = () => act(async () => { await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))); });
  const label = () => container.querySelector('[data-context-surface="git"]')?.getAttribute('aria-label') ?? null;
  const labels: string[] = [];
  const frames = async (count: number) => {
    for (let index = 0; index < count; index += 1) {
      await frame();
      const now = label();
      if (now && labels.at(-1) !== now) labels.push(now);
    }
  };
  const until = async (reached: () => boolean) => {
    const deadline = performance.now() + 20_000;
    while (!reached() && performance.now() < deadline) await frames(1);
    expect(reached()).toBe(true);
  };
  const show = (parts: { rail: boolean; panel: boolean }) => act(async () => {
    reactRoot.render(<SyncProvider sdk={sdk} directory={root}><I18nProvider><RuntimeAPIContext.Provider value={apis}>
      {parts.rail ? <ContextPanelRail /> : null}
      {parts.panel ? <Panel /> : null}
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  cleanups.push(async () => {
    await act(async () => reactRoot.unmount());
    globalThis.fetch = originalFetch;
    useContextWindowStore.setState({ followedDirectory: null });
    await dom.happyDOM.abort();
    for (const [name, value] of originals) {
      if (value) Object.defineProperty(globalThis, name, value);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  const discoveries = () => server.requests.filter((request) => request.startsWith('/api/fs/git-dirs')).length;
  const readsOf = (directory: string) => server.statusReads.filter((read) => read === directory).length;
  const hint = (directory: string) => act(async () => { sessionEvents.requestGitRefresh({ directory }); });
  return {
    server, show, label, labels, until, discoveries, readsOf, hint,
    activate: (directory: string) => act(async () => { useGitStore.getState().selectNestedRepo(root, directory); }),
  };
};

test('the Git badge counts the changed files of every listed repository, whichever is active, and only grows while they load', async () => {
  const root = '/rail-three';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const rail = await mountRail({
    root, nested: [api, web], hold: ['/api/fs/git-dirs'],
    statuses: [[root, status('main', [changed('readme.md'), untracked('api/')])], [api, status('main', [changed('src/a.ts'), changed('src/b.ts')])], [web, status('main')]],
  });
  await rail.show({ rail: true, panel: false });

  await rail.until(() => rail.label() === 'Git, 1 changed file');
  rail.server.release('/api/fs/git-dirs');
  await rail.until(() => rail.label() === 'Git, 3 changed files');

  // A repository that becomes active is read again, so each wait ends after the badge could have changed.
  for (const directory of [api, web]) {
    const reads = rail.readsOf(directory);
    await rail.activate(directory);
    await rail.until(() => rail.readsOf(directory) > reads);
  }
  expect(rail.labels.filter((label) => label !== 'Git')).toEqual(['Git, 1 changed file', 'Git, 3 changed files']);
}, 120_000);

test('a project that is one repository counts its changed files, a new folder among them', async () => {
  const root = '/rail-single';
  const rail = await mountRail({ root, statuses: [[root, status('main', [changed('src/a.ts'), untracked('docs/')])]] });
  await rail.show({ rail: true, panel: false });

  await rail.until(() => rail.label() === 'Git, 2 changed files');
}, 120_000);

test('a refresh hint reads each repository once whether the rail is alone or beside an open panel, and the rail finds the repositories once', async () => {
  const root = '/rail-reads';
  const [api, web] = [`${root}/api`, `${root}/web`];
  const rail = await mountRail({ root, nested: [api, web], statuses: [[root, status('main', [changed('readme.md')])], [api, status('main')], [web, status('main')]] });
  let files = 1;
  // A last read of `web` alone, shown by the badge: every read asked for before it has reached the server by then.
  const afterEveryRead = async () => {
    files += 1;
    rail.server.statuses.set(web, status('main', Array.from({ length: files - 1 }, (_, index) => changed(`src/${index}.ts`))));
    await rail.hint(web);
    await rail.until(() => rail.label() === `Git, ${files} changed files`);
  };
  const readsOfApiFor = async (act: () => Promise<void>) => {
    const before = rail.readsOf(api);
    await act();
    await afterEveryRead();
    return rail.readsOf(api) - before;
  };
  const rootHint = async () => {
    const before = rail.readsOf(api);
    await rail.hint(root);
    await rail.until(() => rail.readsOf(api) > before);
  };

  await rail.show({ rail: true, panel: true });
  await rail.until(() => rail.label() === 'Git, 1 changed file' && rail.readsOf(api) > 0 && rail.readsOf(web) > 0);
  await afterEveryRead();
  expect(await readsOfApiFor(rootHint)).toBe(1);

  expect(await readsOfApiFor(() => rail.show({ rail: true, panel: false }))).toBe(0);
  // The badge starts its next round of the other repositories 30 s after the last one.
  cleanups.push(() => { setSystemTime(); });
  setSystemTime(Date.now() + 30_000);
  expect(await readsOfApiFor(rootHint)).toBe(1);

  await rail.show({ rail: false, panel: false });
  await rail.show({ rail: true, panel: false });
  await afterEveryRead();
  expect(rail.discoveries()).toBe(1);
}, 120_000);
