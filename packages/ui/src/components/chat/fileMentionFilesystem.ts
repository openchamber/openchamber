import type { ProjectFileSearchHit } from '@/lib/opencode/client';
import { rankBySubsequence } from '@/lib/search/subsequenceSearch';
import { toAbsoluteFilePath } from '@/lib/path-utils';
import { isLikelyAbsolutePath, toProjectRelativeMentionPath } from './composer/attachments/filePaths';
import type { FileMentionHit } from './fileMentionResults';

export type FilesystemMentionMode = 'absolute' | 'home' | 'relative';

export type FilesystemMentionQuery = {
  directory: string;
  prefix: string;
  mode: FilesystemMentionMode;
  displayDirectory: string;
};

export type FilesystemMentionEntry = {
  name: string;
  path: string;
  isDirectory: boolean;
};
export type MentionDirectoryEntries = {
  files: ProjectFileSearchHit[];
  directories: ProjectFileSearchHit[];
};

const trimTrailingSeparators = (value: string): string => (value.length > 1 ? value.replace(/\/+$/, '') : value);

const normalizeSeparators = (value: string): string => value.replace(/\\/g, '/');

const withTrailingSeparator = (value: string): string => (value.endsWith('/') ? value : `${value}/`);

const joinFilesystemPath = (base: string, segment: string): string => {
  const normalizedBase = trimTrailingSeparators(normalizeSeparators(base));
  if (!segment) return normalizedBase || '/';
  return normalizedBase === '/' ? `/${segment}` : `${normalizedBase}/${segment}`;
};

const isRelativePathQuery = (value: string): boolean =>
  value === '.' || value === '..' || value.startsWith('./') || value.startsWith('../');

export function parseFilesystemMentionQuery(
  query: string,
  homeDirectory: string | null | undefined,
  workingDirectory?: string | null,
  options?: { allowSpace?: boolean },
): FilesystemMentionQuery | null {
  const raw = (query ?? '').trim();
  if (!raw || (!options?.allowSpace && /\s/.test(raw))) return null;
  const normalized = normalizeSeparators(raw);
  if (normalized === '~' || normalized.startsWith('~/')) {
    if (!homeDirectory || !homeDirectory.trim() || homeDirectory.trim() === '/') return null;
    if (normalized === '~') {
      return {
        directory: trimTrailingSeparators(normalizeSeparators(homeDirectory)),
        prefix: '',
        mode: 'home',
        displayDirectory: '~/',
      };
    }
    const rest = normalized.slice(2);
    const lastSlash = rest.lastIndexOf('/');
    const dirPart = lastSlash === -1 ? '' : rest.slice(0, lastSlash);
    const prefix = lastSlash === -1 ? rest : rest.slice(lastSlash + 1);
    return {
      directory: joinFilesystemPath(homeDirectory, dirPart),
      prefix,
      mode: 'home',
      displayDirectory: dirPart ? `~/${dirPart}/` : '~/',
    };
  }
  if (isRelativePathQuery(normalized)) {
    if (!workingDirectory || !workingDirectory.trim()) return null;
    const directoryOnly = normalized === '.' || normalized === '..' || normalized.endsWith('/');
    const withoutTrailing = normalized.replace(/\/+$/, '');
    const lastSlash = withoutTrailing.lastIndexOf('/');
    const dirPart = directoryOnly ? withoutTrailing : withoutTrailing.slice(0, lastSlash);
    const prefix = directoryOnly ? '' : withoutTrailing.slice(lastSlash + 1);
    return {
      directory: toAbsoluteFilePath(workingDirectory, dirPart),
      prefix,
      mode: 'relative',
      displayDirectory: `${dirPart}/`,
    };
  }
  if (!isLikelyAbsolutePath(normalized)) return null;
  const lastSlash = normalized.lastIndexOf('/');
  let directory = normalized.slice(0, lastSlash);
  const prefix = normalized.slice(lastSlash + 1);
  if (directory === '') directory = '/';
  else if (/^[A-Za-z]:$/.test(directory)) directory = `${directory}/`;
  return {
    directory,
    prefix,
    mode: 'absolute',
    displayDirectory: withTrailingSeparator(trimTrailingSeparators(directory)),
  };
}

export const filesystemMentionSearchKey = (
  query: string,
  homeDirectory: string | null | undefined,
  options: { includeHidden: boolean; respectGitignore?: boolean; workingDirectory?: string | null },
): string | null => {
  const target = parseFilesystemMentionQuery(query, homeDirectory, options.workingDirectory);
  if (!target) return null;
  return JSON.stringify([
    'filesystem',
    target.directory,
    target.prefix,
    target.displayDirectory,
    options.includeHidden,
    options.respectGitignore === true,
  ]);
};

export function mentionEntriesForDirectory(
  entries: readonly FilesystemMentionEntry[],
  target: FilesystemMentionQuery,
  includeHidden: boolean,
): MentionDirectoryEntries {
  const files: ProjectFileSearchHit[] = [];
  const directories: ProjectFileSearchHit[] = [];
  const showDotEntries = includeHidden || target.prefix.startsWith('.');
  for (const entry of entries) {
    if (!entry.name || (!showDotEntries && entry.name.startsWith('.'))) continue;
    const hit: ProjectFileSearchHit = {
      name: entry.name,
      path: normalizeSeparators(entry.path),
      relativePath: `${target.displayDirectory}${entry.name}${entry.isDirectory ? '/' : ''}`,
      extension: entry.name.includes('.') ? entry.name.split('.').pop()?.toLowerCase() : undefined,
    };
    (entry.isDirectory ? directories : files).push(hit);
  }
  const byName = (left: ProjectFileSearchHit, right: ProjectFileSearchHit) => left.name.localeCompare(right.name);
  files.sort(byName);
  directories.sort(byName);
  return { files, directories };
}

export function rankFilesystemMentionResults(
  files: ProjectFileSearchHit[],
  directories: ProjectFileSearchHit[],
  prefix: string,
  limit = 20,
): FileMentionHit[] {
  const merged: FileMentionHit[] = [
    ...directories.map((hit) => ({ ...hit, kind: 'directory' as const })),
    ...files.map((hit) => ({ ...hit, kind: 'file' as const })),
  ];
  if (!prefix) return merged.slice(0, limit);
  return rankBySubsequence(merged, prefix, (hit) => hit.name, { limit }).map((ranked) => ranked.item);
}

export function withFilesystemMentionTarget(
  file: ProjectFileSearchHit,
  query: FilesystemMentionQuery,
  homeDirectory: string | null | undefined,
): ProjectFileSearchHit {
  const normalizedPath = file.path.replace(/\\/g, '/');
  const home = (homeDirectory ?? '').replace(/\\/g, '/').replace(/\/+$/, '');
  const expandedPath = query.mode === 'home' && home
    ? `~/${toProjectRelativeMentionPath(normalizedPath, home).replace(/^\/+/, '')}`
    : normalizedPath;
  const relativePath = query.mode === 'relative' && file.relativePath
    ? file.relativePath
    : expandedPath;
  const withSlash = file.relativePath?.endsWith('/') && !normalizedPath.endsWith('/') && !relativePath.endsWith('/')
    ? `${relativePath}/`
    : relativePath;
  return { ...file, relativePath: withSlash };
}

export type FilesystemMentionQueryState = {
  active: FilesystemMentionQuery | null;
  debounced: FilesystemMentionQuery | null;
  wantedKey: string | null;
  debouncedKey: string | null;
};

