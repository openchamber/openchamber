import os from 'node:os';
import path from 'node:path';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  HarnessError,
  type HarnessAdapter,
  type HarnessCatalog,
  type HarnessCatalogRequest,
  type HarnessCreateSessionInput,
  type HarnessDiagnostic,
  type HarnessDiagnosticContext,
  type HarnessMode,
  type HarnessPersistenceHandle,
  type HarnessResumeSessionInput,
  type HarnessRuntimeConfigChanges,
  type HarnessRuntimeSession,
  type HarnessSessionConfig,
} from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import {
  parseJsonBoolean,
  parseJsonNumber,
  parseJsonRecord,
  parseJsonString,
} from '../../../shared/external-json.js';
import { HarnessJsonRpcError, HarnessJsonRpcProcess, type HarnessJsonRpcSpawnLaunch } from '../shared/json-rpc.js';
import { probeHarnessVersion, resolveCommandSpec } from '../shared/common.js';
import { acpStateToCatalog, parseSessionState, toAcpMcpServers, type AcpSessionState } from './protocol.js';
import { ACP_CAPABILITIES, AcpRuntimeSession } from './session.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const DEFAULT_CATALOG_TIMEOUT_MS = 30_000;

export interface AcpHarnessAdapterOptions {
  id?: string;
  kind?: string;
  label?: string;
  command?: string[];
  defaultCommand: readonly string[];
  env?: Record<string, string>;
  options?: Record<string, JsonValue>;
  docsUrl?: string;
  defaultModes?: HarnessMode[];
  now?: () => number;
  spawnProcess?: (launch: HarnessJsonRpcSpawnLaunch) => ChildProcessWithoutNullStreams;
}

export class AcpHarnessAdapter implements HarnessAdapter {
  readonly kind: string;
  readonly capabilities = ACP_CAPABILITIES;
  readonly docsUrl: string;
  private readonly harnessId: string;
  private readonly binary: string;
  private readonly baseArgs: string[];
  private readonly env: Record<string, string> | undefined;
  private readonly options: Record<string, JsonValue>;
  private readonly defaultModes: HarnessMode[];
  private readonly now: () => number;
  private readonly spawnProcess: AcpHarnessAdapterOptions['spawnProcess'];

  constructor(options: AcpHarnessAdapterOptions) {
    this.kind = options.kind ?? 'acp';
    this.harnessId = options.id ?? this.kind;
    this.docsUrl = options.docsUrl ?? 'https://agentclientprotocol.com/';
    const spec = resolveCommandSpec(options.command, options.defaultCommand);
    if (!spec.binary) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `ACP provider ${this.harnessId} requires a command`);
    this.binary = spec.binary;
    this.baseArgs = spec.baseArgs;
    this.env = options.env;
    this.options = options.options ?? {};
    this.defaultModes = options.defaultModes ?? [];
    this.now = options.now ?? (() => Date.now());
    this.spawnProcess = options.spawnProcess;
  }

  private get timeoutMs(): number {
    const configured = parseJsonNumber(this.options.rpcTimeoutMs);
    return configured !== null && configured > 0 ? configured : DEFAULT_REQUEST_TIMEOUT_MS;
  }

  private buildProcess(input: { cwd: string; extraArgs?: string[]; timeoutMs?: number }): HarnessJsonRpcProcess {
    const processOptions: ConstructorParameters<typeof HarnessJsonRpcProcess>[0] = {
      command: this.binary,
      args: [...this.baseArgs, ...(input.extraArgs ?? [])],
      cwd: input.cwd,
      env: this.env,
      requestTimeoutMs: input.timeoutMs ?? this.timeoutMs,
    };
    if (this.spawnProcess) processOptions.spawnProcess = this.spawnProcess;
    return new HarnessJsonRpcProcess(processOptions);
  }

  private async initialize(process: HarnessJsonRpcProcess, timeoutMs?: number): Promise<JsonObject> {
    const response = parseJsonRecord(await process.request('initialize', {
      protocolVersion: 1,
      clientCapabilities: {
        fs: { readTextFile: true, writeTextFile: true },
      },
      clientInfo: { name: 'openchamber', version: '1' },
    }, timeoutMs ?? this.timeoutMs));
    if (!response) throw new Error('ACP initialize returned no response');
    return response;
  }

  private stateFromResponse(sessionId: string, response: JsonValue | null, loadSession = false): AcpSessionState {
    return parseSessionState(sessionId, response, loadSession, this.defaultModes);
  }

  private async startProcess(cwd: string, timeoutMs?: number): Promise<{ process: HarnessJsonRpcProcess; loadSession: boolean }> {
    const process = this.buildProcess({ cwd });
    try {
      const init = await this.initialize(process, timeoutMs);
      const capabilities = parseJsonRecord(init.agentCapabilities);
      const loadSession = parseJsonBoolean(capabilities?.loadSession) === true;
      return { process, loadSession };
    } catch (error) {
      await process.close().catch(() => {});
      throw error;
    }
  }

  private async createAcpSession(process: HarnessJsonRpcProcess, cwd: string, config: HarnessSessionConfig, timeoutMs?: number): Promise<{ state: AcpSessionState; sessionId: string }> {
    const params: JsonObject = {
      cwd,
      mcpServers: toAcpMcpServers(config.mcpServers),
    };
    const response = await process.request('session/new', params, timeoutMs ?? this.timeoutMs);
    const record = parseJsonRecord(response);
    const sessionId = parseJsonString(record?.sessionId);
    if (!record || !sessionId) throw new Error('ACP session/new returned no session ID');
    return { state: this.stateFromResponse(sessionId, response, false), sessionId };
  }

  async fetchCatalog(input: HarnessCatalogRequest): Promise<HarnessCatalog> {
    const cwd = input.directory ?? os.homedir();
    const timeoutMs = input.timeoutMs ?? DEFAULT_CATALOG_TIMEOUT_MS;
    let process: HarnessJsonRpcProcess | null = null;
    try {
      const started = await this.startProcess(cwd, timeoutMs);
      process = started.process;
      const created = await this.createAcpSession(process, cwd, { directory: cwd }, timeoutMs);
      created.state = { ...created.state, loadSession: started.loadSession };
      return acpStateToCatalog(created.state);
    } catch (error) {
      if (error instanceof HarnessError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process?.stderr.trim() || undefined;
      const unavailable = /not found|ENOENT|exited|auth|login|sign in|api key/i.test(`${message} ${diagnostic ?? ''}`);
      throw new HarnessError(unavailable ? 503 : 504, unavailable ? 'HARNESS_UNAVAILABLE' : 'HARNESS_TIMEOUT', message, { diagnostic });
    } finally {
      await process?.close().catch(() => {});
    }
  }

  private buildRuntime(input: {
    process: HarnessJsonRpcProcess;
    state: AcpSessionState;
    persistence: HarnessPersistenceHandle;
    config: HarnessSessionConfig;
  }): AcpRuntimeSession {
    return new AcpRuntimeSession({
      process: input.process,
      state: input.state,
      persistence: input.persistence,
      config: input.config,
      now: this.now,
    });
  }

  private async applyRequestedConfig(runtime: AcpRuntimeSession, config: HarnessSessionConfig): Promise<void> {
    const changes: HarnessRuntimeConfigChanges = {};
    if (config.model && runtime.config.model !== config.model) changes.model = config.model;
    if (config.mode && runtime.config.mode !== config.mode) changes.mode = config.mode;
    if (config.thinkingOption && runtime.config.thinkingOption !== config.thinkingOption) changes.thinkingOption = config.thinkingOption;
    if (Object.keys(changes).length > 0) await runtime.configure(changes);
  }

  async createSession(input: HarnessCreateSessionInput): Promise<HarnessRuntimeSession> {
    const cwd = path.resolve(input.config.directory);
    let process: HarnessJsonRpcProcess | null = null;
    try {
      const started = await this.startProcess(cwd);
      process = started.process;
      const created = await this.createAcpSession(process, cwd, input.config);
      created.state = { ...created.state, loadSession: started.loadSession };
      const persistence: HarnessPersistenceHandle = {
        harnessId: this.harnessId,
        nativeSessionId: created.sessionId,
        metadata: { cwd },
      };
      const runtime = this.buildRuntime({
        process,
        state: created.state,
        persistence,
        config: input.config,
      });
      await this.applyRequestedConfig(runtime, input.config);
      return runtime;
    } catch (error) {
      await process?.close().catch(() => {});
      if (error instanceof HarnessError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process?.stderr.trim() || undefined;
      const unavailable = /not found|ENOENT|exited|auth|login|sign in|api key/i.test(`${message} ${diagnostic ?? ''}`);
      throw new HarnessError(unavailable ? 503 : 502, unavailable ? 'HARNESS_UNAVAILABLE' : 'HARNESS_OPERATION_FAILED', message, { diagnostic });
    }
  }

  async resumeSession(input: HarnessResumeSessionInput): Promise<HarnessRuntimeSession> {
    const cwd = path.resolve(input.config.directory);
    const nativeId = input.persistence.nativeSessionId;
    let process: HarnessJsonRpcProcess | null = null;
    try {
      const started = await this.startProcess(cwd);
      process = started.process;
      const mcpServers = toAcpMcpServers(input.config.mcpServers);
      let state: AcpSessionState | null = null;
      let sessionId = nativeId;
      let fallbackToNew = false;
      if (nativeId) {
        try {
          const loaded = await process.request('session/load', { sessionId: nativeId, cwd, mcpServers });
          const record = parseJsonRecord(loaded);
          sessionId = parseJsonString(record?.sessionId) ?? nativeId;
          state = this.stateFromResponse(sessionId, loaded, started.loadSession);
        } catch (error) {
          const cause = error instanceof Error ? error : new Error(String(error));
          const code = error instanceof HarnessJsonRpcError ? error.code : null;
          fallbackToNew = code === -32601 || /not support|unknown method|load.*fail/i.test(cause.message);
          if (!fallbackToNew) throw cause;
        }
      } else {
        fallbackToNew = true;
      }
      if (!state) {
        const created = await this.createAcpSession(process, cwd, input.config);
        state = created.state;
        sessionId = created.sessionId;
      }
      state = { ...state, loadSession: started.loadSession };
      const persistence: HarnessPersistenceHandle = {
        harnessId: this.harnessId,
        nativeSessionId: sessionId,
        metadata: { cwd },
      };
      const runtime = this.buildRuntime({
        process,
        state,
        persistence,
        config: input.config,
      });
      if (fallbackToNew) {
        runtime.publishNotice('This ACP agent could not restore the previous native session; started a new native session.');
      }
      await this.applyRequestedConfig(runtime, input.config);
      return runtime;
    } catch (error) {
      await process?.close().catch(() => {});
      if (error instanceof HarnessError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process?.stderr.trim() || undefined;
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', message, { diagnostic });
    }
  }

  async getDiagnostic(context: HarnessDiagnosticContext): Promise<HarnessDiagnostic> {
    const rows: Array<{ label: string; value: string }> = [
      { label: 'Command', value: [this.binary, ...this.baseArgs].join(' ') },
    ];
    const scriptLike = /^(?:node|bun)$/i.test(path.basename(this.binary))
      || /\.(?:m?js|cjs|ts|py)$/i.test(this.baseArgs[0] ?? '');
    const versionArgs = scriptLike ? [...this.baseArgs, '--version'] : ['--version'];
    return probeHarnessVersion({
      binary: this.binary,
      baseArgs: [],
      versionArgs,
      env: this.env,
      directory: context.directory,
      rows,
      context,
    });
  }

  async dispose(): Promise<void> {
    return Promise.resolve();
  }
}

export function createAcpHarnessAdapter(options: AcpHarnessAdapterOptions): AcpHarnessAdapter {
  return new AcpHarnessAdapter(options);
}
