import { beforeEach, expect, spyOn, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { HostRequestError, type GuestWorkflowRunRequest, type GuestWorkflowRunsSnapshot } from '@openchamber/sdk';

import { setContextActionForwarder } from '@/lib/contextWindow/routing';
import * as miniChatWindow from '@/lib/miniChatWindow';
import type { Session } from '@/lib/opencode/model';
import { useWorkflowPanelStore } from '@/lib/workflows/panel';
import { useWorkflowRunsStore } from '@/lib/workflows/store';
import { shownContextModes } from '@/lib/workspace/zones';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { ChildStoreManager } from '@/sync/child-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { setSyncRefs } from '@/sync/sync-refs';

import { listGuestWorkflowRuns, observeGuestWorkflowRuns, openGuestWorkflowRun } from './workflows';

const sessionId = 'ses_owner';
const shownSessionId = 'ses_shown';
const session: Session = {
  id: sessionId, directory: '/tree', projectID: 'repo', title: 'Owner', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
};
const run = {
  id: 'run', parentSessionId: sessionId, directory: '/tree', name: 'Review', description: '',
  state: 'running', attempt: 1, createdAt: 1, startedAt: 2, currentPhase: 'Check', phases: ['Check'],
  agents: [{ key: 'agent', label: 'Reviewer', phase: 'Check', state: 'running', sessionId: 'ses_worker',
    startedAt: 3, preview: 'answer', replayed: true, model: 'model', error: 'agent error',
    usage: { cost: 1, input: 1, output: 1, reasoning: 1, cacheRead: 1, cacheWrite: 1 } }],
  logs: [{ at: 1, message: 'private log' }], error: 'run error', resultPreview: 'result',
  script: 'script', args: ['args'], result: 'result',
} as const;

const request = { sessionId, runId: run.id };
const directories = () => ({ frame: '/repo', visible: '/repo' });
const openRun = (target: GuestWorkflowRunRequest = request, getDirectories: () => { frame: string | null; visible: string | null } = directories) =>
  openGuestWorkflowRun(target, getDirectories, () => {});
const rejectionCode = async (call: Promise<unknown>) => {
  try {
    await call;
    return null;
  } catch (error) {
    if (error instanceof HostRequestError) return error.code;
    throw error;
  }
};

beforeEach(() => {
  const stores = new ChildStoreManager();
  setSyncRefs(OpenCode.make({ baseUrl: 'http://sync.test' }), stores, '/repo');
  useGlobalSessionsStore.getState().applySnapshot([session], []);
  useProjectsStore.setState({ projects: [{ id: 'repo', path: '/repo', addedAt: 1 }, { id: 'other', path: '/other', addedAt: 1 }] });
  useSessionUIStore.setState({
    currentSessionId: shownSessionId,
    availableWorktreesByProject: new Map([['/repo', [{ path: '/tree', projectDirectory: '/repo', branch: 'tree', label: 'Tree' }]]]),
  });
  useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true, contextPanelByDirectory: {} });
  useWorkflowRunsStore.getState().reset();
  useWorkflowPanelStore.setState({ selectedBySession: {} });
});

test('a one-shot list reads fresh data, projects only run summaries, and retains data on failure', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [] }));
  try {
    expect(await rejectionCode(listGuestWorkflowRuns('missing'))).toBe('NOT_FOUND');
    expect(network).not.toHaveBeenCalled();
    useUIStore.setState({ agentWorkflowFeatureAvailable: false });
    expect(await listGuestWorkflowRuns(sessionId)).toEqual({ kind: 'workflow-runs', sessionId, state: 'unavailable', runs: [], runsTotal: 0, complete: false });
    expect(network).not.toHaveBeenCalled();
    useUIStore.setState({ agentWorkflowFeatureAvailable: true });
    expect(await listGuestWorkflowRuns(sessionId)).toMatchObject({ state: 'ready', runs: [], runsTotal: 0, complete: true });
    const overlong = {
      ...run, name: 'n'.repeat(65), description: 'd'.repeat(501), currentPhase: 'c'.repeat(121), phases: ['p'.repeat(121)],
      agents: run.agents.map((agent) => ({ ...agent, phase: 'a'.repeat(121) })),
    };
    network.mockImplementation(async () => Response.json({ runs: [overlong, { ...run, id: 'child-run', parentSessionId: 'ses_worker' }] }));
    const snapshot = await listGuestWorkflowRuns(sessionId);
    expect(snapshot).toEqual({
      kind: 'workflow-runs', sessionId, state: 'ready', runsTotal: 1, complete: false,
      runs: [{
        id: 'run', sessionId, name: 'n'.repeat(64), description: 'd'.repeat(500), state: 'running', attempt: 1, createdAt: 1, startedAt: 2,
        endedAt: null, currentPhase: 'c'.repeat(120), phases: ['p'.repeat(120)], agentsTotal: 1, agents: [{
          index: 0, phase: 'a'.repeat(120), state: 'running', sessionId: 'ses_worker', startedAt: 3, endedAt: null,
        }],
      }],
    });
    network.mockImplementation(async () => Response.json({ error: 'private error' }, { status: 500 }));
    expect(await listGuestWorkflowRuns(sessionId)).toEqual({ ...snapshot, state: 'error', complete: false });
  } finally {
    network.mockRestore();
  }
});

test('a page reports omitted runs and agents and can read the older runs', async () => {
  const runs = Array.from({ length: 101 }, (_, index) => ({ ...run, id: `run-${index}`, createdAt: index }));
  const manyAgents = Array.from({ length: 101 }, (_, index) => ({ ...run.agents[0], key: `agent-${index}` }));
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs }));
  try {
    const first = await listGuestWorkflowRuns(sessionId);
    expect(first).toMatchObject({ state: 'ready', runsTotal: 101, complete: false });
    expect(first.runs.map(({ id }) => id)).toEqual(runs.slice(1).map(({ id }) => id));
    expect(await listGuestWorkflowRuns(sessionId, 100)).toMatchObject({
      state: 'ready', runsTotal: 101, complete: false, runs: [{ id: 'run-0' }],
    });
    network.mockImplementation(async () => Response.json({ runs: [{ ...run, agents: manyAgents }] }));
    const agents = await listGuestWorkflowRuns(sessionId);
    expect(agents).toMatchObject({ state: 'ready', runsTotal: 1, complete: false, runs: [{ agentsTotal: 101 }] });
    expect(agents.runs[0]?.agents).toHaveLength(100);
  } finally {
    network.mockRestore();
  }
});

test('subscribers share a load and follow updates, availability, and session removal', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  const snapshots: GuestWorkflowRunsSnapshot[] = [];
  const second: GuestWorkflowRunsSnapshot[] = [];
  let resolveReady: () => void = () => {};
  const ready = new Promise<void>((resolve) => { resolveReady = resolve; });
  const stop = observeGuestWorkflowRuns(sessionId, (snapshot) => {
    snapshots.push(snapshot);
    if (snapshot.state === 'ready') resolveReady();
  });
  const stopSecond = observeGuestWorkflowRuns(sessionId, (snapshot) => { second.push(snapshot); });
  try {
    await ready;
    expect(network).toHaveBeenCalledTimes(1);
    expect(snapshots.map(({ state }) => state)).toEqual(['loading', 'ready']);
    expect(second).toEqual(snapshots);
    const fetched = useWorkflowRunsStore.getState().bySession[sessionId]?.runs[0];
    if (!fetched) throw new Error('Expected a loaded run');
    useWorkflowRunsStore.getState().apply({ ...fetched, logs: [{ at: 2, message: 'new private log' }] });
    await Promise.resolve();
    expect(snapshots).toHaveLength(2);
    useWorkflowRunsStore.getState().apply({ ...fetched, state: 'completed' });
    await Promise.resolve();
    expect(snapshots.at(-1)?.runs[0]?.state).toBe('completed');
    useWorkflowRunsStore.getState().remove(sessionId, run.id);
    await Promise.resolve();
    expect(snapshots.at(-1)).toMatchObject({ state: 'ready', runs: [] });
    useUIStore.setState({ agentWorkflowToolEnabled: false });
    await Promise.resolve();
    expect(snapshots.at(-1)).toMatchObject({ state: 'unavailable', runs: [] });
    useUIStore.setState({ agentWorkflowToolEnabled: true });
    await listGuestWorkflowRuns(sessionId);
    expect(snapshots.at(-1)?.state).toBe('ready');
    useGlobalSessionsStore.getState().applySnapshot([], []);
    await Promise.resolve();
    expect(snapshots.at(-1)).toMatchObject({ state: 'unavailable', runs: [] });
    useGlobalSessionsStore.getState().applySnapshot([session], []);
    useWorkflowRunsStore.getState().apply({ ...fetched, id: 'new' });
    await Promise.resolve();
    expect(snapshots.at(-1)).toMatchObject({ state: 'unavailable', runs: [] });
  } finally {
    stop();
    stopSecond();
    network.mockRestore();
  }
});

test('opens a run that can be picked from the visible project without navigating the chat', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  try {
    expect(await rejectionCode(openRun({ ...request, runId: 'missing' }))).toBe('NOT_FOUND');
    expect(await rejectionCode(openRun(request, () => ({ frame: null, visible: null })))).toBe('NO_DIRECTORY');
    expect(await rejectionCode(openRun(request, () => ({ frame: '/repo', visible: '/other' })))).toBe('HOST_REJECTED');
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
    await openRun();
    const ui = useUIStore.getState();
    expect(shownContextModes(ui.contextPanelByDirectory['/repo'], ui.contextSurfaceZones).has('workflows')).toBe(true);
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe(run.id);
    expect(useSessionUIStore.getState().currentSessionId).toBe(shownSessionId);
    useUIStore.setState({ agentWorkflowToolEnabled: false });
    expect(await rejectionCode(openRun())).toBe('UNSUPPORTED');
  } finally {
    network.mockRestore();
  }
});

test('a phone can list runs but cannot open the Workflows panel', async () => {
  const dom = new Window({ url: 'http://test.local/?surface=mobile' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  try {
    expect(await listGuestWorkflowRuns(sessionId)).toMatchObject({ state: 'ready' });
    expect(await rejectionCode(openRun())).toBe('UNSUPPORTED');
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
  } finally {
    network.mockRestore();
    if (original) Object.defineProperty(globalThis, 'window', original);
    else Reflect.deleteProperty(globalThis, 'window');
    await dom.happyDOM.close();
  }
});

test('Mini Chat refuses to open a run before loading it or changing panel selection', async () => {
  const mini = spyOn(miniChatWindow, 'isMiniChatWindow');
  mini.mockReturnValue(true);
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  try {
    expect(await rejectionCode(openRun())).toBe('UNSUPPORTED');
    expect(network).not.toHaveBeenCalled();
    expect(useUIStore.getState().contextPanelByDirectory).toEqual({});
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
    expect(await listGuestWorkflowRuns(sessionId)).toMatchObject({ state: 'ready', runs: [{ id: run.id }] });
  } finally {
    network.mockRestore();
    mini.mockRestore();
  }
});

test('a detached open forwards the run and selection key without touching the owner UI', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  const sent: unknown[][] = [];
  setContextActionForwarder((action, args) => {
    sent.push([action, ...args]);
    return true;
  });
  try {
    await openRun();
    expect(sent).toEqual([['openWorkflowRunInPanel', '/repo', shownSessionId, run.id]]);
    expect(useUIStore.getState().contextPanelByDirectory).toEqual({});
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
  } finally {
    setContextActionForwarder(null);
    network.mockRestore();
  }
});
