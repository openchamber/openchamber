import { afterAll, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';
import { ensureChatsRootDirectory } from '@/lib/chatDirectories';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { hideSessionsUntilSettled } from '@/sync/session-optimistic-edits';

import {
  buildSwitcherNode,
  collectSwitcherChildren,
  findSwitcherItemAncestorIds,
  selectSwitcherParents,
  useSwitcherItems,
  type SwitcherItem,
} from './useSwitcherItems';
import { listedChildren } from '../listedChildren';
import { selectBlockingBadgeSessionScopes } from '../sessions/sessionNodeItemUtils';

const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: browser, document: browser.document, navigator: browser.navigator,
  localStorage: browser.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true });
}
const request = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
  const url = String(input instanceof Request ? input.url : input);
  return Response.json(url.includes('/fs/home') ? { home: '/home', chatsRoot: '/home/chats' } : {});
});
const { createRoot } = await import('react-dom/client');

afterAll(async () => {
  request.mockRestore();
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const session = (id: string, options: { parentID?: string; archived?: boolean; projectId?: string } = {}): Session => ({
  id,
  parentID: options.parentID,
  time: options.archived ? { archived: Date.now() } : undefined,
  projectId: options.projectId ?? 'project-a',
} as unknown as Session);

const selectParents = (sessions: Session[], currentSessionId: string | null, scopeProjectId: string | null = null): Session[] => (
  selectSwitcherParents(sessions, new Set(), new Map(), scopeProjectId, currentSessionId, (item) => (item as Session & { projectId: string }).projectId)
);

describe('session switcher initial selection', () => {
  test('finds all local ancestors for a current child session', () => {
    const items: SwitcherItem[] = [{
      node: { session: session('root'), worktree: null, children: [{ session: session('parent', { parentID: 'root' }), worktree: null, children: [{ session: session('child', { parentID: 'parent' }), worktree: null, children: [] }] }] },
      projectId: 'project-a', groupDirectory: null, secondaryMeta: null,
    }];

    expect(findSwitcherItemAncestorIds(items, 'child')).toEqual(['root', 'parent']);
    expect(findSwitcherItemAncestorIds(items, 'missing')).toBeNull();
  });

  test('replaces the final recent slot with the current root and excludes invalid current sessions', () => {
    const roots = Array.from({ length: 8 }, (_, index) => session(`root-${index}`));
    const child = session('child', { parentID: 'root-7' });

    expect(selectParents([...roots, child], 'child').map((item) => item.id)).toEqual([
      'root-0', 'root-1', 'root-2', 'root-3', 'root-4', 'root-5', 'root-7',
    ]);
    expect(selectParents([...roots, child], 'missing').map((item) => item.id)).toEqual(roots.slice(0, 7).map((item) => item.id));
    expect(selectParents([...roots, child], 'child', 'project-b').map((item) => item.id)).toEqual([]);
    expect(selectParents([...roots.slice(0, 7), session('archived', { archived: true })], 'archived').map((item) => item.id)).toEqual(roots.slice(0, 7).map((item) => item.id));
    expect(selectParents([...roots, session('archived-child', { archived: true, parentID: 'root-7' })], 'archived-child').map((item) => item.id)).toEqual(roots.slice(0, 7).map((item) => item.id));
  });
});

describe('session switcher items', () => {
  test('a managed chat inside a registered project carries no project id or label', async () => {
    const initialProjects = useProjectsStore.getState();
    const initialSessions = useGlobalSessionsStore.getState();
    const stored = (id: string, directory: string, updated: number): Session => ({
      id, directory, projectID: 'opencode', title: id,
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: updated, updated },
    });
    useProjectsStore.setState({ projects: [{ id: 'home', path: '/home', label: 'Home' }] });
    useGlobalSessionsStore.getState().applySnapshot([
      stored('chat', '/home/chats/2026-12-08/session-1', 2),
      stored('project', '/home/notes', 1),
    ], []);

    let items: SwitcherItem[] = [];
    const Probe = () => {
      items = useSwitcherItems(true, { ignorePins: true });
      return null;
    };
    const host = document.createElement('div');
    const root = createRoot(host);
    try {
      await act(async () => root.render(React.createElement(Probe)));
      await act(async () => ensureChatsRootDirectory());
      const byId = new Map(items.map((item) => [item.node.session.id, item]));
      expect(byId.get('chat')?.projectId).toBeNull();
      expect(byId.get('chat')?.secondaryMeta?.projectLabel ?? null).toBeNull();
      expect(byId.get('project')?.projectId).toBe('home');
      expect(byId.get('project')?.secondaryMeta?.projectLabel).toBe('Home');
    } finally {
      await act(async () => root.unmount());
      useProjectsStore.setState(initialProjects, true);
      useGlobalSessionsStore.setState(initialSessions, true);
    }
  });

  test('a session waiting on its delete cannot be opened until it is kept', async () => {
    const initialProjects = useProjectsStore.getState();
    const initialSessions = useGlobalSessionsStore.getState();
    const stored = (id: string, updated: number, parentID?: string): Session => ({
      id, parentID, directory: '/home/notes', projectID: 'opencode', title: id,
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: updated, updated },
    });
    useProjectsStore.setState({ projects: [{ id: 'home', path: '/home', label: 'Home' }] });
    useGlobalSessionsStore.getState().applySnapshot([stored('waiting', 3), stored('kept', 2), stored('child', 1, 'kept')], []);

    let items: SwitcherItem[] = [];
    const Probe = () => {
      items = useSwitcherItems(true, { ignorePins: true });
      return null;
    };
    const shown = () => items.map((item) => [item.node.session.id, ...item.node.children.map((entry) => entry.session.id)]);
    const root = createRoot(document.createElement('div'));
    let release = () => {};
    try {
      await act(async () => root.render(React.createElement(Probe)));
      expect(shown()).toEqual([['waiting'], ['kept', 'child']]);
      await act(async () => { release = hideSessionsUntilSettled(['waiting', 'child']); });
      expect(shown()).toEqual([['kept']]);
      await act(async () => release());
      expect(shown()).toEqual([['waiting'], ['kept', 'child']]);
    } finally {
      release();
      await act(async () => root.unmount());
      useProjectsStore.setState(initialProjects, true);
      useGlobalSessionsStore.setState(initialSessions, true);
    }
  });
});

describe('switcher trees', () => {
  const byId = (a: Session, b: Session) => a.id.localeCompare(b.id);
  // SAFETY: the fixture carries the fields the switcher tree reads: id, parent and the workflow-agent kind.
  const workflowAgent = (id: string, parentID: string): Session => ({
    ...session(id, { parentID }),
    metadata: { openchamber: { kind: 'workflow-agent' } },
  } as Session);

  test('a run blocked by a workflow agent keeps the child for its badge, with no row, no chevron and no expansion of its own', () => {
    const root = session('root');
    const children = collectSwitcherChildren([root, workflowAgent('agent', 'root'), session('child', { parentID: 'root' })], byId);
    const node = buildSwitcherNode(root, children, () => true);

    // The node keeps both children, so the waiting request of an agent the
    // switcher cannot open still counts for the row above it.
    expect(node.children.map((child) => child.session.id)).toEqual(['agent', 'child']);
    expect(listedChildren(node).map((child) => child.session.id)).toEqual(['child']);
    expect(selectBlockingBadgeSessionScopes(node, false, '/project-a')).toEqual([
      { directory: '/project-a', sessionIDs: ['root', 'agent', 'child'] },
    ]);
    const items: SwitcherItem[] = [{ node, projectId: null, groupDirectory: '/project-a', secondaryMeta: null }];
    expect(findSwitcherItemAncestorIds(items, 'child')).toEqual(['root']);
    expect(findSwitcherItemAncestorIds(items, 'agent')).toBeNull();
  });

  test('an agent-only run keeps no child row, so the row has no chevron', () => {
    const root = session('root');
    const node = buildSwitcherNode(root, collectSwitcherChildren([root, workflowAgent('agent', 'root')], byId), () => true);

    expect(node.children.map((child) => child.session.id)).toEqual(['agent']);
    expect(listedChildren(node)).toEqual([]);
  });

  test('leaves out archived children', () => {
    const root = session('root');
    const children = collectSwitcherChildren([root, session('archived', { parentID: 'root', archived: true })], byId);

    expect(buildSwitcherNode(root, children, () => true).children).toEqual([]);
  });

  test('a descendant in a folder outside the projects counts for the row above it and gets no row', () => {
    const root = session('root');
    const children = collectSwitcherChildren([
      root,
      { ...workflowAgent('agent', 'root'), directory: '/elsewhere' },
      { ...session('worker', { parentID: 'root' }), directory: '/elsewhere' },
      session('nested', { parentID: 'worker' }),
      session('child', { parentID: 'root' }),
    ], byId);
    const node = buildSwitcherNode(root, children, (item) => item.directory !== '/elsewhere');

    expect(listedChildren(node).map((child) => child.session.id)).toEqual(['child']);
    expect(selectBlockingBadgeSessionScopes(node, true, '/project-a')).toEqual([
      { directory: '/project-a', sessionIDs: ['root', 'nested'] },
      { directory: '/elsewhere', sessionIDs: ['agent', 'worker'] },
    ]);
  });
});
