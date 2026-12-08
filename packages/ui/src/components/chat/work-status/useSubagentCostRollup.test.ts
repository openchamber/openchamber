import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import type { SessionTree } from './subagentCost';
import { computeRollup, mergeListedChildSession } from './useSubagentCostRollup';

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
