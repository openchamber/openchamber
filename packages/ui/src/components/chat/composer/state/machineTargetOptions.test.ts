import { describe, expect, test } from 'bun:test';
import { parseNodeMarks, type NodeMark } from '@/lib/locations/nodes-store';
import { machineTargetOptions } from './machineTargetOptions';

const ISLAND = 'a1b2c3d4e5f6';
const ATTIC = '0f0f0f0f0f0f';
const machine = (id: string, name: string, reach: NodeMark['reach']) => ({
  id, name, state: 'complete', conflicts: 0, reach, route: 'ssh', slots: null,
  projects: [{ directory: `/nodes/${id}/srv/app`, path: '/srv/app', name: 'app', identity: null, hubProjectDirectory: '/Users/me/app' }],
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
});
