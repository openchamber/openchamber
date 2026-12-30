import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { parseJsonNumber, parseJsonRecord, parseJsonString, parseJsonText, parseJsonValue } from '../../../shared/external-json.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { spawnHarnessProcess, terminateHarnessProcessTree } from '../../process/spawn.js';

export interface HarnessJsonRpcExitInfo {
  code: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
}

export interface HarnessJsonRpcSpawnLaunch {
  command: string;
  args: readonly string[];
  cwd: string;
  env?: Record<string, string> | undefined;
}

export interface HarnessJsonRpcProcessOptions {
  command: string;
  args?: readonly string[] | undefined;
  cwd: string;
  env?: Record<string, string> | undefined;
  requestTimeoutMs?: number | undefined;
  omitJsonRpcVersion?: boolean | undefined;
  spawnProcess?: ((launch: HarnessJsonRpcSpawnLaunch) => ChildProcessWithoutNullStreams) | undefined;
}

interface PendingRequest {
  method: string;
  resolve: (value: JsonValue | null) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export type JsonRpcRequestHandler = (method: string, params: JsonValue | null, id: string | number) => Promise<JsonValue | null> | JsonValue | null;
export type JsonRpcNotificationHandler = (method: string, params: JsonValue | null) => void;

export class HarnessJsonRpcError extends Error {
  readonly code: number | string | null;
  readonly data: JsonValue | null;

  constructor(message: string, code: number | string | null = null, data: JsonValue | null = null) {
    super(message);
    this.name = 'HarnessJsonRpcError';
    this.code = code;
    this.data = data;
  }
}

const responseIdKey = (value: JsonValue | undefined): string | null => {
  const text = parseJsonString(value);
  if (text !== null) return text;
  const number = parseJsonNumber(value);
  if (number !== null) return String(number);
  return null;
};

const parseId = (value: JsonValue | undefined): string | number | null => {
  const text = parseJsonString(value);
  if (text !== null) return text;
  const number = parseJsonNumber(value);
  if (number !== null) return number;
  return null;
};

export class HarnessJsonRpcProcess {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly requestTimeoutMs: number;
  private readonly omitJsonRpcVersion: boolean;
  private readonly pending = new Map<string, PendingRequest>();
  private readonly requestHandlers = new Set<JsonRpcRequestHandler>();
  private readonly notificationHandlers = new Set<JsonRpcNotificationHandler>();
  private readonly exitListeners = new Set<(info: HarnessJsonRpcExitInfo) => void>();
  private stdoutBuffer = '';
  private stderrTail = '';
  private nextId = 0;
  private exited = false;
  private exitInfo: HarnessJsonRpcExitInfo | null = null;

  constructor(options: HarnessJsonRpcProcessOptions) {
    this.requestTimeoutMs = options.requestTimeoutMs ?? 60_000;
    this.omitJsonRpcVersion = options.omitJsonRpcVersion === true;
    const launch: HarnessJsonRpcSpawnLaunch = {
      command: options.command,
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
    });
    this.child.stdin.on('error', () => {});
    this.child.once('error', (error) => this.finish({ code: null, signal: null, error: error.message }));
    this.child.once('close', (code, signal) => this.finish({ code, signal, error: null }));
  }

  get stderr(): string {
    return this.stderrTail;
  }

  get exitedInfo(): HarnessJsonRpcExitInfo | null {
    return this.exitInfo;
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
    const method = parseJsonString(record.method);
    const id = parseId(record.id);
    if (method) {
      if (id !== null) {
        void this.handleIncomingRequest(method, parseJsonValue(record.params) ?? null, id);
      } else {
        const params = parseJsonValue(record.params) ?? null;
        for (const handler of this.notificationHandlers) {
          try {
            handler(method, params);
          } catch (error) {
            console.warn('[harness/json-rpc] notification handler failed:', error instanceof Error ? error.message : String(error));
          }
        }
      }
      return;
    }
    const key = responseIdKey(record.id);
    if (key === null) return;
    const pending = this.pending.get(key);
    if (!pending) return;
    this.pending.delete(key);
    clearTimeout(pending.timer);
    const errorRecord = parseJsonRecord(record.error);
    if (errorRecord) {
      const message = parseJsonString(errorRecord.message) ?? `${pending.method} failed`;
      const code = parseJsonNumber(errorRecord.code) ?? parseJsonString(errorRecord.code);
      pending.reject(new HarnessJsonRpcError(message, code, parseJsonValue(errorRecord.data) ?? null));
      return;
    }
    pending.resolve(parseJsonValue(record.result) ?? null);
  }

  private async handleIncomingRequest(method: string, params: JsonValue | null, id: string | number): Promise<void> {
    let result: JsonValue | null = null;
    let error: Error | null = null;
    for (const handler of this.requestHandlers) {
      try {
        result = await handler(method, params, id);
        error = null;
        break;
      } catch (cause) {
        error = cause instanceof Error ? cause : new Error(String(cause));
        break;
      }
    }
    if (this.exited) return;
    if (error) {
      const code = error instanceof HarnessJsonRpcError ? (parseJsonNumber(error.code) ?? -32603) : -32603;
      this.write({ id, error: { code, message: error.message } });
      return;
    }
    this.write({ id, result });
  }

  private write(frame: JsonObject): void {
    if (this.exited || this.child.stdin.destroyed) return;
    const payload: JsonObject = this.omitJsonRpcVersion ? frame : { jsonrpc: '2.0', ...frame };
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  request(method: string, params?: JsonValue, timeoutMs = this.requestTimeoutMs): Promise<JsonValue | null> {
    if (this.exited) {
      return Promise.reject(new Error(this.exitInfo?.error ?? 'Harness process has exited'));
    }
    this.nextId += 1;
    const id = this.nextId;
    const key = String(id);
    const frame: JsonObject = { id, method };
    if (params !== undefined) frame.params = params;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(key);
        reject(new Error(`Harness JSON-RPC timeout for ${method}`));
      }, timeoutMs);
      this.pending.set(key, { method, resolve, reject, timer });
      this.write(frame);
    });
  }

  notify(method: string, params?: JsonValue): void {
    const frame: JsonObject = { method };
    if (params !== undefined) frame.params = params;
    this.write(frame);
  }

  respond(id: string | number, result: JsonValue): void {
    this.write({ id, result });
  }

  respondError(id: string | number, code: number, message: string, data?: JsonValue): void {
    const error: JsonObject = { code, message };
    if (data !== undefined) error.data = data;
    this.write({ id, error });
  }

  onRequest(handler: JsonRpcRequestHandler): () => void {
    this.requestHandlers.add(handler);
    return () => {
      this.requestHandlers.delete(handler);
    };
  }

  onNotification(handler: JsonRpcNotificationHandler): () => void {
    this.notificationHandlers.add(handler);
    return () => {
      this.notificationHandlers.delete(handler);
    };
  }

  onExit(listener: (info: HarnessJsonRpcExitInfo) => void): () => void {
    this.exitListeners.add(listener);
    if (this.exitInfo) listener(this.exitInfo);
    return () => {
      this.exitListeners.delete(listener);
    };
  }

  private finish(info: HarnessJsonRpcExitInfo): void {
    if (this.exited) return;
    this.exited = true;
    this.exitInfo = info;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(info.error ?? `Harness process exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`));
    }
    this.pending.clear();
    for (const listener of this.exitListeners) listener(info);
  }

  async close(): Promise<void> {
    if (this.exited) return;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Harness process closed'));
    }
    this.pending.clear();
    try {
      this.child.stdin.end();
    } catch (error) {
      void error;
    }
    await terminateHarnessProcessTree(this.child);
  }
}
