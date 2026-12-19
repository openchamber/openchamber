import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import type { SessionTree } from './subagentCost';
import { buildGlobalSessionStructure } from '@/stores/globalSessionStructure';
import { computeRollup, createCostConsumer, createCostSnapshot, mergeListedChildSession } from './useSubagentCostRollup';

function makeSession(id: string, cost: number, parentID?: string): Session {
  return {
    id,
    projectID: 'project',
    directory: '/project',
    title: id,
    time: { created: 0, updated: 0 },
    cost,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    parentID,
  };
}

function treeOf(list: Session[]): SessionTree {
  const byId = new Map(list.map((session) => [session.id, session]));
  const childIds = new Map<string, string[]>();
  for (const session of list) {
    if (session.parentID) childIds.set(session.parentID, [...(childIds.get(session.parentID) ?? []), session.id]);
  }
  return { readSession: (id) => byId.get(id), childIdsOf: (id) => childIds.get(id) };
}

const sessions = treeOf([
  makeSession('root', 1),
  makeSession('a', 2, 'root'),
  makeSession('b', 3, 'root'),
  makeSession('a1', 5, 'a'),
]);

describe('computeRollup', () => {
  test('sums own cost plus every descendant', () => {
    const result = computeRollup(sessions, 'root');
    expect(result.totalCost).toBe(11);
    expect(result.subagentCount).toBe(3);
  });

  test('splits the total into the session own cost and the subagent share', () => {
    const result = computeRollup(sessions, 'root');
    expect(result.ownCost).toBe(1);
    expect(result.subagentCost).toBe(10);
    expect(result.ownCost + result.subagentCost).toBe(result.totalCost);
  });

  test('reports a zero subagent share for a session with no children', () => {
    const result = computeRollup(sessions, 'a1');
    expect(result.ownCost).toBe(5);
    expect(result.subagentCost).toBe(0);
    expect(result.totalCost).toBe(5);
  });

  test('maps each direct child to its own subtree cost', () => {
    const result = computeRollup(sessions, 'root');
    expect(result.perChildCost.get('a')).toBe(7);
    expect(result.perChildCost.get('b')).toBe(3);
  });

  test('returns null total for a null sessionId', () => {
    const result = computeRollup(sessions, null);
    expect(result.totalCost).toBeNull();
    expect(result.subagentCount).toBe(0);
  });

  test('returns null total for an unknown sessionId', () => {
    const result = computeRollup(sessions, 'missing');
    expect(result.totalCost).toBeNull();
  });

  test('leaves the total unknown while a child the tree lists has no record', () => {
    const loaded = treeOf([makeSession('root', 1), makeSession('a', 2, 'root')]);
    const tree: SessionTree = {
      readSession: loaded.readSession,
      childIdsOf: (id) => (id === 'root' ? ['a', 'unloaded'] : loaded.childIdsOf(id)),
    };
    const result = computeRollup(tree, 'root');
    expect(result.totalCost).toBeNull();
    expect(result.subagentCost).toBe(0);
    expect(result.subagentCount).toBe(2);
    expect([...result.perChildCost]).toEqual([['a', 2]]);
  });

  test('an unloaded grandchild leaves its own branch unknown and the other branches known', () => {
    const loaded = treeOf([makeSession('root', 1), makeSession('a', 2, 'root'), makeSession('b', 3, 'root')]);
    const tree: SessionTree = {
      readSession: loaded.readSession,
      childIdsOf: (id) => (id === 'a' ? ['unloaded'] : loaded.childIdsOf(id)),
    };
    const result = computeRollup(tree, 'root');
    expect(result.totalCost).toBeNull();
    expect([...result.perChildCost]).toEqual([['b', 3]]);
    expect(computeRollup(tree, 'b').totalCost).toBe(3);
  });

  test('sum of perChildCost plus root cost equals totalCost', () => {
    const result = computeRollup(sessions, 'root');
    const childSum = Array.from(result.perChildCost.values()).reduce((sum, v) => sum + v, 0);
    const rootOwnCost = 1;
    expect(childSum + rootOwnCost).toBe(result.totalCost);
  });
});

test('unrelated spend skips child lookups; deferred changes, moves, removal and runtime switches stay live', () => {
  const root = makeSession('root', 1);
  const child = makeSession('child', 2, 'root');
  const other = makeSession('other', 3);
  const source = {
    structure: buildGlobalSessionStructure([root, child, other]),
    entityById: new Map([root, child, other].map(row => [row.id, row])),
    archivedSessions: [],
  };
  let reads = 0;
  const read = createCostSnapshot('root', () => { reads++; return []; });
  const first = read(source, [], new Map(), 'one', 0);
  expect(first.totalCost).toBe(3);
  const before = reads;
  const next = { ...source, entityById: new Map(source.entityById).set('other', makeSession('other', 8)) };
  expect(read(next, [], new Map(), 'one', 0)).toBe(first);
  expect(reads).toBe(before);
  const deferred = new Map([['child', { runtimeKey: 'one', base: child, updated: 2, cost: 6, tokens: child.tokens }]]);
  expect(read(next, [], deferred, 'one', 0).totalCost).toBe(7);
  expect(read(next, [], new Map(), 'two', 0).totalCost).toBe(3);
  const local = makeSession('local', 4, 'child');
  expect(read(next, [['dir', [local]]], new Map(), 'two', 0).totalCost).toBe(7);
  expect(read(next, [['dir', [{ ...local, parentID: 'other' }]]], new Map(), 'two', 0).totalCost).toBe(3);
  expect(read({ ...next, structure: buildGlobalSessionStructure([root]), entityById: new Map([[root.id, root]]) },
    [], new Map(), 'two', 0).totalCost).toBe(1);
});

test('mounted consumers share one traversal per root and release it when the last one leaves', () => {
  const root = makeSession('root', 1);
  const child = makeSession('child', 2, 'root');
  const source = {
    structure: buildGlobalSessionStructure([root, child]),
    entityById: new Map([root, child].map(row => [row.id, row])),
    archivedSessions: [],
  };
  const scope = { children: new Map() };
  let visits = 0;
  const children = () => { visits++; return []; };
  const primary = createCostConsumer(scope, root.id, children);
  const rows = createCostConsumer(scope, root.id, children);
  const stopPrimary = primary.mount();
  const stopRows = rows.mount();
  const deferred = new Map();
  const first = primary.read(source, [], deferred, 'one', 1);
  expect(rows.read(source, [], deferred, 'one', 1)).toBe(first);
  expect(visits).toBe(2);
  const spend = new Map([[child.id, { runtimeKey: 'one', base: child, updated: 2, cost: 7, tokens: child.tokens }]]);
  const changed = rows.read(source, [], spend, 'one', 1);
  expect(changed.totalCost).toBe(8);
  expect(primary.read(source, [], spend, 'one', 1)).toBe(changed);
  expect(visits).toBe(4);
  expect(createCostConsumer({ children: new Map() }, root.id, children).read(source, [], spend, 'one', 1)).not.toBe(changed);
  expect(createCostConsumer(scope, child.id, children).read(source, [], spend, 'one', 1).totalCost).toBe(7);
  stopPrimary();
  expect(rows.read(source, [], spend, 'one', 1)).toBe(changed);
  stopRows();
  expect(createCostConsumer(scope, root.id, children).read(source, [], spend, 'one', 1)).not.toBe(changed);
});

describe('mergeListedChildSession', () => {
  test('fills missing agent, model and blank title independently from the listed record', () => {
    const liveWithModel: Session = { ...makeSession('c1', 0, 'root'), title: '  ', model: { providerID: 'p', id: 'm' } };
    const listedWithAgent: Session = { ...makeSession('c1', 0, 'root'), title: 'Worker', agent: 'build', model: { providerID: 'p2', id: 'm2' } };

    expect(mergeListedChildSession(liveWithModel, listedWithAgent)).toMatchObject({
      title: 'Worker',
      agent: 'build',
      model: { providerID: 'p', id: 'm' },
    });

    const liveWithAgent: Session = { ...makeSession('c2', 0, 'root'), agent: 'plan' };
    const listedWithModel: Session = { ...makeSession('c2', 0, 'root'), model: { providerID: 'p', id: 'm' } };

    expect(mergeListedChildSession(liveWithAgent, listedWithModel)).toMatchObject({
      agent: 'plan',
      model: { providerID: 'p', id: 'm' },
    });

    const complete: Session = { ...makeSession('c3', 0, 'root'), title: 'Done', agent: 'build', model: { providerID: 'p', id: 'm' }, time: { created: 0, updated: 5 } };
    expect(mergeListedChildSession(complete, listedWithAgent)).toBe(complete);

    const fresherListed: Session = { ...complete, title: 'Renamed Worker', time: { created: 0, updated: 10 } };
    expect(mergeListedChildSession(complete, fresherListed).title).toBe('Renamed Worker');
  });
});
