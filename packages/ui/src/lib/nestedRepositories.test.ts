import { describe, expect, test } from 'bun:test';

import { awaitsAutoNestedRepo, chooseAutoNestedRepo, discoversNestedRepos, findFileRepository, repositoryLabel } from './nestedRepositories';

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
  const folder = { root: '/work', rootIsGitRepo: false, nestedRepoSelection: null, staleCleared: null };
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/api'] })).toBe(true);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/.tools/kit', '/work/.cache/x'] })).toBe(false);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/api'], staleCleared: new Set(['/work/api']) })).toBe(false);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/api'], nestedRepoSelection: '/work/api' })).toBe(false);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: ['/work/api'], rootIsGitRepo: true })).toBe(false);
  expect(awaitsAutoNestedRepo({ ...folder, nestedRepos: undefined })).toBe(false);
});
