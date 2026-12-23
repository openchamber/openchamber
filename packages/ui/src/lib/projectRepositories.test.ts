import { describe, expect, test } from 'bun:test';

import type { GitStatus } from '@/lib/api/types';

import {
  deriveProjectRepositories,
  repositoriesToReadForHint,
  splitHintedReads,
  sweepPauseAfter,
  wantsFullStatus,
  type RepositoryGitState,
} from './projectRepositories';

type GitStatusFile = GitStatus['files'][number];

const ROOT = '/work';
const API = '/work/api';
const WEB = '/work/web';
const SDK = '/work/api/vendor/sdk';

const file = (path: string, working = 'M'): GitStatusFile => ({ path, index: ' ', working_dir: working });
const status = (files: GitStatusFile[] = [], extra: Partial<GitStatus> = {}): GitStatus => ({
  current: 'main', tracking: null, ahead: 0, behind: 0, files, isClean: files.length === 0, ...extra,
});
const read = (files: GitStatusFile[] = [], extra: Partial<GitStatus> = {}): RepositoryGitState => (
  { isGitRepo: true, repoUnreadable: null, status: status(files, extra) }
);

const derive = (overrides: Partial<Parameters<typeof deriveProjectRepositories>[0]> & { states?: Record<string, RepositoryGitState> } = {}) => {
  const { states = {}, ...input } = overrides;
  return deriveProjectRepositories({
    root: ROOT,
    rootIsGitRepo: true,
    nestedRepos: [API, WEB, SDK],
    completeness: 'complete',
    searchesNested: true,
    activeDirectory: ROOT,
    failedReads: new Set(),
    stateOf: (directory) => states[directory],
    ...input,
  });
};
const directoriesOf = (repositories: { directory: string }[]) => repositories.map((repository) => repository.directory);

describe('the repositories of a project', () => {
  test('the root comes first when it is a repository, then the nested ones in discovery order, each named by its path', () => {
    const listed = derive();
    expect(directoriesOf(listed.repositories)).toEqual([ROOT, API, WEB, SDK]);
    expect(listed.repositories.map((repository) => repository.label)).toEqual(['work', 'api', 'web', 'api/vendor/sdk']);
    expect(listed.repositories.map((repository) => repository.isRoot)).toEqual([true, false, false, false]);
    expect(directoriesOf(derive({ rootIsGitRepo: false, activeDirectory: API }).repositories)).toEqual([API, WEB, SDK]);
  });

  test('an active repository the discovery did not list is still in the list', () => {
    const deep = '/work/api/a/b/c/d';
    expect(directoriesOf(derive({ activeDirectory: deep }).repositories)).toEqual([ROOT, API, WEB, SDK, deep]);
    expect(directoriesOf(derive({ nestedRepos: null, activeDirectory: deep }).repositories)).toEqual([ROOT, deep]);
  });

  test('every discovery state reaches the caller as itself', () => {
    expect(derive({ nestedRepos: undefined, completeness: null }).discovery).toEqual({ kind: 'pending' });
    expect(derive({ nestedRepos: null, completeness: null }).discovery).toEqual({ kind: 'failed' });
    expect(derive({ nestedRepos: 'unsupported', completeness: null }).discovery).toEqual({ kind: 'unsupported' });
    expect(derive({ nestedRepos: undefined, completeness: null, searchesNested: false }).discovery).toEqual({ kind: 'not-searched' });
    expect(derive({ nestedRepos: [], completeness: 'incomplete' }).discovery).toEqual({ kind: 'listed', completeness: 'incomplete' });
    expect(derive({ nestedRepos: [API], completeness: 'unknown' }).discovery).toEqual({ kind: 'listed', completeness: 'unknown' });
    for (const nestedRepos of [undefined, null, 'unsupported'] as const) {
      expect(directoriesOf(derive({ nestedRepos, completeness: null }).repositories)).toEqual([ROOT]);
    }
  });

  test('a repository reports its branch, its changed files and how far it is from its upstream', () => {
    const listed = derive({ states: { [API]: read([file('src/a.ts'), file('b.ts', '?')], { current: 'feature', ahead: 2, behind: 1 }) } });
    const api = listed.repositories.find((repository) => repository.directory === API);
    expect(api).toMatchObject({ branch: 'feature', ahead: 2, behind: 1, read: { kind: 'read' } });
    expect(api?.files.map((entry) => entry.path)).toEqual(['src/a.ts', 'b.ts']);
  });

  test('a read state tells apart not read, read, failed, unreadable and not a repository', () => {
    const listed = derive({
      nestedRepos: [API, WEB, SDK, '/work/gone', '/work/later'],
      failedReads: new Set([WEB]),
      states: {
        [ROOT]: read(),
        [API]: read(),
        [SDK]: { isGitRepo: null, repoUnreadable: 'fatal: detected dubious ownership', status: null },
        '/work/gone': { isGitRepo: false, repoUnreadable: null, status: null },
      },
    });
    expect(listed.repositories.map((repository) => repository.read)).toEqual([
      { kind: 'read' },
      { kind: 'read' },
      { kind: 'failed' },
      { kind: 'unreadable', message: 'fatal: detected dubious ownership' },
      { kind: 'not-repository' },
      { kind: 'pending' },
    ]);
  });

  test('the root reports its own read even while it is not known to be a repository', () => {
    const unknown = { rootIsGitRepo: null, nestedRepos: undefined, completeness: null, activeDirectory: null };
    expect(derive(unknown).rootRead).toEqual({ kind: 'pending' });
    expect(derive({ ...unknown, failedReads: new Set([ROOT]) }).rootRead).toEqual({ kind: 'failed' });
    expect(derive({ ...unknown, states: { [ROOT]: { isGitRepo: null, repoUnreadable: 'fatal: unsafe repository', status: null } } }).rootRead)
      .toEqual({ kind: 'unreadable', message: 'fatal: unsafe repository' });
    expect(derive({ ...unknown, failedReads: new Set([ROOT]) }).repositories).toEqual([]);
    expect(derive({ rootIsGitRepo: false, activeDirectory: null, states: { [ROOT]: { isGitRepo: false, repoUnreadable: null, status: null } } }).rootRead)
      .toEqual({ kind: 'not-repository' });
    expect(derive({ states: { [ROOT]: read() } }).rootRead).toEqual({ kind: 'read' });
  });

  test('a status that arrived after a failed read wins over the failure', () => {
    const listed = derive({ failedReads: new Set([API]), states: { [API]: read([file('a.ts')]) } });
    expect(listed.repositories[1]?.read).toEqual({ kind: 'read' });
  });
});

describe('which repositories have changes', () => {
  const listed = derive({
    nestedRepos: [API, WEB, SDK, '/work/blocked', '/work/broken', '/work/gone'],
    failedReads: new Set(['/work/broken']),
    states: {
      [ROOT]: read(),
      [API]: read([file('src/a.ts')]),
      [WEB]: read(),
      '/work/blocked': { isGitRepo: null, repoUnreadable: 'fatal: unsafe repository', status: null },
      '/work/gone': { isGitRepo: false, repoUnreadable: null, status: null },
    },
  });

  test('the root is always shown with its files, a nested repository only when it has changes', () => {
    expect(directoriesOf(listed.withFiles)).toEqual([ROOT, API]);
  });

  test('nested repositories without changes are the ones read and clean', () => {
    expect(directoriesOf(listed.withoutChanges)).toEqual([WEB]);
  });

  test('a nested repository not read, failed or unreadable is in neither of the other two', () => {
    expect(directoriesOf(listed.withoutCleanRead)).toEqual([SDK, '/work/blocked', '/work/broken']);
  });

  test('a discovered folder that is no repository is in none of the three', () => {
    const everywhere = [...listed.withFiles, ...listed.withoutChanges, ...listed.withoutCleanRead];
    expect(directoriesOf(everywhere)).not.toContain('/work/gone');
    expect(directoriesOf(listed.repositories)).toContain('/work/gone');
  });

  test('a root that is not read yet is still the first repository shown', () => {
    expect(directoriesOf(derive({ states: {} }).withFiles)).toEqual([ROOT]);
  });
});

describe('the rows of a repository that holds listed repositories', () => {
  test('the root loses the rows that are listed repositories and keeps every other row', () => {
    const listed = derive({
      states: { [ROOT]: read([file('readme.md'), file('api/', '?'), file('scratch/', '?'), file('web', 'M'), file('api.md', '?')]) },
    });
    expect(listed.repositories[0]?.files.map((entry) => entry.path)).toEqual(['readme.md', 'scratch/', 'web', 'api.md']);
  });

  test('a folder whose name starts like a listed repository keeps its row', () => {
    const listed = derive({ states: { [ROOT]: read([file('api/', '?'), file('api-gateway/', '?'), file('apis/', '?')]) } });
    expect(listed.repositories[0]?.files.map((entry) => entry.path)).toEqual(['api-gateway/', 'apis/']);
  });

  test('a nested repository loses the row of a listed repository inside it, and then counts as without changes', () => {
    const listed = derive({ states: { [API]: read([file('vendor/sdk/', '?')]) } });
    expect(directoriesOf(listed.withoutChanges)).toEqual([API]);
    expect(directoriesOf(listed.withFiles)).toEqual([ROOT]);
  });
});

describe('the active repository', () => {
  test('is the repository the selection names', () => {
    expect(derive().active?.directory).toBe(ROOT);
    const nested = derive({ activeDirectory: API });
    expect(nested.active?.directory).toBe(API);
    expect(nested.repositories.filter((repository) => repository.isActive).map((repository) => repository.directory)).toEqual([API]);
  });

  test('is none when a root that is no repository has nothing selected', () => {
    expect(derive({ rootIsGitRepo: false, nestedRepos: [], activeDirectory: null }).active).toBeNull();
  });
});

describe('which repositories a refresh hint re-reads', () => {
  const directories = [ROOT, API, WEB, SDK];

  test('a hint for the root without paths re-reads every repository', () => {
    expect(repositoriesToReadForHint(ROOT, directories, { directory: ROOT })).toEqual(directories);
    expect(repositoriesToReadForHint(ROOT, [API, WEB], { directory: `${ROOT}/` })).toEqual([API, WEB]);
  });

  test('a hint with paths re-reads the repositories that own them and the listed repositories that contain those', () => {
    expect(repositoriesToReadForHint(ROOT, directories, { directory: ROOT, paths: ['api/src/a.ts'] })).toEqual([ROOT, API]);
    expect(repositoriesToReadForHint(ROOT, directories, { directory: ROOT, paths: ['api/vendor/sdk/x.ts'] })).toEqual([ROOT, API, SDK]);
    expect(repositoriesToReadForHint(ROOT, directories, { directory: ROOT, paths: ['notes.md'] })).toEqual([ROOT]);
    expect(repositoriesToReadForHint(ROOT, directories, { directory: ROOT, paths: ['web/index.html', 'notes.md'] })).toEqual([ROOT, WEB]);
    expect(repositoriesToReadForHint(ROOT, [API, WEB], { directory: ROOT, paths: ['api/src/a.ts'] })).toEqual([API]);
    expect(repositoriesToReadForHint(ROOT, [API, WEB], { directory: ROOT, paths: ['notes.md'] })).toEqual([]);
  });

  test('a hint for a nested repository re-reads it and the repositories inside it', () => {
    expect(repositoriesToReadForHint(ROOT, directories, { directory: WEB })).toEqual([WEB]);
    expect(repositoriesToReadForHint(ROOT, directories, { directory: API })).toEqual([API, SDK]);
    expect(repositoriesToReadForHint(ROOT, directories, { directory: `${API}/src` })).toEqual([API]);
  });

  test('a hint for a folder outside the root re-reads nothing', () => {
    expect(repositoriesToReadForHint(ROOT, directories, { directory: '/elsewhere' })).toEqual([]);
    expect(repositoriesToReadForHint(ROOT, directories, { directory: '/' })).toEqual([]);
    expect(repositoriesToReadForHint(ROOT, directories, { directory: '/workshop' })).toEqual([]);
  });
});

describe('which repositories get a full status', () => {
  test('the root, the active repository and a repository known to have changes; the rest read light', () => {
    const none = { root: ROOT, activeDirectory: ROOT, status: null };
    expect(wantsFullStatus(ROOT, none)).toBe(true);
    expect(wantsFullStatus(API, { ...none, activeDirectory: API })).toBe(true);
    expect(wantsFullStatus(API, { ...none, status: status([file('a.ts')]) })).toBe(true);
    expect(wantsFullStatus(API, { ...none, status: status() })).toBe(false);
    expect(wantsFullStatus(API, none)).toBe(false);
  });
});

describe('splitHintedReads', () => {
  const directories = ['/work', '/work/api', '/work/web', '/work/tools/cli'];
  const split = (hint: { directory: string; paths?: string[] }) => splitHintedReads({ root: '/work', activeDirectory: '/work/api', directories, hint });

  test('reads the root and the active repository at once and sweeps the rest', () => {
    expect(split({ directory: '/work' })).toEqual({ atOnce: ['/work', '/work/api'], sweep: ['/work/web', '/work/tools/cli'] });
  });

  test('reads the holder of the hinted folder at once', () => {
    expect(split({ directory: '/work/web/src' })).toEqual({ atOnce: ['/work/web'], sweep: [] });
    expect(split({ directory: '/work/tools' })).toEqual({ atOnce: ['/work'], sweep: ['/work/tools/cli'] });
  });

  test('reads everything a hint with paths names at once', () => {
    expect(split({ directory: '/work', paths: ['web/a.ts'] })).toEqual({ atOnce: ['/work', '/work/web'], sweep: [] });
  });
});

test('the pause after a sweep is four times its length, at most a minute, and at least 30 s for the badge', () => {
  const sweeps = [0, 700, 10_000, 24_000];

  expect(sweeps.map((sweep) => sweepPauseAfter(sweep, false))).toEqual([0, 2800, 40_000, 60_000]);
  expect(sweeps.map((sweep) => sweepPauseAfter(sweep, true))).toEqual([30_000, 30_000, 40_000, 60_000]);
});
