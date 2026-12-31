import { realpath, rm } from 'node:fs/promises';
import { basename, join, normalize, resolve, sep } from 'node:path';
import { WORKTREE_ARCHIVE_REF_PREFIX, assertWorktreeArchiveId, parseWorktreeArchiveMessage } from './lib/git/worktree-archive-record.js';
import type { SimpleGit } from 'simple-git';
import { binding } from './native.js';
import { directoryReachability } from './lib/directory-reachability/index.js';
import { cleanBranchName } from './lib/git/existing-branch-refs.js';
import { assertLinkedRepositoryReachable, assertRepositoryReachable, directoryExists } from './lib/git/reachable-disk.js';
import type { GitCommandResult, WorktreeEntry } from './lib/git/service-contracts.js';
import type { createWorktreeRegistry } from './lib/git/worktree-registry.js';
import { createIntegrateCheckouts, flagIntegrateCheckouts } from './lib/git/integrate-checkouts.js';
import { createIntegration, normalizeIntegrateBranch } from './lib/git/integrate.js';
import { createIntegratePublisher } from './lib/git/integrate-publish.js';
import type { IntegratePlanInput } from './lib/git/service-contracts.js';
import { readBranchAfterRebaseOrBisect, readBranchConfigRecords, readWorktreeOwnBranches } from './lib/git/worktree-branch.js';
import { readWorktreeTopologyFingerprint } from './lib/git/worktree-fingerprint.js';
import { createWorktreeSnapshots } from './lib/git/worktree-snapshot.js';
import { worktreeRemoval } from './git-remove.js';
import { createWorktreeOperation } from './git-create.js';
import { inspectWorktree } from './git-inspect.js';
import { archiveOperations } from './git-archive.js';

type Service = typeof import('./lib/git/service.js');
type Dependencies = Pick<Service, 'resolvePrimaryWorktreeRoot' | 'buildGitEnv' | 'runGitCommand' | 'readGitConfigValue' | 'writeGitConfigValue' | 'getRepositoryRoot' | 'isGitRepository'> & {
  lifecycle: Pick<Parameters<typeof archiveOperations>[0], 'project' | 'bootstrap' | 'isBranchKeptOnWorktreeRemoval' | 'getStatus' | 'populateWorktreeWithLockRecovery' | 'getGitBinary'>;
  directoryPath(directory: string): string;
  repository(directory: string): Promise<{ root: string; git: SimpleGit }>;
  registry: ReturnType<typeof createWorktreeRegistry>;
  exists(directory: string): Promise<boolean>;
  runChecked(directory: string, args: string[], fallback: string): Promise<GitCommandResult>;
};
type WorktreeApi = typeof import('../contracts/lib/git/service.js');
type Operations = Pick<WorktreeApi,
  'removeWorktree' | 'createWorktree' | 'archiveWorktree' | 'restoreWorktreeArchive' |
  'canonicalizeWorktreeState' | 'configureRepositoryTransport' | 'inspectContributorCheckoutActions' |
  'computeIntegratePlan' | 'getIntegrateConflictDetails' | 'isIntegrateInProgress' | 'integrateWorktreeCommits' |
  'abortIntegrate' | 'continueIntegrate' | 'listIntegrateConflicts' | 'toTaskTitle' | 'subscribeWorktreeTopologyChanges' |
  'observeWorktreeTopology' | 'isWorktreeDirectoryPinned' | 'setWorktreePinned' | 'setWorktreeTaskTitle' |
  'seedBranchTaskTitle' | 'markGeneratedBranchName' | 'readRenameableGeneratedBranch' | 'renameBranch' |
  'renameGeneratedWorktreeBranch' | 'getWorktrees' | 'snapshotWorktree' | 'validateWorktreeDirectory' | 'listWorktreeArchives' | 'deleteWorktreeArchive'>;
const archives = binding<(raw: string, branches: string, prefix: string, parse: typeof parseWorktreeArchiveMessage) =>
  Awaited<ReturnType<WorktreeApi['listWorktreeArchives']>>>('git.archiveListing');
export function worktreeOperations({ lifecycle, directoryPath, repository, registry, exists, runChecked, runGitCommand, readGitConfigValue, writeGitConfigValue, getRepositoryRoot, isGitRepository, buildGitEnv, resolvePrimaryWorktreeRoot }: Dependencies): Operations {
  const primary = async (directory: string) => (await resolvePrimaryWorktreeRoot((await repository(directory)).root)).root;
  async function listing(root: string) {
    const raw = await runChecked(root, ['for-each-ref', '--format=%(refname)%00%(objectname)%00%(parent)%00%(contents)%1e',
      WORKTREE_ARCHIVE_REF_PREFIX], 'Failed to list worktree archives');
    const branches = await runGitCommand(root, ['for-each-ref', '--format=%(refname:short)', 'refs/heads/']);
    return archives(raw.stdout, branches.success ? branches.stdout : '', WORKTREE_ARCHIVE_REF_PREFIX, parseWorktreeArchiveMessage)
      .sort((a, b) => b.archivedAt - a.archivedAt);
  }
  async function canonical(path: string) {
    const absolute = resolve(path);
    const result = normalize(await realpath(absolute).catch(() => absolute));
    return process.platform === 'win32' ? result.toLowerCase() : result;
  }
  const commitEnv = async (directory: string) => ({
      ...await buildGitEnv(directory),
      GIT_AUTHOR_NAME: 'OpenChamber', GIT_COMMITTER_NAME: 'OpenChamber',
      GIT_AUTHOR_EMAIL: 'snapshot@openchamber.local', GIT_COMMITTER_EMAIL: 'snapshot@openchamber.local',
  });
  const snapshots = createWorktreeSnapshots({ runGit: runGitCommand, gitEnv: buildGitEnv, commitEnv });
  const integratePath = (value: unknown, field: string) => {
    const path = typeof value === 'string' && directoryPath(value);
    if (!path) throw new Error(`${field} is required`);
    return resolve(path);
  };
  const planOf = binding<(input: IntegratePlanInput, normalize: typeof integratePath, validate: boolean) =>
    Awaited<ReturnType<WorktreeApi['computeIntegratePlan']>>>('git.integratePlan');
  const ordered = binding<(cherry: string, revisions: string) => string[]>('git.integrateCommits');
  async function computeIntegratePlan(input: IntegratePlanInput = {}) {
    const plan = planOf(input, integratePath, false);
    const { repoRoot, sourceBranch, targetBranch } = plan;
    if (sourceBranch === 'HEAD' || targetBranch === 'HEAD') return plan;
    const has = async (ref: string) => (await runGitCommand(repoRoot, ['show-ref', '--verify', '--quiet', ref])).success;
    if (!await has(`refs/heads/${targetBranch}`)) {
      const explicit = targetBranch.startsWith('remotes/');
      if (explicit || await has(`refs/remotes/origin/${targetBranch}`)) {
        const [remote, ...rest] = (explicit ? targetBranch.slice(8) : `origin/${targetBranch}`).split('/');
        const name = normalizeIntegrateBranch(remote || 'origin', 'remote');
        plan.targetBranch = normalizeIntegrateBranch(rest.join('/'), 'branch');
        await runChecked(repoRoot, ['branch', '--track', plan.targetBranch, `${name}/${plan.targetBranch}`], 'Failed to track remote branch');
      }
    }
    const cherry = await runChecked(repoRoot, ['cherry', plan.targetBranch, sourceBranch], 'Failed to compute cherry commits');
    const log = await runChecked(repoRoot, ['rev-list', '--reverse', `${plan.targetBranch}..${sourceBranch}`], 'Failed to list commits');
    plan.commits = ordered(cherry.stdout, log.stdout);
    return plan;
  }
  async function getIntegrateConflictDetails(directory: unknown) {
    const path = integratePath(directory, 'tempWorktreePath');
    const diffArgs = ['--no-ext-diff', '--src-prefix=a/', '--dst-prefix=b/'];
    const run = (...args: string[]) => runGitCommand(path, args);
    const [status, files, diff, meta, patch] = await Promise.all([
      run('status', '--porcelain'), run('diff', '--name-only', '-z', '--diff-filter=U'), run('diff', ...diffArgs),
      run('show', '--no-patch', '--pretty=fuller', 'CHERRY_PICK_HEAD'), run('show', ...diffArgs, 'CHERRY_PICK_HEAD'),
    ]);
    const output = (result: GitCommandResult) => result.stdout || result.stderr || '';
    return { statusPorcelain: status.stdout || '', unmergedFiles: files.stdout.split('\0').filter(Boolean),
      diff: output(diff), currentPatchMeta: output(meta), currentPatch: output(patch) };
  }
  async function isIntegrateInProgress(directory: unknown) {
    const path = integratePath(directory, 'tempWorktreePath');
    const head = await runGitCommand(path, ['rev-parse', '--verify', '--quiet', 'HEAD']);
    if (!head.success) await assertRepositoryReachable(path);
    return { inProgress: head.success };
  }
  const integration = createIntegration({
    runGit: runGitCommand, runGitOrThrow: runChecked, normalizePath: integratePath, readDetails: getIntegrateConflictDetails,
    publisher: createIntegratePublisher({ runGit: runGitCommand, listWorktrees: path => registry.list(path), pathExists: directoryExists }),
    checkouts: createIntegrateCheckouts({ runGit: runGitCommand, runGitOrThrow: runChecked, registry,
      publishChange: root => topology(directoryPath(root), true) }),
  });
  const { integrateWorktreeCommits, abortIntegrate, continueIntegrate, listIntegrateConflicts } = integration;
  const title = binding<(text: string) => string>('git.taskTitle');
  const toTaskTitle = (description?: string) => title(String(description || ''));
  type Topology = { directories: Set<string>; fingerprint: string | null };
  const observers = new Set<Parameters<WorktreeApi['subscribeWorktreeTopologyChanges']>[0]>();
  const repositoryKeys = new Map<string, string>();
  const topologies = new Map<string, Topology>();
  const track = binding<{
    (keys: Map<string, string>, directory: string, key: string): string;
    (map: Map<string, Topology>, key: string, value: null, directory: string): Topology;
  }>('git.trackTopology');
  function subscribeWorktreeTopologyChanges(listener: Parameters<WorktreeApi['subscribeWorktreeTopologyChanges']>[0]) {
    observers.add(listener);
    return () => { observers.delete(listener); };
  }
  async function topology(cwd: string, publish: boolean) {
    try {
      let key = repositoryKeys.get(cwd);
      if (!key) {
        const common = await runGitCommand(cwd, ['rev-parse', '--git-common-dir']);
        if (!common.success || !common.stdout.trim()) return;
        const path = resolve(cwd, common.stdout.trim());
        key = await realpath(path).catch(() => path);
      }
      track(repositoryKeys, cwd, key);
      const entry = track(topologies, key, null, cwd);
      const fingerprint = await readWorktreeTopologyFingerprint(key);
      const notify = publish || await integration.takeMissedRead(cwd) || (entry.fingerprint !== null && entry.fingerprint !== fingerprint);
      entry.fingerprint = fingerprint;
      if (!notify) return;
      const event = { directories: [...entry.directories], at: Date.now() };
      for (const listener of observers) {
        try { listener(event); }
        catch (error) { console.warn('Worktree topology listener failed:', error instanceof Error ? error.message : error); }
      }
    } catch (error) { console.warn('Failed to observe worktree topology:', error instanceof Error ? error.message : error); }
  }
  async function observeWorktreeTopology(directory: string) {
    const cwd = directoryPath(directory);
    if (cwd && !await directoryReachability.isUnreachable(cwd)) await topology(cwd, false);
  }
  const pinChange = binding<{
    (raw: string): boolean;
    (raw: string, enabled: boolean, list: string | null, now: number): string | null;
  }>('git.pinChange');
  const titleChange = binding<(current: string, by: string, title: string, previous: string, branch: string) =>
    { result: Awaited<ReturnType<WorktreeApi['setWorktreeTaskTitle']>>; write: boolean }>('git.titleChange');
  const generatedName = binding<(requested: string, prefix: string) => string>('git.generatedName');
  const worktreeError = (message: string, status: number) => Object.assign(new Error(message), { status });
  async function worktreePath(directory: string) {
    const cwd = directoryPath(directory);
    if (!cwd || !await directoryExists(cwd)) throw worktreeError('The worktree folder does not exist', 404);
    return cwd;
  }
  async function isWorktreeDirectoryPinned(directory: string) {
    const cwd = directoryPath(directory);
    if (!cwd || !await directoryExists(cwd)) return false;
    const probe = await runGitCommand(cwd, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--abbrev-ref', 'HEAD']);
    const [dir, common, branch] = probe.stdout.split(/\r?\n/);
    if (!probe.success || !dir || !common || dir === common || !branch || branch === 'HEAD') return false;
    return pinChange(await readGitConfigValue(cwd, `branch.${branch}.openchamberPinned`));
  }
  const symbolicHead = (cwd: string) => runGitCommand(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD']);
  async function setWorktreePinned(directory: string, pinned: boolean, list: string | null = null, now = Date.now()) {
    if (list !== null && !/^[A-Za-z0-9_-]{1,64}$/.test(list)) throw worktreeError('The pin list id is not valid', 400);
    const cwd = await worktreePath(directory);
    const head = await symbolicHead(cwd);
    const branch = head.success ? head.stdout.trim() : await readBranchAfterRebaseOrBisect(cwd, runGitCommand);
    if (!branch) throw worktreeError('The worktree is not on a branch, so it cannot be pinned', 409);
    const key = `branch.${branch}.openchamberPinned`;
    const change = pinChange(await readGitConfigValue(cwd, key), pinned, list, now);
    if (change !== null) {
      await writeGitConfigValue(cwd, key, change);
      void topology(cwd, true);
    }
    return { pinned, branch };
  }
  async function applyTitle(cwd: string, branch: string, by: string, text: string) {
    const key = `branch.${branch}.description`;
    const agent = `branch.${branch}.openchamberAgentTitle`;
    const current = toTaskTitle(await readGitConfigValue(cwd, key));
    const previous = by === 'agent' || current === text ? await readGitConfigValue(cwd, agent) : '';
    const plan = titleChange(current, by, text, by === 'agent' ? toTaskTitle(previous) : previous, branch);
    if (plan.write) {
      await writeGitConfigValue(cwd, key, text);
      await writeGitConfigValue(cwd, agent, by === 'agent' ? text : '');
      void topology(cwd, true);
    }
    return plan.result;
  }
  async function setWorktreeTaskTitle(directory: string, input: { by?: string; title?: string } = {}) {
    const cwd = await worktreePath(directory);
    const by = input?.by === 'agent' ? 'agent' : 'user';
    const text = toTaskTitle(input?.title);
    if (by === 'agent' && !text) throw worktreeError('title is required', 400);
    const head = await runChecked(cwd, ['symbolic-ref', '--quiet', '--short', 'HEAD'], 'The worktree is not on a branch')
      .catch(cause => { throw Object.assign(worktreeError('The worktree is not on a branch, so it has no task title', 409), { cause }); });
    return applyTitle(cwd, head.stdout.trim(), by, text);
  }
  async function seedBranchTaskTitle(directory: string, branch: string, rawTitle: string) {
    const text = toTaskTitle(rawTitle);
    const name = String(branch || '').trim();
    if (text && name) await applyTitle(directoryPath(directory), name, 'agent', text)
      .catch(error => console.warn('Failed to seed the worktree task title:', error instanceof Error ? error.message : String(error)));
  }
  async function markGeneratedBranchName(directory: string, branch: string, prefix: string | null = null) {
    const cwd = directoryPath(directory);
    const name = String(branch || '').trim();
    if (!cwd || !name) return;
    const keep = String(prefix || '').trim();
    try {
      await writeGitConfigValue(cwd, `branch.${name}.openchamberGeneratedName`, name);
      if (keep && keep !== name && name.startsWith(keep)) await writeGitConfigValue(cwd, `branch.${name}.openchamberGeneratedPrefix`, keep);
    } catch (error) { console.warn('Failed to mark a generated branch name:', error instanceof Error ? error.message : String(error)); }
  }
  async function readRenameableGeneratedBranch(directory: string, checkedOutBranch: string | null = null) {
    const cwd = directoryPath(directory);
    if (!cwd) return null;
    let branch = String(checkedOutBranch || '').trim();
    if (!branch) {
      const head = await symbolicHead(cwd);
      if (!head.success) return null;
      branch = head.stdout.trim();
    }
    if (!branch || (await readGitConfigValue(cwd, `branch.${branch}.openchamberGeneratedName`)).trim() !== branch ||
      (await readGitConfigValue(cwd, `branch.${branch}.remote`)).trim()) return null;
    const refs = await runGitCommand(cwd, ['for-each-ref', '--format=%(refname)', `refs/remotes/*/${branch}`]);
    return refs.success && !refs.stdout.trim() ? branch : null;
  }
  async function renameBranch(directory: string, oldName: string, newName: string) {
    const { root, git } = await repository(directory);
    const before = cleanBranchName(String(oldName || '').trim());
    const after = cleanBranchName(String(newName || '').trim());
    const read = (key: string) => git.raw(['config', '--get', `branch.${before}.${key}`]).then(s => s.trim()).catch(() => '');
    const remote = await read('remote');
    const merge = await read('merge');
    const rows = await registry.list(root);
    const occupied = rows.find(row => row.branch === after);
    if (occupied) throw Object.assign(new Error(`Branch ${after} is already checked out in ${occupied.worktree}`), { statusCode: 409 });
    if ((await runGitCommand(root, ['show-ref', '--verify', '--quiet', `refs/heads/${after}`])).success) {
      throw Object.assign(new Error(`A branch named ${after} already exists`), { statusCode: 409 });
    }
    await git.raw(['branch', '-m', oldName, newName]);
    if (rows.some(row => row.branch === before)) await topology(root, true);
    if (remote && merge && after) {
      const previous = cleanBranchName(merge);
      const upstream = previous === before ? after : previous;
      if (upstream) await runGitCommand(root, ['branch', `--set-upstream-to=${remote}/${upstream}`, after]).catch(() => {});
    }
    return { success: true, branch: newName };
  }
  async function renameGeneratedWorktreeBranch(directory: string, newName: string) {
    const cwd = directoryPath(directory);
    const from = cwd && await readRenameableGeneratedBranch(cwd);
    if (!from) return null;
    const prefix = await readGitConfigValue(cwd, `branch.${from}.openchamberGeneratedPrefix`);
    const to = generatedName(String(newName || '').trim(), prefix.trim());
    if (!to || to === from) throw worktreeError(`Name the branch after the task, not \`${from}\``, 400);
    if (!(await runGitCommand(cwd, ['check-ref-format', '--branch', to])).success) throw worktreeError(`\`${to}\` is not a valid branch name`, 400);
    try { await renameBranch(cwd, from, to); }
    catch (error) {
      const status = error instanceof Error && 'statusCode' in error && typeof error.statusCode === 'number' ? error.statusCode : 500;
      throw worktreeError(error instanceof Error ? error.message : String(error), status);
    }
    return { from, to };
  }
  type WorktreeRows = Awaited<ReturnType<typeof import('../contracts/lib/git/service.js').getWorktrees>>;
  const formatWorktrees = binding<(items: WorktreeEntry[], branches: string[], titles: string[], pins: string[],
    getTitle: typeof toTaskTitle, getName: typeof basename) => WorktreeRows>('git.worktreeRows');

  async function getWorktrees(directory: string) {
    const cwd = directoryPath(directory);
    if (!await exists(cwd)) return [];
    await assertLinkedRepositoryReachable(cwd);
    let root;
    try { root = await getRepositoryRoot(cwd); }
    catch {
      if (!await isGitRepository(cwd, { failOnGitError: true })) return [];
      root = cwd;
    }
    const entries = (await registry.list(root)).filter(item => item.bare !== true);
    const [titles, pins, common] = await Promise.all([
      readBranchConfigRecords(root, '^branch\\..*\\.description$', runGitCommand),
      readBranchConfigRecords(root, '^branch\\..*\\.openchamberpinned$', runGitCommand),
      runChecked(root, ['rev-parse', '--git-common-dir'], 'Failed to read the repository'),
    ]);
    const branches = await readWorktreeOwnBranches(entries, runGitCommand);
    const rows = formatWorktrees(entries, branches, titles, pins, toTaskTitle, basename);
    return flagIntegrateCheckouts(root, common.stdout, rows, () => integration.resumeFinishing(root));
  }
  const setup = { ...lifecycle, directoryPath, registry, runChecked, runGitCommand, publish: (root: string) => topology(root, true) };
  const removeWorktree = worktreeRemoval(setup);
  return {
    ...archiveOperations({ ...setup, snapshots, commitEnv, listing, toTaskTitle, readGitConfigValue, removeWorktree, buildGitEnv }),
    ...inspectWorktree({ ...setup, isGitRepository, resolvePrimaryWorktreeRoot, repository }),
    removeWorktree,
    createWorktree: createWorktreeOperation(setup),
    listWorktreeArchives: async directory => listing(await primary(directory)),
    async deleteWorktreeArchive(directory, input = {}) {
      const root = await primary(directory);
      const id = assertWorktreeArchiveId(input?.id);
      const entry = (await listing(root)).find(item => item.id === id);
      if (!entry) throw Object.assign(new Error('Worktree archive not found'), { code: 'WORKTREE_ARCHIVE_NOT_FOUND' });
      await runChecked(root, ['update-ref', '-d', entry.ref, entry.commit], 'Failed to delete the worktree archive');
      const common = await runChecked(root, ['rev-parse', '--path-format=absolute', '--git-common-dir'], 'git rev-parse failed');
      const store = join(common.stdout.trim(), 'openchamber', 'archive', id);
      await rm(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
        .catch(error => console.warn(`Could not delete the worktree archive copy ${store}:`, error));
      let branchDeleted = false;
      if (input?.deleteBranch === true && entry.branchExists) {
        const active = (await registry.list(root)).some(row => cleanBranchName(String(row.branchRef || row.branch || '').trim()) === entry.branch);
        if (!active) branchDeleted = (await runGitCommand(root, ['branch', '-D', entry.branch])).success;
      }
      return { id, branchDeleted };
    },
    async validateWorktreeDirectory(directory, worktreeRoot) {
      const cwd = directoryPath(directory);
      const root = directoryPath(worktreeRoot);
      if (!cwd || !root || !await isGitRepository(cwd)) {
        return { valid: false, insideWorktreeRoot: false, resolvedWorktreeRoot: null, resolvedCwd: null };
      }
      const resolvedCwd = await canonical(cwd);
      const resolvedWorktreeRoot = await canonical(root);
      const insideWorktreeRoot = resolvedCwd === resolvedWorktreeRoot || resolvedCwd.startsWith(resolvedWorktreeRoot + sep);
      return { valid: true, insideWorktreeRoot, resolvedWorktreeRoot, resolvedCwd };
    },
    async snapshotWorktree(directory, input = {}) {
      const cwd = directoryPath(directory);
      if (!cwd) throw new Error('Worktree directory is required');
      const ref = typeof input?.ref === 'string' ? input.ref.trim() : '';
      if (!/^refs\/openchamber\/runs\/[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(ref) || ref.includes('..')) {
        throw new Error('Invalid snapshot ref');
      }
      const state = await snapshots.readState(cwd, { withStaged: false });
      const commit = await snapshots.commit(cwd, state, 'OpenChamber run snapshot');
      await runChecked(cwd, ['update-ref', ref, commit], 'Failed to store snapshot ref');
      return { ref, commit, head: state.head };
    },
    computeIntegratePlan,
    getIntegrateConflictDetails,
    isIntegrateInProgress,
    integrateWorktreeCommits, abortIntegrate, continueIntegrate, listIntegrateConflicts,
    toTaskTitle,
    subscribeWorktreeTopologyChanges,
    observeWorktreeTopology,
    isWorktreeDirectoryPinned,
    setWorktreePinned,
    setWorktreeTaskTitle,
    seedBranchTaskTitle,
    markGeneratedBranchName,
    readRenameableGeneratedBranch,
    renameBranch,
    renameGeneratedWorktreeBranch,
    getWorktrees,
  };
}
