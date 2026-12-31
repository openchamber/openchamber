import type nodeFsPromises from 'node:fs/promises';
import type nodePath from 'node:path';
import { hasProperties, isString } from '../shared/guards.js';

const MAX_DEPTH = 3;
const MAX_LISTED_FOLDERS = 3000;
const SKIPPED_FOLDER_NAMES = new Set(['node_modules', 'dist', 'build', '.venv', 'target', '.next']);
const LINK_WITHOUT_DIRECTORY_CODES = new Set(['ENOENT', 'ENOTDIR', 'ELOOP']);

const GITDIR_LINE = /^gitdir:\s*(.+?)\s*$/m;

type Folder = { dir: string; depth: number; holdingRepository: string | null };
type FsPromises = Pick<typeof nodeFsPromises, 'realpath' | 'readdir' | 'stat' | 'readFile'>;
type PathApi = Pick<typeof nodePath, 'join' | 'dirname' | 'resolve' | 'relative' | 'sep'>;
type ReadIgnoredFolders = (repository: string) => Promise<Set<string>>;
type RepositoryKind = 'repository' | 'nested' | 'submodule';
type RepositoryRecord = { dir: string; holdingRepository: string | null };
export type GitDirectoryEntry = {
  path: string;
  kind: RepositoryKind;
  lastActivity: number | null;
};

const readCommonDirectory = async (gitDirectory: string, fsPromises: FsPromises, path: PathApi) => {
  const pointer = await fsPromises.readFile(path.join(gitDirectory, 'commondir'), 'utf8').catch(() => null);
  return pointer === null ? gitDirectory : path.resolve(gitDirectory, pointer.trim());
};

const gitDirectoryOf = async (checkout: string, fsPromises: FsPromises, path: PathApi) => {
  try {
    const realCheckout = await fsPromises.realpath(checkout);
    const dotGit = path.join(realCheckout, '.git');
    const stats = await fsPromises.stat(dotGit);
    if (stats.isDirectory()) return await fsPromises.realpath(dotGit);
    if (!stats.isFile()) return null;
    const pointer = GITDIR_LINE.exec(await fsPromises.readFile(dotGit, 'utf8'))?.[1];
    if (!pointer) return null;
    return await fsPromises.realpath(path.resolve(realCheckout, pointer));
  } catch {
    return null;
  }
};

const commonGitDirectoryOf = async (checkout: string, fsPromises: FsPromises, path: PathApi) => {
  const gitDirectory = await gitDirectoryOf(checkout, fsPromises, path);
  if (!gitDirectory) return null;
  try {
    return await fsPromises.realpath(await readCommonDirectory(gitDirectory, fsPromises, path));
  } catch {
    return null;
  }
};

const reflogActivityOf = (reflog: string): number | null => {
  let timestamp: number | null = null;
  for (const line of reflog.split(/\r?\n/)) {
    const beforeMessage = line.split('\t')[0] ?? '';
    const match = /^([0-9a-f]{40}) ([0-9a-f]{40})(?: .*)? (\d+) [+-]\d{4}$/.exec(beforeMessage);
    if (!match || match[1] === match[2]) continue;
    timestamp = Number(match[3]);
  }
  return timestamp !== null && Number.isFinite(timestamp) && timestamp > 0 ? timestamp * 1000 : null;
};

const lastActivityOf = async (gitDirectory: string, fsPromises: FsPromises, path: PathApi) => {
  const reflog = await fsPromises.readFile(path.join(gitDirectory, 'logs', 'HEAD'), 'utf8').catch(() => null);
  if (reflog !== null) {
    const timestamp = reflogActivityOf(reflog);
    if (timestamp !== null) return timestamp;
  }
  const head = await fsPromises.stat(path.join(gitDirectory, 'HEAD')).catch(() => null);
  return head && Number.isFinite(head.mtimeMs) ? head.mtimeMs : null;
};

const parseGitmodulesPaths = (text: string): Set<string> => {
  const paths = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    const value = /^\s*path\s*=\s*(.+?)\s*$/.exec(line)?.[1];
    if (!value) continue;
    const unquoted = value.startsWith('"') && value.endsWith('"') ? value.slice(1, -1) : value;
    paths.add(unquoted.normalize('NFC'));
  }
  return paths;
};

export const findGitDirectories = async ({ rootPath, fsPromises, path, readIgnoredFolders }: {
  rootPath: string;
  fsPromises: FsPromises;
  path: PathApi;
  readIgnoredFolders: ReadIgnoredFolders;
}) => {
  const repositories: RepositoryRecord[] = [];
  let rootCommonDirectory: Promise<string | null> | null = null;
  const walkedRealPaths = new Set<string>();
  let foldersLeft = MAX_LISTED_FOLDERS;
  let complete = true;
  const ignoredByRepository = new Map<string, Promise<Set<string>>>();
  const submodulePathsByRepository = new Map<string, Promise<Set<string>>>();
  const gitDirectoryByRepository = new Map<string, Promise<string | null>>();
  const ignoredFoldersOf = (repository: string) => {
    let ignored = ignoredByRepository.get(repository);
    if (!ignored) {
      ignored = readIgnoredFolders(repository);
      ignoredByRepository.set(repository, ignored);
    }
    return ignored;
  };
  const submodulePathsOf = (repository: string) => {
    let paths = submodulePathsByRepository.get(repository);
    if (!paths) {
      paths = fsPromises.readFile(path.join(repository, '.gitmodules'), 'utf8')
        .then(parseGitmodulesPaths, () => new Set<string>());
      submodulePathsByRepository.set(repository, paths);
    }
    return paths;
  };
  const resolvedGitDirectoryOf = (repository: string) => {
    let resolved = gitDirectoryByRepository.get(repository);
    if (!resolved) {
      resolved = gitDirectoryOf(repository, fsPromises, path);
      gitDirectoryByRepository.set(repository, resolved);
    }
    return resolved;
  };

  const linksToDirectory = async (linkPath: string) => {
    try {
      return (await fsPromises.stat(linkPath)).isDirectory();
    } catch (error) {
      const code = hasProperties(error) ? error.code : undefined;
      if (!isString(code) || !LINK_WITHOUT_DIRECTORY_CODES.has(code)) {
        complete = false;
      }
      return false;
    }
  };

  const listFolder = async ({ dir, depth, holdingRepository }: Folder) => {
    let dirents;
    try {
      const realPath = await fsPromises.realpath(dir);
      if (walkedRealPaths.has(realPath)) {
        return null;
      }
      walkedRealPaths.add(realPath);
      dirents = await fsPromises.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (dir === rootPath) {
        throw error;
      }
      complete = false;
      return null;
    }
    foldersLeft -= 1;

    const dotGit = dirents.find((dirent) => dirent.name === '.git');
    const isRoot = dir === rootPath;
    if (isRoot && dotGit) {
      rootCommonDirectory = commonGitDirectoryOf(dir, fsPromises, path);
    } else if (dotGit && !dotGit.isDirectory() && await isLinkedWorktreeOfRoot(dir)) {
      return null;
    }

    const isRepository = Boolean(dotGit) && !isRoot;
    const repository = dotGit ? dir : holdingRepository;
    const candidates = depth >= MAX_DEPTH ? [] : dirents.filter((dirent) => dirent !== dotGit
      && (dirent.isDirectory() || dirent.isSymbolicLink())
      && !SKIPPED_FOLDER_NAMES.has(dirent.name));
    const ignored = repository && candidates.length > 0 ? await ignoredFoldersOf(repository) : null;
    const names = [];
    for (const dirent of candidates) {
      const subfolder = path.join(dir, dirent.name);
      if (ignored?.has(path.relative(repository ?? dir, subfolder).split(path.sep).join('/').normalize('NFC'))) {
        continue;
      }
      if (dirent.isSymbolicLink() && !await linksToDirectory(subfolder)) {
        continue;
      }
      names.push(dirent.name);
    }
    const subfolders = names.sort().map((name) => ({ dir: path.join(dir, name), depth: depth + 1, holdingRepository: repository }));
    return { isRepository, subfolders };
  };

  const isLinkedWorktreeOfRoot = async (dir: string) => {
    const rootCommon = await rootCommonDirectory;
    if (!rootCommon) return false;
    return await commonGitDirectoryOf(dir, fsPromises, path) === rootCommon;
  };

  const walk = async (queue: Folder[], insideRepositories: Folder[]) => {
    let index = 0;
    for (; index < queue.length && foldersLeft > 0; index += 1) {
      const folder = queue[index];
      if (!folder) break;
      const listing = await listFolder(folder);
      if (!listing) continue;
      if (listing.isRepository) {
        repositories.push({ dir: folder.dir, holdingRepository: folder.holdingRepository });
      }
      const next = listing.isRepository ? insideRepositories : queue;
      for (const subfolder of listing.subfolders) {
        next.push(subfolder);
      }
    }
    if (index < queue.length) {
      complete = false;
    }
  };

  const insideRepositories: Folder[] = [];
  await walk([{ dir: rootPath, depth: 0, holdingRepository: null }], insideRepositories);
  await walk(insideRepositories, insideRepositories);

  const describe = async (record: RepositoryRecord, kind: RepositoryKind): Promise<GitDirectoryEntry> => {
    const gitDirectory = await resolvedGitDirectoryOf(record.dir);
    const lastActivity = gitDirectory ? await lastActivityOf(gitDirectory, fsPromises, path) : null;
    return { path: record.dir, kind, lastActivity };
  };
  const classify = async (record: RepositoryRecord): Promise<RepositoryKind> => {
    const parent = record.holdingRepository;
    if (!parent) return 'repository';
    const relative = path.relative(parent, record.dir).split(path.sep).join('/').normalize('NFC');
    if ((await submodulePathsOf(parent)).has(relative)) return 'submodule';
    const [childGitDirectory, parentGitDirectory] = await Promise.all([
      resolvedGitDirectoryOf(record.dir),
      resolvedGitDirectoryOf(parent),
    ]);
    if (childGitDirectory && parentGitDirectory) {
      const modulesPrefix = `${parentGitDirectory}${path.sep}modules${path.sep}`;
      if (childGitDirectory.startsWith(modulesPrefix)) return 'submodule';
    }
    return 'nested';
  };
  const entries = await Promise.all(repositories.map(async (record) => describe(record, await classify(record))));
  return { repositories: entries, complete };
};
