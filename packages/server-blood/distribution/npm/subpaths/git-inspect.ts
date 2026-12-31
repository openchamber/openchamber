import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { binding } from './native.js';
import { cleanBranchName } from './lib/git/existing-branch-refs.js';
import { normalizeGitOutputPath } from './lib/git/output-path.js';
import { readPorcelainStatus } from './lib/git/status-layout.js';
import { readProjectStartCommand } from './lib/opencode/project-start-command.js';
import type { PostCheckoutHookAction } from './lib/git/service-contracts.js';
import type { Setup } from './git-setup.js';

type API = typeof import('../contracts/lib/git/service.js');
type Operations = Pick<API, 'inspectContributorCheckoutActions' | 'configureRepositoryTransport' | 'canonicalizeWorktreeState'>;
type Dependencies = Setup & Pick<API, 'resolvePrimaryWorktreeRoot' | 'isGitRepository'> & {
  repository(directory: string): Promise<{ git: Parameters<typeof readPorcelainStatus>[0] }>;
};
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('base64url');
const actions = binding<(head: string, hook: PostCheckoutHookAction | null, project: string, extra: string, digest: typeof hash) =>
  Awaited<ReturnType<API['inspectContributorCheckoutActions']>>>('git.checkoutActions');
const helpers = binding<(values: string[], next: string | null) => string[] | null>('git.helperUpdate');
export function inspectWorktree({ directoryPath, project, bootstrap, runGitCommand: run, runChecked, repository,
  resolvePrimaryWorktreeRoot, isGitRepository }: Dependencies): Operations {
  async function gitPath(cwd: string, name: string) {
    const result = await run(cwd, ['rev-parse', '--git-path', name]);
    const path = result.success && directoryPath(normalizeGitOutputPath(result.stdout.trim()));
    return path && resolve(cwd, path);
  }
  async function hook(cwd: string): Promise<PostCheckoutHookAction | null> {
    const folder = await gitPath(cwd, 'hooks');
    if (!folder) return null;
    const path = resolve(folder, 'post-checkout');
    let handle;
    try {
      handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW);
      const info = await handle.stat();
      if (!info.isFile() || process.platform !== 'win32' && !(info.mode & 0o111)) return null;
      const content = await handle.readFile();
      const git = await run(cwd, ['rev-parse', '--absolute-git-dir']);
      const gitDir = normalizeGitOutputPath(git.stdout.trim());
      if (!git.success || !gitDir) return null;
      return { kind: 'post-checkout-hook', path, content, contentDigest: hash(content), gitDir, workTree: resolve(cwd) };
    } catch { return null; }
    finally { await handle?.close().catch(() => undefined); }
  }
  async function attention(cwd: string) {
    const status = await readPorcelainStatus((await repository(cwd)).git, ['-unormal']);
    const marker = async (name: string) => {
      const path = await gitPath(cwd, name);
      return path && await stat(path).catch(() => null);
    };
    if (status.current && (await run(cwd, ['rev-parse', '--verify', 'MERGE_HEAD'])).success) return 'merge';
    if (await marker('rebase-merge') || await marker('rebase-apply')) return 'rebase';
    if (status.conflicted?.length) {
      if (await marker('CHERRY_PICK_HEAD')) return 'cherry-pick';
      if (await marker('REVERT_HEAD')) return 'revert';
    }
    return null;
  }
  return {
    async inspectContributorCheckoutActions(directory, provenance) {
      const head = (await runChecked(directory, ['rev-parse', 'HEAD'], 'Failed to inspect worktree HEAD')).stdout.trim().toLowerCase();
      if (head !== provenance.sourceSha) throw Object.assign(new Error('Contributor worktree HEAD changed'), { code: 'STALE_CONFIG', status: 409 });
      const action = await hook(directory);
      const start = await readProjectStartCommand((await resolvePrimaryWorktreeRoot(directory)).root);
      return actions(head, action, start || '', String(provenance.setupCommand || '').trim(), hash);
    },
    async canonicalizeWorktreeState(directory) {
      const dir = directoryPath(directory);
      if (!dir || !await isGitRepository(dir)) return { worktreeRoot: null, cwd: null, branch: null, headState: 'detached',
        worktreeStatus: 'not-a-repo', legacy: false, degraded: false, attentionReason: null };
      const cwd = await bootstrap.canonical(dir);
      const worktreeRoot = await project.context(dir, true).then(context => bootstrap.canonical(context.worktreeRoot)).catch(() => null);
      const read = async (argv: string[]) => {
        const result = await run(dir, argv).catch(() => null);
        return result?.success ? result.stdout.trim() : '';
      };
      const symbolic = await read(['symbolic-ref', '-q', 'HEAD']);
      const revision = symbolic ? '' : await read(['rev-parse', 'HEAD']);
      return { worktreeRoot, cwd, branch: symbolic ? cleanBranchName(symbolic) : revision.slice(0, 7) || null,
        headState: symbolic ? 'branch' : revision ? 'detached' : 'unborn', worktreeStatus: worktreeRoot ? 'ready' : 'invalid',
        legacy: false, degraded: false, attentionReason: await attention(dir).catch(() => null) };
    },
    async configureRepositoryTransport(directory, { credentialHelper = null, sshCommand = null } = {}) {
      const cwd = directoryPath(directory);
      if (!cwd) throw new Error('Git directory is required');
      const config = (...args: string[]) => run(cwd, ['config', '--local', ...args]);
      async function change(args: string[], message: string, allowed?: number) {
        const result = await config(...args);
        if (!result.success && result.exitCode !== allowed) throw new Error(result.stderr || `Failed to ${message}`);
        return result;
      }
      const key = 'credential.helper';
      const current = await change(['--get-all', key], 'read the repository credential helper', 1);
      const next = helpers(current.success ? current.stdout.replace(/\n$/, '').split('\n') : [], credentialHelper);
      if (next) {
        await change(['--unset-all', key], 'update the repository credential helper', 5);
        for (const helper of next) await change(['--add', key, helper], 'write the repository credential helper');
      }
      const flag = 'openchamber.credentialusehttppath';
      const setting = 'credential.useHttpPath';
      const owned = (await config('--get', flag)).success;
      if (credentialHelper && !owned) {
        if (!(await change(['--get', setting], 'read the repository credential settings', 1)).success) {
          for (const name of [setting, flag]) await change([name, 'true'], 'write the repository credential settings');
        }
      } else if (!credentialHelper && owned) {
        for (const name of [setting, flag]) await change(['--unset-all', name], 'remove the repository credential settings', 5);
      }
      const ssh = 'core.sshCommand';
      const prior = await config('--get', ssh);
      const value = prior.success ? prior.stdout.trim() : '';
      if (sshCommand && value !== sshCommand) await change([ssh, sshCommand], 'write the repository SSH command');
      if (!sshCommand && value.includes('ssh-wrapper.js')) await change(['--unset', ssh], 'remove the repository SSH command', 5);
      return true;
    },
  };
}
