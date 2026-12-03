import { isFilePathWithinDirectory } from '@/lib/path-utils';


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
  staleCleared: ReadonlySet<string> | null | undefined;
}): boolean => {
  const { root, rootIsGitRepo, nestedRepos, nestedRepoSelection, staleCleared } = answer;
  if (!root || rootIsGitRepo !== false || nestedRepoSelection || !Array.isArray(nestedRepos)) return false;
  return chooseAutoNestedRepo(root, nestedRepos.filter((repository) => !staleCleared?.has(repository))) !== null;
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
