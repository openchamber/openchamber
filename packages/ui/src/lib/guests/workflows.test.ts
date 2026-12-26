import { beforeEach, expect, mock, spyOn, test } from 'bun:test';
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

test('a list passes the page to the frame read and drops an answer that is no longer allowed', async () => {
  const answer: GuestWorkflowRunsSnapshot = { kind: 'workflow-runs', sessionId, state: 'ready', runs: [], runsTotal: 101, complete: false };
  const unavailable: GuestWorkflowRunsSnapshot = { kind: 'workflow-runs', sessionId, state: 'unavailable', runs: [], runsTotal: 0, complete: false };
  let whileReading: () => void = () => {};
  const pages: Array<[string, number | undefined]> = [];
  const read = async (id: string, runsOffset?: number) => {
    pages.push([id, runsOffset]);
    whileReading();
    return answer;
  };
  expect(await rejectionCode(listGuestWorkflowRuns('missing', 0, read))).toBe('NOT_FOUND');
  expect(await rejectionCode(listGuestWorkflowRuns('', 0, read))).toBe('NOT_FOUND');
  useUIStore.setState({ agentWorkflowFeatureAvailable: false });
  expect(await listGuestWorkflowRuns(sessionId, 0, read)).toEqual(unavailable);
  expect(pages).toEqual([]);

  useUIStore.setState({ agentWorkflowFeatureAvailable: true });
  expect(await listGuestWorkflowRuns(sessionId, 100, read)).toBe(answer);
  expect(pages).toEqual([[sessionId, 100]]);

  whileReading = () => useUIStore.setState({ agentWorkflowToolEnabled: false });
  expect(await listGuestWorkflowRuns(sessionId, 0, read)).toEqual(unavailable);
  useUIStore.setState({ agentWorkflowToolEnabled: true });
  whileReading = () => useGlobalSessionsStore.getState().applySnapshot([], []);
  expect(await rejectionCode(listGuestWorkflowRuns(sessionId, 0, read))).toBe('NOT_FOUND');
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

test('a superseding error reaches both opens', async () => {
  const { first, second, restore } = parallelReads();
  try {
    const opens = Promise.all([rejectionCode(openRun()), rejectionCode(openRun())]);
    await nextTurn();
    first.respond(Response.json({ runs: [run] }));
    await nextTurn();
    second.respond(new Response(null, { status: 500 }));
    expect(await opens).toEqual(['HOST_UNAVAILABLE', 'HOST_UNAVAILABLE']);
  } finally {
    restore();
  }
});

test('reset settles a superseded read without opening a run', async () => {
  const { first, second, restore } = parallelReads();
  try {
    const older = rejectionCode(openRun());
    const newer = rejectionCode(openRun());
    let settled = false;
    void older.then(() => { settled = true; });
    await nextTurn();
    first.respond(Response.json({ runs: [run] }));
    await nextTurn();
    expect(settled).toBe(false);
    useWorkflowRunsStore.getState().reset();
    expect(await older).toBe('HOST_UNAVAILABLE');
    second.respond(Response.json({ runs: [run] }));
    expect(await newer).toBe('HOST_UNAVAILABLE');
  } finally {
    second.respond(Response.json({ runs: [run] }));
    restore();
  }
});

test('subscribers are told about run updates, availability, and session removal', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  await useWorkflowRunsStore.getState().load(sessionId);
  const fetched = useWorkflowRunsStore.getState().bySession[sessionId]?.runs[0];
  if (!fetched) throw new Error('Expected a loaded run');
  const signals: (true | undefined)[] = [];
  const second: (true | undefined)[] = [];
  const stop = observeGuestWorkflowRuns(sessionId, (terminal) => { signals.push(terminal); });
  const stopSecond = observeGuestWorkflowRuns(sessionId, (terminal) => { second.push(terminal); });
  try {
    expect([signals, second]).toEqual([[undefined], [undefined]]);
    useWorkflowRunsStore.getState().apply({ ...fetched, state: 'completed' });
    await Promise.resolve();
    expect(signals).toHaveLength(2);
    applyControlStreamOnlyEvent({ type: 'openchamber.workflow-run-removed', properties: { parentSessionId: sessionId, runId: run.id } });
    await Promise.resolve();
    expect(signals).toHaveLength(3);
    useUIStore.setState({ agentWorkflowToolEnabled: false });
    await Promise.resolve();
    expect(signals).toHaveLength(4);
    useUIStore.setState({ agentWorkflowToolEnabled: true });
    await Promise.resolve();
    expect(signals).toEqual([undefined, undefined, undefined, undefined, undefined]);
    useGlobalSessionsStore.getState().applySnapshot([], []);
    await Promise.resolve();
    expect(signals).toEqual([undefined, undefined, undefined, undefined, undefined, true]);
    expect(second).toEqual(signals);
    useGlobalSessionsStore.getState().applySnapshot([session], []);
    useWorkflowRunsStore.getState().apply({ ...fetched, id: 'new' });
    await Promise.resolve();
    expect(signals).toHaveLength(6);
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
    const read = mock(async () => { throw new Error('Unexpected workflow read'); });
    expect(await rejectionCode(listGuestWorkflowRuns(sessionId, 0, read))).toBe('UNSUPPORTED');
    expect(read).not.toHaveBeenCalled();
    expect(await rejectionCode(Promise.resolve().then(() => observeGuestWorkflowRuns(sessionId, () => {})))).toBe('UNSUPPORTED');
    expect(await rejectionCode(openRun(request, () => ({ frame: directory, visible: directory })))).toBe('UNSUPPORTED');
    expect(network).not.toHaveBeenCalled();
    expect(useWorkflowPanelStore.getState().selectedBySession).toEqual({});
  } finally {
    network.mockRestore();
  }
});

test('a watch survives reconnecting to the same server and ends with another one', async () => {
  const dom = new Window({ url: 'http://test.local' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: dom });
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ runs: [run] }));
  let signals = 0;
  const switchEndpoint = (runtimeKey: string) => dom.dispatchEvent(
    new dom.CustomEvent('openchamber:runtime-endpoint-changed', {
      detail: { apiBaseUrl: 'https://relay.test', previousApiBaseUrl: 'http://direct.test', runtimeKey, previousRuntimeKey: 'server', privateRelay: true },
    }));
  await useWorkflowRunsStore.getState().load(sessionId);
  const stop = observeGuestWorkflowRuns(sessionId, () => { signals += 1; });
  try {
    expect(signals).toBe(1);
    switchEndpoint('server');
    network.mockImplementation(async () => Response.json({ runs: [{ ...run, state: 'waiting' }] }));
    await useWorkflowRunsStore.getState().load(sessionId);
    await Promise.resolve();
    expect(signals).toBeGreaterThan(1);
    const beforeSwitch = signals;
    switchEndpoint('other-server');
    network.mockImplementation(async () => Response.json({ runs: [{ ...run, state: 'completed' }] }));
    await useWorkflowRunsStore.getState().load(sessionId);
    await Promise.resolve();
    expect(signals).toBe(beforeSwitch);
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
    const answer: GuestWorkflowRunsSnapshot = { kind: 'workflow-runs', sessionId, state: 'ready', runs: [], runsTotal: 0, complete: true };
    expect(await listGuestWorkflowRuns(sessionId, 0, async () => answer)).toBe(answer);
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
