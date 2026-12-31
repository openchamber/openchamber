import { spawn } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { directoryReachability, directoryUnreachableError } from './lib/directory-reachability/index.js';
import type { StartCommandOptions, StartCommandResult, WorktreeRemovalInput } from './lib/git/service-contracts.js';
import type { bootstrapOperations } from './git-bootstrap.js';

type API = typeof import('../contracts/lib/git/service.js');
export function shownFailure(result: StartCommandResult) {
  const message = result.message || '';
  const output = `${result.stderr || ''}\n${result.stdout || ''}`.trim();
  const text = output && (!message || message.startsWith('Command failed:')) ? output : message || 'the command exited with an error';
  return text.length > 2000 ? `...${text.slice(-2000)}` : text;
}
export function worktreeCommands(build: API['buildGitEnv'], bootstrap: ReturnType<typeof bootstrapOperations>) {
  async function execute(directory: string, command?: string, { timeoutMs = 0, signal, env }: StartCommandOptions = {}): Promise<StartCommandResult> {
    const text = String(command || '').trim();
    if (!text) return { success: true };
    const environment = { ...await build(directory), ...env };
    if (await directoryReachability.isUnreachable(directory)) return { success: false, message: directoryUnreachableError(directory).message };
    const cancelled = `${text} was cancelled`;
    if (signal?.aborted) return { success: false, message: cancelled };
    const win = process.platform === 'win32';
    return new Promise(done => {
      const child = spawn(win ? 'cmd' : 'bash', [win ? '/c' : '-lc', text], {
        cwd: directory, env: environment, windowsHide: true, detached: !win, stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stopped = '';
      const output = { stdout: '', stderr: '' };
      function stop(message: string) {
        if (stopped) return;
        stopped = message;
        if (child.pid) {
          if (win) {
            spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
              .once('error', () => child.kill('SIGKILL'));
          } else {
            try { process.kill(-child.pid, 'SIGKILL'); } catch { child.kill('SIGKILL'); }
          }
        }
        child.stdout.destroy();
        child.stderr.destroy();
      }
      for (const stream of ['stdout', 'stderr'] as const) {
        child[stream].setEncoding('utf8').on('data', (data: string) => {
          output[stream] += data;
          if (output.stdout.length + output.stderr.length > 20 * 1024 * 1024) stop(`${text} wrote too much output`);
        });
      }
      const cancel = () => stop(cancelled);
      signal?.addEventListener('abort', cancel, { once: true });
      const timer = timeoutMs > 0 ? setTimeout(() => stop(`${text} did not finish within ${Math.round(timeoutMs / 1000)} seconds`), timeoutMs) : undefined;
      function finish(result: StartCommandResult) {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        done({ ...result, ...output });
      }
      child.once('error', error => finish({ success: false, message: error.message }));
      child.once('close', code => finish(!stopped && code === 0 ? { success: true }
        : { success: false, message: stopped || output.stderr.trim() || `Command failed: ${text}` }));
    });
  }
  async function teardown(directory: string, { teardownCommand, isContributorCheckout }: WorktreeRemovalInput) {
    if (!teardownCommand?.trim() || !await stat(directory).catch(() => null)) return;
    if (bootstrap.states.get(await bootstrap.canonical(directory))?.status === 'failed') return;
    const fail = (reason: string) => Object.assign(new Error(reason), { code: 'WORKTREE_TEARDOWN_FAILED' });
    if (isContributorCheckout instanceof Function && await isContributorCheckout(directory).catch(error => {
      throw fail(`Could not tell whether this checkout holds a contributor's code, so no teardown command ran and the worktree was kept: ${error?.message || error}`);
    })) return;
    const result = await execute(directory, teardownCommand, { timeoutMs: 300000 });
    if (!result.success) throw fail(`Worktree teardown command failed, so the worktree was kept: ${shownFailure(result)}`);
  }
  return { execute, teardown };
}
