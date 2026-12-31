import { constants, lstat, open, realpath } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { pinCheckedOutBranch } from './checked-out-branch.js';
import { execFileAsync } from './reachable-disk.js';
import { isInsideOrSameDirectory, toGitPath } from './repository-paths.js';
import type { SimpleGit } from 'simple-git';

type Factory = typeof import('../../../contracts/lib/git/range-file-versions.js').createRangeFileVersionsReader;
const limit = 50 * 1024 * 1024;
const data = (bytes: Buffer) => `data:application/octet-stream;base64,${bytes.toString('base64')}`;
const failure = (message: string, code: string) => Object.assign(new Error(message), { code });
async function working(root: string, path: string) {
  const file = join(root, path);
  const entry = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return null;
    throw error;
  });
  if (entry?.isSymbolicLink()) throw failure('A symbolic link has no file versions to compare', 'symbolic-link');
  if (!entry?.isFile()) return '';
  const [base, target] = await Promise.all([realpath(root), realpath(file)]);
  if (!isInsideOrSameDirectory(base, target)) throw failure('This file is outside the repository', 'outside-repository');
  const handle = await open(target, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile()) return '';
    if (info.size > limit) throw failure('This file is too large to compare', 'file-too-large');
    return data(await handle.readFile());
  } finally { await handle.close(); }
}
type ReaderDependencies = Omit<Parameters<Factory>[0], 'createRepositoryGitContext'> & {
  createRepositoryGitContext(directory: string): Promise<{ directoryPath: string; repoRoot: string; git: SimpleGit }>;
};
export const createRangeFileVersionsReader = ({ createRepositoryGitContext, assertRangeRefsResolve, getGitBinary }: ReaderDependencies): ReturnType<Factory> =>
  async (directory, options = {}) => {
    const { directoryPath, repoRoot, git } = await createRepositoryGitContext(directory);
    const { path, previousPath, includeWorkingTree } = options;
    const base = String(options.base ?? '').trim();
    const head = String(options.head ?? '').trim();
    if (!base || !head || !path) throw new Error('base, head and path are required');
    await assertRangeRefsResolve(git, repoRoot, [base, head]);
    const checkout = includeWorkingTree ? await pinCheckedOutBranch(git, head) : null;
    const commit = checkout?.headCommit ?? (await git.raw(['rev-parse', '--verify', '--end-of-options', `${head}^{commit}`])).trim();
    const common = (await git.raw(['merge-base', base, commit])).trim();
    async function read(ref: string, name: string) {
      try {
        const { stdout } = await execFileAsync(getGitBinary(), ['show', `${ref}:${name}`],
          { cwd: repoRoot, encoding: 'buffer', windowsHide: true, maxBuffer: limit });
        return stdout.length ? data(stdout) : '';
      } catch { return ''; }
    }
    for (const file of new Set([resolve(repoRoot, path), resolve(directoryPath, path)])) {
      if (!isInsideOrSameDirectory(repoRoot, file)) continue;
      const name = toGitPath(relative(repoRoot, file));
      const old = previousPath ? toGitPath(relative(repoRoot, resolve(dirname(file), relative(dirname(path), previousPath)))) : name;
      const original = await read(common, old);
      const modified = checkout ? await working(repoRoot, name) : await read(commit, name);
      if (checkout) await checkout.assertUnchanged();
      if (modified || (original && !previousPath)) return { original, modified };
    }
    return { original: '', modified: '' };
  };
