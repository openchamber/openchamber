import fs from 'node:fs/promises';
import path from 'node:path';
import {
  EMPTY_HARNESS_CAPABILITIES,
  HarnessError,
  type HarnessAdapterEvent,
  type HarnessAdapterPromptInput,
  type HarnessCommand,
  type HarnessPersistenceHandle,
  type HarnessRequestResponse,
  type HarnessRuntimeConfigChanges,
  type HarnessRuntimeConfigState,
  type HarnessRuntimeSession,
  type HarnessSessionConfig,
  type HarnessTimelineItem,
} from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import { parseJsonNumber, parseJsonRecord, parseJsonString } from '../../../shared/external-json.js';
import { HarnessJsonRpcError, type HarnessJsonRpcProcess, type HarnessJsonRpcExitInfo } from '../shared/json-rpc.js';
import { errorEventPayload, parsePromptContent, toPlainRecord } from '../shared/common.js';
import {
  applyConfigOptionsToState,
  contentText,
  findModeConfigOption,
  findModelConfigOption,
  findThinkingConfigOption,
  parseCommandsUpdate,
  parseConfigOptions,
  parseToolCallContent,
  parseToolCallStatus,
  parseUsage,
  type AcpConfigOption,
  type AcpSessionState,
} from './protocol.js';

const nowIso = (now: () => number): string => new Date(now()).toISOString();

const toolNameFromCall = (record: JsonObject): string => (
  parseJsonString(record.title)
  ?? parseJsonString(record.kind)
  ?? 'tool'
);

const normalizeInterruptStopReason = (stopReason: string | null): boolean => stopReason === 'cancelled' || stopReason === 'canceled';

export const ACP_CAPABILITIES = {
  ...EMPTY_HARNESS_CAPABILITIES,
  supportsStreaming: true,
  supportsSessionPersistence: true,
  supportsSessionListing: false,
  supportsDynamicModes: true,
  supportsMcpServers: true,
  supportsNativeTools: true,
  supportsAppendSystemPrompt: true,
  supportsReasoningStream: true,
  supportsToolInvocations: true,
  supportsPermissions: true,
  supportsQuestions: false,
  supportsSteering: false,
  supportsCommands: true,
  supportsSkills: true,
  supportsImages: true,
  supportsRewindConversation: false,
  supportsRewindFiles: false,
  supportsRewindBoth: false,
  supportsBackgroundWork: false,
};

export class AcpRuntimeSession implements HarnessRuntimeSession {
  readonly capabilities = ACP_CAPABILITIES;
  config: HarnessRuntimeConfigState;
  commands: HarnessCommand[] = [];
  persistence: HarnessPersistenceHandle;
  private readonly listeners = new Set<(event: HarnessAdapterEvent) => void>();
  private readonly process: HarnessJsonRpcProcess;
  private readonly now: () => number;
  private readonly pendingPermissions = new Map<string, {
    resolve: (response: JsonValue) => void;
    options: Array<{ optionId: string; kind: string }>;
  }>();
  private state: AcpSessionState;
  private activeTurnId: string | null = null;
  private assistantText = '';
  private reasoningText = '';
  private lastUsage: JsonObject | null = null;
  private switching = false;
  private interrupting = false;
  private closing = false;
  private promptDone: Promise<void> | null = null;
  private promptDoneResolve: (() => void) | null = null;
  private readonly toolCalls = new Map<string, { name: string; input: JsonValue | undefined; title?: string | undefined }>();
  private permissionSeq = 0;

  constructor(input: {
    process: HarnessJsonRpcProcess;
    state: AcpSessionState;
    persistence: HarnessPersistenceHandle;
    config: HarnessSessionConfig;
    now: () => number;
  }) {
    this.process = input.process;
    this.state = input.state;
    this.persistence = input.persistence;
    this.now = input.now;
    this.config = {
      model: input.state.currentModelId,
      mode: input.state.currentModeId,
      thinkingOption: input.state.currentThinkingOptionId,
      permissionMode: input.config.permissionMode ?? null,
      options: { ...(input.config.options ?? {}) },
    };
    this.process.onNotification((method, params) => this.handleNotification(method, params));
    this.process.onRequest((method, params) => this.handleRequest(method, params));
    this.process.onExit((info) => this.handleExit(info));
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
        console.warn('[harness/acp] event listener failed:', error instanceof Error ? error.message : String(error));
      }
    }
  }

  publishNotice(message: string, tone: 'info' | 'warning' | 'error' = 'warning'): void {
    this.emit({ type: 'notice', message, tone });
  }

  private emitTimeline(item: HarnessTimelineItem, turnId = this.activeTurnId ?? undefined): void {
    const timestamp = nowIso(this.now);
    const stamped: HarnessTimelineItem = item.timestamp ? item : { ...item, timestamp };
    this.emit({ type: 'timeline.item', turnId, timestamp, item: stamped });
  }

  private publishConfig(): void {
    this.emit({
      type: 'config.changed',
      config: { ...this.config, options: { ...this.config.options } },
    });
  }

  private updateStateFromConfigOptions(configOptions: AcpConfigOption[]): void {
    this.state = applyConfigOptionsToState(this.state, configOptions);
    this.config = {
      ...this.config,
      model: this.state.currentModelId,
      mode: this.state.currentModeId,
      thinkingOption: this.state.currentThinkingOptionId,
    };
  }

  private handleNotification(method: string, params: JsonValue | null): void {
    if (this.closing || method !== 'session/update') return;
    const record = parseJsonRecord(params);
    const update = parseJsonRecord(record?.update);
    if (!update) return;
    const kind = parseJsonString(update.sessionUpdate);
    if (
      !this.activeTurnId && kind !== null
      && (kind === 'agent_message_chunk'
        || kind === 'agent_thought_chunk'
        || kind === 'tool_call'
        || kind === 'tool_call_update'
        || kind === 'plan')
    ) {
      return;
    }
    switch (kind) {
      case 'agent_message_chunk': {
        const text = contentText(update.content);
        if (!text) return;
        this.assistantText += text;
        this.emitTimeline({ id: `assistant:${this.activeTurnId ?? 'turn'}`, type: 'assistant_message', text: this.assistantText });
        return;
      }
      case 'agent_thought_chunk': {
        const text = contentText(update.content);
        if (!text) return;
        this.reasoningText += text;
        this.emitTimeline({ id: `reasoning:${this.activeTurnId ?? 'turn'}`, type: 'reasoning', text: this.reasoningText });
        return;
      }
      case 'tool_call': {
        this.handleToolCall(update);
        return;
      }
      case 'tool_call_update': {
        this.handleToolCall(update);
        return;
      }
      case 'available_commands_update': {
        this.commands = parseCommandsUpdate(update);
        this.emit({ type: 'commands.changed', commands: this.commands });
        return;
      }
      case 'current_mode_update': {
        const modeId = parseJsonString(update.currentModeId);
        if (!modeId) return;
        this.state = { ...this.state, currentModeId: modeId };
        this.config = { ...this.config, mode: modeId };
        this.publishConfig();
        return;
      }
      case 'config_option_update': {
        const options = parseConfigOptions(update.configOptions);
        if (options.length > 0) {
          this.updateStateFromConfigOptions(options);
          this.publishConfig();
        }
        return;
      }
      case 'usage_update': {
        const usage = parseUsage(update);
        if (usage) this.lastUsage = usage;
        return;
      }
      default:
        return;
    }
  }

  private handleToolCall(update: JsonObject): void {
    const callId = parseJsonString(update.toolCallId);
    if (!callId) return;
    const previous = this.toolCalls.get(callId);
    const title = parseJsonString(update.title) ?? previous?.title;
    const name = title ?? previous?.name ?? parseJsonString(update.kind) ?? 'tool';
    const input = update.rawInput !== undefined ? update.rawInput : previous?.input;
    this.toolCalls.set(callId, { name, input, title });
    const status = parseToolCallStatus(update.status);
    const outputText = parseToolCallContent(update.content);
    const rawOutput = update.rawOutput;
    const output: JsonValue | undefined = rawOutput !== undefined && rawOutput !== null ? rawOutput : (outputText ? outputText : undefined);
    const item: HarnessTimelineItem = {
      id: `tool:${callId}`,
      type: 'tool_call',
      callId,
      name,
      status,
    };
    if (input !== undefined && input !== null) item.input = input;
    if (output !== undefined) item.output = output;
    if (status === 'failed' && outputText) item.error = outputText;
    this.emitTimeline(item);
  }

  private async handleRequest(method: string, params: JsonValue | null): Promise<JsonValue | null> {
    const record = parseJsonRecord(params);
    if (method === 'session/request_permission') {
      return await this.handlePermissionRequest(record ?? {});
    }
    if (method === 'fs/read_text_file') {
      const filePath = parseJsonString(record?.path);
      if (!filePath) throw new HarnessJsonRpcError('Missing path', -32602);
      const content = await fs.readFile(filePath, 'utf8');
      const line = parseJsonNumber(record?.line);
      const limit = parseJsonNumber(record?.limit);
      if (line !== null || limit !== null) {
        const lines = content.split('\n');
        const start = Math.max(0, (line ?? 1) - 1);
        const end = limit !== null ? start + limit : undefined;
        return { content: lines.slice(start, end).join('\n') };
      }
      return { content };
    }
    if (method === 'fs/write_text_file') {
      const filePath = parseJsonString(record?.path);
      const content = parseJsonString(record?.content) ?? '';
      if (!filePath) throw new HarnessJsonRpcError('Missing path', -32602);
      await fs.mkdir(path.dirname(filePath), { recursive: true }).catch(() => {});
      await fs.writeFile(filePath, content, 'utf8');
      return {};
    }
    throw new HarnessJsonRpcError(`Unsupported client method: ${method}`, -32601);
  }

  private async handlePermissionRequest(params: JsonObject): Promise<JsonValue> {
    this.permissionSeq += 1;
    const toolCall = parseJsonRecord(params.toolCall) ?? {};
    const nativeId = parseJsonString(toolCall.toolCallId) ?? String(this.permissionSeq);
    const requestId = `permission:${nativeId}:${this.permissionSeq}`;
    const options: Array<{ optionId: string; kind: string }> = [];
    if (Array.isArray(params.options)) {
      for (const raw of params.options) {
        const option = parseJsonRecord(raw);
        if (!option) continue;
        const optionId = parseJsonString(option.optionId);
        if (!optionId) continue;
        options.push({ optionId, kind: parseJsonString(option.kind) ?? '' });
      }
    }
    const name = toolNameFromCall(toolCall);
    const rawInput = toPlainRecord(toolCall.rawInput);
    const request: HarnessAdapterEvent = {
      type: 'request.created',
      request: {
        id: requestId,
        kind: 'permission',
        createdAt: nowIso(this.now),
        title: `Allow ${name}?`,
        tool: {
          name,
          input: Object.keys(rawInput).length > 0 ? rawInput : { title: name },
        },
      },
    };
    if (request.type === 'request.created' && this.activeTurnId) request.request.turnId = this.activeTurnId;
    if (request.type === 'request.created') {
      const title = parseJsonString(toolCall.title);
      if (title) request.request.message = title;
    }
    const outcome = await new Promise<JsonValue>((resolve) => {
      this.pendingPermissions.set(requestId, {
        resolve,
        options,
      });
      this.emit(request);
      if (this.closing) {
        this.pendingPermissions.delete(requestId);
        resolve({ outcome: { outcome: 'cancelled' } });
      }
    });
    return outcome;
  }

  async respondToRequest(requestId: string, response: HarnessRequestResponse): Promise<void> {
    const pending = this.pendingPermissions.get(requestId);
    if (!pending) throw new HarnessError(404, 'REQUEST_NOT_FOUND', `Unknown request ${requestId}`);
    this.pendingPermissions.delete(requestId);
    const requested = response.answers?.[0];
    let selected = requested ? pending.options.find((option) => option.optionId === requested) : undefined;
    if (!selected) {
      const allow = response.behavior === 'allow' || response.behavior === 'accept' || response.behavior === 'yes';
      const preferredKinds = allow ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always', 'deny'];
      for (const kind of preferredKinds) {
        selected = pending.options.find((option) => option.kind === kind);
        if (selected) break;
      }
    }
    if (!selected) {
      pending.resolve({ outcome: { outcome: 'cancelled' } });
      return;
    }
    pending.resolve({ outcome: { outcome: 'selected', optionId: selected.optionId } });
  }

  async send(input: HarnessAdapterPromptInput): Promise<void> {
    if (this.activeTurnId) throw new HarnessError(409, 'SESSION_BUSY', 'An ACP turn is already running');
    const { text, images } = parsePromptContent(input.content);
    const prompt: JsonObject[] = [];
    if (text.length > 0) prompt.push({ type: 'text', text });
    for (const image of images) prompt.push({ type: 'image', data: image.data, mimeType: image.mimeType });
    const turnId = input.turnId;
    this.activeTurnId = turnId;
    this.assistantText = '';
    this.reasoningText = '';
    this.lastUsage = null;
    this.interrupting = false;
    this.promptDone = new Promise<void>((resolve) => {
      this.promptDoneResolve = resolve;
    });
    const params: JsonObject = { sessionId: this.state.sessionId, prompt };
    void this.process.request('session/prompt', params)
      .then((result) => this.handlePromptResult(turnId, result))
      .catch((cause) => this.handlePromptFailure(turnId, cause));
  }

  private settlePrompt(): void {
    const resolve = this.promptDoneResolve;
    this.promptDoneResolve = null;
    resolve?.();
  }

  private handlePromptResult(turnId: string, result: JsonValue | null): void {
    if (this.closing) return;
    if (this.activeTurnId !== turnId) {
      this.settlePrompt();
      return;
    }
    const record = parseJsonRecord(result);
    const stopReason = parseJsonString(record?.stopReason);
    const wasInterrupting = this.interrupting;
    this.activeTurnId = null;
    this.interrupting = false;
    this.promptDone = null;
    if (normalizeInterruptStopReason(stopReason) || wasInterrupting) {
      this.emit({ type: 'turn.canceled', turnId, reason: 'interrupted' });
    } else if (stopReason === 'refusal') {
      this.emit({ type: 'turn.failed', turnId, error: { code: 'HARNESS_OPERATION_FAILED', message: 'Agent refused the request' } });
    } else {
      const event: HarnessAdapterEvent = { type: 'turn.completed', turnId };
      if (this.lastUsage) event.usage = this.lastUsage;
      this.emit(event);
    }
    this.settlePrompt();
  }

  private handlePromptFailure(turnId: string, cause: unknown): void {
    if (this.activeTurnId === turnId) {
      this.activeTurnId = null;
      const wasInterrupting = this.interrupting;
      this.interrupting = false;
      this.promptDone = null;
      if (wasInterrupting) {
        this.emit({ type: 'turn.canceled', turnId, reason: 'interrupted' });
      } else {
        const error = cause instanceof Error ? cause : new Error(String(cause));
        this.emit({ type: 'turn.failed', turnId, error: errorEventPayload(error, this.process.stderr) });
      }
    }
    this.settlePrompt();
  }

  async interrupt(): Promise<void> {
    if (!this.activeTurnId) return;
    this.interrupting = true;
    this.process.notify('session/cancel', { sessionId: this.state.sessionId });
    const done = this.promptDone;
    if (done) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('ACP did not settle after cancel')), 10_000);
        void done.then(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    this.activeTurnId = null;
    this.interrupting = false;
  }

  private async setModel(model: string): Promise<void> {
    const option = findModelConfigOption(this.state.configOptions);
    if (option) {
      await this.setConfigOption(option, model);
      return;
    }
    await this.process.request('session/set_model', { sessionId: this.state.sessionId, modelId: model });
    this.state = { ...this.state, currentModelId: model };
    this.config = { ...this.config, model };
  }

  private async setConfigOption(option: AcpConfigOption, value: string): Promise<void> {
    const result = await this.process.request('session/set_config_option', {
      sessionId: this.state.sessionId,
      configId: option.id,
      value,
    });
    const record = parseJsonRecord(result);
    const configOptions = record ? parseConfigOptions(record.configOptions) : [];
    if (configOptions.length > 0) {
      this.updateStateFromConfigOptions(configOptions);
    } else {
      this.state = applyConfigOptionsToState(this.state, this.state.configOptions.map((candidate) => (
        candidate.id === option.id ? { ...candidate, currentValue: value } : candidate
      )));
      this.config = {
        ...this.config,
        model: this.state.currentModelId,
        mode: this.state.currentModeId,
        thinkingOption: this.state.currentThinkingOptionId,
      };
    }
  }

  private async setMode(modeId: string): Promise<void> {
    const modeOption = findModeConfigOption(this.state.configOptions);
    if (this.state.modesNative || !modeOption) {
      await this.process.request('session/set_mode', { sessionId: this.state.sessionId, modeId });
      this.state = { ...this.state, currentModeId: modeId };
      this.config = { ...this.config, mode: modeId };
      return;
    }
    await this.setConfigOption(modeOption, modeId);
  }

  private async setThinking(level: string): Promise<void> {
    const option = findThinkingConfigOption(this.state.configOptions);
    if (!option) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This ACP agent does not expose thinking level switching');
    await this.setConfigOption(option, level);
  }

  async configure(changes: HarnessRuntimeConfigChanges): Promise<HarnessRuntimeConfigState> {
    if (this.switching) throw new HarnessError(409, 'SESSION_BUSY', 'ACP session is reconfiguring');
    if (changes.options !== undefined && Object.keys(changes.options).length > 0) {
      throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'ACP sessions do not accept live option changes');
    }
    this.switching = true;
    try {
      if (changes.model !== undefined) {
        if (changes.model === null || changes.model === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'This harness requires a model');
        if (changes.model !== this.config.model) await this.setModel(changes.model);
      }
      if (changes.mode !== undefined) {
        if (changes.mode === null || changes.mode === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'This harness requires a mode');
        if (changes.mode !== this.config.mode) await this.setMode(changes.mode);
      }
      if (changes.thinkingOption !== undefined) {
        if (changes.thinkingOption === null || changes.thinkingOption === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'This harness requires a thinking option');
        if (changes.thinkingOption !== this.config.thinkingOption) await this.setThinking(changes.thinkingOption);
      }
      if (changes.permissionMode !== undefined) this.config = { ...this.config, permissionMode: changes.permissionMode };
      return { ...this.config, options: { ...this.config.options } };
    } finally {
      this.switching = false;
    }
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    for (const pending of this.pendingPermissions.values()) {
      pending.resolve({ outcome: { outcome: 'cancelled' } });
    }
    this.pendingPermissions.clear();
    this.settlePrompt();
    await this.process.close().catch(() => {});
  }

  private handleExit(info: HarnessJsonRpcExitInfo): void {
    if (this.closing) return;
    const error = errorEventPayload(
      new Error(info.error ?? `ACP process exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`),
      this.process.stderr,
    );
    if (this.activeTurnId) {
      const turnId = this.activeTurnId;
      this.activeTurnId = null;
      this.emit({ type: 'turn.failed', turnId, error });
    }
    this.settlePrompt();
    this.emit({ type: 'process.exit', error });
  }
}
