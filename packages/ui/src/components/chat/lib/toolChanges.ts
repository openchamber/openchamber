import { z } from 'zod';
import type { Metadata, ToolPart, ToolStateCompleted } from '@/lib/opencode/model';
import { isEditTool, toolInputPath } from '@/lib/opencode/tools';
import { startsNextFile } from '../message/parts/diffLines';
import { isToolDiffPreviewOversized } from '../message/parts/toolDiffPreview';

const patchTextSchema = z.string().regex(/\S/);
const patchSchema = z.union([patchTextSchema, z.object({ patch: patchTextSchema }).transform((value) => value.patch)]);
const optionalText = z.string().trim().min(1).optional().catch(undefined);
const optionalCount = z.number().int().nonnegative().optional().catch(undefined);
const fileSchema = z.object({
    file: optionalText,
    filePath: optionalText,
    relativePath: optionalText,
    movePath: optionalText,
    type: optionalText,
    status: optionalText,
    patch: patchSchema.optional().catch(undefined),
    diff: patchSchema.optional().catch(undefined),
    additions: optionalCount,
    deletions: optionalCount,
});
export const changeMetadataSchema = z.object({
    files: z.array(fileSchema.nullable().catch(null)).optional().catch(undefined),
    filediff: fileSchema.optional().catch(undefined),
    patch: patchSchema.optional().catch(undefined),
    diff: patchSchema.optional().catch(undefined),
});

const rangeEnd = (start: number, count: number, previousEnd: number) => {
    const offset = count === 0 ? start : start - 1;
    return offset >= previousEnd && Number.isSafeInteger(offset + count) ? offset + count : undefined;
};

export function countPatch(patch: string | undefined, requireFile = false): { additions: number; deletions: number } | undefined {
    if (!patch || (requireFile && /\r(?!\n)/.test(patch))) return undefined;
    const lines = patch.split(/\r?\n/);
    let start = 0;
    if (requireFile) {
        if (lines[0].startsWith('diff --git ')) {
            start++;
            while (/^(?:index |(?:new file |deleted file |old |new )mode \d)/.test(lines[start] ?? '')) start++;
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
                if (before - oldRemaining - oldEnd !== after - newRemaining - newEnd) return undefined;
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
            if (requireFile && startsNextFile(lines, index, oldRemaining, newRemaining)) return undefined;
            if (line.startsWith('+') && newRemaining > 0) {
                additions++;
                newRemaining--;
            } else if (line.startsWith('-') && oldRemaining > 0) {
                deletions++;
                oldRemaining--;
            } else if ((line.startsWith(' ') || (!line && index < lines.length - 1)) && oldRemaining > 0 && newRemaining > 0) {
                oldRemaining--;
                newRemaining--;
            } else {
                return undefined;
            }
        } else if (requireFile) {
            if (line) return undefined;
            reachedEnd = true;
        }
    }
    return hasHunk && oldRemaining === 0 && newRemaining === 0 ? { additions, deletions } : undefined;
}

const outputChanges = new WeakMap<ToolStateCompleted, Metadata | undefined>();

export const hasPatchHeader = (output: string) => output.startsWith('--- ') || output.startsWith('diff --git ');

function hasReportedChanges(metadata: Metadata | undefined): boolean {
    const data = changeMetadataSchema.safeParse(metadata).data;
    if (!data) return false;
    if (data.diff || data.patch || (data.files?.length ?? 0) > 1) return true;
    return [data.filediff, data.files?.[0]].some((file) => file && (
        file.patch || file.diff || file.movePath || (file.additions !== undefined && file.deletions !== undefined)
    ));
}

function editOutputChanges(part: ToolPart): Metadata | undefined {
    const { state } = part;
    if (state.status !== 'completed' || !isEditTool(part.tool) || !hasPatchHeader(state.output)) return undefined;
    if (outputChanges.has(state)) return outputChanges.get(state);
    const { metadata } = state;
    const file = metadata?.truncated === true || hasReportedChanges(metadata) ? undefined : toolInputPath(state.input);
    const stats = file && !isToolDiffPreviewOversized(state.output) ? countPatch(state.output, true) : undefined;
    const changes = file && stats && (stats.additions || stats.deletions)
        ? { ...metadata, files: [{ file, patch: restoreBlankContext(state.output), ...stats }] }
        : undefined;
    outputChanges.set(state, changes);
    return changes;
}

export function toolChangeMetadata(part: ToolPart): Metadata | undefined {
    return editOutputChanges(part) ?? ('metadata' in part.state ? part.state.metadata : undefined);
}

const restoreBlankContext = (patch: string): string => {
    let oldRemaining = 0;
    return patch.split('\n').map((line) => {
        const hunk = /^@@ -\d+(?:,(\d+))? /.exec(line);
        if (hunk) {
            oldRemaining = Number(hunk[1] ?? 1);
            return line;
        }
        if (oldRemaining <= 0 || line.startsWith('+') || line.startsWith('\\')) return line;
        oldRemaining--;
        return line === '' || line === '\r' ? ` ${line}` : line;
    }).join('\n');
};

export function toolEditorPatch(part: ToolPart, preview: string): string {
    return part.state.status === 'completed' && editOutputChanges(part) ? restoreBlankContext(part.state.output) : preview;
}
