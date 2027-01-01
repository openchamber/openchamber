import { describe, expect, test } from 'bun:test';

import { buildCommandPaletteFileSearchKey, scoreCommandPaletteFiles } from './commandPaletteFilesState';

describe('commandPaletteFilesState', () => {
  test('does not build a file search key without a root or query', () => {
    expect(buildCommandPaletteFileSearchKey(null, 'alpha')).toBe('');
    expect(buildCommandPaletteFileSearchKey('/project', '')).toBe('');
  });

  test('hides stale file results until the debounced search key catches up', () => {
    const fileResults = [{ name: 'alpha.ts', path: '/project/alpha.ts', relativePath: 'alpha.ts' }];
    const freshKey = buildCommandPaletteFileSearchKey('/project', 'alpha');
    const staleKey = buildCommandPaletteFileSearchKey('/project', 'alp');

    expect(scoreCommandPaletteFiles(fileResults, 'alpha', freshKey, staleKey)).toEqual([]);
    expect(scoreCommandPaletteFiles(fileResults, 'alpha', freshKey, freshKey)).toHaveLength(1);
  });

  test('matches directory segments of the relative path, not just the basename', () => {
    const fileResults = [
      { name: 'index.md', path: '/kb/solo-is-a-team-size/index.md', relativePath: 'solo-is-a-team-size/index.md' },
      { name: 'index.md', path: '/kb/software-developer/index.md', relativePath: 'software-developer/index.md' },
    ];
    const key = buildCommandPaletteFileSearchKey('/kb', 'solo-is-a');

    const scored = scoreCommandPaletteFiles(fileResults, 'solo-is-a', key, key);
    expect(scored).toHaveLength(1);
    expect(scored[0].item.relativePath).toBe('solo-is-a-team-size/index.md');
  });

  test('ranks prefix path matches above later substring matches', () => {
    const fileResults = [
      { name: 'index.md', path: '/kb/notes/solo/index.md', relativePath: 'notes/solo/index.md' },
      { name: 'index.md', path: '/kb/solo-is-a-team-size/index.md', relativePath: 'solo-is-a-team-size/index.md' },
    ];
    const key = buildCommandPaletteFileSearchKey('/kb', 'solo');

    const scored = scoreCommandPaletteFiles(fileResults, 'solo', key, key);
    expect(scored[0].item.relativePath).toBe('solo-is-a-team-size/index.md');
  });
});

import {
  buildCommandPaletteFilesystemSearchKey,
  commandPaletteFilesystemHits,
  parseCommandPaletteFilesystemQuery,
  scoreCommandPaletteFilesystemFiles,
} from './commandPaletteFilesState';

describe('commandPaletteFilesystemFiles', () => {
  test('parses path-shaped queries against the working directory and home', () => {
    expect(parseCommandPaletteFilesystemQuery('./sr', '/home/me', '/repo')).toEqual({
      directory: '/repo', prefix: 'sr', mode: 'relative', displayDirectory: './',
    });
    expect(parseCommandPaletteFilesystemQuery('../shared/do', '/home/me', '/repo/sub')).toEqual({
      directory: '/repo/shared', prefix: 'do', mode: 'relative', displayDirectory: '../shared/',
    });
    expect(parseCommandPaletteFilesystemQuery('~/notes', '/home/me', '/repo')).toEqual({
      directory: '/home/me', prefix: 'notes', mode: 'home', displayDirectory: '~/',
    });
    expect(parseCommandPaletteFilesystemQuery('src/app', '/home/me', '/repo')).toBeNull();
    expect(parseCommandPaletteFilesystemQuery('./src', '/home/me', null)).toBeNull();
  });

  test('the search key changes with the typed directory and hidden settings', () => {
    const base = buildCommandPaletteFilesystemSearchKey('./', '/home/me', '/repo', { includeHidden: false, respectGitignore: true });
    expect(buildCommandPaletteFilesystemSearchKey('./src', '/home/me', '/repo', { includeHidden: false, respectGitignore: true })).not.toBe(base);
    expect(buildCommandPaletteFilesystemSearchKey('./', '/home/me', '/repo', { includeHidden: true, respectGitignore: true })).not.toBe(base);
    expect(buildCommandPaletteFilesystemSearchKey('src', '/home/me', '/repo', { includeHidden: false, respectGitignore: true })).toBeNull();
  });

  test('lists directories before files and narrows by current-level name, not directory', () => {
    const target = parseCommandPaletteFilesystemQuery('./', '/home/me', '/repo')!;
    const hits = commandPaletteFilesystemHits([
      { name: 'src', path: '/repo/src', isDirectory: true },
      { name: 'readme.md', path: '/repo/readme.md', isDirectory: false },
      { name: 'retry.ts', path: '/repo/retry.ts', isDirectory: false },
    ], target, false);
    expect(hits.map((hit) => `${hit.kind}:${hit.relativePath}`)).toEqual([
      'directory:./src/',
      'file:./readme.md',
      'file:./retry.ts',
    ]);
    expect(scoreCommandPaletteFilesystemFiles(hits, 'rt').map((ranked) => ranked.item.name)).toEqual(['retry.ts']);
    expect(scoreCommandPaletteFilesystemFiles(hits, 'rdm').map((ranked) => ranked.item.name)).toEqual(['readme.md']);
  });
});
