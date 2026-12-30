import { describe, expect, test } from 'bun:test';
import { sessionTreeLevelOf } from './sessionTreeLevel';

describe('sessionTreeLevelOf', () => {
  test('tree rows and depth-bearing inline rows return their depth', () => {
    expect(sessionTreeLevelOf({ kind: 'group-header', depth: 0 })).toBe(0);
    expect(sessionTreeLevelOf({ kind: 'folder-header', depth: 1 })).toBe(1);
    expect(sessionTreeLevelOf({ kind: 'draft', depth: 1 })).toBe(1);
    expect(sessionTreeLevelOf({ kind: 'remote-session', depth: 1 })).toBe(1);
    expect(sessionTreeLevelOf({ kind: 'session', depth: 2 })).toBe(2);
    expect(sessionTreeLevelOf({ kind: 'run', depth: 2 })).toBe(2);
    expect(sessionTreeLevelOf({ kind: 'show-control', depth: 0 })).toBe(0);
    expect(sessionTreeLevelOf({ kind: 'show-control', depth: 1 })).toBe(1);
    expect(sessionTreeLevelOf({ kind: 'status', depth: 1 })).toBe(1);
    expect(sessionTreeLevelOf({ kind: 'empty', depth: 1 })).toBe(1);
  });

  test('flat inline rows and headers sit outside the tree', () => {
    expect(sessionTreeLevelOf({ kind: 'show-control' })).toBeNull();
    expect(sessionTreeLevelOf({ kind: 'status' })).toBeNull();
    expect(sessionTreeLevelOf({ kind: 'empty' })).toBeNull();
    expect(sessionTreeLevelOf({ kind: 'date-header' })).toBeNull();
    expect(sessionTreeLevelOf({ kind: 'project-header' })).toBeNull();
    expect(sessionTreeLevelOf({ kind: 'caption' })).toBeNull();
  });
});
