import { isFilePathWithinDirectory } from '@/lib/path-utils';
import { normalizePath } from '@/lib/pathNormalization';
import type { GitDirectoriesEntry } from '@/lib/gitDirectories';


const SEPARATOR = /[\\/]+/;

const segmentsUnderRoot = (root: string, repository: string): string[] => {
  const normalizedRoot = root.replace(/[\\/]+$/, '');
  const relative = repository.startsWith(normalizedRoot)
    ? repository.slice(normalizedRoot.length)
    : repository;
  return relative.split(SEPARATOR).filter((segment) => segment.length > 0);
};

const isHiddenRepository = (root: string, repository: string): boolean =>
  segmentsUnderRoot(root, repository).some((segment) => segment.startsWith('.'));

export const chooseAutoNestedRepo = (
  root: string,
  repositories: readonly string[] | null | undefined,
): string | null => {
  if (!Array.isArray(repositories) || repositories.length === 0) return null;
  const visible = repositories.find((repository) => !isHiddenRepository(root, repository));
  return visible ?? null;
};

export const awaitsAutoNestedRepo = (answer: {
  root: string | null | undefined;
  rootIsGitRepo: boolean | null;
  nestedRepos: readonly string[] | string | null | undefined;
  nestedRepoSelection: string | null | undefined;
  excluded: ReadonlySet<string> | null | undefined;
}): boolean => {
  const { root, rootIsGitRepo, nestedRepos, nestedRepoSelection, excluded } = answer;
  if (!root || rootIsGitRepo !== false || nestedRepoSelection || !Array.isArray(nestedRepos)) return false;
  return chooseAutoNestedRepo(root, nestedRepos.filter((repository) => !excluded?.has(repository))) !== null;
};

export const findFileRepository = (file: string, repositories: readonly string[]): string | null => {
  let found: string | null = null;
  for (const repository of repositories) {
    if (!isFilePathWithinDirectory(file, repository)) continue;
    if (found === null || repository.length > found.length) found = repository;
  }
  return found;
};

const withoutTrailingSeparator = (value: string): string => value.replace(/[\\/]+$/, '');

export const discoversNestedRepos = (root: string, homeDirectory: string | null | undefined): boolean => {
  if (!homeDirectory) return true;
  return withoutTrailingSeparator(root) !== withoutTrailingSeparator(homeDirectory);
};

export const repositoryLabel = (repository: string, root: string): string => {
  if (repository === root) return root.split('/').filter(Boolean).pop() ?? root;
  const prefix = `${root}/`;
  return repository.startsWith(prefix) ? repository.slice(prefix.length) : repository;
};

type RepositoryEntryKind = 'root' | 'repository' | 'nested' | 'submodule';

type RepositoryTreeRow = {
  path: string;
  label: string;
  kind: RepositoryEntryKind;
  depth: number;
  lastActivity: number | null;
};

export const repositoryKindOf = (
  path: string,
  root: string | null | undefined,
  entries: ReadonlyMap<string, GitDirectoriesEntry> | null | undefined,
): RepositoryEntryKind => {
  if (root && path === root) return 'root';
  return entries?.get(path)?.kind ?? 'repository';
};

const parentRepositoryPath = (
  path: string,
  known: ReadonlySet<string>,
  entries: ReadonlyMap<string, GitDirectoriesEntry> | null | undefined,
): string | null => {
  const normalized = normalizePath(path) ?? path;
  let candidate = normalized;
  while (true) {
    const separator = candidate.lastIndexOf('/');
    if (separator < 0) return null;
    const parent = separator === 0 ? '/' : candidate.slice(0, separator);
    if (parent === candidate) return null;
    if (known.has(parent)) return parent;
    if (entries?.get(parent)?.kind === 'submodule' || entries?.get(parent)?.kind === 'nested') return parent;
    candidate = parent;
  }
};

export const buildRepositoryTree = (
  repositories: readonly string[],
  root: string | null | undefined,
  entries: ReadonlyMap<string, GitDirectoriesEntry> | null | undefined,
): RepositoryTreeRow[] => {
  const known = new Set(repositories);
  const children = new Map<string | null, string[]>();
  const normalizedRoot = root ? normalizePath(root) ?? root : null;
  for (const repository of known) {
    if (repository === normalizedRoot) continue;
    const parent = parentRepositoryPath(repository, known, entries);
    const key = parent && known.has(parent) ? parent : null;
    const list = children.get(key) ?? [];
    list.push(repository);
    children.set(key, list);
  }
  const activityOf = (repository: string): number | null => entries?.get(repository)?.lastActivity ?? null;
  const order = (first: string, second: string): number => {
    const firstActivity = activityOf(first);
    const secondActivity = activityOf(second);
    if (firstActivity !== null && secondActivity !== null && firstActivity !== secondActivity) return secondActivity - firstActivity;
    if ((firstActivity === null) !== (secondActivity === null)) return firstActivity === null ? 1 : -1;
    return first > second ? 1 : first < second ? -1 : 0;
  };
  const rows: RepositoryTreeRow[] = [];
  const visit = (key: string | null, depth: number) => {
    const list = children.get(key) ?? [];
    for (const repository of [...list].sort(order)) {
      rows.push({
        path: repository,
        label: repositoryLabel(repository, normalizedRoot ?? repository),
        kind: repositoryKindOf(repository, normalizedRoot, entries),
        depth,
        lastActivity: activityOf(repository),
      });
      visit(repository, depth + 1);
    }
  };
  const hasRoot = Boolean(normalizedRoot && known.has(normalizedRoot));
  if (hasRoot && normalizedRoot) {
    const parent = parentRepositoryPath(normalizedRoot, known, entries);
    if (!parent || !known.has(parent)) {
      rows.push({
        path: normalizedRoot,
        label: repositoryLabel(normalizedRoot, normalizedRoot),
        kind: 'root',
        depth: 0,
        lastActivity: activityOf(normalizedRoot),
      });
      visit(normalizedRoot, 1);
    }
  }
  visit(null, 0);
  return rows;
};

export type RepositoryTreeGuide = { level: number; end: boolean };

export const computeRepositoryTreeGuides = (depths: readonly number[]): (readonly RepositoryTreeGuide[] | null)[] => {
  const result: (readonly RepositoryTreeGuide[] | null)[] = new Array(depths.length).fill(null);
  let siblingBelow: boolean[] = [];
  for (let index = depths.length - 1; index >= 0; index -= 1) {
    const level = depths[index];
    const guides: RepositoryTreeGuide[] = [];
    for (let line = 1; line < level; line += 1) {
      if (siblingBelow[line]) guides.push({ level: line, end: false });
    }
    if (level > 0) guides.push({ level, end: !siblingBelow[level] });
    if (guides.length > 0) result[index] = Object.freeze(guides);
    siblingBelow = siblingBelow.slice(0, level);
    siblingBelow[level] = true;
  }
  return result;
};
