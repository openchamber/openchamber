import { expect, test } from 'bun:test';
import { queueSchema, type SquadRow } from '@/hooks/usePoolDetails';
import { squadList } from './squadList';

const rows = (...tasks: Partial<SquadRow>[]) => queueSchema.parse({
  sessionId: 'ses', poolId: 'pool', revision: 1,
  tasks: tasks.map((task) => ({ role: 'execute', waiting: [], dependsOn: [], state: 'done', ...task })),
}).tasks;
const groupKeys = (tasks: SquadRow[]) => squadList(tasks).groups.map(({ state, tasks: listed }) => [state, listed.map(({ key }) => key)]);

test('work that needs someone comes first and finished work newest first', () => {
  expect(groupKeys(rows(
    { key: 'old', finishedAt: 1 }, { key: 'new', finishedAt: 2 }, { key: 'next', state: 'queued' },
    { key: 'now', state: 'running' }, { key: 'stuck', state: 'blocked' },
  ))).toEqual([['blocked', ['stuck']], ['running', ['now']], ['queued', ['next']], ['done', ['new', 'old']]]);
});

test('a check that passed or has not started shows on the task it checks, any other check keeps its row', () => {
  const tasks = rows(
    { key: 'a' }, { key: 'check-a', verifies: 'a', outcome: 'pass' },
    { key: 'b' }, { key: 'check-b', verifies: 'b', state: 'queued' },
    { key: 'c' }, { key: 'check-c', verifies: 'c', outcome: 'fail' },
    { key: 'd' }, { key: 'check-d', verifies: 'd', state: 'blocked' },
    { key: 'check-gone', verifies: 'gone', outcome: 'pass' },
    { key: 'check-waiting', verifies: 'c', state: 'queued', reasons: [{ code: 'agentLimit', count: 2, of: 2 }] },
  );
  expect(groupKeys(tasks)).toEqual([['blocked', ['check-d']], ['queued', ['check-waiting']], ['done', ['a', 'b', 'c', 'check-c', 'd', 'check-gone']]]);
  expect(Array.from(squadList(tasks).checks.keys())).toEqual(['a', 'b']);
});
