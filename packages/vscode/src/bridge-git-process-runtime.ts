import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { PATHSPEC_MODE_ENV_NAMES } from '../../host-shared/lib/git/directory-entry.js';
import type { StartGit } from '../../host-shared/lib/git-process/index.js';
import { spawnOwnedProcess } from './owned-process';

const execFileAsync = promisify(execFile);
const gpgconfCandidates = ['gpgconf', '/opt/homebrew/bin/gpgconf', '/usr/local/bin/gpgconf'];

const isSocketPath = async (candidate: string): Promise<boolean> => {
  if (!candidate) {
    return false;
  }
  try {
    const stat = await fs.promises.stat(candidate);
    return stat.isSocket();
  } catch {
    return false;
  }
};

const resolveSshAuthSock = async (): Promise<string | undefined> => {
  const existing = (process.env.SSH_AUTH_SOCK || '').trim();
  if (existing) {
    return existing;
  }

  if (process.platform === 'win32') {
    return undefined;
  }

  const gpgSock = path.join(os.homedir(), '.gnupg', 'S.gpg-agent.ssh');
  if (await isSocketPath(gpgSock)) {
    return gpgSock;
  }

  const runGpgconf = async (args: string[]): Promise<string> => {
    for (const candidate of gpgconfCandidates) {
      try {
        const { stdout } = await execFileAsync(candidate, args);
        return String(stdout || '');
      } catch {
        continue;
      }
    }
    return '';
  };

  const candidate = (await runGpgconf(['--list-dirs', 'agent-ssh-socket'])).trim();
  if (candidate && await isSocketPath(candidate)) {
    return candidate;
  }

  if (candidate) {
    await runGpgconf(['--launch', 'gpg-agent']);
    const retried = (await runGpgconf(['--list-dirs', 'agent-ssh-socket'])).trim();
    if (retried && await isSocketPath(retried)) {
      return retried;
    }
  }

  return undefined;
};

export const baseGitEnv = (): NodeJS.ProcessEnv => {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  for (const name of Object.keys(env)) if (PATHSPEC_MODE_ENV_NAMES.has(name.toUpperCase())) delete env[name];
  return env;
};

const buildGitEnv = async (withSshAgent = true): Promise<NodeJS.ProcessEnv> => {
  const env = baseGitEnv();
  if (withSshAgent && (!env.SSH_AUTH_SOCK || !env.SSH_AUTH_SOCK.trim())) {
    const resolved = await resolveSshAuthSock();
    if (resolved) {
      env.SSH_AUTH_SOCK = resolved;
    }
  }
  return env;
};

const activeProcesses = new Set<ReturnType<typeof spawnOwnedProcess>>();
let shutdown: Promise<void> | null = null;

export const stopGitProcesses = (): Promise<void> => {
  if (!shutdown) shutdown = (async () => {
    const results = await Promise.allSettled([...activeProcesses].map((process) => process.terminate()));
    for (const result of results) {
      if (result.status === 'rejected') console.warn('Failed to stop a Git process:', result.reason);
    }
  })();
  return shutdown;
};

export const startInteractiveGit = async (binary: string, args: string[], cwd: string) => {
  const env = await buildGitEnv();
  if (shutdown) throw new Error('Git runtime is shutting down');
  const process = spawnOwnedProcess(binary, args, { cwd, env, stdinLeaseGraceMs: 1000 });
  activeProcesses.add(process);
  void process.closed.then(() => activeProcesses.delete(process));
  return process.child;
};

export const spawnGit: StartGit = (binary, args, { cwd } = {}) => {
  if (shutdown) throw new Error('Git runtime is shutting down');
  const process = spawnOwnedProcess(binary, [...args], { cwd, env: baseGitEnv() });
  activeProcesses.add(process);
  void process.closed.then(() => activeProcesses.delete(process));
  process.child.stderr.resume();
  return process.child;
};

export const execGit = async (
  args: string[], cwd: string, options: { binary?: string; timeoutMs?: number; env?: NodeJS.ProcessEnv; input?: string; local?: boolean; signal?: AbortSignal } = {},
): Promise<{ stdout: string; stderr: string; exitCode: number; failed?: true }> => {
  const readsEnd = Date.now() + (options.timeoutMs ?? 0);
  const env = { ...(await buildGitEnv(!options.local)), ...options.env };
  if (shutdown) return { stdout: '', stderr: 'Git runtime is shutting down', exitCode: 1, failed: true };
  const timeLeft = readsEnd - Date.now();
  if (options.timeoutMs && options.timeoutMs > 0 && timeLeft <= 0) return { stdout: '', stderr: `Git command timed out after ${options.timeoutMs}ms`, exitCode: 1, failed: true };
  if (options.signal?.aborted) return { stdout: '', stderr: 'Git command was cancelled', exitCode: 1, failed: true };
  const process = spawnOwnedProcess(options.binary ?? 'git', args, { cwd, env, input: options.input });
  activeProcesses.add(process);
  let stdout = '';
  let stderr = '';
  let stopped = '';
  let termination: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let cancel = () => {};
  process.child.stdout.setEncoding('utf8').on('data', (data: string) => { stdout += data; });
  process.child.stderr.setEncoding('utf8').on('data', (data: string) => { stderr += data; });
  try {
    const exit = await new Promise<Awaited<typeof process.closed>>((resolve, reject) => {
      void process.closed.then(resolve);
      const stop = (reason: string) => {
        if (stopped) return;
        stopped = reason;
        termination = process.terminate();
        void termination.catch(reject);
      };
      if (options.timeoutMs && options.timeoutMs > 0) timer = setTimeout(() => stop(`Git command timed out after ${options.timeoutMs}ms`), timeLeft);
      cancel = () => stop('Git command was cancelled');
      options.signal?.addEventListener('abort', cancel, { once: true });
    });
    await termination;
    if (stopped) return { stdout, stderr: stopped, exitCode: 1, failed: true };
    if (exit.error) return { stdout, stderr: exit.error.message, exitCode: 1, failed: true };
    if (exit.code === null) return { stdout, stderr: stderr || `Git terminated by ${exit.signal}`, exitCode: 1, failed: true };
    return { stdout, stderr, exitCode: exit.code };
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener('abort', cancel);
    void process.closed.then(() => activeProcesses.delete(process));
  }
};
