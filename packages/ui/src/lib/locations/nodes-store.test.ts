import { afterEach, describe, expect, test } from 'bun:test';
import { applyNodeMarks, machineProjectOfSession, nodeProjectsOn, parseNodeMarks, useNodesStore } from './nodes-store';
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

