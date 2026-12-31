import { expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { parseNodeMarks } from '@/lib/locations/nodes-store';
import { createProjectIdFromPath } from '@/lib/projectId';
import { EMPTY_SIDEBAR_SECTION_FILTER, type SidebarWorkFacts } from '@/lib/sidebarSections';
import { machineSidebarsOf } from '../list/machineProjects';
import type { SessionSidebarWorkEntry } from '../sessionSidebarRowModel';
import type { SidebarWorkRef } from '../works/sidebarWorks';
import { buildSidebarBlocks, resolveComputersMembership, resolveSidebarComputer } from './sidebarComputers';

const ID = 'a1b2c3d4e5f6';
const here = (path: string) => createProjectIdFromPath(`/nodes/${ID}${path}`);
const ref = (id: string, projectId: string): SidebarWorkRef => ({ kind: 'session', key: `session:${id}`, projectId, rootSessionId: id });
const factsOf = (work: SidebarWorkRef): SidebarWorkFacts => ({
  kind: 'session', inWorktree: false, projectId: work.projectId, folderId: null, pins: [], inWork: false, done: false, running: true, needsAnswer: false,
  unread: false, failed: false, looksDone: false, waitingOnYou: false, hasPr: false, hasIssue: false, hasTrackerItem: false, hasPlan: false, planKnown: false, hasGoal: false, lastActivityAt: 0, texts: [], lead: false, scheduled: false,
});
const ownSection = (id: string, projectIds: string[]) => ({
  kind: 'custom', id, name: id, grouping: 'project', filter: { ...EMPTY_SIDEBAR_SECTION_FILTER, projectIds }, claims: true, hideWhenEmpty: false,
});

test("each machine's projects and pinned sessions are listed under its own heading, in its own sections", () => {
  const marks = parseNodeMarks([{
    id: ID, name: 'island', state: 'complete', reach: 'online', hubName: 'desk',
    sidebar: { sections: [ownSection('Clients', ['there-notes']), ownSection('Empty', []), { kind: 'builtin', id: 'pinned' }, { kind: 'builtin', id: 'projects' }], hiddenSections: [] },
    projects: [
      { projectId: 'there-app', directory: `/nodes/${ID}/srv/app`, path: '/srv/app', hubProjectDirectory: '/Users/me/app' },
      { projectId: 'there-notes', directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' },
    ],
  }]) ?? [];
  const [machine] = machineSidebarsOf(new Map(marks.map((mark) => [mark.id, mark])));
  const computers = machine ? [resolveSidebarComputer(machine, { work: false, keepWorkInPlace: true, keepPinnedInPlace: true })] : [];
  const pinned = [ref('local', 'app'), ref('remote', here('/srv/app'))];
  const sections = [{ kind: 'pinned' as const, claims: false }, { kind: 'projects' as const }];
  const membership = resolveComputersMembership({
    sections, computers, projectIds: new Set(['app', here('/srv/app'), here('/srv/notes')]),
    candidates: { pinned, work: [], all: pinned }, isPinned: () => true,
    computerOf: (work) => (work.projectId === 'app' ? null : ID), factsOf, now: 0,
  });
  const blocks = buildSidebarBlocks({
    sections, computers, membership, chatGroups: new Map(), entriesById: new Map(), pages: [], focusPending: undefined, noProjects: false,
    names: { hub: 'desk', machine: 'unnamed', chats: 'Chats', pinned: 'Pinned', work: 'In work', projects: 'Projects' },
  });

  expect(membership.pinned).toEqual([ref('local', 'app')]);
  expect(membership.custom.get(`${ID}/pinned`)).toEqual([ref('remote', here('/srv/app'))]);
  expect(blocks).toEqual([
    { kind: 'computer', nodeId: null, name: 'desk' },
    { kind: 'pinned' },
    { kind: 'projects', excludedProjectIds: new Set([here('/srv/app'), here('/srv/notes')]) },
    { kind: 'computer', nodeId: ID, name: 'island' },
    { kind: 'project-group', id: `${ID}/Clients`, name: 'Clients', projectIds: [here('/srv/notes')], hideWhenEmpty: true, preview: false },
    { kind: 'project-group', id: `${ID}/Empty`, name: 'Empty', projectIds: [], hideWhenEmpty: true, preview: false },
    { kind: 'pinned', machine: { id: `${ID}/pinned`, nodeId: ID, name: 'Pinned', entries: [] } },
    { kind: 'project-group', id: `${ID}/projects`, name: 'Projects', projectIds: [here('/srv/app')], hideWhenEmpty: true, preview: false },
  ]);
});

test('workstreams section follows saved sidebar order and stays visible when empty', () => {
  const session: Session = {
    id: 'work-session', title: 'work-session', directory: '/app', projectID: 'app', cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  const entry: SessionSidebarWorkEntry = {
    kind: 'session',
    item: { node: { session, children: [], worktree: null }, projectId: 'app', groupDirectory: '/app', secondaryMeta: null },
  };
  type TestSection = { kind: 'pinned'; claims: boolean } | { kind: 'workstreams'; claims: boolean } | { kind: 'projects' };
  const membership = (sections: TestSection[]) => resolveComputersMembership({
    sections, computers: [], projectIds: new Set(['app']), candidates: { pinned: [], work: [], all: [] },
    isPinned: () => false, computerOf: () => null, factsOf, now: 0,
  });
  const build = (sections: TestSection[], workstreams?: { id: string; name: string; entries: SessionSidebarWorkEntry[] }[]) => {
    const props: Parameters<typeof buildSidebarBlocks>[0] = {
      sections, computers: [], membership: membership(sections), chatGroups: new Map(), entriesById: new Map(),
      pages: [], focusPending: undefined, noProjects: false,
      names: { hub: 'desk', machine: 'unnamed', chats: 'Chats', pinned: 'Pinned', work: 'In work', projects: 'Projects' },
    };
    if (workstreams !== undefined) props.workstreams = workstreams;
    return buildSidebarBlocks(props).map((block) => block.kind === 'workstreams' ? `workstreams:${block.workstreams.map((workstream) => `${workstream.name}:${workstream.entries.length}`).join(',')}` : block.kind);
  };
  const beforeProjects: TestSection[] = [{ kind: 'pinned', claims: false }, { kind: 'workstreams', claims: false }, { kind: 'projects' }];
  expect(build(beforeProjects, [{ id: 'w1', name: 'Release', entries: [entry] }])).toEqual(['pinned', 'workstreams:Release:1', 'projects']);
  expect(build(beforeProjects, [])).toEqual(['pinned', 'workstreams:', 'projects']);
  const beforePinned: TestSection[] = [{ kind: 'workstreams', claims: false }, { kind: 'pinned', claims: false }, { kind: 'projects' }];
  expect(build(beforePinned, [])).toEqual(['workstreams:', 'pinned', 'projects']);
  expect(build([{ kind: 'pinned', claims: false }, { kind: 'projects' }])).toEqual(['pinned', 'projects']);
});

test('machine section excludes projects by machine-local ID and follows live turns', () => {
  const marks = parseNodeMarks([{
    id: ID, name: 'island', state: 'complete', reach: 'online',
    sidebar: { sections: [{
      ...ownSection('Idle', []),
      grouping: 'time',
      filter: { exclude: { projectIds: ['there-notes'], states: ['running'] } },
    }], hiddenSections: [] },
    projects: [
      { projectId: 'there-app', directory: `/nodes/${ID}/srv/app`, path: '/srv/app' },
      { projectId: 'there-notes', directory: `/nodes/${ID}/srv/notes`, path: '/srv/notes' },
    ],
  }]) ?? [];
  const computers = machineSidebarsOf(new Map(marks.map((mark) => [mark.id, mark])))
    .map((machine) => resolveSidebarComputer(machine, { work: true, keepWorkInPlace: true, keepPinnedInPlace: true }));
  const app = ref('app', here('/srv/app'));
  const notes = ref('notes', here('/srv/notes'));
  const resolve = (running: boolean) => resolveComputersMembership({
    sections: [], computers, projectIds: new Set([here('/srv/app'), here('/srv/notes')]),
    candidates: { pinned: [], work: [app, notes], all: [app, notes] },
    isPinned: () => false, computerOf: () => ID,
    factsOf: (work) => ({ ...factsOf(work), running: running && work === app }),
    now: 0,
  });

  expect(resolve(false).custom.get(`${ID}/Idle`)).toEqual([app]);
  expect(resolve(true).custom.get(`${ID}/Idle`)).toEqual([]);
  expect(resolve(true).custom.get(`${ID}/work`)).toEqual([app, notes]);
  expect(resolve(false).custom.get(`${ID}/Idle`)).toEqual([app]);
});
