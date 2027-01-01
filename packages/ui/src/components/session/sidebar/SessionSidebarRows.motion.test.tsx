import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';
import type { ProjectSection } from './projects/sessionProjectRender';
import { SessionSidebarRows } from './SessionSidebarRows';
import { buildSessionSidebarRowModel } from './sessionSidebarRowModel';

const ROW = 32;
const VIEWPORT = 20 * ROW;

const model = (collapsedProjects: ReadonlySet<string>) => {
  const sections: ProjectSection[] = ['a', 'b'].map((id) => ({
    project: { id, normalizedPath: `/${id}` },
    groups: [{
      id: 'main', label: 'main', branch: null, description: null, isMain: true, worktree: null, directory: `/${id}`, folderScopeKey: `/${id}`,
      sessions: Array.from({ length: 100 }, (_, index) => ({
        // SAFETY: the row model and the stub row read only these session fields.
        session: { id: `${id}-${index}`, title: `${id}-${index}`, directory: `/${id}`, time: { created: 1, updated: 1 } } as Session,
        children: [],
        worktree: null,
      })),
    }],
  }));
  return buildSessionSidebarRowModel({
    mode: 'normal', sections, authoritativeSections: sections, chatGroup: null, workEntries: [], foldersMap: {},
    collapsedProjects: new Set(collapsedProjects), collapsedGroups: new Set(), collapsedFolders: new Set(), collapsedActivities: new Set(),
    expandedParents: new Set(), visibleCountByContainer: new Map([['a:main', 100], ['b:main', 100]]), pinnedSessionIds: new Set(), sessionOrderIndex: new Map(),
    groupStatusByKey: new Map(), folderAuthorityByOwner: new Map(), sessionOwnerById: new Map(),
    activeProjectId: 'a', singleProjectMode: false, singleProjectId: null, showOnlyMainWorkspace: false, hideDirectoryControls: false,
  });
};
const OPEN = model(new Set());
const CLOSED = model(new Set(['a']));
const noPins: ReadonlySet<number> = new Set();
const ignoreFirstVisible = () => undefined;

describe('SessionSidebarRows header motion', () => {
  let dom: Window;
  let root: Root;
  let scroller: HTMLElement;
  let running: Set<Element>;
  let mounts: number;
  let previous: (readonly [string, PropertyDescriptor | undefined])[];

  function Row({ label }: { label: string }) {
    React.useEffect(() => { mounts += 1; }, []);
    return <span>{label}</span>;
  }
  const render = (next: typeof OPEN) => act(async () => root.render(
    <SessionSidebarRows
      model={next}
      scrollElement={scroller}
      pinnedRowIndexes={noPins}
      renderRow={(row) => <Row label={row.key} />}
      onFirstVisibleIndexChange={ignoreFirstVisible}
    />,
  ));
  const toggle = async (from: typeof OPEN, to: typeof OPEN) => {
    await render(from);
    mounts = 0;
    await render(to);
    expect(running.size).toBeGreaterThan(0);
  };
  const scrollTo = (top: number) => act(async () => {
    scroller.scrollTop = top;
    scroller.dispatchEvent(new Event('scroll'));
  });
  // Every pixel of the viewport is drawn by exactly one row at its resting place.
  const expectSettledViewport = () => {
    expect(running.size).toBe(0);
    const starts = [...scroller.querySelectorAll<HTMLElement>('[data-sidebar-row-key]')]
      .map((element) => Number(element.dataset.sidebarVirtualStart))
      .filter((start) => start + ROW > scroller.scrollTop && start < scroller.scrollTop + VIEWPORT)
      .sort((left, right) => left - right);
    expect(starts[0]).toBeLessThanOrEqual(scroller.scrollTop);
    starts.slice(1).forEach((start, index) => expect(start).toBe(starts[index] + ROW));
    expect(starts[starts.length - 1] + ROW).toBeGreaterThanOrEqual(scroller.scrollTop + VIEWPORT);
  };

  beforeEach(() => {
    dom = new Window();
    running = new Set();
    mounts = 0;
    const globals = {
      window: dom,
      document: dom.document,
      HTMLElement: dom.HTMLElement,
      Event: dom.Event,
      getComputedStyle: dom.getComputedStyle.bind(dom),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    for (const [name, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    Object.defineProperties(dom.HTMLElement.prototype, {
      offsetHeight: { configurable: true, get(this: HTMLElement) { return this === scroller ? VIEWPORT : ROW; } },
      offsetWidth: { configurable: true, get: () => 300 },
      clientHeight: { configurable: true, get: () => VIEWPORT },
      // The motion stays mid-way until something cancels it.
      animate: {
        configurable: true,
        value(this: HTMLElement) {
          running.add(this);
          return { finished: new Promise(() => undefined), cancel: () => running.delete(this) };
        },
      },
    });
    scroller = document.createElement('div');
    document.body.append(scroller);
    root = createRoot(scroller);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  });

  test('a toggle on a still list prepares no rows past the viewport', async () => {
    await toggle(OPEN, CLOSED);
    expect(scroller.querySelectorAll('[data-sidebar-ghost]')).toHaveLength(VIEWPORT / ROW);
    // The viewport's rows, the ones leaving it, and the virtualizer's overscan.
    expect(mounts).toBeLessThanOrEqual(50);
    await toggle(CLOSED, OPEN);
    expect(mounts).toBeLessThanOrEqual(50);
  });

  test('a short scroll past the old edge while a long section closes leaves no blank strip', async () => {
    await toggle(OPEN, CLOSED);
    await scrollTo(2 * ROW);
    expectSettledViewport();
  });

  test('a full-viewport scroll during the motion leaves no overlapping rows', async () => {
    await toggle(OPEN, CLOSED);
    await scrollTo(VIEWPORT);
    expectSettledViewport();
    await scrollTo(0);
    await toggle(CLOSED, OPEN);
    await scrollTo(VIEWPORT);
    expectSettledViewport();
  });

  test('a scroll event that moves nothing keeps the motion', async () => {
    await toggle(OPEN, CLOSED);
    await scrollTo(0);
    expect(running.size).toBeGreaterThan(0);
  });

  const inWork = (ids: readonly string[]) => buildSessionSidebarRowModel({
    mode: 'normal', sections: [], authoritativeSections: [], chatGroup: null, foldersMap: {},
    workEntries: ids.map((id) => ({
      kind: 'session' as const,
      item: {
        // SAFETY: the row model and the stub row read only these session fields.
        node: { session: { id, title: id, directory: '/a', time: { created: 1, updated: 1 } } as Session, children: [], worktree: null },
        projectId: 'a', groupDirectory: '/a', secondaryMeta: null,
      },
    })),
    collapsedProjects: new Set(), collapsedGroups: new Set(), collapsedFolders: new Set(), collapsedActivities: new Set(),
    expandedParents: new Set(), visibleCountByContainer: new Map(), pinnedSessionIds: new Set(), sessionOrderIndex: new Map(),
    groupStatusByKey: new Map(), folderAuthorityByOwner: new Map(), sessionOwnerById: new Map(),
    activeProjectId: 'a', singleProjectMode: false, singleProjectId: null, showOnlyMainWorkspace: false, hideDirectoryControls: false,
  });
  // The section header stays over the top of the list, as in the sidebar.
  const renderUnderHeader = (next: typeof OPEN) => act(async () => {
    // The virtualizer clamps every scroll it makes to this height.
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 100 * ROW });
    root.render(
      <SessionSidebarRows
        model={next}
        scrollElement={scroller}
        pinnedRowIndexes={noPins}
        renderRow={(row) => <Row label={row.key} />}
        onFirstVisibleIndexChange={ignoreFirstVisible}
        getStickyHeaderHeight={() => ROW}
      />,
    );
  });
  const working = Array.from({ length: 40 }, (_, index) => `w-${index}`);

  test('a list at the very top stays there when a session jumps to the top of In work', async () => {
    await renderUnderHeader(inWork(working));
    await renderUnderHeader(inWork(['w-5', ...working.filter((id) => id !== 'w-5')]));
    expect(scroller.scrollTop).toBe(0);
  });

  test('a list at the very top stays there when a session arrives at the top of In work', async () => {
    await renderUnderHeader(inWork(working));
    await renderUnderHeader(inWork(['new', ...working]));
    expect(scroller.scrollTop).toBe(0);
  });

  test('a scrolled list keeps its rows when a session arrives above', async () => {
    await renderUnderHeader(inWork(working));
    await scrollTo(3 * ROW);
    await renderUnderHeader(inWork(['new', ...working]));
    expect(scroller.scrollTop).toBe(4 * ROW);
  });
});
