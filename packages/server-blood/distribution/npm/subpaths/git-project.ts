import { mkdir, readFile, realpath, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { binding } from './native.js';
import { worktreeCommands } from './git-worktree-command.js';
import { directoryReachability } from './lib/directory-reachability/index.js';
import { cleanBranchName, parseRemoteBranchRef } from './lib/git/existing-branch-refs.js';
import { createRemoteProvisioning } from './lib/git/remote-provisioning.js';
import { RESOLVED_WORKTREE_START_COMMIT } from './lib/git/service-contracts.js';
import type { createWorktreeRegistry } from './lib/git/worktree-registry.js';
import type { bootstrapOperations } from './git-bootstrap.js';
import { normalizeGitOutputPath } from './lib/git/output-path.js';
import { primaryWorktreeRootFromGitDir } from './lib/git/repository-root.js';
import { readWorktreeDirectorySetting } from './lib/opencode/config-files.js';
import type { GitCommandResult, WorktreeCreateInput, WorktreeProjectContext, WorktreeCandidate, WorktreeEntry } from './lib/git/service-contracts.js';
type API = typeof import('../contracts/lib/git/service.js');
const candidates = binding<(name: string) => string[]>('git.worktreeSlug');
type Input = Required<Pick<WorktreeCreateInput, 'branchName' | 'existingBranch' | 'ensureRemoteName' | 'ensureRemoteUrl' |
  'upstreamRemote' | 'upstreamBranch' | 'expectedRevision' | 'setUpstream'>> & {
  startRef: string; mode: 'new' | 'existing'; fork: boolean; transferred: boolean; transferRequired: boolean;
};
type Issue = { code: string; message: string; setupFailed?: true };
const normalize = binding<(input: WorktreeCreateInput) => Input>('git.worktreeInput');
const issue = binding<(errors: Issue[], code: string, detail: string, setupFailed?: boolean) => void>('git.worktreeErrors');
type Remote = NonNullable<ReturnType<typeof parseRemoteBranchRef>>;
type Project = Pick<API, 'previewWorktreeCreate' | 'validateWorktreeCreate' | 'teardownWorktree'> & {
  commands: ReturnType<typeof worktreeCommands>;
  remotes: ReturnType<typeof createRemoteProvisioning>;
  normalize: typeof normalize;
  context(directory: string, tolerate?: boolean): Promise<WorktreeProjectContext>;
  candidate(project: WorktreeProjectContext, input: WorktreeCreateInput): Promise<WorktreeCandidate>;
  registered(primary: string, path: string): Promise<WorktreeEntry | null>;
  inUse(cwd: string, branch: string): Promise<WorktreeEntry | undefined>;
  remote(cwd: string, value: string): Promise<Remote | null>;
  existing(cwd: string, input: Input, create: boolean): Promise<{
    localBranch: string; checkoutRef: string; createLocalBranch: boolean; setUpstream: boolean;
    upstream: { remote: string; branch: string } | null;
  }>;
};
export function worktreeProject(run: API['runGitCommand'], checked: (directory: string, args: string[], fallback: string) => Promise<GitCommandResult>,
  directoryPath: (path: string) => string, registry: ReturnType<typeof createWorktreeRegistry>, bootstrap: ReturnType<typeof bootstrapOperations>,
  buildGitEnv: API['buildGitEnv']): Project {
  const commands: ReturnType<typeof worktreeCommands> = worktreeCommands(buildGitEnv, bootstrap);
  async function registered(primary: string, path: string) {
    const entries = await registry.list(primary);
    for (const entry of entries) if (entry.worktree && await bootstrap.canonical(entry.worktree) === path) return entry;
    return null;
  }
  const teardownWorktree: API['teardownWorktree'] = async (directory, input = {}) => {
    const target = input?.directory && directoryPath(input.directory);
    if (!target) throw new Error('Worktree directory is required');
    await directoryReachability.assertReachable(target);
    const path = await bootstrap.canonical(target);
    await bootstrap.operations.waitForActiveWorktreeBootstrap(target);
    await bootstrap.operations.waitForActiveWorktreeBootstrap(path);
    const { primaryWorktree } = await context(directory, true);
    if (path === await bootstrap.canonical(primaryWorktree)) throw new Error('Cannot tear down the primary workspace');
    const entry = await registered(primaryWorktree, path);
    if (entry?.worktree) await commands.teardown(entry.worktree, input);
    return true;
  };
  const remotes = createRemoteProvisioning({ runGitCommand: run, runGitCommandOrThrow: checked });
  const exists = async (cwd: string, ref: string) => (await run(cwd, ['show-ref', '--verify', '--quiet', ref])).success;
  async function remote(cwd: string, value: string) {
    const ref = parseRemoteBranchRef(value);
    if (!ref || value.startsWith('refs/remotes/') || value.startsWith('remotes/')) return ref;
    return value.startsWith('refs/') || await exists(cwd, `refs/heads/${value}`) ? null : ref;
  }
  async function available(cwd: string, ref: Remote, fetch: boolean) {
    if (await exists(cwd, ref.fullRef)) return true;
    if (!fetch) return false;
    await run(cwd, ['fetch', '--', ref.remote, `+refs/heads/${ref.branch}:${ref.fullRef}`],
      { network: true, timeoutMs: 30000 }).catch(() => undefined);
    return exists(cwd, ref.fullRef);
  }
  async function existing(cwd: string, input: Input, create: boolean) {
    const { existingBranch: name, ensureRemoteName: target, ensureRemoteUrl: url, expectedRevision: expected } = input;
    if (!name) throw new Error('existingBranch is required in existing mode');
    let ref = await remote(cwd, name);
    const local = cleanBranchName(name);
    const managed = ref && target && url && ref.remote === target;
    if (managed && ref) {
      if (create) await remotes.ensureRemoteWithUrlUnlocked(cwd, target, url);
      const result = await run(cwd, ['rev-parse', '--verify', ref.remoteRef]);
      if (!result.success || expected && result.stdout.trim() !== expected) {
        if (input.transferred) throw new Error('Transferred branch revision does not match the requested change request head');
        if (!result.success) throw new Error(`Remote branch is not available locally: ${ref.remoteRef}. Transfer it explicitly and retry.`);
        throw new Error('Remote branch revision does not match the requested change request head');
      }
    } else {
      if (await exists(cwd, `refs/heads/${local}`)) ref = null;
      else {
        ref = parseRemoteBranchRef(name);
        if (!ref) throw new Error(`Branch not found: ${name}`);
        if (!await available(cwd, ref, true)) throw new Error(`Remote branch not found: ${name}`);
      }
      if (expected) {
        const result = await run(cwd, ['rev-parse', '--verify', ref?.remoteRef || local]);
        if (!result.success || result.stdout.trim() !== expected) throw new Error('Existing branch revision does not match the requested change request head');
      }
    }
    const upstream = ref || input.upstreamRemote && input.upstreamBranch ? {
      remote: input.upstreamRemote || ref?.remote || '', branch: input.upstreamBranch || ref?.branch || '',
    } : null;
    return { localBranch: ref ? cleanBranchName(cleanBranchName(input.branchName) || ref.branch) : local,
      checkoutRef: ref?.remoteRef || local, createLocalBranch: !!ref, setUpstream: input.setUpstream && !!upstream, upstream };
  }
  async function inUse(cwd: string, branch: string) {
    return (await registry.list(cwd)).find(row => cleanBranchName(row.branchRef?.trim() || row.branch || '') === branch);
  }
  const validateWorktreeCreate: API['validateWorktreeCreate'] = async (directory, request = {}, { bootstrapStore } = {}) => {
    const errors: Issue[] = [];
    try {
      const { primaryWorktree: cwd } = await context(directory);
      const input = normalize(request || {});
      const { mode, fork, ensureRemoteName: target, ensureRemoteUrl: url, startRef } = input;
      let collision = false;
      if (fork && target && url) {
        const current = await remotes.captureRemoteUrl(cwd, target);
        collision = current.exists && !await remotes.isSameRemoteUrl(cwd, current.url, url);
        if (collision) issue(errors, 'remote_name_collision', target);
      }
      let branch = '';
      let upstream: { remote: string; branch: string } | null = null;
      if (input.transferRequired) issue(errors, 'contributor_transfer_unavailable', '');
      else if (mode === 'existing' && !collision) {
        try {
          const result = await existing(cwd, input, false);
          branch = result.localBranch;
          upstream = result.upstream;
        } catch (error) { issue(errors, 'branch_not_found', error instanceof Error ? error.message : 'Existing branch not found'); }
      } else if (mode === 'new') {
        branch = cleanBranchName(input.branchName);
        if (branch && await exists(cwd, `refs/heads/${branch}`)) issue(errors, 'branch_exists', branch);
        const ref = await remote(cwd, startRef);
        upstream = ref;
        if (startRef !== 'HEAD') {
          const commit = request[RESOLVED_WORKTREE_START_COMMIT];
          if (ref && !commit) {
            const managed = !!url && target === ref.remote;
            if (!await available(cwd, ref, !managed)) issue(errors, 'start_ref_not_found',
              `Remote branch ${managed ? 'is not available locally' : 'not found'}: ${ref.remoteRef}`);
          } else if (!(await run(cwd, ['rev-parse', '--verify', '--quiet', commit ? `${commit}^{commit}` : startRef])).success) {
            issue(errors, 'start_ref_not_found', `Start ref not found: ${startRef}`);
          }
        }
      }
      const used = branch && await inUse(cwd, branch);
      if (used) {
        const failed = await bootstrap.canonical(cwd) !== await bootstrap.canonical(used.worktree) && !await bootstrap.busy(used.worktree) &&
          (await bootstrap.operations.getWorktreeBootstrapStatus(used.worktree, { bootstrapStore, recover: false })).status === 'failed';
        issue(errors, 'branch_in_use', used.worktree, failed);
      }
      if (!!target !== !!url) issue(errors, 'invalid_remote_config', '');
      if (input.setUpstream) {
        if (fork) issue(errors, 'contributor_upstream_forbidden', '');
        const name = String(request.upstreamRemote || upstream?.remote || '').trim();
        if (!name || !String(request.upstreamBranch || upstream?.branch || '').trim()) issue(errors, 'upstream_incomplete', '');
        else if (!(await run(cwd, ['remote', 'get-url', '--', name])).success && name !== target) issue(errors, 'remote_not_found', name);
      }
      return { ok: !errors.length, errors, resolved: { mode, localBranch: branch || null } };
    } catch (error) {
      return { ok: false, errors: [{ code: 'validation_failed', message: error instanceof Error ? error.message : 'Failed to validate worktree creation' }] };
    }
  };
  async function projectId(primary: string) {
    const git = join(primary, '.git');
    const file = join(git, 'opencode');
    const saved = await readFile(file, 'utf8').catch(() => '');
    if (saved.trim()) return saved.trim();
    const roots = await checked(primary, ['rev-list', '--max-parents=0', '--all'], 'Failed to resolve repository roots');
    const id = roots.stdout.split('\n').map(line => line.trim()).filter(Boolean).sort((a, b) => a.localeCompare(b))[0];
    if (!id) throw new Error('Failed to derive OpenCode project ID');
    await mkdir(git, { recursive: true }).catch(() => undefined);
    await writeFile(file, id).catch(() => undefined);
    return id;
  }
  async function context(directory: string, tolerate = false) {
    const requestedDirectory = directoryPath(directory);
    if (!requestedDirectory) throw new Error('Directory is required');
    const top = await run(requestedDirectory, ['rev-parse', '--show-toplevel']);
    const sandbox = top.success ? resolve(requestedDirectory, normalizeGitOutputPath(top.stdout.trim())) : requestedDirectory;
    const common = await checked(sandbox, ['rev-parse', '--git-common-dir'], 'Failed to resolve git common directory');
    const gitDir = resolve(sandbox, normalizeGitOutputPath(common.stdout.trim()));
    const primaryWorktree = primaryWorktreeRootFromGitDir(gitDir.replaceAll('\\', '/')) || sandbox;
    const projectID = await projectId(primaryWorktree);
    const legacyWorktreeRoot = join(process.env.XDG_DATA_HOME || join(os.homedir(), '.local', 'share'), 'opencode', 'worktree', projectID);
    let worktreeRoot = legacyWorktreeRoot;
    try { worktreeRoot = readWorktreeDirectorySetting(primaryWorktree) || legacyWorktreeRoot; }
    catch (error) {
      if (!tolerate) throw error;
      console.warn('Failed to read OpenCode worktree.directory; using the data-dir worktree root:', error instanceof Error ? error.message : String(error));
    }
    return { requestedDirectory, sandbox, primaryWorktree, projectID, worktreeRoot, legacyWorktreeRoot };
  }
  async function candidate(project: Awaited<ReturnType<typeof context>>, input: WorktreeCreateInput) {
    await mkdir(project.worktreeRoot, { recursive: true });
    project.worktreeRoot = await realpath(project.worktreeRoot);
    const preferred = input?.mode === 'existing' ? '' : cleanBranchName(String(input?.branchName || '').trim());
    for (const name of candidates(String(input?.worktreeName || input?.name || ''))) {
      const directory = join(project.worktreeRoot, name);
      if (await stat(directory).catch(() => null)) continue;
      const branch = preferred || `openchamber/${name}`;
      if (!preferred && (await run(project.primaryWorktree, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])).success) continue;
      return { name, directory, branch };
    }
    throw new Error('Failed to generate a unique worktree name');
  }
  const previewWorktreeCreate: API['previewWorktreeCreate'] = async (directory, input = {}) => {
    const selected = await candidate(await context(directory), input);
    const branch = input?.mode === 'existing' ? cleanBranchName(String(input?.branchName || '').trim()) : selected.branch;
    return { name: selected.name, branch, path: selected.directory };
  };
  return { context, candidate, previewWorktreeCreate, validateWorktreeCreate, existing, remote, remotes, inUse, normalize,
    teardownWorktree, commands, registered };
}
