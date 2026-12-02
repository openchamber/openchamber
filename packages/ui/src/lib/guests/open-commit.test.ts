import { afterEach, beforeEach, describe, expect, test } from 'bun:test';

import type { GitAPI, GitLogEntry, GitLogOptions } from '@/lib/api/types';
import { connectMobileWorkspaceOpener, type MobileWorkspaceRequest } from '@/lib/mobileWorkspaceTabs';
import { commitSelectionKey, useCommitSelectionStore } from '@/stores/useCommitSelectionStore';
import { useGitStore } from '@/stores/useGitStore';
import { useUIStore } from '@/stores/useUIStore';
import { openGuestCommit } from './open-commit';

const commit: GitLogEntry = {
  hash: 'abcdef1234567890abcdef1234567890abcdef12', date: '2026-09-24T10:00:00Z', message: 'Fix the graph', refs: '', body: '',
  author_name: 'Ada', author_email: 'ada@example.com', filesChanged: 1, insertions: 2, deletions: 1, parents: [],
};

const fakeGit = (entries: GitLogEntry[], seen: GitLogOptions[] = []): Pick<GitAPI, 'getGitLog'> => ({
  getGitLog: async (_directory: string, options?: GitLogOptions) => {
    if (options) seen.push(options);
    return { all: entries, latest: entries[0] ?? null, total: entries.length };
  },
});
const noBranch = async () => null;

/** A git API where only the listed repositories hold `entries`; any other folder is not a repository. */
const gitByRepository = (repositories: Record<string, GitLogEntry[]>, asked: string[] = []): Pick<GitAPI, 'getGitLog'> => ({
  getGitLog: async (directory: string) => {
    asked.push(directory);
    const entries = repositories[directory];
    if (!entries) throw new Error('not a git repository');
    return { all: entries, latest: entries[0] ?? null, total: entries.length };
  },
});

describe('openGuestCommit', () => {
  afterEach(() => {
    useCommitSelectionStore.setState({ selections: new Map() });
    useGitStore.setState({ nestedRepoSelection: new Map(), autoNestedRepoSelections: new Set() });
  });

  test('reads the commit itself, selects it, and opens the Git panel in commit scope', async () => {
    const seen: GitLogOptions[] = [];
    const result = await openGuestCommit({ sha: 'abcdef1', directory: '/repo', git: fakeGit([commit], seen), supported: true, currentBranch: noBranch });
    expect(result).toEqual({ ok: true });
    expect(seen).toEqual([{ maxCount: 1, to: 'abcdef1' }]);
    const key = commitSelectionKey('/repo', null, useGitStore.getState().runtimeKey);
    expect(useCommitSelectionStore.getState().selections.get(key)?.hash).toBe(commit.hash);
    const tabs = useUIStore.getState().contextPanelByDirectory['/repo']?.tabs ?? [];
    expect(tabs.some((tab) => tab.mode === 'git' && tab.diffScope === 'commit')).toBe(true);
  });

  test('refuses before touching git when unsupported, malformed, or without a project', async () => {
    const seen: GitLogOptions[] = [];
    const git = fakeGit([commit], seen);
    expect(await openGuestCommit({ sha: 'abcdef1', directory: '/repo', git, supported: false, currentBranch: noBranch })).toMatchObject({ ok: false, code: 'UNSUPPORTED' });
    expect(await openGuestCommit({ sha: '--output=x', directory: '/repo', git, supported: true, currentBranch: noBranch })).toMatchObject({ ok: false, code: 'HOST_REJECTED' });
    expect(await openGuestCommit({ sha: 'abcdef1', directory: null, git, supported: true, currentBranch: noBranch })).toMatchObject({ ok: false, code: 'NO_DIRECTORY' });
    expect(seen).toEqual([]);
  });

  test('a hash git resolves to a different commit is not found', async () => {
    expect(await openGuestCommit({ sha: '1234567', directory: '/repo', git: fakeGit([commit]), supported: true, currentBranch: noBranch }))
      .toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(await openGuestCommit({ sha: '1234567', directory: '/repo', git: fakeGit([]), supported: true, currentBranch: noBranch }))
      .toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  test('a project folder that is not a repository finds the commit in a nested one and selects it', async () => {
    const asked: string[] = [];
    const git = gitByRepository({ '/work/b': [commit] }, asked);
    const result = await openGuestCommit({
      sha: 'abcdef1', directory: '/work', git, supported: true, currentBranch: noBranch,
      nestedRepositories: async () => ['/work/a', '/work/b'],
    });
    expect(result).toEqual({ ok: true });
    expect(asked).toEqual(['/work', '/work/a', '/work/b']);
    expect(useGitStore.getState().nestedRepoSelection.get('/work')).toBe('/work/b');
    const key = commitSelectionKey('/work/b', null, useGitStore.getState().runtimeKey);
    expect(useCommitSelectionStore.getState().selections.get(key)?.hash).toBe(commit.hash);
    const tabs = useUIStore.getState().contextPanelByDirectory['/work']?.tabs ?? [];
    expect(tabs.some((tab) => tab.mode === 'git' && tab.diffScope === 'commit')).toBe(true);
  });

  test('the repository already selected is tried first and keeps its selection', async () => {
    useGitStore.getState().selectNestedRepo('/work', '/work/a', { persist: false });
    const asked: string[] = [];
    const git = gitByRepository({ '/work/a': [commit], '/work/b': [commit] }, asked);
    const result = await openGuestCommit({
      sha: 'abcdef1', directory: '/work', git, supported: true, currentBranch: noBranch,
      nestedRepositories: async () => ['/work/b'],
    });
    expect(result).toEqual({ ok: true });
    expect(asked).toEqual(['/work/a']);
    expect(useGitStore.getState().nestedRepoSelection.get('/work')).toBe('/work/a');
  });

  test('a commit that no nested repository holds is not found and changes no selection', async () => {
    const result = await openGuestCommit({
      sha: 'abcdef1', directory: '/work', git: gitByRepository({ '/work/a': [] }), supported: true, currentBranch: noBranch,
      nestedRepositories: async () => ['/work/a'],
    });
    expect(result).toMatchObject({ ok: false, code: 'NOT_FOUND' });
    expect(useGitStore.getState().nestedRepoSelection.size).toBe(0);
    expect(useCommitSelectionStore.getState().selections.size).toBe(0);
  });

  test('a folder that is a repository itself keeps the nested repository holding the commit as a manual selection', async () => {
    const git = gitByRepository({ '/work': [], '/work/a': [commit] });
    const result = await openGuestCommit({
      sha: 'abcdef1', directory: '/work', git, supported: true, currentBranch: noBranch,
      nestedRepositories: async () => ['/work/a'],
    });
    expect(result).toEqual({ ok: true });
    expect(useGitStore.getState().nestedRepoSelection.get('/work')).toBe('/work/a');
    expect(useGitStore.getState().autoNestedRepoSelections.has('/work')).toBe(false);
  });

  describe('on the phone', () => {
    let previousWindow: PropertyDescriptor | undefined;
    let requests: MobileWorkspaceRequest[];
    let disconnect: () => void;

    beforeEach(() => {
      previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
      Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: { __OPENCHAMBER_SURFACE__: 'mobile', location: { protocol: 'https:' } } });
      requests = [];
      disconnect = connectMobileWorkspaceOpener((request) => { requests.push(request); });
    });

    afterEach(() => {
      disconnect();
      if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    });

    test('the Changes tab is asked for the repository that holds the commit, not the project folder', async () => {
      const result = await openGuestCommit({
        sha: 'abcdef1', directory: '/work', git: gitByRepository({ '/work/b': [commit] }), supported: true, currentBranch: noBranch,
        nestedRepositories: async () => ['/work/a', '/work/b'],
      });
      expect(result).toEqual({ ok: true });
      expect(requests).toEqual([{ tab: 'changes', commit: { directory: '/work/b' } }]);
    });

    test('a project folder that holds the commit itself is still the one asked for', async () => {
      await openGuestCommit({ sha: 'abcdef1', directory: '/repo', git: fakeGit([commit]), supported: true, currentBranch: noBranch });
      expect(requests).toEqual([{ tab: 'changes', commit: { directory: '/repo' } }]);
    });
  });
});
