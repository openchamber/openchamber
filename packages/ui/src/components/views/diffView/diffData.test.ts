import { describe, expect, test } from 'bun:test';
import { findMatchesInFileDiff } from '@/lib/diff/diffFind';
import { resolveFindDiff } from '../diffFind/useDiffFind';

import { LARGE_DIFF_CHANGED_LINES } from './diffContextLines';
import {
    LARGE_PATCH_CHARS,
    comparisonResultDiffData,
    countPatchChangedLines,
    createComparisonDiffFromPatch,
    createComparisonDiffFromVersions,
    createTextDiffDataFromPatch,
    findDataToFileDiff,
    keepSameDiff,
    patchShowsLine,
    toAbsolutePath,
} from './diffData';

test('Open in Editor finds a file whose name starts or ends with a space under that exact name', () => {
    expect(['note ', ' lead'].map((name) => toAbsolutePath('/repo', name))).toEqual(['/repo/note ', '/repo/ lead']);
});

test('Find includes complete fetched context once per side and returns to patch scope without it', () => {
    const file = 'fixture.txt';
    const header = `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n`;
    const changed = '-old\n+new\n one\n two\n three\n';
    const compact = createTextDiffDataFromPatch(file, `${header}@@ -1,4 +1,4 @@\n${changed}`, 'patch');
    const complete = createTextDiffDataFromPatch(file, `${header}@@ -1,6 +1,6 @@\n${changed} four\n hidden target\n`, 'full');
    const matches = (data: typeof complete, layout: 'side-by-side' | 'inline') => {
        const diff = findDataToFileDiff(file, data);
        if (!diff) throw new Error('Expected searchable text diff');
        return findMatchesInFileDiff(diff, file, 'hidden target', { layout }).map(({ side, lineNumber }) => [side, lineNumber]);
    };

    expect(complete.fileDiff?.hunks[0]?.additionCount).toBe(4);
    expect(matches(compact, 'side-by-side')).toEqual([]);
    expect(matches(complete, 'side-by-side')).toEqual([['deletions', 6], ['additions', 6]]);
    expect(matches(complete, 'inline')).toEqual([['additions', 6]]);
    expect(matches(compact, 'side-by-side')).toEqual([]);
});

test('Find keeps full context with ignored whitespace and uses the actual offsets on each side', () => {
    const file = 'fixture.txt';
    const patch = [
        `diff --git a/${file} b/${file}`, `--- a/${file}`, `+++ b/${file}`,
        '@@ -1,8 +1,9 @@', '-old', '+new', '+extra', ' one',
        '- token', '+   token', ' two', ' three', ' four', ' five', ' remote target', '',
    ].join('\n');
    const data = createTextDiffDataFromPatch(file, patch, 'full');
    const diff = resolveFindDiff(findDataToFileDiff(file, data), true, true);
    if (!diff) throw new Error('Expected searchable text diff');
    const matches = (query: string, layout: 'side-by-side' | 'inline') =>
        findMatchesInFileDiff(diff, file, query, { layout }).map(({ side, lineNumber, spanStart }) => [side, lineNumber, spanStart]);
    expect(matches('remote target', 'side-by-side')).toEqual([['deletions', 8, 0], ['additions', 9, 0]]);
    expect(matches('remote target', 'inline')).toEqual([['additions', 9, 0]]);
    expect(matches('token', 'side-by-side')).toEqual([['deletions', 3, 1], ['additions', 4, 3]]);
    expect(matches('token', 'inline')).toEqual([['additions', 4, 3]]);
});

const patchOf = (lines: string[]) => [
    'diff --git a/src/a.ts b/src/a.ts',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    `@@ -1,${lines.length} +1,${lines.length} @@`,
    ...lines,
    '',
].join('\n');

describe('countPatchChangedLines', () => {
    test('counts added and removed lines but not the file headers', () => {
        expect(countPatchChangedLines(patchOf(['+added', '-removed', ' context', '--- removed dashes']))).toBe(3);
    });

    test('reads a patch that starts at its first hunk', () => {
        expect(countPatchChangedLines('@@ -1 +1 @@\n-a\n+b')).toBe(2);
    });

    test('a patch without hunks has no changed lines', () => {
        expect(countPatchChangedLines('diff --git a/x b/x\nBinary files differ\n')).toBe(0);
    });
});

describe('keepSameDiff', () => {
    const read = (lines: string[], contextMode: 'patch' | 'full' = 'patch') => createTextDiffDataFromPatch('src/a.ts', patchOf(lines), contextMode);

    test('a refresh that reads the shown patch again keeps the shown diff', () => {
        const shown = read(['-a', '+b']);
        expect(keepSameDiff(shown, read(['-a', '+b']))).toBe(shown);
    });

    test('a changed patch, context or submodule replaces it', () => {
        const shown = read(['-a', '+b']);
        const changed = read(['-a', '+c']);
        expect(keepSameDiff(shown, changed)).toBe(changed);
        const full = read(['-a', '+b'], 'full');
        expect(keepSameDiff(shown, full)).toBe(full);
        const moved = {
            ...read(['-a', '+b']),
            submodule: { headCommit: 'abc', indexCommit: 'abc', worktreeCommit: 'def', hasTrackedChanges: false, hasUntrackedFiles: false, hasConflict: false },
        };
        expect(keepSameDiff(shown, moved)).toBe(moved);
    });

    test('nothing shown yet takes the read', () => {
        const next = read(['-a', '+b']);
        expect(keepSameDiff(null, next)).toBe(next);
    });
});

describe('createComparisonDiffFromPatch', () => {
    test('parses a patch within the limits', () => {
        const result = createComparisonDiffFromPatch('src/a.ts', patchOf(['+one', '-two']), 'patch');
        expect(result.status).toBe('ready');
        expect(result.status === 'ready' && result.data.fileDiff).toBeTruthy();
    });

    test('holds a patch with more changed lines than the large-diff limit unparsed', () => {
        // Branch rows carry no line counts, so the entry cannot ask before the patch arrives.
        const lines = Array.from({ length: LARGE_DIFF_CHANGED_LINES + 1 }, (_, index) => `+line ${index}`);
        const result = createComparisonDiffFromPatch('src/a.ts', patchOf(lines), 'patch');
        expect(result).toMatchObject({ status: 'large', changedLines: LARGE_DIFF_CHANGED_LINES + 1 });
    });

    test('holds one very long changed line unparsed', () => {
        const result = createComparisonDiffFromPatch('dist/app.min.js', patchOf([`+${'x'.repeat(LARGE_PATCH_CHARS)}`]), 'patch');
        expect(result).toMatchObject({ status: 'large', changedLines: 1 });
    });

    test('parses a full-context read the user asked for', () => {
        const lines = Array.from({ length: LARGE_DIFF_CHANGED_LINES + 1 }, (_, index) => `+line ${index}`);
        expect(createComparisonDiffFromPatch('src/a.ts', patchOf(lines), 'full').status).toBe('ready');
    });

    test('a large patch parses when its diff is read', () => {
        const lines = Array.from({ length: LARGE_DIFF_CHANGED_LINES + 1 }, (_, index) => `+line ${index}`);
        const result = createComparisonDiffFromPatch('src/a.ts', patchOf(lines), 'patch');
        expect(comparisonResultDiffData('src/a.ts', result)?.fileDiff).toBeTruthy();
        expect(comparisonResultDiffData('src/a.ts', { status: 'loading' })).toBeNull();
    });
});

describe('expanded reads', () => {
    test('holds a full-context read too big to parse until the user asks', () => {
        const patch = patchOf([`+${'x'.repeat(10)}`, ` ${'y'.repeat(LARGE_PATCH_CHARS)}`]);
        const result = createComparisonDiffFromPatch('src/a.ts', patch, 'full');
        expect(result).toMatchObject({ status: 'large', contextMode: 'full', changedLines: 1 });
        expect(comparisonResultDiffData('src/a.ts', result)?.contextMode).toBe('full');
    });

    test('holds a full-file pair too big to parse until the user asks', () => {
        const big = 'x\n'.repeat(LARGE_PATCH_CHARS / 2);
        const result = createComparisonDiffFromVersions('src/a.ts', big, `${big}y\n`, 0);
        expect(result).toMatchObject({ status: 'large', contextMode: 'full' });
        expect(comparisonResultDiffData('src/a.ts', result)?.fileDiff).toBeTruthy();
        expect(createComparisonDiffFromVersions('src/a.ts', 'a\n', 'b\n', 0).status).toBe('ready');
    });
});

describe('patchShowsLine', () => {
    const patch = '@@ -10,5 +12,6 @@\n ctx\n@@ -40 +43 @@\n-a\n+b\n';

    test('reads each side from the hunk headers', () => {
        expect(patchShowsLine(patch, 12, 'additions')).toBe(true);
        expect(patchShowsLine(patch, 17, 'additions')).toBe(true);
        expect(patchShowsLine(patch, 18, 'additions')).toBe(false);
        expect(patchShowsLine(patch, 14, 'deletions')).toBe(true);
        expect(patchShowsLine(patch, 15, 'deletions')).toBe(false);
    });

    test('a header without a count covers one line', () => {
        expect(patchShowsLine(patch, 43, 'additions')).toBe(true);
        expect(patchShowsLine(patch, 44, 'additions')).toBe(false);
        expect(patchShowsLine(patch, 40, 'deletions')).toBe(true);
    });
});
