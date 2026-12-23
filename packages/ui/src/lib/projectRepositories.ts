import type { GitStatus } from '@/lib/api/types';
import type { GitDirectoriesCompleteness } from '@/lib/gitDirectories';
import { findFileRepository, repositoryLabel } from '@/lib/nestedRepositories';
import { toAbsoluteFilePath } from '@/lib/path-utils';
import { normalizePath } from '@/lib/pathNormalization';

type GitStatusFile = GitStatus['files'][number];

export type RepositoryDiscovery =
  | { kind: 'pending' }
  | { kind: 'failed' }
  | { kind: 'unsupported' }
  | { kind: 'not-searched' }
  | { kind: 'listed'; completeness: GitDirectoriesCompleteness };

export type RepositoryRead =
  | { kind: 'pending' }
  | { kind: 'read' }
  | { kind: 'failed' }
  | { kind: 'unreadable'; message: string }
  | { kind: 'not-repository' };

export type RepositoryGitState = {
  isGitRepo: boolean | null;
  repoUnreadable: string | null;
  status: GitStatus | null;
};

export type ProjectRepository = {
  directory: string;
  label: string;
  isRoot: boolean;
  isActive: boolean;
  read: RepositoryRead;
  branch: string | null;
  ahead: number;
  behind: number;
  files: GitStatus['files'];
  diffStats: GitStatus['diffStats'];
};

export type ProjectRepositories = {
  discovery: RepositoryDiscovery;
  rootRead: RepositoryRead;
  repositories: ProjectRepository[];
  withFiles: ProjectRepository[];
  withoutChanges: ProjectRepository[];
  withoutCleanRead: ProjectRepository[];
  active: ProjectRepository | null;
};

export const NO_PROJECT_REPOSITORIES: ProjectRepositories = {
  discovery: { kind: 'not-searched' },
  rootRead: { kind: 'pending' },
  repositories: [],
  withFiles: [],
  withoutChanges: [],
  withoutCleanRead: [],
  active: null,
};

type DiscoveredRepositories = string[] | null | 'unsupported' | undefined;

const NO_FILES: GitStatusFile[] = [];

export const listRepositoryDirectories = ({ root, rootIsGitRepo, nestedRepos, activeDirectory }: {
  root: string;
  rootIsGitRepo: boolean | null;
  nestedRepos: DiscoveredRepositories;
  activeDirectory: string | null;
}): string[] => {
  const directories = rootIsGitRepo === true ? [root] : [];
  for (const directory of Array.isArray(nestedRepos) ? nestedRepos : []) {
    if (directory !== root && !directories.includes(directory)) directories.push(directory);
  }
  if (activeDirectory && activeDirectory !== root && !directories.includes(activeDirectory)) {
    directories.push(activeDirectory);
  }
  return directories;
};

const discoveryOf = (
  nestedRepos: DiscoveredRepositories,
  completeness: GitDirectoriesCompleteness | null,
  searchesNested: boolean,
): RepositoryDiscovery => {
  if (!searchesNested) return { kind: 'not-searched' };
  if (nestedRepos === undefined) return { kind: 'pending' };
  if (nestedRepos === null) return { kind: 'failed' };
  if (nestedRepos === 'unsupported') return { kind: 'unsupported' };
  return { kind: 'listed', completeness: completeness ?? 'unknown' };
};

const readOf = (state: RepositoryGitState | undefined, readFailed: boolean): RepositoryRead => {
  if (state?.isGitRepo === false) return { kind: 'not-repository' };
  if (state?.repoUnreadable) return { kind: 'unreadable', message: state.repoUnreadable };
  if (state?.status) return { kind: 'read' };
  return readFailed ? { kind: 'failed' } : { kind: 'pending' };
};

const filesWithoutListedRepositories = (
  directory: string,
  files: GitStatusFile[],
  listed: ReadonlySet<string>,
): GitStatusFile[] => {
  const kept = files.filter((file) => !file.path.endsWith('/') || !listed.has(toAbsoluteFilePath(directory, file.path)));
  return kept.length === files.length ? files : kept;
};

const sameRead = (first: RepositoryRead, second: RepositoryRead): boolean => (
  first.kind === second.kind && (first.kind !== 'unreadable' || second.kind !== 'unreadable' || first.message === second.message)
);

const sameItems = <Item>(first: readonly Item[], second: readonly Item[]): boolean => (
  first === second || (first.length === second.length && first.every((item, index) => item === second[index]))
);

const sameRepository = (first: ProjectRepository, second: ProjectRepository): boolean => (
  first.directory === second.directory && first.label === second.label && first.isRoot === second.isRoot
  && first.isActive === second.isActive && sameRead(first.read, second.read) && first.branch === second.branch
  && first.ahead === second.ahead && first.behind === second.behind && first.diffStats === second.diffStats
  && sameItems(first.files, second.files)
);

const sameDiscovery = (first: RepositoryDiscovery, second: RepositoryDiscovery): boolean => (
  first.kind === second.kind && (first.kind !== 'listed' || second.kind !== 'listed' || first.completeness === second.completeness)
);

const kept = <Value>(previous: Value | undefined, next: Value, same: (first: Value, second: Value) => boolean): Value => (
  previous !== undefined && same(previous, next) ? previous : next
);

export const deriveProjectRepositories = ({
  root, rootIsGitRepo, nestedRepos, completeness, searchesNested, activeDirectory, stateOf, failedReads, previous,
}: {
  root: string;
  rootIsGitRepo: boolean | null;
  nestedRepos: DiscoveredRepositories;
  completeness: GitDirectoriesCompleteness | null;
  searchesNested: boolean;
  activeDirectory: string | null;
  stateOf: (directory: string) => RepositoryGitState | undefined;
  failedReads: ReadonlySet<string>;
  previous?: ProjectRepositories;
}): ProjectRepositories => {
  const directories = listRepositoryDirectories({ root, rootIsGitRepo, nestedRepos, activeDirectory });
  const listed = new Set(directories);
  const before = new Map(previous?.repositories.map((repository) => [repository.directory, repository]));
  const repositories = kept(previous?.repositories, directories.map((directory): ProjectRepository => {
    const state = stateOf(directory);
    const status = state?.isGitRepo === false ? null : state?.status ?? null;
    return kept(before.get(directory), {
      directory,
      label: repositoryLabel(directory, root),
      isRoot: directory === root,
      isActive: directory === activeDirectory,
      read: readOf(state, failedReads.has(directory)),
      branch: status?.current.trim() || null,
      ahead: status?.ahead ?? 0,
      behind: status?.behind ?? 0,
      files: status ? filesWithoutListedRepositories(directory, status.files, listed) : NO_FILES,
      diffStats: status?.diffStats,
    }, sameRepository);
  }), sameItems);
  const nested = repositories.filter((repository) => !repository.isRoot);
  const cleanlyRead = nested.filter((repository) => repository.read.kind === 'read');
  return {
    discovery: kept(previous?.discovery, discoveryOf(nestedRepos, completeness, searchesNested), sameDiscovery),
    rootRead: kept(previous?.rootRead, readOf(stateOf(root), failedReads.has(root)), sameRead),
    repositories,
    withFiles: kept(previous?.withFiles, repositories.filter((repository) => (
      repository.isRoot || (repository.read.kind === 'read' && repository.files.length > 0)
    )), sameItems),
    withoutChanges: kept(previous?.withoutChanges, cleanlyRead.filter((repository) => repository.files.length === 0), sameItems),
    withoutCleanRead: kept(previous?.withoutCleanRead, nested.filter((repository) => (
      repository.read.kind === 'pending' || repository.read.kind === 'failed' || repository.read.kind === 'unreadable'
    )), sameItems),
    active: repositories.find((repository) => repository.isActive) ?? null,
  };
};

export type RepositoryFileAction = 'stage' | 'unstage' | 'discard';

export const activatesRepository = (action: RepositoryFileAction): boolean => action !== 'discard';

export const countChangedFiles = ({ discovery, repositories }: Pick<ProjectRepositories, 'discovery' | 'repositories'>): number => {
  const mayHoldRepositories = discovery.kind === 'pending';
  return repositories.reduce((total, repository) => total + (
    mayHoldRepositories ? repository.files.filter((file) => !file.path.endsWith('/')).length : repository.files.length
  ), 0);
};

export const repositoriesToReadForHint = (
  root: string,
  directories: readonly string[],
  hint: { directory: string; paths?: string[] },
): string[] => {
  const hinted = normalizePath(hint.directory);
  if (!hinted) return [];
  const paths = hint.paths ?? [];
  if (paths.length > 0) {
    const owners = paths.flatMap((path) => findFileRepository(toAbsoluteFilePath(hinted, path), directories) ?? []);
    return directories.filter((directory) => owners.some((owner) => owner === directory || owner.startsWith(`${directory}/`)));
  }
  const base = normalizePath(root) ?? root;
  if (hinted !== base && !hinted.startsWith(`${base}/`)) return [];
  const owner = findFileRepository(hinted, directories);
  return directories.filter((directory) => directory === owner || directory.startsWith(`${hinted}/`));
};

export const wantsFullStatus = (
  directory: string,
  { root, activeDirectory, status }: { root: string; activeDirectory: string | null; status: GitStatus | null },
): boolean => directory === root || directory === activeDirectory || (status?.files.length ?? 0) > 0;

export const splitHintedReads = ({ root, activeDirectory, directories, hint }: {
  root: string;
  activeDirectory: string | null;
  directories: readonly string[];
  hint: { directory: string; paths?: string[] };
}) => {
  const reads = repositoriesToReadForHint(root, directories, hint);
  if (hint.paths?.length) return { atOnce: reads, sweep: [] };
  const holder = findFileRepository(normalizePath(hint.directory) ?? '', directories);
  const isAtOnce = (directory: string) => directory === root || directory === activeDirectory || directory === holder;
  return { atOnce: reads.filter(isAtOnce), sweep: reads.filter((directory) => !isAtOnce(directory)) };
};

export const SWEEP_LIMIT_MS = 60_000;

const BADGE_PAUSE_MS = 30_000;

export const sweepPauseAfter = (sweepMs: number, background: boolean): number => (
  Math.max(background ? BADGE_PAUSE_MS : 0, Math.min(4 * sweepMs, SWEEP_LIMIT_MS))
);
