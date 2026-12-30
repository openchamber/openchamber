import type { Metadata } from '@/lib/opencode/model';
import { readDiffLines } from '../diffLines';
import { getPatchText } from '../toolDiffUtils';
import { toolFileDiffs } from '@/lib/opencode/tools';

const countVisibleChanges = (diffText: string) => {
    let added = 0;
    let removed = 0;
    for (const { kind } of readDiffLines(diffText)) {
        if (kind === 'added') added++;
        if (kind === 'removed') removed++;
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
    let lines = input.content.endsWith('\n') ? 0 : 1;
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

    const lines = normalizedContent.replace(/\n$/, '').split('\n');
    const hunkSize = lines.length;
    const body = lines.map((line) => `+${line}`).join('\n');

    return [
        '--- /dev/null',
        `+++ b/${normalizedPath}`,
        `@@ -0,0 +1,${hunkSize} @@`,
        body,
    ].join('\n');
};
