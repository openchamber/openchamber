import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';

import { applyGlobalSessionStructureMutations, buildGlobalSessionStructure, mergeSessionDirectoryMetadata } from './globalSessionStructure';

type SessionWithProjectMetadata = Session & {
  project?: { id?: string; worktree?: string } | null;
};

const sessionWithProjectMetadata = (
  projectID: string,
  project: SessionWithProjectMetadata['project'],
): SessionWithProjectMetadata => ({
  id: 'session',
  projectID,
  directory: '/workspace',
  title: 'Session',
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  project,
});

describe('mergeSessionDirectoryMetadata', () => {
  test('retains project identity when a lighter record omits it', () => {
    const existing = sessionWithProjectMetadata('opencode-project', { id: 'opencode-project', worktree: '/workspace' });
    const incoming = sessionWithProjectMetadata('opencode-project', { worktree: '/workspace' });

    expect(mergeSessionDirectoryMetadata(incoming, existing)).toEqual({
      ...incoming,
      project: { id: 'opencode-project', worktree: '/workspace' },
    });
  });

  test('does not pair an incoming project worktree with a conflicting previous ID', () => {
    const existing = sessionWithProjectMetadata('old-project', { id: 'old-project', worktree: '/workspace/old' });
    const incoming = sessionWithProjectMetadata('new-project', { id: 'new-project', worktree: '/workspace/new' });

    expect(mergeSessionDirectoryMetadata(incoming, existing)).toEqual({
      ...incoming,
    });
  });
});

describe('global session structure archived children', () => {
  const session = (id: string, parentID?: string, archived?: number): Session => ({
    id, parentID, projectID: 'project', directory: '/workspace', title: id, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: archived === undefined ? { created: 1, updated: 1 } : { created: 1, updated: 1, archived },
  });

  test('keeps archived children out of active buckets but includes them in the all-children index', () => {
    const parent = session('parent');
    const activeChild = session('active-child', parent.id);
    const archivedChild = session('archived-child', parent.id, 10);
    const structure = buildGlobalSessionStructure([parent, activeChild], [archivedChild]);

    expect(structure.activeChildrenByParentId.get(parent.id)).toEqual([activeChild.id]);
    expect(structure.allChildrenByParentId.get(parent.id)).toEqual([activeChild.id, archivedChild.id]);
  });

  test('updates the all-children index when an archived child is reparented or removed', () => {
    const parent = session('parent');
    const archivedChild = session('archived-child', parent.id, 10);
    const structure = buildGlobalSessionStructure([parent], [archivedChild]);

    const reparented = applyGlobalSessionStructureMutations(structure, [
      { sessionId: archivedChild.id, previous: archivedChild, next: { ...archivedChild, parentID: 'other-parent' } },
    ]);
    expect(reparented.allChildrenByParentId.get(parent.id)).toBeUndefined();
    expect(reparented.allChildrenByParentId.get('other-parent')).toEqual([archivedChild.id]);

    const removed = applyGlobalSessionStructureMutations(reparented, [
      { sessionId: archivedChild.id, previous: { ...archivedChild, parentID: 'other-parent' }, next: null },
    ]);
    expect(removed.allChildrenByParentId.get('other-parent')).toBeUndefined();
  });
});
