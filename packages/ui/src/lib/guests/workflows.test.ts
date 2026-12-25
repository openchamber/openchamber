import { beforeEach, expect, spyOn, test } from 'bun:test';
import { OpenCode } from '@opencode/client';
import { Window } from 'happy-dom';
import { HostRequestError, type GuestWorkflowRunRequest, type GuestWorkflowRunsSnapshot } from '@openchamber/sdk';

import { setChatCovered } from '@/components/layout/rightSlot';
import { setContextActionForwarder } from '@/lib/contextWindow/routing';
import { nodeDirectoryKey } from '@/lib/locations/location';
import * as miniChatWindow from '@/lib/miniChatWindow';
import { connectMobileWorkspaceOpener, type MobileWorkspaceRequest } from '@/lib/mobileWorkspaceTabs';
import type { Session } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useWorkflowPanelStore } from '@/lib/workflows/panel';
import { useWorkflowRunsStore } from '@/lib/workflows/store';
import { shownContextModes } from '@/lib/workspace/zones';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { ChildStoreManager } from '@/sync/child-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { setSyncRefs } from '@/sync/sync-refs';
import { applyControlStreamOnlyEvent } from '@/sync/sync-control-events';

import { listGuestWorkflowRuns, observeGuestWorkflowRuns, openGuestWorkflowRun } from './workflows';
import { cancelGuestPageLeave, clearGuestPageDirty, confirmGuestPageLeave, runAfterGuestPageLeave, setGuestPageDirty, useGuestPageDirtyStore } from './page-dirty';

const sessionId = 'ses_owner';
const shownSessionId = 'ses_shown';
const session: Session = {
  id: sessionId, directory: '/tree', projectID: 'repo', title: 'Owner', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
};
const run = {
  id: 'run', parentSessionId: sessionId, directory: '/tree', name: 'Review', description: '',
  state: 'running', attempt: 1, createdAt: 1, startedAt: 2, currentPhase: 'Check', phases: ['Check'],
  agents: [{ key: 'agent', label: 'Reviewer', phase: 'Check', state: 'running', sessionId: 'ses_worker', machine: { id: 'node', name: 'Machine' },
    startedAt: 3, preview: 'answer', replayed: true, model: 'model', error: 'agent error',
    usage: { cost: 1, input: 1, output: 1, reasoning: 1, cacheRead: 1, cacheWrite: 1 } }],
  logs: [{ at: 1, message: 'private log' }], error: 'run error', resultPreview: 'result',
  script: 'script', args: ['args'], result: 'result',
  steps: [{ key: 'step', name: 'private step', phase: null, state: 'completed', startedAt: 1, endedAt: 2 }],
  questions: [{ key: 'question', question: 'private question', choices: ['private choice'], phase: null, askedAt: 3, answer: { choice: null, note: 'private answer' } }],
  trigger: { key: 'trigger', index: 0, kind: 'webhook' }, savedName: 'private workflow file', webhook: { readOnly: true },
} as const;

const request = { sessionId, runId: run.id };
const directories = () => ({ frame: '/repo', visible: '/repo' });
const openRun = (target: GuestWorkflowRunRequest = request, getDirectories: () => { frame: string | null; visible: string | null } = directories) =>
  openGuestWorkflowRun(target, getDirectories, () => {}, async () => {});
const rejectionCode = async (call: Promise<unknown>) => {
  try {
    await call;
    return null;
  } catch (error) {
    if (error instanceof HostRequestError) return error.code;
    throw error;
  }
};

const deferredResponse = () => {
  let respond: (response: Response) => void = () => {};
  const response = new Promise<Response>((resolve) => { respond = resolve; });
  return { response, respond };
};

const parallelReads = () => {
  const first = deferredResponse();
  const second = deferredResponse();
  const network = spyOn(globalThis, 'fetch')
    .mockImplementation(() => { throw new Error('Unexpected workflow read'); })
    .mockImplementationOnce(() => first.response)
    .mockImplementationOnce(() => second.response);
  return { first, second, restore: () => network.mockRestore() };
};

const nextTurn = () => new Promise<void>((resolve) => { setImmediate(resolve); });

beforeEach(() => {
  const stores = new ChildStoreManager();
  setSyncRefs(OpenCode.make({ baseUrl: 'http://sync.test' }), stores, '/repo');
  useGlobalSessionsStore.getState().applySnapshot([session], []);
  useProjectsStore.setState({ projects: [{ id: 'repo', path: '/repo', addedAt: 1 }, { id: 'other', path: '/other', addedAt: 1 }] });
  useSessionUIStore.setState({
    currentSessionId: shownSessionId,
    availableWorktreesByProject: new Map([['/repo', [{ path: '/tree', projectDirectory: '/repo', branch: 'tree', label: 'Tree' }]]]),
  });
  useUIStore.setState({ isMobile: false, agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true, contextPanelByDirectory: {} });
  useWorkflowRunsStore.getState().reset();
  useWorkflowPanelStore.getState().reset();
});

test('a one-shot list reads fresh data, projects only run summaries, and retains data on failure', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [] }));
  try {
    expect(await rejectionCode(listGuestWorkflowRuns('missing'))).toBe('NOT_FOUND');
    expect(await rejectionCode(listGuestWorkflowRuns(''))).toBe('NOT_FOUND');
    expect(network).not.toHaveBeenCalled();
    useUIStore.setState({ agentWorkflowFeatureAvailable: false });
    expect(await listGuestWorkflowRuns(sessionId)).toEqual({ kind: 'workflow-runs', sessionId, state: 'unavailable', runs: [], runsTotal: 0, complete: false });
    expect(network).not.toHaveBeenCalled();
    useUIStore.setState({ agentWorkflowFeatureAvailable: true });
    expect(await listGuestWorkflowRuns(sessionId)).toMatchObject({ state: 'ready', runs: [], runsTotal: 0, complete: true });
    const overlong = {
      ...run, state: 'waiting', name: 'n'.repeat(65), description: 'd'.repeat(501), currentPhase: 'c'.repeat(121), phases: ['p'.repeat(121)],
      agents: run.agents.map((agent) => ({ ...agent, phase: 'a'.repeat(121) })),
    };
    network.mockImplementation(async () => Response.json({ runs: [overlong, { ...run, id: 'child-run', parentSessionId: 'ses_worker' }, { ...run, id: 'panel-run', parentSessionId: null }] }));
    const snapshot = await listGuestWorkflowRuns(sessionId);
    expect(snapshot).toEqual({
      kind: 'workflow-runs', sessionId, state: 'ready', runsTotal: 1, complete: false,
      runs: [{
        id: 'run', sessionId, name: 'n'.repeat(64), description: 'd'.repeat(500), state: 'waiting', attempt: 1, createdAt: 1, startedAt: 2,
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

test('two overlapping opens both wait for a successful current read', async () => {
  const { first, second, restore } = parallelReads();
  try {
    const left = rejectionCode(openRun());
    const right = rejectionCode(openRun());
    let settled = false;
    void left.then(() => { settled = true; });
    await nextTurn();
    first.respond(Response.json({ runs: [] }));
    await nextTurn();
    expect(settled).toBe(false);
    second.respond(Response.json({ runs: [run] }));
    expect(await Promise.all([left, right])).toEqual([null, null]);
  } finally {
    second.respond(Response.json({ runs: [run] }));
    restore();
  }
});

test('a list started alongside a watch gets the loaded first page', async () => {
  const { first, second, restore } = parallelReads();
  const snapshots: GuestWorkflowRunsSnapshot[] = [];
  const list = listGuestWorkflowRuns(sessionId);
  const stop = observeGuestWorkflowRuns(sessionId, (snapshot) => { snapshots.push(snapshot); });
  try {
    await nextTurn();
    first.respond(Response.json({ runs: [] }));
    await nextTurn();
    second.respond(Response.json({ runs: [run] }));
    expect(await list).toMatchObject({ state: 'ready', complete: true, runs: [{ id: run.id }] });
    expect(snapshots.at(-1)).toMatchObject({ state: 'ready', runs: [{ id: run.id }] });
  } finally {
    stop();
    restore();
  }
});

test('overlapping pages use the current read with independent offsets', async () => {
  const { first, second, restore } = parallelReads();
  try {
    const pages = Promise.all([listGuestWorkflowRuns(sessionId), listGuestWorkflowRuns(sessionId, 100)]);
    await nextTurn();
    first.respond(Response.json({ runs: [] }));
    await nextTurn();
    const runs = Array.from({ length: 101 }, (_, index) => ({ ...run, id: `run-${index}`, createdAt: index }));
    second.respond(Response.json({ runs }));
    const [latest, oldest] = await pages;
    expect(latest).toMatchObject({ state: 'ready', runsTotal: 101 });
    expect(latest.runs).toHaveLength(100);
    expect(oldest).toMatchObject({ state: 'ready', runsTotal: 101, runs: [{ id: 'run-0' }] });
  } finally {
    restore();
  }
});

test('a superseding error reaches both callers', async () => {
  const { first, second, restore } = parallelReads();
  try {
    const lists = Promise.all([listGuestWorkflowRuns(sessionId), listGuestWorkflowRuns(sessionId)]);
    await nextTurn();
    first.respond(Response.json({ runs: [] }));
    await nextTurn();
    second.respond(new Response(null, { status: 500 }));
    expect((await lists).map(({ state }) => state)).toEqual(['error', 'error']);
  } finally {
    restore();
  }
});

test('reset settles a superseded read without publishing an empty ready snapshot', async () => {
  const { first, second, restore } = parallelReads();
  try {
    const list = listGuestWorkflowRuns(sessionId);
    const newer = listGuestWorkflowRuns(sessionId);
    let settled = false;
    void list.then(() => { settled = true; });
    await nextTurn();
    first.respond(Response.json({ runs: [run] }));
    await nextTurn();
    expect(settled).toBe(false);
    useWorkflowRunsStore.getState().reset();
    expect(await list).toMatchObject({ state: 'loading', complete: false });
    second.respond(Response.json({ runs: [run] }));
    expect(await newer).toMatchObject({ state: 'loading', complete: false });
  } finally {
    second.respond(Response.json({ runs: [run] }));
    restore();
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
    applyControlStreamOnlyEvent({ type: 'openchamber.workflow-run-removed', properties: { parentSessionId: sessionId, runId: run.id } });
    await Promise.resolve();
    expect(snapshots.at(-1)).toMatchObject({ state: 'ready', runs: [], runsTotal: 0, complete: true });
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

test('a watch does not report a reset as an authoritative empty list', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  const seen: GuestWorkflowRunsSnapshot[] = [];
  const stop = observeGuestWorkflowRuns(sessionId, (snapshot) => { seen.push(snapshot); });
  try {
    await nextTurn();
    expect(seen.at(-1)).toMatchObject({ state: 'ready', runs: [{ id: run.id }] });
    useWorkflowRunsStore.getState().reset();
    await nextTurn();
    expect(seen.at(-1)).toMatchObject({ state: 'loading', complete: false });
  } finally {
    stop();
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
    useWorkflowPanelStore.getState().showScreen('/repo', { kind: 'new', edit: null });
    await openRun();
    const ui = useUIStore.getState();
    expect(shownContextModes(ui.contextPanelByDirectory['/repo'], ui.contextSurfaceZones).has('workflows')).toBe(true);
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe(run.id);
    expect(useWorkflowPanelStore.getState().screenByScope['/repo']).toEqual({ kind: 'run' });
    expect(useSessionUIStore.getState().currentSessionId).toBe(shownSessionId);
    useUIStore.setState({ agentWorkflowToolEnabled: false });
    expect(await rejectionCode(openRun())).toBe('UNSUPPORTED');
  } finally {
    network.mockRestore();
  }
});

test('a phone opens the run screen in the Workflows workspace tab', async () => {
  useUIStore.setState({ isMobile: true });
  const requests: MobileWorkspaceRequest[] = [];
  const disconnect = connectMobileWorkspaceOpener((request) => { requests.push(request); });
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  try {
    expect(await listGuestWorkflowRuns(sessionId)).toMatchObject({ state: 'ready' });
    await openRun();
    expect(requests).toEqual([{ tab: 'workflows' }]);
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe(run.id);
    expect(useWorkflowPanelStore.getState().screenByScope['/repo']).toEqual({ kind: 'run' });
    expect(useUIStore.getState().contextPanelByDirectory).toEqual({});
  } finally {
    network.mockRestore();
    disconnect();
  }
});

test('a phone opens a workflow once after Leave and keeps the current selection on Stay or cancellation', async () => {
  const guestId = 'dirty-workflow-page';
  const documentToken = Symbol(guestId);
  useUIStore.setState({ isMobile: true, openGuestPageId: guestId });
  const panel = useWorkflowPanelStore.getState();
  panel.select(shownSessionId, 'previous');
  panel.showScreen('/repo', { kind: 'new', edit: null });
  const transitions: MobileWorkspaceRequest[] = [];
  const disconnect = connectMobileWorkspaceOpener((request, revalidate) => runAfterGuestPageLeave(() => {
    transitions.push(request);
    useUIStore.getState().setOpenGuestPage(null);
    return true;
  }, revalidate));
  const waitForDecision = () => new Promise<void>((resolve) => {
    const stop = useGuestPageDirtyStore.subscribe(({ pendingLeave }) => {
      if (!pendingLeave) return;
      stop();
      resolve();
    });
  });
  const markDirty = () => setGuestPageDirty(documentToken, { guestId, runtimeKey: getRuntimeKey(), dirty: true });
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  try {
    for (const cancel of [cancelGuestPageLeave, () => clearGuestPageDirty(documentToken)]) {
      markDirty();
      const decisionPending = waitForDecision();
      let settled = false;
      const refused = rejectionCode(openRun()).then((code) => { settled = true; return code; });
      await decisionPending;
      expect(settled).toBe(false);
      expect(transitions).toHaveLength(0);
      expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe('previous');
      cancel();
      expect(await refused).toBe('HOST_REJECTED');
      expect(transitions).toHaveLength(0);
      expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe('previous');
      expect(useWorkflowPanelStore.getState().screenByScope['/repo']).toEqual({ kind: 'new', edit: null });
      expect(useUIStore.getState().openGuestPageId).toBe(guestId);
    }

    let revoked = false;
    let visible = '/repo';
    let moveWhileChecking = false;
    const authorizeOnServer = spyOn({
      async authorize() {
        if (revoked) throw new HostRequestError('NOT_GRANTED', 'Access was revoked.');
        if (moveWhileChecking) visible = '/other';
      },
    }, 'authorize');
    const openAuthorized = () => openGuestWorkflowRun(request, () => ({ frame: '/repo', visible }), () => {}, authorizeOnServer);
    markDirty();
    const revokedDecision = waitForDecision();
    const refused = rejectionCode(openAuthorized());
    await revokedDecision;
    expect(authorizeOnServer).toHaveBeenCalledTimes(1);
    revoked = true;
    confirmGuestPageLeave();
    expect(await refused).toBe('NOT_GRANTED');
    expect(authorizeOnServer).toHaveBeenCalledTimes(2);
    expect(transitions).toHaveLength(0);
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe('previous');
    expect(useUIStore.getState().openGuestPageId).toBe(guestId);

    revoked = false;
    markDirty();
    const movedDecision = waitForDecision();
    const moved = rejectionCode(openAuthorized());
    await movedDecision;
    moveWhileChecking = true;
    confirmGuestPageLeave();
    expect(await moved).toBe('HOST_REJECTED');
    expect(transitions).toHaveLength(0);
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe('previous');

    moveWhileChecking = false;
    visible = '/repo';
    markDirty();
    const decisionPending = waitForDecision();
    let settled = false;
    const left = openAuthorized().then(() => { settled = true; });
    await decisionPending;
    expect(settled).toBe(false);
    expect(transitions).toHaveLength(0);
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe('previous');
    confirmGuestPageLeave();
    await left;
    expect(authorizeOnServer).toHaveBeenCalledTimes(6);
    confirmGuestPageLeave();
    expect(transitions).toEqual([{ tab: 'workflows' }]);
    expect(useUIStore.getState().openGuestPageId).toBeNull();
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe(run.id);
    expect(useWorkflowPanelStore.getState().screenByScope['/repo']).toEqual({ kind: 'run' });
  } finally {
    disconnect();
    clearGuestPageDirty(documentToken);
    useUIStore.setState({ openGuestPageId: null });
    network.mockRestore();
  }
});

test('a page covering the bottom zone refuses the run without changing panel selection', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  const { contextSurfaceZones } = useUIStore.getState();
  useUIStore.setState({ contextSurfaceZones: { ...contextSurfaceZones, workflows: 'bottom' } });
  useWorkflowPanelStore.getState().showScreen('/repo', { kind: 'new', edit: null });
  setChatCovered(true);
  try {
    expect(await rejectionCode(openRun())).toBe('UNSUPPORTED');
    expect(useUIStore.getState().contextPanelByDirectory).toEqual({});
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
    expect(useWorkflowPanelStore.getState().screenByScope['/repo']).toEqual({ kind: 'new', edit: null });
    setChatCovered(false);
    await openRun();
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe(run.id);
  } finally {
    setChatCovered(false);
    useUIStore.setState({ contextSurfaceZones });
    network.mockRestore();
  }
});

test('a narrow desktop layout without a mobile opener uses its context panel', async () => {
  useUIStore.setState({ isMobile: true });
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  try {
    await openRun();
    const ui = useUIStore.getState();
    expect(shownContextModes(ui.contextPanelByDirectory['/repo'], ui.contextSurfaceZones).has('workflows')).toBe(true);
    expect(useWorkflowPanelStore.getState().selectedBySession[shownSessionId]).toBe(run.id);
  } finally {
    network.mockRestore();
  }
});

test('a local extension cannot list, watch, or open a paired machine’s runs', async () => {
  const directory = nodeDirectoryKey('0123456789ab', '/tree');
  useGlobalSessionsStore.getState().applySnapshot([{ ...session, directory }], []);
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  try {
    expect(await rejectionCode(listGuestWorkflowRuns(sessionId))).toBe('UNSUPPORTED');
    expect(await rejectionCode(Promise.resolve().then(() => observeGuestWorkflowRuns(sessionId, () => {})))).toBe('UNSUPPORTED');
    expect(await rejectionCode(openRun(request, () => ({ frame: directory, visible: directory })))).toBe('UNSUPPORTED');
    expect(network).not.toHaveBeenCalled();
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
  } finally {
    network.mockRestore();
  }
});

test('a watch survives reconnecting to the same server without a loading update', async () => {
  const dom = new Window({ url: 'http://test.local' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  const seen: string[] = [];
  let ready: () => void = () => {};
  const initial = new Promise<void>((resolve) => { ready = resolve; });
  const switchEndpoint = (runtimeKey: string) => dom.dispatchEvent(
    new dom.CustomEvent('openchamber:runtime-endpoint-changed', {
      detail: { apiBaseUrl: 'https://relay.test', previousApiBaseUrl: 'http://direct.test', runtimeKey, previousRuntimeKey: 'server', privateRelay: true },
    }));
  const stop = observeGuestWorkflowRuns(sessionId, (snapshot) => {
    seen.push(snapshot.state === 'ready' ? snapshot.runs[0]?.state ?? '' : snapshot.state);
    if (snapshot.state === 'ready') ready();
  });
  try {
    await initial;
    let respond: (response: Response) => void = () => {};
    network.mockReturnValue(new Promise<Response>((resolve) => { respond = resolve; }));
    switchEndpoint('server');
    const reload = listGuestWorkflowRuns(sessionId);
    await Promise.resolve();
    respond(Response.json({ runs: [{ ...run, state: 'waiting' }] }));
    await reload;
    expect(seen).toEqual(['loading', 'running', 'waiting']);
    switchEndpoint('other-server');
    network.mockImplementation(async () => Response.json({ runs: [{ ...run, state: 'completed' }] }));
    await listGuestWorkflowRuns(sessionId);
    expect(seen).toEqual(['loading', 'running', 'waiting']);
  } finally {
    stop();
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
    expect(sent).toEqual([['openWorkflowRunInPanel', '/repo', shownSessionId, run.id, '/repo']]);
    expect(useUIStore.getState().contextPanelByDirectory).toEqual({});
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
  } finally {
    setContextActionForwarder(null);
    network.mockRestore();
  }
});
