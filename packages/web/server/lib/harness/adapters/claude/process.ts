import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { parseJsonRecord, parseJsonString, parseJsonText, parseJsonValue } from '../../../shared/external-json.js';
import { spawnHarnessProcess, terminateHarnessProcessTree } from '../../process/spawn.js';

export interface ClaudeProcessExitInfo {
  code: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
}

export interface ClaudeProcessSpawnLaunch {
  command: string;
  args: readonly string[];
  cwd: string;
  env?: Record<string, string> | undefined;
}

export interface ClaudeProcessOptions {
  command: string;
  args?: readonly string[];
  cwd: string;
  env?: Record<string, string> | undefined;
  requestTimeoutMs?: number;
  spawnProcess?: (launch: ClaudeProcessSpawnLaunch) => ChildProcessWithoutNullStreams;
  onMessage: (message: JsonObject) => void;
  onControlRequest?: (requestId: string, request: JsonObject) => Promise<JsonValue | null>;
  onExit: (info: ClaudeProcessExitInfo) => void;
}

interface PendingControl {
  resolve: (value: JsonValue | null) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

export class ClaudeProcess {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly requestTimeoutMs: number;
  private readonly pending = new Map<string, PendingControl>();
  private readonly options: ClaudeProcessOptions;
  private stdoutBuffer = '';
  private stderrTail = '';
  private nextId = 0;
  private exited = false;
  private exitInfo: ClaudeProcessExitInfo | null = null;

  constructor(options: ClaudeProcessOptions) {
    this.options = options;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 60_000;
    const launch: ClaudeProcessSpawnLaunch = {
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

  get exitedInfo(): ClaudeProcessExitInfo | null {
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
    const type = parseJsonString(record.type);
    if (type === 'control_response') {
      const response = parseJsonRecord(record.response);
      const requestId = parseJsonString(response?.request_id);
      if (!requestId) return;
      const pending = this.pending.get(requestId);
      if (!pending) return;
      this.pending.delete(requestId);
      clearTimeout(pending.timer);
      if (parseJsonString(response?.subtype) === 'error') {
        pending.reject(new Error(parseJsonString(response?.error) ?? 'Claude control request failed'));
      } else {
        pending.resolve(parseJsonValue(response?.response) ?? null);
      }
      return;
    }
    if (type === 'control_request') {
      const requestId = parseJsonString(record.request_id);
      const request = parseJsonRecord(record.request);
      if (!requestId || !request) return;
      void this.handleControlRequest(requestId, request);
      return;
    }
    this.options.onMessage(record);
  }

  private async handleControlRequest(requestId: string, request: JsonObject): Promise<void> {
    let result: JsonValue | null = null;
    let error: string | null = null;
    try {
      result = this.options.onControlRequest ? await this.options.onControlRequest(requestId, request) : {};
    } catch (cause) {
      error = cause instanceof Error ? cause.message : String(cause);
    }
    if (this.exited) return;
    if (error) {
      this.write({
        type: 'control_response',
        response: { subtype: 'error', request_id: requestId, error },
      });
      return;
    }
    this.write({
      type: 'control_response',
      response: { subtype: 'success', request_id: requestId, response: result },
    });
  }

  private write(payload: JsonObject): void {
    if (this.exited || this.child.stdin.destroyed) return;
    this.child.stdin.write(`${JSON.stringify(payload)}\n`);
  }

  sendUserMessage(content: JsonObject[]): void {
    this.write({
      type: 'user',
      message: { role: 'user', content },
      parent_tool_use_id: null,
      session_id: '',
      uuid: globalThis.crypto.randomUUID(),
    });
  }

  controlRequest(subtype: string, body: JsonObject = {}, timeoutMs = this.requestTimeoutMs): Promise<JsonValue | null> {
    if (this.exited) {
      return Promise.reject(new Error(this.exitInfo?.error ?? 'Claude process has exited'));
    }
    this.nextId += 1;
    const requestId = `oc-${this.nextId}`;
    const request: JsonObject = { subtype, ...body };
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        reject(new Error(`Claude control request ${subtype} timed out`));
      }, timeoutMs);
      this.pending.set(requestId, { resolve, reject, timer });
      this.write({ type: 'control_request', request_id: requestId, request });
    });
  }

  private finish(info: ClaudeProcessExitInfo): void {
    if (this.exited) return;
    this.exited = true;
    this.exitInfo = info;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error(info.error ?? `Claude process exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`));
    }
    this.pending.clear();
    this.options.onExit(info);
  }

  async close(): Promise<void> {
    if (this.exited) return;
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new Error('Claude process closed'));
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
