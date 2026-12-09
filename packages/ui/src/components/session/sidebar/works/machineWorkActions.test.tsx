import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nProvider } from '@/lib/i18n';
import { parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import type { Session } from '@/lib/opencode/model';
import { useGitStore } from '@/stores/useGitStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import type { WorktreeMetadata } from '@/types/worktree';
import { machineWorksOf } from '../list/machineProjects';
import { useSessionGrouping } from '../projects/useSessionGrouping';
import { buildSessionSidebarRowModel, type SessionSidebarRowModelArgs } from '../sessionSidebarRowModel';
import { createSessionOwnershipIndex } from '../sessions/sessionOwnership';
import type { SessionGroup } from '../types';
import { useWorktreeWork } from './useWorktreeWork';

const ISLAND = 'a1b2c3d4e5f6';
const PROJECT = { id: 'workspace', normalizedPath: '/workspace' };
const LOCAL_WORKTREE = '/workspace-trees/fix';
const MACHINE_ROOT = `/nodes/${ISLAND}/home/me/app`;
const REPORTED = `/nodes/${ISLAND}/home/me/.wt/reported`;
// Created a moment ago: the hub lists it, the machine's report does not describe it yet.
const FRESH = `/nodes/${ISLAND}/home/me/.wt/fresh`;

const session = (id: string, directory: string): Session => ({
  id, projectID: 'oc-app', title: id, directory,
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

const gitStatus = (branch: string) => ({
  isGitRepo: true, repoUnreadable: null, linesOwed: false,
  status: { current: branch, tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
  branches: null, log: null, identity: null, diffCache: new Map(), indexRevision: 0,
  lastRepoCheckAt: 0, lastStatusFetch: 0, lastStatusChange: 0, lastLogFetch: 0, lastBranchesFetch: 0, lastIdentityFetch: 0,
  logMaxCount: 25, askedRemoteOnlyBranches: [],
  isLoadingStatus: false, isLoadingLog: false, isLoadingBranches: false, isLoadingIdentity: false,
});

const originalGit = useGitStore.getState();
const originalProjects = useProjectsStore.getState();
const originalNodes = useNodesStore.getState();
const descriptors = new Map<string, PropertyDescriptor | undefined>();
let win: Window;
beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  const globals = { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
});
afterEach(async () => {
  useNodesStore.setState(originalNodes, true);
  useGitStore.setState(originalGit, true);
  useProjectsStore.setState(originalProjects, true);
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  descriptors.clear();
  await win.happyDOM.close();
});

const sidebarGroups = (): SessionGroup[] => {
  const records = [
    session('local-fix', LOCAL_WORKTREE),
    session('island-reported', REPORTED),
    session('island-fresh', FRESH),
  ];
  const marks = parseNodeMarks([{
    id: ISLAND, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null,
    projects: [{
      directory: MACHINE_ROOT, path: '/home/me/app', name: 'app', hubProjectDirectory: PROJECT.normalizedPath,
      worktrees: [REPORTED, FRESH], worktreeDetails: [{ directory: REPORTED, branch: 'reported' }],
    }],
  }]) ?? [];
  useNodesStore.getState().applyMarks(marks);
  const machineWorks = machineWorksOf(new Map(marks.map((mark) => [mark.id, mark])), new Set([PROJECT.normalizedPath]));
  const localWorktree: WorktreeMetadata = { path: LOCAL_WORKTREE, projectDirectory: PROJECT.normalizedPath, branch: 'fix', label: 'fix' };
  const ownership = createSessionOwnershipIndex(records, [PROJECT], new Map([[PROJECT.normalizedPath, [localWorktree]]]), false, [], [], [], undefined, machineWorks.ownership);
  let build: ReturnType<typeof useSessionGrouping>['buildGroupedSessions'] | undefined;
  const Harness = () => {
    build = useSessionGrouping({
      homeDirectory: null, worktreeMetadata: new Map(), pinnedSessionIds: new Set(), sessionOrderRanks: new Map(), gitBranches: new Map(),
      isVSCode: false, sessionOwners: ownership.bySessionId,
      machineWorksByProject: machineWorks.worksByProject, machineWorktrees: machineWorks.worktrees, machineListedWorktrees: machineWorks.listedWorktrees, machineNames: new Map([[ISLAND, 'island']]),
      sessionById: new Map(records.map((record) => [record.id, record])), childrenMap: new Map(), nestedSessionIds: new Set(),
    }).buildGroupedSessions;
    return null;
  };
  renderToStaticMarkup(<I18nProvider><Harness /></I18nProvider>);
  return build?.(ownership.sessionsByProject.get(PROJECT.id) ?? [], PROJECT.normalizedPath, [localWorktree], 'main', true) ?? [];
};

type WorkActions = { rename: boolean; pin: boolean; archive: boolean; deleteWorktree: boolean; markUnread: boolean; newChat: boolean };

// Rendered in a client root: a server render reads the stores' initial state.
const workActions = async (group: SessionGroup): Promise<WorkActions | null> => {
  let actions: WorkActions | null = null;
  const Harness = () => {
    const work = useWorktreeWork({ group, projectId: PROJECT.id, collapsed: true, onNavigate: () => undefined });
    actions = {
      rename: work.canRename, pin: work.canPin, archive: work.canArchive, deleteWorktree: work.canDeleteWorktree,
      markUnread: work.canMarkUnread, newChat: work.canNewChat,
    };
    return null;
  };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
  await act(async () => root.unmount());
  return actions;
};

test('a machine worktree row offers what its local twin offers, whether or not the machine has described it yet', async () => {
  useProjectsStore.setState({ projects: [{ id: PROJECT.id, path: PROJECT.normalizedPath }], activeProjectId: PROJECT.id });
  // The branch the machine's own Git reports for the fresh worktree.
  useGitStore.setState({ directories: new Map(originalGit.directories).set(FRESH, gitStatus('fresh')) });
  const groups = sidebarGroups();
  const sections = [{ project: PROJECT, groups }];
  const rows = buildSessionSidebarRowModel({
    mode: 'normal', sections, authoritativeSections: sections, chatGroup: null, foldersMap: {},
    machineNodes: new Map([[ISLAND, { reach: 'online' as const, serverId: null, name: 'island' }]]),
    collapsedProjects: new Set(), collapsedFolders: new Set(), collapsedActivities: new Set(), collapsedGroups: new Set(),
    expandedParents: new Set(), visibleCountByContainer: new Map(), pinnedSessionIds: new Set(),
    sessionOrderIndex: new Map(), groupStatusByKey: new Map(), folderAuthorityByOwner: new Map(), sessionOwnerById: new Map(),
    activeProjectId: PROJECT.id, singleProjectMode: false, singleProjectId: null, showOnlyMainWorkspace: false, hideDirectoryControls: false,
    projectsCaption: true,
  } satisfies SessionSidebarRowModelArgs).rows;
  // Every placement (the project's list, Pinned, In work, a folder) draws its work row from these same groups.
  const workRows = rows.flatMap((row) => (row.kind === 'group-header' && !row.group.isMain ? [row.group] : []));
  expect(workRows.map((group) => [group.directory, group.machine?.name ?? null])).toEqual([
    [LOCAL_WORKTREE, null], [REPORTED, 'island'], [FRESH, 'island'],
  ]);
  const twin = await workActions(workRows[0]!);
  expect(twin).toMatchObject({ rename: true, pin: true, deleteWorktree: true, markUnread: true });
  for (const machineGroup of workRows.slice(1)) {
    expect({ directory: machineGroup.directory, ...await workActions(machineGroup) }).toEqual({ directory: machineGroup.directory, ...twin });
  }
});
