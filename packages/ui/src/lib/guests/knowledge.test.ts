import { beforeEach, expect, spyOn, test } from 'bun:test';

import { HostRequestError, type GuestKnowledgeSnapshot } from '@openchamber/sdk';
import { Window } from 'happy-dom';
import { setContextActionForwarder } from '@/lib/contextWindow/routing';
import * as miniChatWindow from '@/lib/miniChatWindow';
import { resolveProjectContextId } from '@/lib/projectContextApi';
import { EMPTY_PROJECT_CONTEXT_ENTRY, useProjectContextStore } from '@/stores/useProjectContextStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';

import { listGuestKnowledge, observeGuestKnowledge, openGuestKnowledgePlan, readGuestKnowledgePlan } from './knowledge';

const project = { id: 'project-registry-id', path: '/repo', addedAt: 1 };
const other = { id: 'other-project', path: '/other', addedAt: 1 };
const contextId = resolveProjectContextId(project);
const target = { projectId: project.id, planId: 'main' };
const responsePlan = { id: 'main', title: 'Build', body: '## Steps', raw: '# Build\n\n## Steps', path: '/private/main.md', file: 'main.md', pinned: true };

const installTestWindow = () => {
  const dom = new Window({ url: 'http://test.local' });
  const globals = Object.entries({ window: dom, document: dom.document });
  const originals = globals.map(([key]) => Object.getOwnPropertyDescriptor(globalThis, key));
  for (const [key, value] of globals) Object.defineProperty(globalThis, key, { configurable: true, value });
  return { dom, restore: async () => {
    await dom.happyDOM.close();
    globals.forEach(([key], index) => {
      const descriptor = originals[index];
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  } };
};

const rejectionCode = async <T>(call: () => Promise<T>): Promise<string | undefined> => {
  try {
    await call();
  } catch (error) {
    if (error instanceof HostRequestError) return error.code;
    throw error;
  }
};

beforeEach(() => {
  useProjectsStore.setState({ projects: [project, other], hasServerSnapshot: true, activeProjectId: project.id });
  useProjectContextStore.getState().reset();
  useUIStore.setState({ contextPanelByDirectory: {}, projectContextTab: 'notes', projectKnowledgePlanRequest: null });
  useSessionUIStore.setState({ currentSessionDirectory: project.path });
});

test('a one-shot knowledge read refreshes a cached empty result and reports failure with retained data', async () => {
  useProjectContextStore.setState({ entries: { [contextId]: { ...EMPTY_PROJECT_CONTEXT_ENTRY, loaded: true } } });
  const entries = {
    notes: [{ id: 'private', body: 'Private note', pinned: false, createdAt: 1, updatedAt: 1, source: 'manual' as const }],
    sharedPlansDir: '/private/shared',
    notesTodosStore: 'local:secret',
    plans: [
      { id: 'main', title: 'Build', file: 'main.md', createdAt: 1, pinned: true },
      { id: 'shared:steps.md', title: 'Steps', file: 'steps.md', createdAt: 2, pinned: false, source: 'shared' as const,
        progress: { done: 1, total: 3 }, session: { sessionId: 's1', linkedAt: 2 } },
    ],
    todos: [{ id: 'todo', text: 'Write code', completed: false, createdAt: 3 },
      { id: 'later', text: 'Review code', completed: true, createdAt: 4, planId: 'main', dependsOn: ['todo'] }],
  };
  const snapshot = {
    kind: 'knowledge', projectId: project.id, state: 'ready', complete: true, plansTotal: 2, todosTotal: 2,
    plans: [
      { id: 'main', title: 'Build', createdAt: 1, source: 'personal', progress: null, sessionId: null },
      { id: 'shared:steps.md', title: 'Steps', createdAt: 2, source: 'shared', progress: { done: 1, total: 3 }, sessionId: 's1' },
    ],
    todos: [
      { id: 'todo', text: 'Write code', completed: false, createdAt: 3, planId: null, dependsOn: [] },
      { id: 'later', text: 'Review code', completed: true, createdAt: 4, planId: 'main', dependsOn: ['todo'] },
    ],
  };
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(entries));
  try {
    expect(await listGuestKnowledge(project.id)).toEqual(snapshot);
    network.mockImplementation(async () => Response.json({
      ...entries, plans: entries.plans.slice(0, 1), sharedPlansError: 'Cannot resolve the shared plans folder',
    }));
    expect(await listGuestKnowledge(project.id)).toEqual({ ...snapshot, complete: false });
    network.mockImplementation(async () => new Response(null, { status: 500 }));
    expect(await listGuestKnowledge(project.id)).toEqual({ ...snapshot, state: 'error', complete: false });
    expect(await rejectionCode(() => listGuestKnowledge('unregistered'))).toBe('NOT_FOUND');
    network.mockImplementation(async () => Response.json({ plans: [], todos: [], notes: [] }));
    expect(await listGuestKnowledge(project.id)).toMatchObject({ state: 'ready', complete: true, plans: [], todos: [] });
  } finally {
    network.mockRestore();
  }
});

test('lists both collections past the first page and watches only the first page', async () => {
  const plans = Array.from({ length: 250 }, (_, index) => ({
    id: `plan-${index}`, file: `${index}.md`, title: `Plan ${index}`, createdAt: index, pinned: false,
    session: index === 230 ? { sessionId: 'linked-session', linkedAt: 231 } : undefined,
  }));
  const todos = Array.from({ length: 250 }, (_, index) => ({
    id: `todo-${index}`, text: `Todo ${index}`, createdAt: index, completed: false,
  }));
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ plans, todos, notes: [] }));
  const summary = { state: 'ready', complete: false, plansTotal: 250, todosTotal: 250 };
  try {
    const first = await listGuestKnowledge(project.id);
    expect(first).toMatchObject(summary);
    expect(first.plans.map(({ id }) => id)).toEqual(plans.slice(0, 200).map(({ id }) => id));
    expect(first.todos.map(({ id }) => id)).toEqual(todos.slice(0, 200).map(({ id }) => id));

    const second = await listGuestKnowledge(project.id, { plansOffset: 200, todosOffset: 200 });
    expect(second).toMatchObject(summary);
    expect(second.plans.map(({ id }) => id)).toEqual(plans.slice(200).map(({ id }) => id));
    expect(second.plans.find(({ id }) => id === 'plan-230')?.sessionId).toBe('linked-session');
    expect(second.todos.map(({ id }) => id)).toEqual(todos.slice(200).map(({ id }) => id));

    const mixed = await listGuestKnowledge(project.id, { plansOffset: 200 });
    expect(mixed.plans).toEqual(second.plans);
    expect(mixed.todos).toEqual(first.todos);
    const { restore } = installTestWindow();
    const snapshots: GuestKnowledgeSnapshot[] = [];
    const stop = observeGuestKnowledge(project.id, (snapshot) => snapshots.push(snapshot));
    try {
      expect(snapshots[0]).toEqual(first);
    } finally {
      stop();
      await restore();
    }
  } finally {
    network.mockRestore();
  }
});

test('plan reads use the registered project and expose only id, title and body', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = String(input);
    if (path.endsWith(`/api/project-context/${contextId}/plans/main`)) return Response.json(responsePlan);
    return new Response(null, { status: 404 });
  });
  try {
    expect(await rejectionCode(() => readGuestKnowledgePlan({ ...target, projectId: 'unknown' }))).toBe('NOT_FOUND');
    expect(network).not.toHaveBeenCalled();
    expect(await rejectionCode(() => readGuestKnowledgePlan({ ...target, planId: 'gone' }))).toBe('NOT_FOUND');
    expect(await readGuestKnowledgePlan(target)).toEqual({ id: 'main', title: 'Build', body: '## Steps' });
  } finally {
    network.mockRestore();
  }
});

test('Mini Chat refuses to open a plan without fetching it or changing Notes, but can read it', async () => {
  const mini = spyOn(miniChatWindow, 'isMiniChatWindow');
  mini.mockReturnValue(true);
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(responsePlan));
  try {
    const directories = () => ({ frame: project.path, visible: project.path });
    expect(await rejectionCode(() => openGuestKnowledgePlan(target, directories, () => {}))).toBe('UNSUPPORTED');
    expect(network).not.toHaveBeenCalled();
    const state = useUIStore.getState();
    expect(state).toMatchObject({ projectContextTab: 'notes', projectKnowledgePlanRequest: null, contextPanelByDirectory: {} });
    expect(await readGuestKnowledgePlan(target)).toEqual({ id: 'main', title: 'Build', body: '## Steps' });
  } finally {
    network.mockRestore();
    mini.mockRestore();
  }
});

test('subscriptions share refetches and release refresh listeners when the last frame leaves', async () => {
  const { dom, restore } = installTestWindow();
  let body = 'First';
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () =>
    Response.json({ plans: [], notes: [], todos: [{ id: 'todo', text: body, completed: false, createdAt: 1 }] }));
  const first: string[] = [];
  const second: string[] = [];
  let ready: (() => void) | undefined;
  const nextReady = () => new Promise<void>((resolve) => { ready = resolve; });
  const initial = nextReady();
  const closeFirst = observeGuestKnowledge(project.id, (snapshot) => {
    first.push(snapshot.state === 'ready' ? snapshot.todos[0]?.text ?? '' : snapshot.state);
  });
  const closeSecond = observeGuestKnowledge(project.id, (snapshot) => {
    second.push(snapshot.state === 'ready' ? snapshot.todos[0]?.text ?? '' : snapshot.state);
    if (snapshot.state === 'ready') ready?.();
  });
  try {
    await initial;
    expect(first[0]).toBe('loading');
    expect(first.at(-1)).toBe('First');
    expect(second).toEqual(first);
    expect(network.mock.calls).toHaveLength(1);
    closeFirst();
    body = 'After focus';
    const refreshed = nextReady();
    dom.dispatchEvent(new dom.Event('focus'));
    await refreshed;
    expect(first.at(-1)).toBe('First');
    expect(second).toEqual(['loading', 'First', 'After focus']);
    expect(network.mock.calls).toHaveLength(2);
    closeSecond();
    dom.dispatchEvent(new dom.Event('focus'));
    await Promise.resolve();
    expect(network.mock.calls).toHaveLength(2);
  } finally {
    closeFirst();
    closeSecond();
    network.mockRestore();
    await restore();
  }
});

test('opening a plan forwards to the detached Notes owner without creating local state', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(responsePlan));
  const sent: unknown[][] = [];
  setContextActionForwarder((action, args) => {
    sent.push([action, ...args]);
    return true;
  });
  try {
    await openGuestKnowledgePlan(target, () => ({ frame: project.path, visible: project.path }), () => {});
    expect(sent).toEqual([['openProjectKnowledgePlan', project.path, contextId, target.planId]]);
    const state = useUIStore.getState();
    expect(state.projectContextTab).toBe('notes');
    expect(state.projectKnowledgePlanRequest).toBeNull();
    expect(state.contextPanelByDirectory[project.path]).toBeUndefined();
  } finally {
    setContextActionForwarder(null);
    network.mockRestore();
  }
});

test('opening checks the current Notes owner before reading and only reveals an existing plan', async () => {
  const network = spyOn(globalThis, 'fetch').mockImplementation(async (input) =>
    String(input).endsWith('/plans/main') ? Response.json(responsePlan) : new Response(null, { status: 404 }));
  const directories = () => ({ frame: project.path, visible: project.path });
  const authorize = () => {};
  try {
    expect(await rejectionCode(() => openGuestKnowledgePlan({ ...target, projectId: 'unknown' }, directories, authorize))).toBe('NOT_FOUND');
    expect(await rejectionCode(() => openGuestKnowledgePlan({ ...target, projectId: other.id }, directories, authorize))).toBe('HOST_REJECTED');
    expect(await rejectionCode(() => openGuestKnowledgePlan(target, () => ({ frame: null, visible: null }), authorize))).toBe('NO_DIRECTORY');
    expect(network).not.toHaveBeenCalled();
    expect(await rejectionCode(() => openGuestKnowledgePlan({ ...target, planId: 'missing' }, directories, authorize))).toBe('NOT_FOUND');
    expect(useUIStore.getState().projectKnowledgePlanRequest).toBeNull();
    const previous = { projectContextId: 'other-context', planId: 'previous' };
    useUIStore.setState({ projectContextTab: 'todos', projectKnowledgePlanRequest: previous });
    expect(await rejectionCode(() => openGuestKnowledgePlan(target, () => ({ frame: project.path, visible: ' ' }), authorize))).toBe('UNSUPPORTED');
    expect(useUIStore.getState().projectContextTab).toBe('todos');
    expect(useUIStore.getState().projectKnowledgePlanRequest).toEqual(previous);
    await openGuestKnowledgePlan(target, directories, authorize);
    expect(useUIStore.getState().projectContextTab).toBe('plans');
    expect(useUIStore.getState().projectKnowledgePlanRequest).toEqual({ projectContextId: contextId, planId: 'main' });
    expect(useUIStore.getState().contextPanelByDirectory[project.path]?.tabs.some((tab) => tab.mode === 'notes')).toBe(true);
  } finally {
    network.mockRestore();
  }
});
