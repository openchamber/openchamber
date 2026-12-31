import { setTimeout as delay } from 'node:timers/promises';
import { binding } from './native.js';
import { disposeWorktree } from './git-bootstrap.js';
import { failure } from './git-populate.js';
import type { worktreeRemoval } from './git-remove.js';
import { knownWorktreeBootstrapFailureCode, worktreeBootstrapFailureMessage } from './lib/git/worktree-bootstrap-storage.js';
import { recordCheckoutFailure } from './lib/git/worktree-population-recovery.js';
import type { BootstrapStore, WorktreeBootstrapTask as Task } from './lib/git/service-contracts.js';
import { readProjectStartCommand } from './lib/opencode/project-start-command.js';
import { isRecord, isString } from './lib/shared/guards.js';
type API = typeof import('../contracts/lib/git/service.js');
export type Setup = Parameters<typeof worktreeRemoval>[0] & Pick<API, 'populateWorktreeWithLockRecovery' | 'getStatus'>;
const verifyHydration = binding<(value: Awaited<ReturnType<NonNullable<Task['hydrateCheckout']>>>) => void>('git.checkoutHydration');
export function setupWorktree({ bootstrap, project, runGitCommand: run, runChecked, populateWorktreeWithLockRecovery: populate }: Setup) {
  const { state, persist } = bootstrap;
  async function pending(directory: string, store?: BootstrapStore) {
    try { return await persist(directory, state('pending', 'directory-created'), store); }
    catch (error) {
      if (!isRecord(error) || error.code !== 'WORKTREE_BOOTSTRAP_PERSISTENCE_FAILED') throw error;
      const current = bootstrap.states.get(await bootstrap.canonical(directory));
      if (!current) throw error;
      return current;
    }
  }
  async function scripts(task: Task, signal: AbortSignal) {
    const { carryProjectFiles } = await import('./lib/node-self/project-files.js');
    await carryProjectFiles(task.projectDirectory, task.directory, run);
    const start = await readProjectStartCommand(task.projectDirectory);
    for (const command of [start, task.startCommand]) {
      if (!command) continue;
      const result = await project.commands.execute(task.directory, command, { signal });
      if (!result.success) {
        console.warn(command === start ? 'Worktree project start command failed:' : 'Worktree start command failed:',
          result.message || result.stderr || result.stdout);
        break;
      }
    }
  }
  async function upstream(task: Task) {
    const { primaryWorktree: root, ensureRemoteName, ensureRemoteUrl, localBranch, upstreamRemote: remote, upstreamBranch: branch } = task;
    if (ensureRemoteName && ensureRemoteUrl) await project.remotes.ensureRemoteWithUrl(root, ensureRemoteName, ensureRemoteUrl);
    if (!remote || !branch || !localBranch) return;
    const ref = `${remote}/${branch}`;
    if ((await run(root, ['show-ref', '--verify', '--quiet', `refs/remotes/${ref}`])).success) {
      await runChecked(task.directory, ['branch', `--set-upstream-to=${ref}`, localBranch], `Failed to set upstream to ${ref}`);
    }
  }
  async function failed<Failure>(directory: string, store: BootstrapStore | undefined, error: Failure, creating: boolean) {
    const fields = isRecord(error) ? error : null;
    const hydration = !creating && fields?.hydration;
    const text = error instanceof Error ? error.message : String(error);
    const length = !hydration && /file ?name too long/i.test(text);
    const authentication = fields?.reason === 'needs-attention' || fields?.code === 'AUTHENTICATION_REQUIRED';
    const code = hydration ? fields?.code : length ? 'PATH_LENGTH_LIMIT' : authentication ? 'AUTHENTICATION_REQUIRED'
      : knownWorktreeBootstrapFailureCode(fields?.code) ?? 'UNKNOWN';
    const reason = hydration ? error instanceof Error ? error.message : 'Worktree checkout hydration did not complete'
      : length && !creating ? failure(text).message : worktreeBootstrapFailureMessage(code, false)
      ?? `Worktree ${creating ? 'creation' : 'bootstrap'} failed. Inspect the checkout and repair it before use.`;
    const previous = bootstrap.states.get(await bootstrap.canonical(directory));
    const phase = !creating && previous?.phase === 'git-ready' ? 'git-ready' : 'directory-created';
    return persist(directory, state('failed', phase, isString(reason) ? reason : null, hydration, code), store).catch(() => null);
  }
  async function start(task: Task) {
    const { directory, bootstrapStore: store, hydrateCheckout } = task;
    const initial = await pending(directory, store);
    if (initial.status !== 'pending') return initial;
    const cancel = new AbortController();
    const job = delay(0).then(async () => {
      if (!task.populated) await populate(directory);
      if (hydrateCheckout) verifyHydration(await hydrateCheckout({ directory, parentRemoteName: task.checkoutRemoteName }));
      if (task.setUpstream) await upstream(task).catch(error => console.warn('Worktree upstream configuration failed:', error.message));
      if (task.resumed) await disposeWorktree(task.disposeInstance, directory);
      await persist(directory, state('pending', 'git-ready'), store);
      if (!task.contributorFork) await scripts(task, cancel.signal).catch(error => console.warn('Worktree start script task failed:', error.message));
      await persist(directory, state('ready', 'setup-ready'), store);
    }).catch(async error => {
      const value = await failed(directory, store, error, false);
      if (value) await recordCheckoutFailure(directory, value.updatedAt, !task.contributorFork && !!task.startCommand?.trim()).catch(() => undefined);
      console.warn('Worktree bootstrap task failed:', error instanceof Error ? error.message : String(error));
    });
    bootstrap.track(directory, cancel, job);
    return initial;
  }
  return { start, pending, failed };
}
