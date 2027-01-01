import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { clearWorktreeBootstrapState, setWorktreeBootstrapState } from '@/lib/worktrees/worktreeBootstrap';
import { clearWorktreeRemoval, markWorktreeRemoving } from '@/lib/worktrees/worktreeRemovalState';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useSessionDraftsStore } from '@/stores/useSessionDraftsStore';
import { useSessionFoldersStore } from '@/stores/useSessionFoldersStore';
import { ChildStoreManager } from '@/sync/child-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncRuntimeContext, type SyncSystem } from '@/sync/sync-runtime-context';
import type { Session } from '@/lib/opencode/model';
import { installHookTestDom } from '../test-utils/testDom';
import type { SessionGroup } from '../types';
import type { ProjectSection } from '../projects/sessionProjectRender';
import { buildSidebarWorkIndex } from '../works/sidebarWorks';
import { useVisibleWorktreeSections } from './useVisibleWorktreeSections';

const MACHINE = '/nodes/f0f00f5875a1/srv/app-wt';
const session: Session = {
  id: 's1', projectID: 'p', cost: 0, title: 's1', directory: '/repo-wt/busy',
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
};
const group = (directory: string, extra: Partial<SessionGroup> = {}): SessionGroup => ({
  id: `worktree:${directory}`, label: directory, branch: null, description: null, isMain: false, directory, folderScopeKey: directory, sessions: [],
  worktree: { path: directory, projectDirectory: '/repo', branch: 'b', label: directory }, ...extra,
});
const root = group('/repo', { id: 'root', isMain: true, worktree: null });
const empty = group('/repo-wt/empty');
const busy = group('/repo-wt/busy', { sessions: [{ session, children: [], worktree: null }] });
const sectionOf = (groups: SessionGroup[], id = 'p'): ProjectSection => ({ project: { id, normalizedPath: '/repo' }, groups });
const sections = [sectionOf([root, empty, busy])];
const NO_SCOPES: ReadonlyMap<string, ReadonlySet<string>> = new Map();

let dom: ReturnType<typeof installHookTestDom>;
let reactRoot: Root;
let manager: ChildStoreManager;
let result: ProjectSection[] = [];
const initial = { ui: useSessionUIStore.getState(), drafts: useSessionDraftsStore.getState(), folders: useSessionFoldersStore.getState() };

const Harness = ({ input, scopes }: { input: ProjectSection[]; scopes: typeof NO_SCOPES }) => {
  result = useVisibleWorktreeSections(input, scopes);
  return null;
};
const render = (input = sections, scopes = NO_SCOPES) => act(async () => reactRoot.render(
  // SAFETY: the hook reads only the child stores of the sync runtime.
  <SyncRuntimeContext.Provider value={{ childStores: manager } as SyncSystem}><Harness input={input} scopes={scopes} /></SyncRuntimeContext.Provider>,
));
const shown = () => result.flatMap(({ groups }) => groups.map(({ directory }) => directory));
const loadSessions = () => act(async () => useGlobalSessionsStore.getState().applySnapshot([], []));
const ALL = ['/repo', '/repo-wt/empty', '/repo-wt/busy'];
const WITHOUT_EMPTY = ['/repo', '/repo-wt/busy'];

beforeEach(async () => {
  dom = installHookTestDom();
  reactRoot = createRoot(dom.container);
  manager = new ChildStoreManager();
  useGlobalSessionsStore.getState().resetForRuntimeSwitch();
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, newSessionDraft: { ...initial.ui.newSessionDraft, open: false } });
  useSessionDisplayStore.setState({ showEmptyWorktrees: false });
});

afterEach(async () => {
  await act(async () => reactRoot.unmount());
  manager.disposeAll();
  dom.restore();
  useSessionDisplayStore.setState({ showEmptyWorktrees: true });
  useSessionUIStore.setState(initial.ui);
  useSessionDraftsStore.setState(initial.drafts);
  useSessionFoldersStore.setState(initial.folders);
  useNodesStore.getState().resetForRuntimeSwitch();
  useGlobalSessionsStore.getState().resetForRuntimeSwitch();
});

test('by default the sections pass through untouched', async () => {
  useSessionDisplayStore.setState({ showEmptyWorktrees: useSessionDisplayStore.getInitialState().showEmptyWorktrees });
  await render();
  await loadSessions();
  expect(result).toBe(sections);
});

test('off, a worktree without sessions leaves the sections and the work index, and comes back when switched on', async () => {
  await render();
  await loadSessions();
  expect(shown()).toEqual(WITHOUT_EMPTY);
  expect(buildSidebarWorkIndex(result, false).groupWorks.map((ref) => ref.group.directory)).toEqual(['/repo-wt/busy']);
  await act(async () => useSessionDisplayStore.setState({ showEmptyWorktrees: true }));
  expect(result).toBe(sections);
});

test('nothing is hidden before the session list is known, nor after it failed to load', async () => {
  await render();
  expect(shown()).toEqual(ALL);
  await act(async () => useGlobalSessionsStore.setState({ status: 'loading' }));
  expect(shown()).toEqual(ALL);
  await act(async () => useGlobalSessionsStore.setState({ status: 'error' }));
  expect(shown()).toEqual(ALL);
  await loadSessions();
  expect(shown()).toEqual(WITHOUT_EMPTY);
  // A routine poll must not flash the rows back.
  await act(async () => useGlobalSessionsStore.setState({ status: 'loading' }));
  expect(shown()).toEqual(WITHOUT_EMPTY);
});

test("a worktree whose own list failed to load stays", async () => {
  manager.configure({ onBootstrap: () => { throw new Error('list failed'); } });
  await render();
  await loadSessions();
  await act(async () => manager.requestBootstrap({ directory: '/repo-wt/empty', priority: 'selected', reason: 'current-directory' }));
  expect(shown()).toEqual(ALL);
});

test('a worktree whose sessions are listed elsewhere, such as a run lane, is not empty', async () => {
  await render(sections, new Map([['/repo-wt/empty', new Set(['lane'])]]));
  await loadSessions();
  expect(shown()).toEqual(ALL);
});

test('the main checkout, a pinned worktree and a space stay', async () => {
  const worktree = empty.worktree!;
  const kept = [
    root,
    group('/repo-wt/pinned', { worktree: { ...worktree, pinnedAt: 1 } }),
    group('/repo-wt/pin-list', { worktree: { ...worktree, pinList: 'l1' } }),
    group('/repo-wt/pending', { worktree: { ...worktree, worktreeStatus: 'pending' } }),
    // SAFETY: only the presence of the space matters here.
    group('/spaces/one', { worktree: null, space: { id: 'one' } as SessionGroup['space'] }),
  ];
  const input = [sectionOf(kept)];
  await render(input);
  await loadSessions();
  expect(result).toBe(input);
});

test('a worktree with an unsent draft stays until the draft is gone', async () => {
  await render();
  await loadSessions();
  await act(async () => useSessionDraftsStore.setState({ runtimeKey: getRuntimeKey(), drafts: [{
    id: 'd', directory: '/repo-wt/empty/packages', projectId: 'p', text: 'hi', mentions: [], attachments: [], createdAt: 1, updatedAt: 1,
  }] }));
  expect(shown()).toEqual(ALL);
  await act(async () => useSessionDraftsStore.setState({ drafts: [] }));
  expect(shown()).toEqual(WITHOUT_EMPTY);
});

test('the worktree that is open stays, by its session or by a new chat', async () => {
  await render();
  await loadSessions();
  await act(async () => useSessionUIStore.setState({ currentSessionId: 'archived', currentSessionDirectory: '/repo-wt/empty' }));
  expect(shown()).toEqual(ALL);
  await act(async () => useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null }));
  expect(shown()).toEqual(WITHOUT_EMPTY);
  await act(async () => useSessionUIStore.setState({ newSessionDraft: { ...initial.ui.newSessionDraft, open: true, directoryOverride: '/repo-wt/empty' } }));
  expect(shown()).toEqual(ALL);
});

test('a worktree being set up, failed in setup or being removed stays', async () => {
  await render();
  await loadSessions();
  try {
    for (const status of ['pending', 'failed'] as const) {
      await act(async () => setWorktreeBootstrapState('/repo-wt/empty', { status, error: null, updatedAt: 1 }));
      expect(shown()).toEqual(ALL);
    }
    await act(async () => setWorktreeBootstrapState('/repo-wt/empty', { status: 'ready', error: null, updatedAt: 2 }));
    expect(shown()).toEqual(WITHOUT_EMPTY);
    await act(async () => { markWorktreeRemoving('/repo-wt/empty'); });
    expect(shown()).toEqual(ALL);
  } finally {
    await act(async () => { clearWorktreeRemoval('/repo-wt/empty'); clearWorktreeBootstrapState('/repo-wt/empty'); });
  }
});

test("a worktree whose folder holds another server's session stays", async () => {
  await render();
  await loadSessions();
  const ref = { id: 'r', title: 'r', machineName: 'm', serverId: null, pin: null };
  await act(async () => useSessionFoldersStore.setState({ remoteSessions: new Map([['/repo-wt/empty', new Map([['r', ref]])]]) }));
  expect(shown()).toEqual(ALL);
});

test("a machine's worktree goes only while the machine's list is complete", async () => {
  const input = [sectionOf([root, group(MACHINE, { id: `node:${MACHINE}`, machine: { nodeId: 'f0f00f5875a1', name: 'm', directory: MACHINE } })])];
  const mark = (state: string, clipped?: boolean) => act(async () => useNodesStore.getState().applyMarks(
    parseNodeMarks([{ id: 'f0f00f5875a1', reach: 'online', state, clipped }]) ?? [],
  ));
  await render(input);
  await loadSessions();
  expect(shown()).toEqual(['/repo', MACHINE]);
  for (const state of ['unknown', 'partial', 'stale']) {
    await mark(state);
    expect(shown()).toEqual(['/repo', MACHINE]);
  }
  await mark('complete', true);
  expect(shown()).toEqual(['/repo', MACHINE]);
  await mark('complete');
  expect(shown()).toEqual(['/repo']);
  await act(async () => useNodesStore.getState().noteStream('f0f00f5875a1', 'disconnected'));
  expect(shown()).toEqual(['/repo', MACHINE]);
});

test('a change in one project keeps the section of the other', async () => {
  const other = sectionOf([root, group('/other-wt/empty')], 'q');
  await render([sections[0], other]);
  await loadSessions();
  const before = result[1];
  expect(before?.groups).toEqual([root]);
  await render([sectionOf([root, empty]), other]);
  expect(result[1]).toBe(before);
});
