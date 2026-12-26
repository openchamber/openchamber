import type { ChangedFile, DiffData, FileEntry } from './types';

export const isEmptyDiff = (diff: DiffData): boolean => (
    !diff.isBinary && !diff.submodule && (diff.fileDiff ? diff.fileDiff.hunks.length === 0 : diff.original === diff.modified)
);

export const filesLeftOut = (files: readonly ChangedFile[], kept: readonly { path: string; file: FileEntry }[]): FileEntry[] => {
    if (kept.length === 0) return [];
    const listed = new Set(files.map((file) => file.path));
    return kept.filter((entry) => !listed.has(entry.path)).map((entry) => entry.file);
};

export const withFiles = <F extends ChangedFile>(files: readonly F[], added: readonly F[]): F[] => (
    [...files, ...added].sort((first, second) => first.path.localeCompare(second.path))
);

export const stillChanged = <F extends ChangedFile>(files: F[]): F[] => (
    files.some((file) => file.keptDiff) ? files.filter((file) => !file.keptDiff) : files
);
