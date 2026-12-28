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
  type HarnessModel,
  type HarnessPersistenceHandle,
  type HarnessResumeSessionInput,
  type HarnessRuntimeSession,
  type HarnessSessionConfig,
  type HarnessThinkingOption,
} from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { parseJsonNumber, parseJsonRecord, parseJsonString } from '../../../shared/external-json.js';
import { probeHarnessVersion, resolveCommandSpec, toThinkingOptions } from '../shared/common.js';
import { HarnessJsonRpcProcess, type HarnessJsonRpcSpawnLaunch } from '../shared/json-rpc.js';
import { resolveHarnessExecutable, spawnHarnessProcess } from '../../process/spawn.js';
import { BUILTIN_PROVIDER_BY_ID, CODEX_MODES } from '../../providers.js';
import { CODEX_CAPABILITIES, modePresetFor } from './protocol.js';
import { CodexRuntimeSession } from './session.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const DEFAULT_CATALOG_TIMEOUT_MS = 30_000;

export interface CodexHarnessAdapterOptions {
  id?: string;
  command?: string[];
  env?: Record<string, string>;
  options?: Record<string, JsonValue>;
  docsUrl?: string;
  now?: () => number;
  spawnProcess?: (launch: HarnessJsonRpcSpawnLaunch) => ChildProcessWithoutNullStreams;
}

const firstPositiveNumber = (...values: Array<number | null>): number | undefined => {
  for (const value of values) {
    if (value !== null && value > 0) return value;
  }
  return undefined;
};

const readStringArray = (value: JsonValue | undefined): string[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const result: string[] = [];
  for (const entry of value) {
    const text = parseJsonString(entry);
    if (text && !result.includes(text)) result.push(text);
  }
  return result.length > 0 ? result : undefined;
};

interface CodexModelLimits {
  contextWindowMaxTokens?: number;
  maxOutputTokens?: number;
}

const readModelLimits = (record: JsonObject): CodexModelLimits => {
  const limits: CodexModelLimits = {};
  const contextWindowMaxTokens = firstPositiveNumber(
    parseJsonNumber(record.contextWindow),
    parseJsonNumber(record.context_window),
    parseJsonNumber(record.maxContextWindowTokens),
    parseJsonNumber(record.max_context_window),
  );
  const maxOutputTokens = firstPositiveNumber(
    parseJsonNumber(record.maxOutputTokens),
    parseJsonNumber(record.max_output_tokens),
    parseJsonNumber(record.maxTokens),
  );
  if (contextWindowMaxTokens !== undefined) limits.contextWindowMaxTokens = contextWindowMaxTokens;
  if (maxOutputTokens !== undefined) limits.maxOutputTokens = maxOutputTokens;
  return limits;
};

const parseDebugModelLimits = (value: JsonValue): Map<string, CodexModelLimits> => {
  const limitsByModel = new Map<string, CodexModelLimits>();
  const record = parseJsonRecord(value);
  const rawModels = Array.isArray(value)
    ? value
    : record && Array.isArray(record.models)
      ? record.models
      : [];
  for (const raw of rawModels) {
    const entry = parseJsonRecord(raw);
    if (!entry) continue;
    const modelId = parseJsonString(entry.slug) ?? parseJsonString(entry.id);
    if (!modelId) continue;
    const limits = readModelLimits(entry);
    if (limits.contextWindowMaxTokens !== undefined || limits.maxOutputTokens !== undefined) {
      limitsByModel.set(modelId, limits);
    }
  }
  return limitsByModel;
};

const fetchDebugModelLimits = async (input: {
  binary: string;
  baseArgs: readonly string[];
  cwd: string;
  env?: Record<string, string> | undefined;
  timeoutMs: number;
}): Promise<Map<string, CodexModelLimits>> => {
  if (!resolveHarnessExecutable(input.binary, { pathValue: input.env?.PATH })) return new Map();
  const args = [...input.baseArgs];
  if (args[args.length - 1] === 'app-server') args.pop();
  args.push('debug', 'models');
  return await new Promise((resolve) => {
    let settled = false;
    let output = '';
    let child: ReturnType<typeof spawnHarnessProcess> | null = null;
    const finish = (value: Map<string, CodexModelLimits>) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      if (!settled) child?.kill('SIGKILL');
      finish(new Map());
    }, Math.min(input.timeoutMs, 5_000));
    timer.unref?.();
    try {
      child = spawnHarnessProcess({
        command: input.binary,
        args,
        cwd: input.cwd,
        env: input.env,
      });
    } catch {
      finish(new Map());
      return;
    }
    child.stderr.resume();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      output += chunk;
      if (output.length > 4_000_000) {
        child.kill('SIGKILL');
        finish(new Map());
      }
    });
    child.once('error', () => finish(new Map()));
    child.once('close', (code) => {
      if (code !== 0 || settled) {
        finish(new Map());
        return;
      }
      try {
        // SAFETY: JSON.parse returns untrusted JSON; parseDebugModelLimits validates every record and array it reads.
        const parsed = JSON.parse(output) as JsonValue;
        finish(parseDebugModelLimits(parsed));
      } catch {
        finish(new Map());
      }
    });
    child.stdin.end();
  });
};

const toCodexMcpConfig = (server: NonNullable<HarnessSessionConfig['mcpServers']>[string]): JsonObject => {
  if (server.type === 'stdio') {
    const config: JsonObject = { command: server.command };
    if (server.args) config.args = server.args;
    if (server.env) config.env = server.env;
    return config;
  }
  const config: JsonObject = { type: server.type, url: server.url };
  if (server.headers) config.headers = server.headers;
  return config;
};

interface CodexParsedModel {
  model: HarnessModel;
  modelId: string;
}

const parseModelRecord = (raw: JsonValue): CodexParsedModel | null => {
  const record = parseJsonRecord(raw);
  if (!record) return null;
  const id = parseJsonString(record.id);
  if (!id) return null;
  const model: HarnessModel = {
    id,
    label: parseJsonString(record.displayName) ?? id,
  };
  const description = parseJsonString(record.description);
  if (description) model.description = description;
  const limits = readModelLimits(record);
  if (limits.contextWindowMaxTokens !== undefined) model.contextWindowMaxTokens = limits.contextWindowMaxTokens;
  if (limits.maxOutputTokens !== undefined) model.maxOutputTokens = limits.maxOutputTokens;
  const inputModalities = readStringArray(record.inputModalities);
  if (inputModalities) model.inputModalities = inputModalities;
  if (record.isDefault === true) model.isDefault = true;
  const efforts: HarnessThinkingOption[] = [];
  const seen = new Set<string>();
  if (Array.isArray(record.supportedReasoningEfforts)) {
    for (const rawEffort of record.supportedReasoningEfforts) {
      const effort = parseJsonRecord(rawEffort);
      if (!effort) continue;
      const effortId = parseJsonString(effort.reasoningEffort);
      if (!effortId || seen.has(effortId)) continue;
      seen.add(effortId);
      const option: HarnessThinkingOption = { id: effortId, label: effortId };
      const description = parseJsonString(effort.description);
      if (description) option.description = description;
      efforts.push(option);
    }
  }
  const defaultEffort = parseJsonString(record.defaultReasoningEffort);
  if (defaultEffort && !seen.has(defaultEffort)) {
    efforts.push({ id: defaultEffort, label: defaultEffort });
    seen.add(defaultEffort);
  }
  if (efforts.length > 0) {
    const defaultId = defaultEffort && seen.has(defaultEffort) ? defaultEffort : efforts[0]?.id ?? null;
    if (defaultId) {
      for (const option of efforts) option.isDefault = option.id === defaultId;
      model.defaultThinkingOptionId = defaultId;
    }
    model.thinkingOptions = efforts;
  }
  return { model, modelId: id };
};

export class CodexHarnessAdapter implements HarnessAdapter {
  readonly kind = 'codex';
  readonly capabilities = CODEX_CAPABILITIES;
  readonly docsUrl: string;
  private readonly harnessId: string;
  private readonly binary: string;
  private readonly baseArgs: string[];
  private readonly env: Record<string, string> | undefined;
  private readonly options: Record<string, JsonValue>;
  private readonly now: () => number;
  private readonly spawnProcess: CodexHarnessAdapterOptions['spawnProcess'];

  constructor(options: CodexHarnessAdapterOptions = {}) {
    this.harnessId = options.id ?? 'codex';
    const provider = BUILTIN_PROVIDER_BY_ID.get(this.harnessId);
    this.docsUrl = options.docsUrl ?? provider?.docsUrl ?? 'https://developers.openai.com/codex/cli';
    const spec = resolveCommandSpec(options.command, provider?.command ?? ['codex', 'app-server']);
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

  private buildProcess(cwd: string, timeoutMs?: number): HarnessJsonRpcProcess {
    const processOptions: ConstructorParameters<typeof HarnessJsonRpcProcess>[0] = {
      command: this.binary,
      args: this.baseArgs,
      cwd,
      env: this.env,
      requestTimeoutMs: timeoutMs ?? this.timeoutMs,
      omitJsonRpcVersion: true,
    };
    if (this.spawnProcess) processOptions.spawnProcess = this.spawnProcess;
    return new HarnessJsonRpcProcess(processOptions);
  }

  private async initialize(process: HarnessJsonRpcProcess, timeoutMs?: number): Promise<void> {
    await process.request('initialize', {
      clientInfo: { name: 'openchamber', title: 'OpenChamber', version: '1' },
      capabilities: { experimentalApi: true, mcpServerOpenaiFormElicitation: true },
    }, timeoutMs ?? this.timeoutMs);
    process.notify('initialized', {});
  }

  private async startProcess(cwd: string, timeoutMs?: number): Promise<HarnessJsonRpcProcess> {
    const process = this.buildProcess(cwd, timeoutMs);
    try {
      await this.initialize(process, timeoutMs);
      return process;
    } catch (error) {
      await process.close().catch(() => {});
      throw error;
    }
  }

  async fetchCatalog(input: HarnessCatalogRequest): Promise<HarnessCatalog> {
    const cwd = input.directory ?? os.homedir();
    const timeoutMs = input.timeoutMs ?? DEFAULT_CATALOG_TIMEOUT_MS;
    let process: HarnessJsonRpcProcess | null = null;
    try {
      process = await this.startProcess(cwd, timeoutMs);
      const modelsById = new Map<string, HarnessModel>();
      const seenCursors = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < 100; page += 1) {
        const params: JsonObject = cursor ? { cursor } : {};
        const response = parseJsonRecord(await process.request('model/list', params, timeoutMs));
        const data = response && Array.isArray(response.data) ? response.data : [];
        for (const raw of data) {
          const parsed = parseModelRecord(raw);
          if (parsed && !modelsById.has(parsed.modelId)) modelsById.set(parsed.modelId, parsed.model);
        }
        const next = parseJsonString(response?.nextCursor);
        if (!next) break;
        if (seenCursors.has(next)) throw new Error('Codex model/list repeated a cursor');
        seenCursors.add(next);
        cursor = next;
      }
      const models = [...modelsById.values()];
      if (models.some((model) => model.contextWindowMaxTokens === undefined || model.maxOutputTokens === undefined)) {
        const debugLimits = await fetchDebugModelLimits({
          binary: this.binary,
          baseArgs: this.baseArgs,
          cwd,
          env: this.env,
          timeoutMs,
        });
        for (const model of models) {
          const limits = debugLimits.get(model.id);
          if (!limits) continue;
          if (model.contextWindowMaxTokens === undefined && limits.contextWindowMaxTokens !== undefined) {
            model.contextWindowMaxTokens = limits.contextWindowMaxTokens;
          }
          if (model.maxOutputTokens === undefined && limits.maxOutputTokens !== undefined) {
            model.maxOutputTokens = limits.maxOutputTokens;
          }
        }
      }
      const allLevels = new Set<string>();
      for (const model of models) {
        for (const option of model.thinkingOptions ?? []) allLevels.add(option.id);
      }
      const thinkingOptions = toThinkingOptions([...allLevels]);
      const defaultModel = models.find((model) => model.isDefault) ?? models[0] ?? null;
      const defaultThinking = defaultModel?.defaultThinkingOptionId ?? thinkingOptions[0]?.id ?? null;
      if (defaultThinking) {
        for (const option of thinkingOptions) option.isDefault = option.id === defaultThinking;
      }
      return {
        models,
        modes: CODEX_MODES.map((mode) => ({ ...mode })),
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

  private buildRuntime(input: {
    process: HarnessJsonRpcProcess;
    cwd: string;
    threadId: string | null;
    config: HarnessSessionConfig;
    persistence: HarnessPersistenceHandle;
  }): CodexRuntimeSession {
    return new CodexRuntimeSession({
      process: input.process,
      harnessId: this.harnessId,
      cwd: input.cwd,
      threadId: input.threadId,
      config: input.config,
      persistence: input.persistence,
      now: this.now,
    });
  }

  async createSession(input: HarnessCreateSessionInput): Promise<HarnessRuntimeSession> {
    const cwd = path.resolve(input.config.directory);
    let process: HarnessJsonRpcProcess | null = null;
    try {
      process = await this.startProcess(cwd);
      const persistence: HarnessPersistenceHandle = {
        harnessId: this.harnessId,
        nativeSessionId: input.sessionId,
        metadata: { cwd },
      };
      const runtime = this.buildRuntime({
        process,
        cwd,
        threadId: null,
        config: input.config,
        persistence,
      });
      const preset = modePresetFor(input.config.mode);
      const threadParams: JsonObject = {
        cwd,
        approvalPolicy: preset.approvalPolicy,
        sandbox: preset.sandbox,
      };
      if (input.config.model) threadParams.model = input.config.model;
      if ((input.config.mode ?? 'auto') === 'auto-review') threadParams.approvalsReviewer = preset.approvalsReviewer;
      if (input.config.systemPrompt || (input.config.appendSystemPrompt && input.config.appendSystemPrompt.length > 0)) {
        const parts = [input.config.systemPrompt ?? '', ...(input.config.appendSystemPrompt ?? [])].filter(Boolean);
        if (parts.length > 0) threadParams.developerInstructions = parts.join('\n\n');
      }
      if (input.config.mcpServers && Object.keys(input.config.mcpServers).length > 0) {
        const config: JsonObject = {};
        for (const [name, server] of Object.entries(input.config.mcpServers)) {
          config[`mcp_servers.${name}`] = toCodexMcpConfig(server);
        }
        threadParams.config = config;
      }
      const response = parseJsonRecord(await process.request('thread/start', threadParams));
      const thread = parseJsonRecord(response?.thread);
      const threadId = parseJsonString(thread?.id);
      if (!threadId) throw new Error('Codex app-server did not return a thread ID');
      runtime.setThreadId(threadId, cwd);
      const responseEffort = parseJsonString(response?.reasoningEffort);
      if (responseEffort && !runtime.config.thinkingOption) runtime.config = { ...runtime.config, thinkingOption: responseEffort };
      return runtime;
    } catch (error) {
      await process?.close().catch(() => {});
      if (error instanceof HarnessError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process?.stderr.trim() || undefined;
      const unavailable = /not found|ENOENT|exited/i.test(`${message} ${diagnostic ?? ''}`);
      throw new HarnessError(unavailable ? 503 : 502, unavailable ? 'HARNESS_UNAVAILABLE' : 'HARNESS_OPERATION_FAILED', message, { diagnostic });
    }
  }

  async resumeSession(input: HarnessResumeSessionInput): Promise<HarnessRuntimeSession> {
    const cwd = path.resolve(input.config.directory);
    const nativeId = input.persistence.nativeSessionId;
    let process: HarnessJsonRpcProcess | null = null;
    try {
      process = await this.startProcess(cwd);
      const response = parseJsonRecord(await process.request('thread/resume', {
        threadId: nativeId,
        cwd,
        excludeTurns: true,
      }));
      const thread = parseJsonRecord(response?.thread);
      const threadId = parseJsonString(thread?.id) ?? nativeId;
      const runtime = this.buildRuntime({
        process,
        cwd,
        threadId,
        config: input.config,
        persistence: input.persistence,
      });
      const responseEffort = parseJsonString(response?.reasoningEffort);
      if (responseEffort && !runtime.config.thinkingOption) runtime.config = { ...runtime.config, thinkingOption: responseEffort };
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
    const scriptLike = /^(?:node|bun)$/i.test(path.basename(this.binary))
      || /\.(?:m?js|cjs|ts|py)$/i.test(this.baseArgs[0] ?? '');
    return probeHarnessVersion({
      binary: this.binary,
      baseArgs: scriptLike ? this.baseArgs : [],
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

export function createCodexHarnessAdapter(options: CodexHarnessAdapterOptions = {}): CodexHarnessAdapter {
  return new CodexHarnessAdapter(options);
}

