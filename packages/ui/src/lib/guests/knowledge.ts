import {
  GUEST_KNOWLEDGE_LIST_MAX,
  HostRequestError,
  type GuestKnowledgeListOptions,
  type GuestKnowledgePlanContent,
  type GuestKnowledgePlanRequest,
  type GuestKnowledgeSnapshot,
} from '@openchamber/sdk';
import { z } from 'zod';

import { resolveProjectContextOwner } from '@/hooks/useProjectContextOwner';
import { getChatsRoot } from '@/lib/chatDirectories';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isMiniChatWindow } from '@/lib/miniChatWindow';
import { openMobileWorkspace } from '@/lib/mobileWorkspaceTabs';
import { fetchProjectPlan, ProjectPlanTooLargeError, resolveProjectContextId, type ProjectRef } from '@/lib/projectContextApi';
import { observeProjectContext } from '@/lib/projectContextSync';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { shownContextModes } from '@/lib/workspace/zones';
import { useProjectContextStore, type EMPTY_PROJECT_CONTEXT_ENTRY } from '@/stores/useProjectContextStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { guestProject } from './workspace';

const snapshotOf = (
  projectId: string,
  entry: typeof EMPTY_PROJECT_CONTEXT_ENTRY,
  { plansOffset = 0, todosOffset = 0 }: GuestKnowledgeListOptions = {},
): GuestKnowledgeSnapshot => {
  const state = entry.error !== null ? 'error' : entry.loaded ? 'ready' : 'loading';
  const plans = entry.plans.slice(plansOffset, plansOffset + GUEST_KNOWLEDGE_LIST_MAX);
  const todos = entry.todos.slice(todosOffset, todosOffset + GUEST_KNOWLEDGE_LIST_MAX);
  return {
    kind: 'knowledge', projectId, state,
    plansTotal: entry.plans.length,
    todosTotal: entry.todos.length,
    complete: state === 'ready' && !entry.sharedPlansError
      && plans.length === entry.plans.length && todos.length === entry.todos.length,
    plans: plans.map(({ id, title, source, createdAt, progress, session }) => ({
      id, title, source: source ?? 'personal', createdAt,
      progress: progress ? { done: progress.done, total: progress.total } : null,
      sessionId: session?.sessionId ?? null,
    })),
    todos: todos.map(({ id, text, completed, createdAt, planId, dependsOn }) => ({
      id, text, completed, createdAt, planId: planId ?? null, dependsOn: dependsOn ?? [],
    })),
  };
};

export const listGuestKnowledge = async (projectId: string, options?: GuestKnowledgeListOptions): Promise<GuestKnowledgeSnapshot> => {
  const project = guestProject(projectId);
  const runtimeKey = getRuntimeKey();
  const store = useProjectContextStore.getState();
  await store.load(project, { force: true });
  if (runtimeKey !== getRuntimeKey()) throw new HostRequestError('HOST_UNAVAILABLE', 'The connection changed.');
  if (resolveProjectContextId(guestProject(projectId)) !== resolveProjectContextId(project)) {
    throw new HostRequestError('NOT_FOUND', 'Project is not registered.');
  }
  return snapshotOf(projectId, store.getEntry(project), options);
};

type Listener = (snapshot: GuestKnowledgeSnapshot) => void;
type Observer = { listeners: Set<Listener>; snapshot: GuestKnowledgeSnapshot; dispose: () => void };
const observers = new Map<string, Observer>();

export const observeGuestKnowledge = (projectId: string, listener: Listener): (() => void) => {
  const project = guestProject(projectId);
  const contextId = resolveProjectContextId(project);
  const key = JSON.stringify([getRuntimeKey(), projectId, contextId]);
  let observer = observers.get(key);
  if (!observer) {
    const listeners = new Set<Listener>();
    const current: Observer = {
      listeners,
      snapshot: snapshotOf(projectId, useProjectContextStore.getState().getEntry(project)),
      dispose: () => {},
    };
    let disposed = false;
    let queued = false;
    let serialized = JSON.stringify(current.snapshot);
    const stopRefresh = observeProjectContext(project);
    const stopStore = useProjectContextStore.subscribe((state, previous) => {
      if (disposed || queued || state.entries[contextId] === previous.entries[contextId]) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (disposed) return;
        const next = snapshotOf(projectId, useProjectContextStore.getState().getEntry(project));
        const json = JSON.stringify(next);
        if (json === serialized) return;
        serialized = json;
        current.snapshot = next;
        for (const notify of listeners) notify(next);
      });
    });
    const stopProjects = useProjectsStore.subscribe((state, previous) => {
      if (state.projects === previous.projects || !state.hasServerSnapshot) return;
      const registered = state.projects.find((entry) => entry.id === projectId);
      if (resolveProjectContextId(registered) === contextId) return;
      for (const notify of listeners) notify({
        kind: 'knowledge', projectId, state: 'error', complete: false, plansTotal: 0, todosTotal: 0, plans: [], todos: [],
      });
      current.dispose();
    });
    const stopRuntime = subscribeRuntimeEndpointChanged(({ runtimeKey, previousRuntimeKey }) => {
      if (runtimeKey !== previousRuntimeKey) current.dispose();
    });
    current.dispose = () => {
      if (disposed) return;
      disposed = true;
      listeners.clear();
      stopRefresh();
      stopStore();
      stopProjects();
      stopRuntime();
      observers.delete(key);
    };
    observers.set(key, current);
    observer = current;
  }
  observer.listeners.add(listener);
  listener(observer.snapshot);
  const current = observer;
  return () => {
    current.listeners.delete(listener);
    if (!current.listeners.size) current.dispose();
  };
};

const fetchGuestPlan = async (project: ProjectRef, planId: string) => {
  const runtimeKey = getRuntimeKey();
  let plan: Awaited<ReturnType<typeof fetchProjectPlan>> = null;
  try {
    if (planId !== '.' && planId !== '..') plan = await fetchProjectPlan(project, planId);
  } catch (error) {
    if (runtimeKey !== getRuntimeKey()) throw new HostRequestError('HOST_UNAVAILABLE', 'The connection changed.');
    if (error instanceof ProjectPlanTooLargeError) throw new HostRequestError('FILE_TOO_LARGE', 'The plan file is too large to read.');
    throw error;
  }
  if (runtimeKey !== getRuntimeKey()) throw new HostRequestError('HOST_UNAVAILABLE', 'The connection changed.');
  if (resolveProjectContextId(guestProject(project.id)) !== resolveProjectContextId(project) || !plan || plan.id !== planId) {
    throw new HostRequestError('NOT_FOUND', 'That plan is not in this project.');
  }
  return plan;
};

const guestPlanContent = z.object({ id: z.string(), title: z.string(), body: z.string() });

export const readGuestKnowledgePlan = async ({ projectId, planId }: GuestKnowledgePlanRequest): Promise<GuestKnowledgePlanContent> => {
  const result = guestPlanContent.safeParse(await fetchGuestPlan(guestProject(projectId), planId));
  if (!result.success) throw new HostRequestError('HOST_REJECTED', 'The plan could not be read.');
  return result.data;
};

const requireNotesOwner = (directory: string, project: ProjectRef) => {
  const { projects, activeProjectId } = useProjectsStore.getState();
  const session = useSessionUIStore.getState();
  const inputs = {
    projects, activeProjectId, worktreesByProject: session.availableWorktreesByProject,
    chatDraftOpen: session.newSessionDraft.open, chatDraftTarget: session.newSessionDraft.target,
    chatsRoot: getChatsRoot(),
  };
  const contextId = resolveProjectContextId(project);
  if (resolveProjectContextId(resolveProjectContextOwner({ ...inputs, directory })) !== contextId
    || resolveProjectContextId(resolveProjectContextOwner({ ...inputs, directory: session.currentSessionDirectory })) !== contextId) {
    throw new HostRequestError('HOST_REJECTED', 'That plan belongs to another project. Open a session in that project first.');
  }
  return contextId;
};

export const openGuestKnowledgePlan = async (
  { projectId, planId }: GuestKnowledgePlanRequest,
  getDirectories: () => { frame: string | null; visible: string | null },
  authorize: () => void,
): Promise<void> => {
  if (isVSCodeRuntime() || isMiniChatWindow()) throw new HostRequestError('UNSUPPORTED', 'This OpenChamber surface has no Notes panel.');
  const project = guestProject(projectId);
  const { frame, visible } = getDirectories();
  if (!frame || !visible) throw new HostRequestError('NO_DIRECTORY', 'No chat or project is open.');
  const contextId = requireNotesOwner(frame, project);
  await fetchGuestPlan(project, planId);
  authorize();
  const current = getDirectories();
  if (current.frame !== frame || current.visible !== visible) throw new HostRequestError('HOST_REJECTED', 'The open chat or project changed.');
  requireNotesOwner(frame, project);

  const onPhone = isMobileSurfaceRuntime();
  if (onPhone && !openMobileWorkspace({ tab: 'notes' })) {
    throw new HostRequestError('UNSUPPORTED', 'This OpenChamber surface has no Notes panel.');
  }
  const before = useUIStore.getState();
  const forwarded = before.openProjectKnowledgePlan(visible, contextId, planId) === 'forwarded';
  if (forwarded) return;
  if (!onPhone) {
    const state = useUIStore.getState();
    const key = normalizeContextPanelDirectoryKey(visible);
    if (!shownContextModes(state.contextPanelByDirectory[key], state.contextSurfaceZones).has('notes')) {
      useUIStore.setState({
        projectContextTab: before.projectContextTab,
        projectKnowledgePlanRequest: before.projectKnowledgePlanRequest,
      });
      throw new HostRequestError('UNSUPPORTED', 'The Notes panel cannot open here.');
    }
  }
};
