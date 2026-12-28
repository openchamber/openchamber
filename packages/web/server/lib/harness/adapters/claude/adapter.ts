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
import { parseJsonNumber, parseJsonRecord, parseJsonString } from '../../../shared/external-json.js';
import { probeHarnessVersion, resolveCommandSpec, toThinkingOptions } from '../shared/common.js';
import { CLAUDE_MODES, BUILTIN_PROVIDER_BY_ID } from '../../providers.js';
import { ClaudeProcess, type ClaudeProcessExitInfo, type ClaudeProcessSpawnLaunch } from './process.js';
import { CLAUDE_CAPABILITIES, EFFORT_LEVELS, parseClaudeModels, toCliMode } from './catalog.js';
import { ClaudeRuntimeSession } from './session.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const DEFAULT_CATALOG_TIMEOUT_MS = 30_000;

export interface ClaudeHarnessAdapterOptions {
  id?: string;
  command?: string[];
  env?: Record<string, string>;
  options?: Record<string, JsonValue>;
  docsUrl?: string;
  now?: () => number;
  spawnProcess?: (launch: ClaudeProcessSpawnLaunch) => ChildProcessWithoutNullStreams;
}

export class ClaudeHarnessAdapter implements HarnessAdapter {
  readonly kind = 'claude';
  readonly capabilities = CLAUDE_CAPABILITIES;
  readonly docsUrl: string;
  private readonly harnessId: string;
  private readonly binary: string;
  private readonly baseArgs: string[];
  private readonly env: Record<string, string> | undefined;
  private readonly options: Record<string, JsonValue>;
  private readonly now: () => number;
  private readonly spawnProcess: ClaudeHarnessAdapterOptions['spawnProcess'];

  constructor(options: ClaudeHarnessAdapterOptions = {}) {
    this.harnessId = options.id ?? 'claude';
    const provider = BUILTIN_PROVIDER_BY_ID.get(this.harnessId);
    this.docsUrl = options.docsUrl ?? provider?.docsUrl ?? 'https://code.claude.com/docs/en/setup';
    const spec = resolveCommandSpec(options.command, provider?.command ?? ['claude']);
    this.binary = spec.binary;
    this.baseArgs = spec.baseArgs;
    this.env = options.env;
    this.options = options.options ?? {};
    this.now = options.now ?? (() => Date.now());
    this.spawnProcess = options.spawnProcess;
  }

  private get timeoutMs(): number {
    const configured = parseJsonNumber(this.options.rpcTimeoutMs);
    return configured !== null && configured > 0 ? configured : DEFAULT_REQUEST_TIMEOUT_MS;
  }

  private buildArgs(input: {
    cwd: string;
    config: HarnessSessionConfig;
    persistence?: HarnessPersistenceHandle | undefined;
    discovery?: boolean;
  }): string[] {
    const args = [
      ...this.baseArgs,
      '-p',
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
      '--permission-prompt-tool', 'stdio',
      '--allow-dangerously-skip-permissions',
    ];
    if (input.discovery) {
      args.push('--tools', '');
      return args;
    }
    const mode = toCliMode(input.config.mode);
    args.push('--permission-mode', mode);
    if (mode === 'bypassPermissions') args.push('--dangerously-skip-permissions');
    if (input.config.model && input.config.model !== 'default') args.push('--model', input.config.model);
    if (input.config.thinkingOption && EFFORT_LEVELS.has(input.config.thinkingOption)) {
      args.push('--effort', input.config.thinkingOption);
    }
    if (input.config.systemPrompt && input.config.systemPrompt.trim().length > 0) {
      args.push('--system-prompt', input.config.systemPrompt);
    }
    for (const extra of input.config.appendSystemPrompt ?? []) args.push('--append-system-prompt', extra);
    if (input.config.mcpServers && Object.keys(input.config.mcpServers).length > 0) {
      const mcpServers: JsonObject = {};
      for (const [name, server] of Object.entries(input.config.mcpServers)) {
        if (server.type === 'stdio') {
          const serverConfig: JsonObject = { type: 'stdio', command: server.command };
          if (server.args) serverConfig.args = server.args;
          if (server.env) serverConfig.env = server.env;
          mcpServers[name] = serverConfig;
        } else {
          const serverConfig: JsonObject = { type: server.type, url: server.url };
          if (server.headers) serverConfig.headers = server.headers;
          mcpServers[name] = serverConfig;
        }
      }
      args.push('--mcp-config', JSON.stringify({ mcpServers }), '--strict-mcp-config');
    }
    if (input.persistence) {
      args.push('--resume', input.persistence.nativeSessionId);
    } else {
      const configuredSessionId = parseJsonString(input.config.options?.claudeSessionId);
      args.push('--session-id', configuredSessionId ?? globalThis.crypto.randomUUID());
    }
    void input.cwd;
    return args;
  }

  private spawnProcessFor(input: {
    cwd: string;
    config: HarnessSessionConfig;
    persistence?: HarnessPersistenceHandle | undefined;
    discovery?: boolean;
    onMessage?: (message: JsonObject) => void;
    onControlRequest?: (requestId: string, request: JsonObject) => Promise<JsonValue | null>;
    onExit: (info: ClaudeProcessExitInfo) => void;
  }): ClaudeProcess {
    const processOptions: ConstructorParameters<typeof ClaudeProcess>[0] = {
      command: this.binary,
      args: this.buildArgs(input),
      cwd: input.cwd,
      requestTimeoutMs: this.timeoutMs,
      onMessage: input.onMessage ?? (() => {}),
      onExit: input.onExit,
    };
    if (this.env !== undefined) processOptions.env = this.env;
    if (input.onControlRequest) processOptions.onControlRequest = input.onControlRequest;
    if (this.spawnProcess) processOptions.spawnProcess = this.spawnProcess;
    return new ClaudeProcess(processOptions);
  }

  private async initializeSessionProcess(process: ClaudeProcess, timeoutMs?: number): Promise<JsonValue | null> {
    return await process.controlRequest('initialize', {}, timeoutMs ?? this.timeoutMs);
  }

  async fetchCatalog(input: HarnessCatalogRequest): Promise<HarnessCatalog> {
    const cwd = input.directory ?? os.homedir();
    const timeoutMs = input.timeoutMs ?? DEFAULT_CATALOG_TIMEOUT_MS;
    let process: ClaudeProcess | null = null;
    try {
      process = this.spawnProcessFor({
        cwd,
        config: { directory: cwd },
        discovery: true,
        onExit: () => {},
      });
      const init = parseJsonRecord(await this.initializeSessionProcess(process, timeoutMs));
      const models = parseClaudeModels(init);
      const allLevels = new Set<string>();
      for (const model of models) {
        for (const option of model.thinkingOptions ?? []) allLevels.add(option.id);
        if (model.thinkingOptions && model.thinkingOptions.length > 0) {
          model.isDefault = model.id === 'default' || model === models[0];
        }
      }
      const thinkingOptions = toThinkingOptions([...allLevels]);
      const defaultModel = models.find((model) => model.id === 'default') ?? models[0];
      if (defaultModel) defaultModel.isDefault = true;
      const defaultThinking = defaultModel?.defaultThinkingOptionId ?? (allLevels.has('high') ? 'high' : [...allLevels][0] ?? null);
      if (defaultThinking) {
        for (const option of thinkingOptions) option.isDefault = option.id === defaultThinking;
      }
      const modes: HarnessMode[] = CLAUDE_MODES.map((mode) => ({ ...mode }));
      return {
        models,
        modes,
        thinkingOptions,
        controls: [],
        defaultModelId: defaultModel?.id ?? null,
        defaultModeId: 'auto',
        defaultThinkingOptionId: defaultThinking,
        defaultOptions: {},
        incomplete: false,
      };
    } catch (error) {
      if (error instanceof HarnessError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process?.stderr.trim() || undefined;
      const unavailable = /not found|ENOENT|exited|auth|login|not logged/i.test(`${message} ${diagnostic ?? ''}`);
      const timeout = /timeout|timed out/i.test(message);
      throw new HarnessError(unavailable ? 503 : timeout ? 504 : 502, unavailable ? 'HARNESS_UNAVAILABLE' : timeout ? 'HARNESS_TIMEOUT' : 'HARNESS_OPERATION_FAILED', message, { diagnostic });
    } finally {
      await process?.close().catch(() => {});
    }
  }

  private async startRuntime(input: {
    config: HarnessSessionConfig;
    persistence?: HarnessPersistenceHandle;
  }): Promise<ClaudeRuntimeSession> {
    const cwd = path.resolve(input.config.directory);
    const nativeSessionId = input.persistence?.nativeSessionId
      ?? (parseJsonString(input.config.options?.claudeSessionId) ?? globalThis.crypto.randomUUID());
    let runtimeRef: ClaudeRuntimeSession | null = null;
    const process = this.spawnProcessFor({
      cwd,
      config: input.config,
      persistence: input.persistence,
      onMessage: (message) => runtimeRef?.handleMessage(message),
      onControlRequest: async (requestId, request) => {
        if (!runtimeRef) return {};
        return await runtimeRef.handleControlRequest(requestId, request);
      },
      onExit: (info) => runtimeRef?.handleProcessExit(info),
    });
    const persistence: HarnessPersistenceHandle = input.persistence ?? {
      harnessId: this.harnessId,
      nativeSessionId,
      metadata: { cwd },
    };
    const runtime = new ClaudeRuntimeSession({
      process,
      cwd,
      config: input.config,
      persistence,
      now: this.now,
    });
    runtimeRef = runtime;
    try {
      const init = await this.initializeSessionProcess(process);
      runtime.setCommandsFromInitialize(init);
      return runtime;
    } catch (error) {
      await runtime.close().catch(() => {});
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process.stderr.trim();
      const unavailable = /not found|ENOENT|exited/i.test(`${message} ${diagnostic}`);
      throw new HarnessError(unavailable ? 503 : 502, unavailable ? 'HARNESS_UNAVAILABLE' : 'HARNESS_OPERATION_FAILED', message, { diagnostic });
    }
  }

  async createSession(input: HarnessCreateSessionInput): Promise<HarnessRuntimeSession> {
    try {
      const runtime = await this.startRuntime({ config: input.config });
      const changes: HarnessRuntimeConfigChanges = {};
      const config = input.config;
      if (config.model && runtime.config.model !== config.model) changes.model = config.model;
      if (config.mode && runtime.config.mode !== config.mode) changes.mode = config.mode;
      if (config.thinkingOption && runtime.config.thinkingOption !== config.thinkingOption) changes.thinkingOption = config.thinkingOption;
      if (Object.keys(changes).length > 0) await runtime.configure(changes);
      return runtime;
    } catch (error) {
      if (error instanceof HarnessError) throw error;
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', error instanceof Error ? error.message : String(error));
    }
  }

  async resumeSession(input: HarnessResumeSessionInput): Promise<HarnessRuntimeSession> {
    return await this.startRuntime({
      config: input.config,
      persistence: input.persistence,
    });
  }

  async getDiagnostic(context: HarnessDiagnosticContext): Promise<HarnessDiagnostic> {
    return probeHarnessVersion({
      binary: this.binary,
      baseArgs: this.baseArgs,
      versionArgs: ['--version'],
      env: this.env,
      directory: context.directory,
      rows: [{ label: 'Command', value: [this.binary, ...this.baseArgs].join(' ') }],
      context,
    });
  }

  async dispose(): Promise<void> {
    return Promise.resolve();
  }
}

export function createClaudeHarnessAdapter(options: ClaudeHarnessAdapterOptions = {}): ClaudeHarnessAdapter {
  return new ClaudeHarnessAdapter(options);
}

