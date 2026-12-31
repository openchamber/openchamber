import { worktreeOperations } from '../../git-worktrees.js';
import { indexOperations } from '../../git-index.js';
import { rangeOperations } from '../../git-range.js';
import { population } from '../../git-populate.js';
import { bootstrapOperations } from '../../git-bootstrap.js';
import { worktreeProject } from '../../git-project.js';
import { accessSync, constants, statSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { isOwnRemoteCopy } from './branch-restack.js';
import os from 'node:os';
import { delimiter, extname, join, resolve, win32 } from 'node:path';
import { binding } from '../../native.js';
import { branchBase } from '../../git-branch.js';
import { readStatus } from '../../git-status.js';
import { createSerialRefresh } from './serial-refresh.js';
import { runRepositoryProbe, rejectNoWorkTree, readPorcelainStatus } from './status-layout.js';
import { createRemoteRefRefresher } from './refresh-remote-ref.js';
import { unpushedCountCandidates } from './unpushed-count-candidates.js';
import type { BranchSummary, SimpleGit } from 'simple-git';
export { parseBranchCreationSource } from '../../git-branch.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { spawnGit } from '../git-process/index.js';
import { overlayEnvironment } from '../environment/variables.js';
import { stripAppImageLauncherEnv } from '../inherited-env.js';
import { PATHSPEC_MODE_ENV_NAMES } from './directory-entry.js';
import { existingBranchLocalRefs, cleanBranchName, assertValidBranchName } from './existing-branch-refs.js';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn, launchesFrom } from './git-launch.js';
import { withoutNoglob } from './network-env.js';
import { normalizeGitOutputPath } from './output-path.js';
import { assertLinkedRepositoryReachable, assertPathReachable, assertRepositoryReachable, directoryExists, execFileAsync } from './reachable-disk.js';
import { primaryWorktreeRootFromGitDir, unsupportedRepositoryRootReason } from './repository-root.js';
import { stripGitStartupWarnings } from './startup-warnings.js';
import { createWorktreeRegistry } from './worktree-registry.js';
import { simpleGit } from './simple-git-loader.js';
import { resolveSshAuthSock } from './ssh-auth-sock.js';
import { createStashOperations } from './stash.js';
import { readIsLinkedWorktree } from './worktree-type.js';
import type { GitCommandOptions, GitCommandResult, GitEnvironment } from './service-contracts.js';

const allowed = binding<(name: string) => string>('git.overlayAllowed');
const remotes = binding<(names: string[], listing: string) => {
  name: string; fetchUrl: string; pushUrl: string;
}[]>('git.remoteList');
export function parseRemoteListing(names: string[], listing: string) {
  return remotes(names, String(listing || ''));
}
const failure = binding<(code: unknown, killed: unknown, stdout: string, stderr: string, message: string) =>
  GitCommandResult>('git.commandFailure');
let environment: GitEnvironment | null = null;
let windowsBinary: string | undefined;

function executable(file: string) {
  try {
    if (!statSync(file).isFile()) return false;
    if (process.platform === 'win32') return ['', '.exe', '.bat', '.cmd', '.com'].includes(extname(file).toLowerCase());
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function getGitBinary() {
  const windows = process.platform === 'win32';
  if (windows && windowsBinary) return windowsBinary;
  for (const raw of [process.env.GIT_BINARY, process.env.OPENCHAMBER_GIT_BINARY]) {
    if (!raw?.trim()) continue;
    const path = raw.trim();
    const exe = path.replace(/\.(cmd|com|bat)$/i, '.exe');
    const file = exe !== path && executable(exe) ? exe : path;
    if (!executable(file)) continue;
    const binary = /[\\/]/.test(file) && !win32.isAbsolute(file) ? resolve(file) : file;
    if (windows) windowsBinary = binary;
    return binary;
  }
  if (!windows) return 'git';
  const folders = (process.env.PATH ?? '').split(delimiter).map(value => value.trim()).filter(Boolean);
  if (folders.some(dir => executable(join(dir, 'git.exe')) || executable(join(dir, 'git')))) {
    windowsBinary = 'git';
  } else {
    const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LocalAppData];
    const locations = ['Git/cmd', 'Git/bin', 'Git/mingw64/bin', 'Programs/Git/cmd', 'Programs/Git/bin'];
    const files = roots.flatMap(root => root?.trim() ? locations.map(dir => join(root.trim(), dir, 'git.exe')) : []).filter(executable);
    windowsBinary = files.find(file => /^([a-z]:)?[a-z0-9/.\\_~-]+$/i.test(file)) ?? files[0] ?? 'git.exe';
  }
  return windowsBinary;
}

export function configureGitEnvironment(runtime: GitEnvironment | null) {
  environment = runtime;
}

function directoryPath(directory: string) {
  const name = directory?.trim();
  return name === '~' ? os.homedir() : /^~[\\/]/.test(name) ? join(os.homedir(), name.slice(2)) : name;
}

export async function buildGitEnv(directory: string, withSshAgent = true) {
  const inherited = stripAppImageLauncherEnv({ ...process.env });
  const vars = directory && environment ? await environment.forDirectory(directoryPath(directory)) : null;
  const overlay = vars && Object.fromEntries(Object.entries(vars).filter(([key]) => allowed(key)));
  const env = overlay ? overlayEnvironment(inherited, overlay) : inherited;
  for (const key of Object.keys(env)) if (PATHSPEC_MODE_ENV_NAMES.has(key.toUpperCase())) delete env[key];
  if (process.platform === 'win32') env.MSYS = [env.MSYS, 'noglob'].filter(Boolean).join(' ');
  if (withSshAgent && !env.SSH_AUTH_SOCK?.trim()) {
    const socket = await resolveSshAuthSock();
    if (socket) env.SSH_AUTH_SOCK = socket;
  }
  if (env.GIT_TERMINAL_PROMPT === undefined || overlay?.GIT_TERMINAL_PROMPT !== undefined) env.GIT_TERMINAL_PROMPT = '0';
  return env;
}

const envFlags = new Map(Object.entries({
  editor: 'allowUnsafeEditor', visual: 'allowUnsafeEditor', git_editor: 'allowUnsafeEditor',
  git_sequence_editor: 'allowUnsafeEditor', git_askpass: 'allowUnsafeAskPass', ssh_askpass: 'allowUnsafeAskPass',
  git_config: 'allowUnsafeConfigPaths', git_config_global: 'allowUnsafeConfigPaths',
  git_config_system: 'allowUnsafeConfigPaths', prefix: 'allowUnsafeConfigPaths',
  git_config_parameters: 'allowUnsafeConfigEnvCount', git_config_count: 'allowUnsafeConfigEnvCount',
  git_exec_path: 'allowUnsafeExec', git_external_diff: 'allowUnsafeDiffExternal',
  git_pager: 'allowUnsafePager', pager: 'allowUnsafePager', git_proxy_command: 'allowUnsafeGitProxy',
  git_ssh: 'allowUnsafeSshCommand', git_ssh_command: 'allowUnsafeSshCommand', git_template_dir: 'allowUnsafeTemplateDir',
}));

async function client(directory: string, status = false, network = false, extra?: NodeJS.ProcessEnv) {
  await directoryReachability.assertReachable(directory);
  const env = Object.assign(await buildGitEnv(directory), extra);
  if (status) env.GIT_OPTIONAL_LOCKS = '0';
  const binary = getGitBinary();
  const unsafe: Record<string, boolean> = {};
  for (const key of Object.keys(env)) {
    const flag = envFlags.get(key.toLowerCase());
    if (flag && env[key] === process.env[key]) unsafe[flag] = true;
  }
  if (binary !== 'git' && binary !== 'git.exe') unsafe.allowUnsafeCustomBinary = true;
  const cwd = directoryPath(directory);
  if (!cwd) throw new Error('Git directory is required');
  const git = simpleGit({ baseDir: GIT_LAUNCH_DIRECTORY, binary, unsafe, allowEnvironment: Object.keys(env),
    ...(status ? { timeout: { block: 120_000 } } : {}), spawnOptions: { windowsHide: true } });
  return launchesFrom(git, cwd).env(network ? withoutNoglob(env) : env);
}

async function repository(directory: string) {
  const cwd = directoryPath(directory);
  if (!cwd) throw new Error('Git directory is required');
  const local = await client(cwd);
  const top = await local.raw(['rev-parse', '--show-toplevel']);
  const root = resolve(cwd, normalizeGitOutputPath(top.trim()));
  return { root, git: resolve(cwd) === root ? local : await client(root) };
}

export async function getRepositoryRoot(directory: string) {
  return (await repository(directory)).root;
}

export const refreshRemoteRef = createRemoteRefRefresher({
  async createRepositoryGitContext(directory) {
    const { git, root } = await repository(directory);
    return { git, repoRoot: root };
  },
  runGitCommand,
});
export async function resolveBaseRefForLog(from: string | undefined, checkRef: (name: string) => Promise<boolean>) {
  const ref = typeof from === 'string' && from.trim();
  if (!ref) return undefined;
  if (await checkRef(ref)) return ref;
  return await checkRef(`refs/remotes/origin/${ref}`) ? `origin/${ref}` : ref;
}

const defaults = binding<(raw: string) => Record<string, string>>('git.remoteDefaults');
const splitBranches = binding<(value: BranchSummary) => {
  local: string[]; remote: string[]; branches: BranchSummary['branches'];
}>('git.branchList');
const readDefaults = (git: SimpleGit) => git.raw(['for-each-ref', '--format=%(refname) %(symref)', 'refs/remotes'])
  .then(defaults).catch(() => ({}));
const heads = new Map<string, { at: number; local: string; pending: Promise<Set<string>> }>();
async function activeBranches(git: SimpleGit, directory: string, remote: string[]) {
  const available = new Map<string, Set<string>>();
  const offline = new Set<string>();
  const names = await git.getRemotes(true);
  await Promise.all(names.map(async ({ name, refs }) => {
    const key = `${directory}\0${name}\0${refs?.fetch ?? ''}`;
    const local = remote.filter(ref => ref.startsWith(`remotes/${name}/`)).join('\n');
    let cached = heads.get(key);
    if (!cached || cached.local !== local || Date.now() - cached.at >= 30_000) {
      const pending = client(directory, false, true).then(repo => repo.raw(['ls-remote', '--heads', '--', name]))
        .then(raw => new Set(raw.trim().split('\n').filter(line => line.includes('\trefs/heads/'))
          .map(line => (line.split('\t')[1] ?? '').replace('refs/heads/', ''))));
      cached = { at: Date.now(), local, pending };
      heads.set(key, cached);
    }
    try { available.set(name, await cached.pending); }
    catch {
      if (heads.get(key) === cached) heads.delete(key);
      offline.add(name);
    }
  }));
  const active = remote.filter(ref => {
    const [, name, branch] = /^remotes\/([^/]+)\/(.+)$/.exec(ref) ?? [];
    return name && branch && (offline.has(name) || available.get(name)?.has(branch));
  });
  const seen = new Set(active);
  for (const [name, list] of available) for (const branch of list) {
    const ref = `remotes/${name}/${branch}`;
    if (!seen.has(ref)) { active.push(ref); seen.add(ref); }
  }
  return active;
}
export async function getBranches(directory: string, { remote = 'local' } = {}) {
  const { git } = await repository(directory);
  const summary = await git.branch();
  const { local, remote: refs, branches } = splitBranches(summary);
  const active = remote === 'local' ? refs : await activeBranches(git, directory, refs).catch(() => refs);
  return { all: [...local, ...active], current: summary.current, branches, defaultBranches: await readDefaults(git) };
}
export async function isBranchKeptOnWorktreeRemoval(directory: string, branch: string) {
  if (branch) {
    const target = cleanBranchName(`refs/heads/${branch}`);
    const items = await registry.list(directory);
    if (items.some(row => cleanBranchName(row.branchRef?.trim() || row.branch || '') === target)) return true;
  }
  return Object.values(await readDefaults((await repository(directory)).git)).includes(branch);
}
export async function getUnpushedBranchCounts(directory: string, branches: string[]) {
  const { git } = await repository(directory);
  const counts: Record<string, number> = {};
  const names = [...new Set(Array.isArray(branches) ? branches : [])].filter(name => typeof name === 'string' && name).slice(0, 5);
  if (names.length) {
    const eligible = await unpushedCountCandidates(git);
    await Promise.all(names.map(async name => {
      if (!eligible.has(name) || name.startsWith('-')) return;
      const text = await git.raw(['rev-list', '--count', `${name}@{upstream}..${name}`]).catch(() => '');
      const count = parseInt(text.trim(), 10);
      if (Number.isFinite(count) && count > 0) counts[name] = count;
    }));
  }
  return { counts };
}
export async function createBranch(directory: string, branch: string, options: { startPoint?: string } = {}) {
  const { git } = await repository(directory);
  await git.checkoutBranch(branch, options.startPoint || 'HEAD');
  return { success: true, branch };
}
export async function deleteBranch(directory: string, name: string, options: { ifExists?: boolean; force?: unknown } = {}) {
  const { git } = await repository(directory);
  const branch = name.replace(/^refs\/heads\//, '');
  const verify = (...args: string[]) => runGitCommand(directory, args, { timeoutMs: 30_000 });
  await assertValidBranchName(branch, value => verify('check-ref-format', `refs/heads/${value}`));
  if (options.ifExists) {
    const check = await verify('show-ref', '--verify', '--quiet', `refs/heads/${branch}`);
    if (!check.success) {
      if (check.exitCode === 1 && !check.stderr.trim()) return { success: true };
      throw new Error(check.message || 'Failed to check branch before deletion');
    }
  }
  await git.raw(['branch', options.force ? '-D' : '-d', branch]);
  return { success: true };
}
export async function checkoutBranch(directory: string, name: string) {
  const { git, root } = await repository(directory);
  let branch = String(name || '').trim();
  if (!branch) throw new Error('Branch name is required');
  const has = (ref: string) => git.raw(['show-ref', '--verify', ref]).then(text => !!text.trim(), () => false);
  const ref = branch.replace(/^remotes\//, '');
  let track = false;
  if (!await has(`refs/heads/${branch}`)) {
    const remote = (await git.getRemotes()).find(item => item?.name && ref.startsWith(`${item.name}/`));
    const local = remote && ref.slice(remote.name.length + 1);
    if (remote && local && local !== 'HEAD') {
      if (!await has(`refs/remotes/${ref}`)) {
        try { await (await client(root, false, true)).fetch(remote.name, local); }
        catch (error) { throw new Error(`Failed to fetch ${local} from ${remote.name}: ${error instanceof Error ? error.message : error}`); }
        if (!await has(`refs/remotes/${ref}`)) throw new Error(`Branch ${local} no longer exists on remote ${remote.name}`);
      }
      branch = local;
      track = !await has(`refs/heads/${branch}`);
    }
  }
  if (branch.startsWith('-')) throw new Error(`Invalid branch name: ${branch}`);
  await git.raw(track ? ['checkout', '-b', branch, '--track', ref] : ['checkout', branch, '--']);
  return { success: true, branch };
}

export async function getBranchBase(directory: string, branch: string) {
  const name = String(branch || '').trim();
  if (!name) throw new Error('branch is required');
  const { root, git } = await repository(directory);
  return { base: await branchBase(git, name, args => runGitCommand(root, args)) };
}

const refresh = createSerialRefresh<boolean, Awaited<ReturnType<typeof readStatus>>>({ maxConcurrent: 4 });
export async function getStatus(directory: string, options: { mode?: string | undefined } = {}) {
  const cwd = typeof directory === 'string' && directoryPath(directory);
  if (!cwd) throw new Error('directory is required');
  return refresh.run(cwd, options.mode === 'light', async requests => {
    const run = (args: string[]) => runGitCommand(cwd, args, { timeoutMs: 30_000 });
    const missing = 'fatal: not a git repository (or any of the parent directories): .git';
    if (!await exists(cwd)) throw new Error(missing);
    await assertLinkedRepositoryReachable(cwd);
    const { result, statusLayout } = await runRepositoryProbe(run, true);
    const [gitDir = '', top = ''] = result.stdout.split(/\r?\n/).map(line => line.trim());
    if (!gitDir) await assertRepositoryReachable(cwd);
    if (!probe(result, gitDir, false, stripGitStartupWarnings(result.stderr).toLowerCase()) ||
        (result.success && unsupportedRepositoryRootReason(top))) throw new Error(missing);
    const root = top ? resolve(cwd, normalizeGitOutputPath(top)) : await getRepositoryRoot(cwd).catch(error => rejectNoWorkTree(run, error));
    return readStatus(cwd, root, await client(root, true), requests.every(Boolean), statusLayout,
      args => runGitCommand(root, args, { timeoutMs: 30_000 }), getGitBinary(), () => buildGitEnv(root));
  });
}

const summaries = binding<(output: string) => { commits: { sha: string; short: string; subject: string }[] }>('git.summaries');
const patchContains = binding<(output: string, sha: string) => boolean>('git.patchContains');
const configRetry = binding<(message: string, attempt: number) => number>('git.configRetry');

export async function getCommitSummaries(directory: string, shas: unknown) {
  const ids = Array.isArray(shas) ? shas.map(value => String(value || '').trim()).filter(Boolean) : [];
  if (!ids.length) return summaries('');
  if (ids.some(id => !/^[a-f0-9]{4,64}$/i.test(id))) throw new Error('Invalid commit SHA');
  const result = await runChecked(directory, ['show', '-s', '--format=%H%x09%h%x09%s', ...ids, '--'],
    'Failed to get commit summaries');
  return summaries(result.stdout);
}

export async function resolveWorktreeTopLevel(directory: string) {
  const result = await runGitCommand(directory, ['rev-parse', '--show-toplevel', '--show-prefix']);
  if (!result.success) return { root: directory };
  const [top = '', relative = ''] = result.stdout.split('\n');
  const root = directoryPath(normalizeGitOutputPath(top.trim())).replaceAll('\\', '/');
  return { root: root || directory, prefix: relative.trim().replace(/\/+$/, '') };
}

const linesOf = (text: string) => text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
export async function resolvePrimaryWorktreeRoot(directory: string) {
  const result = await runGitCommand(directory, ['rev-parse', '--absolute-git-dir', '--git-common-dir']);
  if (result.success) {
    const [absolute = '', common = ''] = linesOf(result.stdout);
    const path = (line: string) => directoryPath(normalizeGitOutputPath(line)).replaceAll('\\', '/');
    const root = primaryWorktreeRootFromGitDir(path(absolute)) ||
      (common && primaryWorktreeRootFromGitDir(resolve(directory, path(common)).replaceAll('\\', '/')));
    if (root) return { root };
  }
  return { root: directory };
}
export async function resolveRepositoryGitPaths(directory: string) {
  const result = await runGitCommand(directory, ['rev-parse', '--absolute-git-dir', '--path-format=absolute',
    '--git-common-dir', '--is-bare-repository']);
  if (!result.success) return { supported: false, reason: 'not-a-git-repository' } as const;
  const [git, common, bare] = linesOf(result.stdout);
  if (!git || !common || !bare) return { supported: false, reason: 'unresolved-git-directory' } as const;
  return { supported: true, gitDirectory: resolve(directory, git), commonDirectory: resolve(directory, common),
    bare: bare === 'true' } as const;
}

export async function ensureWorktreeLongpaths(directory: string) {
  const result = await runGitCommand(directory, ['config', '--get', 'core.longpaths']);
  if (result.stdout.trim().toLowerCase() !== 'true') await runGitCommand(directory, ['config', 'core.longpaths', 'true']);
}

export async function getRepositoryRemoteUrls(directory: string, planned?: { name: string; url: string }) {
  async function read(config: string[]) {
    const run = (...args: string[]) => runGitCommand(directory, [...config, ...args]);
    const [names, listing] = await Promise.all([run('remote'), run('remote', '-v')]);
    if (!names.success) return [];
    const sorted = linesOf(names.stdout).sort();
    if (listing.success) return parseRemoteListing(sorted, listing.stdout);
    const configKeys = await run('config', '--name-only', '--get-regexp', '^remote\\..*\\.url$');
    const included = configKeys.success || configKeys.exitCode === 1
      ? new Set(configKeys.stdout.split(/\r?\n/).filter(Boolean).map(key => key.slice(7, -4))) : null;
    return Promise.all(sorted.filter(name => !included || included.has(name)).map(async name => {
      const [fetch, push] = await Promise.all([run('remote', 'get-url', name), run('remote', 'get-url', '--push', name)]);
      const fetchUrl = fetch.success ? fetch.stdout.trim() : '';
      return { name, fetchUrl, pushUrl: push.success ? push.stdout.trim() : fetchUrl };
    }));
  }
  const current = await read([]);
  return !planned || current.some(remote => remote.name === planned.name) ? current :
    read(['-c', `remote.${planned.name}.url=${planned.url}`]);
}

async function commitClient(directory: string, hash: string) {
  if (typeof hash !== 'string' || !/^[0-9a-f]{7,64}$/i.test(hash)) throw new Error('Invalid commit hash');
  return (await repository(directory)).git;
}
async function applyCommit(directory: string, hash: string, revert: boolean) {
  const git = await commitClient(directory, hash);
  try {
    await git.raw(revert ? ['revert', '--no-commit', hash] : ['cherry-pick', hash]);
    return { success: true, conflict: false };
  } catch (error) {
    if (failureKind(error, revert ? 'revert' : 'cherry-pick') !== 'conflict') throw error;
    return conflicts(git);
  }
}
export async function cherryPick(directory: string, hash: string) { return applyCommit(directory, hash, false); }
export async function revertCommit(directory: string, hash: string) { return applyCommit(directory, hash, true); }

const classify = binding<(text: string, action: string) => 'success' | 'conflict' | 'skip' | 'throw'>('git.mergeFailure');
const failureKind = (error: unknown, action: string) => classify(String(error instanceof Error ? error.message : error), action);
const details = binding<(status: string, files: string, diff: string, merge: string, rebase: string, message: string) =>
  Awaited<ReturnType<typeof import('../../../contracts/lib/git/service.js').getConflictDetails>>>('git.mergeDetails');
const success = () => ({ success: true, conflict: false });
async function conflicts(git: SimpleGit) {
  const { conflicted } = await readPorcelainStatus(git).catch(() => ({ conflicted: [] }));
  return { success: false, conflict: true, conflictFiles: conflicted };
}
async function internal(root: string, git: SimpleGit, name: string) {
  const path = await git.raw(['rev-parse', '--git-path', name]);
  return resolve(root, normalizeGitOutputPath(path.trim()));
}
export async function getConflictDetails(directory: string) {
  const { git, root } = await repository(directory);
  const read = (...args: string[]) => git.raw(args).catch(() => '');
  const status = await read('status', '--porcelain');
  const files = await read('diff', '--name-only', '-z', '--diff-filter=U');
  const diff = await read('diff', '--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/');
  const head = async (name: string) => (await read('rev-parse', '--verify', '--quiet', name)).trim();
  const merge = await head('MERGE_HEAD');
  const rebase = merge ? '' : await head('REBASE_HEAD');
  const message = merge ? await internal(root, git, 'MERGE_MSG').then(path => readFile(path, 'utf8')).catch(() => '') : '';
  return details(status, files, diff, merge, rebase, message);
}
export async function abortMerge(directory: string) {
  const { git } = await repository(directory);
  await git.merge(['--abort']);
  return { success: true };
}
export async function abortRebase(directory: string) {
  const { git } = await repository(directory);
  await git.rebase(['--abort']);
  return { success: true };
}
export async function merge(directory: string, { branch }: { branch?: string } = {}) {
  const { git } = await repository(directory);
  if (!branch) throw new Error('branch parameter is required for merge');
  try { await git.merge([branch]); return success(); }
  catch (error) {
    if (failureKind(error, 'merge') === 'conflict') return conflicts(git);
    throw error;
  }
}
export async function continueMerge(directory: string) {
  const { git } = await repository(directory);
  try {
    const { conflicted } = await readPorcelainStatus(git);
    if (conflicted.length) return { success: false, conflict: true, conflictFiles: conflicted };
    await git.commit([], { '--no-edit': null });
    return success();
  } catch (error) {
    const kind = failureKind(error, 'continue-merge');
    if (kind === 'success') return success();
    if (kind === 'conflict') return conflicts(git);
    throw error;
  }
}
async function rebaseMarker(root: string, git: SimpleGit) {
  for (const name of ['rebase-merge', 'rebase-apply']) {
    const path = await internal(root, git, name).catch(() => null);
    if (path && await stat(path).catch(() => null)) return join(path, 'openchamber-parent.json');
  }
  return null;
}
async function rebaseParent(root: string, git: SimpleGit, onto: string) {
  const head = await runGitCommand(root, ['rev-parse', '--symbolic-full-name', 'HEAD']);
  if (!head.success || !head.stdout.trim().startsWith('refs/heads/')) return null;
  const branch = head.stdout.trim().slice(11);
  const ref = (await git.raw(['rev-parse', '--symbolic-full-name', onto])).trim();
  if (ref.startsWith('refs/heads/')) return { branch, parent: ref.slice(11) };
  if (!ref.startsWith('refs/remotes/') || await isOwnRemoteCopy(git, ref, branch)) return null;
  const name = ref.slice(13);
  const remote = linesOf(await git.raw(['remote'])).filter(item => name.startsWith(`${item}/`)).sort((a, b) => b.length - a.length)[0];
  return remote ? { branch, parent: name.slice(remote.length + 1) } : null;
}
async function recordParent(root: string, data: unknown) {
  if (!data || typeof data !== 'object' || !('branch' in data) || !('parent' in data) || !data.branch || !data.parent) return;
  const branch = String(data.branch);
  const parent = String(data.parent);
  if (parent !== branch) await runGitCommand(root, ['config', `branch.${branch}.gh-merge-base`, parent]);
}
export async function rebase(directory: string, { onto }: { onto?: string } = {}) {
  const { git, root } = await repository(directory);
  if (!onto) throw new Error('onto parameter is required for rebase');
  const data = await rebaseParent(root, git, onto).catch(() => null);
  try {
    await git.rebase([onto]);
    await recordParent(root, data);
    return success();
  } catch (error) {
    if (failureKind(error, 'rebase') !== 'conflict') throw error;
    const marker = data && await rebaseMarker(root, git);
    if (marker) await writeFile(marker, JSON.stringify(data)).catch(() => {});
    return conflicts(git);
  }
}
export async function continueRebase(directory: string) {
  const { git, root } = await repository(directory);
  const marker = await rebaseMarker(root, git);
  const data: unknown = marker && await readFile(marker, 'utf8').then(JSON.parse).catch(() => null);
  async function step(option: string) {
    const env = { ...await buildGitEnv(root), GIT_EDITOR: 'true' };
    const result = await runGitCommand(root, ['rebase', option], { env });
    if (!result.success) throw new Error(result.message || 'Git command failed');
  }
  try { await step('--continue'); }
  catch (error) {
    const kind = failureKind(error, 'continue-rebase');
    if (kind === 'conflict') return conflicts(git);
    if (kind !== 'skip') throw error;
    try { await step('--skip'); }
    catch {
      const result = await conflicts(git);
      if (result.conflictFiles.length) return result;
    }
  }
  if (data && !await rebaseMarker(root, git)) await recordParent(root, data);
  return success();
}
export async function checkoutCommit(directory: string, hash: string) {
  const git = await commitClient(directory, hash);
  try {
    await git.checkout(hash);
    return { success: true };
  } catch (error) {
    console.error('Failed to checkout commit:', error);
    throw error;
  }
}
export async function resetToCommit(directory: string, hash: string, mode: string, force = false) {
  const git = await commitClient(directory, hash);
  if (mode === 'hard' && !force && !(await git.status()).isClean()) {
    throw new Error('Cannot hard reset: uncommitted changes in working tree. Stash or commit first, or use force.');
  }
  try {
    await git.raw(['reset', `--${mode}`, hash]);
    return { success: true };
  } catch (error) {
    console.error('Failed to reset to commit:', error);
    throw error;
  }
}

export async function isExistingBranchAvailableLocally(directory: string, branch: string) {
  for (const ref of existingBranchLocalRefs(branch)) {
    const result = await runGitCommand(directory, ['show-ref', '--verify', '--quiet', ref]);
    if (result.success) return true;
  }
  return false;
}

export async function getCheckedOutBranch(directory: string) {
  const cwd = directoryPath(directory);
  if (!cwd) throw new Error('directory is required to read the checked-out branch');
  const result = await runGitCommand(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  if (result.success) return result.stdout.trim();
  if ((result.exitCode === 1 && !result.stderr.trim()) || /not a git repository/i.test(result.message ?? '')) {
    await assertRepositoryReachable(cwd);
    return '';
  }
  throw new Error(result.message || 'Failed to read the checked-out branch');
}

export async function getTrackingBranch(directory: string) {
  const cwd = directoryPath(directory);
  if (!cwd) return null;
  const result = await runGitCommand(cwd, ['symbolic-ref', '--quiet', 'HEAD']);
  const name = result.stdout.trim();
  if (!result.success || !name.startsWith('refs/heads/')) return null;
  const upstream = await runGitCommand(cwd, ['for-each-ref', '--format=%(upstream:short)', name]);
  return upstream.success && upstream.stdout.trim() || null;
}

export async function getPathsWithoutChanges(directory: string, paths: string[]) {
  const clean: string[] = [];
  for (const file of paths) {
    const result = await runGitCommand(directory, ['--literal-pathspecs', 'status', '--porcelain', '--untracked-files=all', '--', file]);
    if (!result.success || !result.stdout.trim()) clean.push(file);
  }
  return clean;
}

export async function isAncestorOfHead(directory: string, sha: string) {
  const cwd = directoryPath(directory);
  if (!cwd || typeof sha !== 'string' || !/^[a-f0-9]{7,64}$/i.test(sha.trim())) return false;
  return (await runGitCommand(cwd, ['merge-base', '--is-ancestor', sha.trim(), 'HEAD'])).success;
}

export async function isPatchEquivalentOfHead(directory: string, sha: string) {
  const cwd = directoryPath(directory);
  const id = String(sha ?? '').trim();
  if (!cwd || !/^[a-f0-9]{7,64}$/i.test(id)) return false;
  const result = await runGitCommand(cwd, ['cherry', 'HEAD', id, `${id}^`], { timeoutMs: 5000 });
  return result.success && patchContains(result.stdout, id);
}

export async function readGitConfigValue(directory: string, key: string) {
  const result = await runGitCommand(directory, ['config', '--get', key]);
  return result.success ? result.stdout.replace(/\r?\n$/, '') : '';
}

export async function writeGitConfigValue(directory: string, key: string, value: string) {
  const args = value ? ['config', key, value] : ['config', '--unset', key];
  for (let attempt = 0; ; attempt++) {
    const result = await runGitCommand(directory, args);
    if (result.success) return;
    const delay = configRetry(`${result.message}\n${result.stderr}`, attempt);
    if (delay) {
      await new Promise(done => setTimeout(done, delay));
      continue;
    }
    if (value) throw new Error(result.message || `Failed to write ${key}`);
    if (result.exitCode === 5) return;
    throw new Error(`Failed to clear ${key}`);
  }
}

export async function removeRemote(directory: string, { remote }: { remote?: string } = {}) {
  const name = String(remote || '').trim();
  if (!name) throw new Error('remote is required to remove a remote');
  if (name === 'origin') throw new Error('Cannot remove origin remote');
  const { git } = await repository(directory);
  try {
    await git.raw(['remote', 'remove', '--', name]);
    return { success: true };
  } catch (error) {
    console.error('Failed to remove remote:', error);
    throw error;
  }
}

const probe = binding<(result: GitCommandResult, gitDir: string, strict: boolean, stderr: string) =>
  boolean | string>('git.repoAnswer');
const warned = new Set<string>();
async function exists(cwd: string) {
  if (!cwd) return false;
  if (await directoryExists(cwd)) return true;
  await assertPathReachable(resolve(cwd));
  return false;
}

export async function isGitRepository(directory: string, settings?: { strict?: boolean; failOnGitError?: boolean }) {
  const { strict = false, failOnGitError = strict } = settings ?? {};
  const cwd = directoryPath(directory);
  if (!await exists(cwd)) {
    if (strict) throw new Error('Project directory does not exist or is inaccessible');
    return false;
  }
  await assertLinkedRepositoryReachable(cwd);
  const options: GitCommandOptions = { timeoutMs: 30000 };
  if (failOnGitError) {
    options.env = { ...await buildGitEnv(cwd), LC_ALL: 'C', GIT_TRACE: '0', GIT_TRACE2: '0',
      GIT_TRACE2_EVENT: '0', GIT_TRACE2_PERF: '0', GIT_TRACE_PERFORMANCE: '0' };
  }
  const result = await runGitCommand(cwd, ['rev-parse', '--git-dir', '--show-toplevel'], options);
  const [gitDir = '', top = ''] = result.stdout.split(/\r?\n/).map(line => line.trim());
  if (!gitDir) await assertRepositoryReachable(cwd);
  const verdict = probe(result, gitDir, failOnGitError, stripGitStartupWarnings(result.stderr).toLowerCase());
  if (typeof verdict === 'string') throw Object.assign(new Error(verdict), { code: 'GIT_REPOSITORY_UNREADABLE' });
  if (!verdict || !result.success) return verdict;
  const reason = unsupportedRepositoryRootReason(top);
  if (reason && !warned.has(top)) {
    warned.add(top);
    console.warn(`[git] Ignoring repository rooted at ${top} (${reason}): Git features are disabled for ${cwd}`);
  }
  return !reason;
}

async function runChecked(directory: string, args: string[], fallback: string) {
  const result = await runGitCommand(directory, args);
  if (!result.success) throw new Error(result.message || fallback || 'Git command failed');
  return result;
}
const registry = createWorktreeRegistry(runChecked);
const bootstrap = bootstrapOperations({ buildGitEnv, runGitCommand }, directoryPath);
const project = worktreeProject(runGitCommand, runChecked, directoryPath, registry, bootstrap, buildGitEnv);
export const { previewWorktreeCreate, validateWorktreeCreate, teardownWorktree } = project;
export const { getWorktreeBootstrapStatus, getWorktreeBootstrapGateStatus, completeWorktreeCheckoutHydration,
  waitForActiveWorktreeBootstrap, waitForWorktreeRemoval } = bootstrap.operations;
export const populateWorktreeWithLockRecovery = population({ runGitCommand, buildGitEnv, ensureWorktreeLongpaths });
export const { getLog, getRangeDiff, getRangeFiles, getRangeFileVersions, getCommitFiles, getCommitDiff, getCommitFileDiff } =
  rangeOperations(repository, directoryPath, (dir, options) => client(dir, false, false, options?.extraEnv), runGitCommand, getGitBinary, resolveBaseRefForLog);
export const { stageFiles, unstageFiles, commit, stashPush, revertFile, getDiff, getFileDiff, getPathDiff, getPathDiffs,
  listUntrackedPaths, getUntrackedDiffs, applyHunk } = indexOperations(repository, directoryPath, runGitCommand, buildGitEnv, getGitBinary);
export const {
  computeIntegratePlan, getIntegrateConflictDetails, isIntegrateInProgress, canonicalizeWorktreeState, configureRepositoryTransport, inspectContributorCheckoutActions,
  integrateWorktreeCommits, abortIntegrate, continueIntegrate, listIntegrateConflicts,
  toTaskTitle, subscribeWorktreeTopologyChanges, observeWorktreeTopology,
  isWorktreeDirectoryPinned, setWorktreePinned, setWorktreeTaskTitle, seedBranchTaskTitle,
  markGeneratedBranchName, readRenameableGeneratedBranch, renameBranch, renameGeneratedWorktreeBranch,
  getWorktrees, snapshotWorktree, validateWorktreeDirectory, listWorktreeArchives, deleteWorktreeArchive, removeWorktree, createWorktree, archiveWorktree, restoreWorktreeArchive,
} = worktreeOperations({ directoryPath, repository, registry, exists, runChecked, runGitCommand, readGitConfigValue,
  lifecycle: { project, bootstrap, isBranchKeptOnWorktreeRemoval, getStatus, populateWorktreeWithLockRecovery, getGitBinary },
  writeGitConfigValue, getRepositoryRoot, isGitRepository, buildGitEnv, resolvePrimaryWorktreeRoot });
export const { listStashes, listStashesWithActions, countStashFiles, stashApply, stashDrop, stashPop } =
  createStashOperations(repository, async (directory, args) => {
    await directoryReachability.assertReachable(directory);
    return spawnGit(getGitBinary(), gitArgsIn(directory, args), {
      cwd: GIT_LAUNCH_DIRECTORY, env: await buildGitEnv(directory),
    });
  });

export async function isLinkedWorktree(directory: string) {
  const git = await client(directory);
  try {
    return await readIsLinkedWorktree(resolve(directoryPath(directory)), args => git.raw(args));
  } catch (error) {
    console.error('Failed to determine worktree type:', error);
    return false;
  }
}

export async function getRemoteUrl(directory: string, remote = 'origin') {
  const git = await client(directory);
  try {
    return (await git.remote(['get-url', '--', remote]))?.trim() || null;
  } catch {
    return null;
  }
}

export async function getRemotes(directory: string) {
  const { git } = await repository(directory);
  try {
    return (await git.getRemotes(true)).map(({ name, refs }) => ({ name, fetchUrl: refs.fetch, pushUrl: refs.push }));
  } catch (error) {
    if (/not a git repository/i.test(String(error))) {
      await assertRepositoryReachable(directory);
      return [];
    }
    console.error('Failed to get remotes:', error);
    throw error;
  }
}

async function identity(directory: string, global: boolean) {
  const git = await client(directory);
  const read = async (key: string) => {
    const local = global ? null : await git.getConfig(key, 'local').catch(() => null);
    return local?.value || (await git.getConfig(key, 'global').catch(() => null))?.value || null;
  };
  const [userName, userEmail, sshCommand] = await Promise.all(['user.name', 'user.email', 'core.sshCommand'].map(read));
  return { userName, userEmail, sshCommand };
}

export function getGlobalIdentity() { return identity(os.homedir(), true); }
export function getCurrentIdentity(directory: string) { return identity(directory, false); }
export async function clearLocalIdentity(directory: string) {
  const cwd = directoryPath(directory);
  for (const key of ['user.name', 'user.email', 'user.signingkey', 'commit.gpgsign', 'gpg.format']) {
    const result = await runGitCommand(cwd, ['config', '--local', '--unset-all', key]);
    if (!result.success && result.exitCode !== 5) throw new Error(result.stderr.trim() || `Failed to clear ${key}`);
  }
  return true;
}
export async function setLocalIdentity(directory: string, profile: {
  userName: string; userEmail: string; signCommits?: unknown; signingKey?: unknown;
}) {
  const git = await client(directory);
  const set = (key: string, value: string) => git.addConfig(key, value, false, 'local');
  try {
    await set('user.name', profile.userName);
    await set('user.email', profile.userEmail);
    if (profile.signCommits === true && typeof profile.signingKey === 'string' && profile.signingKey.trim()) {
      await set('gpg.format', 'ssh');
      await set('user.signingkey', profile.signingKey.trim());
      await set('commit.gpgsign', 'true');
    }
    return true;
  } catch (error) {
    console.error('Failed to set Git identity:', error);
    throw error;
  }
}

export async function hasLocalIdentity(directory: string) {
  const git = await client(directory);
  const read = async (key: string) => (await git.getConfig(key, 'local').catch(() => null))?.value?.trim();
  return Boolean(await read('user.name') && await read('user.email'));
}

export async function runGitCommand(cwd: string, args: string[], {
  env, timeoutMs = 0, input, indexFile, local = false, network = false, signal,
}: GitCommandOptions = {}): Promise<GitCommandResult> {
  const deadline = Date.now() + timeoutMs;
  try {
    await directoryReachability.assertReachable(cwd);
    const base = env || await buildGitEnv(cwd, !local);
    const variables = network ? withoutNoglob(base) : base;
    const { stdout, stderr } = await execFileAsync(getGitBinary(), args, {
      cwd, signal, windowsHide: true, maxBuffer: 20 * 1024 * 1024,
      env: indexFile === undefined ? variables : { ...variables, GIT_INDEX_FILE: indexFile },
      ...(input === undefined ? {} : { input }),
      ...(timeoutMs > 0 ? { deadline, killSignal: 'SIGKILL' } : {}),
    });
    return { success: true, exitCode: 0, stdout: String(stdout || ''), stderr: String(stderr || '') };
  } catch (error) {
    const fields = error && typeof error === 'object' ? error : {};
    return failure('code' in fields ? fields.code : undefined, 'killed' in fields ? fields.killed : undefined,
      String(('stdout' in fields && fields.stdout) || ''), String(('stderr' in fields && fields.stderr) || ''),
      String(('message' in fields && fields.message) || (error ?? '')));
  }
}
