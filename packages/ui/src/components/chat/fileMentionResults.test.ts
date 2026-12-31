import { describe, expect, test } from 'bun:test';

import {
  filesystemMentionSearchKey,
  mentionEntriesForDirectory,
  parseFilesystemMentionQuery,
  rankFilesystemMentionResults,
  withFilesystemMentionTarget,
} from './fileMentionFilesystem';
import {
  filterStaleRecentFiles,
  mentionListState,
  mentionSearchKey,
  mentionServerQuery,
  rankFileMentionResults,
  tokenizeMentionQuery,
} from './fileMentionResults';

const hit = (relativePath: string) => {
  const name = relativePath.split('/').filter(Boolean).pop() ?? relativePath;
  return {
    name,
    path: `/root/${relativePath}`,
    relativePath,
    extension: name.includes('.') ? name.split('.').pop()?.toLowerCase() : undefined,
  };
};

describe('tokenizeMentionQuery', () => {
  test('normalizes leading ./ and slashes and splits on whitespace', () => {
    expect(tokenizeMentionQuery('./Solo Team')).toEqual(['solo', 'team']);
    expect(tokenizeMentionQuery('  ')).toEqual([]);
  });
});

describe('mentionServerQuery', () => {
  test('uses the longest token for the server search', () => {
    expect(mentionServerQuery('team solo-is-a')).toBe('solo-is-a');
    expect(mentionServerQuery('')).toBe('');
  });
});

describe('rankFileMentionResults', () => {
  test('ranks files and directories together by match quality, not by category', () => {
    const files = [hit('solo-is-a-team-size/index.md'), hit('software-developer/index.md')];
    const directories = [hit('machine-learning/tensorflow/'), hit('solo-is-a-team-size/')];

    const ranked = rankFileMentionResults(files, directories, 'solo');
    const paths = ranked.map((entry) => entry.relativePath);

    expect(paths.slice(0, 2)).toEqual(['solo-is-a-team-size/', 'solo-is-a-team-size/index.md']);
    expect(paths).not.toContain('machine-learning/tensorflow/');
  });

  test('multi-token queries match tokens in any order across the path', () => {
    const files = [hit('solo-is-a-team-size/index.md'), hit('software-developer/index.md')];

    const ranked = rankFileMentionResults(files, [], 'team solo');
    expect(ranked.map((entry) => entry.relativePath)).toEqual(['solo-is-a-team-size/index.md']);
  });

  test('tags each result with its kind', () => {
    const ranked = rankFileMentionResults([hit('a/readme.md')], [hit('a/')], 'a');
    expect(ranked.find((entry) => entry.relativePath === 'a/')?.kind).toBe('directory');
    expect(ranked.find((entry) => entry.relativePath === 'a/readme.md')?.kind).toBe('file');
  });
});

describe('filterStaleRecentFiles', () => {
  test('returns all files when stale set is empty', () => {
    const items = [hit('file1.ts'), hit('file2.ts')];
    expect(filterStaleRecentFiles(items, new Set())).toEqual(items);
  });

  test('filters out paths present in the stale set', () => {
    const file1 = hit('file1.ts');
    const file2 = hit('file2.ts');
    const stale = new Set([file1.path]);
    expect(filterStaleRecentFiles([file1, file2], stale)).toEqual([file2]);
  });
});

describe('mentionSearchKey', () => {
  const options = { includeHidden: false, respectGitignore: true };

  test('needs no search without a directory, a query, or for a session title', () => {
    expect(mentionSearchKey('', 'src', options)).toBeNull();
    expect(mentionSearchKey('/repo', '  ', options)).toBeNull();
    expect(mentionSearchKey('/repo', 'fix login', options)).toBeNull();
  });

  test('queries the server sends alike share a key; anything that changes the answer does not', () => {
    const key = mentionSearchKey('/repo', 'Src', options);
    expect(mentionSearchKey('/repo', './src', options)).toBe(key);
    expect(mentionSearchKey('/repo', 'srcs', options)).not.toBe(key);
    expect(mentionSearchKey('/other', 'src', options)).not.toBe(key);
    expect(mentionSearchKey('/repo', 'src', { ...options, includeHidden: true })).not.toBe(key);
    expect(mentionSearchKey('/repo', 'src', { ...options, respectGitignore: false })).not.toBe(key);
  });
});

describe('mentionListState', () => {
  test('rows stay while the next query searches', () => {
    expect(mentionListState(3, true)).toBe('rows');
    expect(mentionListState(3, false)).toBe('rows');
  });

  test('with nothing to show, loads until the search settles, then says nothing matched', () => {
    expect(mentionListState(0, true)).toBe('loading');
    expect(mentionListState(0, false)).toBe('empty');
  });
});

describe('parseFilesystemMentionQuery', () => {
  test('splits a home-relative path into its directory and prefix', () => {
    expect(parseFilesystemMentionQuery('~/work/pro', '/home/me')).toEqual({
      directory: '/home/me/work',
      prefix: 'pro',
      mode: 'home',
      displayDirectory: '~/work/',
    });
    expect(parseFilesystemMentionQuery('~', '/home/me')).toEqual({
      directory: '/home/me',
      prefix: '',
      mode: 'home',
      displayDirectory: '~/',
    });
  });

  test('splits absolute paths, including root and Windows drives', () => {
    expect(parseFilesystemMentionQuery('/etc/ho', '/home/me')).toEqual({
      directory: '/etc',
      prefix: 'ho',
      mode: 'absolute',
      displayDirectory: '/etc/',
    });
    expect(parseFilesystemMentionQuery('/', '/home/me')).toEqual({
      directory: '/', prefix: '', mode: 'absolute', displayDirectory: '/',
    });
    expect(parseFilesystemMentionQuery('D:\\apps\\ed', '/home/me')).toEqual({
      directory: 'D:/apps', prefix: 'ed', mode: 'absolute', displayDirectory: 'D:/apps/',
    });
  });

  test('resolves ./ and ../ against the working directory and keeps the typed form', () => {
    expect(parseFilesystemMentionQuery('./src/app', '/home/me', '/repo')).toEqual({
      directory: '/repo/src', prefix: 'app', mode: 'relative', displayDirectory: './src/',
    });
    expect(parseFilesystemMentionQuery('./src/', '/home/me', '/repo')).toEqual({
      directory: '/repo/src', prefix: '', mode: 'relative', displayDirectory: './src/',
    });
    expect(parseFilesystemMentionQuery('./', '/home/me', '/repo')).toEqual({
      directory: '/repo', prefix: '', mode: 'relative', displayDirectory: './',
    });
    expect(parseFilesystemMentionQuery('.', '/home/me', '/repo')).toEqual({
      directory: '/repo', prefix: '', mode: 'relative', displayDirectory: './',
    });
    expect(parseFilesystemMentionQuery('..', '/home/me', '/repo/sub')).toEqual({
      directory: '/repo', prefix: '', mode: 'relative', displayDirectory: '../',
    });
    expect(parseFilesystemMentionQuery('../shared/do', '/home/me', '/repo/sub')).toEqual({
      directory: '/repo/shared', prefix: 'do', mode: 'relative', displayDirectory: '../shared/',
    });
    expect(parseFilesystemMentionQuery('./src', '/home/me', '')).toBeNull();
  });

  test('leaves project-relative queries, spaced queries and missing home alone', () => {
    expect(parseFilesystemMentionQuery('src/ap', '/home/me')).toBeNull();
    expect(parseFilesystemMentionQuery('~/my file', '/home/me')).toBeNull();
    expect(parseFilesystemMentionQuery('~/work', '')).toBeNull();
  });
});

describe('filesystem mention rows', () => {
  const target = parseFilesystemMentionQuery('~/', '/home/me');

  test('keeps directories distinct, labels them under the typed directory and hides dot entries', () => {
    const entries = [
      { name: 'notes.md', path: '/home/me/notes.md', isDirectory: false },
      { name: 'docs', path: '/home/me/docs', isDirectory: true },
      { name: '.ssh', path: '/home/me/.ssh', isDirectory: true },
    ];
    const hidden = mentionEntriesForDirectory(entries, target!, false);
    expect(hidden.directories.map((hit) => hit.relativePath)).toEqual(['~/docs/']);
    expect(hidden.files.map((hit) => hit.relativePath)).toEqual(['~/notes.md']);

    const shown = mentionEntriesForDirectory(entries, target!, true);
    expect(shown.directories.map((hit) => hit.name).sort()).toEqual(['.ssh', 'docs']);
  });

  test('ranks directories and files by the typed prefix', () => {
    const { files, directories } = mentionEntriesForDirectory([
      { name: 'notes.md', path: '/home/me/notes.md', isDirectory: false },
      { name: 'other.ts', path: '/home/me/other.ts', isDirectory: false },
      { name: 'work', path: '/home/me/work', isDirectory: true },
    ], target!, false);
    expect(rankFilesystemMentionResults(files, directories, 'wo').map((hit) => hit.relativePath)).toEqual(['~/work/']);
    expect(rankFilesystemMentionResults(files, directories, 'n').map((hit) => hit.relativePath)).toEqual(['~/notes.md']);
  });

  test('a picked home entry keeps the tilde form and adds a slash to directories', () => {
    expect(withFilesystemMentionTarget(
      { name: 'work', path: '/home/me/work', relativePath: '~/work/' },
      parseFilesystemMentionQuery('~/w', '/home/me')!,
      '/home/me',
    ).relativePath).toBe('~/work/');
    expect(withFilesystemMentionTarget(
      { name: 'notes.md', path: '/home/me/notes.md', relativePath: '~/notes.md' },
      parseFilesystemMentionQuery('~/n', '/home/me')!,
      '/home/me',
    ).relativePath).toBe('~/notes.md');
    expect(withFilesystemMentionTarget(
      { name: 'notes.md', path: '/etc/notes.md', relativePath: '/etc/notes.md' },
      parseFilesystemMentionQuery('/etc/n', '/home/me')!,
      '/home/me',
    ).relativePath).toBe('/etc/notes.md');
  });

  test('a picked relative entry keeps the ./ or ../ form', () => {
    const target = parseFilesystemMentionQuery('../shared/do', '/home/me', '/repo/sub')!;
    expect(withFilesystemMentionTarget(
      { name: 'docs', path: '/repo/shared/docs', relativePath: '../shared/docs/' },
      target,
      '/home/me',
    ).relativePath).toBe('../shared/docs/');
    expect(withFilesystemMentionTarget(
      { name: 'docs', path: '/repo/shared/docs', relativePath: '../shared/docs/' },
      target,
      '/home/me',
    ).path).toBe('/repo/shared/docs');
  });

  test('the search key changes with the prefix and hidden toggle', () => {
    expect(filesystemMentionSearchKey('~/wo', '/home/me', { includeHidden: false }))
      .not.toBe(filesystemMentionSearchKey('~/work', '/home/me', { includeHidden: false }));
    expect(filesystemMentionSearchKey('~/wo', '/home/me', { includeHidden: false }))
      .not.toBe(filesystemMentionSearchKey('~/wo', '/home/me', { includeHidden: true }));
  });
});
