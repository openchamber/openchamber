import os from 'node:os';
import path from 'node:path';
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
  type HarnessRequest,
  type HarnessRequestChoice,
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
import {
  parseJsonArray,
  parseJsonBoolean,
  parseJsonNumber,
  parseJsonRecord,
  parseJsonString,
  parseJsonValue,
} from '../../../shared/external-json.js';
import { PiRpcProcess, type PiRpcEvent, type PiRpcExitInfo, type PiRpcProcessOptions } from '../pi/rpc.js';
import { DEFAULT_THINKING_LEVELS, mapThinkingOptions } from '../pi/catalog.js';
import { errorEventPayload, parsePromptContent, probeHarnessVersion, resolveCommandSpec, splitProviderModelId } from '../shared/common.js';
import { BUILTIN_PROVIDER_BY_ID, OMP_MODES } from '../../providers.js';
import { OMP_CAPABILITIES, approvalArgsForMode, parseOmpCommands, parseOmpModel } from './catalog.js';

const DEFAULT_REQUEST_TIMEOUT_MS = 60_000;
const DEFAULT_CATALOG_TIMEOUT_MS = 30_000;

export interface OmpHarnessAdapterOptions {
  id?: string;
  command?: string[];
  env?: Record<string, string>;
  options?: Record<string, JsonValue>;
  docsUrl?: string;
  now?: () => number;
  spawnProcess?: PiRpcProcessOptions['spawnProcess'];
}

const nowIso = (now: () => number): string => new Date(now()).toISOString();

class OmpRuntimeSession implements HarnessRuntimeSession {
  readonly capabilities = OMP_CAPABILITIES;
  config: HarnessRuntimeConfigState;
  commands: HarnessCommand[] = [];
  persistence: HarnessPersistenceHandle;
  private readonly listeners = new Set<(event: HarnessAdapterEvent) => void>();
  private readonly pendingRequests = new Map<string, {
    nativeId: string;
    method: string;
    options: string[];
    approveValue: string;
  }>();
  private readonly process: PiRpcProcess;
  private readonly now: () => number;
  private readonly cwd: string;
  private activeTurnId: string | null = null;
  private currentAssistant: { itemId: string; text: string; reasoningItemId: string | null; reasoningText: string } | null = null;
  private itemSeq = 0;
  private closing = false;
  private interrupting = false;
  private interruptSettled = false;
  private interruptWaiter: (() => void) | null = null;
  private assistantMessageSeen = false;

  constructor(input: {
    process: PiRpcProcess;
    harnessId: string;
    cwd: string;
    config: HarnessSessionConfig;
    persistence: HarnessPersistenceHandle;
    now: () => number;
  }) {
    this.process = input.process;
    this.cwd = input.cwd;
    this.now = input.now;
    this.persistence = input.persistence;
    this.config = {
      model: input.config.model ?? null,
      mode: input.config.mode ?? 'full',
      thinkingOption: input.config.thinkingOption ?? null,
      permissionMode: input.config.permissionMode ?? null,
      options: { ...(input.config.options ?? {}) },
    };
    void input.harnessId;
    this.process.onEvent((event) => this.handleEvent(event));
    this.process.onExit((info) => this.handleExit(info));
  }

  get processStderr(): string {
    return this.process.stderr;
  }

  async initialize(applyRequestedConfig: boolean): Promise<void> {
    const state = parseJsonRecord(await this.process.request({ type: 'get_state' }));
    const ompSessionId = parseJsonString(state?.sessionId);
    if (!ompSessionId) throw new Error('OMP did not return a session ID');
    const sessionFile = parseJsonString(state?.sessionFile);
    const metadata = sessionFile ? { cwd: this.cwd, sessionFile } : { cwd: this.cwd };
    this.persistence = { harnessId: this.persistence.harnessId, nativeSessionId: ompSessionId, metadata };
    const modelRecord = parseJsonRecord(state?.model);
    const currentModel = modelRecord ? `${parseJsonString(modelRecord.provider) ?? ''}/${parseJsonString(modelRecord.id) ?? ''}` : null;
    const currentThinking = parseJsonString(state?.thinkingLevel);
    this.config = { ...this.config, model: currentModel, thinkingOption: currentThinking };
    if (applyRequestedConfig) {
      const requestedModel = this.requestedModel;
      if (requestedModel && requestedModel !== currentModel) await this.setModel(requestedModel);
      const requestedThinking = this.requestedThinking;
      if (requestedThinking && requestedThinking !== currentThinking) await this.setThinking(requestedThinking);
    }
    const commandsRaw = await this.process.request({ type: 'get_available_commands' }).catch(() => null)
      ?? await this.process.request({ type: 'get_commands' }).catch(() => null);
    this.commands = parseOmpCommands(commandsRaw);
    await this.process.request({ type: 'set_event_filter', events: null, messageUpdates: 'delta' }).catch(() => null);
  }

  private requestedModel: string | null = null;
  private requestedThinking: string | null = null;

  setRequestedConfig(config: HarnessSessionConfig): void {
    this.requestedModel = config.model ?? null;
    this.requestedThinking = config.thinkingOption ?? null;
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
        console.warn('[harness/omp] event listener failed:', error instanceof Error ? error.message : String(error));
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
    return `${prefix}:${this.activeTurnId ?? this.persistence.nativeSessionId}:${this.itemSeq}`;
  }

  private async setModel(modelId: string): Promise<void> {
    const parsed = splitProviderModelId(modelId);
    if (!parsed) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Invalid OMP model ID: ${modelId}`);
    await this.process.request({ type: 'set_model', provider: parsed.provider, modelId: parsed.modelId });
    this.config = { ...this.config, model: modelId };
  }

  private async setThinking(level: string): Promise<void> {
    await this.process.request({ type: 'set_thinking_level', level });
    this.config = { ...this.config, thinkingOption: level };
  }

  async send(input: HarnessAdapterPromptInput): Promise<void> {
    if (this.activeTurnId) throw new HarnessError(409, 'SESSION_BUSY', 'An OMP turn is already running');
    const { text, images } = parsePromptContent(input.content);
    this.activeTurnId = input.turnId;
    this.currentAssistant = null;
    this.assistantMessageSeen = false;
    this.interrupting = false;
    this.interruptSettled = false;
    const payload: JsonObject = { type: 'prompt', message: text };
    if (images.length > 0) payload.images = images;
    try {
      const ack = parseJsonRecord(await this.process.request(payload));
      if (ack && parseJsonBoolean(ack.agentInvoked) === false) {
        const error = parseJsonString(ack.error) ?? 'OMP did not start an agent turn';
        const turnId = input.turnId;
        this.activeTurnId = null;
        this.emit({ type: 'turn.failed', turnId, error: { code: 'HARNESS_OPERATION_FAILED', message: error } });
      }
    } catch (error) {
      this.activeTurnId = null;
      const messageText = error instanceof Error ? error.message : String(error);
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', messageText, { diagnostic: this.process.stderr });
    }
  }

  async steer(input: HarnessAdapterSteerInput): Promise<HarnessSteerResult> {
    if (!this.activeTurnId || this.activeTurnId !== input.turnId) return { accepted: false, reason: 'No matching active turn' };
    const { text, images } = parsePromptContent(input.content);
    const payload: JsonObject = { type: 'steer', message: text };
    if (images.length > 0) payload.images = images;
    try {
      await this.process.request(payload);
      return { accepted: true };
    } catch (error) {
      return { accepted: false, reason: error instanceof Error ? error.message : String(error) };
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
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', error instanceof Error ? error.message : String(error), {
        diagnostic: this.process.stderr,
      });
    }
    if (!this.interruptSettled) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => {
          this.interruptWaiter = null;
          reject(new Error('OMP did not settle after abort'));
        }, 10_000);
        this.interruptWaiter = () => {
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
    if (changes.mode !== undefined && changes.mode !== this.config.mode) {
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'OMP mode changes require a new session');
    }
    if (changes.options !== undefined && Object.keys(changes.options).length > 0) {
      throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'OMP sessions do not accept live option changes');
    }
    if (changes.permissionMode !== undefined) this.config = { ...this.config, permissionMode: changes.permissionMode };
    if (changes.model !== undefined) {
      if (changes.model === null) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'OMP requires a model');
      await this.setModel(changes.model);
    }
    if (changes.thinkingOption !== undefined) {
      if (changes.thinkingOption === null) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'OMP requires a thinking option');
      await this.setThinking(changes.thinkingOption);
    }
    return { ...this.config, options: { ...this.config.options } };
  }

  async respondToRequest(requestId: string, response: HarnessRequestResponse): Promise<void> {
    const pending = this.pendingRequests.get(requestId);
    if (!pending) throw new HarnessError(404, 'REQUEST_NOT_FOUND', `Unknown request ${requestId}`);
    this.pendingRequests.delete(requestId);
    if (pending.method === 'confirm') {
      const answer = response.answers?.[0] ?? response.behavior;
      const confirmed = answer === 'yes' || answer === 'allow' || answer === 'true' || response.behavior === 'allow';
      this.process.send({ type: 'extension_ui_response', id: pending.nativeId, confirmed });
      return;
    }
    if (pending.method === 'select' && pending.approveValue) {
      const allow = response.behavior === 'allow' || response.behavior === 'accept' || response.behavior === 'yes';
      this.process.send({ type: 'extension_ui_response', id: pending.nativeId, value: allow ? pending.approveValue : 'Deny' });
      return;
    }
    const value = response.answers?.[0] ?? response.message ?? '';
    this.process.send({ type: 'extension_ui_response', id: pending.nativeId, value });
  }

  private handleEvent(event: PiRpcEvent): void {
    if (this.closing) return;
    if (
      !this.activeTurnId
      && (event.type === 'message_start'
        || event.type === 'message_update'
        || event.type === 'message_end'
        || event.type === 'tool_execution_start'
        || event.type === 'tool_execution_update'
        || event.type === 'tool_execution_end'
        || event.type === 'compaction_start'
        || event.type === 'compaction_end')
    ) {
      return;
    }
    switch (event.type) {
      case 'message_start': {
        const message = parseJsonRecord(event.message);
        if (parseJsonString(message?.role) === 'assistant') {
          this.assistantMessageSeen = true;
          this.currentAssistant = { itemId: this.nextItemId('assistant'), text: '', reasoningItemId: null, reasoningText: '' };
        }
        return;
      }
      case 'message_update': {
        const delta = parseJsonRecord(event.assistantMessageEvent);
        if (!delta || !this.currentAssistant) return;
        const type = parseJsonString(delta.type);
        if (type === 'text_delta') {
          this.assistantMessageSeen = true;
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
        if (parseJsonString(message?.role) !== 'assistant') return;
        this.assistantMessageSeen = true;
        if (!this.currentAssistant) {
          this.currentAssistant = { itemId: this.nextItemId('assistant'), text: '', reasoningItemId: null, reasoningText: '' };
        }
        const content = Array.isArray(message?.content) ? message.content : [];
        const texts: string[] = [];
        const thinkings: string[] = [];
        for (const rawBlock of content) {
          const block = parseJsonRecord(rawBlock);
          if (!block) continue;
          const blockType = parseJsonString(block.type);
          if (blockType === 'text') {
            const text = parseJsonString(block.text);
            if (text) texts.push(text);
          } else if (blockType === 'thinking') {
            const thinking = parseJsonString(block.thinking);
            if (thinking) thinkings.push(thinking);
          }
        }
        if (texts.length > 0) this.currentAssistant.text = texts.join('');
        if (thinkings.length > 0) {
          this.currentAssistant.reasoningText = thinkings.join('');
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
      case 'compaction_start':
        this.emitTimeline({ id: this.nextItemId('compaction'), type: 'compaction', status: 'running' });
        return;
      case 'compaction_end': {
        const summary = parseJsonString(event.errorMessage) ?? 'Context compacted';
        const failed = parseJsonString(event.errorMessage) !== null;
        this.emitTimeline({ id: this.nextItemId('compaction'), type: 'compaction', status: failed ? 'failed' : 'completed', summary });
        return;
      }
      case 'agent_end': {
        if (parseJsonBoolean(event.isTerminal) === false) return;
        if (this.interrupting) {
          this.interruptSettled = true;
          this.interruptWaiter?.();
          this.interruptWaiter = null;
          this.activeTurnId = null;
          this.currentAssistant = null;
          return;
        }
        if (!this.assistantMessageSeen && !this.currentAssistant) return;
        if (!this.activeTurnId) return;
        const turnId = this.activeTurnId;
        this.activeTurnId = null;
        this.currentAssistant = null;
        this.emit({ type: 'turn.completed', turnId });
        return;
      }
      case 'auto_retry_start':
        this.emit({ type: 'notice', message: parseJsonString(event.errorMessage) ?? 'OMP is retrying', tone: 'warning' });
        return;
      case 'extension_ui_request':
        this.handleExtensionUiRequest(event);
        return;
      case 'prompt_result': {
        if (parseJsonBoolean(event.agentInvoked) === false && this.activeTurnId) {
          const turnId = this.activeTurnId;
          this.activeTurnId = null;
          const message = parseJsonString(parseJsonRecord(event.error)?.message) ?? parseJsonString(event.error) ?? 'OMP did not start an agent turn';
          this.emit({ type: 'turn.failed', turnId, error: { code: 'HARNESS_OPERATION_FAILED', message } });
        }
        return;
      }
      case 'available_commands_update': {
        const commands = parseOmpCommands(event);
        if (commands.length > 0) {
          this.commands = commands;
          this.emit({ type: 'commands.changed', commands });
        }
        return;
      }
      case 'notice': {
        const message = parseJsonString(event.message);
        const level = parseJsonString(event.level);
        if (message) this.emit({ type: 'notice', message, tone: level === 'error' || level === 'warning' ? level : 'info' });
        return;
      }
      default:
        return;
    }
  }

  private handleToolEvent(event: PiRpcEvent): void {
    const callId = parseJsonString(event.toolCallId);
    if (!callId) return;
    const itemId = `tool:${callId}`;
    if (event.type === 'tool_execution_start') {
      this.emitTimeline({ id: itemId, type: 'tool_call', callId, name: parseJsonString(event.toolName) ?? 'tool', status: 'running', input: parseJsonValue(event.args) ?? {} });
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
    const item: HarnessTimelineItem = {
      id: itemId,
      type: 'tool_call',
      callId,
      name: parseJsonString(event.toolName) ?? 'tool',
      status: isError ? 'failed' : 'completed',
    };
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
    const title = parseJsonString(event.title) ?? 'OMP input';
    const options = parseJsonArray(event.options)?.map((entry) => parseJsonString(entry)).filter((entry): entry is string => entry !== null) ?? [];
    const isApproval = method === 'select' && title.startsWith('Allow tool: ') && options.includes('Deny');
    if (isApproval) {
      const approveValue = options.includes('Approve Once') ? 'Approve Once' : options.includes('Approve') ? 'Approve' : options.find((option) => option !== 'Deny') ?? 'Approve';
      const firstLine = title.split('\n')[0]?.trim() ?? title;
      const body = title.split('\n').slice(1).join('\n').trim();
      const toolName = firstLine.slice('Allow tool: '.length).trim() || 'tool';
      const requestId = `permission:${nativeId}`;
      this.pendingRequests.set(requestId, { nativeId, method, options, approveValue });
      const toolInput: Record<string, JsonValue> = {};
      if (body) toolInput.description = body;
      const unifiedRequest: HarnessRequest = {
        id: requestId,
        kind: 'permission',
        createdAt: nowIso(this.now),
        title: firstLine,
        tool: { name: toolName, input: toolInput },
      };
      if (body) unifiedRequest.message = body;
      if (this.activeTurnId) unifiedRequest.turnId = this.activeTurnId;
      this.emit({ type: 'request.created', request: unifiedRequest });
      return;
    }
    const requestId = `question:${nativeId}`;
    const choices: HarnessRequestChoice[] = [];
    if (method === 'select' && options.length > 0) {
      for (const option of options) choices.push({ id: option, label: option });
    } else if (method === 'confirm') {
      choices.push({ id: 'yes', label: 'Yes' }, { id: 'no', label: 'No' });
    }
    this.pendingRequests.set(requestId, { nativeId, method, options, approveValue: '' });
    const unifiedRequest: HarnessRequest = {
      id: requestId,
      kind: 'question',
      createdAt: nowIso(this.now),
      title: method === 'confirm' ? title : 'OMP input',
    };
    if (this.activeTurnId) unifiedRequest.turnId = this.activeTurnId;
    const message = parseJsonString(event.message) ?? (method !== 'confirm' ? title : null);
    if (message) unifiedRequest.message = message;
    if (method === 'editor') {
      const prefill = parseJsonString(event.prefill);
      if (prefill) unifiedRequest.message = prefill;
    }
    if (choices.length > 0) unifiedRequest.choices = choices;
    this.emit({ type: 'request.created', request: unifiedRequest });
  }

  handleExit(info: PiRpcExitInfo): void {
    if (this.closing) return;
    if (this.interrupting) {
      this.interruptSettled = true;
      this.interruptWaiter?.();
      this.interruptWaiter = null;
    }
    const error = errorEventPayload(
      new Error(info.error ?? `OMP process exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`),
      this.process.stderr,
    );
    if (this.activeTurnId) {
      const turnId = this.activeTurnId;
      this.activeTurnId = null;
      this.emit({ type: 'turn.failed', turnId, error });
    }
    this.emit({ type: 'process.exit', error });
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    this.pendingRequests.clear();
    if (this.interruptWaiter) {
      this.interruptSettled = true;
      this.interruptWaiter();
      this.interruptWaiter = null;
    }
    await this.process.close();
  }
}

export class OmpHarnessAdapter implements HarnessAdapter {
  readonly kind = 'omp';
  readonly capabilities = OMP_CAPABILITIES;
  readonly docsUrl: string;
  private readonly harnessId: string;
  private readonly binary: string;
  private readonly baseArgs: string[];
  private readonly env: Record<string, string> | undefined;
  private readonly options: Record<string, JsonValue>;
  private readonly now: () => number;
  private readonly spawnProcess: OmpHarnessAdapterOptions['spawnProcess'];

  constructor(options: OmpHarnessAdapterOptions = {}) {
    this.harnessId = options.id ?? 'omp';
    const provider = BUILTIN_PROVIDER_BY_ID.get(this.harnessId);
    this.docsUrl = options.docsUrl ?? provider?.docsUrl ?? 'https://github.com/can1357/oh-my-pi';
    const spec = resolveCommandSpec(options.command, provider?.command ?? ['omp']);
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

  private buildProcess(input: { cwd: string; extraArgs: string[]; timeoutMs?: number }): PiRpcProcess {
    const processOptions: PiRpcProcessOptions = {
      binary: this.binary,
      args: [...this.baseArgs, ...input.extraArgs],
      cwd: input.cwd,
      env: this.env,
      requestTimeoutMs: input.timeoutMs ?? this.timeoutMs,
    };
    if (this.spawnProcess) processOptions.spawnProcess = this.spawnProcess;
    return new PiRpcProcess(processOptions);
  }

  async fetchCatalog(input: HarnessCatalogRequest): Promise<HarnessCatalog> {
    const cwd = input.directory ?? os.homedir();
    const timeoutMs = input.timeoutMs ?? DEFAULT_CATALOG_TIMEOUT_MS;
    const process = this.buildProcess({
      cwd,
      extraArgs: ['--mode', 'rpc', '--approval-mode', 'yolo', '--no-skills', '--no-session', '--no-title'],
      timeoutMs,
    });
    try {
      const state = parseJsonRecord(await process.request({ type: 'get_state' }, timeoutMs));
      const modelsRaw = await process.request({ type: 'get_available_models' }, timeoutMs).catch(() => null);
      const rawModels = parseJsonRecord(modelsRaw)?.models;
      const models: HarnessModel[] = [];
      const seen = new Set<string>();
      if (Array.isArray(rawModels)) {
        for (const raw of rawModels) {
          const model = parseOmpModel(raw);
          if (!model || seen.has(model.id)) continue;
          seen.add(model.id);
          models.push(model);
        }
      }
      const modelRecord = parseJsonRecord(state?.model);
      const currentModel = modelRecord ? `${parseJsonString(modelRecord.provider) ?? ''}/${parseJsonString(modelRecord.id) ?? ''}` : null;
      if (currentModel && !seen.has(currentModel) && state?.model !== undefined) {
        const parsed = parseOmpModel(state.model);
        if (parsed) models.push(parsed);
      }
      if (currentModel) {
        for (const model of models) model.isDefault = model.id === currentModel;
      }
      const levels = new Set<string>();
      for (const model of models) for (const option of model.thinkingOptions ?? []) levels.add(option.id);
      const levelList = levels.size > 0 ? [...levels] : DEFAULT_THINKING_LEVELS;
      const thinkingOptions = mapThinkingOptions(levelList);
      const currentThinking = parseJsonString(state?.thinkingLevel) ?? thinkingOptions[0]?.id ?? null;
      if (currentThinking && !thinkingOptions.some((option) => option.id === currentThinking)) {
        thinkingOptions.push({ id: currentThinking, label: currentThinking });
      }
      if (currentThinking) {
        for (const option of thinkingOptions) option.isDefault = option.id === currentThinking;
      }
      return {
        models,
        modes: OMP_MODES.map((mode) => ({ ...mode })),
        thinkingOptions,
        controls: [],
        defaultModelId: currentModel ?? models[0]?.id ?? null,
        defaultModeId: 'full',
        defaultThinkingOptionId: currentThinking,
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
    const args = [...this.baseArgs, '--mode', 'rpc', ...approvalArgsForMode(config.mode)];
    if (persistence) {
      const sessionFile = parseJsonString(persistence.metadata?.sessionFile);
      if (sessionFile) args.push('--session', sessionFile);
      else args.push('--session', persistence.nativeSessionId);
    }
    return args;
  }

  private async startRuntime(input: {
    config: HarnessSessionConfig;
    persistence?: HarnessPersistenceHandle;
    applyRequestedConfig: boolean;
  }): Promise<OmpRuntimeSession> {
    const cwd = path.resolve(input.config.directory);
    const args = this.buildSessionArgs(input.config, input.persistence);
    const process = this.buildProcess({ cwd, extraArgs: args });
    const persistence: HarnessPersistenceHandle = input.persistence ?? {
      harnessId: this.harnessId,
      nativeSessionId: input.config.directory,
      metadata: { cwd },
    };
    const runtime = new OmpRuntimeSession({
      process,
      harnessId: this.harnessId,
      cwd,
      config: input.config,
      persistence,
      now: this.now,
    });
    runtime.setRequestedConfig(input.config);
    try {
      await runtime.initialize(input.applyRequestedConfig);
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
    return await this.startRuntime({ config: input.config, applyRequestedConfig: true });
  }

  async resumeSession(input: HarnessResumeSessionInput): Promise<HarnessRuntimeSession> {
    return await this.startRuntime({
      config: input.config,
      persistence: input.persistence,
      applyRequestedConfig: true,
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

export function createOmpHarnessAdapter(options: OmpHarnessAdapterOptions = {}): OmpHarnessAdapter {
  return new OmpHarnessAdapter(options);
}
