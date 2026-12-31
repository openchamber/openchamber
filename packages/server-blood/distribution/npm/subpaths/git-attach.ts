import { realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { binding } from './native.js';
import { shownFailure } from './git-worktree-command.js';
import type { Setup, setupWorktree } from './git-setup.js';
import { markCreateCommand } from './lib/git/create-command-lock.js';
import { normalizeGitOutputPath } from './lib/git/output-path.js';
import { contributorProvenanceResult } from './lib/git/worktree-resume.js';
import { fingerprintRemoteUrl } from './lib/source-control/url-redaction.js';
import { RESOLVED_WORKTREE_START_COMMIT } from './lib/git/service-contracts.js';
import type { BranchStart, ContributorSource, ContributorProvenanceInput, WorktreeCandidate, WorktreeCreateInput,
  WorktreeCreateResult, WorktreeProjectContext, WorktreeServerOptions } from './lib/git/service-contracts.js';

type Input = ReturnType<Setup['project']['normalize']>;
type Attach = (context: WorktreeProjectContext, candidate: WorktreeCandidate, request: WorktreeCreateInput,
  options: WorktreeServerOptions) => Promise<WorktreeCreateResult>;
const args = binding<(mode: string, start: BranchStart | null, branch: string, directory: string, ref: string, command: string) => string[]>('git.attachArgs');
const record = binding<(input: Input, source: ContributorSource, fingerprint: string, id: string, command: string) =>
  ContributorProvenanceInput>('git.worktreeProvenance');
const selectRemote = binding<(text: string) => string>('git.checkoutRemote');
export function attachWorktree({ project, bootstrap, registry, runGitCommand: run, runChecked, publish }: Setup,
  setup: ReturnType<typeof setupWorktree>): Attach {
  const { remotes } = project;
  async function remoteOf(root: string, ref: string) {
    const branch = ref && ref !== 'HEAD' ? ref.replace(/^refs\/heads\//, '') : (await run(root, ['symbolic-ref', '--short', '-q', 'HEAD'])).stdout.trim();
    if (branch) {
      const remote = await run(root, ['config', '--get', `branch.${branch}.remote`]);
      if (remote.success && remote.stdout.trim()) return remote.stdout.trim();
    }
    const listed = await run(root, ['remote']);
    return listed.success ? selectRemote(listed.stdout) : '';
  }
  async function custom(root: string, directory: string, branch: string, command: string) {
    const fail = (message: string) => Object.assign(new Error(message), { code: 'WORKTREE_CREATE_COMMAND_FAILED' });
    const result = await project.commands.execute(root, command, { timeoutMs: 600000, env: { WORKTREE_PATH: directory, WORKTREE_BRANCH: branch } });
    const path = await realpath(directory).catch(() => null);
    const entry = path && await project.registered(root, await bootstrap.canonical(path));
    if (path && entry) {
      const git = await run(path, ['rev-parse', '--absolute-git-dir']);
      if (git.success) await markCreateCommand(join(normalizeGitOutputPath(git.stdout.trim()), 'openchamber-created-by-command'), path === directory ? '' : directory);
    }
    if (!result.success) throw fail(`Worktree create command failed: ${shownFailure(result)}`);
    if (!entry || !path) throw fail(`The worktree create command finished, but no worktree of this repository is at ${directory}. It must create one there on branch ${branch}.`);
    if (entry.branchRef !== `refs/heads/${branch}`) throw fail(`The worktree create command checked out ${entry.branch || 'a detached HEAD'} at ${directory}, not ${branch}`);
    return path;
  }
  async function add(context: WorktreeProjectContext, candidate: WorktreeCandidate, request: WorktreeCreateInput,
    options: WorktreeServerOptions, input: Input): Promise<WorktreeCreateResult> {
    const { primaryWorktree: root } = context;
    const { mode, startRef, ensureRemoteName: name, ensureRemoteUrl: url, expectedRevision: expected, fork } = input;
    const { contributorSource: source, contributorProvenance: provenance } = options;
    if (fork && (!name || !url || !expected || !source || !(provenance?.compareAndSwap instanceof Function))) {
      throw Object.assign(new Error('Contributor worktree provenance requirements are incomplete'), { code: 'INVALID_CONTRIBUTOR_WORKTREE', status: 400 });
    }
    let directory = candidate.directory;
    const existing = mode === 'existing' ? await project.existing(root, input, true) : null;
    const branch = existing ? existing.localBranch : candidate.branch;
    if (!branch) throw new Error('Failed to resolve branch name for new worktree');
    if (!existing && (await run(root, ['show-ref', '--verify', '--quiet', `refs/heads/${branch}`])).success) {
      throw new Error(`Branch already exists: ${branch}`);
    }
    const used = await project.inUse(root, branch);
    if (used) throw new Error(`Branch is already checked out in ${used.worktree}`);
    const moved = existing?.createLocalBranch && options.changeRequestLocalBranch?.branch === branch ? options.changeRequestLocalBranch : null;
    const created = !!existing?.createLocalBranch && !moved;
    if (moved) {
      const tip = await run(root, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}^{commit}`]);
      if (!tip.success || tip.stdout.trim() !== moved.tip) throw new Error(`Branch ${branch} changed during worktree creation`);
      if (fork) for (const key of ['remote', 'merge']) await run(root, ['config', '--unset-all', `branch.${branch}.${key}`]);
    }
    const upstream = existing ? existing.upstream : await project.remote(root, startRef);
    const commit = request[RESOLVED_WORKTREE_START_COMMIT];
    const start = existing ? existing.createLocalBranch ? { start: expected || existing.checkoutRef, force: !!moved } : null
      : { start: commit ? `${commit}^{commit}` : startRef, noTrack: !!upstream };
    if (existing && name && url) await remotes.ensureRemoteWithUrlUnlocked(root, name, url);
    const inferred = !existing || existing.createLocalBranch && (fork || name && url) ? upstream?.remote : '';
    const checkoutRemoteName = await remotes.networkRemoteName(root, inferred || await remoteOf(root, existing ? branch : startRef));
    const command = fork ? '' : String(request.createCommand || '').trim();
    const argv = args(mode, start, branch, directory, existing?.checkoutRef || '', command);
    const release = async () => {
      if (created) return (await run(root, ['branch', '-D', branch])).success;
      if (moved) return (await run(root, ['branch', '-f', branch, moved.tip])).success;
      return true;
    };
    const segments = branch.split('/').filter(Boolean);
    const refs = segments.map((_, i) => `refs/heads/${segments.slice(0, i + 1).join('/')}`);
    const listed = (!existing || created) && await run(root, ['for-each-ref', '--format=%(refname)', ...refs]);
    const clash = listed && listed.success && listed.stdout.split(/\r?\n/).some(ref => refs.includes(ref) || ref.startsWith(`refs/heads/${branch}/`));
    try {
      if (!command) await registry.add(root, argv, directory, 'Failed to create git worktree');
      else {
        if (start) await runChecked(root, argv, 'Failed to create git worktree');
        directory = await custom(root, directory, branch, command).catch(async error => {
          if (start && error?.code === 'WORKTREE_CREATE_COMMAND_FAILED' && !await project.inUse(root, branch)) {
            if (!existing) await run(root, ['branch', '-D', branch]);
            else await release();
          }
          throw error;
        });
      }
    } catch (error) {
      if (clash && error instanceof Error && !('code' in error && error.code)) Object.assign(error, { code: 'BRANCH_NAME_CONFLICT' });
      throw error;
    }
    await publish(root);
    if (!existing) {
      let parent = upstream?.branch;
      if (!parent) {
        const result = await run(root, ['rev-parse', '--symbolic-full-name', startRef]);
        if (result.success && result.stdout.startsWith('refs/heads/')) parent = result.stdout.trim().slice(11);
      }
      if (parent && parent !== branch) await run(root, ['config', `branch.${branch}.gh-merge-base`, parent]);
    }
    async function rollback() {
      if (!(await run(root, ['worktree', 'remove', '--force', directory])).success) return ', and the worktree could not be removed safely';
      return await release() ? '' : ', and the local branch could not be restored safely';
    }
    if (expected) {
      const actual = await run(directory, ['rev-parse', '--verify', 'HEAD']);
      if (!actual.success || actual.stdout.trim() !== expected) {
        throw new Error(`Created worktree revision does not match the requested change request head${await rollback()}`);
      }
    }
    let saved;
    if (fork && source && provenance) {
      try { saved = await provenance.compareAndSwap(directory, 0, record(input, source, fingerprintRemoteUrl(url), context.projectID, request.startCommand || '')); }
      catch (error) { await rollback(); throw error; }
    }
    const setUpstream = existing ? existing.setUpstream : !fork && input.setUpstream;
    const bootstrapStatus = await setup.start({
      directory, projectDirectory: context.requestedDirectory, primaryWorktree: root, localBranch: branch, setUpstream,
      upstreamRemote: setUpstream ? (request.upstreamRemote || upstream?.remote || '').trim() : '',
      upstreamBranch: setUpstream ? (request.upstreamBranch || upstream?.branch || '').trim() : '',
      ensureRemoteName: name, ensureRemoteUrl: url, startCommand: request.startCommand, contributorFork: fork,
      hydrateCheckout: options.hydrateCheckout, checkoutRemoteName, bootstrapStore: options.bootstrapStore, populated: !!command,
    });
    const head = (await run(directory, ['rev-parse', 'HEAD'])).stdout.trim();
    const result: WorktreeCreateResult = { head, name: candidate.name, branch, path: directory, directoryCreated: true,
      bootstrapStatus, branchCreated: !existing || created };
    if (saved) result.provenance = contributorProvenanceResult(saved.revision);
    return result;
  }
  return async (context: WorktreeProjectContext, candidate: WorktreeCandidate, request: WorktreeCreateInput, options: WorktreeServerOptions) => {
    const input = project.normalize(request);
    const { ensureRemoteName: name, ensureRemoteUrl: url } = input;
    const root = context.primaryWorktree;
    if (!name || !url) return add(context, candidate, request, options, input);
    return remotes.withRemoteProvisioningQueue(root, name, async () => {
      const previous = await remotes.captureRemoteUrl(root, name);
      try { return await add(context, candidate, request, options, input); }
      catch (error) {
        if (previous.exists && previous.url !== url) throw error;
        try { await remotes.restoreProvisionedRemote(root, name, url, previous); }
        catch (rollback) {
          throw new Error(`${error instanceof Error ? error.message : String(error)}, and the provisioned remote could not be restored: ${rollback instanceof Error ? rollback.message : String(rollback)}`);
        }
        throw error;
      }
    });
  };
}
