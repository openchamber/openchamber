import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { plugin } from 'bun';
import { Window } from 'happy-dom';
import type { GitStatus } from '@/lib/api/types';
import type { WorkingChangesGroup } from './workingChangeGroups';
import { workingEntryKey, workingSectionId } from './workingEntry';

// Bun does not implement Vite's worker URL imports.
plugin({ name: 'working-rows-worker-url', setup(build) {
  build.onLoad({ filter: /\?worker&url$/ }, () => ({
    contents: `export default ${JSON.stringify(import.meta.resolve('@pierre/diffs/worker/worker.js'))};`,
    loader: 'js',
  }));
} });

const DIRECTORY = '/repo-working-rows';
const FILES: GitStatus['files'] = [
  { path: 'src/first.ts', index: ' ', working_dir: 'M' },
  { path: 'src/second.ts', index: ' ', working_dir: 'M' },
  ...Array.from({ length: 30 }, (_, index) => ({ path: `src/far-${index}.ts`, index: ' ', working_dir: 'M' })),
];
const statsOf = (first: number): GitStatus['diffStats'] => ({
  staged: {},
  working: { 'src/first.ts': { insertions: first, deletions: 1 }, 'src/second.ts': { insertions: 2, deletions: 2 } },
});

test('narrow rows show fresh line counts and call the latest handlers after the body re-renders', async () => {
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

  const observed = new Map<Element, (isIntersecting: boolean) => void>();
  Object.defineProperty(globalThis, 'IntersectionObserver', { configurable: true, writable: true, value: class {
    constructor(private readonly report: (changes: object[]) => void) {}
    observe(target: Element) {
      observed.set(target, (isIntersecting) => this.report([{ target, isIntersecting, rootBounds: { height: 600 } }]));
    }
    unobserve(target: Element) { observed.delete(target); }
    disconnect() { observed.clear(); }
  } });

  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  const { I18nProvider } = await import('@/lib/i18n');
  const { OpenCode } = await import('@opencode/client');
  const { SyncProvider } = await import('@/sync/sync-context');
  const sdk = OpenCode.make({ baseUrl: 'http://working-rows.test', fetch: () => new Promise<Response>(() => undefined) });
  const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
  const { createWebAPIs } = await import('../../../../browser/src/api/index');
  const { terminateWorkerPoolsForTests } = await import('@/contexts/DiffWorkerProvider');
  const { UnifiedWorkingChangesBody } = await import('./UnifiedWorkingChangesBody');

  const staged: string[] = [];
  const expanded: string[] = [];
  const selected: string[] = [];
  const groupWith = (label: string, diffStats: GitStatus['diffStats'], entries = FILES): WorkingChangesGroup => ({
    id: workingSectionId(DIRECTORY, 'unstaged'), repository: DIRECTORY, section: 'unstaged', diffStats,
    title: 'Changes', entries, statsScope: 'working', actionSymbol: '+',
    actionAllLabel: 'Stage all', getActionLabel: (path) => `Stage ${path}`,
    onActionFile: (path) => staged.push(`${label}:${path}`), onActionAll: () => {}, onViewDiff: () => {}, onRevertFile: () => {},
  });
  const noop = () => {};
  const apis = createWebAPIs();
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const render = (group: WorkingChangesGroup, label: string, unreviewedOnly = false) => act(async () => {
    root.render(<SyncProvider sdk={sdk} directory={DIRECTORY}><I18nProvider><RuntimeAPIContext.Provider value={apis}>
      <UnifiedWorkingChangesBody
        scopeDirectory={DIRECTORY} projectRoot={DIRECTORY} visible isWide={false} groups={[group]} unreviewedOnly={unreviewedOnly}
        repositories={null} activeRepository={DIRECTORY} diffStatsOf={() => group.diffStats}
        hasPendingIndexMutation={false}
        onRevertAll={noop} onRevertDirectory={noop} getLayoutForFile={() => 'inline'}
        diffWrapLines={false} diffHideWhitespace={false} contentRevisionOf={() => 0}
        focusRequest={null} onFocusRequestExpired={noop} onWantRepository={noop} expandedKeys={new Set()}
        onToggleExpandedKey={(key, next) => { if (next) expanded.push(`${label}:${key}`); }}
        selectedEntry={null} onSelectEntry={(entry) => selected.push(`${label}:${entry.path}`)} onRevealEntry={noop}
        openingEditor={null} onOpenInEditor={noop} commitSlot={null} emptySlot={null}
      />
    </RuntimeAPIContext.Provider></I18nProvider></SyncProvider>);
  });
  const row = (path: string) => container.querySelector<HTMLElement>(`[data-review-file-path="${path}"]`);

  try {
    await render(groupWith('old', statsOf(5)), 'old');
    expect(row('src/first.ts')?.textContent).toContain('+5');

    // A status refresh: new group and stats objects, one count changed.
    await render(groupWith('new', statsOf(9)), 'new');
    expect(row('src/first.ts')?.textContent).toContain('+9');
    expect(row('src/second.ts')?.textContent).toContain('+2');

    await act(async () => row('src/second.ts')?.querySelector<HTMLButtonElement>('button[aria-label="Stage src/second.ts"]')?.click());
    expect(staged).toEqual(['new:src/second.ts']);

    await act(async () => row('src/first.ts')?.querySelector<HTMLElement>('[role="button"][aria-expanded]')?.click());
    expect(expanded).toEqual([`new:${workingEntryKey({ repository: DIRECTORY, section: 'unstaged', path: 'src/first.ts' })}`]);
    expect(selected).toEqual(['new:src/first.ts']);

    const stageButton = (path: string) => row(path)?.querySelector<HTMLElement>(`button[aria-label="Stage ${path}"]`) ?? null;
    const pressSpaceThenRemove = async (path: string, left: GitStatus['files']) => {
      await act(async () => stageButton(path)?.focus());
      expect(document.activeElement).toBe(stageButton(path));
      await act(async () => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); });
      await render(groupWith('new', statsOf(9), left), 'new');
      expect(row(path)).toBeNull();
    };
    await pressSpaceThenRemove('src/first.ts', FILES.slice(1));
    expect(stageButton('src/second.ts')).not.toBeNull();
    expect(document.activeElement).toBe(stageButton('src/second.ts'));
    await render(groupWith('new', statsOf(9), FILES.slice(0, 2)), 'new');
    await pressSpaceThenRemove('src/second.ts', FILES.slice(0, 1));
    expect(document.activeElement).toBe(stageButton('src/first.ts'));
    await render(groupWith('new', statsOf(9)), 'new');

    const reviewButton = (path: string) => [...row(path)?.querySelectorAll<HTMLElement>('button[aria-pressed]') ?? []].at(-1) ?? null;
    const reviewWithSpace = async (path: string) => {
      await act(async () => row(path)?.querySelector<HTMLElement>('[role="button"][aria-expanded]')?.focus());
      await act(async () => reviewButton(path)?.focus());
      expect(document.activeElement).toBe(reviewButton(path));
      await act(async () => {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
        reviewButton(path)?.click();
      });
      expect(row(path)).toBeNull();
    };
    await act(async () => root.render(null));
    await render(groupWith('new', statsOf(9), FILES.slice(0, 2)), 'new', true);
    await reviewWithSpace('src/second.ts');
    expect(reviewButton('src/first.ts')).not.toBeNull();
    expect(document.activeElement).toBe(reviewButton('src/first.ts'));

    const many = [...FILES, ...Array.from({ length: 200 }, (_, index) => ({ path: `src/more-${index}.ts`, index: ' ', working_dir: 'M' }))];
    await render(groupWith('new', statsOf(9), many), 'new');
    await act(async () => stageButton('src/first.ts')?.focus());
    await act(async () => { for (const [node, report] of [...observed]) if (node.isConnected) report(false); });
    expect(container.querySelectorAll('[data-row-gap]').length).toBeGreaterThan(0);
    await pressSpaceThenRemove('src/first.ts', many.slice(1));
    expect(stageButton('src/second.ts')).not.toBeNull();
    expect(document.activeElement).toBe(stageButton('src/second.ts'));
    await act(async () => root.render(null));
    await render(groupWith('new', statsOf(9)), 'new');

    const far = [...container.querySelectorAll<HTMLElement>('[role="button"][aria-expanded]')].find((node) => node.textContent === 'src/far-29.ts');
    expect(row('src/far-29.ts')).toBeNull();
    // On a real Tab press the browser lets React commit between the capture and bubble listeners of one focus event.
    container.firstElementChild?.addEventListener('focusin', () => flushSync(noop), { capture: true, once: true });
    await act(async () => far?.focus());
    expect(far?.isConnected).toBe(false);
    expect(document.activeElement).toBe(row('src/far-29.ts')?.querySelector('[role="button"][aria-expanded]') ?? null);
    expect(document.activeElement).not.toBe(document.body);
  } finally {
    await act(async () => root.unmount());
    await terminateWorkerPoolsForTests();
    globalThis.fetch = originalFetch;
    await dom.happyDOM.abort();
    for (const [name, value] of originals) {
      if (value) Object.defineProperty(globalThis, name, value);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}, 30_000);
