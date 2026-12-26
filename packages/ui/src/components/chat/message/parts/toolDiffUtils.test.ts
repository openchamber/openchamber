import { describe, expect, test } from 'bun:test';

import {
    extractFirstChangedLineFromDiff,
    getApplyPatchFilePath,
    getDiffPatchEntries,
    getFirstChangedLineFromMetadata,
    getPrimaryDiffFromMetadata,
    getPrimaryToolPath,
    getRenderablePatchInfo,
    resolveToolQuickOpenTarget,
} from './toolDiffUtils';
import {
    getToolDiffPreviewText,
    isToolDiffPreviewOversized,
    TOOL_DIFF_PREVIEW_MAX_CHARS,
    TOOL_DIFF_PREVIEW_MAX_LINES,
} from './toolDiffPreview';

const identity = (path: string) => path;

describe('toolDiffUtils', () => {
    test('prefers the absolute patch path over its worktree-relative label', () => {
        expect(getPrimaryToolPath('patch', undefined, {
            files: [{
                filePath: '/workspace/project/src/file.ts',
                relativePath: 'workspace/project/src/file.ts',
                type: 'update',
            }],
        })).toBe('/workspace/project/src/file.ts');
    });

    test('opens the move destination and skips deleted patch files', () => {
        expect(getPrimaryToolPath('patch', undefined, {
            files: [
                { filePath: '/workspace/deleted.ts', relativePath: 'deleted.ts', type: 'delete' },
                {
                    filePath: '/workspace/old.ts',
                    relativePath: 'new.ts',
                    movePath: '/workspace/new.ts',
                    type: 'move',
                },
            ],
        })).toBe('/workspace/new.ts');
    });

    test('falls back to the relative patch path for legacy metadata', () => {
        expect(getPrimaryToolPath('patch', undefined, {
            files: [{ relativePath: 'src/file.ts', type: 'update' }],
        })).toBe('src/file.ts');
    });

    test('resolves each patch file independently', () => {
        expect(getApplyPatchFilePath({
            filePath: '/workspace/project/src/first.ts',
            relativePath: 'workspace/project/src/first.ts',
        })).toBe('/workspace/project/src/first.ts');
        expect(getApplyPatchFilePath({
            filePath: '/workspace/project/src/old.ts',
            movePath: '/workspace/project/src/second.ts',
            relativePath: 'src/second.ts',
        })).toBe('/workspace/project/src/second.ts');
    });

    test('selects the move patch and line from the same non-deleted file', () => {
        const deletedPatch = '@@ -3 +3 @@\n-old\n+deleted';
        const movedPatch = '@@ -42 +42 @@\n-before\n+after';
        const metadata = {
            patch: deletedPatch,
            files: [
                {
                    filePath: '/workspace/project/src/deleted.ts',
                    relativePath: 'src/deleted.ts',
                    patch: deletedPatch,
                    type: 'delete',
                },
                {
                    filePath: '/workspace/project/src/old.ts',
                    movePath: '/workspace/project/src/moved.ts',
                    relativePath: 'src/moved.ts',
                    patch: movedPatch,
                    type: 'move',
                },
            ],
        };

        expect(getPrimaryDiffFromMetadata('patch', metadata, '/workspace/project/src/moved.ts'))
            .toBe(movedPatch);
        expect(getFirstChangedLineFromMetadata('patch', metadata, '/workspace/project/src/moved.ts'))
            .toBe(42);
    });

    test('treats raw patch envelopes as text, not visual diffs', () => {
        const entries = getDiffPatchEntries(undefined, [
            '*** Begin Patch',
            '*** Update File: src/app.ts',
            '@@ -1 +1 @@',
            '-old',
            '+new',
            '*** End Patch',
        ].join('\n'), identity);

        expect(entries).toHaveLength(1);
        expect(entries[0]?.renderMode).toBe('text');
        expect(entries[0]?.patch).toContain('*** Begin Patch');
    });

    test('splits multi-file unified patches into one renderable entry per file', () => {
        const entries = getDiffPatchEntries(undefined, [
            '--- a/src/a.ts',
            '+++ b/src/a.ts',
            '@@ -1 +1 @@',
            '-old',
            '+new',
            '--- a/src/b.ts',
            '+++ b/src/b.ts',
            '@@ -1 +1 @@',
            '-left',
            '+right',
        ].join('\n'), identity);

        expect(entries.map((entry) => entry.renderMode)).toEqual(['diff', 'diff']);
        expect(entries.map((entry) => entry.title)).toEqual(['src/a.ts', 'src/b.ts']);
    });

    test('uses metadata.files patches before top-level fallback diffs', () => {
        const entries = getDiffPatchEntries({
            files: [{
                relativePath: 'src/file.ts',
                patch: [
                    '--- a/src/file.ts',
                    '+++ b/src/file.ts',
                    '@@ -1 +1 @@',
                    '-old',
                    '+new',
                ].join('\n'),
            }],
        }, 'not a diff', identity);

        expect(entries).toHaveLength(1);
        expect(entries[0]?.renderMode).toBe('diff');
        expect(entries[0]?.title).toBe('src/file.ts');
    });

    test('keeps the authoritative path for every metadata file entry', () => {
        const patch = [
            '--- a/src/file.ts',
            '+++ b/src/file.ts',
            '@@ -1 +1 @@',
            '-old',
            '+new',
        ].join('\n');
        const entries = getDiffPatchEntries({
            files: [
                { filePath: '/workspace/project/src/first.ts', relativePath: 'src/first.ts', patch },
                { filePath: '/workspace/project/src/second.ts', relativePath: 'src/second.ts', patch },
            ],
        }, undefined, identity);

        expect(entries.map((entry) => entry.filePath)).toEqual([
            '/workspace/project/src/first.ts',
            '/workspace/project/src/second.ts',
        ]);
    });

    test('synthesizes headers for valid headerless hunks', () => {
        const entries = getDiffPatchEntries(undefined, [
            '@@ -1 +1 @@',
            '-old',
            '+new',
        ].join('\n'), identity);

        expect(entries).toHaveLength(1);
        expect(entries[0]?.renderMode).toBe('diff');
        expect(getRenderablePatchInfo(entries[0]?.patch ?? '')).not.toBeNull();
    });

    test('keeps trailing spaces and blank context lines in the graphical preview', () => {
        for (const body of ['@@ -1 +1 @@\n-old\n+new  ', '@@ -1,2 +1,2 @@\n-old\n+new\n ']) {
            const patch = `--- a/file.ts\n+++ b/file.ts\n${body}`;
            const entries = getDiffPatchEntries(undefined, `${patch}\n`, identity);
            expect(entries).toMatchObject([{ renderMode: 'diff', patch }]);
        }
    });

    test('keeps malformed unified patches as text fallbacks', () => {
        const entries = getDiffPatchEntries(undefined, [
            '--- a/src/file.ts',
            '+++ b/src/file.ts',
            '@@',
            '-old',
            '+new',
        ].join('\n'), identity);

        expect(entries).toHaveLength(1);
        expect(entries[0]?.renderMode).toBe('text');
        expect(entries[0]?.patch).toContain('@@');
    });

    test('keeps oversized metadata patches out of the rich diff renderer', () => {
        const patch = [
            '--- a/src/generated.ts',
            '+++ b/src/generated.ts',
            `@@ -1,${TOOL_DIFF_PREVIEW_MAX_LINES + 1} +0,0 @@`,
            ...Array.from(
                { length: TOOL_DIFF_PREVIEW_MAX_LINES + 1 },
                (_, index) => `-${String(index).padStart(40, '0')}`,
            ),
        ].join('\n');
        const metadata = {
            files: [{ relativePath: 'src/generated.ts', patch }],
        };
        const entries = getDiffPatchEntries(metadata, undefined, identity);

        expect(entries).toHaveLength(1);
        expect(entries[0]?.renderMode).toBe('text');
        expect(entries[0]?.patch).toBe(patch);
        expect(resolveToolQuickOpenTarget('patch', undefined, metadata)?.patch).toBe(patch);

        const preview = getToolDiffPreviewText(entries[0]?.patch ?? '');
        expect(preview.endsWith('\n…')).toBe(true);
        expect(preview.split('\n')).toHaveLength(TOOL_DIFF_PREVIEW_MAX_LINES + 1);
        expect(preview.length).toBeLessThan(patch.length);
    });

    test('bounds oversized single-line diff previews by character count', () => {
        const patch = `+${'x'.repeat(TOOL_DIFF_PREVIEW_MAX_CHARS + 1_000)}`;
        const preview = getToolDiffPreviewText(patch);

        expect(preview.endsWith('\n…')).toBe(true);
        expect(preview.length).toBe(TOOL_DIFF_PREVIEW_MAX_CHARS + 2);
    });

    test('does not cut an astral character in half at the character limit', () => {
        // The boundary lands between the two halves of the emoji, which would
        // otherwise leave a lone surrogate rendering as the replacement glyph.
        const patch = `+${'x'.repeat(TOOL_DIFF_PREVIEW_MAX_CHARS - 2)}\u{1F600}${'y'.repeat(100)}`;
        const preview = getToolDiffPreviewText(patch);
        const body = preview.slice(0, -2);

        expect(isToolDiffPreviewOversized(patch)).toBe(true);
        expect(body).toBe(`+${'x'.repeat(TOOL_DIFF_PREVIEW_MAX_CHARS - 2)}`);
        expect(/[\uD800-\uDFFF]/.test(body)).toBe(false);
    });

    test('preserves diff previews at the character and line limits', () => {
        const characterLimit = 'x'.repeat(TOOL_DIFF_PREVIEW_MAX_CHARS);
        const lineLimit = Array.from({ length: TOOL_DIFF_PREVIEW_MAX_LINES }, () => '+line').join('\n');
        const terminatedLineLimit = `${lineLimit}\n`;

        expect(getToolDiffPreviewText(characterLimit)).toBe(characterLimit);
        expect(getToolDiffPreviewText(lineLimit)).toBe(lineLimit);
        expect(getToolDiffPreviewText(terminatedLineLimit)).toBe(terminatedLineLimit);
    });

    test('counts bare carriage returns as line separators', () => {
        const patch = Array.from(
            { length: TOOL_DIFF_PREVIEW_MAX_LINES + 1 },
            (_, index) => `+${index}`,
        ).join('\r');

        expect(isToolDiffPreviewOversized(patch)).toBe(true);
        expect(getToolDiffPreviewText(patch).split('\r')).toHaveLength(TOOL_DIFF_PREVIEW_MAX_LINES);
    });

    test('resolves the quick-open target from the same entry the expanded card renders', () => {
        const patch = [
            '--- a/src/file.ts',
            '+++ b/src/file.ts',
            '@@ -10,3 +12,4 @@',
            ' context',
            '+added',
        ].join('\n');
        const metadata = {
            files: [{
                filePath: '/workspace/project/src/file.ts',
                relativePath: 'src/file.ts',
                patch,
                type: 'update',
            }],
        };
        const entries = getDiffPatchEntries(metadata, undefined, identity);

        expect(resolveToolQuickOpenTarget('patch', undefined, metadata)).toEqual({
            filePath: '/workspace/project/src/file.ts',
            line: extractFirstChangedLineFromDiff(entries[0]?.patch ?? ''),
            patch: entries[0]?.patch,
        });
    });

    test('quick open goes to an added line whose code starts with ++', () => {
        const quickOpenLine = (patch: string) => resolveToolQuickOpenTarget('edit', undefined, { files: [{ file: '/repo/a.ts', patch }] })?.line;
        const header = '--- a/a.ts\n+++ b/a.ts\n';

        expect(quickOpenLine(`${header}@@ -5,3 +5,5 @@\n one\n+++counter;\n two\n+later\n three`)).toBe(6);
        expect(quickOpenLine(`${header}@@ -5,3 +5,4 @@\n one\n---counter;\n+++counter;\n two\n+later`)).toBe(6);
        expect(quickOpenLine(`${header}@@ -5,2 +5,2 @@\n one\n--- note\n+++ note\n@@ -20 +20 @@\n-old\n+new`)).toBe(6);
    });

    test('a removed line whose code starts with -- stays in its file', () => {
        const sql = '--- a/q.sql\n+++ b/q.sql\n@@ -5,4 +5,3 @@\n one\n--- note\n two\n-old\n+new';
        const other = '--- a/b.ts\n+++ b/b.ts\n@@ -1 +1 @@\n-a\n+b';
        const patches = (patch: string) => getDiffPatchEntries(undefined, patch, (path) => path)
            .map((entry) => [entry.title, entry.renderMode, entry.patch]);

        expect(patches(sql)).toEqual([['q.sql', 'diff', sql]]);
        expect(patches(`${sql}\n${other}`)).toEqual([['q.sql', 'diff', sql], ['b.ts', 'diff', other]]);
    });

    test('a hunk one line short of its ranges does not take in the next file', () => {
        const first = '--- a/a.ts\n+++ b/a.ts\n@@ -1,2 +1,2 @@\n-old\n+new';
        const second = '--- a/b.ts\n+++ b/b.ts\n@@ -10 +10 @@\n-left\n+right';
        const titles = getDiffPatchEntries(undefined, `${first}\n${second}`, (path) => path).map((entry) => entry.title);
        expect(titles).toEqual(['a.ts', 'b.ts']);

        const code = '--- a/calc.js\n+++ b/calc.js\n@@ -1 +1 @@\n--- a/b;\n+++ b/c;\n@@ -10 +10 @@\n-old\n+new';
        expect(getDiffPatchEntries(undefined, code, (path) => path).map((entry) => entry.title)).toEqual(['calc.js']);
    });

    test('quick open targets the first deletion after context even when a later hunk adds lines', () => {
        const diff = '--- a/a.ts\n+++ b/a.ts\n@@ -5,3 +5,2 @@\n one\n-gone\n two';
        expect(extractFirstChangedLineFromDiff(diff)).toBe(6);
        expect(extractFirstChangedLineFromDiff(`${diff}\n@@ -31 +30,2 @@\n two\n+added`)).toBe(6);
    });

    test('a file header after a hunk is not a changed line', () => {
        const diff = '--- a/a.ts\n+++ b/a.ts\n@@ -5,2 +5 @@\n one\n-gone\n--- a/b.ts\n+++ b/b.ts\n@@ -30 +30,2 @@\n two\n+added';
        expect(extractFirstChangedLineFromDiff(diff)).toBe(31);
    });

    test('picks the entry matching the primary path in a multi-file patch', () => {
        const firstPatch = ['--- a/src/a.ts', '+++ b/src/a.ts', '@@ -1,2 +1,3 @@', ' a', '+first'].join('\n');
        const secondPatch = ['--- a/src/b.ts', '+++ b/src/b.ts', '@@ -30,2 +40,3 @@', ' b', '+second'].join('\n');
        const metadata = {
            files: [
                { filePath: '/workspace/project/src/a.ts', relativePath: 'src/a.ts', patch: firstPatch, type: 'delete' },
                { filePath: '/workspace/project/src/b.ts', relativePath: 'src/b.ts', patch: secondPatch, type: 'update' },
            ],
        };
        const target = resolveToolQuickOpenTarget('patch', undefined, metadata);

        expect(target?.filePath).toBe('/workspace/project/src/b.ts');
        expect(target?.line).toBe(41);
    });

    test('reports no line when the tool has no diff entry', () => {
        expect(resolveToolQuickOpenTarget('write', { filePath: '/workspace/project/src/new.ts' }, undefined))
            .toEqual({ filePath: '/workspace/project/src/new.ts', line: undefined, patch: undefined });
    });

    test('returns no quick-open target without a primary path', () => {
        expect(resolveToolQuickOpenTarget('bash', { command: 'ls' }, undefined)).toBeNull();
    });
});
