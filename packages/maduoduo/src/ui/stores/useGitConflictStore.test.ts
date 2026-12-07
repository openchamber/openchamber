import { beforeEach, describe, expect, test } from 'bun:test';

import type { QuickPushConflictState } from '@maduoduo/shared/quick-push';
import { useGitConflictStore } from './useGitConflictStore';

const state = (headInfo: string, paths: string[]): QuickPushConflictState => ({
  operation: 'merge',
  sourceBranch: 'feature',
  targetBranch: 'main',
  headInfo,
  files: paths.map((path) => ({
    path,
    local: 'modified',
    remote: 'modified',
    isBinary: false,
    resolved: false,
  })),
});

beforeEach(() => {
  useGitConflictStore.setState({ open: false, activeDirectory: null, sessions: {} });
});

describe('quick push conflict store', () => {
  test('clears hunk progress when the conflict round changes', () => {
    const store = useGitConflictStore.getState();
    store.openManager({ directory: '/repo', sessionId: 's1' });
    store.setState('/repo', state('MERGE_HEAD: a', ['a.txt', 'b.txt']));
    store.setFileProgress('/repo', 'a.txt', { resolved: 1, total: 2 });

    const sameRound = useGitConflictStore.getState();
    sameRound.setState('/repo', state('MERGE_HEAD: a', ['a.txt', 'b.txt']));
    expect(useGitConflictStore.getState().sessions['/repo']?.fileProgress['a.txt']).toEqual({ resolved: 1, total: 2 });

    const nextRound = useGitConflictStore.getState();
    nextRound.setState('/repo', state('MERGE_HEAD: b', ['a.txt', 'b.txt']));
    expect(useGitConflictStore.getState().sessions['/repo']?.fileProgress).toEqual({});
    expect(useGitConflictStore.getState().sessions['/repo']?.progressRound).toBe('MERGE_HEAD: b');
  });

  test('marks a file resolved and reverts it back to pending', () => {
    const store = useGitConflictStore.getState();
    store.openManager({ directory: '/repo', sessionId: 's1' });
    store.setState('/repo', state('MERGE_HEAD: a', ['a.txt', 'b.txt']));

    useGitConflictStore.getState().markResolved('/repo', 'a.txt');
    const resolved = useGitConflictStore.getState().sessions['/repo'];
    expect(resolved?.files.find((file) => file.path === 'a.txt')?.resolved).toBe(true);
    expect(resolved?.resolvedPaths).toContain('a.txt');
    expect(resolved?.editorDetail).toBeNull();

    useGitConflictStore.getState().markPending('/repo', 'a.txt');
    const pending = useGitConflictStore.getState().sessions['/repo'];
    expect(pending?.files.find((file) => file.path === 'a.txt')?.resolved).toBe(false);
    expect(pending?.resolvedPaths).not.toContain('a.txt');
    expect(pending?.selectedPath).toBe('a.txt');
  });

  test('keeps a resolved file visible when Git no longer reports it unmerged', () => {
    const store = useGitConflictStore.getState();
    store.openManager({ directory: '/repo', sessionId: 's1' });
    store.setState('/repo', state('MERGE_HEAD: a', ['a.txt', 'b.txt']));
    useGitConflictStore.getState().markResolved('/repo', 'a.txt');

    useGitConflictStore.getState().setState('/repo', state('MERGE_HEAD: a', ['b.txt']));

    const session = useGitConflictStore.getState().sessions['/repo'];
    expect(session?.files.find((file) => file.path === 'a.txt')?.resolved).toBe(true);
    expect(session?.files.find((file) => file.path === 'b.txt')?.resolved).toBe(false);
  });

  test('resets editor progress when the editor closes without applying', () => {
    const store = useGitConflictStore.getState();
    store.openManager({ directory: '/repo', sessionId: 's1' });
    store.setState('/repo', state('MERGE_HEAD: a', ['a.txt']));
    store.openEditor('/repo', 'a.txt');
    store.setFileProgress('/repo', 'a.txt', { resolved: 1, total: 2 });

    useGitConflictStore.getState().closeEditor('/repo');
    expect(useGitConflictStore.getState().sessions['/repo']?.fileProgress['a.txt']).toEqual({ resolved: 0, total: 2 });
    expect(useGitConflictStore.getState().sessions['/repo']?.editorPath).toBeNull();
  });
});
