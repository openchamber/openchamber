import { stat } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { binding } from '../../native.js';
import { fingerprintRemoteUrl } from '../source-control/url-redaction.js';
import { cleanBranchName } from './existing-branch-refs.js';
import type { WorktreeCreateInput, WorktreeCreateResult, WorktreeServerOptions } from './service-contracts.js';

type API = typeof import('../../../contracts/lib/git/worktree-resume.js');
type Read = NonNullable<WorktreeServerOptions['contributorProvenance']>['read'];
const revision = binding<(input: WorktreeCreateInput, data: Awaited<ReturnType<NonNullable<Read>>>,
  source: WorktreeServerOptions['contributorSource'], fingerprint: typeof fingerprintRemoteUrl) => number | null>('git.resumeRevision');
export const contributorProvenanceResult = binding<API['contributorProvenanceResult']>('git.contributorResult');

export const createWorktreeResume: API['createWorktreeResume'] = deps => ({
  async resumeFailedChangeRequestWorktree({ primaryWorktree, requestedDirectory }, input, options) {
    if (input.mode !== 'existing' || input.changeRequestTransfer !== true) return null;
    const head = String(input.expectedRevision || '').trim();
    const ensureRemoteName = String(input.ensureRemoteName || '').trim();
    const ensureRemoteUrl = String(input.ensureRemoteUrl || '').trim();
    if (!head || !ensureRemoteName || !ensureRemoteUrl) return null;
    const localBranch = cleanBranchName(String(input.branchName || '').trim());
    const contributorFork = input.contributorFork === true;
    return deps.withRemoteProvisioningQueue(primaryWorktree, ensureRemoteName, async () => {
      const directory = (await deps.findBranchInUse(primaryWorktree, localBranch))?.worktree;
      if (!directory) return null;
      const failed = await deps.readFailedWorktreeSetup(primaryWorktree, directory, options.bootstrapStore);
      if (!failed) return null;
      const current = await deps.runGitCommand(directory, ['rev-parse', '--verify', 'HEAD']);
      if (!current.success || current.stdout.trim() !== head) return null;
      const location = async (args: string[], label: string) => {
        const result = await deps.runGitCommandOrThrow(directory, ['rev-parse', ...args], `Failed to read the worktree ${label}`);
        return deps.normalizeGitOutputPath(result.stdout.trim());
      };
      if (!await deps.checkPathExists(resolve(directory, await location(['--git-path', 'index'], 'index')))) return null;
      if (!contributorFork) {
        if (failed.phase !== 'directory-created' || failed.errorCode === 'OUTCOME_UNKNOWN') return null;
        const info = await stat(await location(['--absolute-git-dir'], 'Git directory'));
        if (!(info.birthtimeMs <= failed.updatedAt)) return null;
      }
      if (!options.contributorProvenance?.read) return null;
      const value = revision(input, await options.contributorProvenance.read(directory), options.contributorSource, fingerprintRemoteUrl);
      if (value === null) return null;
      await deps.ensureRemoteWithUrlUnlocked(primaryWorktree, ensureRemoteName, ensureRemoteUrl);
      const bootstrapStatus = await deps.startWorktreeBootstrap({
        directory, projectDirectory: requestedDirectory, primaryWorktree, localBranch,
        setUpstream: false, upstreamRemote: '', upstreamBranch: '', ensureRemoteName, ensureRemoteUrl,
        startCommand: input.startCommand, contributorFork, hydrateCheckout: options.hydrateCheckout,
        checkoutRemoteName: await deps.networkRemoteName(primaryWorktree, ensureRemoteName),
        bootstrapStore: options.bootstrapStore, populated: true, resumed: true, disposeInstance: options.disposeInstance,
      });
      const result: WorktreeCreateResult = {
        head, name: basename(directory), branch: localBranch, path: directory, directoryCreated: true, bootstrapStatus,
      };
      if (contributorFork) result.provenance = contributorProvenanceResult(value);
      return result;
    });
  },
});
