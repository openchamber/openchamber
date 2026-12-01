import {
  GUEST_WORKFLOW_AGENTS_MAX, GUEST_WORKFLOW_DESCRIPTION_MAX, GUEST_WORKFLOW_NAME_MAX,
  GUEST_WORKFLOW_PHASES_MAX, GUEST_WORKFLOW_PHASE_TITLE_MAX, GUEST_WORKFLOW_RUNS_MAX,
  HostRequestError, type GuestWorkflowRunRequest, type GuestWorkflowRunsSnapshot,
} from '@openchamber/sdk';

import { isVSCodeRuntime } from '@/lib/desktop';
import { isMiniChatWindow } from '@/lib/miniChatWindow';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { afterDelay } from '@/lib/timing/afterDelay';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { getWorkflowProjectScope } from '@/lib/workflows/project';
import { isRunInScope } from '@/lib/workflows/project-scope';
import { useWorkflowRunsStore } from '@/lib/workflows/store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getAllSyncSessionMap, getSyncChildStores } from '@/sync/sync-refs';

const workflowsAvailable = () => !isVSCodeRuntime() && selectWorkflowsShown(useUIStore.getState());
const knowsSession = (sessionId: string) => (
  useGlobalSessionsStore.getState().entityById.has(sessionId) || getAllSyncSessionMap().has(sessionId)
);
const requireSession = (sessionId: string) => {
  if (!sessionId.trim() || !knowsSession(sessionId)) throw new HostRequestError('NOT_FOUND', 'That session is not available.');
};

const unavailable = (sessionId: string): GuestWorkflowRunsSnapshot => ({
  kind: 'workflow-runs', sessionId, state: 'unavailable', runs: [], runsTotal: 0, complete: false,
});

const snapshotOf = (sessionId: string, runsOffset = 0, refreshed = false): GuestWorkflowRunsSnapshot => {
  if (!workflowsAvailable()) return unavailable(sessionId);
  const entry = useWorkflowRunsStore.getState().bySession[sessionId];
  const state = entry?.status === 'error' ? 'error' : entry?.status === 'ready' || (entry?.status === 'loading' && refreshed) ? 'ready' : 'loading';
  const runs = entry?.runs.filter((run) => run.parentSessionId === sessionId) ?? [];
  const end = Math.max(0, runs.length - runsOffset);
  const page = runs.slice(Math.max(0, end - GUEST_WORKFLOW_RUNS_MAX), end);
  return {
    kind: 'workflow-runs', sessionId, state, runsTotal: runs.length,
    complete: state === 'ready' && page.length === runs.length
      && page.every((run) => run.agents.length <= GUEST_WORKFLOW_AGENTS_MAX && run.phases.length <= GUEST_WORKFLOW_PHASES_MAX
        && [run.currentPhase, ...run.phases, ...run.agents.map((agent) => agent.phase)]
          .every((title) => (title?.length ?? 0) <= GUEST_WORKFLOW_PHASE_TITLE_MAX)),
    runs: page.map((run) => ({
      id: run.id, sessionId, state: run.state,
      name: run.name.slice(0, GUEST_WORKFLOW_NAME_MAX), description: run.description.slice(0, GUEST_WORKFLOW_DESCRIPTION_MAX),
      attempt: run.attempt, createdAt: run.createdAt, startedAt: run.startedAt ?? null,
      endedAt: run.endedAt ?? null, currentPhase: run.currentPhase?.slice(0, GUEST_WORKFLOW_PHASE_TITLE_MAX) ?? null,
      phases: run.phases.slice(0, GUEST_WORKFLOW_PHASES_MAX).map((phase) => phase.slice(0, GUEST_WORKFLOW_PHASE_TITLE_MAX)),
      agentsTotal: run.agents.length,
      agents: run.agents.slice(0, GUEST_WORKFLOW_AGENTS_MAX).map((agent, index) => ({
        index, phase: agent.phase?.slice(0, GUEST_WORKFLOW_PHASE_TITLE_MAX) ?? null, state: agent.state, sessionId: agent.sessionId ?? null,
        startedAt: agent.startedAt ?? null, endedAt: agent.endedAt ?? null,
      })),
    })),
  };
};

const connectionChanged = () => new HostRequestError('HOST_UNAVAILABLE', 'The connection changed.');
const runsLoading = (sessionId: string) => useWorkflowRunsStore.getState().bySession[sessionId]?.status === 'loading';

const waitForCurrentRead = async (sessionId: string, isCurrentRuntime: () => boolean): Promise<void> => {
  const stop: (() => void)[] = [];
  try {
    await new Promise<void>((resolve, reject) => {
      const check = () => {
        if (!isCurrentRuntime()) reject(connectionChanged());
        else if (!knowsSession(sessionId)) reject(new HostRequestError('NOT_FOUND', 'That session is not available.'));
        else if (!workflowsAvailable() || !runsLoading(sessionId)) resolve();
      };
      stop.push(
        useWorkflowRunsStore.subscribe(check),
        useUIStore.subscribe(check),
        useGlobalSessionsStore.subscribe(check),
        getSyncChildStores().subscribeAllSelected((state) => state.session, check),
        subscribeRuntimeEndpointChanged(check),
        afterDelay(10_000, () => reject(new HostRequestError('HOST_UNAVAILABLE', 'Could not finish reading workflow runs.'))),
      );
      check();
    });
  } finally {
    for (const unsubscribe of stop) unsubscribe();
  }
};

const refreshRuns = async (sessionId: string): Promise<void> => {
  requireSession(sessionId);
  if (!workflowsAvailable()) return;
  const isCurrentRuntime = captureRuntimeInstance();
  await useWorkflowRunsStore.getState().load(sessionId);
  if (runsLoading(sessionId)) await waitForCurrentRead(sessionId, isCurrentRuntime);
  if (!isCurrentRuntime()) throw connectionChanged();
  requireSession(sessionId);
};

export const listGuestWorkflowRuns = async (sessionId: string, runsOffset?: number): Promise<GuestWorkflowRunsSnapshot> => {
  await refreshRuns(sessionId);
  return snapshotOf(sessionId, runsOffset);
};

type Listener = (snapshot: GuestWorkflowRunsSnapshot, terminal?: true) => void;
type Observer = { listeners: Set<Listener>; snapshot: GuestWorkflowRunsSnapshot; dispose: () => void };
const observers = new Map<string, Observer>();

export const observeGuestWorkflowRuns = (sessionId: string, listener: Listener): (() => void) => {
  requireSession(sessionId);
  const key = JSON.stringify([getRuntimeKey(), sessionId]);
  let observer = observers.get(key);
  if (!observer) {
    const listeners = new Set<Listener>();
    const stop: (() => void)[] = [];
    const current: Observer = {
      listeners, snapshot: snapshotOf(sessionId),
      dispose: () => {
        if (observers.get(key) !== current) return;
        observers.delete(key);
        for (const unsubscribe of stop) unsubscribe();
        listeners.clear();
      },
    };
    let serialized = JSON.stringify(current.snapshot);
    let queued = false;
    const update = () => {
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (observers.get(key) !== current) return;
        if (!knowsSession(sessionId)) {
          for (const notify of listeners) notify(unavailable(sessionId), true);
          current.dispose();
          return;
        }
        const next = snapshotOf(sessionId, 0, current.snapshot.state === 'ready');
        const json = JSON.stringify(next);
        if (json === serialized) return;
        serialized = json;
        current.snapshot = next;
        for (const notify of listeners) notify(next);
      });
    };
    stop.push(
      useWorkflowRunsStore.subscribe((state, previous) => {
        if (state.bySession[sessionId] !== previous.bySession[sessionId]) update();
      }),
      useUIStore.subscribe((state, previous) => {
        const available = selectWorkflowsShown(state);
        if (available === selectWorkflowsShown(previous)) return;
        if (available && knowsSession(sessionId) && workflowsAvailable()) void useWorkflowRunsStore.getState().load(sessionId);
        update();
      }),
      useGlobalSessionsStore.subscribe((state, previous) => {
        if (state.entityById.has(sessionId) !== previous.entityById.has(sessionId)) update();
      }),
      getSyncChildStores().subscribeAllSelected((state) => state.session, () => {
        if (!knowsSession(sessionId)) update();
      }),
      subscribeRuntimeEndpointChanged(({ runtimeKey, previousRuntimeKey }) => {
        if (runtimeKey !== previousRuntimeKey) current.dispose();
      }),
    );
    observers.set(key, current);
    observer = current;
    if (workflowsAvailable()) void useWorkflowRunsStore.getState().load(sessionId);
  }
  observer.listeners.add(listener);
  listener(observer.snapshot);
  return () => {
    observer.listeners.delete(listener);
    if (!observer.listeners.size && observers.get(key) === observer) observer.dispose();
  };
};

const requireWorkflowsPanel = () => {
  if (isMiniChatWindow() || !workflowsAvailable()) {
    throw new HostRequestError('UNSUPPORTED', 'This OpenChamber surface has no Workflows panel.');
  }
};

export const openGuestWorkflowRun = async (
  { sessionId, runId }: GuestWorkflowRunRequest,
  getDirectories: () => { frame: string | null; visible: string | null },
  authorize: () => void,
): Promise<void> => {
  requireWorkflowsPanel();
  const { frame, visible } = getDirectories();
  if (!frame || !visible) throw new HostRequestError('NO_DIRECTORY', 'No chat or project is open.');
  await refreshRuns(sessionId);
  authorize();
  requireWorkflowsPanel();
  const current = getDirectories();
  if (current.frame !== frame || current.visible !== visible) throw new HostRequestError('HOST_REJECTED', 'The open chat or project changed.');
  const entry = useWorkflowRunsStore.getState().bySession[sessionId];
  if (entry?.status !== 'ready') throw new HostRequestError('HOST_UNAVAILABLE', 'Could not read workflow runs.');
  const run = entry.runs.find((candidate) => candidate.id === runId && candidate.parentSessionId === sessionId);
  if (!run) throw new HostRequestError('NOT_FOUND', 'That workflow run is not in this session.');
  const frameScope = getWorkflowProjectScope(frame);
  const visibleScope = getWorkflowProjectScope(visible);
  if (!frameScope || !visibleScope || !isRunInScope(run.directory, frameScope) || !isRunInScope(run.directory, visibleScope)) {
    throw new HostRequestError('HOST_REJECTED', 'That workflow run belongs to another project. Open a session in that project first.');
  }
  const selectionKey = useSessionUIStore.getState().currentSessionId ?? `directory:${visible}`;
  if (!useUIStore.getState().openWorkflowRunInPanel(visible, selectionKey, runId, visibleScope.savedDirectory)) {
    throw new HostRequestError('UNSUPPORTED', 'The Workflows panel cannot open here.');
  }
};
