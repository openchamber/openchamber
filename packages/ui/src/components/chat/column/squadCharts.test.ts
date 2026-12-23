import { expect, test } from 'bun:test';
import { queueSchema } from '@/hooks/usePoolDetails';
import { squadGraph } from './squadGraph';
import { squadTiming } from './squadTiming';

const task = (key: string, dependsOn: string[] = []) => ({ key, dependsOn });

test('a required verifier sits between build and ship for every condition without a bypass arrow', () => {
  for (const condition of ['result', 'pass', 'accepted']) {
    const { tasks } = queueSchema.parse({ sessionId: 'lead', poolId: 'release', revision: 1, tasks: [
      task('build'), { ...task('test'), verifies: 'build', dependencies: ['build'] },
      { ...task('ship', ['build']), dependencyConditions: { build: condition }, dependencies: ['build', 'test'] },
    ].map(item => ({ ...item, state: 'done', role: 'execute', waiting: [] })) });
    const { flows, parents } = squadGraph(tasks);
    expect(flows).toEqual([[['build'], ['test'], ['ship']]]);
    expect(parents.get('ship')).toEqual(['build', 'test']);
    expect(tasks[2].dependsOn).toEqual(['build']);
    expect(tasks[2].dependencyConditions).toEqual({ build: condition });
  }
});

test('only the redundant verifier path collapses, with or without a projected queue', () => {
  const base = [task('build'), { ...task('test'), verifies: 'build' }, task('audit')];
  const ship = task('ship', ['build', 'audit', 'test']);
  for (const row of [ship, { ...ship, dependencies: ['build', 'audit', 'test'] }]) {
    expect(squadGraph([...base, row]).flows).toEqual([[['build'], ['test']], [['audit', 'test'], ['ship']]]);
  }
  expect(squadGraph([...base, task('ship', ['build'])]).flows[0]).toEqual([['build'], ['test'], ['ship']]);
});

test('parallel Pages work joins once and flows down the chain even for unordered input', () => {
  expect(squadGraph([
    task('author', ['app']), task('native', ['author']), task('final', ['native']),
    task('late-pin'), task('sent-recovery'), task('app', ['late-pin', 'sent-recovery']),
  ]).flows).toEqual([[['late-pin', 'sent-recovery'], ['app'], ['author'], ['native'], ['final']]]);
});

test('each visual join represents exactly its input edges, including overlapping branches', () => {
  const audit = Array.from({ length: 16 }, (_, i) => task(`audit-${i}`));
  const tasks = [
    ...audit, task('all', audit.map(item => item.key)), task('parallel', ['audit-0', 'audit-1']),
    task('other', ['audit-1', 'audit-0']), task('branch', ['audit-1', 'audit-2']),
    task('join', ['branch', 'other']), task('single'), task('external', ['missing']),
  ];
  const { flows } = squadGraph(tasks);
  const edges = flows.flatMap(flow => flow.slice(1).flatMap((targets, index) =>
    targets.flatMap(target => flow[index].map(source => `${source}→${target}`))));
  expect(edges.sort()).toEqual(tasks.flatMap(item => item.dependsOn.map(source => `${source}→${item.key}`)).sort());
  expect(flows.flat(2)).toContain('single');
});

function times(...rows: object[]) {
  const queue = queueSchema.parse({ sessionId: 'fixture', poolId: 'example', revision: 1,
    tasks: rows.map((row, i) => ({ key: String(i), role: 'qa', waiting: [], state: 'done', ...row })) });
  return squadTiming(queue.tasks);
}

test('task boundaries without history share a scale and never add an attempt', () => {
  const result = times({ attempts: 1, startedAt: 0, finishedAt: 137052 }, { attempts: 1, startedAt: 0, finishedAt: 426216 });
  expect([result.start, result.end, result.live]).toEqual([0, 426216, false]);
  expect(result.rows.map(row => row.times)).toEqual([
    [{ start: 0, end: 137052, live: false }], [{ start: 0, end: 426216, live: false }],
  ]);
});

test('retries without history show only endpoints, and recorded attempts preserve gaps', () => {
  const { rows } = times({ attempts: 2, startedAt: 1, finishedAt: 10 }, {
    attempts: 2, startedAt: 1, finishedAt: 10,
    intervals: [
      { attempt: 1, model: 'fixture', startedAt: 1, finishedAt: 3 },
      { attempt: 2, model: 'fixture', startedAt: 7, finishedAt: 10 },
    ],
  });
  expect(rows[0].times).toEqual([{ start: 1 }, { end: 10 }]);
  expect(rows[1].times).toMatchObject([{ attempt: 1, start: 1, end: 3 }, { attempt: 2, start: 7, end: 10 }]);
});

test('only a running last attempt extends to now; partial timestamps stay visible', () => {
  const result = times({ startedAt: 1 }, { finishedAt: 8 }, { startedAt: 10, finishedAt: 5 }, {
    state: 'running', attempts: 2, intervals: [
      { attempt: 1, model: 'fixture', startedAt: 2 }, { attempt: 2, model: 'fixture', startedAt: 9 },
    ],
  });
  expect([result.start, result.end, result.live]).toEqual([1, 10, true]);
  expect(result.rows.map(row => row.times.filter(time => time.live).length)).toEqual([0, 0, 0, 1]);
  expect(result.rows[2].times[0].end).toBeUndefined();
  const missing = times({}, { state: 'queued' });
  expect(missing.start).toBeGreaterThan(missing.end);
});
