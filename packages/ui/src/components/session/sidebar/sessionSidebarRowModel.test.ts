import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import type { SessionGroup, SessionNode } from './types';
import type { ProjectSection } from './projects/sessionProjectRender';
import { getWorkFolderOwnerKey } from './sessions/sessionFolderIdentity';
import type { SessionSidebarBlock } from './sessionSidebarBlocks';
import { EMPTY_SIDEBAR_SECTION_FILTER, type SidebarWorkFacts } from '@/lib/sidebarSections';
import { createProjectIdFromPath } from '@/lib/projectId';
import type { MachineSidebar } from './list/machineProjects';
import { buildSidebarBlocks, resolveComputersMembership, resolveSidebarComputer } from './sections/sidebarComputers';
import { buildSessionSidebarRowModel, resolveSessionSidebarStickyHeader, runExpansionKey, type SessionSidebarActivityItem, type SessionSidebarGroupStatus, type SessionSidebarRowModelArgs, type SessionSidebarTimelineEntry, type SessionSidebarWorkEntry } from './sessionSidebarRowModel';
import { getSessionNodesActivityState } from './sessions/collapsedActivityState';
import { deriveSessionRowBulkSelectAll } from './sessions/sessionRowOrder';
import { buildMultiRunIndex } from '@/lib/multirun/runs';
import { withMultiRunMembership } from '@/lib/multirun/identity';
import { getPinnedSessionKey } from '@/lib/sessionPins';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { ensureChatsRootDirectory } from '@/lib/chatDirectories';
import { opencodeClient } from '@/lib/opencode/client';
import { buildSidebarWorkIndex, buildWorktreeArchiveAnchors } from './works/sidebarWorks';
import { buildTimelineEntries } from './list/timelineEntries';
import { getSessionLifecycleOrderValue, orderSessionsByLifecycleScopes, resetSessionOrdering } from '@/sync/session-ordering';
import { selectFinishedWorks } from './works/workActions';
import { collectTimelineFolderNodes, projectDefaultPins, projectPinnedSessionRows, retainsSectionWorktree } from './list/sessionRowProjection';

const timelineItem = (id: string, overrides: Partial<SessionSidebarActivityItem> = {}): SessionSidebarActivityItem => ({
  node: { session: session(id), children: [], worktree: null },
  projectId: 'project-a',
  groupDirectory: '/repo',
  secondaryMeta: { projectLabel: 'repo', branchLabel: 'main' },
  ...overrides,
});

const sessionWorks = (items: SessionSidebarActivityItem[]): SessionSidebarWorkEntry[] => items.map((item) => ({ kind: 'session', item }));
const undatedTimeline = (entries: SessionSidebarWorkEntry[]): SessionSidebarTimelineEntry[] => entries.map((entry) => ({ ...entry, activity: { kind: 'lead' } }));

const pinnedIds = (...ids: string[]): Set<string> => new Set(
  ids.flatMap((id) => {
    const key = getPinnedSessionKey(getRuntimeKey(), '/repo', id);
    return key ? [key] : [];
  }),
);

// SAFETY: the row model only reads the supplied session identity, title, directory, parent, and lifecycle fields.
const session = (id: string, parentID?: string): Session => ({
  id,
  title: id,
  directory: '/repo',
  parentID,
  time: { created: 1, updated: 1 },
} as Session);

const node = (id: string, children: SessionNode[] = []): SessionNode => ({ session: session(id), children, worktree: null });

const group = (sessions: SessionNode[], overrides: Partial<SessionGroup> = {}): SessionGroup => ({
  id: 'main',
  label: 'main',
  branch: null,
  description: null,
  isMain: true,
  worktree: null,
  directory: '/repo',
  folderScopeKey: '/repo',
  sessions,
  ...overrides,
});

const project = (groups: SessionGroup[]): ProjectSection => ({
  project: { id: 'project-a', normalizedPath: '/repo' },
  groups,
});

const args = (sections: ProjectSection[]): SessionSidebarRowModelArgs => ({
  mode: 'normal',
  sections,
  authoritativeSections: sections,
  chatGroup: null,
  foldersMap: {},
  collapsedProjects: new Set(),
  collapsedGroups: new Set(),
  collapsedFolders: new Set(),
  collapsedActivities: new Set(),
  expandedParents: new Set(),
  visibleCountByContainer: new Map(),
  pinnedSessionIds: new Set(),
  sessionOrderIndex: new Map(),
  groupStatusByKey: new Map(),
  folderAuthorityByOwner: new Map([['project-a', { scopeKeys: ['/repo'], complete: true }]]),
  sessionOwnerById: new Map(),
  activeProjectId: 'project-a',
  singleProjectMode: false,
  singleProjectId: null,
  showOnlyMainWorkspace: false,
  hideDirectoryControls: false,
});

describe('buildSessionSidebarRowModel', () => {
  test('the workstreams section shows its workstreams, lists sessions before projects and repeats sessions in their projects', () => {
    const input = args([project([group([node('a')])])]);
    input.blocks = [
      { kind: 'pinned' },
      { kind: 'workstreams', workstreams: [{ id: 'w1', name: 'Release', entries: sessionWorks([timelineItem('a')]) }] },
      { kind: 'projects' },
    ];
    const rows = buildSessionSidebarRowModel(input).rows;
    const headerIndex = rows.findIndex((row) => row.kind === 'activity-header' && row.activityKey === 'workstreams');
    const workstreamIndex = rows.findIndex((row) => row.kind === 'caption' && row.caption === 'workstream:w1');
    const sessions = rows.flatMap((row, index) => (row.kind === 'session' ? [{ index, id: row.node.session.id, repeat: row.repeat === true }] : []));
    expect(headerIndex).toBeGreaterThanOrEqual(0);
    expect(workstreamIndex).toBe(headerIndex + 1);
    expect(rows[workstreamIndex]).toMatchObject({ label: 'Release', nested: true });
    expect(sessions).toEqual([{ index: workstreamIndex + 1, id: 'a', repeat: false }, { index: rows.length - 1, id: 'a', repeat: true }]);
  });

  test('the workstreams section remains visible with an empty create row and keeps empty workstreams', () => {
    const input = args([project([group([node('a')])])]);
    input.blocks = [
      { kind: 'workstreams', workstreams: [] },
      { kind: 'projects' },
    ];
    const emptyRows = buildSessionSidebarRowModel(input).rows;
    expect(emptyRows[0]).toMatchObject({ kind: 'activity-header', activityKey: 'workstreams' });
    expect(emptyRows[1]).toMatchObject({ kind: 'empty', emptyKind: 'workstreams' });

    input.blocks = [
      { kind: 'workstreams', workstreams: [{ id: 'w1', name: 'Release', entries: [] }] },
      { kind: 'projects' },
    ];
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.map((row) => row.kind === 'caption' ? row.label : row.kind)).toEqual(['activity-header', 'Release', 'project-header', 'session']);
  });

  test('archived workstreams move under the archived caption and can be restored from the menu', () => {
    const input = args([project([group([node('a')])])]);
    input.blocks = [
      {
        kind: 'workstreams',
        workstreams: [
          { id: 'w1', name: 'Active', entries: [] },
          { id: 'w2', name: 'Old', archivedAt: 10, entries: [] },
        ],
      },
      { kind: 'projects' },
    ];
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.map((row) => row.kind === 'caption' ? row.caption : row.kind)).toEqual(['activity-header', 'workstream:w1', 'workstreams-archived', 'workstream:w2', 'project-header', 'session']);

    input.collapsedActivities = new Set(['workstreams-archived']);
    const collapsed = buildSessionSidebarRowModel(input).rows;
    expect(collapsed.map((row) => row.kind === 'caption' ? row.caption : row.kind)).toEqual(['activity-header', 'workstream:w1', 'workstreams-archived', 'project-header', 'session']);
    expect(collapsed[2]).toMatchObject({ collapsed: true });

    input.blocks = [{ kind: 'workstreams', workstreams: [{ id: 'w2', name: 'Old', archivedAt: 10, entries: [] }] }];
    input.collapsedActivities = new Set();
    const onlyArchived = buildSessionSidebarRowModel(input).rows;
    expect(onlyArchived.map((row) => row.kind === 'empty' ? row.emptyKind : row.kind === 'caption' ? row.caption : row.kind)).toEqual(['activity-header', 'workstreams', 'workstreams-archived', 'workstream:w2']);
  });

  test('Sessions keeps space and machine worktree rows grouped, including machine pins', () => {
    const space = group([node('space-root')], {
      id: 'space:one', isMain: false, directory: '/spaces/one',
      space: { id: 'one', name: 'one', state: 'complete', projectDirectory: '/repo', directory: '/spaces/one' },
    });
    const directory = '/nodes/f0f00f5875a1/home/me/app-fix';
    const machine = group([node('machine-root')], {
      id: 'remote', isMain: false, directory,
      machine: { nodeId: 'f0f00f5875a1', name: 'island', directory },
      worktree: { path: directory, projectDirectory: '/repo', branch: 'fix', label: 'fix', pinnedAt: 1 },
    });
    const input = args([project([group([]), space, machine])]);
    input.sessionRows = true;
    const index = buildSidebarWorkIndex(input.sections, true);
    expect(index.bySessionId.get('space-root')?.kind).toBe('group');
    expect(index.bySessionId.get('machine-root')?.kind).toBe('group');
    const pins = index.groupWorks.filter((ref) => ref.group === machine);
    expect(projectPinnedSessionRows(true, [], pins, () => { throw new Error('Unexpected machine projection'); })).toEqual(pins);
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.flatMap((row) => row.kind === 'group-header' ? [row.group.id] : []).sort()).toEqual(['remote', 'space:one']);
    expect(rows.flatMap((row) => row.kind === 'session' && row.ownsWork ? [row.node.session.id] : [])).toEqual(['machine-root']);
  });

  test('Sessions retains a custom worktree pin when all its sessions belong to other pin lists', () => {
    const item = node('review');
    item.session.metadata = { openchamber: { pinned: { at: 1, list: 'reviews' } } };
    const wt = group([item], {
      id: 'wt', isMain: false, directory: '/wt',
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic', pinnedAt: 10, pinList: 'waiting' },
    });
    const ref = { kind: 'group' as const, key: 'project-a:wt', projectId: 'project-a', group: wt };
    expect(retainsSectionWorktree(true, ref)).toBe(true);
    expect(retainsSectionWorktree(true, { ...ref, group: { ...wt, sessions: [node('inherits')] } })).toBe(false);
    const input = args([project([wt])]);
    input.sessionRows = true;
    input.blocks = [{
      kind: 'custom', id: 'waiting', name: 'Waiting', hideWhenEmpty: true, preview: false,
      entries: [{ kind: 'group', groupKey: ref.key, projectId: ref.projectId, group: wt }],
    }];
    const model = buildSessionSidebarRowModel(input);
    expect(model.rows.some((row) => row.kind === 'group-header' && row.groupKey === ref.key)).toBe(true);
  });

  test('timeline discovery includes worktree-local folder sessions in Sessions mode', () => {
    const item = node('issue-session');
    const wt = group([item, node('outside')], {
      id: 'wt', isMain: false, directory: '/wt',
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic' },
    });
    const sections = [project([group([]), wt])];
    const members = new Map([[item.session.id, { folderId: 'local', projectId: sections[0].project.id }]]);
    expect(collectTimelineFolderNodes(sections, members, true)).toEqual([item]);
    expect(collectTimelineFolderNodes(sections, members, false)).toEqual([]);
  });

  test('Sessions retains a default worktree pin when its conversation belongs to a custom pin list', () => {
    const item = node('review');
    item.session.metadata = { openchamber: { pinned: { at: 1, list: 'reviews' } } };
    const wt = group([item], {
      id: 'wt', isMain: false, directory: '/wt',
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic', pinnedAt: 10 },
    });
    const ref = { kind: 'group' as const, key: 'project-a:wt', projectId: 'project-a', group: wt };
    expect(projectPinnedSessionRows(true, [], [ref], () => {
      throw new Error('Custom pin must not be projected into the default list');
    })).toEqual([ref]);
    const input = args([project([wt])]);
    input.sessionRows = true;
    input.pinnedWorktrees = [{ kind: 'group', groupKey: ref.key, projectId: ref.projectId, group: wt }];
    input.movedSessionIds = new Set(['review']);
    const model = buildSessionSidebarRowModel(input);
    expect(model.rows.some((row) => row.kind === 'group-header' && row.groupKey === ref.key)).toBe(true);
  });

  test('project and zone session rows inherit the worktree pin for their work action', () => {
    const item = node('review');
    const wt = group([item], {
      id: 'wt', isMain: false, directory: '/wt',
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic', pinnedAt: 10 },
    });
    const input = args([project([wt])]);
    input.sessionRows = true;
    input.workEntries = sessionWorks([timelineItem('review', { node: item, groupDirectory: '/wt' })]);
    const rows = buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'session');
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => [row.ownsWork, row.worktreePin])).toEqual([[true, { directory: '/wt', list: 'pinned' }], [true, { directory: '/wt', list: 'pinned' }]]);
  });

  for (const list of ['pinned', 'release']) {
    test(`ungrouped conversations of a worktree pinned to the ${list} list carry its pin, with no pin of their own`, () => {
      const pinList = list === 'pinned' ? undefined : list;
      const roots = [node('first'), node('second')];
      const wt = group(roots, {
        id: 'wt', isMain: false, directory: '/wt',
        worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic', pinnedAt: 10, pinList },
      });
      const input = args([project([group([]), wt])]);
      input.sessionRows = true;
      const index = buildSidebarWorkIndex(input.sections, true);
      const refs = projectDefaultPins(true, [], index.groupWorks, () => false, (record) => index.bySessionId.get(record.id) ?? { kind: 'session', key: 'missing', projectId: null, rootSessionId: record.id });
      expect(refs.map((ref) => ref.key)).toEqual(list === 'pinned' ? ['session:first', 'session:second'] : []);
      const entries = sessionWorks(roots.map((root) => timelineItem(root.session.id, { node: root })));
      if (list === 'pinned') input.pinnedItems = roots.map((root) => timelineItem(root.session.id, { node: root }));
      else input.blocks = [{ kind: 'custom', id: 'release', name: 'Release', hideWhenEmpty: true, preview: false, entries }];
      const rows = buildSessionSidebarRowModel(input).rows;
      expect(rows.some((row) => row.kind === 'group-header')).toBe(false);
      const sessions = rows.filter((row) => row.kind === 'session');
      expect(sessions.length).toBeGreaterThan(0);
      expect(sessions.every((row) => row.worktreePin?.directory === '/wt' && row.worktreePin.list === list)).toBe(true);
    });
  }

  test('ungrouped worktree conversations join the project list by recency, under one limit', () => {
    const wt = (id: string, sessions: SessionNode[]) => group(sessions, {
      id, branch: id, isMain: false, directory: `/${id}`, folderScopeKey: `/${id}`,
      worktree: { path: `/${id}`, projectDirectory: '/repo', branch: id, label: id },
    });
    const input = args([project([
      group([node('main-old'), node('main-new')]),
      wt('alpha', [node('alpha-new'), node('alpha-old'), node('alpha-filed')]),
      wt('beta', [node('beta-mid')]),
    ])]);
    input.sessionRows = true;
    input.detailedZoneRows = true;
    input.foldersMap = { '/alpha': [{ id: 'f', name: 'Reviews', createdAt: 1, sessionIds: ['alpha-filed'] }] };
    input.sessionOrderIndex = new Map(['alpha-new', 'main-new', 'beta-mid', 'main-old', 'alpha-old'].map((id, rank) => [id, rank]));
    const listed = () => buildSessionSidebarRowModel(input).rows.flatMap((row) => (
      row.kind === 'session' ? [row.node.session.id] : row.kind === 'show-control' ? ['more'] : row.kind === 'folder-header' ? [row.folder.name] : []
    ));
    expect(listed()).toEqual(['Reviews', 'alpha-filed', 'alpha-new', 'main-new', 'beta-mid', 'main-old', 'alpha-old']);
    const branches = new Map(buildSessionSidebarRowModel(input).rows.flatMap((row) => (
      row.kind === 'session' ? [[row.node.session.id, row.secondaryMeta?.branchLabel ?? null] as const] : []
    )));
    expect([branches.get('alpha-new'), branches.get('beta-mid'), branches.get('main-new')]).toEqual(['alpha', 'beta', null]);
    input.sessionBatchSize = 3;
    expect(listed()).toEqual(['Reviews', 'alpha-filed', 'alpha-new', 'main-new', 'beta-mid', 'more']);
  });

  test('session display finishes a whole work consistently in expanded, collapsed and time views', () => {
    const work = group([node('first'), node('second')], {
      id: 'worktree:/wt', label: 'wt', branch: 'feature/wt', isMain: false, directory: '/wt',
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'feature/wt', label: 'wt' },
    });
    for (const node of work.sessions) {
      node.session = { ...node.session, metadata: { openchamber: { work: { state: 'open' } } } };
    }
    for (const layout of ['expanded', 'collapsed', 'time'] as const) {
      const input = args([project([group([]), work])]);
      input.sessionRows = true;
      input.workEntries = sessionWorks(work.sessions.map((node) => timelineItem(node.session.id, { node })));
      input.movedSessionIds = new Set(['first', 'second']);
      if (layout === 'collapsed') input.collapsedProjects = new Set(['project-a']);
      if (layout === 'time') input.timeEntries = [];
      const model = buildSessionSidebarRowModel(input);
      expect(selectFinishedWorks(model.selectionWorks, new Set(['first', 'second'])).map((entry) => entry.group.id)).toEqual(['worktree:/wt']);
      expect(selectFinishedWorks(model.selectionWorks, new Set(['first']))).toEqual([]);
    }
  });
  test('Sessions keeps worktree-local folders in the timeline without duplicate sessions', () => {
    const wt = group([node('filed')], {
      id: 'wt', isMain: false, directory: '/wt', folderScopeKey: '/wt',
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic' },
    });
    const input = args([project([group([]), wt])]);
    input.sessionRows = true;
    input.timeEntries = sessionWorks([timelineItem('filed', { groupDirectory: '/wt' })]).map((entry) => ({ ...entry, activity: { kind: 'active', at: 1 } }));
    input.foldersMap = { '/wt': [{ id: 'f', name: 'Local folder', createdAt: 1, sessionIds: ['filed'] }] };
    const model = buildSessionSidebarRowModel(input);
    expect(model.rows.filter((row) => row.kind === 'folder-header').map((row) => row.folder.id)).toEqual(['f']);
    expect(model.rows.filter((row) => row.kind === 'session').map((row) => row.node.session.id)).toEqual(['filed']);
    input.collapsedFolders = new Set(['f']);
    expect(buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'session')).toHaveLength(0);
  });
  test('Sessions shows conversations even when their worktree was collapsed and gives them conversation actions', () => {
    const worker = { ...node('worker'), session: session('worker', 'owner') };
    const wt = group([node('owner', [worker]), node('other')], {
      id: 'wt', label: 'topic', branch: 'topic', isMain: false,
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic' }, directory: '/wt',
    });
    const input = args([project([wt])]);
    input.collapsedGroups = new Set(['project-a:wt']);
    input.sessionRows = true;
    const model = buildSessionSidebarRowModel(input);
    expect(model.rows.filter((row) => row.kind === 'group-header')).toHaveLength(0);
    const sessions = model.rows.filter((row) => row.kind === 'session');
    expect(sessions.map((row) => row.node.session.id).sort()).toEqual(['other', 'owner']);
    expect(sessions.every((row) => row.ownsWork)).toBe(true);
    input.expandedParents = new Set(['project:active:owner']);
    const expanded = buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'session');
    expect(expanded.filter((row) => row.node.session.id !== 'other').map((row) => [row.node.session.id, row.depth, row.ownsWork])).toEqual([
      ['owner', 0, true], ['worker', 1, false],
    ]);
    input.showSubagentSessions = false;
    expect(buildSessionSidebarRowModel(input).rows.some((row) => row.kind === 'session' && row.node.session.id === 'worker')).toBe(false);
    input.sessionRows = false;
    expect(buildSessionSidebarRowModel(input).rows.some((row) => row.kind === 'group-header')).toBe(true);
  });
  test('Sessions projects an empty worktree folder only through its group entry', () => {
    const wt = group([], {
      id: 'wt', isMain: false, directory: '/wt', folderScopeKey: '/wt',
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'topic', label: 'topic' },
    });
    const input = args([project([group([]), wt])]);
    input.sessionRows = true;
    input.timeEntries = [{ kind: 'group', groupKey: 'project-a:wt', projectId: 'project-a', group: wt, activity: { kind: 'unstarted' } }];
    input.foldersMap = { '/wt': [{ id: 'f', name: 'Local folder', createdAt: 1, sessionIds: [] }] };
    const model = buildSessionSidebarRowModel(input);
    expect(model.rows.filter((row) => row.kind === 'folder-header')).toHaveLength(1);
    expect(new Set(model.rows.map((row) => row.key)).size).toBe(model.rows.length);
  });
  test("folding a machine's heading folds everything listed under it and keeps its running sessions in sight", () => {
    const remote: ProjectSection = { project: { id: 'remote', normalizedPath: '/nodes/a1b2c3d4e5f6/srv/app' }, groups: [group([node('there')])] };
    const input = args([project([group([node('here')])]), remote]);
    input.blocks = [
      { kind: 'computer', nodeId: null, name: 'desk' },
      { kind: 'projects', excludedProjectIds: new Set(['remote']) },
      { kind: 'computer', nodeId: 'a1b2c3d4e5f6', name: 'island' },
      { kind: 'project-group', id: 'island/projects', name: 'Projects', projectIds: ['remote'], hideWhenEmpty: true, preview: false },
    ];
    const sessions = () => buildSessionSidebarRowModel(input).rows.flatMap((row) => (row.kind === 'session' ? [[row.node.session.id, row.underMachine === true]] : []));
    expect(sessions()).toEqual([['here', false], ['there', true]]);

    input.collapsedActivities = new Set(['computer:a1b2c3d4e5f6']);
    expect(sessions()).toEqual([['here', false]]);
    const heading = buildSessionSidebarRowModel(input).rows.at(-1);
    expect(heading?.kind === 'caption' && heading.collapsedNodes?.map((entry) => entry.session.id)).toEqual(['there']);
  });

  test("a folded machine's heading counts its hidden pinned, work and custom sessions once", () => {
    const machineId = 'a1b2c3d4e5f6';
    const shared = node('shared');
    const remote: ProjectSection = { project: { id: 'remote', normalizedPath: `/nodes/${machineId}/srv/app` }, groups: [group([shared, node('project-only')])] };
    const input = args([project([group([node('here')])]), remote]);
    const entry = (item: SessionNode): SessionSidebarWorkEntry => ({
      kind: 'session',
      item: { node: item, projectId: remote.project.id, groupDirectory: remote.project.normalizedPath, secondaryMeta: null },
    });
    input.pinnedItems = [timelineItem('hub-pinned')];
    input.blocks = [
      { kind: 'computer', nodeId: null, name: 'desk' },
      { kind: 'pinned' },
      { kind: 'computer', nodeId: machineId, name: 'island' },
      { kind: 'pinned', machine: { id: `${machineId}/pinned`, nodeId: machineId, name: 'Pinned', entries: [entry(shared)] } },
      { kind: 'custom', id: `${machineId}/work`, name: 'In work', entries: [entry(node('work-running'))], hideWhenEmpty: true, preview: false },
      { kind: 'custom', id: `${machineId}/custom`, name: 'Custom', entries: [entry(shared), entry(node('custom-running'))], hideWhenEmpty: true, preview: false },
      { kind: 'project-group', id: `${machineId}/projects`, name: 'Projects', projectIds: ['remote'], hideWhenEmpty: true, preview: false },
    ];
    input.collapsedActivities = new Set([`computer:${machineId}`]);
    const model = buildSessionSidebarRowModel(input);
    const collapsedMachine = model.rows.find((row) => row.kind === 'caption' && row.computer?.nodeId === machineId);
    const ids = collapsedMachine?.kind === 'caption' ? collapsedMachine.collapsedNodes?.map((item) => item.session.id) : undefined;
    expect(ids).toEqual(['shared', 'project-only', 'work-running', 'custom-running']);
    expect(new Set(ids).size).toBe(ids?.length);
    expect(getSessionNodesActivityState(collapsedMachine?.kind === 'caption' ? [...(collapsedMachine.collapsedNodes ?? [])] : [], new Set(['work-running']), new Set())).toBe('active');
    expect(model.rows.some((row) => row.kind === 'session' && row.underMachine === true)).toBe(false);

    input.collapsedActivities = new Set(['computer:hub']);
    const hubHeading = buildSessionSidebarRowModel(input).rows.find((row) => row.kind === 'caption' && row.computer?.nodeId === null);
    expect(hubHeading?.kind === 'caption' && hubHeading.collapsedNodes?.map((entry) => entry.session.id)).toEqual(['here', 'hub-pinned']);
  });

  test('a folded machine heading key leaves the unsplit sidebar rows unchanged', () => {
    const input = args([project([group([node('here')])])]);
    input.pinnedItems = [timelineItem('pinned')];
    input.workEntries = sessionWorks([timelineItem('work')]);
    input.collapsedActivities = new Set(['computer:a1b2c3d4e5f6']);
    const model = buildSessionSidebarRowModel(input);
    expect(model.rows.some((row) => row.kind === 'caption' && row.computer)).toBe(false);
    expect(model.rows.flatMap((row) => (row.kind === 'session' ? [row.node.session.id] : []))).toEqual(['pinned', 'work', 'here']);
  });

  test('two machine headings and the hub heading keep pinned, work and custom activity apart through real block order', () => {
    const first = 'a1b2c3d4e5f6';
    const second = 'b2c3d4e5f6a1';
    const machineProject = (nodeId: string, path: string, groupNode: SessionNode): ProjectSection => ({
      project: { id: createProjectIdFromPath(`/nodes/${nodeId}${path}`), normalizedPath: `/nodes/${nodeId}${path}` },
      groups: [group([groupNode], { directory: `/nodes/${nodeId}${path}`, folderScopeKey: `/nodes/${nodeId}${path}` })],
    });
    const projectFirst = machineProject(first, '/srv/app', node('first-project'));
    const projectSecond = machineProject(second, '/srv/app', node('second-project'));
    const hubVisible = [
      { kind: 'pinned' as const, claims: false },
      { kind: 'work' as const, claims: false },
      {
        kind: 'custom' as const,
        section: { kind: 'custom' as const, id: 'hub-focus', name: 'Hub focus', grouping: 'time' as const, filter: { ...EMPTY_SIDEBAR_SECTION_FILTER }, claims: false, hideWhenEmpty: true },
        preview: false,
      },
      { kind: 'projects' as const },
    ];
    const machineSidebar = (nodeId: string, name: string, projectId: string): MachineSidebar => ({
      nodeId,
      name,
      hubName: 'desk',
      projectIds: new Set([projectId]),
      hiddenSections: [],
      sections: [
        { kind: 'builtin', id: 'pinned' },
        { kind: 'builtin', id: 'work' },
        { kind: 'custom', id: 'focus', name: 'Focus', grouping: 'time', filter: { ...EMPTY_SIDEBAR_SECTION_FILTER }, claims: false, hideWhenEmpty: true },
        { kind: 'builtin', id: 'projects' },
      ],
    });
    const computers = [
      resolveSidebarComputer(machineSidebar(first, 'island', projectFirst.project.id), { work: true, keepWorkInPlace: true, keepPinnedInPlace: true }),
      resolveSidebarComputer(machineSidebar(second, 'laptop', projectSecond.project.id), { work: true, keepWorkInPlace: true, keepPinnedInPlace: true }),
    ];
    const factsOf = (): SidebarWorkFacts => ({
      kind: 'session', inWorktree: false, projectId: null, folderId: null, pins: [], inWork: false, done: false, running: true, needsAnswer: false,
      unread: false, failed: false, looksDone: false, waitingOnYou: false, hasPr: false, hasIssue: false, hasTrackerItem: false, hasPlan: false, planKnown: false, hasGoal: false, lastActivityAt: 0, texts: [], lead: false, scheduled: false,
    });
    const membership = resolveComputersMembership({
      sections: hubVisible,
      computers,
      projectIds: new Set(['project-a', projectFirst.project.id, projectSecond.project.id]),
      candidates: { pinned: [], work: [], all: [] },
      isPinned: () => false,
      computerOf: () => null,
      factsOf,
      now: 0,
    });
    const entry = (id: string): SessionSidebarWorkEntry => ({ kind: 'session', item: timelineItem(id) });
    const entriesById = new Map<string, readonly SessionSidebarWorkEntry[]>([
      ['hub-focus', [entry('hub-custom')]],
      [`${first}/pinned`, [entry('first-pin')]],
      [`${first}/work`, [entry('first-work')]],
      [`${first}/focus`, [entry('first-custom')]],
      [`${second}/pinned`, [entry('second-pin')]],
      [`${second}/work`, [entry('second-work')]],
      [`${second}/focus`, [entry('second-custom')]],
    ]);
    const blocks = buildSidebarBlocks({
      sections: hubVisible,
      computers,
      membership, chatGroups: new Map(), entriesById,
      pages: [],
      focusPending: undefined,
      noProjects: false,
      names: { hub: 'desk', machine: 'unnamed', chats: 'Chats', pinned: 'Pinned', work: 'In work', projects: 'Projects' },
    });
    const input = args([project([group([node('hub-project')])]), projectFirst, projectSecond]);
    input.blocks = blocks;
    input.pinnedItems = [timelineItem('hub-pin')];
    input.workEntries = sessionWorks([timelineItem('hub-work')]);
    input.collapsedActivities = new Set(['computer:hub', `computer:${first}`, `computer:${second}`]);
    const headings = buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'caption' && row.computer);
    const collapsedIds = (nodeId: string | null) => {
      const row = headings.find((candidate) => candidate.kind === 'caption' && candidate.computer?.nodeId === nodeId);
      return row?.kind === 'caption' ? row.collapsedNodes?.map((item) => item.session.id) : undefined;
    };
    expect(collapsedIds(null)).toEqual(['hub-project', 'hub-pin', 'hub-work', 'hub-custom']);
    expect(collapsedIds(first)).toEqual(['first-project', 'first-pin', 'first-work', 'first-custom']);
    expect(collapsedIds(second)).toEqual(['second-project', 'second-pin', 'second-work', 'second-custom']);
  });

  test('a Chats-only sidebar exposes an archived bucket with restore semantics and distinct row keys', () => {
    const active = node('active-chat');
    const archived = node('archived-chat');
    archived.session.time.archived = 3;
    const input = args([]);
    input.chatGroup = group([active], { id: 'managed-chats', draftTarget: 'chat' });
    input.archivedChatGroup = group([archived], { id: 'managed-chats-archived', label: 'Archived', isMain: false, isArchivedBucket: true, folderScopes: [] });
    const model = buildSessionSidebarRowModel(input);
    expect(model.rows.filter((row) => row.kind === 'group-header').map((row) => row.group.isArchivedBucket)).toEqual([true]);
    const sessions = model.rows.filter((row) => row.kind === 'session');
    expect(sessions.map((row) => [row.node.session.id, row.archived])).toEqual([['active-chat', false], ['archived-chat', true]]);
    expect(new Set(model.rows.map((row) => row.key)).size).toBe(model.rows.length);
    expect(model.sessionById.get('archived-chat')).toBe(archived.session);
    input.archivedChatGroup = null;
    expect(buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'session').map((row) => row.node.session.id)).toEqual(['active-chat']);
  });

  test('keeps a cross-project child display-nested while folder actions use its own project', () => {
    const child = node('child');
    child.session.directory = '/project-b/worktree';
    const input = args([project([group([node('parent', [child])])])]);
    input.expandedParents = new Set(['project:active:parent']);
    input.sessionOwnerById = new Map([['child', {
      projectId: 'project-b',
      projectRoot: '/project-b',
      scopeDirectory: '/project-b/worktree',
      kind: 'worktree',
    }]]);

    const childRow = buildSessionSidebarRowModel(input).rows
      .find((row) => row.kind === 'session' && row.node.session.id === 'child');

    expect(childRow).toMatchObject({
      projectId: 'project-a',
      ownerProjectId: 'project-b',
      ownerKey: getWorkFolderOwnerKey('/project-b/worktree'),
      selectionScopeKey: 'project-b',
    });
  });

  test('gives an unresolved child no folder mutation owner from its display parent', () => {
    const child = node('unresolved-child');
    child.session.directory = '/outside-known-projects';
    const input = args([project([group([node('parent', [child])])])]);
    input.expandedParents = new Set(['project:active:parent']);
    input.sessionOwnerById = new Map([['parent', {
      projectId: 'project-a',
      projectRoot: '/repo',
      scopeDirectory: '/repo',
      kind: 'project',
    }]]);

    const model = buildSessionSidebarRowModel(input);
    const childRow = model.rows.find((row) => row.kind === 'session' && row.node.session.id === 'unresolved-child');

    expect(childRow).toMatchObject({ ownerProjectId: null, ownerKey: null, selectionScopeKey: null });
    expect(model.folderOwnerKeyBySessionId.has('unresolved-child')).toBe(false);
  });

  test('derives managed Chat folder ownership without a project owner record', () => {
    const chat = node('chat');
    chat.session.directory = '/home/.config/openchamber/chats/2026-10-26/session-chat';
    const input = args([]);
    input.chatGroup = group([chat], {
      id: 'managed-chats',
      directory: '/home/.config/openchamber/chats',
      folderScopeKey: '/home/.config/openchamber/chats',
    });

    const model = buildSessionSidebarRowModel(input);

    expect(model.folderOwnerKeyBySessionId.get('chat')).toBe('/home/.config/openchamber/chats');
  });

  test('a machine chat in Chats carries its machine mark', () => {
    const chat = node('machine-chat');
    chat.session.directory = '/nodes/abcdef012345/home/studio/.config/openchamber/chats/2026-10-26/session-chat';
    const input = args([]);
    input.chatGroup = group([chat], { id: 'managed-chats', draftTarget: 'chat' });
    input.machineNodes = new Map([['abcdef012345', { reach: 'online', serverId: 'server-studio', name: 'studio' }]]);
    const row = buildSessionSidebarRowModel(input).rows.find((entry) => entry.kind === 'session');
    expect(row).toMatchObject({ secondaryMeta: { branchLabel: null, machineName: 'studio', place: 'machine' } });
  });

  test('does not give an outside child the managed Chat parent owner', () => {
    const child = node('outside-child');
    child.session.directory = '/outside-known-projects';
    const parent = node('chat-parent', [child]);
    parent.session.directory = '/home/.config/openchamber/chats/2026-10-26/session-parent';
    const input = args([]);
    input.chatGroup = group([parent], {
      id: 'managed-chats',
      directory: '/home/.config/openchamber/chats',
      folderScopeKey: '/home/.config/openchamber/chats',
    });
    input.expandedParents = new Set(['tree-chat:active:chat-parent']);

    const model = buildSessionSidebarRowModel(input);
    const childRow = model.rows.find((row) => row.kind === 'session' && row.node.session.id === 'outside-child');

    expect(model.folderOwnerKeyBySessionId.get('chat-parent')).toBe('/home/.config/openchamber/chats');
    expect(model.folderOwnerKeyBySessionId.has('outside-child')).toBe(false);
    expect(childRow).toMatchObject({ ownerProjectId: null, ownerKey: null, selectionScopeKey: null });
  });

  test('a session in work is in the top block and stays in its project group', () => {
    const working = node('working');
    const other = node('other');
    const input = args([project([group([working, other])])]);
    input.workEntries = sessionWorks([timelineItem('working')]);

    const model = buildSessionSidebarRowModel(input);
    const sessionRows = model.rows.flatMap((row) => (row.kind === 'session' ? [`${row.renderContext}:${row.node.session.id}`] : []));

    expect(model.rows[0]).toMatchObject({ kind: 'activity-header', activityKey: 'work' });
    expect(sessionRows).toEqual(['mixed-compact:working', 'project:other', 'project:working']);
    expect(model.selectionEntries.filter((entry) => entry.id === 'working')).toHaveLength(2);
    expect(new Set(model.rows.map((row) => row.key)).size).toBe(model.rows.length);
  });

  test('detailed zone rows give the Tree view the two-line row', () => {
    const input = args([project([group([node('working')])])]);
    input.workEntries = sessionWorks([timelineItem('working')]);
    input.detailedZoneRows = true;

    const rows = buildSessionSidebarRowModel(input).rows;
    const zoneRow = rows.find((row) => row.kind === 'session');

    expect(zoneRow?.kind === 'session' && zoneRow.renderContext).toBe('timeline-mixed');
  });

  // A detailed estimate on a row drawn in one line left a gap under every
  // chat once Detailed rows turned on.
  test('detailed zone rows leave Chats one line', () => {
    const input = args([]);
    input.chatGroup = group([node('chat')], { id: 'managed-chats' });
    input.detailedZoneRows = true;

    const chat = buildSessionSidebarRowModel(input).rows.find((row) => row.kind === 'session');

    expect(chat?.kind === 'session' && { context: chat.renderContext, detailed: chat.detailed, estimate: chat.estimateSize })
      .toEqual({ context: 'tree-chat', detailed: false, estimate: 32 });
  });

  test('Pinned opens above In work and its sessions stay in their project', () => {
    const input = args([project([group([node('pinned'), node('working')])])]);
    input.pinnedItems = [timelineItem('pinned')];
    input.workEntries = sessionWorks([timelineItem('working')]);

    const rows = buildSessionSidebarRowModel(input).rows;
    const order = rows.flatMap((row) => (
      row.kind === 'activity-header' ? [row.activityKey]
        : row.kind === 'session' ? [`${row.renderContext}:${row.node.session.id}`]
          : []
    ));

    expect(order).toEqual(['pinned', 'mixed-compact:pinned', 'work', 'mixed-compact:working', 'project:pinned', 'project:working']);
  });

  test('a session listed again lower down is marked as a repeat; the first from the top is not', () => {
    const input = args([project([group([node('pinned'), node('working'), node('plain')])])]);
    input.pinnedItems = [timelineItem('pinned')];
    input.workEntries = sessionWorks([timelineItem('working')]);

    const marks = buildSessionSidebarRowModel(input).rows.flatMap((row) => (
      row.kind === 'session' ? [`${row.renderContext}:${row.node.session.id}:${row.repeat === true}`] : []
    ));

    expect(marks).toEqual([
      'mixed-compact:pinned:false',
      'mixed-compact:working:false',
      'project:pinned:true',
      'project:plain:false',
      'project:working:true',
    ]);
  });

  test('the blocks set the order: a section of the user\'s own lists its works under its name', () => {
    const input = args([project([group([node('waiting'), node('other')])])]);
    input.workEntries = sessionWorks([timelineItem('other')]);
    input.movedSessionIds = new Set(['waiting']);
    input.projectsCaption = true;
    input.blocks = [
      { kind: 'custom', id: 's1', name: 'Waiting on me', entries: sessionWorks([timelineItem('waiting')]), hideWhenEmpty: true, preview: false },
      { kind: 'work' },
      { kind: 'projects' },
    ];

    const rows = buildSessionSidebarRowModel(input).rows;
    const order = rows.flatMap((row) => (
      row.kind === 'activity-header' ? [`${row.activityKey}${row.label ? `=${row.label}` : ''}`]
        : row.kind === 'session' ? [`${row.renderContext}:${row.node.session.id}`]
          : row.kind === 'caption' ? [`caption:${row.caption}`]
            : []
    ));

    expect(order).toEqual(['section:s1=Waiting on me', 'mixed-compact:waiting', 'work', 'mixed-compact:other', 'caption:projects', 'project:other']);
  });

  describe('the reveal limit in zones', () => {
    const ids = (count: number, prefix: string): string[] => Array.from({ length: count }, (_, index) => `${prefix}-${index}`);
    const zoneRows = (input: SessionSidebarRowModelArgs) => {
      const rows = buildSessionSidebarRowModel(input).rows;
      return {
        sessions: rows.flatMap((row) => (row.kind === 'session' ? [row.node.session.id] : [])),
        controls: rows.filter((row) => row.kind === 'show-control'),
      };
    };

    test('a section of the user\'s own shows the first batch, then pages by the batch and folds back', () => {
      const input = args([]);
      input.blocks = [{ kind: 'custom', id: 's1', name: 'Recent', entries: sessionWorks(ids(12, 'r').map((id) => timelineItem(id))), hideWhenEmpty: true, preview: false }];

      const first = zoneRows(input);
      expect(first.sessions).toEqual(ids(7, 'r'));
      expect(first.controls).toHaveLength(1);
      expect(first.controls[0]).toMatchObject({ containerKey: 'activity:section:s1', more: true, fewer: false, currentCount: 7, increment: 7 });
      if (first.controls[0]?.kind !== 'show-control') throw new Error('no Show more');
      expect(first.controls[0].hiddenNodes.map((hidden) => hidden.session.id)).toEqual(ids(12, 'r').slice(7));

      input.visibleCountByContainer = new Map([['activity:section:s1', 14]]);
      const all = zoneRows(input);
      expect(all.sessions).toEqual(ids(12, 'r'));
      expect(all.controls[0]).toMatchObject({ more: false, fewer: true });
    });

    test('the user\'s number sets Pinned\'s batch, and a pinned worktree spends a slot', () => {
      const input = args([]);
      input.sessionBatchSize = 3;
      input.pinnedItems = ids(3, 'p').map((id) => timelineItem(id));
      input.pinnedWorktrees = [{ kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: group([node('in-wt')], { id: 'wt', isMain: false, directory: '/wt', worktree: null }) }];

      const { sessions, controls } = zoneRows(input);
      expect(sessions).toEqual(ids(3, 'p'));
      expect(controls[0]).toMatchObject({ containerKey: 'activity:pinned', more: true, increment: 3 });
      const model = buildSessionSidebarRowModel(input);
      expect(model.rows.some((row) => row.kind === 'group-header')).toBe(false);
      // Held back, the worktree's sessions still select with Ctrl/Cmd+A.
      expect(model.selectionEntries.some((entry) => entry.id === 'in-wt' && entry.scopeKey === 'activity:pinned' && entry.rowKey === null)).toBe(true);
    });

    test('a run spends one slot whatever its lane count', () => {
      const lanes = ids(3, 'lane').map((id) => timelineItem(id));
      const input = args([]);
      input.runIndex = buildMultiRunIndex(lanes.map((lane) => ({
        ...lane.node.session,
        metadata: withMultiRunMembership({}, {
          version: 1, sessionID: lane.node.session.id, group: { kind: 'id', id: '9f512893-6e63-4e49-a534-5de733ca103e' },
          groupSlug: 'fix-auth', role: 'run', providerID: 'anthropic', modelID: 'claude', title: 'Fix auth',
        }),
      })), () => '/repo');
      input.sessionBatchSize = 3;
      const rest = ids(4, 'r').map((id) => timelineItem(id));
      input.blocks = [{ kind: 'custom', id: 's1', name: 'Recent', entries: sessionWorks([...lanes, ...rest]), hideWhenEmpty: true, preview: false }];

      const rows = buildSessionSidebarRowModel(input).rows;
      expect(rows.filter((row) => row.kind === 'run')).toHaveLength(1);
      expect(rows.flatMap((row) => (row.kind === 'session' ? [row.node.session.id] : []))).toEqual(['r-0', 'r-1']);
      expect(rows.find((row) => row.kind === 'show-control')).toMatchObject({ currentCount: 3 });
    });

    test('In work lists every work it holds', () => {
      const input = args([]);
      input.workEntries = sessionWorks(ids(12, 'w').map((id) => timelineItem(id)));
      const { sessions, controls } = zoneRows(input);
      expect(sessions).toHaveLength(12);
      expect(controls).toHaveLength(0);
    });
  });

  test('an empty section of the user\'s own hides unless kept, and a kept one says it is empty', () => {
    const input = args([project([group([node('a')])])]);
    input.blocks = [{ kind: 'custom', id: 's1', name: 'Today', entries: [], hideWhenEmpty: true, preview: false }, { kind: 'projects' }];
    expect(buildSessionSidebarRowModel(input).rows.some((row) => row.kind === 'activity-header')).toBe(false);

    input.blocks = [{ kind: 'custom', id: 's1', name: 'Today', entries: [], hideWhenEmpty: false, preview: false }, { kind: 'projects' }];
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows[0]).toMatchObject({ kind: 'activity-header', activityKey: 'section:s1' });
    expect(rows[1]).toMatchObject({ kind: 'empty', emptyKind: 'section' });

    input.blocks = [{ kind: 'custom', id: 's1', name: 'Today', entries: [], hideWhenEmpty: false, preview: false, pending: 'loading' }, { kind: 'projects' }];
    expect(buildSessionSidebarRowModel(input).rows[1]).toMatchObject({ kind: 'empty', emptyKind: 'section-loading' });

    input.blocks = [{ kind: 'custom', id: 's1', name: 'Today', entries: [], hideWhenEmpty: false, preview: false, pending: 'failed' }, { kind: 'projects' }];
    expect(buildSessionSidebarRowModel(input).rows[1]).toMatchObject({ kind: 'empty', emptyKind: 'section-failed' });
  });

  test('an empty group of projects shows its caption only when kept', () => {
    const input = args([project([group([node('a')])])]);
    input.blocks = [{ kind: 'project-group', id: 'g1', name: 'Clients', projectIds: [], hideWhenEmpty: true, preview: false }];
    expect(buildSessionSidebarRowModel(input).rows.some((row) => row.kind === 'caption')).toBe(false);

    input.blocks = [{ kind: 'project-group', id: 'g1', name: 'Clients', projectIds: [], hideWhenEmpty: false, preview: false }];
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows[0]).toMatchObject({ kind: 'caption', caption: 'section:g1', label: 'Clients' });
    expect(rows[1]).toMatchObject({ kind: 'empty', emptyKind: 'section' });
  });

  test('a group of projects lists its projects under its caption, and Projects lists the rest', () => {
    const projectB: ProjectSection = { project: { id: 'project-b', normalizedPath: '/other' }, groups: [group([node('b')], { directory: '/other', folderScopeKey: '/other' })] };
    const input = args([project([group([node('a')])]), projectB]);
    input.projectsCaption = true;
    input.blocks = [
      { kind: 'project-group', id: 'g1', name: 'Clients', projectIds: ['project-b'], hideWhenEmpty: false, preview: false },
      { kind: 'projects', excludedProjectIds: new Set(['project-b']) },
    ];

    const order = buildSessionSidebarRowModel(input).rows.flatMap((row) => (
      row.kind === 'caption' ? [`caption:${row.label ?? row.caption}`]
        : row.kind === 'project-header' ? [`project:${row.section.project.id}`]
          : []
    ));

    expect(order).toEqual(['caption:Clients', 'project:project-b', 'caption:projects', 'project:project-a']);
  });

  test('keeps the Projects caption and its fold when every project is in a group, and only where the caption is drawn', () => {
    const projectB: ProjectSection = { project: { id: 'project-b', normalizedPath: '/other' }, groups: [group([node('b')], { directory: '/other', folderScopeKey: '/other' })] };
    const input = args([project([group([node('a')])]), projectB]);
    const blocks: SessionSidebarBlock[] = [
      { kind: 'project-group', id: 'g1', name: 'Clients', projectIds: ['project-a', 'project-b'], hideWhenEmpty: false, preview: false },
      { kind: 'projects', excludedProjectIds: new Set(['project-a', 'project-b']) },
    ];
    const listed = (overrides: Partial<typeof input>) => buildSessionSidebarRowModel({ ...input, blocks, projectsCaption: true, ...overrides }).rows.flatMap((row) => (
      row.kind === 'caption' ? [`caption:${row.caption}${row.collapsed ? ':folded' : ''}`]
        : row.kind === 'project-header' ? [`project:${row.section.project.id}`]
          : []
    ));
    const grouped = ['caption:section:g1', 'project:project-a', 'project:project-b'];

    expect(listed({})).toEqual([...grouped, 'caption:projects']);
    expect(listed({ blocks: [...blocks].reverse() })).toEqual(['caption:projects', ...grouped]);
    expect(listed({ collapsedActivities: new Set(['projects']) })).toEqual([...grouped, 'caption:projects:folded']);
    expect(listed({ projectsCaption: false })).toEqual(grouped);
    expect(listed({ sections: [], authoritativeSections: [], blocks: [{ kind: 'projects', excludedProjectIds: new Set() }] })).toEqual([]);
  });

  test('a session in work stays in its folder', () => {
    const input = args([project([group([node('in-folder'), node('top-level')])])]);
    input.foldersMap = { '/repo': [{ id: 'outer', name: 'Outer', createdAt: 1, sessionIds: ['in-folder'] }] };
    input.workEntries = sessionWorks([timelineItem('in-folder')]);

    const rows = buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'folder-header' || row.kind === 'session');

    expect(rows.map((row) => (row.kind === 'session' ? `${row.renderContext}:${row.node.session.id}` : row.displayName))).toEqual([
      'mixed-compact:in-folder', 'Outer', 'project:in-folder', 'project:top-level',
    ]);
  });

  test('rows carry guide lines for an open worktree and session', () => {
    const parent = node('parent', [node('child')]);
    const worktree = group([parent, node('last')], { id: 'wt', label: 'wt', isMain: false, directory: '/wt' });
    const input = args([project([group([node('root')]), worktree])]);
    input.expandedParents = new Set(['project:active:parent']);
    input.sessionOrderIndex = new Map([['root', 0], ['parent', 1], ['last', 2]]);
    const guidesOf = () => buildSessionSidebarRowModel(input).rows.flatMap((row) => (
      row.kind === 'session' ? [`${row.node.session.id}:${(row.treeGuides ?? []).map(({ level, end }) => `${level}${end ? '└' : '│'}`).join(' ')}`] : []
    ));

    expect(guidesOf()).toEqual(['root:', 'parent:1│', 'child:1│ 2└', 'last:1└']);
  });

  test('Show more inside an open session keeps the worktree guide line running', () => {
    const children = Array.from({ length: 16 }, (_, index) => node(`child-${index}`));
    const worktree = group([node('parent', children), node('next')], { id: 'wt', label: 'wt', isMain: false, directory: '/wt' });
    const input = args([project([group([node('root')]), worktree])]);
    input.expandedParents = new Set(['project:active:parent']);
    input.sessionOrderIndex = new Map([['root', 0], ['parent', 1], ['next', 2]]);
    const guideRows = buildSessionSidebarRowModel(input).rows.flatMap((row) => {
      const guides = (row.treeGuides ?? []).map(({ level, end }) => `${level}${end ? '└' : '│'}`).join(' ');
      if (row.kind === 'session') return [`${row.node.session.id}:${guides}`];
      if (row.kind === 'show-control') return [`show:${guides}`];
      return [];
    });

    expect(guideRows).toEqual([
      'root:', 'parent:1│',
      ...children.slice(0, 7).map((child) => `${child.session.id}:1│ 2│`),
      'show:1│ 2└', 'next:1└',
    ]);
  });

  test('a worktree status row receives the end of its frame instead of breaking it', () => {
    const worktree = group([node('parent'), node('next')], { id: 'wt', label: 'wt', isMain: false, directory: '/wt' });
    const input = args([project([group([node('root')]), worktree])]);
    input.sessionOrderIndex = new Map([['root', 0], ['parent', 1], ['next', 2]]);
    input.groupStatusByKey = new Map([['project-a:wt', { state: 'load-failed', directory: '/wt', canGrantAccess: false }]]);
    const guideRows = buildSessionSidebarRowModel(input).rows.flatMap((row) => {
      const guides = (row.treeGuides ?? []).map(({ level, end }) => `${level}${end ? '└' : '│'}`).join(' ');
      if (row.kind === 'session') return [`${row.node.session.id}:${guides}`];
      if (row.kind === 'status') return [`status:${guides}`];
      return [];
    });

    expect(guideRows).toEqual(['root:', 'parent:1│', 'next:1│', 'status:1└']);
  });

  test('an expanded session lists its subagents but not its workflow agents or what they started', () => {
    const agent: SessionNode = {
      session: { ...session('agent'), metadata: { openchamber: { kind: 'workflow-agent' } } },
      children: [node('agent-subagent')],
      worktree: null,
    };
    const parent = node('parent', [node('subagent'), agent]);
    const input = args([project([group([parent])])]);
    input.expandedParents = new Set(['project:active:parent', 'project:active:agent']);
    const rows = buildSessionSidebarRowModel(input).rows.flatMap((row) => (
      row.kind === 'session' ? [`${row.node.session.id}:${String(row.expanded)}`] : []
    ));
    expect(rows).toEqual(['parent:true', 'subagent:undefined']);

    const onlyAgents = args([project([group([node('lone', [agent])])])]);
    onlyAgents.expandedParents = new Set(['project:active:lone']);
    // No chevron for a row whose only children are workflow agents.
    expect(buildSessionSidebarRowModel(onlyAgents).rows.flatMap((row) => (
      row.kind === 'session' ? [`${row.node.session.id}:${String(row.expanded)}`] : []
    ))).toEqual(['lone:undefined']);
  });

  test('an expanded session reveals its children a batch at a time, before the rows after it', () => {
    const children = Array.from({ length: 16 }, (_, index) => node(`child-${index}`));
    const input = args([project([group([node('parent', children), node('next')])])]);
    input.expandedParents = new Set(['project:active:parent']);
    input.sessionOrderIndex = new Map([['parent', 0], ['next', 1]]);
    const containerKey = 'children:project:active:parent';
    const layout = () => buildSessionSidebarRowModel(input).rows.flatMap((row) => (
      row.kind === 'session' ? [row.node.session.id]
        : row.kind === 'show-control' && row.containerKey === containerKey ? [`show:${row.more ? 'more' : ''}${row.fewer ? 'fewer' : ''}:${row.depth}`]
          : []
    ));
    const batch = (from: number, to: number) => children.slice(from, to).map((child) => child.session.id);

    expect(layout()).toEqual(['parent', ...batch(0, 7), 'show:more:1', 'next']);
    input.visibleCountByContainer = new Map([[containerKey, 14]]);
    expect(layout()).toEqual(['parent', ...batch(0, 14), 'show:morefewer:1', 'next']);
    input.visibleCountByContainer = new Map([[containerKey, 21]]);
    expect(layout()).toEqual(['parent', ...batch(0, 16), 'show:fewer:1', 'next']);
    const control = buildSessionSidebarRowModel({ ...input, visibleCountByContainer: new Map() }).rows.find((row) => row.kind === 'show-control' && row.containerKey === containerKey);
    expect(control?.kind === 'show-control' ? control.hiddenNodes.map((hidden) => hidden.session.id) : null).toEqual(batch(7, 16));

    // The open child past the limit stays listed after the batch, before Show more, and leaves the hidden ones.
    input.visibleCountByContainer = new Map();
    input.openNestedSessionId = 'child-11';
    expect(layout()).toEqual(['parent', ...batch(0, 7), 'child-11', 'show:more:1', 'next']);
    const kept = buildSessionSidebarRowModel(input).rows.find((row) => row.kind === 'show-control' && row.containerKey === containerKey);
    expect(kept?.kind === 'show-control' ? [kept.currentCount, kept.hiddenNodes.some((hidden) => hidden.session.id === 'child-11')] : null).toEqual([7, false]);
    // A child holding the open session deeper down stays listed the same way.
    children[12]!.children = [node('grandchild')];
    input.openNestedSessionId = 'grandchild';
    expect(layout()).toEqual(['parent', ...batch(0, 7), 'child-12', 'show:more:1', 'next']);
  });

  test('in work sits under Chats and above the projects', () => {
    const working = node('working');
    const input = args([project([group([working, node('other')])])]);
    input.chatGroup = group([node('chat')], { id: 'chats', directory: '/chats', folderScopeKey: '/chats' });
    input.workEntries = sessionWorks([timelineItem('working')]);

    const headers = buildSessionSidebarRowModel(input).rows.flatMap((row) => (
      row.kind === 'activity-header' ? [row.activityKey] : row.kind === 'project-header' ? [row.section.project.id] : []
    ));

    expect(headers).toEqual(['chats', 'work', 'project-a']);
  });

  test('no block while nothing is in work', () => {
    const input = args([project([group([node('other')])])]);
    input.workEntries = sessionWorks([]);
    const headers = buildSessionSidebarRowModel(input).rows.flatMap((row) => (row.kind === 'activity-header' ? [row.activityKey] : []));
    expect(headers).not.toContain('work');
  });

  test('uses occurrence keys while retaining duplicate session IDs in logical order', () => {
    const repeated = node('same-session');
    const input = args([project([group([repeated])])]);
    input.workEntries = sessionWorks([{ node: repeated, projectId: 'project-a', groupDirectory: '/repo', secondaryMeta: null }]);

    const model = buildSessionSidebarRowModel(input);
    const entries = model.selectionEntries.filter((entry) => entry.id === 'same-session');

    expect(entries).toHaveLength(2);
    expect(entries[0]?.rowKey).not.toBe(entries[1]?.rowKey);
    expect(new Set(model.rows.map((row) => row.key)).size).toBe(model.rows.length);
  });

  test('enables folder drops only when the owner scope set is authoritative', () => {
    const main = group([node('session-a')]);
    const input = args([project([main])]);
    input.foldersMap = { '/repo': [{ id: 'folder-a', name: 'Folder', sessionIds: ['session-a'], createdAt: 1 }] };

    expect(buildSessionSidebarRowModel(input).folderDropTargets[0]?.enabled).toBe(true);

    input.folderAuthorityByOwner = new Map([['project-a', { scopeKeys: ['/repo'], complete: false }]]);
    expect(buildSessionSidebarRowModel(input).folderDropTargets[0]?.enabled).toBe(false);
  });

  test('keeps a 25,000-session group bounded until show-more is requested', () => {
    const sessions = Array.from({ length: 25_000 }, (_, index) => node(`session-${index}`));
    const model = buildSessionSidebarRowModel(args([project([group(sessions)])]));

    expect(model.rows.filter((row) => row.kind === 'session')).toHaveLength(7);
    expect(model.rows.some((row) => row.kind === 'show-control' && row.more)).toBe(true);
    const control = model.rows.find((row) => row.kind === 'show-control');
    if (control?.kind !== 'show-control') throw new Error('Missing reveal control');
    expect(control.hiddenNodes).toHaveLength(24_993);
    const visibleIds = new Set(model.rows.filter((row) => row.kind === 'session').map((row) => row.node.session.id));
    expect(control.hiddenNodes.some((hidden) => visibleIds.has(hidden.session.id))).toBe(false);
  });

  test('single-project flat mode reveals twenty at a time and resets without changing Chats', () => {
    const nodes = Array.from({ length: 45 }, (_, index) => node(`session-${index}`));
    const input = args([project([group(nodes)])]);
    input.singleProjectMode = true;
    input.singleProjectId = 'project-a';
    input.sessionBatchSize = 20;
    input.chatGroup = group(nodes, { id: 'managed-chats' });
    for (const count of [20, 40, 45]) {
      const model = buildSessionSidebarRowModel(input);
      expect(model.rows.filter((row) => row.kind === 'session' && row.projectId === 'project-a')).toHaveLength(count);
      expect(model.rows.filter((row) => row.kind === 'session' && row.projectId === null)).toHaveLength(3);
      const control = model.rows.find((row) => row.kind === 'show-control' && row.containerKey === 'project-a:main');
      if (!control || control.kind !== 'show-control') throw new Error('Missing reveal control');
      expect(control.increment).toBe(20);
      // Show less joins Show more once a second batch shows, and Show more leaves once nothing is hidden.
      expect({ more: control.more, fewer: control.fewer }).toEqual({ more: count < 45, fewer: count > 20 });
      if (control.more) input.visibleCountByContainer = new Map([[control.containerKey, control.currentCount + control.increment]]);
      else input.visibleCountByContainer = new Map();
    }
    expect(buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'session' && row.projectId === 'project-a')).toHaveLength(20);
  });

  test('Chats keep the tree slot', () => {
    const input = args([]);
    input.chatGroup = group(Array.from({ length: 5 }, (_, index) => node(`chat-${index}`)), { id: 'managed-chats' });
    input.detailedZoneRows = true;
    const rows = buildSessionSidebarRowModel(input).rows;

    expect([...new Set(rows.flatMap((row) => (row.kind === 'session' ? [row.renderContext] : [])))]).toEqual(['tree-chat']);
    expect(rows.find((row) => row.kind === 'show-control')).toMatchObject({ flat: false, detailed: false });
  });

  test('the reveal control takes the column of the rows it closes', () => {
    const nodes = Array.from({ length: 20 }, (_, index) => node(`session-${index}`));
    const input = args([project([group(nodes)])]);
    input.sessionBatchSize = 7;
    const control = () => {
      const row = buildSessionSidebarRowModel(input).rows.find((candidate) => candidate.kind === 'show-control');
      return row?.kind === 'show-control' ? row : null;
    };

    expect(control()).toMatchObject({ detailed: false });

    input.detailedZoneRows = true;
    expect(control()).toMatchObject({ detailed: true });
  });

  test('a detailed project failure takes the title column with or without retained sessions', () => {
    for (const retained of [false, true]) {
      const input = args([project([group(retained ? [node('retained')] : [])])]);
      input.detailedZoneRows = true;
      input.groupStatusByKey = new Map([['project-a:main', { state: 'load-failed', directory: '/repo', canGrantAccess: false }]]);
      const status = () => buildSessionSidebarRowModel(input).rows.find((row) => row.kind === 'status');

      expect(status()).toMatchObject({ groupKey: 'project-a:main', depth: 0, detailed: true, status: { state: 'load-failed' } });
      input.detailedZoneRows = false;
      expect(status()).toMatchObject({ detailed: false });
    }
  });

  test('each failed folder of a project gets its own status row, in the project and in the list by time', () => {
    const machine = '/nodes/f0f00f5875a1/srv/app';
    const failed = { state: 'load-failed' as const, directory: '/repo', canGrantAccess: false, others: [{ state: 'initialization-failed' as const, directory: machine, canGrantAccess: false }] };
    for (const retained of [false, true]) {
      const input = args([project([group(retained ? [node('retained')] : [])])]);
      input.groupStatusByKey = new Map([['project-a:main', failed]]);
      const statuses = (rows: ReturnType<typeof buildSessionSidebarRowModel>['rows']) => rows.flatMap((row) => (row.kind === 'status' ? [`${row.status.state}:${row.status.directory}`] : []));
      expect(statuses(buildSessionSidebarRowModel(input).rows)).toEqual(['load-failed:/repo', `initialization-failed:${machine}`]);
      if (!retained) expect(statuses(buildSessionSidebarRowModel({ ...input, timeEntries: [] }).rows)).toEqual(['load-failed:/repo', `initialization-failed:${machine}`]);
    }
  });

  test("a folder's status row keeps its key when another folder's failure clears", () => {
    const machine = '/nodes/f0f00f5875a1/srv/app';
    const machineFailure = { state: 'initialization-failed' as const, directory: machine, canGrantAccess: false };
    const input = args([project([group([node('retained')])])]);
    const keyOf = (status: SessionSidebarGroupStatus) => buildSessionSidebarRowModel({ ...input, groupStatusByKey: new Map([['project-a:main', status]]) })
      .rows.find((row) => row.kind === 'status' && row.status.directory === machine)?.key;
    expect(keyOf({ state: 'load-failed', directory: '/repo', canGrantAccess: false, others: [machineFailure] })).toBe(keyOf(machineFailure));
  });

  test('the list by time keeps a listed project\'s folder failures and drops only its loading row', () => {
    const machine = '/nodes/f0f00f5875a1/srv/app';
    const input = args([project([group([node('listed')])])]);
    input.timeEntries = undatedTimeline(sessionWorks([timelineItem('listed')]));
    const statuses = (status: SessionSidebarGroupStatus) => buildSessionSidebarRowModel({ ...input, groupStatusByKey: new Map([['project-a:main', status]]) })
      .rows.flatMap((row) => (row.kind === 'status' ? [`${row.status.state}:${row.status.directory}`] : []));
    expect(statuses({ state: 'loading', directory: null, canGrantAccess: false })).toEqual([]);
    expect(statuses({ state: 'trust-paused', directory: machine, canGrantAccess: false })).toEqual([`trust-paused:${machine}`]);
  });

  test('Chats failure stays visible beside retained sessions', () => {
    const input = args([]);
    input.chatGroup = group([node('retained-chat')], { id: 'managed-chats' });
    input.groupStatusByKey = new Map([['activity:chats', { state: 'load-failed', directory: '/chats', canGrantAccess: false }]]);
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.some((row) => row.kind === 'session' && row.node.session.id === 'retained-chat')).toBe(true);
    expect(rows.find((row) => row.kind === 'status')).toMatchObject({ groupKey: 'activity:chats', status: { state: 'load-failed' } });
    expect(rows.some((row) => row.kind === 'empty')).toBe(false);
  });

  test('an empty Chats list loading shows on its header and adds no row', () => {
    const input = args([]);
    input.chatGroup = group([], { id: 'managed-chats' });
    input.groupStatusByKey = new Map([['activity:chats', { state: 'loading', directory: null, canGrantAccess: false }]]);
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.find((row) => row.kind === 'activity-header' && row.activityKey === 'chats')).toMatchObject({ loading: true });
    expect(rows.some((row) => row.kind === 'status')).toBe(false);

    // Loaded and still empty, the caption stays with its "+", and loading and
    // loaded hold the same rows, so nothing below moves.
    input.groupStatusByKey = new Map([['activity:chats', { state: 'ready', directory: null, canGrantAccess: false }]]);
    const ready = buildSessionSidebarRowModel(input);
    expect(ready.rows.find((row) => row.kind === 'activity-header' && row.activityKey === 'chats')).toMatchObject({ loading: false });
    expect(ready.stickyHeaders.some((header) => header.kind === 'activity' && header.id === 'chats')).toBe(true);
    expect(ready.rows.map((row) => row.key)).toEqual(rows.map((row) => row.key));
  });

  test('a collapsed folder retains activity coverage from nested folders without flattening subtasks', () => {
    const child = node('child');
    child.session.parentID = 'parent';
    const parent = node('parent', [child]);
    const input = args([project([group([parent])])]);
    input.foldersMap = { '/repo': [
      { id: 'outer', name: 'Outer', createdAt: 1, sessionIds: [] },
      { id: 'inner', name: 'Inner', parentId: 'outer', createdAt: 1, sessionIds: ['parent', 'child'] },
    ] };
    input.collapsedFolders = new Set(['outer']);
    const model = buildSessionSidebarRowModel(input);
    const folder = model.rows.find((row) => row.kind === 'folder-header');
    if (!folder || folder.kind !== 'folder-header') throw new Error('Missing outer folder');
    expect(folder.nodes).toEqual([]);
    expect(folder.activityNodes).toEqual([parent]);
    expect(folder.activityNodes[0]?.children).toEqual([child]);
    expect(model.rows.filter((row) => row.kind === 'folder-header')).toHaveLength(1);
    expect(model.rows.some((row) => row.kind === 'session')).toBe(false);
  });

  test('a sub-folder sits one level under its parent folder, with its own name and a guide line', () => {
    const child = node('child');
    child.session.parentID = 'in-folder';
    const input = args([project([group([node('in-folder', [child]), node('top-level')])])]);
    input.foldersMap = { '/repo': [
      { id: 'outer', name: 'Outer', createdAt: 1, sessionIds: [] },
      { id: 'inner', name: 'Inner', parentId: 'outer', createdAt: 1, sessionIds: ['in-folder'] },
      { id: 'deepest', name: 'Deepest', parentId: 'inner', createdAt: 1, sessionIds: [] },
      { id: 'other', name: 'Other', createdAt: 2, sessionIds: [] },
    ] };
    input.expandedParents = new Set(['project:active:in-folder']);
    const rows = buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'folder-header' || row.kind === 'session');
    const guides = (row: (typeof rows)[number]) => (row.treeGuides ?? []).map(({ level, end }) => `${level}${end ? '└' : '│'}`).join(' ');

    expect(rows.map((row) => `${row.kind === 'session' ? row.node.session.id : row.displayName}@${row.depth}:${guides(row)}`)).toEqual([
      'Outer@0:', 'Inner@1:1└', 'in-folder@2:2│', 'child@3:2│ 3└', 'Deepest@2:2└', 'Other@0:', 'top-level@0:',
    ]);
  });

  test('builds the folder-heavy 25,000-session projection without duplicating descendant storage', () => {
    const sessions = Array.from({ length: 25_000 }, (_, index) => node(`session-${index}`));
    const input = args([project([group(sessions)])]);
    input.foldersMap = {
      '/repo': Array.from({ length: 1_250 }, (_, folderIndex) => ({
        id: `folder-${folderIndex}`,
        name: `Folder ${folderIndex}`,
        createdAt: folderIndex,
        sessionIds: Array.from({ length: 20 }, (_, itemIndex) => `session-${folderIndex * 20 + itemIndex}`),
      })),
    };

    const model = buildSessionSidebarRowModel(input);

    expect(model.rows.filter((row) => row.kind === 'folder-header')).toHaveLength(1_250);
    expect(model.rows.filter((row) => row.kind === 'session')).toHaveLength(25_000);
    expect(model.selectionDescendantIds).toHaveLength(25_000);
    expect(model.rows).toHaveLength(26_251);
  });

  test('emits loading, failure, and permission status rows without treating them as empty success', () => {
    for (const state of ['loading', 'load-failed', 'permission-denied'] as const) {
      const main = group([]);
      const input = args([project([main])]);
      input.groupStatusByKey = new Map([['project-a:main', { state, directory: '/repo', canGrantAccess: state === 'permission-denied' }]]);
      expect(buildSessionSidebarRowModel(input).rows.some((row) => row.kind === 'status' && row.status.state === state)).toBe(true);
    }
  });

  test('resolves sticky identity from logical row ranges', () => {
    const first = project([group([node('a')])]);
    const second = { ...project([group([node('b')])]), project: { id: 'project-b', normalizedPath: '/repo-b' } };
    const model = buildSessionSidebarRowModel(args([first, second]));
    const secondHeader = model.stickyHeaders.find((header) => header.id === 'project-b');

    expect(secondHeader).toBeDefined();
    expect(resolveSessionSidebarStickyHeader(model.stickyHeaders, secondHeader?.rowIndex ?? 0)?.id).toBe('project-b');
  });

  {
    test('Chats reveal three chats and never count pinned chats against that limit', () => {
      const chats = [node('pinned-1'), node('pinned-2'), ...Array.from({ length: 6 }, (_, index) => node(`chat-${index}`))];
      const input = args([]);
      input.chatGroup = group(chats, { id: 'managed-chats' });
      input.pinnedSessionIds = pinnedIds('pinned-1', 'pinned-2');

      const model = buildSessionSidebarRowModel(input);
      const shown = model.rows.filter((row) => row.kind === 'session').map((row) => row.node.session.id);

      expect(shown).toContain('pinned-1');
      expect(shown).toContain('pinned-2');
      expect(shown.filter((id) => id.startsWith('chat-'))).toHaveLength(3);
      const control = model.rows.find((row) => row.kind === 'show-control');
      expect(control).toMatchObject({ more: true, fewer: false, currentCount: 3, increment: 7 });
    });
  }

  test('pinned project sessions spend the reveal limit', () => {
    const nodes = [node('pinned-1'), node('pinned-2'), ...Array.from({ length: 8 }, (_, index) => node(`s${index}`))];
    const input = args([project([group(nodes)])]);
    input.pinnedSessionIds = pinnedIds('pinned-1', 'pinned-2');

    expect(buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'session')).toHaveLength(7);
  });

  test('an empty worktree group is open whatever was saved, with no rows under it', () => {
    const worktree = group([], { id: 'worktree:/wt', label: 'feature', isMain: false, directory: '/wt', folderScopeKey: '/wt' });
    const input = args([project([group([node('root')]), worktree])]);
    input.collapsedGroups = new Set(['project-a:worktree:/wt']);

    const rows = buildSessionSidebarRowModel(input).rows;
    const header = rows.find((row) => row.kind === 'group-header');

    expect(header).toMatchObject({ empty: true, collapsed: false });
    expect(rows.at(-1)).toBe(header);
  });

  test('a worktree group with sessions keeps its saved collapse', () => {
    const worktree = group([node('wt-session')], { id: 'worktree:/wt', label: 'feature', isMain: false, directory: '/wt', folderScopeKey: '/wt' });
    const input = args([project([group([]), worktree])]);
    input.collapsedGroups = new Set(['project-a:worktree:/wt']);

    const rows = buildSessionSidebarRowModel(input).rows;

    expect(rows.find((row) => row.kind === 'group-header')).toMatchObject({ empty: false, collapsed: true });
    expect(rows.some((row) => row.kind === 'session')).toBe(false);
  });

  test('a folder keeps its saved collapse while its sessions are still loading', () => {
    const input = args([project([group([])])]);
    input.foldersMap = { '/repo': [{ id: 'outer', name: 'Outer', createdAt: 1, sessionIds: ['not-loaded-yet'] }] };
    input.collapsedFolders = new Set(['outer']);
    const folderRow = () => buildSessionSidebarRowModel(input).rows.find((row) => row.kind === 'folder-header');

    input.groupStatusByKey = new Map([['project-a:main', { state: 'loading', directory: null, canGrantAccess: false }]]);
    expect(folderRow()).toMatchObject({ empty: false, collapsed: true });

    input.groupStatusByKey = new Map([['project-a:main', { state: 'ready', directory: '/repo', canGrantAccess: false }]]);
    expect(folderRow()).toMatchObject({ empty: true, collapsed: false });
  });

  describe('works', () => {
    const worktree = (sessions: SessionNode[], id = 'wt') => group(sessions, {
      id: `worktree:/${id}`, label: id, branch: `feature/${id}`, isMain: false, directory: `/${id}`, folderScopeKey: `/${id}`,
      worktree: { path: `/${id}`, projectDirectory: '/repo', branch: `feature/${id}`, label: id },
    });
    const listedOf = (rows: ReturnType<typeof buildSessionSidebarRowModel>['rows']) => rows.flatMap((row) => (
      row.kind === 'activity-header' ? [`zone:${row.activityKey}`]
        : row.kind === 'project-header' ? [`project:${row.section.project.id}`]
          : row.kind === 'group-header' ? [`work:${row.group.id}@${row.depth}${row.mixed ? ':mixed' : ''}`]
            : row.kind === 'folder-header' ? [`folder:${row.displayName}`]
              : row.kind === 'session' ? [`${row.renderContext}:${row.node.session.id}@${row.depth}`]
                : []
    ));

    test('a worktree is listed among the project root works at the place of its latest session, spending one slot', () => {
      // Order: wt-new (in the worktree) is the most recent session, then root-a,
      // then wt-old (an older session in that worktree's tree), then root-b.
      const work = worktree([node('wt-old', [node('wt-new')])]);
      const roots = Array.from({ length: 8 }, (_, index) => node(`r${index}`));
      const input = args([project([group(roots), work])]);
      input.sessionOrderIndex = new Map([['r0', 0], ['wt-new', 1], ['wt-old', 9], ...roots.slice(1).map((root, index) => [root.session.id, index + 2] as const)]);
      input.collapsedGroups = new Set(['project-a:worktree:/wt']);

      const listed = listedOf(buildSessionSidebarRowModel(input).rows);
      expect(listed).toEqual([
        'project:project-a', 'project:r0@0', 'work:worktree:/wt@0',
        'project:r1@0', 'project:r2@0', 'project:r3@0', 'project:r4@0', 'project:r5@0',
      ]);
    });

    test('a space nobody has chatted in leads its project list, where an empty worktree closes it past Show more', () => {
      const space = group([], {
        id: 'space:0123456789ab', label: 'quick-falcon', isMain: false, directory: '/spaces/0123456789ab/repo', folderScopeKey: '/spaces/0123456789ab/repo',
        space: { id: '0123456789ab', name: 'quick-falcon', state: 'complete', projectDirectory: '/repo', directory: '/spaces/0123456789ab/repo' },
      });
      const roots = Array.from({ length: 8 }, (_, index) => node(`r${index}`));
      const input = args([project([group(roots), worktree([], 'empty'), space])]);
      input.sessionOrderIndex = new Map(roots.map((root, index) => [root.session.id, index] as const));
      input.liveSpaceIds = new Set(['0123456789ab']);

      const listed = listedOf(buildSessionSidebarRowModel(input).rows);
      expect(listed.slice(0, 3)).toEqual(['project:project-a', 'work:space:0123456789ab@0', 'project:r0@0']);
      expect(listed).not.toContain('work:worktree:/empty@0');

      // Failed or gone, it closes the list as an empty worktree does.
      input.liveSpaceIds = new Set();
      expect(listedOf(buildSessionSidebarRowModel(input).rows)).not.toContain('work:space:0123456789ab@0');
    });

    test('Show more activity covers hidden worktree subtrees and leaves shown works out', () => {
      const roots = Array.from({ length: 7 }, (_, index) => node(`r${index}`));
      const hiddenWork = worktree([node('wt-old', [node('wt-child')])]);
      const input = args([project([group(roots), hiddenWork])]);
      input.sessionOrderIndex = new Map([...roots.map((root, index) => [root.session.id, index] as const), ['wt-old', 10], ['wt-child', 11]]);
      const control = buildSessionSidebarRowModel(input).rows.find((row) => row.kind === 'show-control');
      if (control?.kind !== 'show-control') throw new Error('Missing reveal control');
      expect(control.hiddenNodes.map((hidden) => hidden.session.id)).toEqual(['wt-old']);
      expect(control.hiddenNodes[0].children[0].session.id).toBe('wt-child');
    });

    test('Detailed rows give the works under a project two lines, and keep what nests inside them on one', () => {
      const work = worktree([node('wt-1')]);
      const input = args([project([group([node('root', [node('child')])]), work])]);
      input.detailedZoneRows = true;
      input.expandedParents = new Set(['project:active:root']);
      input.draftsByGroupKey = new Map([
        ['project-a:main', [{ id: 'd1', directory: '/repo', projectId: 'project-a', text: 'next', mentions: [], attachments: [], createdAt: 1, updatedAt: 1 }]],
      ]);

      const detailedOf = buildSessionSidebarRowModel(input).rows.flatMap((row) => (
        row.kind === 'session' ? [`${row.node.session.id}:${row.detailed === true}`]
          : row.kind === 'draft' ? [`draft:${row.detailed}`]
            : row.kind === 'group-header' ? [`work:${row.detailed}`]
              : []
      ));
      expect(detailedOf).toEqual(['draft:true', 'root:true', 'child:false', 'work:true', 'wt-1:false']);
    });

    test('only the rows that are works of their own own their work', () => {
      const work = worktree([node('wt-1', [node('wt-child')])]);
      const input = args([project([group([node('root', [node('child')]), node('lane-1'), node('lane-2')]), work])]);
      input.runIndex = buildMultiRunIndex(['lane-1', 'lane-2'].map((id) => ({
        ...session(id),
        metadata: withMultiRunMembership({}, {
          version: 1, sessionID: id, group: { kind: 'id', id: '9f512893-6e63-4e49-a534-5de733ca103e' },
          groupSlug: 'fix-auth', role: 'run', providerID: 'anthropic', modelID: 'claude', title: 'Fix auth',
        }),
      })), () => '/repo');
      const runKey = [...input.runIndex.runs.keys()][0] ?? '';
      input.expandedParents = new Set(['mixed-compact:active:root', 'project:active:root', 'project:active:wt-1', runExpansionKey('project', runKey)]);
      input.workEntries = sessionWorks([timelineItem('root', { node: node('root', [node('child')]) })]);

      const owners = buildSessionSidebarRowModel(input).rows.flatMap((row) => (
        row.kind === 'session' ? [`${row.renderContext}:${row.node.session.id}:${row.ownsWork}`] : []
      ));
      expect(owners).toEqual([
        'mixed-compact:root:true', 'mixed-compact:child:false',
        'project:lane-1:false', 'project:lane-2:false',
        'project:root:true', 'project:child:false',
        'project:wt-1:true', 'project:wt-child:false',
      ]);
    });

    test("a machine checkout's sessions are root sessions marked with the machine, and a machine worktree is listed like any worktree", () => {
      const checkout = '/nodes/f0f00f5875a1/home/me/app';
      const onMachine = (id: string, children: SessionNode[] = [], directory = checkout): SessionNode => ({ ...node(id, children), session: { ...session(id), directory } });
      const machineWorktree = group([onMachine('t1', [], `${checkout}-fix`)], {
        id: `node:${checkout}-fix`, label: 'app-fix', isMain: false, directory: `${checkout}-fix`, folderScopeKey: `${checkout}-fix`,
        machine: { nodeId: 'f0f00f5875a1', name: 'island', directory: `${checkout}-fix` },
      });
      const root = group([node('local'), onMachine('m1', [onMachine('m1-child')]), onMachine('m2')], {
        folderScopes: [{ scopeKey: '/repo', directory: '/repo' }, { scopeKey: checkout, directory: checkout }],
      });
      const input = args([project([root, machineWorktree])]);
      input.machineNodes = new Map([['f0f00f5875a1', { reach: 'online', serverId: 'server-island', name: 'island' }]]);
      input.sessionOrderIndex = new Map([['m1', 0], ['t1', 1], ['local', 2], ['m2', 3]]);
      input.expandedParents = new Set(['project:active:m1']);
      input.foldersMap = { [checkout]: [{ id: 'remote-folder', name: 'Remote folder', createdAt: 1, sessionIds: ['uncached'] }] };
      input.remoteSessions = new Map([[checkout, new Map([['uncached', {
        id: 'uncached', title: 'Uncached session', machineName: 'island', serverId: 'server-island', pin: null,
      }]])]]);

      const model = buildSessionSidebarRowModel(input);
      expect(model.rows.flatMap((row) => {
        if (row.kind === 'folder-header') return [`folder ${row.displayName} @${row.depth}`];
        if (row.kind === 'remote-session') return [`remote ${row.remote.id} @${row.depth}`];
        if (row.kind === 'group-header') return [`worktree ${row.group.label} @${row.depth}`];
        if (row.kind !== 'session') return [];
        const meta = row.secondaryMeta;
        const place = meta?.place ? ` ${meta.place}:${meta.place === 'machine' ? meta.machineName : meta.branchLabel}` : '';
        return [`${row.node.session.id} @${row.depth} owns:${row.ownsWork}${place}`];
      })).toEqual([
        'folder Remote folder @0',
        'remote uncached @1',
        'm1 @0 owns:true machine:island',
        'm1-child @1 owns:false machine:island',
        'worktree app-fix @0',
        't1 @1 owns:false',
        'local @0 owns:true',
        'm2 @0 owns:true machine:island',
      ]);
      expect(model.selectionWorks.map((entry) => entry.group.id)).toEqual([machineWorktree.id]);

      // A checkout session belongs to the project's folders, so it can be dropped into the checkout's folder; a machine worktree's session keeps its worktree.
      const owner = { projectId: 'project-a', projectRoot: '/repo', kind: 'node' as const, nodeId: 'f0f00f5875a1' };
      input.sessionOwnerById = new Map([
        ['m1', { ...owner, scopeDirectory: checkout }],
        ['t1', { ...owner, scopeDirectory: `${checkout}-fix`, checkoutDirectory: checkout }],
      ]);
      input.folderAuthorityByOwner = new Map([['project-a', { scopeKeys: ['/repo', checkout], complete: true }]]);
      const owned = buildSessionSidebarRowModel(input);
      const ownerOf = (id: string) => owned.rows.find((row) => row.kind === 'session' && row.node.session.id === id);
      expect(ownerOf('m1')).toMatchObject({ ownerKey: 'project-a' });
      expect(ownerOf('t1')).toMatchObject({ ownerKey: getWorkFolderOwnerKey(`${checkout}-fix`) });
      expect(owned.folderDropTargets).toMatchObject([{ scopeKey: checkout, folderId: 'remote-folder', ownerKey: 'project-a', enabled: true }]);
      const unopenedCheckout = buildSessionSidebarRowModel({
        ...input,
        foldersMap: { ...input.foldersMap, '/repo': [{ id: 'local-folder', name: 'Local folder', createdAt: 1, sessionIds: [] }] },
        folderAuthorityByOwner: new Map([['project-a', { scopeKeys: ['/repo', checkout], complete: true, incompleteScopeKeys: [checkout] }]]),
      });
      expect(unopenedCheckout.folderDropTargets.map((target) => [target.folderId, target.enabled])).toEqual([['local-folder', true], ['remote-folder', false]]);

      const outside = buildSessionSidebarRowModel({
        ...input,
        foldersMap: { ...input.foldersMap, '/repo': [{ id: 'folder', name: 'Folder', createdAt: 1, sessionIds: [`worktree:${machineWorktree.directory}`] }] },
        pinnedWorktrees: [{ kind: 'group', group: machineWorktree, groupKey: `project-a:${machineWorktree.id}`, projectId: 'project-a' }],
        pinnedItems: [{
          node: root.sessions[1], projectId: 'project-a', groupDirectory: checkout,
          secondaryMeta: { branchLabel: null, machineName: 'island', place: 'machine' },
        }],
      });
      expect(outside.rows.filter((row) => row.kind === 'group-header' && row.group === machineWorktree)).toMatchObject([
        { mixed: true, group: { machine: { name: 'island' } } },
        { mixed: false, group: { machine: { name: 'island' } } },
      ]);
      expect(outside.rows.find((row) => row.kind === 'session' && row.key.startsWith('activity:pinned:'))).toMatchObject({
        secondaryMeta: { branchLabel: null, machineName: 'island', place: 'machine' },
      });
    });

    test('a worktree stands where its archived sessions hold it', () => {
      const input = args([project([group([node('r0'), node('r1')]), worktree([node('wt-old')])])]);
      input.sessionOrderIndex = new Map([['r0', 0], ['r1', 1], ['wt-old', 2]]);
      input.worktreeArchiveAnchors = new Map([['project-a:worktree:/wt', 0.5]]);
      input.collapsedGroups = new Set(['project-a:worktree:/wt']);
      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual(['project:project-a', 'project:r0@0', 'work:worktree:/wt@0', 'project:r1@0']);
    });

    test('a pinned worktree is listed in Pinned after the pinned sessions, and leads its project while the section is hidden', () => {
      const pinnedWork = group([node('a1')], {
        id: 'worktree:/wt', label: 'wt', branch: 'feature/wt', isMain: false, directory: '/wt', folderScopeKey: '/wt',
        worktree: { path: '/wt', projectDirectory: '/repo', branch: 'feature/wt', label: 'wt', pinnedAt: 1 },
      });
      const input = args([project([group([node('r0'), node('pinned')]), pinnedWork])]);
      input.sessionOrderIndex = new Map([['r0', 0], ['a1', 1]]);
      input.collapsedGroups = new Set(['project-a:worktree:/wt']);
      input.pinnedItems = [timelineItem('pinned')];
      input.pinnedWorktrees = [{ kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: pinnedWork }];
      input.movedSessionIds = new Set(['pinned']);
      input.movedGroupKeys = new Set(['project-a:worktree:/wt']);
      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual([
        'zone:pinned', 'mixed-compact:pinned@0', 'work:worktree:/wt@0:mixed', 'project:project-a', 'project:r0@0',
      ]);

      input.pinnedItems = [];
      input.pinnedWorktrees = [];
      input.movedSessionIds = new Set();
      input.movedGroupKeys = new Set();
      expect(listedOf(buildSessionSidebarRowModel(input).rows).slice(0, 3)).toEqual(['project:project-a', 'work:worktree:/wt@0', 'project:r0@0']);
    });

    test('a worktree with no session closes the project root list', () => {
      const input = args([project([group([node('root')]), worktree([])])]);
      input.sessionOrderIndex = new Map([['root', 0]]);
      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual(['project:project-a', 'project:root@0', 'work:worktree:/wt@0']);
    });

    test('a session work In work lists leaves its project when the collection moves it', () => {
      const input = args([project([group([node('working'), node('other')])])]);
      input.workEntries = sessionWorks([timelineItem('working')]);
      input.movedSessionIds = new Set(['working']);

      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual([
        'zone:work', 'mixed-compact:working@0', 'project:project-a', 'project:other@0',
      ]);
    });

    test('a worktree work In work lists is its group row naming its project, out of the drag sort, and leaves its project', () => {
      const work = worktree([node('a1'), node('a2')]);
      const input = args([project([group([node('root')]), work])]);
      input.workEntries = [{ kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work }];
      input.movedGroupKeys = new Set(['project-a:worktree:/wt']);

      const model = buildSessionSidebarRowModel(input);
      expect(listedOf(model.rows)).toEqual([
        'zone:work', 'work:worktree:/wt@0:mixed', 'project:a1@1', 'project:a2@1', 'project:project-a', 'project:root@0',
      ]);
    });

    test('keeps done sessions visible inside a worktree group moved out of projects into In work', () => {
      const doneNode = {
        ...node('wt-done'),
        session: { ...session('wt-done'), directory: '/wt', metadata: { openchamber: { work: { state: 'done' } } } },
      };
      const activeNode = {
        ...node('wt-active'),
        session: { ...session('wt-active'), directory: '/wt', metadata: { openchamber: { work: { state: 'open' } } } },
      };
      const work = worktree([activeNode, doneNode]);
      const input = args([project([group([node('other')]), work])]);
      input.workEntries = [{ kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work }];
      input.movedGroupKeys = new Set(['project-a:worktree:/wt']);

      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual([
        'zone:work', 'work:worktree:/wt@0:mixed', 'project:wt-active@1', 'project:wt-done@1', 'project:project-a', 'project:other@0',
      ]);
    });

    test('Done hides only finished roots in In work and Track brings them back', () => {
      const task = (id: string, state: 'open' | 'done', children: SessionNode[] = []) => ({
        ...node(id, children), session: { ...session(id), directory: '/wt', metadata: { openchamber: { work: { state } } } },
      });
      const work = worktree([task('a', 'done'), task('b', 'done'), task('c', 'open'), task('parent', 'done', [task('review', 'open')])]);
      const input = args([project([group([]), work])]);
      input.workEntries = [{ kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work }];
      const listed = () => buildSessionSidebarRowModel(input).rows.flatMap((row) =>
        row.kind === 'session' && row.ownsWork ? [row.node.session.id] : []);
      expect(listed()).toEqual(['c', 'parent', 'a', 'b', 'c', 'parent']);
      const nodeId = 'a1b2c3d4e5f6';
      const remote = args([]);
      const id = `${nodeId}/work`;
      const entries: SessionSidebarWorkEntry[] = [
        ...sessionWorks([timelineItem('other')]),
        { kind: 'group', groupKey: 'remote:wt', projectId: 'remote', group: { ...work, machine: { nodeId, name: 'remote', directory: '/wt' } } },
      ];
      remote.blocks = [{ kind: 'custom', id, name: 'In work', entries, hideWhenEmpty: true, preview: false }];
      for (const size of [1, 2]) {
        remote.sessionBatchSize = size;
        const model = buildSessionSidebarRowModel(remote);
        const all = deriveSessionRowBulkSelectAll(model.selectionEntries, model.selectionDescendantIds, `activity:section:${id}`);
        expect(all?.ids).toEqual(['other', 'c', 'parent', 'review']);
      }
      work.sessions[0] = task('a', 'open');
      expect(listed()).toEqual(['a', 'c', 'parent', 'a', 'b', 'c', 'parent']);
    });

    test('a worktree work kept in its project too keeps every row key unique and shares its collapse', () => {
      const work = worktree([node('a1')]);
      const input = args([project([group([]), work])]);
      input.workEntries = [{ kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work }];
      input.collapsedGroups = new Set(['project-a:worktree:/wt']);

      const model = buildSessionSidebarRowModel(input);
      const headers = model.rows.filter((row) => row.kind === 'group-header');
      expect(headers.map((row) => row.kind === 'group-header' && `${row.mixed}:${row.collapsed}`)).toEqual(['true:true', 'false:true']);
      expect(new Set(model.rows.map((row) => row.key)).size).toBe(model.rows.length);
    });

    test('the list by time lists the works of every project in one zone, without project headers', () => {
      const work = worktree([node('a1')]);
      const second: ProjectSection = { project: { id: 'project-b', normalizedPath: '/other' }, groups: [group([], { directory: '/other' })] };
      const input = args([project([group([node('root')]), work]), second]);
      input.pinnedItems = [timelineItem('pinned')];
      input.workEntries = sessionWorks([timelineItem('working')]);
      input.timeEntries = undatedTimeline([
        { kind: 'session', item: timelineItem('b1', { projectId: 'project-b' }) },
        { kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work },
        { kind: 'session', item: timelineItem('root') },
      ]);

      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual([
        'zone:pinned', 'mixed-compact:pinned@0', 'zone:work', 'mixed-compact:working@0',
        'zone:timeline', 'mixed-compact:b1@0', 'work:worktree:/wt@0:mixed', 'project:a1@1', 'mixed-compact:root@0',
      ]);

      input.collapsedActivities = new Set(['timeline']);
      expect(listedOf(buildSessionSidebarRowModel(input).rows).slice(-1)).toEqual(['zone:timeline']);
    });

    test('the list by time keeps its heading for a project without sessions', () => {
      const input = args([project([group([])])]);
      input.timeEntries = [];
      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual(['zone:timeline']);
    });

    test('the list by time shows one line while sessions load and one per failed directory', () => {
      const second: ProjectSection = { project: { id: 'project-b', normalizedPath: '/other' }, groups: [group([], { directory: '/other' })] };
      const third: ProjectSection = { project: { id: 'project-c', normalizedPath: '/third' }, groups: [group([], { directory: '/third' })] };
      const input = args([project([group([])]), second, third]);
      input.timeEntries = [];
      input.groupStatusByKey = new Map([
        ['project-a:main', { state: 'loading' as const, directory: null, canGrantAccess: false }],
        ['project-b:main', { state: 'loading' as const, directory: null, canGrantAccess: false }],
        ['project-c:main', { state: 'load-failed' as const, directory: '/third', canGrantAccess: false }],
      ]);

      const statusesOf = () => buildSessionSidebarRowModel(input).rows.flatMap((row) => (row.kind === 'status' ? [`${row.status.state}:${row.groupKey}`] : []));
      expect(statusesOf()).toEqual(['loading:project-a:main', 'load-failed:project-c:main']);

      // A project with listed works needs no line, as under its own header.
      input.timeEntries = undatedTimeline(sessionWorks([timelineItem('a1')]));
      expect(statusesOf()).toEqual(['loading:project-b:main', 'load-failed:project-c:main']);
    });

    test('single-project mode keeps its project and picker whatever the grouping', () => {
      const input = args([project([group([node('root')])])]);
      input.singleProjectMode = true;
      input.singleProjectId = 'project-a';
      input.timeEntries = undatedTimeline(sessionWorks([timelineItem('root')]));

      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual(['project:project-a', 'project:root@0']);
    });

    test('a worktree filed into a folder of the project root renders inside it, and only there', () => {
      const work = worktree([node('a1')]);
      const input = args([project([group([node('root')]), work])]);
      input.foldersMap = { '/repo': [{ id: 'f', name: 'Releases', createdAt: 1, sessionIds: ['worktree:/wt'] }] };

      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual([
        'project:project-a', 'folder:Releases', 'work:worktree:/wt@1', 'project:a1@2', 'project:root@0',
      ]);

      // Folded away In work, the folder holds nothing of it.
      input.movedGroupKeys = new Set(['project-a:worktree:/wt']);
      input.workEntries = [{ kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work }];
      expect(listedOf(buildSessionSidebarRowModel(input).rows)).toEqual([
        'zone:work', 'work:worktree:/wt@0:mixed', 'project:a1@1', 'project:project-a', 'folder:Releases', 'project:root@0',
      ]);
    });
  });

  describe('multi-run rows', () => {
    const runMember = (id: string): Session => ({
      ...session(id),
      metadata: withMultiRunMembership({}, {
        version: 1, sessionID: id, group: { kind: 'id', id: '9f512893-6e63-4e49-a534-5de733ca103e' },
        groupSlug: 'fix-auth', role: 'run', providerID: 'anthropic', modelID: 'claude', title: 'Fix auth',
      }),
    });
    const runIndex = buildMultiRunIndex([runMember('lane-1'), runMember('lane-2')], () => '/repo');
    const runKey = [...runIndex.runs.keys()][0] ?? '';

    test('a run In work lists is one row even when a worktree work sits between its members', () => {
      const work = group([node('wt-1')], {
        id: 'worktree:/wt', label: 'wt', branch: 'feature/wt', isMain: false, directory: '/wt', folderScopeKey: '/wt',
        worktree: { path: '/wt', projectDirectory: '/repo', branch: 'feature/wt', label: 'wt' },
      });
      const input = args([project([group([node('lane-1'), node('lane-2')]), work])]);
      input.runIndex = runIndex;
      input.workEntries = [
        { kind: 'session', item: timelineItem('lane-1') },
        { kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work },
        { kind: 'session', item: timelineItem('lane-2') },
      ];
      input.movedSessionIds = new Set(['lane-1', 'lane-2']);
      input.movedGroupKeys = new Set(['project-a:worktree:/wt']);
      const runRows = buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'run');
      expect(runRows).toHaveLength(1);
      expect(runRows[0]?.kind === 'run' && runRows[0].laneNodes.map((lane) => lane.session.id)).toEqual(['lane-1', 'lane-2']);
    });

    test('lanes collapse into one run row at the first lane, outside selection', () => {
      const input = args([project([group([node('lane-1'), node('other'), node('lane-2')])])]);
      input.runIndex = runIndex;
      const model = buildSessionSidebarRowModel(input);
      const listed = model.rows.flatMap((row) => (row.kind === 'run' ? [`run:${row.run.title}`] : row.kind === 'session' ? [row.node.session.id] : []));

      expect(listed).toEqual(['run:Fix auth', 'other']);
      expect(model.selectionEntries.map((entry) => entry.id)).toEqual(['other']);
    });

    test('an expanded run lists its lanes one level deeper', () => {
      const input = args([project([group([node('lane-1'), node('lane-2')])])]);
      input.runIndex = runIndex;
      input.expandedParents = new Set([runExpansionKey('project', runKey)]);
      const rows = buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'run' || row.kind === 'session');

      expect(rows.map((row) => (row.kind === 'session' ? `${row.node.session.id}@${row.depth}` : `run@${row.depth}`))).toEqual(['run@0', 'lane-1@1', 'lane-2@1']);
    });

    test('a run inside a folder and its lanes sit one level deeper', () => {
      const input = args([project([group([node('lane-1'), node('lane-2')])])]);
      input.runIndex = runIndex;
      input.foldersMap = { '/repo': [{ id: 'folder-a', name: 'Folder', createdAt: 1, sessionIds: ['lane-1', 'lane-2'] }] };
      input.expandedParents = new Set([runExpansionKey('project', runKey)]);
      const rows = buildSessionSidebarRowModel(input).rows.filter((row) => row.kind === 'run' || row.kind === 'session');

      expect(rows.map((row) => (row.kind === 'session' ? `${row.node.session.id}@${row.depth}` : `run@${row.depth}`))).toEqual(['run@1', 'lane-1@2', 'lane-2@2']);
    });

    test('a run spends one slot of the reveal limit', () => {
      const nodes = [node('lane-1'), node('lane-2'), ...Array.from({ length: 7 }, (_, index) => node(`s${index}`))];
      const input = args([project([group(nodes)])]);
      input.runIndex = runIndex;
      const model = buildSessionSidebarRowModel(input);

      expect(model.rows.filter((row) => row.kind === 'run')).toHaveLength(1);
      expect(model.rows.filter((row) => row.kind === 'session')).toHaveLength(6);
    });

    test('an In work run row opens to its lanes as one-line rows and carries the sessions that block them', () => {
      const input = args([]);
      input.runIndex = runIndex;
      input.detailedZoneRows = true;
      input.workEntries = sessionWorks([
        timelineItem('lane-1', { blockingBadgeSessionScopes: [{ directory: '/repo', sessionIDs: ['lane-1', 'lane-1-child'] }] }),
        timelineItem('lane-2', { blockingBadgeSessionScopes: [{ directory: '/repo', sessionIDs: ['lane-2'] }] }),
      ]);
      const run = buildSessionSidebarRowModel(input).rows.find((row) => row.kind === 'run');
      expect(run?.kind === 'run' && [...run.blockingSessionIds]).toEqual(['lane-1', 'lane-1-child', 'lane-2']);
      expect(run).toMatchObject({ detailed: true, expanded: false });

      input.expandedParents = new Set([runExpansionKey('timeline-mixed', runKey)]);
      const lanes = buildSessionSidebarRowModel(input).rows.flatMap((row) => (row.kind === 'session' ? [`${row.node.session.id}:${row.renderContext}`] : []));
      expect(lanes).toEqual(['lane-1:mixed-compact', 'lane-2:mixed-compact']);
    });

  });

  describe('zone selection scope', () => {
    const lane = (id: string): Session => ({
      ...session(id),
      metadata: withMultiRunMembership({}, {
        version: 1, sessionID: id, group: { kind: 'id', id: '9f512893-6e63-4e49-a534-5de733ca103e' },
        groupSlug: 'fix-auth', role: 'run', providerID: 'anthropic', modelID: 'claude', title: 'Fix auth',
      }),
    });

    test('every row a zone lists selects within that zone, and select all stays inside it', () => {
      const work = group([node('wt-1')], {
        id: 'worktree:/wt', label: 'wt', branch: 'feature/wt', isMain: false, directory: '/wt', folderScopeKey: '/wt',
        worktree: { path: '/wt', projectDirectory: '/repo', branch: 'feature/wt', label: 'wt' },
      });
      const input = args([project([group([node('other'), node('lane-1'), node('lane-2')]), work])]);
      input.runIndex = buildMultiRunIndex([lane('lane-1'), lane('lane-2')], () => '/repo');
      const runKey = [...input.runIndex.runs.keys()][0] ?? '';
      input.pinnedItems = [timelineItem('pinned')];
      input.workEntries = [
        { kind: 'session', item: timelineItem('working', { node: node('working', [node('btw')]) }) },
        { kind: 'session', item: timelineItem('lane-1') },
        { kind: 'session', item: timelineItem('lane-2') },
        { kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work },
      ];
      input.movedSessionIds = new Set(['pinned', 'working', 'lane-1', 'lane-2']);
      input.movedGroupKeys = new Set(['project-a:worktree:/wt']);
      input.expandedParents = new Set(['mixed-compact:active:working', runExpansionKey('mixed-compact', runKey)]);
      input.sessionOwnerById = new Map([['wt-1', { projectId: 'project-a', projectRoot: '/repo', scopeDirectory: '/wt', kind: 'worktree' }]]);

      const model = buildSessionSidebarRowModel(input);
      const scopeOf = (id: string) => model.selectionEntries.find((entry) => entry.id === id)?.scopeKey;

      expect(['working', 'btw', 'lane-1', 'lane-2', 'wt-1'].map(scopeOf)).toEqual(Array(5).fill('activity:work'));
      expect(scopeOf('pinned')).toBe('activity:pinned');
      expect(scopeOf('other')).toBeNull();
      // Folder ownership stays the session's own.
      expect(model.rows.find((row) => row.kind === 'session' && row.node.session.id === 'wt-1')).toMatchObject({ ownerKey: getWorkFolderOwnerKey('/wt') });

      const all = deriveSessionRowBulkSelectAll(model.selectionEntries, model.selectionDescendantIds, 'activity:work');
      expect([...(all?.ids ?? [])].sort()).toEqual(['btw', 'lane-1', 'lane-2', 'working', 'wt-1']);
    });

    test('select all takes the sessions of folded worktree works and runs in the zone without unfolding them', () => {
      const work = group([node('wt-1', [node('wt-1-child', [])])], {
        id: 'worktree:/wt', label: 'wt', branch: 'feature/wt', isMain: false, directory: '/wt', folderScopeKey: '/wt',
        worktree: { path: '/wt', projectDirectory: '/repo', branch: 'feature/wt', label: 'wt' },
      });
      const input = args([project([group([node('other'), node('lane-1'), node('lane-2')]), work])]);
      input.runIndex = buildMultiRunIndex([lane('lane-1'), lane('lane-2')], () => '/repo');
      input.pinnedItems = [timelineItem('pinned')];
      input.workEntries = [
        { kind: 'session', item: timelineItem('working') },
        { kind: 'session', item: timelineItem('lane-1') },
        { kind: 'session', item: timelineItem('lane-2') },
        { kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work },
      ];
      input.movedSessionIds = new Set(['pinned', 'working', 'lane-1', 'lane-2']);
      input.movedGroupKeys = new Set(['project-a:worktree:/wt']);
      input.collapsedGroups = new Set(['project-a:worktree:/wt']);

      const model = buildSessionSidebarRowModel(input);
      const sessionRows = model.rows.flatMap((row) => (row.kind === 'session' ? [row.node.session.id] : []));

      // Folded: neither the run's lanes nor the worktree's sessions get rows.
      expect(sessionRows.filter((id) => ['lane-1', 'lane-2', 'wt-1', 'wt-1-child'].includes(id))).toEqual([]);
      const all = deriveSessionRowBulkSelectAll(model.selectionEntries, model.selectionDescendantIds, 'activity:work');
      expect([...(all?.ids ?? [])].sort()).toEqual(['lane-1', 'lane-2', 'working', 'wt-1', 'wt-1-child']);
      // Folded sessions have no row, so a Shift range never lands on them.
      expect(model.selectionEntries.filter((entry) => entry.rowKey === null).map((entry) => entry.id).sort()).toEqual(['lane-1', 'lane-2', 'wt-1']);
      expect(model.selectionWorks.map((entry) => entry.group.id)).toEqual(['worktree:/wt']);
    });

    test('select all in the zone takes what Show more and a folded folder hold back in an open worktree work', () => {
      const ids = Array.from({ length: 12 }, (_, index) => `wt-${index}`);
      const work = group(ids.map((id) => node(id)), {
        id: 'worktree:/wt', label: 'wt', branch: 'feature/wt', isMain: false, directory: '/wt', folderScopeKey: '/wt',
        worktree: { path: '/wt', projectDirectory: '/repo', branch: 'feature/wt', label: 'wt' },
      });
      const input = args([project([group([node('other')]), work])]);
      input.workEntries = [{ kind: 'group', groupKey: 'project-a:worktree:/wt', projectId: 'project-a', group: work }];
      input.movedGroupKeys = new Set(['project-a:worktree:/wt']);
      input.foldersMap = { '/wt': [{ id: 'kept', name: 'Kept', createdAt: 1, sessionIds: ['wt-11'] }] };
      input.collapsedFolders = new Set(['kept']);

      const model = buildSessionSidebarRowModel(input);
      const sessionRows = model.rows.flatMap((row) => (row.kind === 'session' ? [row.node.session.id] : []));
      expect(sessionRows.filter((id) => id.startsWith('wt-')).length).toBeLessThan(11);
      expect(sessionRows).not.toContain('wt-11');
      const all = deriveSessionRowBulkSelectAll(model.selectionEntries, model.selectionDescendantIds, 'activity:work');
      expect([...(all?.ids ?? [])].sort()).toEqual([...ids].sort());
    });

    test('the list by time is a zone of its own, apart from In work above it', () => {
      const input = args([project([group([node('t1'), node('t2')])])]);
      input.workEntries = sessionWorks([timelineItem('working')]);
      input.timeEntries = undatedTimeline(sessionWorks([timelineItem('t1'), timelineItem('t2')]));
      const model = buildSessionSidebarRowModel(input);

      expect(model.selectionEntries.map((entry) => `${entry.id}:${entry.scopeKey}`))
        .toEqual(['working:activity:work', 't1:activity:timeline', 't2:activity:timeline']);
      expect(deriveSessionRowBulkSelectAll(model.selectionEntries, model.selectionDescendantIds, 'activity:timeline')?.ids).toEqual(['t1', 't2']);
    });
  });

  test('retains current session authority when presentation filters the row out', () => {
    const authoritative = project([group([node('hidden')])]);
    const input = args([]);
    input.authoritativeSections = [authoritative];

    expect(buildSessionSidebarRowModel(input).sessionById.get('hidden')?.id).toBe('hidden');
  });

  test('detailed project groups do not stamp the group branch onto children in another worktree or repository', () => {
    const wt = { path: '/repo/.wt/feat', projectDirectory: '/repo', branch: 'feature/billing', label: 'feature/billing' };
    const sameCheckoutChild: SessionNode = { session: { ...session('same-child'), parentID: 'lead', directory: '/repo/sub' }, children: [], worktree: null };
    const worktreeChild: SessionNode = { session: { ...session('wt-child'), parentID: 'lead', directory: '/repo/.wt/feat' }, children: [], worktree: wt };
    const otherRepoChild: SessionNode = { session: { ...session('other-child'), parentID: 'lead', directory: '/other-repo' }, children: [], worktree: null };
    const leadNode: SessionNode = { session: { ...session('lead'), directory: '/repo' }, children: [sameCheckoutChild, worktreeChild, otherRepoChild], worktree: null };

    const wtRootWorktree = { path: '/wt/alpha', projectDirectory: '/repo', branch: 'alpha', label: 'alpha' };
    const wtSiblingWorktree = { path: '/wt/beta', projectDirectory: '/repo', branch: 'beta', label: 'beta' };
    const wtChildInBeta: SessionNode = { session: { ...session('beta-child'), parentID: 'alpha-lead', directory: '/wt/beta' }, children: [], worktree: wtSiblingWorktree };
    const alphaLead: SessionNode = { session: { ...session('alpha-lead'), directory: '/wt/alpha' }, children: [wtChildInBeta], worktree: wtRootWorktree };

    const input = args([project([
      group([leadNode], { branch: 'main', directory: '/repo', isMain: true }),
      group([alphaLead], { id: 'worktree:/wt/alpha', branch: 'alpha', directory: '/wt/alpha', folderScopeKey: '/wt/alpha', isMain: false, worktree: wtRootWorktree }),
    ])]);
    input.detailedZoneRows = true;
    input.sessionRows = true;
    input.expandedParents = new Set(['project:active:lead', 'project:active:alpha-lead']);

    const rows = buildSessionSidebarRowModel(input).rows;
    const metaOf = (id: string) => {
      const row = rows.find((candidate) => candidate.kind === 'session' && candidate.node.session.id === id);
      return row?.kind === 'session' ? row.secondaryMeta : undefined;
    };

    expect(metaOf('lead')).toEqual({ branchLabel: 'main' });
    expect(metaOf('same-child')).toEqual({ branchLabel: 'main' });
    expect(metaOf('wt-child')).toBeNull();
    expect(metaOf('other-child')).toBeNull();
    expect(metaOf('alpha-lead')).toEqual({ branchLabel: 'alpha' });
    expect(metaOf('beta-child')).toBeNull();
  });

  test('detailed project groups leave the branch to children that own a checkout or share the lead one', () => {
    const child = (id: string, parentID: string, directory: string, worktree: SessionNode['worktree'] = null): SessionNode => ({ session: { ...session(id, parentID), directory }, children: [], worktree });
    const wt = { path: '/wt/alpha', projectDirectory: '/repo', branch: 'alpha', label: 'alpha' };
    const lead: SessionNode = { session: session('lead'), children: [
      child('tools-worker', 'lead', '/repo/tools'),
      child('tools-sub-worker', 'lead', '/repo/tools/src'),
      child('own-sub', 'lead', '/repo/src'),
      child('own-root', 'lead', '/repo'),
    ], worktree: null };
    const alphaLead: SessionNode = { session: { ...session('alpha-lead'), directory: '/wt/alpha' }, children: [child('alpha-child', 'alpha-lead', '/wt/alpha', wt)], worktree: wt };
    const repo = { projectId: 'project-a', projectRoot: '/repo', scopeDirectory: '/repo', kind: 'project' as const };
    const tools = { projectId: 'project-tools', projectRoot: '/repo/tools', scopeDirectory: '/repo/tools', kind: 'project' as const };
    const metasFor = (branch: string) => {
      const input = args([project([
        group([lead], { branch, directory: '/repo', isMain: true }),
        group([alphaLead], { id: 'worktree:/wt/alpha', branch: 'alpha', directory: '/wt/alpha', folderScopeKey: '/wt/alpha', isMain: false, worktree: wt }),
      ])]);
      input.detailedZoneRows = true;
      input.sessionRows = true;
      input.expandedParents = new Set(['project:active:lead', 'project:active:alpha-lead']);
      input.sessionOwnerById = new Map([['lead', repo], ['own-sub', repo], ['own-root', repo], ['tools-worker', tools], ['tools-sub-worker', tools]]);
      return Object.fromEntries(buildSessionSidebarRowModel(input).rows.flatMap((row) => (row.kind === 'session' ? [[row.node.session.id, row.secondaryMeta]] : [])));
    };

    expect(metasFor('main')).toEqual({
      lead: { branchLabel: 'main' },
      'tools-worker': null,
      'tools-sub-worker': null,
      'own-sub': { branchLabel: 'main' },
      'own-root': null,
      'alpha-lead': { branchLabel: 'alpha' },
      'alpha-child': null,
    });
    expect(metasFor('HEAD')['own-sub']).toBeNull();
  });

  test('a zone multi-run resolves each expanded lane child through its own secondary meta', () => {
    const laneMeta = (id: string): Session => ({
      ...session(id),
      metadata: withMultiRunMembership({}, {
        version: 1, sessionID: id, group: { kind: 'id', id: '9f512893-6e63-4e49-a534-5de733ca103e' },
        groupSlug: 'fix-auth', role: 'run', providerID: 'anthropic', modelID: 'claude', title: 'Fix auth',
      }),
    });
    const lane1 = laneMeta('lane-1');
    const lane2 = laneMeta('lane-2');
    const child = { ...session('lane-1-child'), parentID: 'lane-1', directory: '/wt/feat' };
    const metaBySession = new Map<string, SessionSidebarActivityItem['secondaryMeta']>([
      ['lane-1', { projectLabel: 'repo', branchLabel: 'main' }],
      ['lane-2', { projectLabel: 'repo', branchLabel: 'main' }],
      ['lane-1-child', { projectLabel: 'docs', branchLabel: 'docs/api' }],
    ]);
    const input = args([]);
    input.detailedZoneRows = true;
    input.runIndex = buildMultiRunIndex([lane1, lane2], () => '/repo');
    const runKey = [...input.runIndex.runs.keys()][0] ?? '';
    input.workEntries = sessionWorks([
      timelineItem('lane-1', {
        node: { session: lane1, children: [{ session: child, children: [], worktree: null }], worktree: null },
        getSecondaryMeta: (id) => metaBySession.get(id) ?? null,
      }),
      timelineItem('lane-2', {
        node: { session: lane2, children: [], worktree: null },
        getSecondaryMeta: (id) => metaBySession.get(id) ?? null,
      }),
    ]);
    input.expandedParents = new Set([runExpansionKey('timeline-mixed', runKey), 'mixed-compact:active:lane-1']);

    const rows = buildSessionSidebarRowModel(input).rows;
    const childRow = rows.find((row) => row.kind === 'session' && row.node.session.id === 'lane-1-child');
    expect(childRow?.kind === 'session' ? childRow.secondaryMeta : null).toEqual({ projectLabel: 'docs', branchLabel: 'docs/api' });
  });
});

const originalHomeInfo = opencodeClient.getFilesystemHomeInfo;
opencodeClient.getFilesystemHomeInfo = async () => ({
  home: '/home',
  canonicalChatsRoot: '/home/.config/openchamber/chats',
  canonicalLegacyChatsRoot: '/home/.config/openchamber/chats',
});
await ensureChatsRootDirectory();
opencodeClient.getFilesystemHomeInfo = originalHomeInfo;

describe('the Pages section', () => {
  const pages = [{ id: 'source-board', open: false }, { id: 'scheduled', open: true }, { id: 'archive', open: false }, { id: 'guest:notes', open: false }];

  test('lists each page in its order under its caption, with the open one marked, and stays out of selection', () => {
    const input = args([project([group([node('s1')])])]);
    input.blocks = [{ kind: 'pages', pages }, { kind: 'projects' }];
    const model = buildSessionSidebarRowModel(input);
    expect(model.rows[0]).toMatchObject({ kind: 'activity-header', activityKey: 'pages', collapsed: false });
    const pageRows = model.rows.filter((row) => row.kind === 'page');
    expect(pageRows.map((row) => [row.pageId, row.open])).toEqual([['source-board', false], ['scheduled', true], ['archive', false], ['guest:notes', false]]);
    expect(model.rows.slice(1, 5).every((row) => row.kind === 'page')).toBe(true);
    expect(model.selectionEntries.map((entry) => entry.id)).toEqual(['s1']);
  });

  test('collapsed, it keeps its caption only', () => {
    const input = args([]);
    input.blocks = [{ kind: 'pages', pages }];
    input.collapsedActivities = new Set(['pages']);
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows[0]).toMatchObject({ kind: 'activity-header', activityKey: 'pages', collapsed: true });
    expect(rows.some((row) => row.kind === 'page')).toBe(false);
  });

  test('with no page it draws nothing', () => {
    const input = args([project([group([node('s1')])])]);
    input.blocks = [{ kind: 'pages', pages: [] }, { kind: 'projects' }];
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.some((row) => row.kind === 'page' || (row.kind === 'activity-header' && row.activityKey === 'pages'))).toBe(false);
  });

  test('a sidebar with pages and no work still shows its empty state', () => {
    const input = args([]);
    input.blocks = [{ kind: 'pages', pages }, { kind: 'projects' }];
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.at(-1)).toMatchObject({ kind: 'empty', emptyKind: 'sidebar' });
  });

  test('with no projects, the way to add one stays below Chats', () => {
    const input = { ...args([]), chatGroup: group([node('chat')]) };
    input.blocks = [{ kind: 'pages', pages }, { kind: 'chats' }, { kind: 'no-projects' }];
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.some((row) => row.kind === 'activity-header' && row.activityKey === 'chats')).toBe(true);
    expect(rows.filter((row) => row.kind === 'empty')).toMatchObject([{ emptyKind: 'sidebar' }]);
    expect(rows.at(-1)).toMatchObject({ kind: 'empty' });
  });

  test('a search lists matches only, without the pages', () => {
    const input = args([project([group([node('s1')])])]);
    input.blocks = [{ kind: 'pages', pages }, { kind: 'projects' }];
    input.mode = 'search';
    input.contentSearchResults = [];
    const rows = buildSessionSidebarRowModel(input).rows;
    expect(rows.some((row) => row.kind === 'page' || (row.kind === 'activity-header' && row.activityKey === 'pages'))).toBe(false);
  });
});

describe('date headings in the list by time', () => {
  const today = new Date(2026, 10, 25).getTime();
  const at = (month: number, day: number, year = 2026): number => new Date(year, month - 1, day, 12).getTime();
  type Activity = number | 'lead' | 'unstarted';
  const activityOf = (value: Activity): SessionSidebarTimelineEntry['activity'] => (
    value === 'lead' || value === 'unstarted' ? { kind: value } : { kind: 'active', at: value }
  );
  const dated = (id: string, activity: Activity, overrides: Partial<SessionSidebarActivityItem> = {}): SessionSidebarTimelineEntry => (
    { kind: 'session', item: timelineItem(id, overrides), activity: activityOf(activity) }
  );
  const worktreeWork = (id: string, sessions: SessionNode[], activity: Activity): SessionSidebarTimelineEntry => ({
    kind: 'group', groupKey: `project-a:worktree:/${id}`, projectId: 'project-a', activity: activityOf(activity),
    group: group(sessions, {
      id: `worktree:/${id}`, label: id, branch: id, isMain: false, directory: `/${id}`, folderScopeKey: `/${id}`,
      worktree: { path: `/${id}`, projectDirectory: '/repo', branch: id, label: id },
    }),
  });
  const timeline = (entries: SessionSidebarTimelineEntry[], change?: (input: SessionSidebarRowModelArgs) => void) => {
    const input = args([project([group([])])]);
    input.timeEntries = entries;
    input.timelineTodayStart = today;
    change?.(input);
    return buildSessionSidebarRowModel(input);
  };
  const outline = (model: ReturnType<typeof buildSessionSidebarRowModel>) => model.rows.flatMap((row) => {
    switch (row.kind) {
      case 'activity-header': return [`zone:${row.activityKey}`];
      case 'date-header': return [row.day ? `${row.day.relation}:${row.day.dayKey}` : 'no sessions'];
      case 'session': return [`${row.node.session.id}@${row.depth}`];
      case 'run': return [`run:${row.laneNodes.map((lane) => lane.session.id).join('+')}`];
      case 'group-header': return [`work:${row.group.label}`];
      default: return [];
    }
  });

  test('heads each day once, newest first, with no heading for a day without work', () => {
    const model = timeline([
      dated('a', at(11, 25)), dated('b', today + 1),
      dated('c', at(11, 24)),
      dated('d', at(3, 3)), worktreeWork('archived', [], at(3, 3)),
      dated('e', at(12, 31, 2025)),
    ]);
    expect(outline(model)).toEqual([
      'zone:timeline',
      'today:2026-11-25', 'a@0', 'b@0',
      'yesterday:2026-11-24', 'c@0',
      'date:2026-03-03', 'd@0', 'work:archived',
      'date:2025-12-31', 'e@0',
    ]);
    const days = model.rows.flatMap((row) => (row.kind === 'date-header' ? [row.day?.sameYear] : []));
    expect(days).toEqual([true, true, true, false]);
    expect(new Set(model.rows.map((row) => row.key)).size).toBe(model.rows.length);
  });

  test('what leads the list stays above the first day, and works with no session yet trail under their own heading', () => {
    const model = timeline([
      dated('pinned', 'lead'), worktreeWork('space', [], 'lead'),
      dated('a', at(11, 25)),
      dated('old', at(1, 2)),
      worktreeWork('fresh', [], 'unstarted'), worktreeWork('stopped', [], 'unstarted'),
    ]);
    expect(outline(model)).toEqual([
      'zone:timeline', 'pinned@0', 'work:space',
      'today:2026-11-25', 'a@0',
      'date:2026-01-02', 'old@0',
      'no sessions', 'work:fresh', 'work:stopped',
    ]);
  });

  test('a work ordered above an older day stays under the day above it', () => {
    expect(outline(timeline([dated('c', at(11, 24)), dated('a', at(11, 25)), dated('d', at(3, 3))]))).toEqual([
      'zone:timeline', 'yesterday:2026-11-24', 'c@0', 'a@0', 'date:2026-03-03', 'd@0',
    ]);
  });

  test('subagent sessions stay under their parent\'s day, and the tree lines end with it', () => {
    const parent = (): SessionNode => ({ session: session('parent'), children: [{ session: session('child', 'parent'), children: [], worktree: null }], worktree: null });
    const entries = [dated('parent', at(11, 25), { node: parent() }), dated('q', at(11, 24))];
    const shown = timeline(entries, (input) => {
      input.expandedParents = new Set(['mixed-compact:active:parent']);
    });
    expect(outline(shown)).toEqual(['zone:timeline', 'today:2026-11-25', 'parent@0', 'child@1', 'yesterday:2026-11-24', 'q@0']);
    const child = shown.rows.find((row) => row.kind === 'session' && row.node.session.id === 'child');
    expect(child?.treeGuides).toEqual([{ level: 1, end: true }]);
    expect(shown.rows.filter((row) => row.kind === 'date-header').every((row) => row.treeGuides === undefined)).toBe(true);

    const hidden = timeline(entries, (input) => {
      input.expandedParents = new Set(['mixed-compact:active:parent']);
      input.showSubagentSessions = false;
    });
    expect(outline(hidden)).toEqual(['zone:timeline', 'today:2026-11-25', 'parent@0', 'yesterday:2026-11-24', 'q@0']);
  });

  test('the lanes of a run stay together under the day of the newest one', () => {
    const lanes = ['lane-1', 'lane-2'];
    const model = timeline([dated('lane-1', at(11, 25)), dated('x', at(11, 24)), dated('lane-2', at(11, 23))], (input) => {
      input.runIndex = buildMultiRunIndex(lanes.map((id) => ({
        ...session(id),
        metadata: withMultiRunMembership({}, {
          version: 1, sessionID: id, group: { kind: 'id', id: '9f512893-6e63-4e49-a534-5de733ca103e' },
          groupSlug: 'fix-auth', role: 'run', providerID: 'anthropic', modelID: 'claude', title: 'Fix auth',
        }),
      })), () => '/repo');
    });
    expect(outline(model)).toEqual(['zone:timeline', 'today:2026-11-25', 'run:lane-1+lane-2', 'yesterday:2026-11-24', 'x@0']);
  });

  test('only the list by time is headed by day: Pinned, In work, a custom section and search are not', () => {
    const model = timeline([dated('a', at(11, 25)), dated('c', at(11, 24))], (input) => {
      input.pinnedItems = [timelineItem('pinned')];
      input.workEntries = sessionWorks([timelineItem('working')]);
      input.blocks = [
        { kind: 'pinned' }, { kind: 'work' },
        { kind: 'custom', id: 'mine', name: 'Mine', entries: sessionWorks([timelineItem('custom')]), hideWhenEmpty: false, preview: false },
        { kind: 'projects' },
      ];
    });
    expect(outline(model)).toEqual([
      'zone:pinned', 'pinned@0', 'zone:work', 'working@0', 'zone:section:mine', 'custom@0',
      'zone:timeline', 'today:2026-11-25', 'a@0', 'yesterday:2026-11-24', 'c@0',
    ]);
    const searched = timeline([dated('a', at(11, 25))], (input) => {
      input.mode = 'search';
      input.contentSearchResults = [];
    });
    expect(searched.rows.some((row) => row.kind === 'date-header')).toBe(false);
    const collapsed = timeline([dated('a', at(11, 25))], (input) => {
      input.collapsedActivities = new Set(['timeline']);
    });
    expect(outline(collapsed)).toEqual(['zone:timeline']);
  });

  test('a day heading is not selectable or sticky, so Shift and select-all run across days', () => {
    const model = timeline([dated('a', at(11, 25)), dated('c', at(11, 24)), dated('d', at(3, 3))]);
    expect(model.selectionEntries.map((entry) => `${entry.id}:${entry.scopeKey}`))
      .toEqual(['a:activity:timeline', 'c:activity:timeline', 'd:activity:timeline']);
    expect(deriveSessionRowBulkSelectAll(model.selectionEntries, model.selectionDescendantIds, 'activity:timeline')?.ids).toEqual(['a', 'c', 'd']);
    expect(model.stickyHeaders.map((header) => `${header.kind}:${header.id}`)).toEqual(['activity:timeline']);
  });

  test('a worktree archived today stays under Today above a subagent whose parent is gone', () => {
    // `orphan` is a subagent whose parent is not loaded, so it shows as a top-level row;
    // `kid` nests under `root`. The worktree's only session was active today and is archived.
    const kid = session('kid', 'root');
    const orphan = session('orphan', 'gone');
    const rootNode: SessionNode = { session: session('root'), children: [{ session: kid, children: [], worktree: null }], worktree: null };
    const wt = group([], {
      id: 'worktree:/wt', label: 'wt', branch: 'wt', isMain: false, directory: '/wt', folderScopeKey: '/wt',
      worktree: { path: '/wt', projectDirectory: '/repo', branch: 'wt', label: 'wt' },
    });
    const workIndex = buildSidebarWorkIndex([project([group([{ session: orphan, children: [], worktree: null }, rootNode]), wt])]);
    const values = new Map([['wt-old', at(11, 25)], ['orphan', at(11, 24)], ['root', at(11, 20)], ['kid', at(11, 19)]]);
    const orderValueOf = (entry: Session): number => values.get(entry.id) ?? 0;
    const orderedSessions = [orphan, rootNode.session, kid];
    const known = new Set([...orderedSessions.map((entry) => entry.id), 'wt-old']);
    const archive = buildWorktreeArchiveAnchors({
      groupWorks: workIndex.groupWorks,
      archivedSessions: [{ ...session('wt-old'), directory: '/wt' }],
      orderedSessions,
      orderValueOf,
      isPinned: () => false,
      isTopLevel: (entry) => !(entry.parentID && known.has(entry.parentID)),
    });
    const entries = buildTimelineEntries({
      orderedSessions,
      workIndex,
      archive,
      include: () => true,
      isExcluded: () => false,
      isLiveSpace: () => false,
      orderValueOf,
      isPinned: () => false,
      rootDrafts: [],
      toWorkEntries: (refs) => refs.map((ref): SessionSidebarWorkEntry => (ref.kind === 'group'
        ? { kind: 'group', groupKey: ref.key, projectId: ref.projectId, group: ref.group }
        : { kind: 'session', item: timelineItem(ref.rootSessionId, ref.rootSessionId === 'root' ? { node: rootNode } : {}) })),
    });
    const model = timeline([...entries], (input) => {
      input.expandedParents = new Set(['mixed-compact:active:root']);
    });
    expect(outline(model)).toEqual([
      'zone:timeline',
      'today:2026-11-25', 'work:wt',
      'yesterday:2026-11-24', 'orphan@0',
      'date:2026-11-20', 'root@0', 'kid@1',
    ]);
  });

  test('a subagent whose parent is gone, promoted today, gets Today above yesterday\'s root', () => {
    // The lifecycle order compares the orphan with a root by their baseline times (Nov 23 and
    // Nov 24), so it sorts the orphan below the root although it was active today.
    resetSessionOrdering();
    const dayAt = (id: string, day: number, parentID?: string): Session => ({ ...session(id, parentID), time: { created: at(11, day), updated: at(11, day) } });
    const orphan = dayAt('orphan', 23, 'gone');
    const root = dayAt('root', 24);
    const kid = dayAt('kid', 24, 'root');
    const ranks = new Map([['orphan', at(11, 25)]]);
    const orderedSessions = orderSessionsByLifecycleScopes([orphan, root, kid], new Set(), ranks);
    expect(orderedSessions.map((entry) => entry.id)).toEqual(['root', 'kid', 'orphan']);
    const rootNode: SessionNode = { session: root, children: [{ session: kid, children: [], worktree: null }], worktree: null };
    const workIndex = buildSidebarWorkIndex([project([group([rootNode, { session: orphan, children: [], worktree: null }])])]);
    const orderValueOf = (entry: Session): number => getSessionLifecycleOrderValue(entry, ranks);
    const entries = buildTimelineEntries({
      orderedSessions,
      workIndex,
      archive: buildWorktreeArchiveAnchors({
        groupWorks: workIndex.groupWorks, archivedSessions: [], orderedSessions, orderValueOf, isPinned: () => false, isTopLevel: (entry) => entry.id !== 'kid',
      }),
      include: () => true,
      isExcluded: () => false,
      isLiveSpace: () => false,
      orderValueOf,
      isPinned: () => false,
      rootDrafts: [],
      toWorkEntries: (refs) => refs.map((ref): SessionSidebarWorkEntry => ({
        kind: 'session',
        item: timelineItem(ref.kind === 'session' ? ref.rootSessionId : ref.key, ref.kind === 'session' && ref.rootSessionId === 'root' ? { node: rootNode } : {}),
      })),
    });
    const model = timeline([...entries], (input) => {
      input.expandedParents = new Set(['mixed-compact:active:root']);
    });
    expect(outline(model)).toEqual([
      'zone:timeline',
      'today:2026-11-25', 'orphan@0',
      'yesterday:2026-11-24', 'root@0', 'kid@1',
    ]);
  });

  test('at midnight today becomes yesterday under the same row key', () => {
    const entries = [dated('a', at(11, 25)), dated('c', at(11, 24))];
    const before = timeline(entries);
    const after = timeline(entries, (input) => {
      input.timelineTodayStart = new Date(2026, 10, 26).getTime();
    });
    expect(outline(after)).toEqual(['zone:timeline', 'yesterday:2026-11-25', 'a@0', 'date:2026-11-24', 'c@0']);
    const keys = (model: typeof before) => model.rows.flatMap((row) => (row.kind === 'date-header' ? [row.key] : []));
    expect(keys(after)).toEqual(keys(before));
  });
});
