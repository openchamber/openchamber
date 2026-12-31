import { afterEach, describe, expect, test } from 'bun:test';
import { applyMachineHeadMark, applyNodeMarks, machineProjectOfSession, nodeProjectsOn, noteMachineSidebarVisibility, parseNodeMarks, useNodesStore } from './nodes-store';
import { isDirectoryListIncomplete, isDirectoryOffline } from './liveness';

const ID = 'a1b2c3d4e5f6';
const OTHER = '0f0f0f0f0f0f';

const wire = (overrides: Record<string, unknown> = {}) => ({
  id: ID,
  name: 'island',
  state: 'complete',
  conflicts: 0,
  reach: 'online',
  route: 'ssh',
  slots: { total: 4, busy: 1, free: 3 },
  projects: [{ directory: `/nodes/${ID}/home/me/app`, path: '/home/me/app', name: 'app', identity: 'github.com/me/app', hubProjectDirectory: '/Users/me/app' }],
  ...overrides,
});

afterEach(() => useNodesStore.getState().resetForRuntimeSwitch());

describe('the nodes mark of the global session list', () => {
  test('keeps an offline icon only for the same server and accepts icon-only changes', () => {
    const update = (changes: Record<string, unknown>) => {
      applyNodeMarks(parseNodeMarks([wire({ serverId: 'one', ...changes })]));
      return useNodesStore.getState().nodes.get(ID)?.icon;
    };
    expect(update({ icon: 'laptop' })).toBe('laptop');
    expect(update({ icon: 'docker' })).toBe('docker');
    expect(update({ reach: 'unreachable' })).toBe('docker');
    expect(update({ serverId: 'two', icon: 'unknown' })).toBeUndefined();
  });
  test('a missing field keeps the last known machines, an empty list clears them', () => {
    applyNodeMarks(parseNodeMarks([wire()]));
    const known = useNodesStore.getState().nodes;
    expect(known.get(ID)?.name).toBe('island');

    applyNodeMarks(parseNodeMarks(undefined));
    expect(useNodesStore.getState().nodes).toBe(known);

    applyNodeMarks(parseNodeMarks([wire()]));
    expect(useNodesStore.getState().nodes).toBe(known);

    applyNodeMarks(parseNodeMarks([]));
    expect(useNodesStore.getState().nodes.size).toBe(0);
    expect(useNodesStore.getState().loaded).toBe(true);
  });

  test('a head mark built before a sidebar toggle does not undo it until the server confirms the new value', () => {
    applyNodeMarks(parseNodeMarks([wire({ showInSidebar: true })]));
    noteMachineSidebarVisibility(ID, false);
    expect(useNodesStore.getState().nodes.get(ID)?.showInSidebar).toBe(false);

    applyMachineHeadMark(parseNodeMarks([wire({ showInSidebar: true })])![0]!);
    expect(useNodesStore.getState().nodes.get(ID)?.showInSidebar).toBe(false);

    applyNodeMarks(parseNodeMarks([wire({ showInSidebar: false })]));
    expect(useNodesStore.getState().nodes.get(ID)?.showInSidebar).toBe(false);
    applyNodeMarks(parseNodeMarks([wire({ showInSidebar: true })]));
    expect(useNodesStore.getState().nodes.get(ID)?.showInSidebar).toBe(true);
  });

  test('keeps the chats roots a machine reported for itself and drops another machine roots', () => {
    const marks = parseNodeMarks([wire({ chatsRoots: [`/nodes/${ID}/home/me/.config/openchamber/chats`, `/nodes/${OTHER}/srv/chats`, '/srv/chats'] })]);
    expect(marks?.[0]?.chatsRoots).toEqual([`/nodes/${ID}/home/me/.config/openchamber/chats`]);
    expect(parseNodeMarks([wire()])?.[0]?.chatsRoots).toEqual([]);
  });

  test('a malformed chatsRoots list keeps the machine, and bare or oversized roots are dropped', () => {
    expect(parseNodeMarks([wire({ chatsRoots: 'chats' })])?.[0]?.name).toBe('island');
    expect(parseNodeMarks([wire({ chatsRoots: [42] })])?.[0]?.chatsRoots).toEqual([]);
    const roots = [
      `/nodes/${ID}`, `/nodes/${ID}/`, `/nodes/${ID}/C:`, `/nodes/${ID}/C:/`,
      `/nodes/${ID}/home/me/.config/openchamber/chats`,
      `/nodes/${ID}/home/me/.config/openchamber/chats`,
      `/nodes/${ID}/${'x'.repeat(1024)}`,
      ...Array.from({ length: 10 }, (_, index) => `/nodes/${ID}/srv/chats-${index}`),
    ];
    const kept = parseNodeMarks([wire({ chatsRoots: roots })])?.[0]?.chatsRoots ?? [];
    expect(kept[0]).toBe(`/nodes/${ID}/home/me/.config/openchamber/chats`);
    expect(kept).toHaveLength(8);
    expect(new Set(kept).size).toBe(kept.length);
  });

  test('an empty first list still marks the machines as read, and a runtime switch forgets it', () => {
    expect(useNodesStore.getState().loaded).toBe(false);
    applyNodeMarks(parseNodeMarks(undefined));
    expect(useNodesStore.getState().loaded).toBe(false);
    applyNodeMarks(parseNodeMarks([]));
    expect(useNodesStore.getState().loaded).toBe(true);
    useNodesStore.getState().resetForRuntimeSwitch();
    expect(useNodesStore.getState().loaded).toBe(false);
  });

  test('one malformed machine or project is left out without dropping the rest', () => {
    const marks = parseNodeMarks([
      wire({ projects: [
        { directory: `/nodes/${ID}/home/me/app`, path: '/home/me/app' },
        { directory: `/nodes/${OTHER}/home/me/app`, path: '/home/me/app' },
        { directory: '/home/me/app', path: '/home/me/app' },
        { path: 'no directory' },
      ] }),
      wire({ id: 'NOT-A-NODE' }),
      wire({ id: OTHER, reach: 'teleported' }),
    ]);
    expect(marks?.map((mark) => mark.id)).toEqual([ID]);
    expect(marks?.[0].projects.map((project) => project.directory)).toEqual([`/nodes/${ID}/home/me/app`]);
  });

  test('a dropped stream marks the list stale and keeps its sessions, a runtime switch forgets everything', () => {
    applyNodeMarks(parseNodeMarks([wire()]));
    const directory = `/nodes/${ID}/home/me/app`;
    expect(isDirectoryListIncomplete(directory)).toBe(false);

    useNodesStore.getState().noteStream(ID, 'disconnected');
    expect(useNodesStore.getState().nodes.get(ID)?.state).toBe('stale');
    expect(isDirectoryListIncomplete(directory)).toBe(true);
    expect(isDirectoryListIncomplete('/home/me/app')).toBe(false);

    useNodesStore.getState().resetForRuntimeSwitch();
    expect(useNodesStore.getState().nodes.size).toBe(0);
    expect(isDirectoryListIncomplete(directory)).toBe(false);
  });

  test('polls skip a machine that is not online, and an unknown machine is not skipped', () => {
    const directory = `/nodes/${ID}/home/me/app`;
    expect(isDirectoryOffline(directory)).toBe(false);
    applyNodeMarks(parseNodeMarks([wire({ reach: 'checking' })]));
    expect(useNodesStore.getState().nodes.get(ID)?.reach).toBe('checking');
    expect(isDirectoryOffline(directory)).toBe(false);
    applyNodeMarks(parseNodeMarks([wire({ reach: 'unreachable' })]));
    expect(isDirectoryOffline(directory)).toBe(true);
    applyNodeMarks(parseNodeMarks([wire({ reach: 'needs_update' })]));
    expect(isDirectoryOffline(directory)).toBe(true);
    applyNodeMarks(parseNodeMarks([wire()]));
    expect(isDirectoryOffline(directory)).toBe(false);
    expect(isDirectoryOffline('/home/me/app')).toBe(false);
  });

  test('while a machine is off, the repositories this computer gets and closes keep deciding its projects', () => {
    const before = wire({ projects: [{ directory: `/nodes/${ID}/home/me/app`, path: '/home/me/app', identity: 'github.com/me/app' }] });
    applyNodeMarks(parseNodeMarks([before]));
    const off = { reach: 'unreachable', projects: [], projectsKnown: false };
    const hubProject = () => useNodesStore.getState().nodes.get(ID)?.projects[0]?.hubProjectDirectory;

    applyNodeMarks(parseNodeMarks([wire({ ...off, hubProjects: { 'github.com/me/other': ['/Users/me/other'] } })]));
    expect(hubProject()).toBeNull();

    applyNodeMarks(parseNodeMarks([wire({ ...off, hubProjects: { 'github.com/me/app': ['/Users/me/app'] } })]));
    expect(hubProject()).toBe('/Users/me/app');
    const joined = useNodesStore.getState().nodes.get(ID)?.projects;

    applyNodeMarks(parseNodeMarks([wire({ ...off })]));
    expect(useNodesStore.getState().nodes.get(ID)?.projects).toBe(joined);

    applyNodeMarks(parseNodeMarks([wire({ ...off, hubProjects: { 'github.com/me/other': ['/Users/me/app'] } })]));
    expect(hubProject()).toBeNull();
  });

  test('while a machine is off, its repository root goes with the root here even when a subfolder was added first', () => {
    applyNodeMarks(parseNodeMarks([wire({ projects: [{ directory: `/nodes/${ID}/home/me/app`, path: '/home/me/app', identity: 'github.com/me/app', prefix: '' }] })]));
    const off = { reach: 'unreachable', projects: [], projectsKnown: false };
    const hubProjectPrefixes = { '/Users/me/app/docs': 'docs', '/Users/me/app': '' };
    const hubDirectories = () => useNodesStore.getState().nodes.get(ID)?.projects[0]?.hubProjectDirectories;

    applyNodeMarks(parseNodeMarks([wire({ ...off, hubProjects: { 'github.com/me/app': ['/Users/me/app/docs', '/Users/me/app'] }, hubProjectPrefixes })]));
    expect(hubDirectories()).toEqual(['/Users/me/app']);
    applyNodeMarks(parseNodeMarks([wire({ ...off, hubProjects: { 'github.com/me/app': ['/Users/me/app/docs'] }, hubProjectPrefixes })]));
    expect(hubDirectories()).toEqual(['/Users/me/app/docs']);
  });

  test('a repository that cannot be read, here or on the machine, leaves the project where it was', () => {
    const X = 'github.com/me/app';
    const [A, B, C] = ['/Users/me/app', '/Users/me/app-copy', '/Users/me/app-third'];
    const send = (patch: Parameters<typeof wire>[0], identity: string | null, hubProjectDirectories: string[] = [], project: { identityUnread?: true } = {}) => {
      applyNodeMarks(parseNodeMarks([wire({ ...patch, projects: [{ directory: `/nodes/${ID}/home/me/app`, path: '/home/me/app', identity, hubProjectDirectories, hubProjectDirectory: hubProjectDirectories[0] ?? null, ...project }] })]));
      const { identity: known, hubProjectDirectory: first, hubProjectDirectories: all } = useNodesStore.getState().nodes.get(ID)?.projects[0] ?? {};
      expect(first).toBe(all?.[0] ?? null);
      return { known, all };
    };
    const machineUnread = (hubProjects: Record<string, string[]>) => send({ hubProjects }, null, [], { identityUnread: true });
    const before = () => expect(send({}, X, [A, B])).toEqual({ known: X, all: [A, B] });

    before();
    expect(send({ hubProjectsUnread: [A] }, X, [B]).all).toEqual([A, B]);
    expect(send({ hubProjectsUnread: true }, X).all).toEqual([A, B]);
    expect(machineUnread({ [X]: [A, B] })).toEqual({ known: X, all: [A, B] });
    const kept = useNodesStore.getState().nodes;
    machineUnread({ [X]: [A, B] });
    expect(useNodesStore.getState().nodes).toBe(kept);
    applyNodeMarks(parseNodeMarks([wire({ reach: 'unreachable', projects: [], projectsKnown: false, hubProjects: {}, hubProjectsUnread: [A] })]));
    expect(useNodesStore.getState().nodes.get(ID)?.projects[0].hubProjectDirectories).toEqual([A]);

    before();
    expect(machineUnread({ [X]: [B, A] }).all).toEqual([B, A]);
    before();
    expect(send({ hubProjectsUnread: ['/Users/me/other'] }, X, [B, A]).all).toEqual([B, A]);
    before();
    expect(send({ hubProjectsUnread: [B] }, X, [C]).all).toEqual([B, C]);
    before();
    expect(machineUnread({ 'github.com/me/other': [A, B] })).toEqual({ known: X, all: [] });
    before();
    expect(send({ hubProjectsUnread: [A, B] }, 'github.com/me/other').all).toEqual([]);
    before();
    expect(send({ hubProjectsUnread: [C] }, X).all).toEqual([]);
  });

  test('machines that hold a hub project are found by that project, trailing slash or not', () => {
    applyNodeMarks(parseNodeMarks([wire(), wire({ id: OTHER, projects: [] })]));
    const nodes = useNodesStore.getState().nodes;
    expect(nodeProjectsOn(nodes, '/Users/me/app/').map(({ node }) => node.id)).toEqual([ID]);
    expect(nodeProjectsOn(nodes, '/Users/me/other')).toEqual([]);
    expect(nodeProjectsOn(nodes, null)).toEqual([]);
  });

  test("a machine folder finds the machine's project that holds it, the deepest one", () => {
    applyNodeMarks(parseNodeMarks([wire({ projects: [
      { directory: `/nodes/${ID}/home/me`, path: '/home/me', name: 'home' },
      { directory: `/nodes/${ID}/home/me/app`, path: '/home/me/app', name: 'app', hubProjectDirectory: '/Users/me/app' },
    ] })]));
    const mark = useNodesStore.getState().nodes.get(ID) ?? null;
    expect(machineProjectOfSession(mark, { directory: `/nodes/${ID}/home/me/app/src` }, [])?.name).toBe('app');
    expect(machineProjectOfSession(mark, { directory: `/nodes/${ID}/home/me/other` }, [])?.name).toBe('home');
    expect(machineProjectOfSession(mark, { directory: `/nodes/${ID}/srv` }, [])).toBeNull();
    expect(machineProjectOfSession(null, { directory: `/nodes/${ID}/home/me/app` }, [])).toBeNull();
  });

  test("a machine worktree outside its project's folder finds the project through a session of the same OpenCode project", () => {
    applyNodeMarks(parseNodeMarks([wire()]));
    const mark = useNodesStore.getState().nodes.get(ID) ?? null;
    const worktree = { directory: `/nodes/${ID}/home/me/.wt/app-fix`, projectID: 'oc-app' };
    const sessions = [
      { directory: `/nodes/${OTHER}/home/me/app`, projectID: 'oc-app' },
      { directory: `/nodes/${ID}/srv/other`, projectID: 'oc-other' },
      { directory: `/nodes/${ID}/home/me/app`, projectID: 'oc-app' },
      worktree,
    ];
    expect(machineProjectOfSession(mark, worktree, sessions)?.name).toBe('app');
    expect(machineProjectOfSession(mark, { ...worktree, projectID: 'oc-unknown' }, sessions)).toBeNull();
    expect(machineProjectOfSession(mark, { directory: `/nodes/${ID}/home/me/app/src`, projectID: null }, [])?.name).toBe('app');
    expect(machineProjectOfSession(null, worktree, sessions)).toBeNull();
  });
});

