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

const readCommonDirectory = async (gitDirectory: string, fsPromises: FsPromises, path: PathApi) => {
  const pointer = await fsPromises.readFile(path.join(gitDirectory, 'commondir'), 'utf8').catch(() => null);
  return pointer === null ? gitDirectory : path.resolve(gitDirectory, pointer.trim());
};

const commonGitDirectoryOf = async (checkout: string, fsPromises: FsPromises, path: PathApi) => {
  try {
    const realCheckout = await fsPromises.realpath(checkout);
    const dotGit = path.join(realCheckout, '.git');
    let gitDirectory = dotGit;
    if ((await fsPromises.stat(dotGit)).isFile()) {
      const pointer = GITDIR_LINE.exec(await fsPromises.readFile(dotGit, 'utf8'))?.[1];
      if (!pointer) return null;
      gitDirectory = path.resolve(realCheckout, pointer);
    }
    return await fsPromises.realpath(await readCommonDirectory(await fsPromises.realpath(gitDirectory), fsPromises, path));
  } catch {
    return null;
  }
};

export const findGitDirectories = async ({ rootPath, fsPromises, path, readIgnoredFolders }: {
  rootPath: string;
  fsPromises: FsPromises;
  path: PathApi;
  readIgnoredFolders: ReadIgnoredFolders;
}) => {
  const repositories: string[] = [];
  let rootCommonDirectory: Promise<string | null> | null = null;
  const walkedRealPaths = new Set<string>();
  let foldersLeft = MAX_LISTED_FOLDERS;
  let complete = true;
  const ignoredByRepository = new Map<string, Promise<Set<string>>>();
  const ignoredFoldersOf = (repository: string) => {
    let ignored = ignoredByRepository.get(repository);
    if (!ignored) {
      ignored = readIgnoredFolders(repository);
      ignoredByRepository.set(repository, ignored);
    }
    return ignored;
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
        repositories.push(folder.dir);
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
  return { repositories, complete };
};
