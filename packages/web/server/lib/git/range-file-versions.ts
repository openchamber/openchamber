import fs from 'node:fs';
import path from 'node:path';
import type { SimpleGit } from 'simple-git';
import { pinCheckedOutBranch } from './checked-out-branch.js';
import { execFileAsync } from './reachable-disk.js';
import { isInsideOrSameDirectory, toGitPath } from './repository-paths.js';
import type { RangeOptions, RepositoryGitContext } from './service-contracts.js';

const fsp = fs.promises;
const MAX_FILE_VERSION_BYTES = 50 * 1024 * 1024;

const unservedFileVersion = (message: string, code: string) => Object.assign(new Error(message), { code });

async function readWorkingFileVersion(repoRoot: string, repoPath: string) {
  const absolutePath = path.join(repoRoot, repoPath);
  const entry = await fsp.lstat(absolutePath).catch((error: NodeJS.ErrnoException) => {
    if (['ENOENT', 'ENOTDIR'].includes(String(error.code))) return null;
    throw error;
  });
  if (entry?.isSymbolicLink()) throw unservedFileVersion('A symbolic link has no file versions to compare', 'symbolic-link');
  if (!entry?.isFile()) return '';
  const [realRoot, realPath] = await Promise.all([fsp.realpath(repoRoot), fsp.realpath(absolutePath)]);
  if (!isInsideOrSameDirectory(realRoot, realPath)) throw unservedFileVersion('This file is outside the repository', 'outside-repository');
  const handle = await fsp.open(realPath, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) return '';
    if (stat.size > MAX_FILE_VERSION_BYTES) throw unservedFileVersion('This file is too large to compare', 'file-too-large');
    const bytes = await handle.readFile();
    return `data:application/octet-stream;base64,${bytes.toString('base64')}`;
  } finally {
    await handle.close();
  }
}

interface RangeFileVersionsDeps {
  createRepositoryGitContext: (directory: string) => Promise<RepositoryGitContext & { directoryPath: string }>;
  assertRangeRefsResolve: (git: SimpleGit, repoRoot: string, refs: string[]) => Promise<void>;
  getGitBinary: () => string;
}

export function createRangeFileVersionsReader({ createRepositoryGitContext, assertRangeRefsResolve, getGitBinary }: RangeFileVersionsDeps) {
  return async function getRangeFileVersions(directory: string, { base, head, path: filePath, previousPath, includeWorkingTree = false }: RangeOptions = {}) {
    const { directoryPath, repoRoot, git } = await createRepositoryGitContext(directory);
    const baseRef = String(base ?? '').trim();
    const headRef = String(head ?? '').trim();
    if (!baseRef || !headRef || !filePath) throw new Error('base, head and path are required');
    await assertRangeRefsResolve(git, repoRoot, [baseRef, headRef]);
    const checkout = includeWorkingTree ? await pinCheckedOutBranch(git, headRef) : null;
    const headCommit = checkout?.headCommit ?? (await git.raw(['rev-parse', '--verify', '--end-of-options', `${headRef}^{commit}`])).trim();
    const mergeBase = (await git.raw(['merge-base', baseRef, headCommit])).trim();
    const absolutePath = path.resolve(directoryPath, filePath);
    const candidates = new Set([path.resolve(repoRoot, filePath), absolutePath]);
    const repoPaths = Array.from(candidates)
      .filter((candidate) => isInsideOrSameDirectory(repoRoot, candidate))
      .map((candidate) => toGitPath(path.relative(repoRoot, candidate)));
    const readRevision = async (revision: string, repoPath: string) => {
      try {
        const { stdout } = await execFileAsync(getGitBinary(), ['show', `${revision}:${repoPath}`], {
          cwd: repoRoot,
          encoding: 'buffer',
          windowsHide: true,
          maxBuffer: MAX_FILE_VERSION_BYTES,
        });
        return stdout.length > 0 ? `data:application/octet-stream;base64,${stdout.toString('base64')}` : '';
      } catch {
        return '';
      }
    };
    for (const repoPath of repoPaths) {
      const basePath = previousPath ? toGitPath(path.relative(repoRoot, path.resolve(path.dirname(path.join(repoRoot, repoPath)), path.relative(path.dirname(filePath), previousPath)))) : repoPath;
      const original = await readRevision(mergeBase, basePath);
      let modified = '';
      if (checkout) {
        modified = await readWorkingFileVersion(repoRoot, repoPath);
        await checkout.assertUnchanged();
      } else {
        modified = await readRevision(headCommit, repoPath);
      }
      if (modified || (original && !previousPath)) return { original, modified };
    }
    return { original: '', modified: '' };
  }
}
