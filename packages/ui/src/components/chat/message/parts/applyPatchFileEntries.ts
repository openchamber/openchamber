import { z } from 'zod';
import type { Metadata } from '@/lib/opencode/model';
import { parseMetadata } from '@/lib/metadataParse';
import { getRelativeFilePath } from '@/lib/path-utils';
import { getApplyPatchFilePath } from './toolDiffUtils';

type ApplyPatchFileEntry = {
    file: Metadata;
    path: string;
    name: string;
    added: number | null;
    removed: number | null;
};

const patchFile = z.record(z.string(), z.json());
const count = z.union([z.number(), z.string().transform((value) => Number.parseInt(value, 10)).pipe(z.number())]);

const combineCounts = (base: number | null, incoming: number | null): number | null => {
    if (base === null) return incoming;
    if (incoming === null) return base;
    return base + incoming;
};

export const getApplyPatchFileEntries = (metadata: Metadata | undefined, currentDirectory: string): ApplyPatchFileEntry[] => {
    const files = Array.isArray(metadata?.files) ? metadata.files : [];
    const entriesByPath = new Map<string, ApplyPatchFileEntry>();
    const readCount = (value: Metadata[string] | undefined): number | null => {
        const parsed = count.safeParse(value).data;
        return parsed === undefined ? null : Math.max(0, Math.trunc(parsed));
    };

    for (const candidate of files) {
        const file = parseMetadata(patchFile, candidate).data;
        if (!file) continue;
        const rawPath = getApplyPatchFilePath(file);
        const displayPath = rawPath ? getRelativeFilePath(rawPath, currentDirectory) : '';
        if (!displayPath) continue;

        const added = readCount(file.additions);
        const removed = readCount(file.deletions);
        const existing = entriesByPath.get(displayPath);
        if (existing) {
            existing.added = combineCounts(existing.added, added);
            existing.removed = combineCounts(existing.removed, removed);
            continue;
        }

        entriesByPath.set(displayPath, {
            file,
            path: displayPath,
            name: displayPath.split('/').pop() || displayPath,
            added,
            removed,
        });
    }

    return Array.from(entriesByPath.values());
};
