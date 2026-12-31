import { describe, expect, test } from 'bun:test';

import { buildWritePreviewPatch, parseDiffStats, parseWriteLineCount } from './toolChangeSummary';

test('write counts the same lines as the preview, including blank lines before the final newline', () => {
    for (const content of ['a\nb\n', 'a\r\nb\r\n', 'a\nb', 'a\n\n']) {
        expect(parseWriteLineCount({ content })).toBe(2);
        expect(buildWritePreviewPatch('a', content)).toContain('@@ -0,0 +1,2 @@');
    }
});

describe('parseDiffStats', () => {
    const diff = '--- a/example.ts\n+++ b/example.ts\n@@ -1 +1 @@\n---counter\n+++counter';

    test('counts increment and decrement lines inside a unified hunk', () => {
        expect(parseDiffStats({ diff })).toEqual({ added: 1, removed: 1 });
    });

    test('counts only visible changes across hunks and a partial final file', () => {
        const patch = diff + '\r\n--- a/next.ts\r\n+++ b/next.ts\r\n@@ -0,0 +1,3 @@\r\n+++other';
        expect(parseDiffStats({ patch })).toEqual({ added: 2, removed: 1 });
    });

    test('counts changes past the declared hunk ranges once', () => {
        expect(parseDiffStats({ diff: diff + '\n+another' })).toEqual({ added: 2, removed: 1 });
    });

    test('skips the next file header after a hunk that misses its ranges', () => {
        const next = '\n--- a/next.ts\n+++ b/next.ts\n@@ -1 +1 @@\n-old\n+new';
        expect(parseDiffStats({ diff: diff + '\n+another' + next })).toEqual({ added: 3, removed: 2 });
        expect(parseDiffStats({ diff: '@@ -1,5 +1,5 @@\n-old\n+new' + next })).toEqual({ added: 2, removed: 2 });
    });

    test('counts changed comment lines that look like a file header before the next hunk', () => {
        const patch = '@@ -1 +1 @@\n--- note\n+++ note\n@@ -9 +9 @@\n-old\n+new';
        expect(parseDiffStats({ patch })).toEqual({ added: 2, removed: 2 });
    });

    test('keeps file totals authoritative and accepts patch fragments without hunk headers', () => {
        expect(parseDiffStats({ diff, files: [{ file: 'example.ts', additions: 5, deletions: 2 }] }))
            .toEqual({ added: 5, removed: 2 });
        expect(parseDiffStats({ patch: '-old\n+new' })).toEqual({ added: 1, removed: 1 });
        expect(parseDiffStats({ diff: '--- a/example.ts\n+++ b/example.ts' })).toBeNull();
    });
});
