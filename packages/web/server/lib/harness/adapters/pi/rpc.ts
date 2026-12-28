import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { parseJsonBoolean, parseJsonNumber, parseJsonRecord, parseJsonString, parseJsonText } from '../../../shared/external-json.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { spawnHarnessProcess, terminateHarnessProcessTree } from '../../process/spawn.js';

export type PiRpcEvent = JsonObject & { type: string };

export interface PiRpcExitInfo {
  code: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
}

interface PiRpcLaunch {
  command: string;
  args: readonly string[];
  cwd: string;
  env?: Record<string, string> | undefined;
}

export interface PiRpcProcessOptions {
  binary: string;
  args?: readonly string[];
  cwd: string;
  env?: Record<string, string> | undefined;
  requestTimeoutMs?: number;
  spawnProcess?: (options: { command: string; args: readonly string[]; cwd: string; env?: Record<string, string> | undefined }) => ChildProcessWithoutNullStreams;
}

interface PendingRequest {
  resolve: (value: JsonValue | null) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

const responseError = (response: JsonObject): string => (
  parseJsonString(response.error) ?? 'Pi RPC request failed'
);

export class PiRpcProcess {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly requestTimeoutMs: number;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly eventListeners = new Set<(event: PiRpcEvent) => void>();
  private readonly exitListeners = new Set<(info: PiRpcExitInfo) => void>();
  private readonly stderrListeners = new Set<(chunk: string) => void>();
  private stdoutBuffer = '';
  private nextRequestId = 0;
  private exited = false;
  private exitInfo: PiRpcExitInfo | null = null;
  private stderrTail = '';

  constructor(options: PiRpcProcessOptions) {
    this.requestTimeoutMs = options.requestTimeoutMs ?? 60_000;
    const launch: PiRpcLaunch = {
      command: options.binary,
      args: options.args ?? [],
      cwd: options.cwd,
    };
    if (options.env !== undefined) launch.env = options.env;
    this.child = options.spawnProcess ? options.spawnProcess(launch) : spawnHarnessProcess(launch);
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk: string) => this.handleStdout(chunk));
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk: string) => {
      this.stderrTail = `${this.stderrTail}${chunk}`.slice(-8192);
      for (const listener of this.stderrListeners) listener(chunk);
    });
    this.child.once('error', (error) => this.finish({ code: null, signal: null, error: error.message }));
    this.child.once('close', (code, signal) => this.finish({ code, signal, error: null }));
  }

  get pid(): number | undefined {
    return this.child.pid;
  }

  get exitedInfo(): PiRpcExitInfo | null {
    return this.exitInfo;
  }

  get stderr(): string {
    return this.stderrTail;
  }

  private handleStdout(chunk: string): void {
    this.stdoutBuffer += chunk;
    let newlineIndex = this.stdoutBuffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = this.stdoutBuffer.slice(0, newlineIndex).trim();
      this.stdoutBuffer = this.stdoutBuffer.slice(newlineIndex + 1);
      if (line.length > 0) this.handleLine(line);
      newlineIndex = this.stdoutBuffer.indexOf('\n');
    }
  }

  private handleLine(line: string): void {
    const record = parseJsonRecord(parseJsonText(line));
    if (!record) return;
    const type = parseJsonString(record.type);
    if (!type) return;
    if (type === 'response') {
      const id = parseJsonString(record.id);
      if (!id) return;
      const pending = this.pending.get(id);
      if (!pending) return;
      this.pending.delete(id);
      clearTimeout(pending.timer);
      if (parseJsonBoolean(record.success) === true) {
        pending.resolve(record.data ?? null);
      } else {
        pending.reject(new Error(responseError(record)));
      }
      return;
    }
    const event: PiRpcEvent = { ...record, type };
    for (const listener of this.eventListeners) listener(event);
  }

  request(command: JsonObject, timeoutMs = this.requestTimeoutMs): Promise<JsonValue | null> {
    if (this.exited) {
      return Promise.reject(new Error(this.exitInfo?.error ?? 'Pi process has exited'));
    }
    this.nextRequestId += 1;
    const id = `oc${this.nextRequestId}`;
    const payload: JsonObject = { ...command, id };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Pi RPC timeout for command ${String(command.type)}`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child.stdin.write(`${JSON.stringify(payload)}\n`, (error?: Error | null) => {
        if (!error) return;
        const pending = this.pending.get(id);
        if (!pending) return;
        this.pending.delete(id);
        clearTimeout(pending.timer);
        reject(new Error(`Pi stdin write failed: ${error.message}`));
      });
    });
  }

  send(command: JsonObject): void {
    if (this.exited) return;
    this.child.stdin.write(`${JSON.stringify(command)}\n`);
  }

  onEvent(listener: (event: PiRpcEvent) => void): () => void {
    this.eventListeners.add(listener);
    return () => {
      this.eventListeners.delete(listener);
    };
  }

  onExit(listener: (info: PiRpcExitInfo) => void): () => void {
    this.exitListeners.add(listener);
    if (this.exitInfo) listener(this.exitInfo);
    return () => {
      this.exitListeners.delete(listener);
    };
  }

  onStderr(listener: (chunk: string) => void): () => void {
    this.stderrListeners.add(listener);
    return () => {
      this.stderrListeners.delete(listener);
    };
  }

  private finish(info: PiRpcExitInfo): void {
    if (this.exited) return;
    this.exited = true;
    this.exitInfo = info;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(info.error ?? `Pi process exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`));
    }
    this.pending.clear();
    for (const listener of this.exitListeners) listener(info);
  }

  async close(): Promise<void> {
    if (this.exited) return;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Pi process closed'));
    }
    this.pending.clear();
    await terminateHarnessProcessTree(this.child);
  }
}

export const asRecord = parseJsonRecord;
export const asString = parseJsonString;
export const asNumber = parseJsonNumber;
