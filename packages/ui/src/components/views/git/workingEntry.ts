export type WorkingSection = 'staged' | 'unstaged';

export type WorkingEntry = {
  repository: string;
  section: WorkingSection;
  path: string;
};

const SECTIONS: readonly WorkingSection[] = ['staged', 'unstaged'];

export const workingSectionId = (repository: string, section: WorkingSection): string => (
  `${section}:${repository.length}:${repository}`
);

export const sectionEntryKey = (sectionId: string, path: string): string => `${sectionId}:${path}`;

export const workingEntryKey = ({ repository, section, path }: WorkingEntry): string => (
  sectionEntryKey(workingSectionId(repository, section), path)
);

export const workingFileHeaderTestId = (path: string, staged: boolean): string => (
  `git-file-header-${staged ? 'staged' : 'unstaged'}-${path}`
);

export const parseWorkingEntryKey = (key: string): WorkingEntry | null => {
  const section = SECTIONS.find((candidate) => key.startsWith(`${candidate}:`));
  if (!section) return null;
  const lengthStart = section.length + 1;
  const lengthEnd = key.indexOf(':', lengthStart);
  if (lengthEnd <= lengthStart) return null;
  const length = Number(key.slice(lengthStart, lengthEnd));
  const repositoryEnd = lengthEnd + 1 + length;
  if (!Number.isInteger(length) || key[repositoryEnd] !== ':') return null;
  return { repository: key.slice(lengthEnd + 1, repositoryEnd), section, path: key.slice(repositoryEnd + 1) };
};

export const sameWorkingEntry = (first: WorkingEntry | null, second: WorkingEntry | null): boolean => (
  first === second || (first !== null && second !== null
    && first.repository === second.repository && first.section === second.section && first.path === second.path)
);

export type RepositoryPaths = ReadonlyMap<string, ReadonlySet<string>>;

const NO_PATHS: ReadonlySet<string> = new Set();

export const pathsOf = (marked: RepositoryPaths, repository: string): ReadonlySet<string> => marked.get(repository) ?? NO_PATHS;

export const withPaths = (marked: RepositoryPaths, repository: string, paths: readonly string[]): RepositoryPaths => {
  const next = new Map(marked);
  next.set(repository, new Set([...pathsOf(marked, repository), ...paths]));
  return next;
};

export const withoutPaths = (marked: RepositoryPaths, repository: string, paths: readonly string[]): RepositoryPaths => {
  const left = new Set(pathsOf(marked, repository));
  paths.forEach((path) => left.delete(path));
  const next = new Map(marked);
  if (left.size > 0) next.set(repository, left);
  else next.delete(repository);
  return next;
};
