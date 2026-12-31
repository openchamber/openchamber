import { lstat } from 'node:fs/promises';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import type { SimpleGit } from 'simple-git';
import { binding } from './native.js';
import { fileResolver } from './git-index.js';
import { documents, images } from './git-diff.js';
import { literalPathspec } from './lib/git/directory-entry.js';
import { parseRemoteBranchRef } from './lib/git/existing-branch-refs.js';
import { createRangeFileVersionsReader } from './lib/git/range-file-versions.js';
import { execFileAsync } from './lib/git/reachable-disk.js';
import { isInsideOrSameDirectory, toGitPath } from './lib/git/repository-paths.js';
import { createWorkingTreeRangeDiff } from './lib/git/working-tree-range-diff.js';
import { isUnbornHeadTarget } from './lib/git/unborn-head.js';
import type { RangeOptions } from './lib/git/service-contracts.js';

type API = typeof import('../contracts/lib/git/service.js');
type Operations = Pick<API, 'getLog' | 'getRangeFiles' | 'getRangeDiff' | 'getRangeFileVersions' | 'getCommitFiles' | 'getCommitDiff' | 'getCommitFileDiff'>;
const history = binding<(raw: string, log?: Awaited<ReturnType<SimpleGit['log']>>) => Awaited<ReturnType<API['getLog']>>>('git.history');
type RangeFile = { path: string; status: string; previousPath: string | undefined };
const changes = binding<{
  (raw: string): RangeFile[];
  (raw: string, counts: string): Awaited<ReturnType<API['getCommitFiles']>>['files'];
}>('git.changedFiles');
async function show(git: SimpleGit, hash: string) {
  if (!/^[0-9a-f]{7,64}$/i.test(hash)) throw new Error('A commit hash is required');
  const commit = await git.raw(['rev-parse', '--verify', '--end-of-options', `${hash}^{commit}`]);
  return ['show', '--format=', '--root', '--diff-merges=first-parent', '--find-renames', commit.trim()];
}
async function signature(path: string) {
  try {
    const info = await lstat(path, { bigint: true });
    return `${info.size}:${info.mtimeNs}:${info.ctimeNs}:${info.mode}:${info.ino}`;
  } catch { return 'missing'; }
}
export function rangeOperations(repository: (directory: string) => Promise<{ root: string; git: SimpleGit }>,
  normalize: (directory: string) => string, create: Parameters<typeof createWorkingTreeRangeDiff>[0],
  run: API['runGitCommand'], getGitBinary: API['getGitBinary'], resolveBase: API['resolveBaseRefForLog']): Operations {
  const working = createWorkingTreeRangeDiff(create);
  const file = fileResolver(run);
  async function context(directory: string) {
    const { root, git } = await repository(directory);
    return { git, repoRoot: root, directoryPath: normalize(directory) };
  }
  async function verify(git: SimpleGit, root: string, refs: string[]) {
    for (const ref of refs) {
      const exists = () => git.raw(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).then(text => !!text.trim(), () => false);
      if (await exists()) continue;
      const target = parseRemoteBranchRef(ref);
      if (target && target.branch !== 'HEAD' && (await git.getRemotes().catch(() => [])).some(row => row.name === target.remote)) {
        await run(root, ['fetch', '--', target.remote, `+refs/heads/${target.branch}:${target.fullRef}`],
          { network: true, timeoutMs: 30000 }).catch(() => undefined);
        if (await exists()) continue;
      }
      throw new Error(`Ref "${ref}" is not available locally. Fetch it before comparing.`);
    }
  }
  async function range(directory: string, options: RangeOptions) {
    const repo = await context(directory);
    const base = typeof options.base === 'string' && options.base.trim();
    const head = typeof options.head === 'string' && options.head.trim();
    if (!base || !head) throw new Error('base and head are required');
    await verify(repo.git, repo.repoRoot, [base, head]);
    return { repo, base, head };
  }
  return {
    async getLog(directory, options = {}) {
      const { git, repoRoot, directoryPath } = await context(directory);
      const maxCount = options.maxCount || 50;
      const limit = `--max-count=${maxCount}`;
      const format = '--pretty=format:%x1e%H%x1f%P%x1f%an%x1f%ae%x1f%ad%x1f%s';
      if (options.all) return history(await git.raw(['log', limit, '--all', '--topo-order', '--date=iso', `${format}%x1f%D`, '--shortstat']));
      const spec = options.file ? literalPathspec((await file(directoryPath, options.file, repoRoot)).repoPath) : undefined;
      const { to } = options;
      const unborn = () => isUnbornHeadTarget(args => run(repoRoot, args), to);
      if (!to && await unborn()) return history('');
      const from = await resolveBase(options.from, ref => git.raw(['rev-parse', '--verify', ref]).then(text => !!text.trim(), () => false));
      if (to) {
        const probe = await run(repoRoot, ['rev-parse', '--verify', '--quiet', '--end-of-options', `${to}^{commit}`]);
        if (!probe.success && probe.exitCode === 1) {
          if (await unborn()) return history('');
          throw Object.assign(new Error(`Revision '${to}' not found`), { code: 'revision_not_found' });
        }
        if (!probe.success) throw new Error(probe.message || 'Failed to verify revision');
      }
      const follow = spec ? ['--follow', '--', spec] : [];
      const log = to && !from ? await git.log([limit, to, ...follow]) : await git.log({ maxCount, from, to, file: spec, symmetric: false });
      const ref = from ? `${from}..${to || 'HEAD'}` : to;
      return history(await git.raw(['log', limit, '--date=iso', format, '--shortstat', ...ref ? [ref] : [], ...follow]), log);
    },
    getRangeFileVersions: createRangeFileVersionsReader({ createRepositoryGitContext: context, assertRangeRefsResolve: verify, getGitBinary }),
    async getRangeFiles(directory, options = {}) {
      const { repo, base, head } = await range(directory, options);
      const args = ['diff', '--name-status', '-z', '-C'];
      if (!options.includeWorkingTree) return changes(await repo.git.raw([...args, `${base}...${head}`, '--']));
      const { output, mergeBase } = await working(repo, base, head, args);
      return Promise.all(changes(output).map(async row => ({
        ...row, revision: `${mergeBase}:${await signature(join(repo.repoRoot, row.path))}`,
      })));
    },
    async getRangeDiff(directory, options = {}) {
      const { repo, base, head } = await range(directory, options);
      const { path, previousPath, contextLines = 3 } = options;
      const args = ['--literal-pathspecs', 'diff', '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];
      if (!Number.isNaN(contextLines)) args.push(`-U${Math.max(0, contextLines)}`);
      const paths: string[] = [];
      if (path) {
        try {
          const entry = await file(repo.directoryPath, path, repo.repoRoot);
          if (previousPath) paths.push(previousPath);
          if (entry.repoPath) paths.push(entry.repoPath);
        } catch (error) {
          if (!(error instanceof Error && 'code' in error && error.code === 'path_not_found')) throw error;
          const common = (await repo.git.raw(['merge-base', base, head])).trim();
          for (const root of new Set([repo.repoRoot, repo.directoryPath])) {
            const name = resolve(root, path);
            if (!isInsideOrSameDirectory(repo.repoRoot, name)) continue;
            const target = toGitPath(relative(repo.repoRoot, name));
            if (await repo.git.raw(['cat-file', '-e', `${common}:${target}`]).then(() => true, () => false)) {
              paths.push(target);
              break;
            }
          }
          if (!paths.length) throw error;
        }
      }
      return options.includeWorkingTree ? (await working(repo, base, head, args, paths)).output
        : repo.git.raw([...args, `${base}...${head}`, '--', ...paths]);
    },
    async getCommitDiff(directory, { hash, path, previousPath, contextLines = 3 } = {}) {
      const { git } = await repository(directory);
      const paths = [path, previousPath].flatMap(name => name ? [literalPathspec(name)] : []);
      return git.raw([...await show(git, String(hash)), '--no-color', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/',
        `-U${Math.max(0, contextLines)}`, '--', ...paths]);
    },
    async getCommitFiles(directory, hash) {
      const { git } = await repository(directory);
      const args = await show(git, String(hash));
      const [counts, names] = await Promise.all(['--numstat', '--name-status'].map(flag => git.raw([...args, flag, '-z', '--'])));
      return { files: changes(names!, counts!) };
    },
    async getCommitFileDiff(directory, hash, path, binary, previousPath) {
      if (!directory || !hash || !path) throw new Error('directory, hash, and path are required for getCommitFileDiff');
      const ext = path.split('.').at(-1)?.toLowerCase() ?? '';
      const mime = images.get(ext);
      const media = documents.has(ext) || (binary && mime);
      const empty = { original: '', modified: '', isBinary: true };
      if (binary && !media) return empty;
      const { repoRoot, directoryPath } = await context(directory);
      const names = [...new Set([repoRoot, directoryPath].map(dir => toGitPath(relative(repoRoot, resolve(dir, path)))))]
        .filter(name => name && !name.startsWith('..') && !isAbsolute(name));
      if (media) {
        const read = async (ref: string, name: string) => {
          const result = await execFileAsync(getGitBinary(), ['show', `${ref}:${name}`], {
            cwd: repoRoot, windowsHide: true, encoding: 'buffer', maxBuffer: 50 * 1024 * 1024,
          }).catch(() => null);
          return result?.stdout.length ? `data:${mime ?? 'application/octet-stream'};base64,${result.stdout.toString('base64')}` : '';
        };
        for (const name of names) {
          const old = previousPath ? toGitPath(relative(repoRoot, resolve(dirname(resolve(repoRoot, name)), relative(dirname(path), previousPath)))) : name;
          const [original, modified] = await Promise.all([read(`${hash}^`, old), read(hash, name)]);
          if (modified || (original && !previousPath)) return { original, modified, isBinary: false };
        }
        return empty;
      }
      const pair = (name: string) => Promise.all([run(repoRoot, ['show', `${hash}^:${name}`]), run(repoRoot, ['show', `${hash}:${name}`])]);
      for (const probe of [false, true]) {
        for (const name of names) {
          if (probe) {
            const found = await Promise.all([`${hash}^`, hash].map(ref => run(repoRoot, ['ls-tree', '--name-only', ref, '--', name])));
            if (!found.some(row => row.success && row.stdout.trim())) continue;
          }
          const [before, after] = await pair(name);
          if (before.success || after.success) return { original: before.success ? before.stdout : '', modified: after.success ? after.stdout : '', isBinary: false };
          if (probe) throw new Error(`Failed to read file content at commit ${hash}: ${before.stderr || after.stderr}`);
        }
      }
      throw new Error('Invalid file path');
    },
  };
}
