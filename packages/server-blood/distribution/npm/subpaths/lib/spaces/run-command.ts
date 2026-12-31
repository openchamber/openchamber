import { spawn, spawnSync, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { closeSync, fstatSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs';
import os from 'node:os';
import { join, win32 } from 'node:path';
import { Duplex } from 'node:stream';
import { SpaceError, spaceErrorProperty } from './errors.js';
import type { CommandOptions, CommandResult } from './command-contracts.js';
import { failureProperty } from './failure.js';
import type { CommandStream as PublishedStream } from '../../../contracts/lib/spaces/run-command.js';

export interface KillTreeOptions {
  platform?: NodeJS.Platform;
  kill?: (pid: number, signal: NodeJS.Signals) => void;
  systemRoot?: string;
}
export interface KillLiveTreesOptions extends KillTreeOptions {
  children?: Iterable<Pick<ChildProcess, 'pid'>>;
  spawnSyncProcess?: typeof spawnSync;
}
export interface KillProcessTreeOptions extends KillTreeOptions {
  spawnProcess?: typeof spawn;
  waitMs?: number;
}

const trees = new Set<ChildProcess>();
const grace = 5000;
const hidden = { shell: false, windowsHide: true } as const;
const valid = (pid: number | undefined): pid is number => pid !== undefined && Number.isInteger(pid) && pid > 1;
const taskkill = (root: string) => win32.join(root, 'System32', 'taskkill.exe');
const treeArgs = (pid: number) => ['/T', '/F', '/PID', String(pid)];
export const liveTreeCount = () => trees.size;
export function killLiveTrees({
  children = trees, platform = process.platform, systemRoot = process.env.SystemRoot,
  spawnSyncProcess = spawnSync, kill = process.kill,
}: KillLiveTreesOptions = {}) {
  for (const child of children) {
    const pid = child?.pid;
    if (!valid(pid)) continue;
    try {
      if (platform !== 'win32') kill(-pid, 'SIGKILL');
      else if (systemRoot) spawnSyncProcess(taskkill(systemRoot), treeArgs(pid), { ...hidden, stdio: 'ignore', timeout: grace });
    } catch { continue; }
  }
  if (children === trees) trees.clear();
}

function terminate(child: Pick<ChildProcess, 'kill'>) {
  try { child.kill('SIGKILL'); } catch { return; }
}

export async function killProcessTree(child: Pick<ChildProcess, 'pid' | 'kill'>, {
  spawnProcess = spawn, platform = process.platform, kill = process.kill,
  waitMs = grace, systemRoot = process.env.SystemRoot,
}: KillProcessTreeOptions = {}) {
  const pid = child?.pid;
  if (!valid(pid)) return false;
  if (platform !== 'win32') {
    try { kill(-pid, 'SIGKILL'); } catch { terminate(child); }
  } else if (!systemRoot) terminate(child);
  else await new Promise<void>(resolve => {
    const timer = setTimeout(resolve, waitMs);
    const finish = () => { clearTimeout(timer); resolve(); };
    const fallback = () => { terminate(child); finish(); };
    try {
      const killer = spawnProcess(taskkill(systemRoot), treeArgs(pid), { ...hidden, stdio: 'ignore' });
      killer.once('error', fallback);
      killer.once('exit', finish);
    } catch { fallback(); }
  });
  return true;
}

const spawnFailure = (file: string, cause: unknown, prefix = '') => new SpaceError('command_spawn_failed',
  `Could not start ${file}: ${prefix}${spaceErrorProperty(cause, 'message')}`, { errno: spaceErrorProperty(cause, 'code') ?? null });
const cleanup = () => killLiveTrees();

function errorOutput() {
  const dir = mkdtempSync(join(os.tmpdir(), 'openchamber-stderr-'));
  const unlink = () => rmSync(dir, { recursive: true, force: true });
  try {
    const fd = openSync(join(dir, 'stderr'), 'w+');
    return { fd, unlink, close() { try { closeSync(fd); } finally { unlink(); } } };
  } catch (error) { unlink(); throw error; }
}

export function runCommand(file: string, args: string[], options: CommandOptions = {}): Promise<CommandResult> {
  const limit = options.maxOutputBytes ?? 4194304;
  const timeout = options.timeoutMs ?? 60000;
  const waitMs = options.killWaitMs ?? grace;
  const { signal } = options;
  const group = options.killTree === true;
  const label = `${file} ${args[0] ?? ''}`;
  const aborted = () => signal?.reason instanceof SpaceError ? signal.reason :
    new SpaceError('command_aborted', `${label} was stopped by its caller`);
  const overflow = (stop: boolean) => new SpaceError('command_output_too_large',
    `${label} printed more than ${limit} bytes${stop ? ' and was stopped' : ''}`);
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(aborted());
    let output: ReturnType<typeof errorOutput> | undefined;
    try { if (options.keepAtExit === true) output = errorOutput(); }
    catch (error) { return reject(spawnFailure(file, error, 'no file for its output: ')); }
    let child: ChildProcess;
    try {
      child = spawn(file, args, { ...hidden, cwd: options.cwd, env: options.env,
        detached: group && process.platform !== 'win32', stdio: output ? ['pipe', 'ignore', output.fd] : 'pipe' });
    } catch (error) { output?.close(); return reject(spawnFailure(file, error)); }
    output?.unlink();
    if (group && !output) {
      if (!process.listeners('exit').includes(cleanup)) process.prependListener('exit', cleanup);
      trees.add(child);
      child.once('exit', () => trees.delete(child));
    }
    let settled = false;
    let closed = false;
    const timer = setTimeout(() => fail(new SpaceError('command_timeout',
      `${label} did not finish within ${timeout} ms and was stopped`)), timeout);
    function stop() { fail(aborted()); }
    function settle() {
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
    function fail(error: Error) {
      if (settled) return;
      settle();
      if (!group) { terminate(child); reject(error); return; }
      void killProcessTree(child, { waitMs }).then(() => {
        if (closed) return reject(error);
        const bound = setTimeout(reject, waitMs, error);
        child.once('close', () => { clearTimeout(bound); reject(error); });
      });
    }
    signal?.addEventListener('abort', stop, { once: true });
    let total = 0;
    function capture(stream: ChildProcess['stdout']) {
      const chunks: Buffer[] = [];
      let held = 0;
      stream?.on('data', (chunk: Buffer) => {
        if (settled) return;
        if (options.keepTail !== true) {
          total += chunk.length;
          if (total > limit) return fail(overflow(true));
        }
        chunks.push(chunk);
        held += chunk.length;
        while (held > limit && chunks[0]) {
          const head = chunks[0];
          if (held - limit < head.length) {
            chunks[0] = head.subarray(held - limit);
            held = limit;
          } else {
            chunks.shift();
            held -= head.length;
          }
        }
      });
      return () => Buffer.concat(chunks).toString();
    }
    const stdout = capture(child.stdout);
    const stderr = capture(child.stderr);
    child.once('error', error => {
      trees.delete(child);
      output?.close();
      output = undefined;
      fail(spawnFailure(file, error));
    });
    child.once('close', (code, reason) => {
      closed = true;
      try {
        if (settled) return;
        settle();
        if (code === null) return reject(new SpaceError('command_killed', `${label} was stopped by signal ${reason}`));
        if (!output) return resolve({ code, stdout: stdout(), stderr: stderr() });
        const size = fstatSync(output.fd).size;
        if (size > limit && options.keepTail !== true) return reject(overflow(false));
        const tail = Buffer.alloc(Math.min(limit, size));
        readSync(output.fd, tail, 0, tail.length, size - tail.length);
        resolve({ code, stdout: '', stderr: tail.toString() });
      } catch (error) {
        reject(new SpaceError('command_output_unreadable',
          `The output of ${label} could not be read back: ${spaceErrorProperty(error, 'message')}`, { exitCode: code }));
      } finally { output?.close(); }
    });
    child.stdin?.on('error', () => {}).end(options.stdin ?? '');
  });
}

export interface CommandStreamOptions {
  env?: NodeJS.ProcessEnv;
  exitGraceMs?: number;
  onExit?: (exit: { clean: boolean }) => void;
}
type WriteCallback = (error?: Error | null) => void;
export class CommandStream extends Duplex {
  #process: ChildProcessWithoutNullStreams;
  #label: string;
  #ended = false;
  #grace: number;
  #timer?: NodeJS.Timeout;
  timeout = 0;

  constructor(child: ChildProcessWithoutNullStreams, file: string, args: string[], options: CommandStreamOptions = {}) {
    super({ allowHalfOpen: false });
    this.#process = child;
    this.#label = `${file} ${args[0] ?? ''}`;
    this.#grace = options.exitGraceMs ?? 0;
    const { onExit } = options;
    let received = false;
    const diagnostic = Buffer.alloc(4096);
    let offset = 0;
    this.on('error', () => {});
    child.stdout.on('data', (chunk: Buffer) => {
      if (chunk.length) received = true;
      if (this.timeout > 0) this.setTimeout(this.timeout);
      if (!this.push(chunk)) child.stdout.pause();
    });
    child.stderr.on('data', (chunk: Buffer) => { offset += chunk.copy(diagnostic, offset); });
    child.stdin.on('error', error => {
      if (!this.#ended) this.destroy(this.#failure(`its input closed: ${failureProperty(error, 'code') ?? error.message}`));
    });
    child.once('error', error => { this.#ended = true; this.destroy(spawnFailure(file, error)); });
    child.once('close', (code, signal) => {
      this.#ended = true;
      onExit?.({ clean: code === 0 });
      if (this.destroyed) return;
      if (received && code === 0) { this.push(null); return; }
      const detail = diagnostic.toString('utf8', 0, offset).trim();
      const reason = code === null ? `stopped by signal ${signal}` : `exited with code ${code}`;
      this.destroy(this.#failure(detail ? `${reason}: ${detail}` : reason));
    });
  }
  #failure(message: string) { return new SpaceError('command_stream_failed', `${this.#label} ${message}`); }
  override _read() { this.#process.stdout.resume(); }
  override _write(chunk: Buffer | string, _encoding: BufferEncoding, callback: WriteCallback) {
    if (this.timeout > 0) this.setTimeout(this.timeout);
    if (this.#ended) callback(this.#failure('has ended'));
    else this.#process.stdin.write(chunk, callback);
  }
  override _final(callback: WriteCallback) {
    if (this.#ended) callback();
    else this.#process.stdin.end(callback);
  }
  override _destroy(error: Error | null, callback: (error: Error | null) => void) {
    clearTimeout(this.#timer);
    const child = this.#process;
    child.stdout.removeAllListeners('data');
    if (!this.#ended && this.#grace === 0) terminate(child);
    else if (!this.#ended) {
      child.stdout.resume();
      child.stdin.end();
      const bound = setTimeout(() => { if (!this.#ended) terminate(child); }, this.#grace).unref();
      child.once('close', () => clearTimeout(bound));
    }
    callback(error);
  }
  setTimeout(milliseconds: number, callback?: () => void) {
    clearTimeout(this.#timer);
    this.timeout = milliseconds;
    if (milliseconds > 0) {
      if (callback) this.once('timeout', callback);
      this.#timer = setTimeout(() => this.emit('timeout'), milliseconds).unref();
    } else if (callback) this.removeListener('timeout', callback);
    return this;
  }
  setNoDelay() { return this; }
  setKeepAlive() { return this; }
  ref() { return this; }
  unref() { return this; }
}

export function openCommandStream(file: string, args: string[], options?: CommandStreamOptions): PublishedStream;
export function openCommandStream(file: string, args: string[], options: CommandStreamOptions = {}): Duplex {
  try {
    const child = spawn(file, args, { ...hidden, env: options.env, stdio: 'pipe' });
    return new CommandStream(child, file, args, options);
  } catch (error) { throw spawnFailure(file, error); }
}
