import type { Metadata } from '@/lib/opencode/model';
import { getPatchText } from '../toolDiffUtils';
import { toolFileDiffs } from '@/lib/opencode/tools';

const HUNK_RANGES = /^@@ -\d+(?:,(\d+))? \+\d+(?:,(\d+))? @@/;

const countVisibleChanges = (diffText: string) => {
    const lines = diffText.split('\n');
    let added = 0;
    let removed = 0;
    let inHunk = false;
    let oldRemaining = 0;
    let newRemaining = 0;

    const startsNextFile = (index: number): boolean => {
        if (!lines[index].startsWith('--- ') || !lines[index + 1]?.startsWith('+++ ')) return false;
        const following = lines[index + 2];
        const pairCompletesHunk = oldRemaining === 1 && newRemaining === 1;
        if (following?.startsWith('@@')) return !pairCompletesHunk;
        return !following && oldRemaining <= 0 && newRemaining <= 0;
    };

    for (const [index, line] of lines.entries()) {
        if (line.startsWith('@@')) {
            const ranges = HUNK_RANGES.exec(line);
            inHunk = true;
            oldRemaining = ranges ? Number(ranges[1] ?? 1) : 0;
            newRemaining = ranges ? Number(ranges[2] ?? 1) : 0;
            continue;
        }
        if (line.startsWith('diff --git ') || (inHunk && startsNextFile(index))) inHunk = false;

        if (line.startsWith('+')) {
            if (inHunk || !line.startsWith('+++')) added++;
            newRemaining--;
        } else if (line.startsWith('-')) {
            if (inHunk || !line.startsWith('---')) removed++;
            oldRemaining--;
        } else if (!line.startsWith('\\')) {
            oldRemaining--;
            newRemaining--;
        }
    }

    return { added, removed };
};

export const parseDiffStats = (metadata?: Metadata): { added: number; removed: number } | null => {
    const files = toolFileDiffs(metadata);
    if (files.length > 0) {
        let added = 0;
        let removed = 0;
        for (const file of files) {
            if (file.additions === undefined || file.deletions === undefined) return null;
            added += file.additions;
            removed += file.deletions;
        }
        return { added, removed };
    }

    const diffText = getPatchText(metadata?.patch)
        ?? getPatchText(metadata?.diff);
    if (!diffText) return null;

    const { added, removed } = countVisibleChanges(diffText);
    if (added === 0 && removed === 0) return null;
    return { added, removed };
};

export const parseWriteLineCount = (input?: Record<string, unknown>): number | null => {
    if (!input?.content || typeof input.content !== 'string') return null;
    let lines = 1;
    for (let index = 0; index < input.content.length; index += 1) {
        if (input.content.charCodeAt(index) === 10) {
            lines += 1;
        }
    }
    return lines;
};

export const buildWritePreviewPatch = (filePath: string | undefined, content: string): string | undefined => {
    const normalizedContent = content.replace(/\r\n/g, '\n');
    if (!normalizedContent.trim()) {
        return undefined;
    }

    const normalizedPath = (() => {
        const candidate = (filePath ?? '').trim();
        if (!candidate) {
            return 'new-file';
        }
        return candidate.startsWith('/') ? candidate.slice(1) : candidate;
    })();

    const lines = normalizedContent.split('\n');
    const hunkSize = lines.length;
    const body = lines.map((line) => `+${line}`).join('\n');

    return [
        '--- /dev/null',
        `+++ b/${normalizedPath}`,
        `@@ -0,0 +1,${hunkSize} @@`,
        body,
    ].join('\n');
};
