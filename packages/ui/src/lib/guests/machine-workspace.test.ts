import { beforeEach, expect, test } from 'bun:test';
import { applyNodeMarks, parseNodeMarks } from '@/lib/locations/nodes-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import type { Session } from '@/lib/opencode/model';
import { observeMachineWorkspace, readMachineWorkspace } from './machine-workspace';

const NODE = 'a1b2c3d4e5f6';
const DIRECTORY = `/nodes/${NODE}/shop`;

const session = (id: string, providerId: string): Session => ({
  id, directory: DIRECTORY, title: id, projectID: 'shop', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata: { openchamber: { linked_issues: [{
    id: `guest:${providerId}:T1`, kind: 'guest', providerId, identifier: 'T1', title: 'Ticket',
    url: 'https://example.org/T1', linkedAt: 1,
  }] } },
});

beforeEach(() => {
  applyNodeMarks(parseNodeMarks([{
    id: NODE, name: 'Shop', state: 'complete', conflicts: 0, reach: 'online',
    projects: [{ directory: DIRECTORY, path: '/shop', name: 'shop', projectId: 'shop', worktrees: [] }],
  }]));
});

test('a machine workspace finds its panel-key attachment and its legacy raw id, and observes updates', async () => {
  const panel = `node:${NODE}:desk`;
  useGlobalSessionsStore.getState().applySnapshot([session('panel-session', panel), session('legacy-session', 'desk')], [], 'ready');
  const snapshot = readMachineWorkspace(NODE, 'desk', { kind: 'sessions', projectId: 'shop' });
  if (snapshot.kind !== 'sessions') throw new Error('Expected sessions');
  expect(snapshot.sessions.map(({ id, items }) => [id, items])).toEqual([
    ['panel-session', [{ id: 'T1' }]],
    ['legacy-session', [{ id: 'T1' }]],
  ]);

  const seen: string[][] = [];
  const stop = observeMachineWorkspace(NODE, 'desk', { kind: 'sessions', projectId: 'shop' }, (next) => {
    if (next.kind === 'sessions') seen.push(next.sessions.map((entry) => entry.items.map((item) => item.id).join(',')));
  });
  try {
    expect(seen).toEqual([['T1', 'T1']]);
    useGlobalSessionsStore.getState().applySnapshot([session('panel-session', panel)], [], 'ready');
    await Promise.resolve();
    expect(seen).toEqual([['T1', 'T1'], ['T1']]);
  } finally {
    stop();
  }
});
