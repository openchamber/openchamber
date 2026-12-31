import { describe, expect, test as it } from 'bun:test';
import { buildWalkthroughView, groupHunksByFile, mergeRunPatch, summarizeHunkFiles, walkthroughFileIdentity, walkthroughLegacyPaths } from './model';
import type { WalkthroughHunk, WalkthroughResult } from './types';
import { resolveCitation } from './story';

const hunk = (id: string, path: string, overrides: Partial<WalkthroughHunk> = {}): WalkthroughHunk => ({
  id,
  path,
  oldPath: null,
  status: 'modified',
  scope: 'working',
  header: '@@ -1,2 +1,3 @@',
  newStart: 1,
  added: 1,
  deleted: 0,
  patch: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,2 +1,3 @@\n+line\n`,
  ...overrides,
});

const result = (overrides: Partial<WalkthroughResult> = {}): WalkthroughResult => ({
  source: { kind: 'working-tree', scope: 'all' },
  walkthrough: {
    title: 'Change',
    focus: 'why',
    chapters: [
      {
        id: 'chapter-1',
        title: 'Data',
        icon: 'doc',
        blurb: '',
        stops: [
          { id: 'stop-1-1', title: 'First', hunkIds: ['a', 'b'], importance: 'critical', prose: 'p1' },
          { id: 'stop-1-2', title: 'Second', hunkIds: ['c'], importance: 'normal', prose: 'p2' },
        ],
      },
    ],
  },
  hunks: [hunk('a', 'src/a.ts'), hunk('b', 'src/a.ts'), hunk('c', 'src/b.ts')],
  hunkCount: 3,
  ...overrides,
});

describe('buildWalkthroughView', () => {
  it('resolves stops and numbers them globally', () => {
    const view = buildWalkthroughView(result())!;

    expect(view.stops).toHaveLength(2);
    expect(view.stops.map((stop) => stop.position)).toEqual([1, 2]);
    expect(view.stops[0].hunks.map((h) => h.id)).toEqual(['a', 'b']);
    expect(view.isStale).toBe(false);
    expect(view.uncoveredHunks).toEqual([]);
  });

  it('marks only the stops whose code changed', () => {
    const view = buildWalkthroughView(result({
      hunks: [hunk('a', 'src/a.ts'), hunk('c', 'src/b.ts')],
    }))!;

    expect(view.stops[0].isStale).toBe(true);
    expect(view.stops[0].missingHunkIds).toEqual(['b']);
    expect(view.stops[0].hunks.map((h) => h.id)).toEqual(['a']);
    expect(view.stops[1].isStale).toBe(false);
    expect(view.staleStopCount).toBe(1);
    expect(view.isStale).toBe(true);
  });

  it('surfaces hunks no stop covers instead of dropping them', () => {
    const view = buildWalkthroughView(result({
      hunks: [hunk('a', 'src/a.ts'), hunk('b', 'src/a.ts'), hunk('c', 'src/b.ts'), hunk('d', 'src/c.ts')],
    }))!;

    expect(view.uncoveredHunks.map((h) => h.id)).toEqual(['d']);
  });

  it('returns null without a walkthrough', () => {
    expect(buildWalkthroughView(null)).toBeNull();
    expect(buildWalkthroughView(result({ walkthrough: null }))).toBeNull();
  });
});

// Earlier versions named a file git quotes by git's text, which is now its key.
describe('a routine note saved under git\'s text for a file', () => {
  it('follows the file to its real name unless another file shows that text', () => {
    const view = buildWalkthroughView(result({
      source: { kind: 'commit', hash: 'a'.repeat(40) },
      walkthrough: { title: 'Change', focus: 'why', chapters: [], routine: [{ path: String.raw`caf\303\251.ts`, note: 'one' }, { path: String.raw`bad\200.ts`, note: 'two' }] },
      hunks: [
        hunk('a', 'café.ts', { fileKey: String.raw`caf\303\251.ts`, legacyPath: String.raw`caf\303\251.ts` }),
        hunk('b', String.raw`"bad\200.ts"`, { fileKey: String.raw`bad\200.ts` }),
        hunk('c', String.raw`bad\200.ts`, { fileKey: String.raw`bad\\200.ts` }),
      ],
    }));

    expect(view?.routineNotes).toEqual(new Map([['café.ts', 'one']]));
    expect(view?.walkthrough.routine?.[0].path).toBe(String.raw`caf\303\251.ts`);
  });

  it('keeps the literal and decoded spellings separate and does not guess after refresh', () => {
    const label = String.raw`caf\303\251.ts`;
    const decoded = hunk('decoded', 'café.ts', { fileKey: label, legacyPath: label });
    const literal = hunk('literal', label, { fileKey: String.raw`caf\\303\\251.ts` });
    const walkthrough = { title: 'Change', focus: 'why', chapters: [], routine: [{ path: label, note: 'old note' }] };
    expect(walkthroughLegacyPaths([decoded, literal]).has(label)).toBe(false);
    expect([decoded, literal].map(walkthroughFileIdentity)).toEqual(['café.ts', label]);
    for (const hunks of [[decoded, literal], [decoded], [literal]]) {
      const view = buildWalkthroughView(result({ walkthrough, hunks }));
      expect(view?.routineNotes?.size).toBe(0);
      expect(view?.walkthrough.routine).toEqual(walkthrough.routine);
    }
  });
});

describe('groupHunksByFile', () => {
  it('keeps citations in diff order when the review starts with the later edit', () => {
    const item = result({ hunks: [hunk('a', 'color.ts'), hunk('b', 'color.ts', { newStart: 100 })] });
    item.walkthrough!.chapters[0].stops[0].hunkIds = ['b', 'a'];
    const view = buildWalkthroughView(item)!;
    expect(resolveCitation(['h2', 'h1'], { h1: 'a', h2: 'b' }, view.hunksById)?.map(h => h.newStart)).toEqual([1, 100]);
  });
  it('keeps staged and working versions of the same line in separate runs', () => {
    const runs = groupHunksByFile([hunk('a', 'color.ts', { scope: 'staged' }), hunk('b', 'color.ts', { scope: 'working' })]);
    expect(runs.map(run => run.hunks.map(entry => entry.id))).toEqual([['a'], ['b']]);
  });
  it('coalesces consecutive hunks from the same file only', () => {
    const runs = groupHunksByFile([
      hunk('a', 'src/a.ts'),
      hunk('b', 'src/a.ts'),
      hunk('c', 'src/b.ts'),
      hunk('d', 'src/a.ts'),
    ]);

    expect(runs.map((run) => [run.path, run.hunks.length])).toEqual([
      ['src/a.ts', 2],
      ['src/b.ts', 1],
      ['src/a.ts', 1],
    ]);
  });
});

// A name that is not UTF-8 shows in git's quotes, as a file literally named with them does.
describe('two files shown under one name', () => {
  it('stay two files', () => {
    const shown = String.raw`"bad\200.ts"`;
    const literal = { fileKey: String.raw`\"bad\\200.ts\"` };
    const hunks = [hunk('a', shown, literal), hunk('b', shown, literal), hunk('c', shown, { fileKey: String.raw`bad\200.ts` })];

    expect(groupHunksByFile(hunks).map((run) => [run.path, run.hunks.map((entry) => entry.id)])).toEqual([[shown, ['a', 'b']], [shown, ['c']]]);
    expect(groupHunksByFile(hunks).map((run) => run.identity)).toEqual([shown, `raw\0${String.raw`bad\200.ts`}`]);
    expect(summarizeHunkFiles(hunks)).toEqual([{ path: shown, added: 2, deleted: 0 }, { path: shown, added: 1, deleted: 0 }]);
  });
});

describe('mergeRunPatch', () => {
  it('keeps a single patch untouched', () => {
    const single = hunk('a', 'src/a.ts');
    expect(mergeRunPatch([single])).toBe(single.patch);
  });

  it('joins hunks under one file header', () => {
    const first = hunk('a', 'src/a.ts');
    const second = hunk('b', 'src/a.ts', {
      patch: 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -10,2 +11,3 @@\n+second\n',
    });

    const merged = mergeRunPatch([first, second]);

    expect(merged.match(/^diff --git/gm)).toHaveLength(1);
    expect(merged.match(/^@@/gm)).toHaveLength(2);
    expect(merged).toContain('+line');
    expect(merged).toContain('+second');
  });

  it('returns nothing for an empty run', () => {
    expect(mergeRunPatch([])).toBe('');
  });
});

describe('summarizeHunkFiles', () => {
  it('totals per file in first-appearance order', () => {
    const files = summarizeHunkFiles([
      hunk('a', 'src/b.ts', { added: 2, deleted: 1 }),
      hunk('b', 'src/a.ts', { added: 1, deleted: 0 }),
      hunk('c', 'src/b.ts', { added: 3, deleted: 4 }),
    ]);

    expect(files).toEqual([
      { path: 'src/b.ts', added: 5, deleted: 5 },
      { path: 'src/a.ts', added: 1, deleted: 0 },
    ]);
  });
});
