import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { installHookTestDom } from '../test-utils/testDom';
import { EMPTY_PROJECT_CONTEXT_ENTRY, useProjectContextStore } from '@/stores/useProjectContextStore';
import { fetchMachineProjectPlanSessions, resolveProjectContextId, type ProjectRef } from '@/lib/projectContextApi';
import { createProjectIdFromPath } from '@/lib/projectId';
import { EMPTY_SIDEBAR_SECTION_FILTER, matchesSidebarSectionFilter, type SidebarSectionFilter } from '@/lib/sidebarSections';
import type { Session } from '@/lib/opencode/model';
import { buildSidebarWorkFacts, EMPTY_SIDEBAR_LIVE_FACTS } from './workFacts';

import { useSidebarPlanSessions } from './useSidebarLiveFacts';
import { useSidebarPlanKnownProjects } from '@/hooks/useSidebarMachinePlans';
const project: ProjectRef = { id: 'sidebar-project', path: '/fixture/project' };
const projects: readonly ProjectRef[] = [project];
const disabledProjects: readonly ProjectRef[] = [];
const contextId = resolveProjectContextId(project);
const linkedPlan = {
  id: 'plan', file: 'plan.md', title: 'Plan', createdAt: 1, pinned: false,
  session: { sessionId: 'session', linkedAt: 1 },
};
const session: Session = {
  id: 'session', projectID: 'p', directory: project.path, title: 'Work', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2 },
};
const notPlan: SidebarSectionFilter = { ...EMPTY_SIDEBAR_SECTION_FILTER,
  exclude: { ...EMPTY_SIDEBAR_SECTION_FILTER, links: ['plan'] } };
let dom: ReturnType<typeof installHookTestDom>;
let root: ReturnType<typeof createRoot>;
type PlanFacts = { sessionIds: ReturnType<typeof useSidebarPlanSessions>; knownProjectIds: ReturnType<typeof useSidebarPlanKnownProjects> };
let result: PlanFacts;

function Harness({ covered = projects }: { covered?: readonly ProjectRef[] }) {
  result = { sessionIds: useSidebarPlanSessions(covered), knownProjectIds: useSidebarPlanKnownProjects(covered) };
  return null;
}

const matchesNotPlan = (projectId: string | null = project.id) => matchesSidebarSectionFilter(notPlan,
  buildSidebarWorkFacts({ kind: 'session', key: 'session:session', rootSessionId: session.id, projectId }, {
    sessionById: new Map([[session.id, session]]), childrenMap: new Map(), runKeyBySessionId: new Map(),
    live: EMPTY_SIDEBAR_LIVE_FACTS, planSessionIds: result.sessionIds, planKnownProjectIds: result.knownProjectIds, folderByMember: new Map(), doneHintEnabled: true,
  }), 3);

async function setEntry(overrides: Partial<typeof EMPTY_PROJECT_CONTEXT_ENTRY>) {
  await act(async () => {
    useProjectContextStore.setState({
      entries: { [contextId]: { ...EMPTY_PROJECT_CONTEXT_ENTRY, ...overrides } },
    });
  });
}

beforeEach(async () => {
  useProjectContextStore.setState({ entries: { [contextId]: { ...EMPTY_PROJECT_CONTEXT_ENTRY, loading: true } } });
  dom = installHookTestDom();
  root = createRoot(dom.container);
  await act(async () => { root.render(<Harness />); });
});

afterEach(async () => {
  try {
    await act(async () => { root.unmount(); });
  } finally {
    useProjectContextStore.setState({ entries: {} });
    dom.restore();
  }
});

test('pending and initially failed projects do not match Not Plan', async () => {
  expect([...result.knownProjectIds]).toEqual([]);
  expect(matchesNotPlan()).toBe(false);
  await setEntry({ error: 'offline' });
  expect(matchesNotPlan()).toBe(false);
});

test('a successful empty snapshot uses the sidebar ID and survives a failed refresh', async () => {
  await setEntry({ loaded: true, plansLoaded: true });
  expect(contextId).not.toBe(project.id);
  expect([...result.knownProjectIds]).toEqual([project.id]);
  expect(result.knownProjectIds.has(contextId)).toBe(false);
  expect(matchesNotPlan()).toBe(true);
  expect(matchesNotPlan(null)).toBe(false);
  expect(matchesNotPlan('unrelated-project')).toBe(false);
  await setEntry({ loaded: true, plansLoaded: true, loading: true });
  expect(matchesNotPlan()).toBe(true);
  await setEntry({ loaded: true, plansLoaded: true, error: 'offline' });
  expect(matchesNotPlan()).toBe(true);
});

test('linked plans stay excluded during refresh and refresh failure', async () => {
  await setEntry({ loaded: true, plansLoaded: true, plans: [linkedPlan] });
  expect([...result.sessionIds]).toEqual(['session']);
  expect(matchesNotPlan()).toBe(false);
  await setEntry({ loaded: true, plansLoaded: true, loading: true, plans: [linkedPlan] });
  expect(matchesNotPlan()).toBe(false);
  await setEntry({ loaded: true, plansLoaded: true, error: 'offline', plans: [linkedPlan] });
  expect([...result.knownProjectIds]).toEqual([project.id]);
  expect([...result.sessionIds]).toEqual(['session']);
  expect(matchesNotPlan()).toBe(false);
});

test('disabling covered projects clears facts without clearing cached entries', async () => {
  await setEntry({ loaded: true, plansLoaded: true, plans: [linkedPlan] });
  const cachedEntries = useProjectContextStore.getState().entries;
  await act(async () => { root.render(<Harness covered={disabledProjects} />); });
  expect([...result.knownProjectIds]).toEqual([]);
  expect([...result.sessionIds]).toEqual([]);
  expect(useProjectContextStore.getState().entries).toBe(cachedEntries);
});

test('a project loaded by a note or todo write does not match Not Plan, and the sidebar reads its plans', async () => {
  const requested: { id: string; force: boolean }[] = [];
  const realLoad = useProjectContextStore.getState().load;
  useProjectContextStore.setState({ load: async (target, options) => { requested.push({ id: target.id, force: options?.force === true }); } });
  try {
    await act(async () => { root.unmount(); });
    await setEntry({ loaded: true });
    root = createRoot(dom.container);
    await act(async () => { root.render(<Harness />); });
    expect([...result.knownProjectIds]).toEqual([]);
    expect(matchesNotPlan()).toBe(false);
    await act(async () => { await Promise.resolve(); });
    expect(requested).toEqual([{ id: project.id, force: true }]);
    await setEntry({ loaded: true, plansLoaded: true });
    expect(matchesNotPlan()).toBe(true);
  } finally {
    useProjectContextStore.setState({ load: realLoad });
  }
});

test('Not Plan uses the owning machine’s complete project snapshot', async () => {
  const nodeId = '0123456789ab';
  const remote = { id: 'machine-project', path: `/nodes/${nodeId}${project.path}` };
  const remoteSession = { ...session, directory: remote.path };
  const withoutPlan = { ...remoteSession, id: 'without-plan' };
  const context = {
    sessionById: new Map([[session.id, remoteSession], [withoutPlan.id, withoutPlan]]),
    childrenMap: new Map(), runKeyBySessionId: new Map(), live: EMPTY_SIDEBAR_LIVE_FACTS,
    planSessionIds: new Set([session.id, withoutPlan.id]),
    planKnownProjectIds: new Set([remote.id]), folderByMember: new Map(), doneHintEnabled: true,
  };
  const matches = (id: string, snapshot?: { nodeId: string; sessionIds: ReadonlySet<string> }) => matchesSidebarSectionFilter(notPlan,
    buildSidebarWorkFacts({ kind: 'session', key: `session:${id}`, rootSessionId: id, projectId: remote.id }, {
      ...context, machinePlans: new Map(snapshot ? [[remote.id, snapshot]] : []),
    }), 3);
  const fetchSpy = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ plans: [] }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ plans: [], sharedPlansError: 'unavailable' }))
    .mockResolvedValueOnce(Response.json({ plans: [linkedPlan], sharedPlansError: null }))
    .mockResolvedValueOnce(Response.json({ plans: [] }));
  const { signal } = new AbortController();
  try {
    expect(matches(session.id)).toBe(false);
    expect(matches(withoutPlan.id)).toBe(false);
    await expect(fetchMachineProjectPlanSessions(remote, signal)).rejects.toThrow();
    await expect(fetchMachineProjectPlanSessions(remote, signal)).rejects.toThrow();
    const sessionIds = await fetchMachineProjectPlanSessions(remote, signal);
    expect(matches(session.id, { nodeId, sessionIds })).toBe(false);
    expect(matches(withoutPlan.id, { nodeId, sessionIds })).toBe(true);
    expect(matches(withoutPlan.id, { nodeId: 'abcdef012345', sessionIds })).toBe(false);
    expect(matches(session.id, { nodeId, sessionIds: await fetchMachineProjectPlanSessions(remote, signal) })).toBe(true);
    for (const [input] of fetchSpy.mock.calls) {
      const url = new URL(String(input), 'http://fixture.test');
      expect(url.pathname).toBe(`/api/project-context/${createProjectIdFromPath(project.path)}`);
      expect(url.searchParams.get('directory')).toBe(remote.path);
    }
  } finally {
    fetchSpy.mockRestore();
  }
});
