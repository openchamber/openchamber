import React, { act } from 'react';
import { afterEach, expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { GitStatus } from '@/lib/api/types';
import type { ProjectRepository } from '@/lib/projectRepositories';
import type { WorkingFocusRequest } from './useUnifiedGitPanel';

// Bun does not implement Vite's worker URL imports.
plugin({ name: 'working-repositories-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({
    contents: `export default ${JSON.stringify(import.meta.resolve('@pierre/diffs/worker/worker.js'))};`,
    loader: 'js',
  }));
} });

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

type Project = Array<{ directory: string; files: string[]; reviewed?: string[] }>;

// The working-changes body over a project's repositories, with the Unreviewed
// files only filter on. `listed` false is a project that is one repository.
const mountBody = async (root: string, project: Project, listed = true) => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    sessionStorage: dom.sessionStorage, getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const domClasses = Object.fromEntries(Object.getOwnPropertyNames(dom)
    .filter((name) => /^(?:HTML\w*|SVG\w*)Element$|^\w*Event$|^(?:Element|Node|Text|Document|DocumentFragment|ShadowRoot|DOMRect|MutationObserver|ResizeObserver|IntersectionObserver|CSSStyleSheet|customElements)$/.test(name))
    .map((name) => [name, Object.getOwnPropertyDescriptor(dom, name)?.value]));
  for (const [name, value] of Object.entries({ ...domClasses, ...globals })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(() => new Promise<Response>(() => {}), originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { OpenCode } = await import('@opencode/client');
  const { SyncProvider } = await import('@/sync/sync-context');
  const sdk = OpenCode.make({ baseUrl: 'http://working-repositories.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../browser/src/api/index');
  const { terminateWorkerPoolsForTests } = await import('@/contexts/DiffWorkerProvider');
  const { getRuntimeKey } = await import('@/lib/runtime-switch');
  const { buildDiffFileFingerprint, reviewedFilesScopeKey } = await import('@/lib/reviewedFiles');
  const { useReviewedFilesStore } = await import('@/stores/useReviewedFilesStore');
  const { toWorkingFileEntry } = await import('../diffView/diffData');
  const { buildWorkingChangeGroups } = await import('./workingChangeGroups');
  const { UnifiedWorkingChangesBody } = await import('./UnifiedWorkingChangesBody');

  const noop = () => {};
  const marks = new Map<string, (paths: string[]) => void>();
  const repositories = project.map(({ directory, files, reviewed = [] }): ProjectRepository => {
    const diffStats: GitStatus['diffStats'] = { staged: {}, working: Object.fromEntries(files.map((path) => [path, { insertions: 2, deletions: 1 }])) };
    const entries = files.map((path) => ({ path, index: ' ', working_dir: 'M' }));
    const scope = reviewedFilesScopeKey(getRuntimeKey(), directory, { kind: 'working-tree', scope: 'working' });
    marks.set(directory, (paths) => {
      for (const entry of entries) {
        if (paths.includes(entry.path)) useReviewedFilesStore.getState().markReviewed(scope, entry.path, buildDiffFileFingerprint(toWorkingFileEntry(entry, 'working', diffStats)));
      }
    });
    marks.get(directory)?.(reviewed);
    return {
      directory, label: directory === root ? root.slice(1) : directory.slice(root.length + 1), isRoot: directory === root, isActive: directory === root,
      read: { kind: 'read' }, branch: 'main', ahead: 0, behind: 0, files: entries, diffStats,
    };
  });
  const groups = repositories.flatMap((repository) => buildWorkingChangeGroups({
    repository: repository.directory, repositoryName: listed ? repository.label : undefined, staged: [], unstaged: repository.files,
    reverting: { paths: new Set(), everything: false }, diffStats: repository.diffStats, t: (key) => key, onMove: noop, onRevertFile: noop, onViewDiff: noop,
  }));
  const listing = listed ? {
    shown: repositories, clean: [], unread: [], incomplete: false, discoveryFailed: false, directories: repositories.map((repository) => repository.directory),
    active: repositories[0] ?? null, onActivate: noop, onAction: noop, onRetry: noop, onRetryDiscovery: noop,
  } : null;

  let ask: (request: WorkingFocusRequest) => void = noop;
  const Body: React.FC = () => {
    const [unreviewedOnly, setUnreviewedOnly] = React.useState(true);
    const [focusRequest, setFocusRequest] = React.useState<WorkingFocusRequest | null>(null);
    const [expanded, setExpanded] = React.useState<Set<string>>(() => new Set());
    ask = setFocusRequest;
    return (
      <UnifiedWorkingChangesBody
        scopeDirectory={root} projectRoot={root} visible isWide={false} groups={groups}
        repositories={listing} activeRepository={root} diffStatsOf={(directory) => repositories.find((repository) => repository.directory === directory)?.diffStats}
        hasPendingIndexMutation={false} onRevertAll={noop} onRevertDirectory={noop} getLayoutForFile={() => 'inline'}
        diffWrapLines={false} diffHideWhitespace={false} contentRevisionOf={() => 0}
        focusRequest={focusRequest} onFocusRequestExpired={noop} onWantRepository={noop} expandedKeys={expanded}
        onToggleExpandedKey={(key, next) => setExpanded((previous) => {
          const keys = new Set(previous);
          if (next) keys.add(key);
          else keys.delete(key);
          return keys;
        })}
        selectedEntry={null} onSelectEntry={noop} onRevealEntry={noop}
        openingEditor={null} onOpenInEditor={noop} commitSlot={null} emptySlot={null}
        unreviewedOnly={unreviewedOnly} onChangeUnreviewedOnly={setUnreviewedOnly}
      />
    );
  };
  const container = document.createElement('div');
  document.body.append(container);
  const reactRoot = createRoot(container);
  cleanups.push(async () => {
    await act(async () => reactRoot.unmount());
    await terminateWorkerPoolsForTests();
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, value] of originals) {
      if (value) Object.defineProperty(globalThis, name, value);
      else Reflect.deleteProperty(globalThis, name);
    }
  });
  await act(async () => {
    reactRoot.render(<SyncProvider sdk={sdk} directory={root}><I18nProvider><RuntimeAPIContext.Provider value={createWebAPIs()}>
      <Body />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  const rows = () => [...container.querySelectorAll<HTMLElement>('[data-repository-row]')];
  const rowOf = (directory: string) => rows().find((row) => row.getAttribute('data-repository-row') === directory);
  const files = () => [...container.querySelectorAll<HTMLElement>('[data-review-file-path]')]
    .map((row) => `${(row.getAttribute('data-review-file-directory') ?? '').slice(root.length) || '/'} ${row.getAttribute('data-review-file-path')}`);
  return {
    container, rows, rowOf, files,
    click: (element: HTMLElement | null | undefined) => act(async () => { element?.click(); }),
    ask: (request: WorkingFocusRequest) => act(async () => ask(request)),
    review: (directory: string, paths: string[]) => act(async () => marks.get(directory)?.(paths)),
  };
};

test('with only unreviewed files shown and every file reviewed, the repositories stay listed over the all-reviewed note; one repository keeps the note alone', async () => {
  const root = '/body-all-reviewed';
  const web = `${root}/web`;
  const body = await mountBody(root, [
    { directory: root, files: ['README.md'], reviewed: ['README.md'] },
    { directory: web, files: ['src/index.ts'], reviewed: ['src/index.ts'] },
  ]);
  expect(body.rows().map((row) => row.getAttribute('data-repository-row'))).toEqual([root, web]);
  expect(body.files()).toEqual([]);
  expect(body.container.textContent).toContain('All files reviewed');
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();

  const single = await mountBody('/body-one-reviewed', [{ directory: '/body-one-reviewed', files: ['README.md'], reviewed: ['README.md'] }], false);
  expect(single.rows().length).toBe(0);
  expect(single.container.textContent).toBe('All files reviewed');
}, 60_000);

test('with only unreviewed files shown, a repository row counts the files its sections show', async () => {
  const root = '/body-row-count';
  const web = `${root}/web`;
  const body = await mountBody(root, [
    { directory: root, files: ['README.md', 'src/a.ts', 'src/b.ts'], reviewed: ['src/a.ts', 'src/b.ts'] },
    { directory: web, files: ['src/index.ts'] },
  ]);
  expect(body.files()).toEqual(['/ README.md', '/web src/index.ts']);
  expect([body.rowOf(root), body.rowOf(web)].map((row) => row?.querySelector('[aria-label$="changed file"], [aria-label$="changed files"]')?.textContent))
    .toEqual(['1', '1']);
}, 60_000);

test('a reviewed file asked for from outside opens in its repository when that repository was folded', async () => {
  const root = '/body-folded';
  const web = `${root}/web`;
  const body = await mountBody(root, [
    { directory: root, files: ['README.md'] },
    { directory: web, files: ['src/app.ts', 'src/index.ts'] },
  ]);
  await body.click(body.container.querySelector<HTMLElement>('button[aria-label="Hide files of web"]'));
  await body.review(web, ['src/app.ts', 'src/index.ts']);
  expect(body.files()).toEqual(['/ README.md']);

  await body.ask({ path: 'web/src/index.ts', staged: false, nonce: 1 });
  expect(body.files()).toEqual(['/ README.md', '/web src/app.ts', '/web src/index.ts']);
}, 60_000);

test('in multi-repo mode, a repository with only unstaged files omits the Changes header and offers stage-all on its row', async () => {
  const root = '/body-quiet-headers';
  const web = `${root}/web`;
  const body = await mountBody(root, [
    { directory: root, files: ['README.md'] },
    { directory: web, files: ['src/index.ts'] },
  ]);
  expect(body.container.textContent).not.toContain('gitView.changes.unstaged');
  expect(Boolean(body.rowOf(web)?.querySelector('button[aria-label="Stage all in web"]'))).toBe(true);
}, 60_000);
