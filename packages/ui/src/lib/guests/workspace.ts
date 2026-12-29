import { listIntegrateCheckouts } from '@/lib/worktrees/integrateCheckouts';
import { HostRequestError, type GuestLoadState, type GuestSessionRecord, type GuestWorkspaceQuery, type GuestWorkspaceSnapshot, type GuestWorktree } from '@openchamber/sdk';
import type { Session } from '@/lib/opencode/model';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { ensureGlobalSessionsLoaded, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useGlobalSessionStatusStore } from '@/sync/global-session-status';
import { getAllSyncSessionMap, getDirectoryState, getSyncChildStores } from '@/sync/sync-refs';
import { getLinkedIssues, isLinkedChange } from '@/lib/linkedIssues';
import { isSessionInWork } from '@/lib/sessionWorkMetadata';
import { isSessionUnread } from '@/sync/session-unread';
import { currentLiveTool, useSessionLiveWorkStore } from '@/sync/session-live-work';
import { useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import { storeAnswersFor } from '@/sync/session-request-hooks';
import { readDeferredGlobalUpdates, subscribeDeferredGlobalUpdates, withDeferredGlobalUpdate } from '@/sync/session-event-router';
import { findSessionModelKey, limitsForAnsweringModel } from '@/lib/routing/contextWindowLimits';
import { normalizePath } from '@/lib/pathNormalization';
import { requestGuestSessionFocus } from '@/lib/router/messageFocus';
import { openSessionInOwner } from '@/lib/contextWindow/panel';
import { afterDelay } from '@/lib/timing/afterDelay';
import { checkoutHoldsDirectory, checkoutHoldsSubfolder } from '@/lib/worktrees/worktreePaths';
import { isOpencodeNotFound, opencodeClient } from '@/lib/opencode/client';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { admitUnlistedSession } from '@/sync/unlisted-session';
import { requestGuestPageLeave } from '@/lib/guests/page-dirty';
import { useUIStore } from '@/stores/useUIStore';
import { computeSessionTokenTotals } from '@/components/chat/work-status/contextUsage';
import type { WorktreeMetadata } from '@/types/worktree';

export const guestProject = (projectId: string) => {
  const state = useProjectsStore.getState();
  if (!state.hasServerSnapshot) throw new HostRequestError('HOST_UNAVAILABLE', 'The project registry has not loaded.');
  const project = state.projects.find((entry) => entry.id === projectId);
  if (!project) throw new HostRequestError('NOT_FOUND', 'Project is not registered.');
  return project;
};
export const guestProjectWorktrees = (directory: string): WorktreeMetadata[] => (
  useSessionUIStore.getState().availableWorktreesByProject.get(normalizePath(directory) ?? directory) ?? []
);
const toWorktree = (entry: WorktreeMetadata): GuestWorktree => ({
  directory: entry.path, name: entry.name ?? entry.label, branch: entry.branch,
  status: entry.worktreeStatus === 'not-a-repo' ? 'invalid' : entry.worktreeStatus ?? 'ready',
});
const TOOL_TARGET_MAX = 200;

const isAbsolute = (path: string): boolean => path.startsWith('/') || /^[A-Za-z]:/.test(path);

const resolvePath = (path: string, root: string): string => {
  const joined = isAbsolute(path) ? path : `${root}/${path}`;
  const segments: string[] = [];
  for (const segment of joined.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') segments.pop();
    else segments.push(segment);
  }
  const lead = joined.startsWith('//') ? '//' : joined.startsWith('/') ? '/' : '';
  return `${lead}${segments.join('/')}`;
};

const toolTarget = (path: string, directory: string): string => {
  const root = normalizePath(directory) ?? directory;
  const full = resolvePath(normalizePath(path) ?? path, root);
  const prefix = root.endsWith('/') ? root : `${root}/`;
  let target: string;
  if (full === root || `${full}/` === prefix) target = '.';
  else if (full.startsWith(prefix)) target = full.slice(prefix.length);
  else target = full.split('/').pop() || '.';
  return target.length > TOOL_TARGET_MAX ? `…${target.slice(-(TOOL_TARGET_MAX - 1))}` : target;
};

const combinedState = (states: GuestLoadState[]): GuestLoadState => states.includes('error') ? 'error' : states.includes('loading') ? 'loading' : 'ready';

export const projectSession = (session: Session, projectId: string, guestId: string, worktrees: ReadonlyMap<string, GuestWorktree>, nodeId: string | null = null): GuestSessionRecord => {
  const directory = session.directory;
  const child = getDirectoryState(directory);
  const live = useGlobalSessionStatusStore.getState();
  const globalStatus = live.statusById.get(session.id);
  const status = (globalStatus && normalizePath(globalStatus.directory) === normalizePath(directory) ? globalStatus.status : undefined) ?? child?.session_status[session.id];
  const observation = live.observedById.get(session.id);
  const observed = observation && normalizePath(observation.directory) === normalizePath(directory) ? observation : undefined;
  const attached = useSessionUIStore.getState().worktreeMetadata.get(session.id);
  const sessionDirectory = normalizePath(directory) ?? directory;
  const holdingRoot = [...worktrees.keys()].filter((root) => checkoutHoldsDirectory(root, sessionDirectory))
    .sort((a, b) => b.length - a.length)[0];
  const attachedRoot = normalizePath(attached?.path);
  const worktree = (holdingRoot ? worktrees.get(holdingRoot) : undefined)
    ?? (attached && attachedRoot && checkoutHoldsDirectory(attachedRoot, sessionDirectory) ? toWorktree(attached) : null);
  const connected = useConfigStore.getState().isConnected;
  const statusInvalidated = child?.sessionStatusInvalidated?.[session.id] === true;
  const linked = getLinkedIssues(session);
  const liveWork = useSessionLiveWorkStore.getState();
  const liveTool = currentLiveTool(liveWork.tools.get(session.id));
  const reading = liveWork.context.get(session.id);
  const contextLimit = reading?.state === 'measured'
    ? limitsForAnsweringModel(findSessionModelKey(session), useConfigStore.getState().providers).context
    : 0;
  const blocking = useGlobalBlockingRequestsStore.getState().bySession.get(session.id);
  const indexed = storeAnswersFor(child, session.id) ? undefined : blocking;
  let activity: GuestSessionRecord['activity'] = 'unknown';
  if (connected) {
    if (status?.type === 'busy') activity = 'running';
    else if (status?.type === 'retry') activity = 'retrying';
    else if (status?.type === 'idle' || (!statusInvalidated && (child?.sessionStatusReady || observed))) activity = 'idle';
    if (child?.permission[session.id]?.length || indexed?.permissions.length) activity = 'waiting-permission';
    else if (child?.form[session.id]?.length || indexed?.forms.length || blocking?.pages.length) activity = 'waiting-question';
  }
  return {
    id: session.id, title: session.title || session.id, projectId, directory,
    ...(session.agent ? { agent: session.agent } : {}),
    parentId: session.parentID ?? null, createdAt: session.time.created, updatedAt: session.time.updated,
    archivedAt: session.time.archived || null, worktree,
    activity, outcome: activity === 'idle' ? observed?.outcome ?? null : null,
    items: linked.flatMap((item) => {
      if (item.kind !== 'guest') return [];
      const matches = nodeId
        ? item.providerId === `node:${nodeId}:${guestId}` || item.providerId === guestId
        : item.providerId === guestId;
      if (!matches) return [];
      const reference: GuestSessionRecord['items'][number] = { id: item.identifier };
      if (item.data !== undefined) reference.data = item.data;
      return [reference];
    }),
    links: linked.map((item) => ({ title: item.title, url: item.url, kind: isLinkedChange(item) ? 'change' : 'issue', linkedAt: item.linkedAt })),
    inWork: useUIStore.getState().sessionWorkEnabled && !session.parentID && !session.time.archived && isSessionInWork(session),
    unread: isSessionUnread(session),
    tool: liveTool && activity === 'running' ? { name: liveTool.name, target: liveTool.path ? toolTarget(liveTool.path, directory) : null } : null,
    context: reading?.state === 'measured' ? { tokens: reading.tokens, limit: contextLimit > 0 ? contextLimit : null } : null,
    tokens: computeSessionTokenTotals(withDeferredGlobalUpdate(session, readDeferredGlobalUpdates().get(session.id))),
  };
};

export const readGuestWorkspace = (query: GuestWorkspaceQuery, guestId: string): GuestWorkspaceSnapshot => {
  const projects = useProjectsStore.getState();
  if (query.kind === 'projects') return {
    kind: 'projects', state: projects.serverSnapshotFailed ? 'error' : projects.hasServerSnapshot ? 'ready' : 'loading',
    projects: projects.hasServerSnapshot ? projects.projects.map((project) => ({ id: project.id, name: project.label || project.path.split('/').pop() || project.path, directory: project.path })) : [],
  };
  const project = projects.projects.find((entry) => entry.id === query.projectId);
  const topology = useSessionUIStore.getState();
  const path = project ? normalizePath(project.path) ?? project.path : '';
  const topologyState = project ? topology.worktreeDiscoveryByProject.get(path) ?? 'loading' : projects.hasServerSnapshot ? 'error' : 'loading';
  const worktrees = project ? guestProjectWorktrees(project.path).map(toWorktree) : [];
  if (query.kind === 'worktrees') return { ...query, state: topologyState, worktrees };
  const directories = new Set(project ? [path, ...worktrees.map((worktree) => normalizePath(worktree.directory) ?? worktree.directory)] : []);
  const manager = getSyncChildStores();
  const global = useGlobalSessionsStore.getState();
  for (const checkout of listIntegrateCheckouts()) if (checkout.projectPaths.includes(path)) directories.add(checkout.path);
  const coverage = [...directories].map((directory) => {
    const bootstrap = manager.getBootstrapState(directory);
    const state: GuestLoadState = bootstrap === 'failed' || global.status === 'error' ? 'error' : global.status === 'ready' ? 'ready' : 'loading';
    return { directory, state };
  });
  const worktreeRoots = worktrees.map((worktree) => normalizePath(worktree.directory) ?? worktree.directory);
  const belongsToProject = (directory: string): boolean => {
    const key = normalizePath(directory) ?? directory;
    return directories.has(key) || worktreeRoots.some((root) => checkoutHoldsSubfolder(root, key));
  };
  const records = new Map<string, Session>();
  for (const [directory, ids] of global.structure.activeIdsByDirectory) {
    if (!belongsToProject(directory)) continue;
    for (const id of ids) {
      const session = global.entityById.get(id);
      if (session) records.set(id, session);
    }
  }
  for (const session of global.archivedSessions) {
    if (belongsToProject(session.directory)) records.set(session.id, session);
  }
  for (const directory of directories) {
    for (const session of getDirectoryState(directory)?.session ?? []) {
      if (belongsToProject(session.directory)) {
        if (!records.has(session.id)) records.set(session.id, session);
      }
    }
  }
  const worktreeByPath = new Map(worktrees.map((worktree, index) => [worktreeRoots[index], worktree]));
  return { ...query, state: combinedState([topologyState, ...coverage.map((entry) => entry.state)]), coverage,
    sessions: [...records.values()].map((session) => projectSession(session, query.projectId, guestId, worktreeByPath)) };
};

type Observer = { listeners: Set<(snapshot: GuestWorkspaceSnapshot) => void>; snapshot: GuestWorkspaceSnapshot; dispose: () => void };
const observers = new Map<string, Observer>();

export const observeGuestWorkspace = (query: GuestWorkspaceQuery, guestId: string, listener: (snapshot: GuestWorkspaceSnapshot) => void): (() => void) => {
  const key = JSON.stringify([getRuntimeKey(), guestId, query]);
  let observer = observers.get(key);
  if (!observer) {
    const listeners = new Set<(snapshot: GuestWorkspaceSnapshot) => void>();
    const current: Observer = { listeners, snapshot: readGuestWorkspace(query, guestId), dispose: () => {} };
    let queued = false;
    let disposed = false;
    let serialized = JSON.stringify(current.snapshot);
    const update = () => {
      if (queued || disposed) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (disposed) return;
        const next = readGuestWorkspace(query, guestId);
        const json = JSON.stringify(next);
        if (json === serialized) return;
        serialized = json;
        current.snapshot = next;
        for (const notify of listeners) notify(next);
      });
    };
    const unsubs = [useProjectsStore.subscribe((state, previous) => {
      if (state.projects !== previous.projects || state.hasServerSnapshot !== previous.hasServerSnapshot || state.serverSnapshotFailed !== previous.serverSnapshotFailed) update();
    })];
    if (query.kind !== 'projects') unsubs.push(useSessionUIStore.subscribe((state, previous) => {
      if (state.availableWorktreesByProject !== previous.availableWorktreesByProject || state.worktreeDiscoveryByProject !== previous.worktreeDiscoveryByProject || state.worktreeMetadata !== previous.worktreeMetadata) update();
    }));
    if (query.kind === 'sessions') {
      const manager = getSyncChildStores();
      unsubs.push(
        useGlobalSessionsStore.subscribe((state, previous) => { if (state.activeSessions !== previous.activeSessions || state.archivedSessions !== previous.archivedSessions || state.status !== previous.status) update(); }),
        useGlobalSessionStatusStore.subscribe(update),
        subscribeDeferredGlobalUpdates(update),
        useConfigStore.subscribe((state, previous) => { if (state.isConnected !== previous.isConnected || state.providers !== previous.providers) update(); }),
        useSessionLiveWorkStore.subscribe(update),
        useGlobalBlockingRequestsStore.subscribe(update),
        useUIStore.subscribe((state, previous) => { if (state.sessionWorkEnabled !== previous.sessionWorkEnabled) update(); }),
        manager.subscribeBootstrap(update),
        manager.subscribeAllSelected((state) => state.session, update),
        manager.subscribeAllSelected((state) => state.permission, update),
        manager.subscribeAllSelected((state) => state.form, update),
        manager.subscribeAllSelected((state) => state.sessionStatusReady, update),
        manager.subscribeAllSelected((state) => state.sessionStatusInvalidated, update),
      );
      void ensureGlobalSessionsLoaded().catch(() => undefined);
    }
    current.dispose = () => { disposed = true; for (const unsubscribe of unsubs) unsubscribe(); observers.delete(key); };
    unsubs.push(subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
      if (runtimeKey !== previousRuntimeKey) current.dispose();
    }));
    observers.set(key, current);
    observer = current;
  }
  observer.listeners.add(listener);
  listener(observer.snapshot);
  const current = observer;
  return () => { current.listeners.delete(listener); if (current.listeners.size === 0) current.dispose(); };
};

const resolveUnlistedGuestSessionDirectory = async (sessionId: string): Promise<string> => {
  const activeDirectory = useSessionUIStore.getState().currentSessionDirectory ?? opencodeClient.getDirectory();
  const isCurrentRuntime = captureRuntimeInstance();
  try {
    const admitted = await admitUnlistedSession(sessionId, { activeDirectory }, isCurrentRuntime);
    if (admitted) return admitted;
  } catch (error) {
    if (!isOpencodeNotFound(error)) {
      throw new HostRequestError('HOST_UNAVAILABLE', 'Could not look up the session.');
    }
  }
  throw new HostRequestError('NO_SESSION', 'Session is not available.');
};

export const openGuestSession = async (sessionId: string, messageId?: string, afterOpen?: () => void): Promise<void> => {
  const existing = getAllSyncSessionMap().get(sessionId) ?? useGlobalSessionsStore.getState().entityById.get(sessionId);
  const directory = existing?.directory ?? await resolveUnlistedGuestSessionDirectory(sessionId);
  const decision = await requestGuestPageLeave();
  if (!decision.allowed) {
    throw new HostRequestError('HOST_REJECTED', 'The user chose to stay on the current page with unsaved changes.');
  }
  const latest = getAllSyncSessionMap().get(sessionId) ?? useGlobalSessionsStore.getState().entityById.get(sessionId);
  const targetDirectory = latest?.directory ?? (useGlobalSessionsStore.getState().hasLoaded ? undefined : directory);
  if (!targetDirectory) throw new HostRequestError('NO_SESSION', 'Session is not available.');
  decision.run(() => {
    requestGuestSessionFocus(sessionId, messageId);
    useSessionUIStore.getState().setCurrentSession(sessionId, targetDirectory);
    useUIStore.getState().closeMainSurfaces();
  });
  if (afterOpen) afterDelay(0, () => decision.run(afterOpen));
};

export const openGuestSessionFromFrame = async (sessionId: string, messageId?: string, showChatAfterReply?: () => void): Promise<void> => {
  const routed = openSessionInOwner(sessionId, messageId);
  if (routed) {
    await routed;
    if (showChatAfterReply) afterDelay(0, showChatAfterReply);
    return;
  }
  await openGuestSession(sessionId, messageId, showChatAfterReply);
};
