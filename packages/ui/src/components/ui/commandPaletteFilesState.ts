import type { FileListEntry } from '@/lib/api/types';
import { rankBySubsequence, type RankedMatch } from '@/lib/search/subsequenceSearch';
import {
  mentionEntriesForDirectory,
  parseFilesystemMentionQuery,
  type FilesystemMentionQuery,
} from '@/components/chat/fileMentionFilesystem';

export type CommandPaletteFileHit = {
  path: string;
  name: string;
  relativePath: string;
  kind: 'file' | 'directory';
};

export type CommandPaletteFilesystemQuery = FilesystemMentionQuery;

export const buildCommandPaletteFileSearchKey = (
  currentRoot: string | null,
  trimmedQuery: string,
): string => {
  if (!currentRoot || trimmedQuery.length === 0) {
    return '';
  }

  return JSON.stringify([currentRoot, trimmedQuery]);
};

export const parseCommandPaletteFilesystemQuery = (
  query: string,
  homeDirectory: string | null | undefined,
  workingDirectory: string | null | undefined,
): CommandPaletteFilesystemQuery | null => {
  if (!workingDirectory || !workingDirectory.trim()) return null;
  const trimmed = query.trim();
  if (/^\/[^\s/]+$/.test(trimmed)) return null;
  return parseFilesystemMentionQuery(query, homeDirectory, workingDirectory, { allowSpace: true });
};

export const buildCommandPaletteFilesystemSearchKey = (
  query: string,
  homeDirectory: string | null | undefined,
  workingDirectory: string | null | undefined,
  options: { includeHidden: boolean; respectGitignore: boolean },
): string | null => {
  const target = parseCommandPaletteFilesystemQuery(query, homeDirectory, workingDirectory);
  if (!target) return null;
  return JSON.stringify([
    'filesystem',
    target.directory,
    target.prefix,
    target.displayDirectory,
    options.includeHidden,
    options.respectGitignore,
    workingDirectory ?? '',
  ]);
};

export const scoreCommandPaletteFiles = <T extends { name: string; relativePath: string }>(
  fileResults: T[],
  trimmedQuery: string,
  fileSearchKey: string,
  fileResultsKey: string,
): RankedMatch<T>[] => {
  if (!fileSearchKey || fileResultsKey !== fileSearchKey || fileResults.length === 0) {
    return [];
  }

  return rankBySubsequence(fileResults, trimmedQuery, (file) => file.relativePath || file.name, { limit: 10, paths: true });
};

export const commandPaletteFilesystemHits = (
  entries: readonly FileListEntry[],
  target: CommandPaletteFilesystemQuery,
  includeHidden: boolean,
): CommandPaletteFileHit[] => {
  const { directories, files } = mentionEntriesForDirectory(entries, target, includeHidden);
  return [
    ...directories.map((hit) => ({ ...hit, kind: 'directory' as const })),
    ...files.map((hit) => ({ ...hit, kind: 'file' as const })),
  ];
};

export const scoreCommandPaletteFilesystemFiles = (
  hits: CommandPaletteFileHit[],
  prefix: string,
  limit = 20,
): RankedMatch<CommandPaletteFileHit>[] => {
  if (hits.length === 0) return [];
  if (!prefix) return hits.slice(0, limit).map((item) => ({ item, score: 1, ranges: [] }));
  return rankBySubsequence(hits, prefix, (hit) => hit.name, { limit }).map(({ item, score, ranges }) => {
    const offset = item.relativePath.length - item.name.length - (item.kind === 'directory' ? 1 : 0);
    return {
      item,
      score,
      ranges: ranges.map(([start, end]): [number, number] => [start + offset, end + offset]),
    };
  });
};
