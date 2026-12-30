import os from 'node:os';
import path from 'node:path';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import {
  HarnessError,
  type HarnessAdapter,
  type HarnessAdapterEvent,
  type HarnessAdapterPromptInput,
  type HarnessAdapterSteerInput,
  type HarnessCatalog,
  type HarnessCatalogRequest,
  type HarnessCommand,
  type HarnessCreateSessionInput,
  type HarnessDiagnostic,
  type HarnessDiagnosticContext,
  type HarnessModel,
  type HarnessPersistenceHandle,
  type HarnessPromptContent,
  type HarnessRequestResponse,
  type HarnessResumeSessionInput,
  type HarnessRuntimeConfigChanges,
  type HarnessRuntimeConfigState,
  type HarnessRuntimeSession,
  type HarnessSessionConfig,
  type HarnessSteerResult,
  type HarnessTimelineItem,
} from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { parseJsonNumber, parseJsonRecord, parseJsonString, parseJsonValue } from '../../../shared/external-json.js';
import { resolveHarnessExecutable, spawnHarnessProcess, type HarnessSpawnOptions } from '../../process/spawn.js';
import { PiRpcProcess, type PiRpcEvent, type PiRpcExitInfo, type PiRpcProcessOptions } from './rpc.js';
import {
  DEFAULT_THINKING_LEVELS,
  PI_CAPABILITIES,
  mapCommands,
  mapThinkingOptions,
  modelIdFromState,
  parseModelRecord,
  readStringList,
} from './catalog.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const DEFAULT_CATALOG_TIMEOUT_MS = 30_000;
const PI_DOCS_URL = 'https://pi.dev/docs/latest/quickstart';

interface ParsedPrompt {
  message: string;
  images: Array<{ type: 'image'; data: string; mimeType: string }>;
}

export interface PiHarnessAdapterOptions {
  id?: string;
  binary?: string;
  command?: string[];
  env?: Record<string, string>;
  options?: Record<string, JsonValue>;
  docsUrl?: string;
  now?: () => number;
  spawnProcess?: (options: { command: string; args: readonly string[]; cwd: string; env?: Record<string, string> | undefined }) => ChildProcessWithoutNullStreams;
}

const nowIso = (now: () => number): string => new Date(now()).toISOString();

const splitModelId = (value: string): { provider: string; modelId: string } | null => {
  const slash = value.indexOf('/');
  if (slash <= 0 || slash === value.length - 1) return null;
  return { provider: value.slice(0, slash), modelId: value.slice(slash + 1) };
};

const extractPrompt = (content: readonly HarnessPromptContent[]): ParsedPrompt => {
  const texts: string[] = [];
  const images: Array<{ type: 'image'; data: string; mimeType: string }> = [];
  for (const block of content) {
    if (block.type === 'text' && block.text !== undefined) {
      texts.push(block.text);
      continue;
    }
    if ((block.type === 'image' || block.type === 'attachment') && block.data && block.mimeType && block.mimeType.startsWith('image/')) {
      images.push({ type: 'image', data: block.data, mimeType: block.mimeType });
      continue;
    }
    throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', `Pi sessions do not support prompt content type ${block.type}`);
  }
  const message = texts.join('\n');
  if (!message.trim() && images.length === 0) {
    throw new HarnessError(400, 'INVALID_INPUT', 'Prompt content is empty');
  }
  return { message, images };
};

const errorPayload = (error: Error, stderr?: string) => {
  const payload: HarnessErrorEventPayload = { code: 'HARNESS_OPERATION_FAILED', message: error.message };
  if (stderr && stderr.trim().length > 0) payload.diagnostic = stderr.trim();
  return payload;
};

type HarnessErrorEventPayload = HarnessAdapterEvent extends infer Event
  ? Event extends { type: 'process.exit'; error: infer ErrorPayload }
    ? ErrorPayload
    : never
  : never;

class PiRuntimeSession implements HarnessRuntimeSession {
  readonly capabilities = PI_CAPABILITIES;
  config: HarnessRuntimeConfigState;
  commands: HarnessCommand[] = [];
  persistence: HarnessPersistenceHandle;
  private readonly listeners = new Set<(event: HarnessAdapterEvent) => void>();
  private readonly pendingRequests = new Map<string, { nativeId: string; method: string }>();
  private activeTurnId: string | null = null;
  private currentAssistant: { itemId: string; text: string; reasoningItemId: string | null; reasoningText: string } | null = null;
  private itemSeq = 0;
  private closing = false;
  private interrupting = false;
  private interruptSettled = false;
  private interruptSettleWaiter: (() => void) | null = null;
  private readonly now: () => number;
  private readonly process: PiRpcProcess;
  private readonly canonicalSessionId: string;
  private readonly harnessId: string;
  private readonly cwd: string;

  constructor(
    process: PiRpcProcess,
    canonicalSessionId: string,
    harnessId: string,
    cwd: string,
    config: HarnessSessionConfig,
    now: () => number,
  ) {
    this.process = process;
    this.canonicalSessionId = canonicalSessionId;
    this.harnessId = harnessId;
    this.cwd = cwd;
    this.config = {
      model: config.model ?? null,
      mode: config.mode ?? null,
      thinkingOption: config.thinkingOption ?? null,
      permissionMode: config.permissionMode ?? null,
      options: { ...(config.options ?? {}) },
    };
    this.persistence = { harnessId, nativeSessionId: canonicalSessionId, metadata: { cwd } };
    this.now = now;
    this.process.onEvent((event) => this.handlePiEvent(event));
    this.process.onExit((info) => this.handleProcessExit(info));
  }

  subscribe(listener: (event: HarnessAdapterEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(event: HarnessAdapterEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch (error) {
        console.warn('[harness/pi] event listener failed:', error instanceof Error ? error.message : String(error));
      }
    }
  }

  private emitTimeline(item: HarnessTimelineItem, turnId = this.activeTurnId ?? undefined): void {
    const timestamp = nowIso(this.now);
    const stamped: HarnessTimelineItem = item.timestamp ? item : { ...item, timestamp };
    this.emit({ type: 'timeline.item', turnId, timestamp, item: stamped });
  }

  private nextItemId(prefix: string): string {
    this.itemSeq += 1;
    return `${prefix}:${this.activeTurnId ?? this.canonicalSessionId}:${this.itemSeq}`;
  }

  async initialize(input: { applyRequestedConfig: boolean }): Promise<void> {
    const state = parseJsonRecord(await this.process.request({ type: 'get_state' }));
    const piSessionId = parseJsonString(state?.sessionId);
    const sessionFile = parseJsonString(state?.sessionFile);
    if (!piSessionId) throw new Error('Pi did not return a session ID');
    const metadata = sessionFile ? { cwd: this.cwd, sessionFile } : { cwd: this.cwd };
    this.persistence = { harnessId: this.harnessId, nativeSessionId: piSessionId, metadata };
    const currentModel = modelIdFromState(state?.model);
    const currentThinking = parseJsonString(state?.thinkingLevel);
    this.config = { ...this.config, model: currentModel, thinkingOption: currentThinking };
    if (input.applyRequestedConfig) {
      if (this.config.model && this.config.model !== currentModel) await this.setModel(this.config.model);
      if (this.config.thinkingOption && this.config.thinkingOption !== currentThinking) await this.setThinkingLevel(this.config.thinkingOption);
    }
    const commandsRaw = await this.process.request({ type: 'get_commands' }).catch(() => null);
    this.commands = mapCommands(commandsRaw);
  }

  private async setModel(modelId: string): Promise<void> {
    const parsed = splitModelId(modelId);
    if (!parsed) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Invalid Pi model ID: ${modelId}`);
    await this.process.request({ type: 'set_model', provider: parsed.provider, modelId: parsed.modelId });
    this.config = { ...this.config, model: modelId };
  }

  private async setThinkingLevel(level: string): Promise<void> {
    await this.process.request({ type: 'set_thinking_level', level });
    this.config = { ...this.config, thinkingOption: level };
  }

  async send(input: HarnessAdapterPromptInput): Promise<void> {
    if (this.activeTurnId) throw new HarnessError(409, 'SESSION_BUSY', 'A Pi turn is already running');
    const { message, images } = extractPrompt(input.content);
    this.activeTurnId = input.turnId;
    this.currentAssistant = null;
    this.interrupting = false;
    this.interruptSettled = false;
    const payload: JsonObject = { type: 'prompt', message };
    if (images.length > 0) payload.images = images;
    try {
      await this.process.request(payload);
    } catch (error) {
      this.activeTurnId = null;
      const messageText = error instanceof Error ? error.message : String(error);
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', messageText, { diagnostic: this.process.stderr });
    }
  }

  async steer(input: HarnessAdapterSteerInput): Promise<HarnessSteerResult> {
    if (!this.activeTurnId || this.activeTurnId !== input.turnId) return { accepted: false, reason: 'No matching active turn' };
    const { message, images } = extractPrompt(input.content);
    const payload: JsonObject = { type: 'steer', message };
    if (images.length > 0) payload.images = images;
    try {
      await this.process.request(payload);
      return { accepted: true };
    } catch (error) {
      const messageText = error instanceof Error ? error.message : String(error);
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', messageText, { diagnostic: this.process.stderr });
    }
  }

  async interrupt(): Promise<void> {
    if (!this.activeTurnId) return;
    const turnId = this.activeTurnId;
    this.interrupting = true;
    this.interruptSettled = false;
    try {
      await this.process.request({ type: 'abort' }, 10_000);
    } catch (error) {
      this.interrupting = false;
      const messageText = error instanceof Error ? error.message : String(error);
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', messageText, { diagnostic: this.process.stderr });
    }
    if (!this.interruptSettled) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.interruptSettleWaiter = null;
          reject(new Error('Pi did not settle after abort'));
        }, 10_000);
        this.interruptSettleWaiter = () => {
          clearTimeout(timer);
          resolve();
        };
      });
    }
    this.interrupting = false;
    this.activeTurnId = null;
    this.currentAssistant = null;
    this.emit({ type: 'turn.canceled', turnId, reason: 'interrupted' });
  }

  async configure(changes: HarnessRuntimeConfigChanges): Promise<HarnessRuntimeConfigState> {
    if (changes.mode !== undefined && changes.mode !== null && changes.mode !== '') {
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'Pi sessions do not support modes');
    }
    if (changes.options !== undefined && Object.keys(changes.options).length > 0) {
      throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Pi sessions do not accept live option changes');
    }
    if (changes.permissionMode !== undefined) {
      this.config = { ...this.config, permissionMode: changes.permissionMode };
    }
    if (changes.model !== undefined) {
      if (changes.model === null) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Pi sessions require a model');
      await this.setModel(changes.model);
    }
    if (changes.thinkingOption !== undefined) {
      if (changes.thinkingOption === null) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Pi sessions require a thinking option');
      await this.setThinkingLevel(changes.thinkingOption);
    }
    return { ...this.config, options: { ...this.config.options } };
  }

  async respondToRequest(requestId: string, response: HarnessRequestResponse): Promise<void> {
    const pending = this.pendingRequests.get(requestId);
    if (!pending) throw new HarnessError(404, 'REQUEST_NOT_FOUND', `Unknown request ${requestId}`);
    if (pending.method === 'confirm') {
      const answer = response.answers?.[0] ?? response.behavior;
      const confirmed = answer === 'yes' || answer === 'allow' || answer === 'true';
      this.process.send({ type: 'extension_ui_response', id: pending.nativeId, confirmed });
    } else {
      const value = response.answers?.[0] ?? response.message ?? '';
      this.process.send({ type: 'extension_ui_response', id: pending.nativeId, value });
    }
    this.pendingRequests.delete(requestId);
    this.emit({ type: 'request.resolved', requestId, resolution: response });
  }

  async rewind(): Promise<{ retiredFromSeq?: number | undefined }> {
    throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'Pi conversation rewind is not supported by this adapter');
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    this.pendingRequests.clear();
    if (this.interruptSettleWaiter) {
      this.interruptSettled = true;
      this.interruptSettleWaiter();
      this.interruptSettleWaiter = null;
    }
    await this.process.close();
  }

  private handleProcessExit(info: PiRpcExitInfo): void {
    if (this.closing) return;
    if (this.interrupting) {
      this.interruptSettled = true;
      this.interruptSettleWaiter?.();
      this.interruptSettleWaiter = null;
    }
    const error = errorPayload(
      new Error(info.error ?? `Pi process exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`),
      this.process.stderr,
    );
    if (this.activeTurnId) {
      this.emit({ type: 'turn.failed', turnId: this.activeTurnId, error });
      this.activeTurnId = null;
      this.currentAssistant = null;
    }
    this.emit({ type: 'process.exit', error });
  }

  private handlePiEvent(event: PiRpcEvent): void {
    if (this.closing) return;
    switch (event.type) {
      case 'agent_start':
        return;
      case 'message_start': {
        const message = parseJsonRecord(event.message);
        if (parseJsonString(message?.role) === 'assistant') {
          this.currentAssistant = { itemId: this.nextItemId('assistant'), text: '', reasoningItemId: null, reasoningText: '' };
        }
        return;
      }
      case 'message_update': {
        const delta = parseJsonRecord(event.assistantMessageEvent);
        if (!delta || !this.currentAssistant) return;
        const type = parseJsonString(delta.type);
        if (type === 'text_delta') {
          this.currentAssistant.text += parseJsonString(delta.delta) ?? '';
          this.emitTimeline({ id: this.currentAssistant.itemId, type: 'assistant_message', text: this.currentAssistant.text });
        } else if (type === 'thinking_delta') {
          this.currentAssistant.reasoningText += parseJsonString(delta.delta) ?? '';
          this.currentAssistant.reasoningItemId ??= this.nextItemId('reasoning');
          this.emitTimeline({ id: this.currentAssistant.reasoningItemId, type: 'reasoning', text: this.currentAssistant.reasoningText });
        }
        return;
      }
      case 'message_end': {
        const message = parseJsonRecord(event.message);
        if (!message || parseJsonString(message.role) !== 'assistant' || !this.currentAssistant) return;
        const content = Array.isArray(message.content) ? message.content : [];
        const textParts: string[] = [];
        const thinkingParts: string[] = [];
        for (const rawBlock of content) {
          const block = parseJsonRecord(rawBlock);
          if (!block) continue;
          const blockType = parseJsonString(block.type);
          if (blockType === 'text') {
            const text = parseJsonString(block.text);
            if (text) textParts.push(text);
          } else if (blockType === 'thinking') {
            const thinking = parseJsonString(block.thinking);
            if (thinking) thinkingParts.push(thinking);
          }
        }
        if (textParts.length > 0) this.currentAssistant.text = textParts.join('');
        if (thinkingParts.length > 0) {
          this.currentAssistant.reasoningText = thinkingParts.join('');
          this.currentAssistant.reasoningItemId ??= this.nextItemId('reasoning');
        }
        if (this.currentAssistant.text.length > 0) {
          this.emitTimeline({ id: this.currentAssistant.itemId, type: 'assistant_message', text: this.currentAssistant.text });
        }
        if (this.currentAssistant.reasoningItemId && this.currentAssistant.reasoningText.length > 0) {
          this.emitTimeline({ id: this.currentAssistant.reasoningItemId, type: 'reasoning', text: this.currentAssistant.reasoningText });
        }
        this.currentAssistant = null;
        return;
      }
      case 'tool_execution_start':
      case 'tool_execution_update':
      case 'tool_execution_end':
        this.handleToolEvent(event);
        return;
      case 'turn_end':
      case 'agent_end':
        return;
      case 'agent_settled': {
        if (this.interrupting) {
          this.interruptSettled = true;
          this.interruptSettleWaiter?.();
          this.interruptSettleWaiter = null;
          return;
        }
        if (this.activeTurnId) {
          const turnId = this.activeTurnId;
          this.activeTurnId = null;
          this.currentAssistant = null;
          this.emit({ type: 'turn.completed', turnId });
        }
        return;
      }
      case 'auto_retry_start': {
        this.emit({ type: 'notice', message: parseJsonString(event.errorMessage) ?? 'Pi is retrying', tone: 'warning' });
        return;
      }
      case 'compaction_start':
        this.emitTimeline({ id: this.nextItemId('compaction'), type: 'compaction', status: 'running' });
        return;
      case 'compaction_end': {
        const summary = parseJsonString(event.summary) ?? parseJsonString(event.errorMessage) ?? '';
        const item: HarnessTimelineItem = { id: this.nextItemId('compaction'), type: 'compaction', status: parseJsonString(event.errorMessage) ? 'failed' : 'completed' };
        if (summary) item.summary = summary;
        this.emitTimeline(item);
        return;
      }
      case 'extension_ui_request':
        this.handleExtensionUiRequest(event);
        return;
      case 'extension_error':
        this.emit({ type: 'notice', message: parseJsonString(event.error) ?? 'Pi extension error', tone: 'error' });
        return;
      default:
        return;
    }
  }

  private handleToolEvent(event: PiRpcEvent): void {
    const callId = parseJsonString(event.toolCallId);
    if (!callId) return;
    const itemId = `tool:${callId}`;
    if (event.type === 'tool_execution_start') {
      const input = parseJsonValue(event.args) ?? {};
      this.emitTimeline({ id: itemId, type: 'tool_call', callId, name: parseJsonString(event.toolName) ?? 'tool', status: 'running', input });
      return;
    }
    if (event.type === 'tool_execution_update') {
      const output = parseJsonValue(event.partialResult);
      const item: HarnessTimelineItem = { id: itemId, type: 'tool_call', callId, name: parseJsonString(event.toolName) ?? 'tool', status: 'running' };
      if (output !== null) item.output = output;
      this.emitTimeline(item);
      return;
    }
    const isError = parseJsonValue(event.isError) === true;
    const output = parseJsonValue(event.result);
    const item: HarnessTimelineItem = { id: itemId, type: 'tool_call', callId, name: parseJsonString(event.toolName) ?? 'tool', status: isError ? 'failed' : 'completed' };
    if (output !== null) item.output = output;
    const outputText = parseJsonString(output);
    if (isError && outputText) item.error = outputText;
    this.emitTimeline(item);
  }

  private handleExtensionUiRequest(event: PiRpcEvent): void {
    const method = parseJsonString(event.method);
    const nativeId = parseJsonString(event.id);
    if (!method || !nativeId) return;
    if (method === 'notify') {
      const tone = parseJsonString(event.notifyType);
      const notice: HarnessAdapterEvent = { type: 'notice', message: parseJsonString(event.message) ?? '' };
      if (tone === 'warning' || tone === 'error' || tone === 'info') notice.tone = tone;
      this.emit(notice);
      return;
    }
    if (method !== 'select' && method !== 'confirm' && method !== 'input' && method !== 'editor') return;
    const requestId = `question:${nativeId}`;
    let choices: Array<{ id: string; label: string }> | undefined;
    if (method === 'select' && Array.isArray(event.options)) {
      choices = [];
      for (const option of event.options) {
        const label = parseJsonString(option);
        if (label) choices.push({ id: label, label });
      }
    } else if (method === 'confirm') {
      choices = [{ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' }];
    }
    this.pendingRequests.set(requestId, { nativeId, method });
    const request: HarnessAdapterEvent = {
      type: 'request.created',
      request: {
        id: requestId,
        kind: 'question',
        createdAt: nowIso(this.now),
        title: parseJsonString(event.title) ?? 'Pi input',
      },
    };
    if (request.type !== 'request.created') return;
    if (this.activeTurnId) request.request.turnId = this.activeTurnId;
    const message = parseJsonString(event.message);
    if (message) request.request.message = message;
    if (method === 'editor') {
      const prefill = parseJsonString(event.prefill);
      if (prefill) request.request.message = prefill;
    }
    if (choices) request.request.choices = choices;
    this.emit(request);
  }
}

export class PiHarnessAdapter implements HarnessAdapter {
  readonly kind = 'pi';
  readonly capabilities = PI_CAPABILITIES;
  readonly docsUrl: string;
  private readonly binary: string;
  private readonly baseArgs: string[];
  private readonly env: Record<string, string> | undefined;
  private readonly options: Record<string, JsonValue>;
  private readonly harnessId: string;
  private readonly now: () => number;
  private readonly spawnProcess: PiHarnessAdapterOptions['spawnProcess'];

  constructor(options: PiHarnessAdapterOptions = {}) {
    this.docsUrl = options.docsUrl ?? PI_DOCS_URL;
    this.harnessId = options.id ?? 'pi';
    const command = options.command && options.command.length > 0 ? options.command : [options.binary ?? 'pi'];
    this.binary = command[0] ?? 'pi';
    this.baseArgs = command.slice(1);
    this.env = options.env;
    this.options = options.options ?? {};
    this.now = options.now ?? (() => Date.now());
    this.spawnProcess = options.spawnProcess;
  }

  private get timeoutMs(): number {
    const configured = parseJsonNumber(this.options.rpcTimeoutMs);
    return configured !== null && configured > 0 ? configured : DEFAULT_REQUEST_TIMEOUT_MS;
  }

  private buildProcess(input: { cwd: string; extraArgs: string[]; requestTimeoutMs?: number }): PiRpcProcess {
    const processOptions: PiRpcProcessOptions = {
      binary: this.binary,
      args: [...this.baseArgs, ...input.extraArgs],
      cwd: input.cwd,
      env: this.env,
      requestTimeoutMs: input.requestTimeoutMs ?? this.timeoutMs,
    };
    if (this.spawnProcess) processOptions.spawnProcess = this.spawnProcess;
    return new PiRpcProcess(processOptions);
  }

  private catalogArgs(): string[] {
    return ['--mode', 'rpc', '--no-session', '--no-extensions', '--offline'];
  }

  async fetchCatalog(input: HarnessCatalogRequest): Promise<HarnessCatalog> {
    const cwd = input.directory ?? os.homedir();
    const timeoutMs = input.timeoutMs ?? DEFAULT_CATALOG_TIMEOUT_MS;
    const process = this.buildProcess({ cwd, extraArgs: this.catalogArgs(), requestTimeoutMs: timeoutMs });
    try {
      const state = parseJsonRecord(await process.request({ type: 'get_state' }, timeoutMs));
      const modelsRaw = await process.request({ type: 'get_available_models' }, timeoutMs).catch(() => null);
      const levelsRaw = await process.request({ type: 'get_available_thinking_levels' }, timeoutMs).catch(() => null);
      const defaultModelId = modelIdFromState(state?.model);
      const rawModels = parseJsonRecord(modelsRaw)?.models;
      const models: HarnessModel[] = [];
      const seen = new Set<string>();
      if (Array.isArray(rawModels)) {
        for (const rawModel of rawModels) {
          const model = parseModelRecord(rawModel);
          if (!model || seen.has(model.id)) continue;
          seen.add(model.id);
          models.push(model);
        }
      }
      if (defaultModelId && !seen.has(defaultModelId)) {
        const parsed = parseModelRecord(state?.model);
        if (parsed) models.push(parsed);
      }
      if (defaultModelId) {
        for (const model of models) model.isDefault = model.id === defaultModelId;
      }
      const rawLevels = readStringList(parseJsonRecord(levelsRaw)?.levels);
      const levels = rawLevels.length > 0 ? rawLevels : DEFAULT_THINKING_LEVELS;
      const thinkingOptions = mapThinkingOptions(levels);
      const stateThinking = parseJsonString(state?.thinkingLevel);
      if (stateThinking) {
        for (const option of thinkingOptions) option.isDefault = option.id === stateThinking;
      }
      return {
        models,
        modes: [],
        thinkingOptions,
        controls: [],
        defaultModelId: defaultModelId ?? null,
        defaultModeId: null,
        defaultThinkingOptionId: stateThinking ?? thinkingOptions[0]?.id ?? null,
        defaultOptions: {},
        incomplete: false,
      };
    } catch (error) {
      if (error instanceof HarnessError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process.stderr.trim();
      const missing = /not found|ENOENT/i.test(message) || /not found|ENOENT/i.test(diagnostic);
      throw new HarnessError(missing ? 503 : 504, missing ? 'HARNESS_UNAVAILABLE' : 'HARNESS_TIMEOUT', message, { diagnostic });
    } finally {
      await process.close().catch(() => {});
    }
  }

  private buildSessionArgs(config: HarnessSessionConfig, persistence?: HarnessPersistenceHandle): string[] {
    const args = [...this.baseArgs, '--mode', 'rpc', '--approve'];
    const optionSessionDir = parseJsonString(this.options.sessionDir);
    const configSessionDir = parseJsonString(config.options?.sessionDir);
    const sessionDir = optionSessionDir ?? configSessionDir;
    if (sessionDir) args.push('--session-dir', sessionDir);
    if (config.systemPrompt && config.systemPrompt.trim().length > 0) args.push('--system-prompt', config.systemPrompt);
    for (const extra of config.appendSystemPrompt ?? []) args.push('--append-system-prompt', extra);
    for (const skill of config.skills ?? []) args.push('--skill', skill);
    if (persistence) {
      const sessionFile = parseJsonString(persistence.metadata?.sessionFile);
      if (sessionFile) args.push('--session', sessionFile);
      else args.push('--session', persistence.nativeSessionId);
    }
    return args;
  }

  private async startRuntime(input: {
    canonicalSessionId: string;
    config: HarnessSessionConfig;
    persistence?: HarnessPersistenceHandle;
  }): Promise<PiRuntimeSession> {
    const cwd = path.resolve(input.config.directory);
    const args = this.buildSessionArgs(input.config, input.persistence);
    const process = this.buildProcess({ cwd, extraArgs: args });
    const runtime = new PiRuntimeSession(process, input.canonicalSessionId, this.harnessId, cwd, input.config, this.now);
    try {
      await runtime.initialize({ applyRequestedConfig: !input.persistence });
      return runtime;
    } catch (error) {
      await runtime.close().catch(() => {});
      const message = error instanceof Error ? error.message : String(error);
      const diagnostic = process.stderr.trim();
      const missing = /not found|ENOENT|exited/i.test(message) && !input.persistence;
      throw new HarnessError(missing ? 503 : 502, missing ? 'HARNESS_UNAVAILABLE' : 'HARNESS_OPERATION_FAILED', message, { diagnostic });
    }
  }

  async createSession(input: HarnessCreateSessionInput): Promise<HarnessRuntimeSession> {
    const runtime = await this.startRuntime({ canonicalSessionId: input.sessionId, config: input.config });
    if (input.config.model && runtime.config.model !== input.config.model) {
      await runtime.configure({ model: input.config.model });
    }
    if (input.config.thinkingOption && runtime.config.thinkingOption !== input.config.thinkingOption) {
      await runtime.configure({ thinkingOption: input.config.thinkingOption });
    }
    return runtime;
  }

  async resumeSession(input: HarnessResumeSessionInput): Promise<HarnessRuntimeSession> {
    return this.startRuntime({ canonicalSessionId: input.sessionId, config: input.config, persistence: input.persistence });
  }

  async getDiagnostic(context: HarnessDiagnosticContext): Promise<HarnessDiagnostic> {
    const resolved = resolveHarnessExecutable(this.binary, { pathValue: this.env?.PATH });
    const rows: Array<{ label: string; value: string }> = [
      { label: 'Command', value: this.binary },
      { label: 'Resolved path', value: resolved ?? 'not found' },
    ];
    let version: string | undefined;
    let exitCode: number | null | undefined;
    let exitSignal: string | null | undefined;
    let stderrTail: string | undefined;
    if (resolved) {
      try {
        const spawnOptions: HarnessSpawnOptions = {
          command: resolved,
          args: [...this.baseArgs, '--version'],
          cwd: context.directory ?? os.homedir(),
          env: this.env,
        };
        const child = spawnHarnessProcess(spawnOptions);
        let stdout = '';
        let stderr = '';
        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');
        child.stdout.on('data', (chunk: string) => { stdout += chunk; });
        child.stderr.on('data', (chunk: string) => { stderr += chunk; });
        const code = await new Promise<number | null>((resolve) => {
          child.once('error', () => resolve(null));
          child.once('close', (closeCode) => resolve(closeCode));
        });
        exitCode = code;
        exitSignal = null;
        stderrTail = stderr.trim().slice(-8192) || undefined;
        version = stdout.trim().split('\n')[0]?.trim() || undefined;
        if (version) rows.push({ label: 'Version', value: version });
        if (stderrTail) rows.push({ label: 'Install stderr', value: stderrTail });
      } catch (error) {
        stderrTail = error instanceof Error ? error.message : String(error);
        rows.push({ label: 'Probe error', value: stderrTail });
      }
    }
    const diagnostic = rows.map((row) => `${row.label}: ${row.value}`).join('\n');
    return {
      harnessId: context.harnessId,
      resolvedCommand: this.binary,
      resolvedPath: resolved ?? undefined,
      version,
      exitCode,
      exitSignal,
      stderrTail,
      rows,
      diagnostic,
    };
  }

  async dispose(): Promise<void> {
    return Promise.resolve();
  }
}

export function createPiHarnessAdapter(options: PiHarnessAdapterOptions = {}): PiHarnessAdapter {
  return new PiHarnessAdapter(options);
}
