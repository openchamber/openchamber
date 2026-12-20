import { describe, expect, test } from 'bun:test';
import { parseNodeMarks, type NodeMark } from '@/lib/locations/nodes-store';
import { createProjectIdFromPath } from '@/lib/projectId';
import { keptMachineProject, listedDraftProjectId, machineDraftProjects, projectsForMachine, machineTargetOptions, sendFirstMachineOf, spaceHostProjectOf, unavailableMachineOf, machineWorktreeOptionsOf } from './machineTargetOptions';

const ISLAND = 'a1b2c3d4e5f6';
const ATTIC = '0f0f0f0f0f0f';
const machine = (id: string, name: string, reach: NodeMark['reach'], path = '/srv/app', hubProjectDirectory: string | null = '/Users/me/app') => ({
  id, name, state: 'complete', conflicts: 0, reach, route: 'ssh', slots: null,
  projects: [{ directory: `/nodes/${id}${path}`, path, name: path.split('/').pop() ?? '', identity: null, hubProjectDirectory }],
});
const nodesOf = (...marks: ReturnType<typeof machine>[]) => new Map((parseNodeMarks(marks) ?? []).map((mark) => [mark.id, mark]));

describe('machines offered as the place of a new session', () => {
  test('an unreachable machine is offered only while it is the chosen place, and then as unavailable', () => {
    const nodes = nodesOf(machine(ISLAND, 'island', 'online'), machine(ATTIC, 'attic', 'unreachable'));
    expect(machineTargetOptions(nodes, '/Users/me/app', '/Users/me/app', 'Unnamed')).toEqual([
      { value: `/nodes/${ISLAND}/srv/app`, label: 'island' },
    ]);
    expect(machineTargetOptions(nodes, '/Users/me/app', `/nodes/${ATTIC}/srv/app`, 'Unnamed')).toEqual([
      { value: `/nodes/${ISLAND}/srv/app`, label: 'island' },
      { value: `/nodes/${ATTIC}/srv/app`, label: 'attic', unavailable: true },
    ]);
  });

  test('an online machine without the project is offered to send it there first, an offline one is not, and a machine project offers none', () => {
    const nodes = nodesOf(machine(ISLAND, 'island', 'online'), machine(ATTIC, 'attic', 'online', '/srv/other', '/Users/me/other'), machine('123456abcdef', 'cellar', 'unreachable', '/srv/x', null));
    const options = machineTargetOptions(nodes, '/Users/me/app', '/Users/me/app', 'Unnamed');
    expect(options).toEqual([
      { value: `/nodes/${ISLAND}/srv/app`, label: 'island' },
      { value: `machine-send:${ATTIC}`, label: 'attic', missing: true },
    ]);
    expect(sendFirstMachineOf(options[1]!.value)).toBe(ATTIC);
    expect(sendFirstMachineOf(options[0]!.value)).toBeNull();
    expect(machineTargetOptions(nodes, `/nodes/${ISLAND}/srv/app`, null, 'Unnamed').some((option) => option.missing)).toBe(false);
  });

  test('a machine with a checkout of the repository is there for every local clone of it, never "not there yet"', () => {
    const marks = parseNodeMarks([{
      id: ISLAND, name: 'island', state: 'complete', conflicts: 0, reach: 'online', route: 'ssh', slots: null,
      projects: [{ directory: `/nodes/${ISLAND}/srv/app`, path: '/srv/app', name: 'app', identity: 'github.com/me/app', hubProjectDirectory: '/Users/me/app', hubProjectDirectories: ['/Users/me/app', '/Users/me/app-copy'] }],
    }]) ?? [];
    const nodes = new Map(marks.map((mark) => [mark.id, mark]));
    expect(machineTargetOptions(nodes, '/Users/me/app-copy', '/Users/me/app-copy', 'Unnamed')).toEqual([{ value: `/nodes/${ISLAND}/srv/app`, label: 'island' }]);
  });

  test('a machine project that matches no registered project resolves as the draft project, by the id the sidebar gives it', () => {
    const lone = machine(ISLAND, 'island', 'online', '/srv/tool', null);
    const projects = machineDraftProjects(nodesOf(lone, machine(ATTIC, 'attic', 'online')), [{ path: '/Users/me/app' }]);
    expect([...projects.values()]).toEqual([{ id: createProjectIdFromPath(`/nodes/${ISLAND}/srv/tool`), path: `/nodes/${ISLAND}/srv/tool`, label: 'tool', kind: 'project' }]);
  });

  test('a draft opened on the machine copy of a project here keeps that project when its machine changes', () => {
    const nodes = nodesOf(machine(ISLAND, 'island', 'online'));
    const app = { id: 'app', path: '/Users/me/app' };
    const listed = projectsForMachine(nodes, ISLAND, [app], { id: 'chats', path: '', kind: 'chat' });
    const copy = `/nodes/${ISLAND}/srv/app`;
    expect(listedDraftProjectId({ id: createProjectIdFromPath(copy), path: copy }, listed)).toBe('app');
    expect(listedDraftProjectId({ id: 'tool', path: `/nodes/${ISLAND}/srv/tool` }, listed)).toBe('tool');
    expect(listedDraftProjectId(null, listed)).toBeUndefined();
  });

  test('the chosen machine is unavailable while not online or gone from a loaded list, even an empty one, never before the list is read', () => {
    const offline = nodesOf(machine(ISLAND, 'island', 'online'), machine(ATTIC, 'attic', 'unreachable'));
    expect(unavailableMachineOf(offline, true, `/nodes/${ISLAND}/srv/app`, 'Unnamed')).toBeNull();
    expect(unavailableMachineOf(offline, true, `/nodes/${ATTIC}/srv/app`, 'Unnamed')).toBe('attic');
    expect(unavailableMachineOf(offline, true, '/nodes/123456abcdef/srv/app', 'Unnamed')).toBe('Unnamed');
    expect(unavailableMachineOf(new Map(), true, `/nodes/${ATTIC}/srv/app`, 'Unnamed')).toBe('Unnamed');
    expect(unavailableMachineOf(new Map(), false, `/nodes/${ATTIC}/srv/app`, 'Unnamed')).toBeNull();
    expect(unavailableMachineOf(nodesOf(machine(ATTIC, 'attic', 'checking')), false, `/nodes/${ATTIC}/srv/app`, 'Unnamed')).toBe('attic');
    expect(unavailableMachineOf(offline, true, '/Users/me/app', 'Unnamed')).toBeNull();
  });

  test("a draft keeps its machine project when the machine leaves the list, so it never turns into this computer's project", () => {
    const key = `/nodes/${ATTIC}/srv/tool`;
    expect(keptMachineProject(createProjectIdFromPath(key), key)).toEqual({ id: createProjectIdFromPath(key), path: key, label: 'tool', kind: 'project' });
    expect(keptMachineProject('made-up', key)).toBeNull();
  });


  test('an isolated space starts only from a project of this computer, never from a machine project or the chats', () => {
    expect(spaceHostProjectOf({ id: 'app', path: '/Users/me/app' })).toEqual({ id: 'app', path: '/Users/me/app' });
    expect(spaceHostProjectOf({ id: 'tool', path: `/nodes/${ISLAND}/srv/tool`, kind: 'project' })).toBeNull();
    expect(spaceHostProjectOf({ id: 'chats', path: '', kind: 'chat' })).toBeNull();
  });
});

test("a machine's worktrees are its targets beside its checkout, named by their branch", () => {
  const root = '/nodes/f0f00f5875a1/home/me/app';
  expect(machineWorktreeOptionsOf(root, [
    { path: root, branch: 'main' },
    { path: `${root}-fix/`, branch: 'fix-login' },
    { path: '/nodes/f0f00f5875a1/home/me/app-spike', branch: '' },
  ])).toEqual([
    { value: `${root}-fix`, label: 'fix-login', root },
    { value: '/nodes/f0f00f5875a1/home/me/app-spike', label: 'app-spike', root },
  ]);
});
