import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { binding } from './native.js';
import { spawnGit, type GitProcess } from './lib/git-process/index.js';
import { NETWORK_OPERATION_TIMEOUT_MS, operationError } from './lib/git/network-phase.js';
import { isRecord } from './lib/shared/guards.js';
import { createGitRedactor, redactGitText } from './lib/git/redaction.js';
import type { ExecutionControls, NetworkOperationsOptions, PhaseOptions, RunOptions, RunResult, TransportContext,
  TransportPlan } from './lib/git/network-execution-contracts.js';
type API = typeof import('../contracts/lib/git/network-operations.js');
const config = binding<(output: string) => string | null>('git.trustedDirectories');
const failure = binding<(detail: string) => string>('git.transportFailure');
export const rejection = binding<(detail: string) => string | null>('git.remoteRejection');
export const createTrustedDirectoriesConfig: API['createTrustedDirectoriesConfig'] = ({
  gitBinary = 'git', inheritedEnv = process.env, spawnImpl = spawnGit, fsImpl = fs, pathImpl = path, tmpdir = os.tmpdir,
} = {}) => {
  let directory: Promise<string> | undefined;
  const read = () => new Promise<string | null>(resolve => {
    let child: GitProcess;
    try {
      child = spawnImpl(gitBinary, ['config', '--null', '--includes', '--get-all', 'safe.directory'], {
        cwd: tmpdir(), env: { ...inheritedEnv }, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'],
      });
    } catch { resolve(null); return; }
    const chunks: Buffer[] = [];
    const timer = setTimeout(() => child.kill(), 5000);
    timer.unref?.();
    child.stdout?.on('data', chunk => chunks.push(chunk));
    child.once('error', () => { clearTimeout(timer); resolve(null); });
    child.once('close', code => {
      clearTimeout(timer);
      resolve(code === 0 ? config(Buffer.concat(chunks).toString()) : null);
    });
  });
  async function write(content: string) {
    directory ??= fsImpl.mkdtemp(pathImpl.join(tmpdir(), 'openchamber-git-trust-')).catch(error => {
      directory = undefined;
      throw error;
    });
    const target = pathImpl.join(await directory, 'config');
    const temporary = `${target}.${randomUUID()}.tmp`;
    await fsImpl.writeFile(temporary, content, { encoding: 'utf8', mode: 0o600 });
    await fsImpl.rename(temporary, target);
    return target;
  }
  return async () => {
    const content = await read();
    if (!content) return null;
    try { return await write(content); }
    catch (error) {
      if (!isRecord(error) || error.code !== 'ENOENT') throw error;
      directory = undefined;
      return write(content);
    }
  };
};
const limit = 65536;
function attachResult<T>(cause: T, result: RunResult<string | Buffer>) {
  if (isRecord(cause)) Object.assign(cause, result, { code: cause.code || result.code });
}
function capture(max: number) {
  const parts: Buffer[] = [];
  let size = 0;
  return {
    add(chunk: Buffer) {
      const data = Buffer.from(chunk);
      if (size < max) parts.push(data.subarray(0, max - size));
      size += data.length;
      return size <= max;
    },
    bytes: () => Buffer.concat(parts),
  };
}
type Extra = Pick<RunOptions, 'transfer' | 'transferRole' | 'input'> & { cwd?: string; localRefCleanup?: boolean };
type Location = Pick<TransportPlan, 'operationId' | 'directory' | 'destination' | 'temporaryDirectory'>;
export type Processes = ReturnType<typeof networkProcesses>;
export function networkProcesses({ gitBinary = 'git', spawnImpl = spawnGit, inheritedEnv = process.env, platform = process.platform,
  timeoutMs = NETWORK_OPERATION_TIMEOUT_MS, resolveRef, resolveSymbolicRef, resolveRemoteFetchMapping }: NetworkOperationsOptions) {
  function cancelChild(child: GitProcess) {
    if (child.exitCode !== null || child.signalCode) return;
    const pid = child.pid;
    if (pid === undefined || !Number.isInteger(pid)) {
      child.once('spawn', () => cancelChild(child));
      return;
    }
    function terminate(force: boolean) {
      try {
        if (platform === 'win32') {
          const args = ['/pid', String(pid), '/t'];
          if (force) args.push('/f');
          spawnImpl('taskkill', args, { shell: false, windowsHide: true, stdio: 'ignore' }).unref?.();
        } else {
          const signal = force ? 'SIGKILL' : 'SIGTERM';
          try { process.kill(-Number(pid), signal); } catch { child.kill(signal); }
        }
      } catch { return; }
    }
    terminate(false);
    const timer = setTimeout(() => {
      if (child.exitCode === null && !child.signalCode) terminate(true);
    }, 1000);
    timer.unref?.();
    child.once('close', () => clearTimeout(timer));
  }
  async function run(options: RunOptions & { rawOutput: true }): Promise<RunResult<Buffer>>;
  async function run(options: RunOptions & { rawOutput?: false }): Promise<RunResult>;
  async function run(options: RunOptions): Promise<RunResult<string | Buffer>>;
  async function run(options: RunOptions): Promise<RunResult<string | Buffer>> {
    const { controls, onStdout, input, cwd, env, binary = gitBinary, args, allowAfterCancellation = false } = options;
    if (options.transfer) await controls?.markTransferStarted(options.transferRole);
    const remaining = options.deadline - Date.now();
    if (remaining <= 0) throw operationError('TIMEOUT', 'Git network operation timed out', 408, { timedOut: true });
    const child = spawnImpl(binary, args, { cwd, env, shell: false, windowsHide: true, detached: platform !== 'win32',
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'] });
    const stdout = capture(options.maxOutputBytes ?? limit);
    const stderr = capture(limit);
    let timedOut = false;
    let overflow = false;
    let inputError: unknown;
    let pending = Promise.resolve();
    const stream = child.stdout;
    const end = stream && onStdout ? new Promise<void>(resolve => stream.once('end', resolve)) : Promise.resolve();
    const stop = <T>(error: T) => { inputError = error; cancelChild(child); };
    stream?.on('data', (chunk: Buffer) => {
      if (onStdout) {
        stream.pause();
        pending = pending.then(() => onStdout(chunk)).catch(stop).finally(() => stream.resume());
      } else if (!stdout.add(chunk) && options.requireCompleteOutput && !overflow) {
        overflow = true;
        cancelChild(child);
      }
    });
    child.stderr?.on('data', stderr.add);
    const timer = setTimeout(() => { timedOut = true; cancelChild(child); }, remaining);
    timer.unref?.();
    return new Promise((resolve, reject) => {
      let done = false;
      function settle<T>(error: T, code: number | null, signal: NodeJS.Signals | null) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        controls?.detachChild(child);
        const cancelled = controls?.isCancellationRequested() ?? false;
        const result = { code, signal, timedOut, cancelled, stdout: options.rawOutput ? stdout.bytes() : stdout.bytes().toString(),
          stderr: stderr.bytes().toString() };
        const cause: unknown = error || inputError;
        if (overflow) reject(operationError('LFS_DISCOVERY_LIMIT_EXCEEDED', 'Checkout discovery output exceeds its byte limit', 409, { cancelled, timedOut }));
        else if (cause) {
          attachResult(cause, result);
          reject(cause);
        } else resolve(result);
      }
      child.once('error', cause => { void pending.then(() => settle(cause, null, null)); });
      child.once('close', (code, signal) => { void end.then(() => pending).then(() => settle(null, code, signal)); });
      try { controls?.attachChild(child, { allowAfterCancellation }); }
      catch (cause) {
        cancelChild(child);
        settle(cause, null, null);
        return;
      }
      if (input !== undefined) {
        child.stdin?.on('error', stop);
        child.stdin?.end(input);
      }
    });
  }
  const localEnv = () => ({ ...inheritedEnv, GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_NO_REPLACE_OBJECTS: '1' });
  async function query(cwd: string, args: string[], { controls, deadline = Date.now() + timeoutMs }: PhaseOptions = {}) {
    const result = await run({ cwd, args, env: localEnv(), controls, deadline });
    if (result.code !== 0 || result.cancelled || result.timedOut) throw operationError(result.timedOut ? 'TIMEOUT' : 'STALE_CONFIG',
      redactGitText(result.stderr) || 'Git repository state is unavailable', 409, result);
    return result.stdout.trim();
  }
  async function checkBranchName(cwd: string, name: string) {
    const result = await run({ cwd, args: ['check-ref-format', '--branch', name], env: localEnv(), deadline: Date.now() + timeoutMs });
    return !result.timedOut && !result.cancelled && result.code === 0 ? result.stdout.trim() : null;
  }
  async function mapping(cwd: string, remote: string, { controls, deadline = Date.now() + timeoutMs }: PhaseOptions = {}) {
    const args = ['config', '--includes', '--null', '--get-all', `remote.${remote}.fetch`];
    const message = 'Remote Fetch configuration is unavailable';
    const result = await run({ cwd, args, env: { ...inheritedEnv, GIT_CONFIG: undefined }, controls, deadline,
      maxOutputBytes: 8192, requireCompleteOutput: true }).catch(cause => {
      if (cause?.timedOut || cause?.cancelled) throw cause;
      throw operationError('STALE_CONFIG', message, 409);
    });
    if (result.cancelled || result.timedOut || (result.code !== 0 && result.code !== 1)) throw operationError('STALE_CONFIG', message, 409, result);
    return result.stdout;
  }
  async function command(plan: Location, controls: ExecutionControls, args: string[], context: TransportContext, deadline: number, extra: Extra = {}) {
    const cleanup = extra.localRefCleanup === true && args.length === 3 && args[0] === 'update-ref' && args[1] === '-d' &&
      args[2] === `refs/openchamber/network/${plan.operationId}`;
    const result = await run({ cwd: extra.cwd ?? plan.directory, args: [...context.configArgs, ...args], env: context.env, controls, deadline,
      transfer: extra.transfer === true, transferRole: extra.transferRole, input: extra.input, allowAfterCancellation: cleanup });
    if (result.code === 0 && !result.timedOut && (!result.cancelled || cleanup)) return result;
    const secrets = [...context.secrets, plan.directory, plan.destination, plan.temporaryDirectory];
    const detail = createGitRedactor({ secrets }).error(`${result.stderr}\n${result.stdout}`, 'Git transport failed');
    throw operationError(failure(detail), detail, 500, result);
  }
  return { run, query, command, cancelChild, timeoutMs, checkBranchName,
    resolveRef: resolveRef ?? ((dir: string, ref: string, phase?: PhaseOptions) => query(dir, ['rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`], phase)),
    resolveSymbolicRef: resolveSymbolicRef ?? ((dir: string, phase?: PhaseOptions) => query(dir, ['symbolic-ref', '-q', 'HEAD'], phase)),
    resolveRemoteFetchMapping: resolveRemoteFetchMapping ?? mapping };
}
