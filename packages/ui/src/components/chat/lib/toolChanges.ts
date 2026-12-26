import type { Metadata, ToolPart, ToolStateCompleted } from '@/lib/opencode/model';
import { isEditTool, toolInputPath } from '@/lib/opencode/tools';
import { isToolDiffPreviewOversized } from '../message/parts/toolDiffPreview';

const rangeEnd = (start: number, count: number, previousEnd: number) => {
    const offset = count === 0 ? start : start - 1;
    return offset >= previousEnd && Number.isSafeInteger(offset + count) ? offset + count : undefined;
};

export function countPatch(patch: string | undefined, requireFile = false): { additions: number; deletions: number } | undefined {
    if (!patch) return undefined;
    const lines = patch.split(/\r?\n/);
    let start = 0;
    if (requireFile) {
        if (lines[0].startsWith('diff --git ')) {
            start++;
            if (lines[start]?.startsWith('index ')) start++;
        }
        if (!/^--- \S/.test(lines[start]) || !/^\+\+\+ \S/.test(lines[start + 1])) return undefined;
        start += 2;
    }
    let additions = 0;
    let deletions = 0;
    let hasHunk = false;
    let oldRemaining = 0;
    let newRemaining = 0;
    let oldEnd = 0;
    let newEnd = 0;
    let reachedEnd = false;
    // external: https://git-scm.com/docs/diff-format Count added and deleted hunk lines, including source lines beginning with ++ or --.
    for (let index = start; index < lines.length; index++) {
        const line = lines[index];
        const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
        if (hunk) {
            if (oldRemaining !== 0 || newRemaining !== 0 || reachedEnd) return undefined;
            hasHunk = true;
            oldRemaining = Number(hunk[2] ?? 1);
            newRemaining = Number(hunk[4] ?? 1);
            if (requireFile) {
                const before = rangeEnd(Number(hunk[1]), oldRemaining, oldEnd);
                const after = rangeEnd(Number(hunk[3]), newRemaining, newEnd);
                if (before === undefined || after === undefined || (!oldRemaining && !newRemaining)) return undefined;
                oldEnd = before;
                newEnd = after;
            }
        } else if (hasHunk && line === '\\ No newline at end of file') {
            if (requireFile) {
                const prefix = lines[index - 1][0];
                if (!/^[ +-]$/.test(prefix) || (prefix !== '+' && oldRemaining) || (prefix !== '-' && newRemaining)) return undefined;
                reachedEnd = true;
            }
            continue;
        } else if (oldRemaining > 0 || newRemaining > 0) {
            if (line.startsWith('+') && newRemaining > 0) {
                additions++;
                newRemaining--;
            } else if (line.startsWith('-') && oldRemaining > 0) {
                deletions++;
                oldRemaining--;
            } else if (line.startsWith(' ') && oldRemaining > 0 && newRemaining > 0) {
                oldRemaining--;
                newRemaining--;
            } else {
                return undefined;
            }
        } else if (requireFile && (line || index !== lines.length - 1)) {
            return undefined;
        }
    }
    return hasHunk && oldRemaining === 0 && newRemaining === 0 ? { additions, deletions } : undefined;
}

const outputChanges = new WeakMap<ToolStateCompleted, Metadata | undefined>();

export const hasPatchHeader = (output: string) => output.startsWith('--- ') || output.startsWith('diff --git ');

function editOutputChanges(part: ToolPart): Metadata | undefined {
    const { state } = part;
    if (state.status !== 'completed' || !isEditTool(part.tool) || !hasPatchHeader(state.output)) return undefined;
    if (outputChanges.has(state)) return outputChanges.get(state);
    const { metadata } = state;
    if (metadata?.diff || metadata?.patch || metadata?.filediff || (Array.isArray(metadata?.files) && metadata.files.length)) return undefined;
    const file = toolInputPath(state.input);
    const stats = file && !isToolDiffPreviewOversized(state.output) ? countPatch(state.output, true) : undefined;
    const changes = file && stats && (stats.additions || stats.deletions)
        ? { ...metadata, files: [{ file, patch: state.output, ...stats }] }
        : undefined;
    outputChanges.set(state, changes);
    return changes;
}

export function toolChangeMetadata(part: ToolPart): Metadata | undefined {
    return editOutputChanges(part) ?? ('metadata' in part.state ? part.state.metadata : undefined);
}

export function toolEditorPatch(part: ToolPart, preview: string): string {
    return part.state.status === 'completed' && editOutputChanges(part) ? part.state.output : preview;
}
