import { randomUUID } from 'node:crypto';
import { lstat, open, readFile, readlink, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join } from 'node:path';
import type { SimpleGit } from 'simple-git';
import { binding } from './native.js';
import { decodeDetectedText } from './lib/fs/text-encoding.js';
import { assertReadableCommittedSide, hasIndexEntry } from './lib/git/index-snapshot.js';
import { assertPathHasNoMergeConflict, readPathDiffShowingConflictAgainstHead } from './lib/git/conflict-diff.js';
import { literalPathspec } from './lib/git/directory-entry.js';
import { readUtf8Names } from './lib/git/output-path.js';
import { patchLinePath } from './lib/git/patch-paths.js';
import { execFileAsync } from './lib/git/reachable-disk.js';
import type { DiffOptions, PathDiffResult, SubmoduleState } from './lib/git/service-contracts.js';
import type { fileResolver } from './git-index.js';

type API = typeof import('../contracts/lib/git/service.js');
type Context = { root: string; git: SimpleGit };
type Resolve = ReturnType<typeof fileResolver>;
type File = Awaited<ReturnType<Resolve>>;
type Changes = Pick<API, 'getFileDiff' | 'getDiff' | 'getPathDiff' | 'getPathDiffs' | 'listUntrackedPaths' | 'getUntrackedDiffs' | 'applyHunk'>;
export const images = new Map([
  ['png', 'image/png'], ['jpeg', 'image/jpeg'], ['jpg', 'image/jpeg'], ['gif', 'image/gif'], ['svg', 'image/svg+xml'],
  ['webp', 'image/webp'], ['ico', 'image/x-icon'], ['bmp', 'image/bmp'], ['avif', 'image/avif'],
]);
export const documents = new Set(['docx', 'xlsx', 'pptx', 'odt', 'ods', 'odp']);
async function sniff(path: string) {
  try {
    const handle = await open(path, 'r');
    try {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(8192), 0, 8192, 0);
      return buffer.subarray(0, bytesRead).includes(0);
    } finally { await handle.close(); }
  } catch { return false; }
}
const binaryStats = (output?: string) => output?.trim().split('\n')[0]?.split('\t', 2).includes('-');
type Action = NonNullable<Parameters<API['applyHunk']>[2]>['action'];
const hunk = binding<{
  (action: Action, patch: string): string[];
  (action: Action, patch: string, current: string, path: string, file: string, parse: typeof patchLinePath): void;
}>('git.hunk');
const submodule = binding<{
  (status: string): SubmoduleState | null;
  (status: string, head: string): SubmoduleState;
}>('git.submoduleState');
const diffArgs = () => ['diff', '--no-color', '--full-index', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];
const errors = new Set(['path_not_found', 'nested_repository', 'untracked_directory']);
async function batch<T>(items: string[], concurrency: number, output: T[], read: (path: string) => Promise<T>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      output[index] = await read(items[index]!);
    }
  }));
  return output;
}
export function diffOperations(repository: (directory: string) => Promise<Context>, normalize: (directory: string) => string,
  file: Resolve, mutate: <T>(directory: string, operation: (repo: Context, cwd: string) => Promise<T>) => Promise<T>,
  { runGitCommand: run, buildGitEnv, getGitBinary }: Pick<API, 'runGitCommand' | 'buildGitEnv' | 'getGitBinary'>): Changes {
  async function untracked(root: string, path: string, lines: number) {
    const args = diffArgs();
    if (Number.isFinite(lines)) args.push(`-U${Math.max(0, lines)}`);
    const result = await run(root, [...args, '--no-index', '--', '/dev/null', path]);
    if (result.exitCode === 0 || result.exitCode === 1) return result.stdout;
    throw new Error(result.stderr || result.message || 'Failed to get untracked Git diff');
  }
  async function read({ git, root }: Context, entry: File | null, { staged, contextLines = 3, previousPath }: DiffOptions) {
    const args = diffArgs();
    if (!Number.isNaN(contextLines)) args.push(`-U${Math.max(0, contextLines)}`);
    if (staged) args.push('--cached');
    const specs = previousPath ? [literalPathspec(previousPath)] : [];
    const diff = await readPathDiffShowingConflictAgainstHead(git, args, entry ? ['--', ...specs, literalPathspec(entry.repoPath)] : []);
    if (diff.trim() || staged || !entry) return diff;
    const { repoPath, absolutePath } = entry;
    if (await git.raw(['ls-files', '--error-unmatch', '--', literalPathspec(repoPath)]).then(() => true, () => false)) return diff;
    if (!entry.isSymbolicLink) return untracked(root, repoPath, contextLines);
    return `diff --git a/${repoPath} b/${repoPath}\nnew file mode 120000\n--- /dev/null\n+++ b/${repoPath}\n@@ -0,0 +1 @@\n+${await readlink(absolutePath)}\n\\ No newline at end of file\n`;
  }
  async function state(root: string, { repoPath, absolutePath }: File) {
    const status = await run(root, ['status', '--porcelain=v2', '-z', '--', literalPathspec(repoPath)]);
    if (!status.success) throw new Error(status.message || 'Failed to read submodule status');
    const info = submodule(status.stdout) ?? submodule(status.stdout,
      (await run(root, ['rev-parse', '--verify', '--quiet', `HEAD:${repoPath}`])).stdout.trim());
    if (await lstat(join(absolutePath, '.git')).catch(() => null)) {
      const tip = await run(absolutePath, ['rev-parse', '--verify', 'HEAD']);
      if (tip.success) info.worktreeCommit = tip.stdout.trim();
    }
    return info;
  }
  async function pathDiff(repo: Context, cwd: string, options: DiffOptions) {
    const entry = await file(cwd, options.path, repo.root);
    const diff = await read(repo, entry, options);
    return { diff, submodule: entry.isSubmodule ? await state(repo.root, entry) : null };
  }
  const getDiff: API['getDiff'] = async (directory, options = {}) => {
    const repo = await repository(directory);
    return read(repo, options.path ? await file(normalize(directory), options.path, repo.root) : null, options);
  };
  async function binary(root: string, entry: File, staged: boolean) {
    if (await sniff(entry.absolutePath)) return true;
    const spec = literalPathspec(entry.repoPath);
    if (binaryStats((await run(root, ['diff', '--numstat', ...staged ? ['--cached'] : [], '--', spec])).stdout)) return true;
    if (staged || (await run(root, ['ls-files', '--error-unmatch', '--', spec])).success) return false;
    const diff = await run(root, ['diff', '--no-index', '--numstat', '--', '/dev/null', entry.repoPath]);
    return [diff.stdout, diff.stderr, diff.message].some(binaryStats);
  }
  return {
    getDiff,
    async getFileDiff(directory, { path, previousPath, staged = false } = {}) {
      if (!directory || !path) throw new Error('directory and path are required for getFileDiff');
      const { git, root } = await repository(directory);
      const entry = await file(normalize(directory), path, root);
      const { repoPath, absolutePath, isSymbolicLink } = entry;
      if (entry.isSubmodule) {
        const submodule = await state(root, entry);
        const describe = (sha: string | null) => sha ? `Subproject commit ${sha}\n` : '';
        return { original: describe(submodule.headCommit), modified: describe(staged ? submodule.indexCommit : submodule.worktreeCommit),
          path, isBinary: false, submodule };
      }
      const ext = path.split('.').at(-1)?.toLowerCase() ?? '';
      const mime = images.get(ext) ?? (documents.has(ext) ? 'application/octet-stream' : null);
      if (!mime && !isSymbolicLink && await binary(root, entry, staged)) return { original: '', modified: '', path, isBinary: true };
      const encode = (buffer: Buffer) => mime ? `data:${mime};base64,${buffer.toString('base64')}` : decodeDetectedText(buffer);
      async function version(ref: string) {
        if (!mime) return decodeDetectedText(await git.showBuffer([ref, '--']));
        const { stdout } = await execFileAsync(getGitBinary(), ['show', ref, '--'],
          { cwd: root, encoding: 'buffer', windowsHide: true, maxBuffer: 50 * 1024 * 1024 });
        return stdout.length ? encode(stdout) : '';
      }
      const old = previousPath || repoPath;
      const refs = new Set(staged ? [`HEAD:${old}`] : [`:${repoPath}`, `:${old}`, `HEAD:${old}`]);
      let original = '';
      let modified = '';
      let failure: Error | undefined;
      for (const ref of refs) {
        try {
          original = await version(ref);
          if (original || !mime) break;
        } catch (error) { failure = error instanceof Error ? error : new Error(String(error)); }
      }
      if (staged && failure) await assertReadableCommittedSide(git, old, failure);
      try {
        if (staged) modified = await version(`:${repoPath}`);
        else if (isSymbolicLink) modified = await readlink(absolutePath);
        else if ((await stat(absolutePath)).isFile()) modified = encode(await readFile(absolutePath));
      } catch (error) {
        if (staged && !await hasIndexEntry(git, repoPath)) {
          if (!failure) await assertReadableCommittedSide(git, old);
        } else if (staged || !(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
      }
      return { original: original.replaceAll('\r\n', '\n'), modified: modified.replaceAll('\r\n', '\n'), path, isBinary: false };
    },
    getPathDiff: async (directory, options = {}) => pathDiff(await repository(directory), normalize(directory), options),
    async getPathDiffs(directory, { paths = [], staged = false, contextLines = 3, concurrency = 8 } = {}) {
      if (!Array.isArray(paths) || !paths.length) return [];
      const repo = await repository(directory);
      return batch<PathDiffResult>(paths, concurrency, new Array(paths.length), async path => {
        try { return { path, ...await pathDiff(repo, normalize(directory), { path, staged, contextLines }) }; }
        catch (error) {
          const code = error instanceof Error && 'code' in error ? error.code : null;
          return { path, error: (error instanceof Error && error.message) || 'Failed to get git diff',
            code: typeof code === 'string' && errors.has(code) ? code : null };
        }
      });
    },
    async listUntrackedPaths(directory) {
      const { root } = await repository(directory);
      const result = await execFileAsync(getGitBinary(), ['ls-files', '--others', '--exclude-standard', '-z'], {
        cwd: root, env: await buildGitEnv(root), encoding: 'buffer', windowsHide: true, maxBuffer: 20 * 1024 * 1024,
      }).catch(() => null);
      return result ? readUtf8Names(result.stdout) : [];
    },
    async getUntrackedDiffs(directory, names = [], { contextLines = 3, concurrency = 8 } = {}) {
      const paths = Array.isArray(names) ? names.filter(name => typeof name === 'string' && name) : [];
      if (!paths.length) return [];
      const { root } = await repository(directory);
      return batch<string>(paths, concurrency, new Array(paths.length).fill(''), async path => {
        try { return await untracked(root, (await file(normalize(directory), path, root)).repoPath, contextLines); }
        catch { return ''; }
      });
    },
    async applyHunk(directory, name, options = {}) {
      const action = options?.action;
      const patch = options?.patch ?? '';
      const flags = hunk(action, patch);
      await mutate(directory, async ({ git, root }, cwd) => {
        const { repoPath } = await file(cwd, name, root);
        await assertPathHasNoMergeConflict(git, repoPath);
        const current = await getDiff(directory, { path: name, staged: action === 'unstage', contextLines: 3 });
        hunk(action, patch, current, repoPath, name, patchLinePath);
        const temp = join(os.tmpdir(), `openchamber-hunk-${randomUUID()}.patch`);
        await writeFile(temp, patch, { flag: 'wx', mode: 0o600 });
        try {
          const args = ['apply', ...flags];
          await git.raw([...args, '--check', temp]).catch(error => {
            const reason = error instanceof Error ? error.message.trim() : String(error);
            throw new Error(`Hunk no longer applies — refresh and try again.${reason ? `\n${reason}` : ''}`);
          });
          await git.raw([...args, temp]);
        } finally { await rm(temp, { force: true }).catch(() => undefined); }
      });
    },
  };
}
