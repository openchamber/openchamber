import { describe, expect, test } from 'bun:test';

import { awaitsAutoNestedRepo, buildRepositoryTree, chooseAutoNestedRepo, computeRepositoryTreeGuides, discoversNestedRepos, findFileRepository, repositoryKindOf, repositoryLabel } from './nestedRepositories';
import type { GitDirectoriesEntry } from './gitDirectories';

describe('the repository a file belongs to', () => {
  test('the deepest repository holding the file wins', () => {
    const repositories = ['/proj', '/proj/vendor', '/proj/vendor/lib'];
    expect(findFileRepository('/proj/vendor/docs/a.md', repositories)).toBe('/proj/vendor');
    expect(findFileRepository('/proj/vendor/lib/a.md', repositories)).toBe('/proj/vendor/lib');
    expect(findFileRepository('/proj/a.md', repositories)).toBe('/proj');
  });

  test('a file in no known repository has none, whatever its name starts with', () => {
    expect(findFileRepository('/proj/vendor-old/a.md', ['/proj/vendor'])).toBeNull();
    expect(findFileRepository('/proj/a.md', [])).toBeNull();
  });
});

describe('repository label', () => {
  test('names a repository by its path below the root, the root by its folder name', () => {
    expect(repositoryLabel('/work/team/app', '/work')).toBe('team/app');
    expect(repositoryLabel('/work', '/work')).toBe('work');
    expect(repositoryLabel('/elsewhere/app', '/work')).toBe('/elsewhere/app');
  });
});

describe('automatic nested repository pick', () => {
  test('a repository hidden inside a dot-directory is never picked on its own (#5357)', () => {
    // The reported case: a home directory opened as a project, where the tool
    // install is the only repository discovery finds.
    expect(chooseAutoNestedRepo('/home/me', ['/home/me/.oh-my-zsh'])).toBeNull();
    expect(chooseAutoNestedRepo('/home/me', ['/home/me/.cache/vendor/lib'])).toBeNull();
    expect(chooseAutoNestedRepo('/proj', ['/proj/.local/tool'])).toBeNull();
  });

  test('the first visible repository is picked, and hidden ones stay reachable', () => {
    expect(chooseAutoNestedRepo('/home/me', [
      '/home/me/.oh-my-zsh',
      '/home/me/.config/nvim',
      '/home/me/work/app',
      '/home/me/work/site',
    ])).toBe('/home/me/work/app');
  });

  test('a visible repository directly in the root is picked as before', () => {
    expect(chooseAutoNestedRepo('/proj', ['/proj/app'])).toBe('/proj/app');
    expect(chooseAutoNestedRepo('/home/me', ['/home/me/dotfiles-visible'])).toBe('/home/me/dotfiles-visible');
  });

  test('nothing discovered means nothing picked', () => {
    expect(chooseAutoNestedRepo('/proj', [])).toBeNull();
    expect(chooseAutoNestedRepo('/proj', null)).toBeNull();
    expect(chooseAutoNestedRepo('/proj', undefined)).toBeNull();
  });

  test('windows separators and a trailing separator on the root resolve the same way', () => {
    expect(chooseAutoNestedRepo('C:\\Users\\me\\', ['C:\\Users\\me\\.oh-my-zsh'])).toBeNull();
    expect(chooseAutoNestedRepo('C:\\Users\\me\\', ['C:\\Users\\me\\work\\app'])).toBe('C:\\Users\\me\\work\\app');
  });
});

describe('nested repository discovery', () => {
  test('the home directory is never searched', () => {
    expect(discoversNestedRepos('/home/me', '/home/me')).toBe(false);
    expect(discoversNestedRepos('/home/me/', '/home/me')).toBe(false);
  });

  test('any other folder is, including one inside home', () => {
    expect(discoversNestedRepos('/home/me/work', '/home/me')).toBe(true);
    expect(discoversNestedRepos('/proj', '')).toBe(true);
  });
});

test('an automatic pick is awaited only while a visible repository can still be picked', () => {
  const folder = { root: '/work', rootIsGitRepo: false, nestedRepoSelection: null, excluded: null };
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/api'] })).toBe(true);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/.tools/kit', '/work/.cache/x'] })).toBe(false);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/api'], excluded: new Set(['/work/api']) })).toBe(false);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/api'], nestedRepoSelection: '/work/api' })).toBe(false);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/api'], rootIsGitRepo: true })).toBe(false);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: undefined })).toBe(false);
});

describe('repository tree', () => {
  const entry = (path: string, kind: GitDirectoriesEntry['kind'], lastActivity: number | null = null): [string, GitDirectoriesEntry] => [path, { path, kind, lastActivity }];

  test('nests repositories under the repository that holds them and names the root first', () => {
    const entries = new Map([
      entry('/work', 'repository', 10),
      entry('/work/apps/web', 'nested', 50),
      entry('/work/apps/api', 'nested', 40),
      entry('/work/apps/web/libs/ui', 'submodule', 30),
      entry('/work/docs', 'repository', 20),
    ]);

    expect(buildRepositoryTree(['/work', '/work/apps/web', '/work/apps/api', '/work/apps/web/libs/ui', '/work/docs'], '/work', entries)).toEqual([
      { path: '/work', label: 'work', kind: 'root', depth: 0, lastActivity: 10 },
      { path: '/work/apps/web', label: 'apps/web', kind: 'nested', depth: 1, lastActivity: 50 },
      { path: '/work/apps/web/libs/ui', label: 'apps/web/libs/ui', kind: 'submodule', depth: 2, lastActivity: 30 },
      { path: '/work/apps/api', label: 'apps/api', kind: 'nested', depth: 1, lastActivity: 40 },
      { path: '/work/docs', label: 'docs', kind: 'repository', depth: 1, lastActivity: 20 },
    ]);
  });

  test('orders siblings by most recent activity, then by name, and keeps every repository once', () => {
    const entries = new Map([
      entry('/work/old', 'nested', 10),
      entry('/work/new', 'nested', 30),
      entry('/work/middle', 'nested', 20),
      entry('/work/untimed-b', 'nested', null),
      entry('/work/untimed-a', 'nested', null),
    ]);
    const rows = buildRepositoryTree(['/work/old', '/work/new', '/work/middle', '/work/untimed-b', '/work/untimed-a', '/work/new'], null, entries);

    expect(rows.map((row) => row.path)).toEqual(['/work/new', '/work/middle', '/work/old', '/work/untimed-a', '/work/untimed-b']);
    expect(rows.every((row) => row.depth === 0)).toBe(true);
  });

  test('names a repository its root when the root itself is not listed', () => {
    const rows = buildRepositoryTree(['/other/api'], '/work', new Map());
    expect(rows).toEqual([{ path: '/other/api', label: '/other/api', kind: 'repository', depth: 0, lastActivity: null }]);
  });

  test('a submodule root is named first but the root takes the root kind', () => {
    const entries = new Map([entry('/repo/sub', 'submodule', 5)]);
    expect(repositoryKindOf('/repo', '/repo', entries)).toBe('root');
    expect(repositoryKindOf('/repo/sub', '/repo', entries)).toBe('submodule');
    expect(buildRepositoryTree(['/repo', '/repo/sub'], '/repo', entries).map((row) => [row.path, row.kind, row.depth])).toEqual([
      ['/repo', 'root', 0],
      ['/repo/sub', 'submodule', 1],
    ]);
  });

  test('draws one guide per ancestor level and closes a branch at its last child', () => {
    const draw = (depths: readonly number[]) => computeRepositoryTreeGuides(depths).map((guides) => (
      (guides ?? []).map(({ level, end }) => `${level}${end ? '└' : '│'}`).join(' ')
    ));
    expect(draw([0, 1, 2, 1])).toEqual(['', '1│', '1│ 2└', '1└']);
    expect(draw([0, 1, 2, 3])).toEqual(['', '1└', '2└', '3└']);
    expect(draw([0, 1, 1, 2])).toEqual(['', '1│', '1└', '2└']);
  });
});
