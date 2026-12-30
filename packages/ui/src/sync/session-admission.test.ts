import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { Window } from 'happy-dom';
import { getOpenCodeTrustSnapshot, settleOpenCodeTrust, forgetOpenCodeTrustDeclines, requestOpenCodeTrust, subscribeOpenCodeTrust } from '@/lib/opencodeTrust';
import { ensureChatsRootDirectory } from '@/lib/chatDirectories';
import { configureRuntimeUrlResolver, getRuntimeUrlResolver, setRuntimeUrlResolver } from '@/lib/runtime-url';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import type { Session } from '@/lib/opencode/model';
import type { RuntimeAPIs } from '@/lib/api/types';
import { registerRuntimeAPIs } from '@/contexts/runtimeAPIRegistry';
import { materializeOpenDraftSession, useSessionUIStore } from './session-ui-store';
import { admitSession, isSessionAdmitted, nestedLineageProject, subscribeSessionAdmission, withAdmittedLineage } from './session-admission';
import { applySessionEventsToGlobalSessions } from './session-event-router';
import type { SyncEvent } from '@/lib/opencode/events';
import { z } from 'zod';
import { useGlobalSyncStore } from './global-sync-store';
import { ChildStoreManager } from './child-store';
import { createEventRoutingIndex, handleEvent } from './sync-context';
import { replaceGlobalSessionStatusById, useGlobalSessionStatusStore } from './global-session-status';
import { resetGlobalBlockingRequests, useGlobalBlockingRequestsStore } from './global-blocking-requests';
import { resyncBlockingRequestsForDirectory, resyncDetachedChildRequests } from './blocking-request-recovery';
import { recoverDirectoriesAfterGap, resyncDirectoryAfterReconnect } from './session-reconnect-recovery';
import { detachedChildren, heldDetachedRequests } from './detached-child';
import { findBlockingRequestTarget } from './session-request-hooks';
import { setSyncRefs } from './sync-refs';
import { noteSessionChildEvent } from './session-children-window';
import { opencodeClient } from '@/lib/opencode/client';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { startNestedSessionOwnerDiscovery } from '@/components/session/sidebar/sessions/nestedSessionOwnerDiscovery';

const session = (id: string, directory: string): Session => ({
  id, directory, projectID: 'external', title: id, time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
const patchDirectory = (sessionID: string, directory: string): SyncEvent => ({ type: 'session.patched', properties: { sessionID, patch: { directory } } });
/** OpenCode reports a session's move: the record leaves `from` for `to`. */
const moveSession = (id: string, to: string, from = '/kept') => {
  useGlobalSessionsStore.getState().upsertSession(session(id, from));
  applySessionEventsToGlobalSessions([patchDirectory(id, to)]);
};
const settle = async () => { for (let i = 0; i < 40; i += 1) await Promise.resolve(); };
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
};
const originalFetch = globalThis.fetch;
const originalResolver = getRuntimeUrlResolver();
const originalProjects = useProjectsStore.getState();
const originalGlobal = useGlobalSessionsStore.getState();
const originalUI = useSessionUIStore.getState();
let trusted = false;
let runsCode = true;
let registrations: string[];
let trustWrites = 0;
let trustReads = 0;
let trustFailures = 0;
let registrationReads = 0;
let registrationFailures = 0;
let registeredProjectPath: string | null = null;
let canonicalDirectory: string | null = null;
let canonicalTrustPending = false;
let onTrustRead: ((directory: string) => void | Promise<void>) | null = null;
let onRegistration: ((sessionId: string) => void | Promise<void>) | null = null;
let holdGitLookup: (() => Promise<void>) | null = null;
let coldLinkedDirectory: string | null = null;
let resolveColdGitListing: (() => void) | null = null;
let coldGitListing: Promise<void>;

const requireCanonicalApproval = (name: string) => {
  const alias = `/tmp/${name}`;
  const canonical = `/private/tmp/${name}`;
  trusted = true;
  canonicalDirectory = canonical;
  registeredProjectPath = canonical;
  canonicalTrustPending = true;
  return { alias, canonical };
};

const watchTrustPrompt = () => {
  const prompted = deferred<string>();
  const unsubscribe = subscribeOpenCodeTrust(() => {
    const directory = getOpenCodeTrustSnapshot()?.directory;
    if (directory) prompted.resolve(directory);
  });
  return { prompt: prompted.promise, unsubscribe };
};

beforeEach(() => {
  trusted = false; runsCode = true; registrations = []; trustWrites = 0;
  trustReads = 0; trustFailures = 0; registrationReads = 0; registrationFailures = 0; registeredProjectPath = null;
  canonicalDirectory = null;
  canonicalTrustPending = false;
  onTrustRead = null;
  onRegistration = null;
  holdGitLookup = null;
  coldLinkedDirectory = null;
  coldGitListing = new Promise((resolve) => { resolveColdGitListing = resolve; });
  forgetOpenCodeTrustDeclines();
  configureRuntimeUrlResolver({ apiBaseUrl: 'https://admission.test' });
  useProjectsStore.setState({ hasServerSnapshot: true, serverSnapshotFailed: false, projects: [{ id: 'kept', path: '/kept' }], activeProjectId: 'kept' });
  useGlobalSessionsStore.setState({ activeSessions: [], archivedSessions: [], entityById: new Map(), hasLoaded: true });
  useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, availableWorktreesByProject: new Map() });
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(String(input));
    if (url.pathname === '/api/fs/home') return Response.json({ home: '/home', chatsRoot: '/managed/chats' });
    if (url.pathname === '/api/git/project-worktrees' || url.pathname === '/api/git/projects') {
      const { directories } = z.object({ directories: z.array(z.string()) }).parse(JSON.parse(String(init?.body)));
      if (url.pathname === '/api/git/project-worktrees') resolveColdGitListing?.();
      if (holdGitLookup) await holdGitLookup();
      return Response.json({ projects: directories.map((directory) => ({ directory, isGitRepository: false,
        worktrees: directory === coldLinkedDirectory ? [{ path: '/kept/repo' }, { path: directory }]
          : directory === '/kept/repo' ? [{ path: '/kept/repo' }, { path: '/trees/nested' }] : [],
      })) });
    }
    if (url.pathname === '/api/opencode/trust') {
      const directory = url.searchParams.get('directory') ?? '/outside';
      if (init?.method === 'POST') {
        const answered = JSON.parse(String(init.body)).directory;
        if (answered === canonicalDirectory) canonicalTrustPending = false;
        else trusted = true;
        trustWrites += 1;
      } else {
        trustReads += 1;
        if (trustFailures-- > 0) return new Response(null, { status: 503 });
        if (onTrustRead) await onTrustRead(directory);
      }
      return Response.json({ directory, trusted: (trusted || !runsCode) && !(canonicalTrustPending && directory === canonicalDirectory),
        fingerprint: runsCode ? 'fingerprint' : null,
        items: runsCode ? [{ kind: 'mcp', source: 'opencode.json', name: 'local', detail: 'node server.js' }] : [],
      });
    }
    if (url.pathname === '/api/projects/session-directory') {
      registrationReads += 1;
      const body = JSON.parse(String(init?.body));
      if (onRegistration) await onRegistration(body.sessionId);
      if (registrationFailures-- > 0) return new Response(null, { status: 503 });
      if (canonicalTrustPending) {
        return Response.json({ code: 'opencode_trust_required', directory: canonicalDirectory }, { status: 403 });
      }
      registrations.push(body.directory);
      const path = registeredProjectPath ?? body.directory;
      if (!canonicalDirectory) return Response.json({ project: { id: path, path } });
      // The server moved the session; OpenCode reports it after the answer.
      const moved = canonicalDirectory;
      setTimeout(() => applySessionEventsToGlobalSessions([patchDirectory(body.sessionId, moved)]), 5);
      return Response.json({ project: { id: path, path }, directory: moved });
    }
    return Response.json({});
  };
});
afterEach(async () => {
  await settleOpenCodeTrust('skip');
  await settle();
  jest.useRealTimers();
  globalThis.fetch = originalFetch;
  setRuntimeUrlResolver(originalResolver);
  useProjectsStore.setState(originalProjects, true);
  useGlobalSessionsStore.setState(originalGlobal, true);
  useSessionUIStore.setState(originalUI, true);
});

describe('session admission', () => {
  test('opening a managed Chat under a registered parent does not switch the active project', async () => {
    await ensureChatsRootDirectory();
    useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }, { id: 'parent', path: '/managed' }] });
    const chat = session('ses_managed', '/managed/chats/today/session-1');
    useGlobalSessionsStore.getState().upsertSession(chat);

    await useSessionUIStore.getState().setCurrentSession(chat.id, chat.directory, { transition: 'submitted-draft' });

    expect(useSessionUIStore.getState().currentSessionId).toBe(chat.id);
    expect(useProjectsStore.getState().activeProjectId).toBe('kept');

    const projectChat = session('ses_project', '/managed/project-session');
    useGlobalSessionsStore.getState().upsertSession(projectChat);
    await useSessionUIStore.getState().setCurrentSession(projectChat.id, projectChat.directory);
    expect(useProjectsStore.getState().activeProjectId).toBe('parent');
  });
  test('a child stays under its associated parent without admitting the child folder', () => {
    const root = session('nested-root', '/trees/parent');
    const child = { ...session('worker', '/elsewhere'), parentID: root.id };
    useGlobalSessionsStore.getState().upsertSessions([root, child]);
    useSessionUIStore.setState({ nestedSessionOwners: new Map([[root.id, { directory: root.directory, projectId: 'kept', projectRoot: '/kept' }]]) });
    expect(withAdmittedLineage(child.id, child.directory)).toBe(root.directory);
    expect(nestedLineageProject(child.id, root.directory)?.id).toBe('kept');
    expect(nestedLineageProject(child.id, child.directory)).toBeNull();
    expect(isSessionAdmitted(child.directory)).toBe(false);
  });
  test('a child in a folder outside the projects shows its turn where its chat reads it', () => {
    const child = { ...session('worker', '/elsewhere'), parentID: 'lead' };
    useGlobalSessionsStore.getState().upsertSession(session('lead', '/kept'));
    const stores = new ChildStoreManager();
    const chat = stores.ensureChild('/kept', { bootstrap: false });
    const own = stores.ensureChild('/elsewhere', { bootstrap: false });
    const send = (event: SyncEvent) => handleEvent('/elsewhere', event, stores, createEventRoutingIndex(), getRuntimeKey());
    try {
      send({ type: 'session.created', properties: { info: child } });
      useGlobalSessionsStore.getState().upsertSession(child);
      // A copy left in the child's own folder must not draw the turn away from the chat.
      own.setState({ session_status: { worker: { type: 'idle' } } });
      send({ type: 'session.status', properties: { sessionID: 'worker', status: { type: 'busy' } } });
      expect(chat.getState().session.map(({ id }) => id)).toEqual(['worker']);
      expect(chat.getState().session_status.worker).toEqual({ type: 'busy' });
      expect(useGlobalSessionStatusStore.getState().statusById.get('worker')?.directory).toBe('/elsewhere');
      send({ type: 'session.idle', properties: { sessionID: 'worker' } });
      expect(chat.getState().session_status.worker).toEqual({ type: 'idle' });
    } finally {
      stores.disposeAll();
      replaceGlobalSessionStatusById(new Map());
    }
  });
  describe('a child in a folder outside the projects waits for an answer', () => {
    const originalFrames = {
      requestAnimationFrame: globalThis.requestAnimationFrame,
      cancelAnimationFrame: globalThis.cancelAnimationFrame,
    };
    let dom: Window;
    const request = { id: 'per_1', sessionID: 'worker', action: 'bash', resources: ['x'], save: [] };
    const originalLists = { forms: opencodeClient.listPendingForms, permissions: opencodeClient.listPendingPermissions, active: opencodeClient.getActiveSessionStatuses };
    let pending: (typeof request)[] = [];
    let listed: string[] = [];
    let stores: ChildStoreManager;
    const routing = createEventRoutingIndex();
    const send = (event: SyncEvent, directory = '/elsewhere') => handleEvent(directory, event, stores, routing, getRuntimeKey());
    const held = (directory: string) => stores.getChild(directory)?.getState().permission.worker?.map(({ id }) => id) ?? [];
    const reconnect = async () => {
      const runs: Promise<unknown>[] = [];
      recoverDirectoriesAfterGap(stores, (directory) => {
        const store = stores.getChild(directory);
        if (store) runs.push(resyncDirectoryAfterReconnect(directory, store, routing, 'stream-replayed', () => false));
      });
      await Promise.all(runs);
    };
    beforeEach(() => {
      dom = new Window();
      Object.assign(globalThis, {
        requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
        cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
      });
      pending = [request];
      listed = [];
      opencodeClient.listPendingForms = async () => [];
      opencodeClient.listPendingPermissions = async (options) => {
        const directories = options?.directories?.flatMap((directory) => directory ?? []) ?? [];
        listed.push(...directories);
        return directories.includes('/elsewhere') ? pending : [];
      };
      opencodeClient.getActiveSessionStatuses = async () => ({ worker: { type: 'busy' } });
      stores = new ChildStoreManager();
      stores.ensureChild('/kept', { bootstrap: false });
      stores.ensureChild('/elsewhere', { bootstrap: false });
      const child = { ...session('worker', '/elsewhere'), parentID: 'lead' };
      useGlobalSessionsStore.getState().upsertSession(session('lead', '/kept'));
      send({ type: 'session.created', properties: { info: child } });
      useGlobalSessionsStore.getState().upsertSession(child);
      send({ type: 'session.status', properties: { sessionID: 'worker', status: { type: 'busy' } } });
    });
    afterEach(async () => {
      opencodeClient.listPendingForms = originalLists.forms;
      opencodeClient.listPendingPermissions = originalLists.permissions;
      opencodeClient.getActiveSessionStatuses = originalLists.active;
      stores.disposeAll();
      replaceGlobalSessionStatusById(new Map());
      resetGlobalBlockingRequests();
      Object.assign(globalThis, originalFrames);
      await dom.happyDOM.close();
    });
    test('the card survives a reconnect, a wake and a reload of the parent folder, and an answer clears it', async () => {
      send({ type: 'permission.asked', properties: request });
      expect(held('/kept')).toEqual(['per_1']);
      await reconnect();
      expect([held('/kept'), held('/elsewhere')]).toEqual([['per_1'], []]);
      const parent = stores.ensureChild('/kept', { bootstrap: false });
      await resyncBlockingRequestsForDirectory('/kept', parent);
      expect(held('/kept')).toEqual(['per_1']);
      expect(heldDetachedRequests('/kept', parent.getState().permission)).toEqual(parent.getState().permission.worker);
      send({ type: 'permission.replied', properties: { sessionID: 'worker', requestID: 'per_1' } });
      expect([held('/kept'), held('/elsewhere')]).toEqual([[], []]);
      expect(useGlobalBlockingRequestsStore.getState().bySession.has('worker')).toBe(false);
    });
    test('a request answered or asked during a gap is caught up', async () => {
      await reconnect();
      expect(held('/kept')).toEqual(['per_1']);
      expect(useGlobalBlockingRequestsStore.getState().bySession.get('worker')).toMatchObject({ directory: '/elsewhere', permissions: [{ id: 'per_1' }] });
      pending = [];
      await reconnect();
      expect(held('/kept')).toEqual([]);
      expect(useGlobalBlockingRequestsStore.getState().bySession.has('worker')).toBe(false);
    });
    test('an answer clears the card from the parent folder after the child folder becomes a project', () => {
      send({ type: 'permission.asked', properties: request });
      stores.ensureChild('/elsewhere', { bootstrap: false }).setState({ session: [{ ...session('worker', '/elsewhere'), parentID: 'lead' }] });
      useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }, { id: 'added', path: '/elsewhere' }] });
      send({ type: 'permission.replied', properties: { sessionID: 'worker', requestID: 'per_1' } });
      expect(held('/kept')).toEqual([]);
    });
    test('opening the parent folder shows it', async () => {
      expect(detachedChildren('/kept', ['lead', 'worker']).map(({ id }) => id)).toEqual(['worker']);
      await resyncDetachedChildRequests('/kept', stores.ensureChild('/kept', { bootstrap: false }));
      expect(held('/kept')).toEqual(['per_1']);
    });
    test('the badge follows the answer when the folder stopped being a project while it waited', () => {
      setSyncRefs(opencodeClient.getSdkClient(), stores, '/kept', () => {});
      const badge = () => findBlockingRequestTarget([{ sessionID: 'worker', directory: '/elsewhere' }], 'permission')?.reveal ?? null;
      useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }, { id: 'left', path: '/elsewhere' }] });
      stores.ensureChild('/elsewhere', { bootstrap: false }).setState({ session: [{ ...session('worker', '/elsewhere'), parentID: 'lead' }] });
      send({ type: 'permission.asked', properties: request });
      expect(held('/elsewhere')).toEqual(['per_1']);
      useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }] });
      expect(badge()).toEqual({ kind: 'request', requestID: 'per_1' });
      send({ type: 'permission.replied', properties: { sessionID: 'worker', requestID: 'per_1' } });
      expect(badge()).toBeNull();
    });
    test('a child folder that cannot be read does not fail the refresh of its parent folder', async () => {
      const list = opencodeClient.listPendingPermissions;
      opencodeClient.listPendingPermissions = async (options) => {
        if (options?.directories?.includes('/elsewhere')) throw new Error('403');
        return list(options);
      };
      send({ type: 'permission.asked', properties: request });
      expect((await resyncBlockingRequestsForDirectory('/kept', stores.ensureChild('/kept', { bootstrap: false }), ['lead', 'worker'])).succeeded).toBe(true);
      expect(held('/kept')).toEqual(['per_1']);
    });
    test('the folder of a finished child is left alone', async () => {
      send({ type: 'session.idle', properties: { sessionID: 'worker' } });
      await resyncBlockingRequestsForDirectory('/kept', stores.ensureChild('/kept', { bootstrap: false }));
      expect(listed).not.toContain('/elsewhere');
    });
  });
  test('an open child follows its folder out of the projects and back in', async () => {
    const child = { ...session('worker', '/elsewhere'), parentID: 'lead' };
    useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }, { id: 'left', path: '/elsewhere' }] });
    useGlobalSessionsStore.getState().upsertSession(session('lead', '/kept'));
    useGlobalSessionsStore.getState().upsertSession(child);
    useSessionUIStore.setState({ currentSessionId: 'worker', currentSessionDirectory: '/elsewhere' });
    const stop = subscribeSessionAdmission();
    const selected = () => [useSessionUIStore.getState().currentSessionId, useSessionUIStore.getState().currentSessionDirectory];
    useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }] });
    await settle();
    expect(selected()).toEqual(['worker', '/kept']);
    useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }, { id: 'left', path: '/elsewhere' }] });
    await settle();
    stop();
    expect(selected()).toEqual(['worker', '/elsewhere']);
    expect(useGlobalSessionsStore.getState().entityById.get('worker')?.directory).toBe('/elsewhere');
  });
  test('an event that names no folder reaches a child known only to its folder', () => {
    const child = { ...session('inside', '/kept'), parentID: 'lead' };
    useGlobalSessionsStore.getState().upsertSession(session('lead', '/kept'));
    noteSessionChildEvent({ type: 'session.created', properties: { info: child } });
    const stores = new ChildStoreManager();
    const store = stores.ensureChild('/kept', { bootstrap: false });
    store.setState({ session: [child] });
    handleEvent('global', { type: 'session.patched', properties: { sessionID: 'inside', patch: { time: { archived: 5 } } } }, stores, createEventRoutingIndex(), getRuntimeKey());
    expect(store.getState().session).toEqual([]);
    stores.disposeAll();
  });
  test('a cold open waits for a nested checkout association without adding a project', async () => {
    runsCode = false;
    useProjectsStore.setState({ hasServerSnapshot: false, projects: [] });
    coldLinkedDirectory = '/cold-linked';
    const record = session('cold', coldLinkedDirectory);
    useGlobalSessionsStore.getState().upsertSession(record);
    const open = admitSession(record.id, record.directory, true);
    await settle();
    expect(registrationReads).toBe(0);
    useProjectsStore.setState({ hasServerSnapshot: true, projects: [{ id: 'kept', path: '/kept' }] });
    await coldGitListing;
    expect(registrationReads).toBe(0);
    useSessionUIStore.setState({ nestedSessionOwners: new Map([[record.id, { projectId: 'kept', projectRoot: '/kept', directory: record.directory }]]) });
    expect(await open).toBe(record.directory);
    expect(registrationReads).toBe(0);
  });
  test('opening a confirmed nested checkout checks its own trust without registering it', async () => {
    const record = session('linked', '/trees/linked');
    useGlobalSessionsStore.getState().upsertSession(record);
    const owner = { directory: record.directory, projectId: 'kept', projectRoot: '/kept' };
    useSessionUIStore.setState({ nestedSessionOwners: new Map([[record.id, owner]]) });
    useSessionUIStore.getState().setCurrentSession(record.id, record.directory);
    await settle();
    expect(getOpenCodeTrustSnapshot()?.directory).toBe(record.directory);
    await settleOpenCodeTrust('skip');
    await settle();
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    expect(registrationReads).toBe(0);

    useSessionUIStore.getState().setCurrentSession(record.id, record.directory);
    await settle();
    useProjectsStore.setState({ projects: [] });
    await settleOpenCodeTrust('trust');
    await settle();
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    expect(registrationReads).toBe(0);
  });

  test('a linked checkout of a nested repository shows until its folder trust is declined; a clone stays hidden', async () => {
    const originalSync = useGlobalSyncStore.getState();
    useGlobalSyncStore.getState().actions.set({ projects: [
      { id: 'repo', worktree: '/kept/repo', vcs: 'git', time: { created: 1, updated: 1 }, sandboxes: [] },
    ] });
    const linked = { ...session('nested', '/trees/nested'), projectID: 'repo' };
    const clone = { ...session('clone', '/trees/clone'), projectID: 'repo' };
    useGlobalSessionsStore.getState().upsertSessions([linked, clone]);
    const associated = new Promise<void>((resolve) => {
      const stop = useSessionUIStore.subscribe((state) => {
        if (state.nestedSessionOwners.size) { stop(); resolve(); }
      });
    });
    const discovery = startNestedSessionOwnerDiscovery();
    try {
      await associated;
      const owners = useSessionUIStore.getState().nestedSessionOwners;
      expect(owners.get(linked.id)).toEqual({ directory: linked.directory, projectId: 'kept', projectRoot: '/kept' });
      expect(owners.has(clone.id)).toBe(false);

      useSessionUIStore.getState().setCurrentSession(linked.id, linked.directory);
      await settle();
      expect(getOpenCodeTrustSnapshot()?.directory).toBe(linked.directory);
      await settleOpenCodeTrust('skip');
      await settle();
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
      expect(useSessionUIStore.getState().nestedSessionOwners.has(linked.id)).toBe(false);
      expect(registrationReads).toBe(0);
    } finally {
      discovery.dispose();
      useGlobalSyncStore.setState(originalSync, true);
    }
  });

  test('retries a failed trust read after backoff without waiting for a new global load', async () => {
    jest.useFakeTimers();
    trusted = true;
    trustFailures = 1;
    const stop = subscribeSessionAdmission();
    try {
      moveSession('retry-trust', '/retry-trust');
      await settle();
      expect(trustReads).toBe(1);
      expect(isSessionAdmitted('/retry-trust')).toBe(false);
      jest.advanceTimersByTime(999); await settle();
      expect(trustReads).toBe(1);
      jest.advanceTimersByTime(1); await settle();
      expect(trustReads).toBe(2);
      expect(isSessionAdmitted('/retry-trust')).toBe(true);
    } finally { stop(); }
  });

  test('sessions already in unknown folders are never registered or prompted', async () => {
    runsCode = false;
    useGlobalSessionsStore.getState().upsertSession(session('history', '/history'));
    useGlobalSessionsStore.getState().upsertSession({ ...session('archived', '/archive-only'), time: { created: 1, updated: 1, archived: 2 } });
    const stop = subscribeSessionAdmission();
    try {
      await settle();
      useGlobalSessionsStore.getState().upsertSession(session('history-new', '/history-new'));
      await settle();
      expect(trustReads).toBe(0);
      expect(registrations).toEqual([]);
      expect(getOpenCodeTrustSnapshot()).toBeNull();
      expect(isSessionAdmitted('/history')).toBe(false);
    } finally { stop(); }
  });

  test('a move between unknown folders registers nothing', async () => {
    runsCode = false;
    const stop = subscribeSessionAdmission();
    try {
      moveSession('removed-project', '/elsewhere', '/removed-project');
      await settle();
      expect(trustReads).toBe(0);
      expect(registrations).toEqual([]);
    } finally { stop(); }
  });

  test('VS Code never adds workspace folders on its own, even for a move', async () => {
    const vscodeRuntime: Pick<RuntimeAPIs, 'runtime'> = { runtime: { platform: 'vscode', isDesktop: false, isVSCode: true, label: 'VS Code' } };
    // SAFETY: admission reads only the runtime flag. Adding a workspace folder
    // would first read trust, which the test counts.
    registerRuntimeAPIs(vscodeRuntime as RuntimeAPIs);
    runsCode = false;
    useGlobalSessionsStore.getState().upsertSession(session('vscode-history', '/vscode-history'));
    const stop = subscribeSessionAdmission();
    try {
      moveSession('vscode-moved', '/vscode-moved');
      await settle();
      expect(trustReads).toBe(0);
      expect(registrations).toEqual([]);
    } finally {
      stop();
      registerRuntimeAPIs(null);
    }
  });

  test('retries failed registration, bounds repeated failures and cancels retries on disposal', async () => {
    jest.useFakeTimers();
    trusted = true;
    registrationFailures = 100;
    const stop = subscribeSessionAdmission();
    try {
      moveSession('retry-registration', '/retry-registration');
      await settle();
      for (const delay of [1000, 2000, 4000]) { jest.advanceTimersByTime(delay); await settle(); }
      expect(registrationReads).toBe(4);
      jest.advanceTimersByTime(60_000); await settle();
      expect(registrationReads).toBe(4);
      expect(isSessionAdmitted('/retry-registration')).toBe(false);
    } finally { stop(); }

    const dispose = subscribeSessionAdmission();
    moveSession('disposed', '/disposed');
    await settle();
    const reads = registrationReads;
    dispose();
    jest.advanceTimersByTime(60_000); await settle();
    expect(registrationReads).toBe(reads);
  });

  test('a transient registration failure recovers on the first retry', async () => {
    jest.useFakeTimers();
    trusted = true;
    registrationFailures = 1;
    const stop = subscribeSessionAdmission();
    try {
      moveSession('transient-registration', '/transient-registration');
      await settle();
      expect(registrationReads).toBe(1);
      expect(isSessionAdmitted('/transient-registration')).toBe(false);
      jest.advanceTimersByTime(1000); await settle();
      expect(registrationReads).toBe(2);
      expect(isSessionAdmitted('/transient-registration')).toBe(true);
    } finally { stop(); }
  });

  test('a declined move stays hidden, keeps the raw record and is not asked again', async () => {
    jest.useFakeTimers();
    const stop = subscribeSessionAdmission();
    try {
      moveSession('external', '/blocked');
      await settle();
      expect(getOpenCodeTrustSnapshot()?.directory).toBe('/blocked');
      await settleOpenCodeTrust('skip'); await settle();
      const readsAfterDecline = trustReads;
      jest.advanceTimersByTime(60_000); await settle();
      expect(trustReads).toBe(readsAfterDecline);
      expect(registrationReads).toBe(0);
      expect(isSessionAdmitted('/blocked')).toBe(false);
      expect(useGlobalSessionsStore.getState().entityById.has('external')).toBe(true);
    } finally { stop(); }
  });

  test('resolves the server-owned chat root before importing a persisted managed chat', async () => {
    expect(await admitSession('chat', '/managed/chats/day/session-chat')).toBe('/managed/chats/day/session-chat');
    expect(registrations).toEqual([]);
    expect(getOpenCodeTrustSnapshot()).toBeNull();
  });
  test('preserves registered project descendants and known linked worktrees', () => {
    useSessionUIStore.setState({ availableWorktreesByProject: new Map([
      ['/kept', [{ path: '/linked', projectDirectory: '/kept', branch: 'task', label: 'task' }]],
    ]) });
    expect(isSessionAdmitted('/kept/subdirectory')).toBe(true);
    expect(isSessionAdmitted('/linked/subdirectory')).toBe(true);
    expect(isSessionAdmitted('/kept-other')).toBe(false);
    expect(isSessionAdmitted(null)).toBe(false);
  });

  test('auto-adds a folder without executable configuration, without activation or a dialog', async () => {
    runsCode = false;
    expect(await admitSession('one', '/empty')).toBe('/empty');
    expect(registrations).toEqual(['/empty']);
    expect(getOpenCodeTrustSnapshot()).toBeNull();
    expect(trustWrites).toBe(0);
    expect(useProjectsStore.getState().activeProjectId).toBe('kept');
    expect(isSessionAdmitted('/empty')).toBe(true);
  });

  test('auto-adds an already trusted fingerprint without asking again', async () => {
    trusted = true;
    expect(await admitSession('one', '/trusted')).toBe('/trusted');
    expect(registrations).toEqual(['/trusted']);
    expect(getOpenCodeTrustSnapshot()).toBeNull();
  });

  test('keeps code hidden until Trust is saved, then registers once for concurrent requests', async () => {
    const first = admitSession('one', '/outside');
    const second = admitSession('two', '/outside');
    await settle();
    expect(isSessionAdmitted('/outside')).toBe(false);
    expect(getOpenCodeTrustSnapshot()?.directory).toBe('/outside');
    expect(registrations).toEqual([]);
    expect(await settleOpenCodeTrust('trust')).toBe('saved');
    expect(await first).toBe('/outside');
    expect(await second).toBe('/outside');
    expect(trustWrites).toBe(1);
    expect(registrations).toEqual(['/outside']);
  });

  test('opens the newer session in a folder with a pending registration', async () => {
    trusted = true;
    const directory = '/outside';
    const lookup = deferred<void>(), opened = deferred<string>();
    holdGitLookup = () => lookup.promise;
    const ui = useSessionUIStore.getState();
    const stop = useSessionUIStore.subscribe(({ currentSessionId }) => { if (currentSessionId) opened.resolve(currentSessionId); });
    try {
      await ui.setCurrentSession('first', directory);
      await coldGitListing;
      await ui.setCurrentSession('second', directory);
      lookup.resolve();
      expect(await opened.promise).toBe('second');
      expect(registrations).toEqual([directory]);
      expect(useSessionUIStore.getState().currentSessionDirectory).toBe(directory);
    } finally {
      lookup.resolve();
      stop();
    }
  });

  test('declining keeps the project absent and background rediscovery does not ask again', async () => {
    const first = admitSession('one', '/declined');
    await settle();
    await settleOpenCodeTrust('skip');
    expect(await first).toBeNull();
    expect(await admitSession('one', '/declined')).toBeNull();
    expect(getOpenCodeTrustSnapshot()).toBeNull();
    expect(registrations).toEqual([]);
    expect(trustWrites).toBe(0);
  });

  test('an answer for a session that moved again does not register its old destination', async () => {
    useGlobalSessionsStore.getState().upsertSession(session('moving', '/old'));
    const admission = admitSession('moving', '/old');
    await settle();
    useGlobalSessionsStore.getState().upsertSession(session('moving', '/new'));
    await settleOpenCodeTrust('trust');
    expect(await admission).toBeNull();
    expect(registrations).toEqual([]);
  });

  test('moving the viewed managed Chat to a registered project keeps the selection throughout', async () => {
    await ensureChatsRootDirectory();
    const chat = session('ses_managed_move', '/managed/chats/today/session-2');
    const destination = '/kept';
    useGlobalSessionsStore.getState().upsertSession(chat);
    await useSessionUIStore.getState().setCurrentSession(chat.id, chat.directory);
    expect(useSessionUIStore.getState().currentSessionId).toBe(chat.id);

    const selections: (string | null)[] = [];
    const stopSelection = useSessionUIStore.subscribe((state, previous) => {
      if (state.currentSessionId !== previous.currentSessionId) selections.push(state.currentSessionId);
    });
    const stopAdmission = subscribeSessionAdmission();
    try {
      moveSession(chat.id, destination, chat.directory);
      useSessionUIStore.getState().setSessionDirectory(chat.id, destination);
      await settle();

      expect(selections).toEqual([]);
      expect(useSessionUIStore.getState().currentSessionId).toBe(chat.id);
      expect(useSessionUIStore.getState().currentSessionDirectory).toBe(destination);
      expect(trustReads).toBe(0);
      expect(registrationReads).toBe(0);
    } finally {
      stopAdmission();
      stopSelection();
    }
  });

  test('a live move of the viewed session puts it aside and brings it back once its folder is admitted', async () => {
    useGlobalSessionsStore.getState().upsertSession(session('viewed', '/kept'));
    useSessionUIStore.setState({ currentSessionId: 'viewed', currentSessionDirectory: '/kept' });
    const stop = subscribeSessionAdmission();
    try {
      moveSession('viewed', '/global-move');
      await settle();
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
      expect(getOpenCodeTrustSnapshot()?.directory).toBe('/global-move');
      await settleOpenCodeTrust('trust');
      await settle();
      expect(isSessionAdmitted('/global-move')).toBe(true);
      expect(useSessionUIStore.getState().currentSessionId).toBe('viewed');
    } finally { stop(); }
  });

  test('a draft opened while the moved session waits for trust stays on screen', async () => {
    useGlobalSessionsStore.getState().upsertSession(session('viewed-draft', '/kept'));
    useSessionUIStore.setState({ currentSessionId: 'viewed-draft', currentSessionDirectory: '/kept' });
    const stop = subscribeSessionAdmission();
    try {
      moveSession('viewed-draft', '/draft-move');
      await settle();
      useSessionUIStore.getState().openNewSessionDraft();
      await settleOpenCodeTrust('trust');
      await settle();
      expect(isSessionAdmitted('/draft-move')).toBe(true);
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    } finally { stop(); }
  });

  test('a parked session that moved on to another unknown folder is not reopened there', async () => {
    useGlobalSessionsStore.getState().upsertSession(session('viewed-twice', '/kept'));
    useSessionUIStore.setState({ currentSessionId: 'viewed-twice', currentSessionDirectory: '/kept' });
    const stop = subscribeSessionAdmission();
    try {
      moveSession('viewed-twice', '/first-stop');
      await settle();
      applySessionEventsToGlobalSessions([patchDirectory('viewed-twice', '/second-stop')]);
      await settleOpenCodeTrust('skip');
      // Another session's move registers the first stop meanwhile.
      useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }, { id: 'first', path: '/first-stop' }] });
      await settle();
      expect(isSessionAdmitted('/second-stop')).toBe(false);
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
      expect(getOpenCodeTrustSnapshot()).toBeNull();
      expect(registrations).toEqual([]);
    } finally { stop(); }
  });

  test('removing the viewed session\'s project puts it aside without registering the folder again', async () => {
    runsCode = false;
    useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }, { id: 'removed', path: '/removed' }] });
    useGlobalSessionsStore.getState().upsertSession(session('viewed-removed', '/removed'));
    useSessionUIStore.setState({ currentSessionId: 'viewed-removed', currentSessionDirectory: '/removed' });
    const stop = subscribeSessionAdmission();
    try {
      useProjectsStore.setState({ projects: [{ id: 'kept', path: '/kept' }] });
      await settle();
      expect(useSessionUIStore.getState().currentSessionId).toBeNull();
      expect(trustReads).toBe(0);
      expect(registrations).toEqual([]);
    } finally { stop(); }
  });

  test('opening a session in a worktree nobody listed yet asks the server once and opens once it is listed', async () => {
    trusted = true;
    // The server answers with the repository's project and appends nothing.
    registeredProjectPath = '/kept';
    useGlobalSessionsStore.getState().upsertSession(session('in-new-worktree', '/new-worktree'));
    useSessionUIStore.getState().setCurrentSession('in-new-worktree', '/new-worktree');
    for (let round = 0; round < 10; round += 1) { await new Promise((resolve) => setTimeout(resolve, 5)); await settle(); }
    expect(registrationReads).toBe(1);
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    // The sidebar lists the worktree on the server's worktree-changed event.
    useSessionUIStore.setState({ availableWorktreesByProject: new Map([
      ['/kept', [{ path: '/new-worktree', projectDirectory: '/kept', branch: 'task', label: 'task' }]],
    ]) });
    await settle(); await settle();
    expect(useSessionUIStore.getState().currentSessionId).toBe('in-new-worktree');
    expect(registrationReads).toBe(1);
  });

  test('opening a session recorded under a symlinked spelling of a listed worktree opens it at the canonical path', async () => {
    trusted = true;
    registeredProjectPath = '/kept';
    canonicalDirectory = '/private/tmp/respelled';
    useSessionUIStore.setState({ availableWorktreesByProject: new Map([
      ['/kept', [{ path: '/private/tmp/respelled', projectDirectory: '/kept', branch: 'task', label: 'task' }]],
    ]) });
    useGlobalSessionsStore.getState().upsertSession(session('respelled', '/tmp/respelled'));
    useSessionUIStore.getState().setCurrentSession('respelled', '/tmp/respelled');
    for (let round = 0; round < 10; round += 1) { await new Promise((resolve) => setTimeout(resolve, 5)); await settle(); }
    expect(registrations).toEqual(['/tmp/respelled']);
    expect(useSessionUIStore.getState().currentSessionId).toBe('respelled');
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe('/private/tmp/respelled');
  });

  for (const [title, leaves] of [
    ['asks for the canonical folder before admitting a session from an approved alias', false],
    ['does not ask about a canonical folder after leaving that session', true],
  ] as const) test(title, async () => {
    const { alias, canonical } = requireCanonicalApproval('approval-needed');
    useGlobalSessionsStore.getState().upsertSession(session('alias', alias));

    const held = deferred<void>(), started = deferred<void>();
    const posts: string[] = [];
    onRegistration = (id) => {
      posts.push(id);
      if (leaves) { started.resolve(); return held.promise; }
    };
    const { prompt, unsubscribe } = watchTrustPrompt();
    try {
      let stillSelected = true;
      const admitted = admitSession('alias', alias, true, () => stillSelected);
      if (leaves) {
        await started.promise;
        stillSelected = false;
        held.resolve();
        expect(await Promise.race([prompt, admitted])).toBeNull();
        expect(posts).toEqual(['alias']);
        expect(isSessionAdmitted(canonical)).toBe(false);
        return;
      }
      expect(await Promise.race([prompt, admitted])).toBe(canonical);
      expect(isSessionAdmitted(canonical)).toBe(false);
      await settleOpenCodeTrust('trust');

      expect(await admitted).toBe(canonical);
      expect(isSessionAdmitted(canonical)).toBe(true);
      expect(posts).toEqual(['alias', 'alias']);
    } finally {
      held.resolve();
      unsubscribe();
    }
  });

  for (const [title, backgroundFirst] of [
    ['a background join does not prompt for a deliberate open after navigation', false],
    ['a deliberate join does not cancel a pending background move on navigation', true],
  ] as const) test(title, async () => {
    const { alias, canonical } = requireCanonicalApproval('moving');
    const held = deferred<void>(), started = deferred<void>();
    onRegistration = () => { started.resolve(); return held.promise; };
    const stop = subscribeSessionAdmission();
    const { prompt, unsubscribe } = watchTrustPrompt();
    try {
      if (backgroundFirst) {
        moveSession('moving', alias);
        await started.promise;
      }
      let stillSelected = true;
      const opened = admitSession('moving', alias, true, () => stillSelected);
      await started.promise;
      if (!backgroundFirst) moveSession('moving', alias);
      stillSelected = false;
      held.resolve();

      expect(await Promise.race([opened, prompt])).toBe(backgroundFirst ? canonical : null);
      if (backgroundFirst) {
        await settleOpenCodeTrust('trust');
        expect(await opened).toBe(canonical);
      }
      expect(isSessionAdmitted(canonical)).toBe(backgroundFirst);
    } finally {
      held.resolve();
      stop();
      unsubscribe();
    }
  });

  for (const [title, independentJoin] of [
    ['leaving during the canonical trust read prevents a late prompt', false],
    ['an independent join keeps the canonical trust read needed after the open is abandoned', true],
  ] as const) test(title, async () => {
    const { alias, canonical } = requireCanonicalApproval('held-trust');
    useGlobalSessionsStore.getState().upsertSession(session('alias', alias));

    const held = deferred<void>(), reading = deferred<void>();
    let canonicalReads = 0;
    onTrustRead = (directory) => {
      if (directory === canonical && ++canonicalReads === 2) { reading.resolve(); return held.promise; }
    };
    const { prompt, unsubscribe } = watchTrustPrompt();
    try {
      let stillSelected = true;
      const admitted = admitSession('alias', alias, true, () => stillSelected);
      await reading.promise;
      const independent = independentJoin ? requestOpenCodeTrust(canonical, { deliberate: true }) : null;
      stillSelected = false;
      held.resolve();

      expect(await Promise.race([admitted, prompt])).toBe(independentJoin ? canonical : null);
      if (independent) {
        await settleOpenCodeTrust('trust');
        expect(await independent).toBe(true);
      }
      expect(await admitted).toBeNull();
      expect(trustWrites).toBe(independentJoin ? 1 : 0);
      expect(registrationReads).toBe(1);
    } finally {
      held.resolve();
      unsubscribe();
    }
  });

  test('a deliberate resume can join a background registration for a declined canonical folder', async () => {
    const { alias, canonical } = requireCanonicalApproval('resume');
    const declined = requestOpenCodeTrust(canonical, { deliberate: true });
    await settle();
    expect(await settleOpenCodeTrust('skip')).toBe('skipped');
    expect(await declined).toBe(false);

    const held = deferred<void>(), reading = deferred<void>();
    onTrustRead = (directory) => {
      if (directory === canonical) { reading.resolve(); return held.promise; }
    };
    const stop = subscribeSessionAdmission();
    const { prompt, unsubscribe } = watchTrustPrompt();
    try {
      moveSession('moving', alias);
      await reading.promise;
      const moved = admitSession('moving', alias);
      const resume = requestOpenCodeTrust(canonical, { deliberate: true });
      held.resolve();

      expect(await Promise.race([resume, prompt])).toBe(canonical);
      expect(await settleOpenCodeTrust('trust')).toBe('saved');
      expect(await resume).toBe(true);
      expect(await moved).toBe(canonical);
      expect(isSessionAdmitted(canonical)).toBe(true);
    } finally {
      held.resolve();
      stop();
      unsubscribe();
    }
  });

  for (const [title, heldRead, leaves] of [
    ['an open that joins a background move asks about its declined folder', 'destination', false],
    ['an open that joins a background registration asks about its declined canonical folder', 'canonical', false],
    ['an open that joins a background move and is left does not ask about its declined folder', 'destination', true],
  ] as const) test(title, async () => {
    const alias = '/tmp/joined';
    const folder = heldRead === 'canonical' ? requireCanonicalApproval('joined').canonical : alias;
    const declined = requestOpenCodeTrust(folder, { deliberate: true });
    await settle();
    expect(await settleOpenCodeTrust('skip')).toBe('skipped');
    expect(await declined).toBe(false);

    const held = deferred<void>(), reading = deferred<void>();
    onTrustRead = (directory) => {
      if (directory === folder) { reading.resolve(); return held.promise; }
    };
    const stop = subscribeSessionAdmission();
    const { prompt, unsubscribe } = watchTrustPrompt();
    try {
      moveSession('moving', alias);
      await reading.promise;
      let stillSelected = true;
      const opened = admitSession('moving', alias, true, () => stillSelected);
      if (leaves) stillSelected = false;
      held.resolve();

      expect(await Promise.race([opened, prompt])).toBe(leaves ? null : folder);
      if (leaves) return;
      expect(await settleOpenCodeTrust('trust')).toBe('saved');
      expect(await opened).toBe(folder);
      expect(isSessionAdmitted(folder)).toBe(true);
    } finally {
      held.resolve();
      stop();
      unsubscribe();
    }
  });

  for (const [title, liveResume] of [
    ['does not retry an abandoned registration after its canonical trust read fails', false],
    ['keeps the live resume error without retrying an abandoned registration', true],
  ] as const) test(title, async () => {
    const { alias, canonical } = requireCanonicalApproval('failed-trust');

    const held = deferred<void>(), reading = deferred<void>();
    let canonicalReads = 0;
    onTrustRead = async (directory) => {
      if (directory !== canonical || ++canonicalReads !== 1) return;
      reading.resolve();
      await held.promise;
      throw new Error('Canonical trust read failed');
    };
    const stop = subscribeSessionAdmission();
    try {
      let stillSelected = true;
      const opened = admitSession('moving', alias, true, () => stillSelected);
      await reading.promise;
      jest.useFakeTimers();
      moveSession('moving', alias);
      const resumed = liveResume
        ? requestOpenCodeTrust(canonical, { deliberate: true, throwOnError: true }).catch((error) => error)
        : null;
      stillSelected = false;
      held.resolve();
      expect(await opened).toBeNull();
      if (resumed) expect(await resumed).toMatchObject({ message: 'Canonical trust read failed' });
      await settle();
      jest.advanceTimersByTime(1_000);
      await settle();

      expect(registrationReads).toBe(1);
      expect(canonicalReads).toBe(1);
      expect(getOpenCodeTrustSnapshot()).toBeNull();
    } finally {
      held.resolve();
      stop();
    }
  });

  test('admitting an unindexed session recorded under a symlinked spelling answers the canonical folder', async () => {
    trusted = true;
    registeredProjectPath = '/kept';
    canonicalDirectory = '/private/tmp/unindexed';
    useSessionUIStore.setState({ availableWorktreesByProject: new Map([
      ['/kept', [{ path: '/private/tmp/unindexed', projectDirectory: '/kept', branch: 'task', label: 'task' }]],
    ]) });
    expect(await admitSession('unindexed', '/tmp/unindexed', true)).toBe('/private/tmp/unindexed');
    expect(registrations).toEqual(['/tmp/unindexed']);
  });

  test('a live move to a symlinked spelling of a listed worktree is admitted once the record follows', async () => {
    trusted = true;
    registeredProjectPath = '/kept';
    canonicalDirectory = '/private/tmp/live-respelled';
    useSessionUIStore.setState({ availableWorktreesByProject: new Map([
      ['/kept', [{ path: '/private/tmp/live-respelled', projectDirectory: '/kept', branch: 'task', label: 'task' }]],
    ]) });
    const stop = subscribeSessionAdmission();
    try {
      moveSession('live-respelled', '/tmp/live-respelled');
      for (let round = 0; round < 10; round += 1) { await new Promise((resolve) => setTimeout(resolve, 5)); await settle(); }
      expect(registrations).toEqual(['/tmp/live-respelled']);
      const record = useGlobalSessionsStore.getState().entityById.get('live-respelled');
      expect(record?.directory).toBe('/private/tmp/live-respelled');
      expect(isSessionAdmitted(record?.directory)).toBe(true);
    } finally { stop(); }
  });

  test('notification and restore selection waits before publishing or changing the directory', async () => {
    useGlobalSessionsStore.getState().upsertSession(session('blocked-open', '/open-blocked'));
    useSessionUIStore.getState().setCurrentSession('blocked-open', '/open-blocked');
    await settle();
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    await settleOpenCodeTrust('skip');
    await settle();
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    expect(registrations).toEqual([]);
  });

  test('a later navigation wins over a delayed trust answer', async () => {
    useGlobalSessionsStore.getState().upsertSession(session('pending-open', '/pending-open'));
    useSessionUIStore.getState().setCurrentSession('pending-open', '/pending-open');
    await settle();
    useSessionUIStore.getState().setCurrentSession(null);
    await settleOpenCodeTrust('trust');
    await settle();
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
  });

  for (const choice of ['accept', 'decline', 'replace', 'retarget']) {
    test(`draft materialization waits for folder admission: ${choice}`, async () => {
      const priorCreate = opencodeClient.createSession;
      const capture = opencodeClient.captureSessionCleanup;
      const removed: string[] = [];
      const directory = `/verified-${choice}`;
      const created = session(`ses_${choice}`, directory);
      const { prompt, unsubscribe } = watchTrustPrompt();
      const ui = useSessionUIStore.getState();
      try {
        opencodeClient.captureSessionCleanup = async () => async id => { removed.push(id); };
        opencodeClient.createSession = async () => created;
        ui.openNewSessionDraft({ target: 'project', selectedProjectId: 'kept', directoryOverride: '/kept' });
        const first = useSessionUIStore.getState().newSessionDraft;
        const action = materializeOpenDraftSession({ providerID: 'fixture', modelID: 'test' });
        const result = action.then(value => value?.sessionId, () => 'cancelled');
        expect(await Promise.race([prompt, result])).toBe(directory);
        expect(useSessionUIStore.getState().newSessionDraft).toBe(first);
        if (choice === 'replace') ui.openNewSessionDraft({ target: 'chat' });
        if (choice === 'retarget') ui.setNewSessionDraftTarget({ projectId: 'kept', directoryOverride: '/kept/other' });
        const live = useSessionUIStore.getState().newSessionDraft;
        await settleOpenCodeTrust(choice === 'decline' ? 'skip' : 'trust');
        if (choice === 'accept') {
          expect(await result).toBe(created.id);
          expect(useSessionUIStore.getState().materializedDraftSessionId).toBe(created.id);
          expect(useSessionUIStore.getState().currentSessionId).toBe(created.id);
          expect(useSessionUIStore.getState().newSessionDraft.open).toBe(false);
        } else {
          expect(await result).toBe('cancelled');
          expect(useSessionUIStore.getState().newSessionDraft).toBe(live);
          expect(useSessionUIStore.getState().currentSessionId).toBeNull();
        }
        expect(removed).toEqual([]);
      } finally {
        unsubscribe();
        opencodeClient.createSession = priorCreate;
        opencodeClient.captureSessionCleanup = capture;
      }
    });
  }

  test('admission preserves submitted-draft and project-picker selection options', async () => {
    const selected = new Promise<void>((resolve) => {
      const stop = useSessionUIStore.subscribe((state) => {
        if (state.currentSessionId === 'options-open') { stop(); resolve(); }
      });
    });
    useGlobalSessionsStore.getState().upsertSession(session('options-open', '/options-open'));
    useSessionUIStore.getState().setCurrentSession('options-open', '/options-open', {
      transition: 'submitted-draft', keepSingleProject: true,
    });
    await settle();
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    await settleOpenCodeTrust('trust');
    await selected;
    expect(useSessionUIStore.getState().currentSessionId).toBe('options-open');
    expect(useSessionUIStore.getState().materializedDraftSessionId).toBe('options-open');
    expect(useSessionUIStore.getState().currentSessionKeepsSingleProject).toBe(true);
  });

  test('runtime-memory restoration does not reopen or admit a session outside every project', async () => {
    useGlobalSessionsStore.getState().upsertSession(session('remembered', '/remembered-unknown'));
    useSessionUIStore.setState({ currentSessionId: 'remembered', currentSessionDirectory: '/remembered-unknown' });
    useSessionUIStore.getState().prepareForRuntimeSwitch();
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
    useSessionUIStore.getState().restoreForRuntimeSwitch();
    await settle();
    expect(useSessionUIStore.getState().currentSessionId).toBeNull();
    expect(getOpenCodeTrustSnapshot()).toBeNull();
    expect(registrations).toEqual([]);
  });
});
