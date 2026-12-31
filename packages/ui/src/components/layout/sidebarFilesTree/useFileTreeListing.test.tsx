import React, { act } from 'react';
import { expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { DirectoryListResult } from '@/lib/api/types';

type TreeRun = {
  listed: string[];
  workspaces: (string | undefined)[];
  refresh: () => Promise<void>;
  setVisible: (visible: boolean) => void;
  store: typeof import('@/stores/useFilesViewTabsStore').useFilesViewTabsStore;
};

const withTree = async (directory: string, expand: (run: Pick<TreeRun, 'store'>) => void, body: (run: TreeRun) => Promise<void>, initiallyVisible = true) => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const originalFetch = globalThis.fetch;
  globalThis.fetch = Object.assign(async () => new Promise<Response>(() => {}), originalFetch);

  const { createRoot } = await import('react-dom/client');
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { useFilesViewTabsStore } = await import('@/stores/useFilesViewTabsStore');
  const { createWebAPIs } = await import('../../../../browser/src/api/index');
  const { normalizePath } = await import('./treePaths');
  const { useFileTreeListing } = await import('./useFileTreeListing');

  const run: TreeRun = { listed: [], workspaces: [], refresh: async () => {}, setVisible: () => {}, store: useFilesViewTabsStore };
  const web = createWebAPIs();
  const apis = {
    ...web,
    files: {
      ...web.files,
      listDirectory: async (path: string, options?: { directory?: string }): Promise<DirectoryListResult> => {
        run.listed.push(path);
        run.workspaces.push(options?.directory);
        return { directory: path, entries: [] };
      },
    },
  };
  useFilesViewTabsStore.setState({ byRoot: {} });
  expand(run);

  const Tree = () => {
    const treeRoot = normalizePath(directory);
    const expandedPaths = useFilesViewTabsStore((state) => state.byRoot[treeRoot].expandedPaths);
    const [visible, setVisible] = React.useState(initiallyVisible);
    run.setVisible = setVisible;
    const { refreshRoot } = useFileTreeListing({ root: treeRoot, visible, showHidden: true, showGitignored: true, expandedPaths });
    React.useEffect(() => { run.refresh = refreshRoot; }, [refreshRoot]);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(<RuntimeAPIContext.Provider value={apis}><Tree /></RuntimeAPIContext.Provider>));
    await body(run);
  } finally {
    await act(async () => root.unmount());
    useFilesViewTabsStore.setState({ byRoot: {} });
    globalThis.fetch = originalFetch;
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
};

for (const [directory, folder] of [['/', '/etc'], ['C:/', 'C:/Users']] as const) test(`a tree at the filesystem root ${directory} loads its expanded folders and relists them on refresh`, async () => {
  const { getAncestorPaths } = await import('@/components/views/files/view/fileViewPaths');
  await withTree(directory, ({ store }) => store.getState().expandPaths(directory, getAncestorPaths(`${folder}/a.ts`, directory)), async (run) => {
    expect(run.listed.sort()).toEqual([directory, folder]);

    run.listed.length = 0;
    await act(async () => run.refresh());
    expect(run.listed).toEqual([directory, folder]);
  });
});

test('a chat tree scopes both the initial listing and expanded folders to the session', async () => {
  const leaf = '/profile/chats/2026-12-30/session-a';
  await withTree(leaf, ({ store }) => store.getState().expandPaths(leaf, [`${leaf}/docs`]), async (run) => {
    expect(run.listed.sort()).toEqual([leaf, `${leaf}/docs`]);
    expect(run.workspaces).toEqual([leaf, leaf]);
  });
});

test('folders left expanded under a collapsed parent are listed only once the parent opens', async () => {
  await withTree('/repo', ({ store }) => store.getState().expandPaths('/repo', ['/repo/a', '/repo/a/x', '/repo/b/y', '/repo/b/y/z']), async (run) => {
    expect(run.listed.sort()).toEqual(['/repo', '/repo/a', '/repo/a/x']);

    run.listed.length = 0;
    await act(async () => run.refresh());
    expect(run.listed).toEqual(['/repo', '/repo/a', '/repo/a/x']);

    run.listed.length = 0;
    await act(async () => { run.store.getState().toggleExpandedPath('/repo', '/repo/b'); });
    expect(run.listed).toEqual(['/repo/b', '/repo/b/y', '/repo/b/y/z']);

    await act(async () => { run.store.getState().toggleExpandedPath('/repo', '/repo/b'); });
    await act(async () => run.refresh());
    run.listed.length = 0;
    const { notifyFileTreeChanged } = await import('@/lib/fileTreeChanges');
    jest.useFakeTimers();
    try {
      notifyFileTreeChanged({ directory: '/repo', paths: ['/repo/b/y/new.ts'] });
      await act(async () => { jest.advanceTimersByTime(2000); });
    } finally {
      jest.useRealTimers();
    }
    await act(async () => {});
    expect(run.listed).toEqual([]);
  });
});

test('reopening the tree lists only what changed while it was closed, and re-lists what it shows after a long close', async () => {
  await withTree('/repo', ({ store }) => store.getState().expandPaths('/repo', ['/repo/a', '/repo/b']), async (run) => {
    const { notifyFileTreeChanged } = await import('@/lib/fileTreeChanges');
    const { RESUME_RELIST_AFTER_MS } = await import('./useFileTreeListing');
    let now = 1_000;
    // Before the stub: fake timers bring their own performance.now.
    jest.useFakeTimers();
    const originalNow = performance.now;
    performance.now = () => now;
    try {
      run.listed.length = 0;
      await act(async () => run.setVisible(false));
      notifyFileTreeChanged({ directory: '/repo', paths: ['/repo/a/new.ts'] });
      now += 1_000;
      await act(async () => run.setVisible(true));
      expect(run.listed).toEqual([]);
      await act(async () => { jest.advanceTimersByTime(2000); });
      expect(run.listed).toEqual(['/repo/a']);

      run.listed.length = 0;
      await act(async () => run.setVisible(false));
      now += RESUME_RELIST_AFTER_MS;
      await act(async () => run.setVisible(true));
      expect(run.listed.sort()).toEqual(['/repo', '/repo/a', '/repo/b']);
    } finally {
      performance.now = originalNow;
      jest.useRealTimers();
    }
  });
});

test('a tree mounted while hidden lists its root and folders when it shows', async () => {
  await withTree('/repo', ({ store }) => store.getState().expandPaths('/repo', ['/repo/a']), async (run) => {
    expect(run.listed).toEqual([]);
    await act(async () => run.setVisible(true));
    expect(run.listed.sort()).toEqual(['/repo', '/repo/a']);
  }, false);
});
