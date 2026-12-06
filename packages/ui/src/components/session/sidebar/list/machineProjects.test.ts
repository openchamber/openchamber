import { describe, expect, test } from 'bun:test';
import { parseNodeMarks, type NodeMark } from '@/lib/locations/nodes-store';
import type { Session } from '@/lib/opencode/model';
import { createProjectIdFromPath } from '@/lib/projectId';
import { buildSessionSidebarRowModel, sidebarSectionActivityKey, type SessionSidebarTimelineEntry } from '../sessionSidebarRowModel';
import { createSessionOwnershipIndex } from '../sessions/sessionOwnership';
import { machineSectionBlockId, machineSectionsOf, machineWorksOf, placeMachineSections, unmatchedMachineProjects, withMachineSectionsCollapsedByDefault } from './machineProjects';
import { buildSidebarSessionProjection } from './sessionCollection';
import { buildKnownSessionDirectories } from './sessionListDirectories';

const ISLAND = 'a1b2c3d4e5f6';
const ATTIC = '0f0f0f0f0f0f';

const node = (id: string, name: string, projects: NodeMark['projects']): NodeMark => ({
  id, name, serverId: null, state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null, projects,
});
const project = (id: string, path: string, hubProjectDirectory: string | null): NodeMark['projects'][number] => ({
  directory: `/nodes/${id}${path}`, path, name: path.split('/').pop() ?? '', identity: null, hubProjectDirectory, hubProjectDirectories: hubProjectDirectory ? [hubProjectDirectory] : [], worktrees: [], chosenWorktrees: [],
});

const nodes = new Map([
  [ATTIC, node(ATTIC, 'attic', [project(ATTIC, '/srv/app', '/Users/me/app')])],
  [ISLAND, node(ISLAND, 'island', [
    project(ISLAND, '/home/me/app', '/Users/me/app/'),
    project(ISLAND, '/home/me/tool', null),
    project(ISLAND, '/home/me/gone', '/Users/me/closed'),
  ])],
]);
const hubRoots = new Set(['/Users/me/app']);

describe('machine projects in the sidebar', () => {
  test('a matched project is a work under the hub project, ordered by machine name', () => {
    const { worksByProject, ownership } = machineWorksOf(nodes, hubRoots);
    expect(worksByProject.get('/Users/me/app')).toEqual([
      { nodeId: ATTIC, name: 'attic', directory: `/nodes/${ATTIC}/srv/app`, worktree: false },
      { nodeId: ISLAND, name: 'island', directory: `/nodes/${ISLAND}/home/me/app`, worktree: false },
    ]);
    expect(ownership.find((work) => work.directory.endsWith('/tool'))?.projectDirectory).toBe(`/nodes/${ISLAND}/home/me/tool`);
  });

  test('an unmatched project, or one whose hub project is not registered, is a project of its own with the machine on it', () => {
    expect(unmatchedMachineProjects(nodes, hubRoots)).toEqual([
      { id: createProjectIdFromPath(`/nodes/${ISLAND}/home/me/tool`), path: `/nodes/${ISLAND}/home/me/tool`, label: 'tool', normalizedPath: `/nodes/${ISLAND}/home/me/tool`, machine: { nodeId: ISLAND, name: 'island' } },
      { id: createProjectIdFromPath(`/nodes/${ISLAND}/home/me/gone`), path: `/nodes/${ISLAND}/home/me/gone`, label: 'gone', normalizedPath: `/nodes/${ISLAND}/home/me/gone`, machine: { nodeId: ISLAND, name: 'island' } },
    ]);
  });

  test('a machine section keeps the projects without work and disappears when all have moved out', () => {
    const projects = [
      { id: 'local' },
      { id: 'tool', machine: { nodeId: ISLAND, name: 'island' } },
      { id: 'gone', machine: { nodeId: ISLAND, name: 'island' } },
      { id: 'busy', machine: { nodeId: ATTIC, name: 'attic' } },
    ];
    expect(machineSectionsOf(projects, (id) => id === 'gone' || id === 'busy')).toEqual([{ nodeId: ISLAND, name: 'island', projectIds: ['tool'] }]);
  });

  test('a machine section starts folded and a stored key means the user opened it', () => {
    const stored = new Set(['work', 'section:node:b']);
    const shown = withMachineSectionsCollapsedByDefault(stored, ['section:node:a', 'section:node:b']);
    expect([...shown].sort()).toEqual(['section:node:a', 'work']);
    expect(withMachineSectionsCollapsedByDefault(stored, [])).toBe(stored);
  });
});

describe('a machine project that matches no hub project, built into the sidebar', () => {
  const MACHINE = 'f0f00f5875a1';
  const machineDirectory = `/nodes/${MACHINE}/home/exedev/mh-proj`;
  const hubProjects = [{ id: 'hub-app', path: '/Users/me/app', normalizedPath: '/Users/me/app' }];
  const marks = parseNodeMarks([{
    id: MACHINE, name: 'island-sideboard', state: 'complete', conflicts: 0, reach: 'online', route: 'relay', slots: null,
    projects: [{ directory: machineDirectory, path: '/home/exedev/mh-proj', name: 'mh-proj', identity: null, hubProjectDirectory: null }],
  }]) ?? [];
  const machineNodes = new Map(marks.map((mark) => [mark.id, mark]));
  const machineSession: Session = {
    id: 'ses_machine', projectID: 'd47dbb0000000000000000000000000000000000', directory: machineDirectory, title: 'On the machine',
    cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 2 },
  };

  const sidebarRows = (sessions: Session[], stored: ReadonlySet<string>, timeEntries?: SessionSidebarTimelineEntry[]) => {
    const hubRoots = new Set(hubProjects.map((project) => project.normalizedPath));
    const projects = [...hubProjects, ...unmatchedMachineProjects(machineNodes, hubRoots)];
    const projection = buildSidebarSessionProjection({
      globalActiveSessions: sessions,
      liveSessions: [],
      knownDirectories: buildKnownSessionDirectories(hubProjects, new Map()),
      isVSCode: false,
      pinnedSessionIds: new Set(),
      sessionOrderRanks: new Map(),
    });
    const ownership = createSessionOwnershipIndex(projection.projectSessions, projects, new Map(), false, [], [], [], undefined, machineWorksOf(machineNodes, hubRoots).ownership);
    const sections = machineSectionsOf(projects, () => false);
    const blocks = placeMachineSections([{ kind: 'projects' }], sections, (section) => `On ${section.name}`);
    const projectSections = projects.map((entry) => ({
      project: entry,
      groups: [{
        id: 'root', label: entry.normalizedPath, branch: null, description: null, isMain: true, isArchivedBucket: false, worktree: null,
        directory: entry.normalizedPath, folderScopeKey: entry.normalizedPath,
        sessions: (ownership.sessionsByProject.get(entry.id) ?? []).map((session) => ({ session, children: [], worktree: null })),
      }],
    }));
    const keys = sections.map((section) => sidebarSectionActivityKey(machineSectionBlockId(section.nodeId)));
    return buildSessionSidebarRowModel({
      mode: 'normal', sections: projectSections, authoritativeSections: projectSections, chatGroup: null, foldersMap: {},
      collapsedProjects: new Set(), collapsedGroups: new Set(), collapsedFolders: new Set(),
      collapsedActivities: withMachineSectionsCollapsedByDefault(stored, keys),
      expandedParents: new Set(), visibleCountByContainer: new Map(), pinnedSessionIds: new Set(), sessionOrderIndex: new Map(),
      groupStatusByKey: new Map(), folderAuthorityByOwner: new Map(), sessionOwnerById: ownership.bySessionId,
      activeProjectId: 'hub-app', singleProjectMode: false, singleProjectId: null, showOnlyMainWorkspace: false, hideDirectoryControls: false,
      projectsCaption: true, blocks, timeEntries,
    }).rows;
  };
  const opened = new Set([sidebarSectionActivityKey(machineSectionBlockId(MACHINE))]);
  const outline = (rows: ReturnType<typeof sidebarRows>) => rows.flatMap((row) => (
    row.kind === 'activity-header' ? [`header:${row.activityKey}`]
      : row.kind === 'caption' ? [`caption:${row.label ?? row.caption}`]
      : row.kind === 'project-header' ? [`project:${row.section.project.normalizedPath}`]
        : row.kind === 'session' ? [`session:${row.node.session.id}`]
          : []
  ));

  test('its section lists the project with its session, folded until opened', () => {
    const folded = sidebarRows([machineSession], new Set()).find((row) => row.kind === 'caption' && row.label === 'On island-sideboard');
    expect(folded).toMatchObject({ collapsed: true });
    expect(folded?.kind === 'caption' ? folded.collapsedNodes?.map((node) => node.session.id) : null).toEqual(['ses_machine']);
    expect(outline(sidebarRows([machineSession], opened))).toEqual([
      'project:/Users/me/app',
      'caption:On island-sideboard', `project:${machineDirectory}`, 'session:ses_machine',
    ]);
  });

  test('with the list grouped by time the section sits under the Projects header, before the timeline', () => {
    const hubSession: Session = { ...machineSession, id: 'ses_hub', directory: '/Users/me/app', projectID: 'hub' };
    const timeline: SessionSidebarTimelineEntry[] = [{
      kind: 'session',
      activity: { kind: 'lead' },
      item: { node: { session: hubSession, children: [], worktree: null }, projectId: 'hub-app', groupDirectory: '/Users/me/app', secondaryMeta: { projectLabel: 'app', branchLabel: 'main' } },
    }];
    expect(outline(sidebarRows([machineSession, hubSession], opened, timeline))).toEqual([
      'header:timeline',
      'caption:On island-sideboard', `project:${machineDirectory}`, 'session:ses_machine',
      'session:ses_hub',
    ]);
  });

  test('with the list grouped by time and only machine projects left, the Projects header stays and its fold counts them', () => {
    expect(outline(sidebarRows([machineSession], opened, []))).toEqual([
      'header:timeline', 'caption:On island-sideboard', `project:${machineDirectory}`, 'session:ses_machine',
    ]);
    const folded = sidebarRows([machineSession], new Set([...opened, 'timeline']), []);
    const header = folded.find((row) => row.kind === 'activity-header');
    expect(header?.kind === 'activity-header' ? header.collapsedNodes?.map((node) => node.session.id) : null).toEqual(['ses_machine']);
    expect(folded).toHaveLength(1);
  });

  test('a machine project with no sessions yet still shows, so the first session can start there', () => {
    expect(outline(sidebarRows([], opened))).toEqual(['project:/Users/me/app', 'caption:On island-sideboard', `project:${machineDirectory}`]);
  });
});
