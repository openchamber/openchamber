import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

test('a newly selected file opens its collapsed group and folders in the tree', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 1280, height: 800 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const host = document.createElement('div');
  document.body.appendChild(host);
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(host);
  try {
    const { ChangesPanel } = await import('./ChangesPanel');
    const { I18nProvider } = await import('@/lib/i18n');
    const noop = () => {};
    const group = (id: string, paths: string[]) => ({
      id, title: id, entries: paths.map((path) => ({ path, index: ' ', working_dir: 'M' })), statsScope: 'working' as const,
      actionSymbol: '+' as const, actionAllLabel: 'all', getActionLabel: () => 'one',
      onActionFile: noop, onActionAll: noop, onViewDiff: noop, onRevertFile: noop,
    });
    const groups = [group('staged', ['src/lib/a.ts', 'src/lib/b.ts']), group('working', ['docs/c.md'])];
    const Panel = ({ selectedKey }: { selectedKey: string | null }) => (
      <I18nProvider><ChangesPanel
        groups={groups}
        diffStats={undefined}
        revertingPaths={new Set()}
        selectedKey={selectedKey}
        alwaysTree
      /></I18nProvider>
    );
    const visible = (name: string) => (host.textContent ?? '').includes(name);

    await act(async () => root.render(<Panel selectedKey="working:docs/c.md" />));
    expect(visible('a.ts')).toBe(true);

    const folder = host.querySelector<HTMLElement>('button[aria-expanded="true"][aria-label*="src/lib"]');
    if (!folder) throw new Error('the src/lib folder did not render expanded');
    await act(async () => folder.click());
    expect(visible('a.ts')).toBe(false);

    await act(async () => root.render(<Panel selectedKey="staged:src/lib/a.ts" />));
    expect(visible('a.ts')).toBe(true);
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  }
});

test('the same path in two repositories is two rows: selecting or reverting one leaves the other alone', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 1280, height: 800 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const host = document.createElement('div');
  document.body.appendChild(host);
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(host);
  try {
    const { ChangesPanel } = await import('./ChangesPanel');
    const { I18nProvider } = await import('@/lib/i18n');
    const { workingEntryKey, workingSectionId } = await import('./workingEntry');
    const noop = () => {};
    const viewed: string[] = [];
    const section = (repository: string, reverting: string[]) => ({
      id: workingSectionId(repository, 'unstaged'), repository, title: repository,
      entries: ['src/index.ts', 'notes: draft.md'].map((path) => ({ path, index: ' ', working_dir: 'M' })),
      statsScope: 'working' as const, actionSymbol: '+' as const, actionAllLabel: 'all', getActionLabel: () => 'one',
      onActionFile: noop, onActionAll: noop, onRevertFile: noop,
      onViewDiff: (path: string) => { viewed.push(`${repository} ${path}`); },
      reverting: { paths: new Set(reverting), everything: false },
    });
    const Panel = ({ selectedKey }: { selectedKey: string | null }) => (
      <I18nProvider><ChangesPanel
        groups={[section('/work/api', ['src/index.ts']), section('/work/web', [])]}
        diffStats={undefined}
        revertingPaths={new Set()}
        selectedKey={selectedKey}
        alwaysTree
      /></I18nProvider>
    );
    const rows = (path: string) => [...host.querySelectorAll<HTMLElement>('button[title]')]
      .filter((node) => node.getAttribute('title') === path);
    const selectedRows = () => [...host.querySelectorAll<HTMLElement>('[aria-current="true"], [aria-selected="true"]')];
    const busyReverts = () => host.querySelectorAll('button[disabled] .animate-spin').length;

    await act(async () => root.render(<Panel selectedKey={workingEntryKey({ repository: '/work/web', section: 'unstaged', path: 'notes: draft.md' })} />));
    expect(selectedRows().length).toBe(1);
    expect(selectedRows()[0]?.textContent).toContain('notes: draft.md');
    expect(busyReverts()).toBe(1);

    await act(async () => root.render(<Panel selectedKey={workingEntryKey({ repository: '/work/api', section: 'unstaged', path: 'src/index.ts' })} />));
    expect(selectedRows().length).toBe(1);

    const indexRows = rows('src/index.ts');
    expect(indexRows.length).toBe(2);
    expect(indexRows.map((row) => row.getAttribute('aria-current'))).toEqual(['true', null]);
    await act(async () => indexRows[1]?.click());
    expect(viewed).toEqual(['/work/web src/index.ts']);
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  }
});

test('Revert all in the sidebar acts in the named repository only and is absent when that repository has no rows', async () => {
  const dom = new Window({ url: 'http://localhost' });
  dom.happyDOM.setWindowSize({ width: 1280, height: 800 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom), requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }

  const host = document.createElement('div');
  document.body.appendChild(host);
  const { createRoot } = await import('react-dom/client');
  const root = createRoot(host);
  try {
    const { ChangesPanel } = await import('./ChangesPanel');
    const { I18nProvider } = await import('@/lib/i18n');
    const { workingSectionId } = await import('./workingEntry');
    const noop = () => {};
    const reverted: string[][] = [];
    const section = (repository: string, paths: string[]) => ({
      id: workingSectionId(repository, 'unstaged'), repository, title: repository,
      entries: paths.map((path) => ({ path, index: ' ', working_dir: 'M' })),
      statsScope: 'working' as const, actionSymbol: '+' as const, actionAllLabel: 'all', getActionLabel: () => 'one',
      onActionFile: noop, onActionAll: noop, onRevertFile: noop, onViewDiff: noop,
    });
    const Panel = ({ revertIn }: { revertIn?: { directory: string; label: string } | null }) => (
      <I18nProvider><ChangesPanel
        groups={[section('/work/api', ['src/index.ts']), section('/work/web', ['src/index.ts', 'src/page.ts'])]}
        diffStats={undefined}
        revertingPaths={new Set()}
        onRevertAll={(paths) => { reverted.push(paths); }}
        revertIn={revertIn}
        alwaysTree
      /></I18nProvider>
    );
    const buttons = (text: string) => [...document.querySelectorAll<HTMLElement>('button')].filter((button) => button.textContent?.trim() === text);
    const offered = () => [...host.querySelectorAll<HTMLElement>('button')]
      .map((button) => button.textContent?.trim() ?? '').filter((text) => text.startsWith('Revert all'));

    await act(async () => root.render(<Panel />));
    expect(offered()).toEqual(['Revert all']);

    await act(async () => root.render(<Panel revertIn={{ directory: '/work/web', label: 'web' }} />));
    expect(offered()).toEqual(['Revert all in web']);
    await act(async () => buttons('Revert all in web')[0]?.click());
    expect(document.body.textContent).toContain('Revert 2 changed files in web? This cannot be undone.');
    await act(async () => buttons('Revert all')[0]?.click());
    expect(reverted).toEqual([['src/index.ts', 'src/page.ts']]);

    await act(async () => root.render(<Panel revertIn={{ directory: '/work/docs', label: 'docs' }} />));
    expect(offered()).toEqual([]);
    await act(async () => root.render(<Panel revertIn={null} />));
    expect(offered()).toEqual([]);
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  }
});
