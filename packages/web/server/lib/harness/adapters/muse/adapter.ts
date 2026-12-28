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
  type HarnessModel,
  type HarnessPersistenceHandle,
  type HarnessResumeSessionInput,
  type HarnessRuntimeConfigChanges,
  type HarnessRuntimeSession,
  type HarnessSessionConfig,
} from '../../contracts.js';
import type { JsonValue } from '../../../shared/json-values.js';
import { parseJsonArray, parseJsonNumber, parseJsonRecord } from '../../../shared/external-json.js';
import { probeHarnessVersion, resolveCommandSpec, toThinkingOptions } from '../shared/common.js';
import { HarnessJsonRpcProcess, type HarnessJsonRpcSpawnLaunch } from '../shared/json-rpc.js';
import { BUILTIN_PROVIDER_BY_ID, MUSE_MODES } from '../../providers.js';
import { EFFORT_LEVELS, MUSE_CAPABILITIES, approvalArgs, parseModel } from './catalog.js';
import { MuseRuntimeSession } from './session.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;
const DEFAULT_CATALOG_TIMEOUT_MS = 30_000;

export interface MuseHarnessAdapterOptions {
  id?: string;
  command?: string[];
  env?: Record<string, string>;
  options?: Record<string, JsonValue>;
  docsUrl?: string;
  now?: () => number;
  spawnProcess?: (launch: HarnessJsonRpcSpawnLaunch) => ChildProcessWithoutNullStreams;
}


export class MuseHarnessAdapter implements HarnessAdapter {
  readonly kind = 'muse';
  readonly capabilities = MUSE_CAPABILITIES;
  readonly docsUrl: string;
  private readonly harnessId: string;
  private readonly binary: string;
  private readonly baseArgs: string[];
  private readonly env: Record<string, string> | undefined;
  private readonly options: Record<string, JsonValue>;
  private readonly now: () => number;
  private readonly spawnProcess: MuseHarnessAdapterOptions['spawnProcess'];

  constructor(options: MuseHarnessAdapterOptions = {}) {
    this.harnessId = options.id ?? 'muse';
    const provider = BUILTIN_PROVIDER_BY_ID.get(this.harnessId);
    this.docsUrl = options.docsUrl ?? provider?.docsUrl ?? 'https://dev.meta.ai';
    const spec = resolveCommandSpec(options.command, provider?.command ?? ['muse']);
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
      args: [...this.baseArgs, 'serve', ...approvalArgs],
      cwd,
      env: this.env,
      requestTimeoutMs: timeoutMs ?? this.timeoutMs,
    };
    if (this.spawnProcess) processOptions.spawnProcess = this.spawnProcess;
    return new HarnessJsonRpcProcess(processOptions);
  }

  private async startProcess(cwd: string, timeoutMs?: number): Promise<HarnessJsonRpcProcess> {
    const process = this.buildProcess(cwd, timeoutMs);
    try {
      await process.request('initialize', {
        clientInfo: { name: 'openchamber', version: '1' },
        capabilities: { experimentalApi: true, requestedCapabilities: ['sessionMcp', 'sessionListStream'] },
      }, timeoutMs ?? this.timeoutMs);
      process.notify('initialized', {});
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
      const response = parseJsonRecord(await process.request('model/list', {}, timeoutMs));
      const models: HarnessModel[] = [];
      for (const raw of parseJsonArray(response?.models) ?? []) {
        const model = parseModel(raw);
        if (model) models.push(model);
      }
      const allLevels = new Set<string>();
      for (const model of models) for (const option of model.thinkingOptions ?? []) allLevels.add(option.id);
      const thinkingOptions = toThinkingOptions(allLevels.size > 0 ? [...allLevels] : EFFORT_LEVELS);
      const defaultModel = models.find((model) => model.isDefault) ?? models[0] ?? null;
      const defaultThinking = defaultModel?.defaultThinkingOptionId ?? thinkingOptions[0]?.id ?? null;
      if (defaultThinking) {
        for (const option of thinkingOptions) option.isDefault = option.id === defaultThinking;
      }
      return {
        models,
        modes: MUSE_MODES.map((mode: HarnessMode) => ({ ...mode })),
        thinkingOptions,
        controls: [],
        defaultModelId: defaultModel?.id ?? null,
        defaultModeId: 'onRequest',
        defaultThinkingOptionId: defaultThinking,
        defaultOptions: {},
        incomplete: false,
      };
    } catch (error) {
      if (error instanceof HarnessError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process?.stderr.trim() || undefined;
      const unavailable = /not found|ENOENT|exited|auth|login/i.test(`${message} ${diagnostic ?? ''}`);
      const timeout = /timeout|timed out/i.test(message);
      throw new HarnessError(unavailable ? 503 : timeout ? 504 : 502, unavailable ? 'HARNESS_UNAVAILABLE' : timeout ? 'HARNESS_TIMEOUT' : 'HARNESS_OPERATION_FAILED', message, { diagnostic });
    } finally {
      await process?.close().catch(() => {});
    }
  }

  private async startRuntime(input: {
    config: HarnessSessionConfig;
    persistence?: HarnessPersistenceHandle;
  }): Promise<MuseRuntimeSession> {
    const cwd = path.resolve(input.config.directory);
    let process: HarnessJsonRpcProcess | null = null;
    try {
      process = await this.startProcess(cwd);
      const persistence: HarnessPersistenceHandle = input.persistence ?? {
        harnessId: this.harnessId,
        nativeSessionId: input.config.directory,
        metadata: { cwd },
      };
      const runtime = new MuseRuntimeSession({
        process,
        harnessId: this.harnessId,
        cwd,
        sessionId: input.persistence?.nativeSessionId ?? null,
        config: input.config,
        persistence,
        now: this.now,
      });
      await runtime.open({ cwd, config: input.config, persistence: input.persistence });
      const changes: HarnessRuntimeConfigChanges = {};
      if (input.config.model && runtime.config.model !== input.config.model) changes.model = input.config.model;
      if (input.config.mode && runtime.config.mode !== input.config.mode) changes.mode = input.config.mode;
      if (input.config.thinkingOption && runtime.config.thinkingOption !== input.config.thinkingOption) changes.thinkingOption = input.config.thinkingOption;
      if (Object.keys(changes).length > 0) await runtime.configure(changes);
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

  async createSession(input: HarnessCreateSessionInput): Promise<HarnessRuntimeSession> {
    return await this.startRuntime({ config: input.config });
  }

  async resumeSession(input: HarnessResumeSessionInput): Promise<HarnessRuntimeSession> {
    return await this.startRuntime({
      config: input.config,
      persistence: input.persistence,
    });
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

export function createMuseHarnessAdapter(options: MuseHarnessAdapterOptions = {}): MuseHarnessAdapter {
  return new MuseHarnessAdapter(options);
}

