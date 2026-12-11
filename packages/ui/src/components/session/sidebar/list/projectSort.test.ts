import { describe, expect, test } from 'bun:test';

import { createProjectIdFromPath } from '@/lib/projectId';
import { holdOrder, rankByLatestActivity, sortProjectsByOrder } from './projectSort';

const projects = [
  { id: 'beta', label: 'Beta', path: '/repos/beta', addedAt: 300, lastOpenedAt: 100 },
  { id: 'alpha', label: 'alpha', path: '/repos/alpha', addedAt: 100, lastOpenedAt: 300 },
  { id: 'gamma', label: null, path: '/repos/gamma', addedAt: 200, lastOpenedAt: 200 },
];

const ids = (list: ReadonlyArray<{ id: string }>): string[] => list.map((project) => project.id);

describe('sortProjectsByOrder', () => {
  // A label-less project compares by its whole path, so it sorts under '/'.
  // Both surfaces fill the label in before rendering; this only pins the
  // fallback down.
  test('orders by label case-insensitively, falling back to the path', () => {
    expect(ids(sortProjectsByOrder(projects, 'a-z', []))).toEqual(['gamma', 'alpha', 'beta']);
    expect(ids(sortProjectsByOrder(projects, 'z-a', []))).toEqual(['beta', 'alpha', 'gamma']);
  });

  test('puts the newest first for date-added and the most recently opened first for recent', () => {
    expect(ids(sortProjectsByOrder(projects, 'date-added', []))).toEqual(['beta', 'gamma', 'alpha']);
    expect(ids(sortProjectsByOrder(projects, 'recent', []))).toEqual(['alpha', 'gamma', 'beta']);
  });

  test('follows the manual order and keeps unlisted projects at the end', () => {
    expect(ids(sortProjectsByOrder(projects, 'manual', ['gamma', 'alpha']))).toEqual(['gamma', 'alpha', 'beta']);
  });

  test('treats a missing timestamp as the oldest', () => {
    const withoutStamps = [{ id: 'none', path: '/repos/none' }, ...projects];
    expect(ids(sortProjectsByOrder(withoutStamps, 'recent', []))).toEqual(['alpha', 'gamma', 'beta', 'none']);
  });
});

describe('rankByLatestActivity', () => {
  const sessions = new Map([
    ['a', [{ time: { updated: 10 } }, { time: { updated: 40 } }]],
    ['b', [{ time: { updated: 30 } }]],
  ]);
  const projects = [{ id: 'c' }, { id: 'a' }, { id: 'd' }, { id: 'b' }];

  test('puts the project with the newest session first, idle ones after in incoming order', () => {
    expect(rankByLatestActivity(projects, 'recent', (p) => p.id, sessions).map((p) => p.id)).toEqual(['a', 'b', 'c', 'd']);
  });

  test("keeps a machine's project after this computer's, however new its sessions are", () => {
    const machine = createProjectIdFromPath('/nodes/a1b2c3d4e5f6/srv/notes');
    const withMachine = new Map([...sessions, [machine, [{ time: { updated: 90 } }]]]);
    expect(rankByLatestActivity([{ id: machine }, ...projects], 'recent', (p) => p.id, withMachine).map((p) => p.id)).toEqual(['a', 'b', 'c', 'd', machine]);
  });

  test('leaves every other sort alone', () => {
    expect(rankByLatestActivity(projects, 'a-z', (p) => p.id, sessions)).toBe(projects);
  });
});

describe('holdOrder', () => {
  test('keeps the shown order and appends projects that appeared since', () => {
    const live = [{ id: 'b' }, { id: 'new' }, { id: 'a' }, { id: 'c' }];
    expect(holdOrder(live, ['a', 'b', 'c', 'gone'], (p) => p.id).map((p) => p.id)).toEqual(['a', 'b', 'c', 'new']);
  });
});
