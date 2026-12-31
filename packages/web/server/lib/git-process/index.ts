import { execFile as execFileInServer, spawn as spawnInServer } from 'node:child_process';
import type { ChildProcess, ExecFileOptions, Serializable, StdioOptions } from 'node:child_process';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import { Readable, Writable } from 'node:stream';
import { z } from 'zod';
import { PROCESS_TITLES, processTitleArgs, titledExecutable } from '../process-title.js';

const IDLE_STOP_MS = 60_000;

const HELPER_PROGRAM = `
const cp = require('child_process');
const running = new Map();
const send = (message) => { if (process.connected) process.send(message); };
const describe = (error) => {
  const fields = { message: String((error && error.message) || error) };
  for (const key of ['name', 'code', 'errno', 'syscall', 'path', 'spawnargs', 'killed', 'signal', 'cmd']) {
    if (error && error[key] !== undefined) fields[key] = error[key];
  }
  return fields;
};
const start = ({ id, kind, file, args, options }) => {
  if (kind === 'exec') {
    const { input, deadline, ...execOptions } = options;
    if (deadline !== undefined && (execOptions.timeout = Math.ceil(deadline - Date.now())) <= 0) {
      send({ kind: 'done', id, error: { message: 'Git ran out of time before it started', killed: true }, stdout: '', stderr: '' });
      return;
    }
    let child;
    try {
      child = cp.execFile(file, args, execOptions, (error, stdout, stderr) => {
        running.delete(id);
        send({ kind: 'done', id, error: error ? describe(error) : null, stdout, stderr });
      });
    } catch (error) {
      send({ kind: 'done', id, error: describe(error), stdout: '', stderr: '' });
      return;
    }
    running.set(id, child);
    if (child.pid) send({ kind: 'pid', id, pid: child.pid });
    if (input !== undefined && child.stdin) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
    return;
  }
  let child;
  try {
    if (options.deadline !== undefined && options.deadline <= Date.now()) throw Object.assign(new Error('Git ran out of time before it started'), { killed: true });
    child = cp.spawn(file, args, options);
  } catch (error) {
    send({ kind: 'error', id, error: describe(error) });
    send({ kind: 'close', id, code: null, signal: null });
    return;
  }
  child.detached = options.detached === true;
  running.set(id, child);
  if (child.pid) send({ kind: 'pid', id, pid: child.pid });
  if (child.stdout) child.stdout.on('data', (data) => send({ kind: 'data', id, stream: 1, data }));
  if (child.stderr) child.stderr.on('data', (data) => send({ kind: 'data', id, stream: 2, data }));
  if (child.stdin) child.stdin.on('error', () => {});
  child.on('error', (error) => send({ kind: 'error', id, error: describe(error) }));
  child.on('exit', (code, signal) => send({ kind: 'exit', id, code, signal }));
  child.on('close', (code, signal) => { running.delete(id); send({ kind: 'close', id, code, signal }); });
};
process.on('message', (message) => {
  if (message.kind === 'exec' || message.kind === 'spawn') return start(message);
  const child = running.get(message.id);
  if (!child) return;
  if (message.kind === 'write') child.stdin && child.stdin.write(message.data);
  else if (message.kind === 'end') child.stdin && child.stdin.end();
  else if (message.kind === 'kill') child.kill(message.signal);
  else if (message.kind === 'pause' || message.kind === 'resume') {
    const stream = message.stream === 1 ? child.stdout : child.stderr;
    if (stream) stream[message.kind]();
  }
});
process.on('disconnect', () => {
  for (const child of running.values()) {
    try {
      if (child.detached && process.platform !== 'win32' && child.pid) process.kill(-child.pid, 'SIGKILL');
      else child.kill('SIGKILL');
    } catch {}
  }
  process.exit(0);
});
`;

export type GitExecOptions = Pick<ExecFileOptions, 'env' | 'windowsHide' | 'maxBuffer' | 'timeout' | 'killSignal'> & {
  cwd?: string | undefined;
  encoding?: BufferEncoding | 'buffer';
  input?: string | Uint8Array;
  deadline?: number;
  signal?: AbortSignal | undefined;
};

export type GitSpawnOptions = Pick<ExecFileOptions, 'env' | 'windowsHide' | 'windowsVerbatimArguments'> & {
  cwd?: string | undefined;
  deadline?: number | undefined;
  stdio?: StdioOptions;
  detached?: boolean;
  shell?: false;
};

type GitOutput = { stdout: string | Buffer; stderr: string | Buffer };

const outputSchema = z.union([z.string(), z.instanceof(Uint8Array)]);
const signalSchema = z.string().nullable();
const errorFieldsSchema = z.object({
  message: z.string(),
  name: z.string().nullish(),
  code: z.union([z.string(), z.number()]).nullish(),
  errno: z.number().nullish(),
  syscall: z.string().nullish(),
  path: z.string().nullish(),
  spawnargs: z.array(z.string()).nullish(),
  killed: z.boolean().nullish(),
  signal: signalSchema.optional(),
  cmd: z.string().nullish(),
});
const replyIdSchema = z.object({ id: z.number() });
const helperMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('done'), id: z.number(), error: errorFieldsSchema.nullable(), stdout: outputSchema, stderr: outputSchema }),
  z.object({ kind: z.literal('pid'), id: z.number(), pid: z.number() }),
  z.object({ kind: z.literal('data'), id: z.number(), stream: z.union([z.literal(1), z.literal(2)]), data: z.instanceof(Uint8Array) }),
  z.object({ kind: z.literal('error'), id: z.number(), error: errorFieldsSchema }),
  z.object({ kind: z.enum(['exit', 'close']), id: z.number(), code: z.number().nullable(), signal: signalSchema }),
]);

type ErrorFields = z.infer<typeof errorFieldsSchema>;
type Output = z.infer<typeof outputSchema>;
type HelperMessage = z.infer<typeof helperMessageSchema>;

type HostMessage =
  | { kind: 'exec' | 'spawn'; id: number; file: string; args: string[]; options: ReturnType<typeof plainOptions> }
  | { kind: 'write'; id: number; data: Buffer }
  | { kind: 'end'; id: number }
  | { kind: 'kill'; id: number; signal: NodeJS.Signals | number }
  | { kind: 'pause' | 'resume'; id: number; stream: 1 | 2 };

const asOutput = (value: Output) => (value instanceof Uint8Array ? Buffer.from(value.buffer, value.byteOffset, value.byteLength) : value);

const reviveError = ({ message, ...fields }: ErrorFields) => {
  const error = new Error(message);
  for (const [key, value] of Object.entries(fields)) {
    if (value !== undefined) Object.assign(error, { [key]: value });
  }
  return error;
};

const helperFailed = (message: string) => Object.assign(new Error(message), { code: 'EGITHELPER' });
const helperStopped = () => helperFailed('The git helper process stopped');

const pipedAt = (stdio: StdioOptions | undefined, index: number) => {
  if (stdio === undefined || stdio === 'pipe' || stdio === 'overlapped') return true;
  if (!Array.isArray(stdio)) return false;
  const entry = stdio[index];
  return entry === undefined || entry === null || entry === 'pipe' || entry === 'overlapped';
};

class GitChild extends EventEmitter {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  pid: number | undefined;
  killed = false;
  exitCode: number | null = null;
  signalCode: string | null = null;
  private closed = false;
  private readonly pausedStreams = new Set<1 | 2>();
  private readonly host: GitProcessHost;
  private readonly id: number;

  readonly detached: boolean;

  constructor(host: GitProcessHost, id: number, { stdio, detached = false }: GitSpawnOptions) {
    super();
    this.detached = detached;
    this.host = host;
    this.id = id;
    this.stdout = pipedAt(stdio, 1) ? this.output(1) : null;
    this.stderr = pipedAt(stdio, 2) ? this.output(2) : null;
    this.stdin = pipedAt(stdio, 0) ? new Writable({
      write: (chunk: Buffer, _encoding, callback) => {
        host.send({ kind: 'write', id, data: chunk });
        callback();
      },
      final: (callback) => {
        host.send({ kind: 'end', id });
        callback();
      },
    }) : null;
  }

  private output(stream: 1 | 2) {
    return new Readable({
      read: () => {
        if (!this.pausedStreams.delete(stream) || this.closed) return;
        this.host.send({ kind: 'resume', id: this.id, stream });
      },
    });
  }

  private deliver(stream: 1 | 2, chunk: string | Buffer) {
    const target = stream === 1 ? this.stdout : this.stderr;
    if (!target || target.push(chunk) || this.pausedStreams.has(stream)) return;
    this.pausedStreams.add(stream);
    this.host.send({ kind: 'pause', id: this.id, stream });
  }

  kill(signal: NodeJS.Signals | number = 'SIGTERM') {
    if (this.exitCode !== null || this.signalCode !== null || this.closed) return false;
    this.killed = true;
    this.host.send({ kind: 'kill', id: this.id, signal });
    return true;
  }

  receive(message: HelperMessage) {
    if (message.kind === 'pid') {
      this.pid = message.pid;
      this.emit('spawn');
    }
    else if (message.kind === 'data') this.deliver(message.stream, asOutput(message.data));
    else if (message.kind === 'error') this.emit('error', reviveError(message.error));
    else if (message.kind === 'exit') this.exited(message.code, message.signal);
    else if (message.kind === 'close') this.close(message.code, message.signal);
  }

  stopped(error: Error) {
    if (this.closed) return;
    if (this.listenerCount('error') > 0) this.emit('error', error);
    this.close(null, 'SIGKILL');
  }

  private exited(code: number | null, signal: string | null) {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }

  private close(code: number | null, signal: string | null) {
    if (this.closed) return;
    this.closed = true;
    if (this.exitCode === null && this.signalCode === null) this.exited(code, signal);
    const streams = [this.stdout, this.stderr].filter((stream) => stream !== null);
    let open = streams.length;
    const closeWhenDrained = () => {
      open -= 1;
      if (open === 0) this.emit('close', code, signal);
    };
    if (open === 0) {
      process.nextTick(() => this.emit('close', code, signal));
      return;
    }
    for (const stream of streams) {
      stream.once('end', closeWhenDrained);
      stream.push(null);
      if (stream.readableFlowing === null) stream.resume();
    }
  }
}

type PendingExec = { resolve: (output: GitOutput) => void; reject: (error: Error) => void; pid?: number };

export class GitProcessHost {
  private helper: ChildProcess | null = null;
  private nextId = 1;
  private readonly execs = new Map<number, PendingExec>();
  private readonly children = new Map<number, GitChild>();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly startHelper: () => ChildProcess;
  private readonly idleStopMs: number;

  constructor(startHelper: () => ChildProcess = startHelperProcess, idleStopMs = IDLE_STOP_MS) {
    this.startHelper = startHelper;
    this.idleStopMs = idleStopMs;
  }

  execFile(file: string, args: string[], { signal, ...options }: GitExecOptions = {}) {
    return new Promise<GitOutput>((resolve, reject) => {
      if (signal?.aborted) throw stoppedBeforeStart();
      const id = this.begin();
      this.execs.set(id, { resolve, reject });
      this.send({ kind: 'exec', id, file, args, options: plainOptions(options) });
      signal?.addEventListener('abort', () => { if (this.execs.has(id)) this.send({ kind: 'kill', id, signal: 'SIGKILL' }); }, { once: true });
    });
  }

  spawn(file: string, args: readonly string[], options: GitSpawnOptions = {}) {
    const id = this.begin();
    const child = new GitChild(this, id, options);
    this.children.set(id, child);
    child.once('close', () => this.finish(id));
    this.send({ kind: 'spawn', id, file, args: [...args], options: plainOptions(options) });
    return child;
  }

  send(message: HostMessage) {
    const helper = this.ensureHelper();
    if (helper.connected) helper.send(message);
  }

  stop() {
    const helper = this.helper;
    if (!helper) return;
    this.helper = null;
    if (helper.connected) helper.disconnect();
    helper.kill('SIGKILL');
    this.failRunning();
  }

  get running() {
    return this.execs.size + this.children.size;
  }

  private begin() {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    const id = this.nextId;
    this.nextId += 1;
    this.ensureHelper().channel?.ref();
    return id;
  }

  private finish(id: number) {
    this.execs.delete(id);
    this.children.delete(id);
    if (this.running > 0) return;
    this.helper?.channel?.unref();
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      this.idleTimer = null;
      if (this.running === 0) this.stop();
    }, this.idleStopMs);
    this.idleTimer.unref();
  }

  private ensureHelper() {
    if (this.helper) return this.helper;
    const helper = this.startHelper();
    this.helper = helper;
    const gone = () => {
      if (this.helper !== helper) return;
      this.helper = null;
      this.failRunning();
    };
    helper.on('message', (message: Serializable) => {
      const parsed = helperMessageSchema.safeParse(message);
      if (parsed.success) {
        this.receive(parsed.data);
        return;
      }
      const reply = replyIdSchema.safeParse(message);
      if (reply.success) this.failOne(reply.data.id, helperFailed('The git helper process sent a reply that could not be read'));
    });
    helper.on('error', gone);
    helper.on('disconnect', gone);
    helper.on('exit', gone);
    return helper;
  }

  private receive(message: HelperMessage) {
    if (message.kind === 'pid' && this.execs.has(message.id)) {
      const pending = this.execs.get(message.id);
      if (pending) pending.pid = message.pid;
      return;
    }
    if (message.kind === 'done') {
      const pending = this.execs.get(message.id);
      if (!pending) return;
      this.finish(message.id);
      const stdout = asOutput(message.stdout);
      const stderr = asOutput(message.stderr);
      if (message.error) pending.reject(Object.assign(reviveError(message.error), { stdout, stderr }));
      else pending.resolve({ stdout, stderr });
      return;
    }
    this.children.get(message.id)?.receive(message);
  }

  private failOne(id: number, error: Error) {
    const pending = this.execs.get(id);
    if (pending) {
      this.finish(id);
      killOrphan(pending.pid, false);
      pending.reject(error);
      return;
    }
    const child = this.children.get(id);
    killOrphan(child?.pid, child?.detached ?? false);
    child?.stopped(error);
  }

  private failRunning() {
    for (const id of [...this.execs.keys(), ...this.children.keys()]) this.failOne(id, helperStopped());
  }
}

const plainOptions = (options: GitExecOptions | GitSpawnOptions): GitExecOptions | GitSpawnOptions => (
  { ...options, env: options.env ?? process.env, windowsHide: true }
);

const killOrphan = (pid: number | undefined, detached: boolean) => {
  if (!pid) return;
  try {
    if (process.platform === 'win32') {
      spawnInServer('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
      return;
    }
    process.kill(detached ? -pid : pid, 'SIGKILL');
  } catch {
    return;
  }
};

export const startHelperProcess = () => {
  const helper = spawnInServer(titledExecutable(PROCESS_TITLES.git), [...processTitleArgs(PROCESS_TITLES.git), '-e', HELPER_PROGRAM], {
    cwd: os.tmpdir(),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: '' },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    serialization: 'advanced',
    windowsHide: true,
  });
  helper.unref();
  helper.channel?.unref();
  return helper;
};

export interface GitProcess extends EventEmitter {
  readonly stdin: Writable | null;
  readonly stdout: Readable | null;
  readonly stderr: Readable | null;
  readonly pid?: number | undefined;
  readonly exitCode: number | null;
  readonly signalCode: string | null;
  kill(signal?: NodeJS.Signals | number): boolean;
  unref?(): void;
}

export type StartGit = (file: string, args: readonly string[], options?: GitSpawnOptions) => GitProcess;

const forksTheServer = !process.versions.bun;
const stoppedBeforeStart = () => Object.assign(new Error('Git was stopped before it started'), { killed: true });

const gitProcesses = new GitProcessHost();

const execInServer = (file: string, args: string[], { input, deadline, signal, ...options }: GitExecOptions) => (
  new Promise<GitOutput>((resolve, reject) => {
    if (signal?.aborted) return reject(stoppedBeforeStart());
    const timeout = deadline === undefined ? options.timeout : Math.ceil(deadline - Date.now());
    if (deadline !== undefined && timeout !== undefined && timeout <= 0) return reject(Object.assign(new Error('Git ran out of time before it started'), { killed: true }));
    const child = execFileInServer(file, args, { ...options, timeout, windowsHide: true }, (error, stdout, stderr) => (
      error ? reject(Object.assign(error, { stdout, stderr })) : resolve({ stdout, stderr })
    ));
    signal?.addEventListener('abort', () => child.kill('SIGKILL'), { once: true });
    if (input === undefined || !child.stdin) return;
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  })
);

export function execGit(file: string, args: string[], options: GitExecOptions & { encoding: 'buffer' }): Promise<{ stdout: Buffer; stderr: Buffer }>;
export function execGit(file: string, args: string[], options?: GitExecOptions & { encoding?: BufferEncoding }): Promise<{ stdout: string; stderr: string }>;
export function execGit(file: string, args: string[], options?: GitExecOptions): Promise<GitOutput>;
export async function execGit(file: string, args: string[], options: GitExecOptions = {}) {
  const withEncoding = { encoding: 'utf8' as const, ...options };
  return forksTheServer ? gitProcesses.execFile(file, args, withEncoding) : execInServer(file, args, withEncoding);
}

export const spawnGit: StartGit = (file, args, options = {}) => {
  if (!forksTheServer && options.deadline !== undefined && options.deadline <= Date.now()) throw Object.assign(new Error('Git ran out of time before it started'), { killed: true });
  return forksTheServer ? gitProcesses.spawn(file, args, options) : spawnInServer(file, args, { ...options, windowsHide: true });
};
