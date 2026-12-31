import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path';
import { binding } from '../../native.js';
import { fingerprintRemoteUrl } from '../source-control/url-redaction.js';
import { isPlainObject } from '../shared/guards.js';
import { normalizeDiscoveryEndpoint } from './discovery-endpoint.js';
import { gitfileTarget } from './gitfile.js';
import { normalizeGitOutputPath } from './output-path.js';
import type { WorktreeBootstrapState } from './service-contracts.js';
import type { WorktreeCheckoutInspectionDeps, WorktreeRecoveryDeps } from '../../../contracts/lib/git/worktree-population-recovery.js';
export type * from '../../../contracts/lib/git/worktree-population-recovery.js';
type API = typeof import('../../../contracts/lib/git/worktree-population-recovery.js');
type State = WorktreeBootstrapState;
type Authority = { remoteName: string; endpoint: string };
const environment = binding<(env: NodeJS.ProcessEnv) => NodeJS.ProcessEnv>('git.populationEnv');
const config = binding<{
  (raw: string, mode: 'partial' | 'worktree'): boolean;
  (raw: string, mode: 'authority'): Authority;
}>('git.partialClone');
const missing = binding<(raw: string) => string[]>('git.missingObjects');
const tree = binding<(raw: string) => { modules: boolean; links: string[]; attributes: string[] } | null>('git.recoveryTree');
const same = binding<(previous: State | undefined, current: State) => boolean>('git.sameFailure');
let transfer: Parameters<API['configureWorktreeObjectTransfer']>[0] = null;
let projectCheck: Parameters<API['configureProjectWorktreeSetupCheck']>[0] = null;
export const configureWorktreeObjectTransfer: API['configureWorktreeObjectTransfer'] = callback => { transfer = callback; };
export const configureProjectWorktreeSetupCheck: API['configureProjectWorktreeSetupCheck'] = callback => { projectCheck = callback ?? null; };
const canonical = (path: string) => realpath(path).catch(() => resolve(path));
export const createProjectWorktreeSetupCheck: API['createProjectWorktreeSetupCheck'] = ({ listProjects, readProjectSetup }) => async directory => {
  const projects = await listProjects();
  const root = await canonical(directory);
  for (const project of projects) {
    const path = await canonical(project.path);
    if (path !== root && !path.startsWith(root + sep)) continue;
    const setup = await readProjectSetup(project.id);
    if (setup.setupWorktree.length || setup.personal.setupWorktree.length) return true;
  }
  return false;
};
export const WORKTREE_POPULATE_CONFIG_ARGS = [
  'core.longpaths=true', `core.hooksPath=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`, 'core.fsmonitor=false',
  'submodule.recurse=false', 'fetch.recurseSubmodules=false', 'filter.lfs.process=', 'filter.lfs.smudge=', 'filter.lfs.clean=', 'filter.lfs.required=false',
].flatMap(setting => ['-c', setting]);
export const buildWorktreeNoNetworkEnv: API['buildWorktreeNoNetworkEnv'] = async (directory, build) => environment(await build(directory));
const failed = () => Object.assign(new Error('Worktree files could not be downloaded from the partial-clone source'), { code: 'TRANSPORT_FAILED' });
function protocolOf(endpoint: string) {
  try {
    if (!/^file:\/\//i.test(endpoint)) return normalizeDiscoveryEndpoint(endpoint, { ownRemote: true }).kind;
    const url = new URL(endpoint);
    const file = decodeURIComponent(url.pathname);
    if (url.protocol === 'file:' && !url.username && !url.password && !url.search && !url.hash &&
      (!url.hostname || url.hostname === 'localhost') && /^[\x20-\x7e\u0080-\uffff]*$/.test(file) && isAbsolute(file)) return 'file';
  } catch { throw failed(); }
  throw failed();
}
const restricted = '^(core\\.(sshcommand|askpass|gitproxy|fsmonitor|hookspath)|credential(\\..*)?\\.(helper|askpass)|http(\\..*)?\\.(proxy|extraheader|cookiefile|savecookies|emptyauth|delegation|ssl.*)|remote\\..*\\.(uploadpack|proxy)|uploadpack\\..*|protocol\\..*|url\\..*\\.(insteadof|pushinsteadof)|include\\..*|includeif\\..*)$';
export const acquireMissingWorktreeObjects: API['acquireMissingWorktreeObjects'] = async (directory, deps) => {
  const env = await buildWorktreeNoNetworkEnv(directory, deps.buildGitEnv);
  const run = (args: string[]) => deps.runGitCommand(directory, args, { env, timeoutMs: 60000 });
  async function local(pattern: string, scope = '--local', names = false) {
    const result = await run(['config', scope, '--no-includes', '--null', ...names ? ['--name-only'] : [], '--get-regexp', pattern]);
    if (!result.success && result.exitCode !== 1) throw failed();
    return result.stdout;
  }
  const read = () => local('^(extensions\\.partialclone|remote\\..*\\.(promisor|partialclonefilter|url))$');
  async function inspect() {
    const result = await run(['rev-list', '--objects', '--missing=print', '--no-walk', 'HEAD']);
    if (!result.success) throw failed();
    return missing(result.stdout);
  }
  async function verify() {
    const check = async (scope: string) => {
      if ((await local(restricted, scope, true)).split('\0').some(Boolean)) throw failed();
    };
    await check('--local');
    if (config(await local('^extensions\\.worktreeconfig$'), 'worktree')) await check('--worktree');
    const rewrites = await run(['config', '--includes', '--null', '--name-only', '--get-regexp', '^url\\..*\\.(insteadof|pushinsteadof)$']);
    if (rewrites.exitCode !== 1 || rewrites.stdout) throw failed();
  }
  const initial = await read();
  if (!config(initial, 'partial')) return;
  const objectIds = await inspect();
  if (!objectIds.length) return;
  await verify();
  const { remoteName, endpoint } = config(initial, 'authority');
  const protocol = protocolOf(endpoint);
  if (!transfer) throw failed();
  const confirm = async () => {
    await verify();
    const current = config(await read(), 'authority');
    if (remoteName !== current.remoteName || endpoint !== current.endpoint) throw failed();
  };
  const fingerprint = fingerprintRemoteUrl(endpoint);
  console.info(`[git] Acquiring ${objectIds.length} promised worktree objects from ${fingerprint}`);
  const failure = await transfer({ directory, remoteName, endpoint, protocol, objectIds, confirm }).then(
    result => result.state === 'succeeded' ? null : result.error?.code ?? result.state, error => error?.code ?? 'UNKNOWN');
  if (failure) {
    console.warn(`[git] Promised worktree objects could not be acquired from ${fingerprint}: ${failure}`);
    throw failed();
  }
  if ((await inspect()).length) throw failed();
  console.info(`[git] Acquired promised worktree objects from ${fingerprint}`);
};
async function failureFile(directory: string) {
  const marker = join(directory, '.git');
  if (!(await lstat(marker)).isFile()) return null;
  const target = gitfileTarget(await readFile(marker, 'utf8'));
  if (!target) return null;
  const git = resolve(directory, target);
  const registered = resolve(git, (await readFile(join(git, 'gitdir'), 'utf8')).trim());
  return await realpath(registered) === await realpath(marker) ? join(git, 'openchamber-checkout-failure.json') : null;
}
export const recordCheckoutFailure: API['recordCheckoutFailure'] = async (directory, failedAt, hasSetupCommands) => {
  const file = await failureFile(directory);
  if (file) await writeFile(file, JSON.stringify({ failedAt, hasSetupCommands }), 'utf8');
};
async function noSetup(directory: string, failure: State) {
  try {
    const file = await failureFile(directory);
    if (!file) return false;
    const data: unknown = JSON.parse(await readFile(file, 'utf8'));
    return isPlainObject(data) && data.failedAt === failure.updatedAt && data.hasSetupCommands === false;
  } catch { return false; }
}
async function probe(directory: string, deps: WorktreeCheckoutInspectionDeps) {
  const env = await buildWorktreeNoNetworkEnv(directory, deps.buildGitEnv);
  return (...args: string[]) => deps.runGitCommand(directory, [...WORKTREE_POPULATE_CONFIG_ARGS, ...args], { env, timeoutMs: deps.gitProbeTimeoutMs });
}
export const inspectWorktreeCheckoutPhase: API['inspectWorktreeCheckoutPhase'] = async (directory, deps) => {
  const marker = await lstat(join(directory, '.git')).catch(() => null);
  if (!marker || marker.isSymbolicLink() || !(marker.isFile() || marker.isDirectory())) return 'directory-created';
  const run = await probe(directory, deps);
  const attached = await run('rev-parse', '--show-toplevel', '--is-inside-work-tree');
  const [top = '', inside = ''] = (attached.stdout || '').split(/\r?\n/);
  const root = top ? await deps.toCanonicalBootstrapStateKey(normalizeGitOutputPath(top.trim())) : '';
  const cwd = await deps.toCanonicalBootstrapStateKey(directory);
  if (!attached.success || inside.trim() !== 'true' || !root || root !== cwd) return 'directory-created';
  const [head, index, removed] = await Promise.all([
    run('rev-parse', '--verify', 'HEAD'), run('diff', '--cached', '--quiet', '--no-ext-diff', 'HEAD', '--'), run('ls-files', '--deleted', '-z'),
  ]);
  return head.success && head.stdout.trim() && index.success && removed.success && !removed.stdout ? 'git-ready' : 'directory-created';
};
async function pendingFile(file: string, shared: boolean) {
  try {
    const data: unknown = JSON.parse(await readFile(file, 'utf8'));
    if (!shared) return Array.isArray(data) && data.length > 0;
    if (!(data instanceof Object)) return true;
    return 'setupWorktree' in data && Array.isArray(data.setupWorktree) && data.setupWorktree.some(item => !!String(item || '').trim());
  } catch (error) { return !(error instanceof Error && 'code' in error && error.code === 'ENOENT'); }
}
async function pendingSetup(directory: string, deps: WorktreeRecoveryDeps) {
  const run = await probe(directory, deps);
  const listing = await run('ls-tree', '-r', '-z', 'HEAD');
  const plan = listing.success && tree(listing.stdout);
  if (!plan) return true;
  for (const link of plan.links) if (!await lstat(join(directory, link, '.git')).catch(() => null)) return true;
  if (plan.modules) {
    const status = await run('submodule', 'status', '--recursive');
    if (!status.success || status.stdout.split(/\r?\n/).some(line => line && !line.startsWith(' '))) return true;
  }
  async function grep(...args: string[]) {
    const result = await run('grep', '-q', ...args);
    return result.success || result.exitCode !== 1;
  }
  if (plan.attributes.length && await grep('filter=lfs', 'HEAD', '--', ...plan.attributes)) return true;
  if (await grep('^version https://git-lfs\\.github\\.com/spec/v1$', 'HEAD')) return true;
  const dirs = await run('rev-parse', '--git-dir', '--git-common-dir');
  const [git, common] = dirs.stdout.trim().split(/\r?\n/);
  if (!dirs.success || !git || !common) return true;
  const absolute = (path: string) => resolve(directory, normalizeGitOutputPath(path.trim()));
  const shared = absolute(common);
  for (const folder of new Set([absolute(git), shared])) {
    if (await pendingFile(join(folder, 'openchamber-carried-files.json'), false)) return true;
  }
  const primary = basename(shared) === '.git' ? dirname(shared) : null;
  for (const folder of new Set([directory, primary])) {
    if (folder && await pendingFile(join(folder, '.openchamber', 'project.json'), true)) return true;
  }
  for (const check of [projectCheck, deps.hasPendingWorktreeSetup]) {
    if (!check) continue;
    try { if (!primary || await check(primary)) return true; }
    catch { return true; }
  }
  return false;
}
const checks = new Map<string, Promise<State>>();
const retry = new Map<string, { state: State; after: number }>();
export const recoverRepairedWorktreeFailure: API['recoverRepairedWorktreeFailure'] = async (key, current, store, deps) => {
  const recover = store?.recoverFailure;
  const dispose = deps.disposeInstance;
  if (current.status !== 'failed' || current.phase !== 'directory-created' || !['UNKNOWN', 'TRANSPORT_FAILED'].includes(String(current.errorCode || '')) ||
    current.hydration || !store || !(recover instanceof Function) || !(dispose instanceof Function) ||
    deps.isRolledBackAttemptFailure(current) || await deps.hasActiveWorktreeBootstrap(key)) return current;
  const active = checks.get(key);
  if (active) return active;
  const recent = retry.get(key);
  if (recent && Date.now() < recent.after && same(recent.state, current)) return current;
  const states = deps.worktreeBootstrapState;
  const changed = () => !same(states.get(key), current);
  const task = (async () => {
    if (!await noSetup(key, current) || await inspectWorktreeCheckoutPhase(key, deps) !== 'git-ready' || await pendingSetup(key, deps)) return current;
    if (await deps.hasActiveWorktreeBootstrap(key) || changed()) return states.get(key) ?? current;
    try { await dispose(key); }
    catch (error) {
      console.warn(`Failed to release the repaired worktree ${key} from OpenCode; it stays blocked until a retry succeeds:`,
        error instanceof Error ? error.message : String(error));
      return current;
    }
    const ready = deps.createReadyState();
    let persisted: State | null;
    try { persisted = await recover(key, current, ready); }
    catch { return current; }
    if (!persisted) {
      const latest = await store.read(key).catch(() => null);
      if (latest?.status !== 'ready' || changed()) return current;
      persisted = latest;
    }
    if (changed()) return states.get(key) ?? current;
    states.set(key, persisted);
    return persisted;
  })();
  checks.set(key, task);
  try {
    const result = await task;
    if (result.status === 'ready') retry.delete(key);
    else retry.set(key, { state: current, after: Date.now() + 5000 });
    return result;
  } finally { if (checks.get(key) === task) checks.delete(key); }
};
