import { describe, expect, test } from 'bun:test';

import { parseWorkingEntryKey, pathsOf, sameWorkingEntry, sectionEntryKey, withPaths, withoutPaths, workingEntryKey, workingSectionId, type RepositoryPaths, type WorkingEntry } from './workingEntry';

const API = '/work/api';
const WEB = '/work/web';

describe('the identity of a changed file entry', () => {
  test('the same path in two repositories, or in both sections of one, is a different entry each time', () => {
    const entries: WorkingEntry[] = [
      { repository: API, section: 'staged', path: 'src/index.ts' },
      { repository: API, section: 'unstaged', path: 'src/index.ts' },
      { repository: WEB, section: 'staged', path: 'src/index.ts' },
      { repository: WEB, section: 'unstaged', path: 'src/index.ts' },
    ];
    expect(new Set(entries.map(workingEntryKey)).size).toBe(4);

    const expanded = new Set([workingEntryKey(entries[0])]);
    expect(entries.map((entry) => expanded.has(workingEntryKey(entry)))).toEqual([true, false, false, false]);
    expect(entries.map((entry) => sameWorkingEntry(entry, { ...entries[2] }))).toEqual([false, false, true, false]);
  });

  test('a key reads back as the entry it was built from, whatever the path and the folder hold', () => {
    const entries: WorkingEntry[] = [
      { repository: API, section: 'unstaged', path: 'notes: draft.md' },
      { repository: API, section: 'staged', path: 'staged:7:/work/api:nested.ts' },
      { repository: API, section: 'unstaged', path: 'two\nlines.txt' },
      { repository: '/work/odd:name\nhere', section: 'staged', path: 'a:b' },
      { repository: 'C:/work/api', section: 'unstaged', path: 'src/a.ts' },
      { repository: API, section: 'unstaged', path: 'tools/cli/' },
      { repository: '', section: 'staged', path: '' },
    ];
    for (const entry of entries) expect(parseWorkingEntryKey(workingEntryKey(entry))).toEqual(entry);
  });

  test('a key is its section id followed by the path, so a longer path under a row keeps the row as its start', () => {
    const row: WorkingEntry = { repository: API, section: 'unstaged', path: 'tools/cli/' };
    const inside = `${workingEntryKey(row)}src/main.ts`;
    expect(workingEntryKey(row)).toBe(sectionEntryKey(workingSectionId(API, 'unstaged'), 'tools/cli/'));
    expect(parseWorkingEntryKey(inside)).toEqual({ ...row, path: 'tools/cli/src/main.ts' });
  });

  test('text that is no entry key reads as none', () => {
    for (const text of ['', 'src/index.ts', 'working:docs/c.md', 'staged:src/a.ts', 'staged:99:/work:a.ts', 'unstaged:x:/work:a.ts']) {
      expect(parseWorkingEntryKey(text)).toBeNull();
    }
  });
});

describe('paths marked as moving or reverting', () => {
  test('marking a path in one repository leaves the same path in another alone', () => {
    let marked: RepositoryPaths = new Map();
    marked = withPaths(marked, API, ['src/index.ts', 'readme.md']);
    expect([...pathsOf(marked, API)]).toEqual(['src/index.ts', 'readme.md']);
    expect(pathsOf(marked, WEB).has('src/index.ts')).toBe(false);

    marked = withPaths(marked, WEB, ['src/index.ts']);
    marked = withoutPaths(marked, API, ['src/index.ts']);
    expect([...pathsOf(marked, API)]).toEqual(['readme.md']);
    expect([...pathsOf(marked, WEB)]).toEqual(['src/index.ts']);

    marked = withoutPaths(marked, API, ['readme.md']);
    expect(marked.has(API)).toBe(false);
    expect([...pathsOf(marked, WEB)]).toEqual(['src/index.ts']);
  });
});
