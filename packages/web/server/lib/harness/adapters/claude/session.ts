import {
  HarnessError,
  type HarnessAdapterEvent,
  type HarnessAdapterPromptInput,
  type HarnessCommand,
  type HarnessPersistenceHandle,
  type HarnessRequest,
  type HarnessRequestChoice,
  type HarnessRequestResponse,
  type HarnessRuntimeConfigChanges,
  type HarnessRuntimeConfigState,
  type HarnessRuntimeSession,
  type HarnessSessionConfig,
  type HarnessTimelineItem,
} from '../../contracts.js';
import type { JsonObject, JsonValue } from '../../../shared/json-values.js';
import {
  parseJsonBoolean,
  parseJsonNumber,
  parseJsonRecord,
  parseJsonString,
  parseJsonValue,
} from '../../../shared/external-json.js';
import { errorEventPayload, toPlainRecord } from '../shared/common.js';
import type { ClaudeProcess, ClaudeProcessExitInfo } from './process.js';
import {
  CLAUDE_CAPABILITIES,
  EFFORT_LEVELS,
  modelContentBlocks,
  nowIso,
  parseClaudeCommands,
  toCliMode,
  toolResultText,
  type StreamingBlock,
} from './catalog.js';

export class ClaudeRuntimeSession implements HarnessRuntimeSession {
  readonly capabilities = CLAUDE_CAPABILITIES;
  config: HarnessRuntimeConfigState;
  commands: HarnessCommand[] = [];
  persistence: HarnessPersistenceHandle;
  private readonly listeners = new Set<(event: HarnessAdapterEvent) => void>();
  private readonly process: ClaudeProcess;
  private readonly now: () => number;
  private readonly cwd: string;
  private readonly pendingPermissions = new Map<string, {
    nativeRequestId: string;
    resolve: (response: JsonValue) => void;
    question: boolean;
    input: Record<string, JsonValue>;
  }>();
  private activeTurnId: string | null = null;
  private interrupting = false;
  private interruptDone: Promise<void> | null = null;
  private interruptDoneResolve: (() => void) | null = null;
  private assistantMessageId: string | null = null;
  private streamBlocks = new Map<number, StreamingBlock>();
  private currentAssistantText = '';
  private emittedAssistantText = false;
  private readonly toolCalls = new Map<string, { name: string; input: JsonValue | undefined; itemId: string }>();
  private permissionSeq = 0;
  private closing = false;

  constructor(input: {
    process: ClaudeProcess;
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
      mode: input.config.mode ?? null,
      thinkingOption: input.config.thinkingOption ?? null,
      permissionMode: input.config.permissionMode ?? null,
      options: { ...(input.config.options ?? {}) },
    };
  }

  setCommandsFromInitialize(response: JsonValue | null): void {
    this.commands = parseClaudeCommands(response);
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
        console.warn('[harness/claude] event listener failed:', error instanceof Error ? error.message : String(error));
      }
    }
  }

  private emitTimeline(item: HarnessTimelineItem, turnId = this.activeTurnId ?? undefined): void {
    const timestamp = nowIso(this.now);
    const stamped: HarnessTimelineItem = item.timestamp ? item : { ...item, timestamp };
    this.emit({ type: 'timeline.item', turnId, timestamp, item: stamped });
  }

  private settleInterrupt(): void {
    const resolve = this.interruptDoneResolve;
    this.interruptDoneResolve = null;
    resolve?.();
  }

  handleMessage(message: JsonObject): void {
    if (this.closing) return;
    const type = parseJsonString(message.type);
    switch (type) {
      case 'system':
        this.handleSystem(message);
        return;
      case 'stream_event':
        this.handleStreamEvent(parseJsonRecord(message.event));
        return;
      case 'assistant':
        this.handleAssistant(message);
        return;
      case 'user':
        this.handleUser(message);
        return;
      case 'result':
        this.handleResult(message);
        return;
      default:
        return;
    }
  }

  private handleSystem(message: JsonObject): void {
    const subtype = parseJsonString(message.subtype);
    if (subtype === 'init') {
      const sessionId = parseJsonString(message.session_id);
      if (sessionId && sessionId !== this.persistence.nativeSessionId) {
        this.persistence = {
          harnessId: this.persistence.harnessId,
          nativeSessionId: sessionId,
          metadata: { ...(this.persistence.metadata ?? {}), cwd: this.cwd },
        };
      }
      if (this.commands.length === 0 && Array.isArray(message.slash_commands)) {
        const commands: HarnessCommand[] = [];
        for (const raw of message.slash_commands) {
          const name = parseJsonString(raw);
          if (name) commands.push({ name, kind: 'command' });
        }
        this.commands = commands;
        this.emit({ type: 'commands.changed', commands });
      }
      return;
    }
    if (subtype === 'compact_boundary') {
      this.emitTimeline({ id: `compaction:${this.activeTurnId ?? 'turn'}`, type: 'compaction', status: 'completed', summary: 'Context compacted' });
      return;
    }
    if (subtype === 'api_retry') {
      this.emit({ type: 'notice', message: 'Claude is retrying the API request', tone: 'warning' });
    }
  }

  private handleStreamEvent(event: JsonObject | null): void {
    if (!event) return;
    if (parseJsonString(event.parent_tool_use_id)) return;
    const type = parseJsonString(event.type);
    if (type === 'message_start') {
      const message = parseJsonRecord(event.message);
      this.assistantMessageId = parseJsonString(message?.id) ?? globalThis.crypto.randomUUID();
      this.streamBlocks.clear();
      return;
    }
    if (type === 'content_block_start') {
      const index = parseJsonNumber(event.index);
      const block = parseJsonRecord(event.content_block);
      if (index === null || !block) return;
      const blockType = parseJsonString(block.type);
      if (!blockType) return;
      const messageId = this.assistantMessageId ?? globalThis.crypto.randomUUID();
      if (blockType === 'text') {
        const text = parseJsonString(block.text) ?? '';
        const entry: StreamingBlock = { type: 'text', itemId: `assistant:${messageId}:${index}`, text, jsonBuffer: '' };
        this.streamBlocks.set(index, entry);
        if (text) {
          this.emittedAssistantText = true;
          this.emitTimeline({ id: entry.itemId, type: 'assistant_message', text });
        }
        return;
      }
      if (blockType === 'thinking') {
        const text = parseJsonString(block.thinking) ?? '';
        const entry: StreamingBlock = { type: 'thinking', itemId: `reasoning:${messageId}:${index}`, text, jsonBuffer: '' };
        this.streamBlocks.set(index, entry);
        if (text) this.emitTimeline({ id: entry.itemId, type: 'reasoning', text });
        return;
      }
      if (blockType === 'tool_use' || blockType === 'server_tool_use' || blockType === 'mcp_tool_use') {
        const toolId = parseJsonString(block.id) ?? `${messageId}:${index}`;
        const name = parseJsonString(block.name) ?? 'tool';
        const input = block.input;
        const entry: StreamingBlock = {
          type: 'tool_use',
          itemId: `tool:${toolId}`,
          text: '',
          toolId,
          name,
          jsonBuffer: '',
          input,
        };
        this.streamBlocks.set(index, entry);
        this.toolCalls.set(toolId, { name, input, itemId: entry.itemId });
        this.emitTimeline({ id: entry.itemId, type: 'tool_call', callId: toolId, name, status: 'running', input: input ?? {} });
      }
      return;
    }
    if (type === 'content_block_delta') {
      const index = parseJsonNumber(event.index);
      const delta = parseJsonRecord(event.delta);
      if (index === null || !delta) return;
      const entry = this.streamBlocks.get(index);
      if (!entry) return;
      const deltaType = parseJsonString(delta.type);
      if (deltaType === 'text_delta' && entry.type === 'text') {
        entry.text += parseJsonString(delta.text) ?? '';
        this.emittedAssistantText = true;
        this.emitTimeline({ id: entry.itemId, type: 'assistant_message', text: entry.text });
        return;
      }
      if (deltaType === 'thinking_delta' && entry.type === 'thinking') {
        entry.text += parseJsonString(delta.thinking) ?? '';
        this.emitTimeline({ id: entry.itemId, type: 'reasoning', text: entry.text });
        return;
      }
      if (deltaType === 'input_json_delta' && entry.type === 'tool_use') {
        entry.jsonBuffer += parseJsonString(delta.partial_json) ?? '';
      }
      return;
    }
    if (type === 'content_block_stop') {
      const index = parseJsonNumber(event.index);
      if (index === null) return;
      const entry = this.streamBlocks.get(index);
      if (!entry || entry.type !== 'tool_use' || !entry.toolId) return;
      if (entry.jsonBuffer.trim().length > 0) {
        try {
          const parsedValue = parseJsonValue(JSON.parse(entry.jsonBuffer));
          if (parsedValue !== null) entry.input = parsedValue;
        } catch (error) {
          void error;
        }
      }
      const name = entry.name ?? 'tool';
      this.toolCalls.set(entry.toolId, { name, input: entry.input, itemId: entry.itemId });
      this.emitTimeline({ id: entry.itemId, type: 'tool_call', callId: entry.toolId, name, status: 'running', input: entry.input ?? {} });
    }
  }

  private handleAssistant(message: JsonObject): void {
    if (parseJsonString(message.parent_tool_use_id)) return;
    const record = parseJsonRecord(message.message);
    if (!record) return;
    const messageId = parseJsonString(record.id) ?? this.assistantMessageId ?? globalThis.crypto.randomUUID();
    this.assistantMessageId = messageId;
    const blocks = modelContentBlocks(record);
    for (const [index, block] of blocks.entries()) {
      const blockType = parseJsonString(block.type);
      if (blockType === 'text') {
        const text = parseJsonString(block.text) ?? '';
        if (!text) continue;
        this.emittedAssistantText = true;
        const itemId = `assistant:${messageId}:${index}`;
        const existing = this.streamBlocks.get(index);
        if (existing) existing.text = text;
        this.currentAssistantText = this.currentAssistantText ? `${this.currentAssistantText}${text}` : text;
        this.emitTimeline({ id: itemId, type: 'assistant_message', text });
      } else if (blockType === 'thinking') {
        const text = parseJsonString(block.thinking) ?? '';
        if (!text) continue;
        const itemId = `reasoning:${messageId}:${index}`;
        const existing = this.streamBlocks.get(index);
        if (existing) existing.text = text;
        this.emitTimeline({ id: itemId, type: 'reasoning', text });
      } else if (blockType === 'tool_use' || blockType === 'server_tool_use' || blockType === 'mcp_tool_use') {
        const toolId = parseJsonString(block.id);
        if (!toolId) continue;
        const name = parseJsonString(block.name) ?? 'tool';
        const input = block.input;
        const existing = this.streamBlocks.get(index);
        if (existing) existing.input = input;
        this.toolCalls.set(toolId, { name, input, itemId: `tool:${toolId}` });
        this.emitTimeline({ id: `tool:${toolId}`, type: 'tool_call', callId: toolId, name, status: 'running', input: input ?? {} });
      }
    }
    const error = parseJsonString(message.error);
    if (error) {
      this.emit({ type: 'notice', message: `Claude error: ${error}`, tone: 'error' });
    }
  }

  private handleUser(message: JsonObject): void {
    if (parseJsonString(message.parent_tool_use_id)) return;
    const record = parseJsonRecord(message.message);
    if (!record || !Array.isArray(record.content)) return;
    for (const raw of record.content) {
      const block = parseJsonRecord(raw);
      if (!block || parseJsonString(block.type) !== 'tool_result') continue;
      const toolId = parseJsonString(block.tool_use_id);
      if (!toolId) continue;
      const cached = this.toolCalls.get(toolId);
      const isError = parseJsonBoolean(block.is_error) === true;
      const outputText = toolResultText(block.content);
      const parsedOutput = parseJsonValue(block.content);
      const output = parsedOutput !== null ? parsedOutput : outputText;
      const item: HarnessTimelineItem = {
        id: cached?.itemId ?? `tool:${toolId}`,
        type: 'tool_call',
        callId: toolId,
        name: cached?.name ?? 'tool',
        status: isError ? 'failed' : 'completed',
        output,
      };
      if (cached?.input !== undefined) item.input = cached.input;
      if (isError) item.error = outputText || 'Tool failed';
      this.emitTimeline(item);
    }
  }

  private handleResult(message: JsonObject): void {
    const sessionId = parseJsonString(message.session_id);
    if (sessionId && sessionId !== this.persistence.nativeSessionId) {
      this.persistence = {
        harnessId: this.persistence.harnessId,
        nativeSessionId: sessionId,
        metadata: { ...(this.persistence.metadata ?? {}), cwd: this.cwd },
      };
    }
    const turnId = this.activeTurnId;
    if (!turnId) {
      this.settleInterrupt();
      return;
    }
    const wasInterrupting = this.interrupting;
    this.activeTurnId = null;
    this.interrupting = false;
    this.interruptDone = null;
    if (wasInterrupting) {
      this.emit({ type: 'turn.canceled', turnId, reason: 'interrupted' });
      this.settleInterrupt();
      return;
    }
    const subtype = parseJsonString(message.subtype) ?? 'success';
    const isError = parseJsonBoolean(message.is_error) === true || subtype !== 'success';
    if (isError) {
      const resultText = parseJsonString(message.result);
      const errors = Array.isArray(message.errors)
        ? message.errors.map((entry) => parseJsonString(entry) ?? '').filter(Boolean)
        : [];
      const errorMessage = resultText ?? errors[0] ?? `Claude turn failed (${subtype})`;
      this.emit({
        type: 'turn.failed',
        turnId,
        error: { code: 'HARNESS_OPERATION_FAILED', message: errorMessage, details: { subtype } },
      });
      this.settleInterrupt();
      return;
    }
    if (!this.emittedAssistantText) {
      const text = parseJsonString(message.result);
      if (text) {
        this.emittedAssistantText = true;
        this.emitTimeline({ id: `assistant:${turnId}:result`, type: 'assistant_message', text });
      }
    }
    const event: HarnessAdapterEvent = { type: 'turn.completed', turnId };
    const usageRecord = parseJsonRecord(message.usage);
    if (usageRecord) {
      const usage: JsonObject = { ...usageRecord };
      const cost = parseJsonNumber(message.total_cost_usd);
      if (cost !== null) usage.totalCostUsd = cost;
      event.usage = usage;
    }
    this.emit(event);
    this.settleInterrupt();
  }

  async handleControlRequest(nativeRequestId: string, request: JsonObject): Promise<JsonValue | null> {
    const subtype = parseJsonString(request.subtype);
    if (subtype !== 'can_use_tool') return {};
    const toolName = parseJsonString(request.tool_name) ?? 'tool';
    const input = toPlainRecord(request.input);
    if (toolName === 'AskUserQuestion') {
      return await this.handleQuestionControlRequest(nativeRequestId, input);
    }
    this.permissionSeq += 1;
    const toolUseId = parseJsonString(request.tool_use_id) ?? String(this.permissionSeq);
    const requestId = `permission:${toolUseId}:${this.permissionSeq}`;
    const unifiedRequest: HarnessRequest = {
      id: requestId,
      kind: 'permission',
      createdAt: nowIso(this.now),
      title: `Allow ${toolName}?`,
      tool: { name: toolName, input },
    };
    if (this.activeTurnId) unifiedRequest.turnId = this.activeTurnId;
    const event: HarnessAdapterEvent = { type: 'request.created', request: unifiedRequest };
    return await new Promise<JsonValue>((resolve) => {
      this.pendingPermissions.set(requestId, {
        nativeRequestId,
        resolve,
        question: false,
        input,
      });
      this.emit(event);
      if (this.closing) {
        this.pendingPermissions.delete(requestId);
        resolve({ behavior: 'deny', message: 'Session closed' });
      }
    });
  }

  private async handleQuestionControlRequest(nativeRequestId: string, input: Record<string, JsonValue>): Promise<JsonValue> {
    this.permissionSeq += 1;
    const requestId = `question:${nativeRequestId}:${this.permissionSeq}`;
    const rawQuestions = Array.isArray(input.questions) ? input.questions : [];
    const questionRecord = parseJsonRecord(rawQuestions[0]);
    const questionText = parseJsonString(questionRecord?.question) ?? 'Claude needs input';
    const choices: HarnessRequestChoice[] = [];
    if (questionRecord && Array.isArray(questionRecord.options)) {
      for (const rawOption of questionRecord.options) {
        const option = parseJsonRecord(rawOption);
        const label = parseJsonString(option?.label);
        if (!label) continue;
        const choice: HarnessRequestChoice = { id: label, label };
        const description = parseJsonString(option?.description);
        if (description) choice.description = description;
        choices.push(choice);
      }
    }
    const unifiedRequest: HarnessRequest = {
      id: requestId,
      kind: 'question',
      createdAt: nowIso(this.now),
      title: parseJsonString(questionRecord?.header) ?? 'Claude question',
      message: questionText,
    };
    if (choices.length > 0) unifiedRequest.choices = choices;
    if (this.activeTurnId) unifiedRequest.turnId = this.activeTurnId;
    const event: HarnessAdapterEvent = { type: 'request.created', request: unifiedRequest };
    return await new Promise<JsonValue>((resolve) => {
      this.pendingPermissions.set(requestId, {
        nativeRequestId,
        resolve,
        question: true,
        input,
      });
      this.emit(event);
      if (this.closing) {
        this.pendingPermissions.delete(requestId);
        resolve({ behavior: 'deny', message: 'Session closed' });
      }
    });
  }

  async respondToRequest(requestId: string, response: HarnessRequestResponse): Promise<void> {
    const pending = this.pendingPermissions.get(requestId);
    if (!pending) throw new HarnessError(404, 'REQUEST_NOT_FOUND', `Unknown request ${requestId}`);
    this.pendingPermissions.delete(requestId);
    if (pending.question) {
      const answer = response.answers?.[0] ?? response.message ?? '';
      if (!answer) {
        pending.resolve({ behavior: 'deny', message: 'Question dismissed' });
        return;
      }
      const questions = Array.isArray(pending.input.questions) ? pending.input.questions : [];
      const first = parseJsonRecord(questions[0]);
      const questionText = parseJsonString(first?.question) ?? 'Question';
      const previousAnswers = toPlainRecord(pending.input.answers);
      pending.resolve({
        behavior: 'allow',
        updatedInput: { ...pending.input, answers: { ...previousAnswers, [questionText]: answer } },
      });
      return;
    }
    const allow = response.behavior === 'allow' || response.behavior === 'accept' || response.behavior === 'yes';
    if (allow) {
      pending.resolve({ behavior: 'allow', updatedInput: pending.input });
    } else {
      pending.resolve({ behavior: 'deny', message: response.message ?? 'Permission denied' });
    }
  }

  async send(input: HarnessAdapterPromptInput): Promise<void> {
    if (this.activeTurnId) throw new HarnessError(409, 'SESSION_BUSY', 'A Claude turn is already running');
    const textParts: string[] = [];
    const content: JsonObject[] = [];
    for (const block of input.content) {
      if (block.type === 'text' && block.text !== undefined) {
        textParts.push(block.text);
        continue;
      }
      if ((block.type === 'image' || block.type === 'attachment') && block.data && block.mimeType?.startsWith('image/')) {
        content.push({
          type: 'image',
          source: { type: 'base64', media_type: block.mimeType, data: block.data },
        });
        continue;
      }
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', `Claude sessions do not support prompt content type ${block.type}`);
    }
    const text = textParts.join('\n');
    if (!text.trim() && content.length === 0) throw new HarnessError(400, 'INVALID_INPUT', 'Prompt content is empty');
    if (text.length > 0) content.unshift({ type: 'text', text });
    this.activeTurnId = input.turnId;
    this.interrupting = false;
    this.assistantMessageId = null;
    this.streamBlocks.clear();
    this.currentAssistantText = '';
    this.emittedAssistantText = false;
    this.interruptDone = new Promise<void>((resolve) => {
      this.interruptDoneResolve = resolve;
    });
    this.process.sendUserMessage(content);
  }

  async interrupt(): Promise<void> {
    if (!this.activeTurnId) return;
    this.interrupting = true;
    try {
      await this.process.controlRequest('interrupt', {}, 10_000);
    } catch (error) {
      void error;
    }
    const done = this.interruptDone;
    if (done) {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Claude did not settle after interrupt')), 10_000);
        void done.then(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    this.activeTurnId = null;
    this.interrupting = false;
  }

  async configure(changes: HarnessRuntimeConfigChanges): Promise<HarnessRuntimeConfigState> {
    if (changes.options !== undefined && Object.keys(changes.options).length > 0) {
      throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Claude sessions do not accept live option changes');
    }
    if (changes.permissionMode !== undefined) this.config = { ...this.config, permissionMode: changes.permissionMode };
    if (changes.mode !== undefined) {
      if (changes.mode === null || changes.mode === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Claude requires a mode');
      const cliMode = toCliMode(changes.mode);
      await this.process.controlRequest('set_permission_mode', { mode: cliMode });
      this.config = { ...this.config, mode: changes.mode };
    }
    if (changes.model !== undefined) {
      if (changes.model === null || changes.model === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Claude requires a model');
      const modelBody: JsonObject = changes.model === 'default' ? {} : { model: changes.model };
      await this.process.controlRequest('set_model', modelBody);
      this.config = { ...this.config, model: changes.model };
    }
    if (changes.thinkingOption !== undefined) {
      if (changes.thinkingOption === null || changes.thinkingOption === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Claude requires a thinking option');
      if (EFFORT_LEVELS.has(changes.thinkingOption)) {
        await this.process.controlRequest('apply_flag_settings', { settings: { effortLevel: changes.thinkingOption } }).catch(() => null);
      }
      this.config = { ...this.config, thinkingOption: changes.thinkingOption };
    }
    return { ...this.config, options: { ...this.config.options } };
  }

  handleProcessExit(info: ClaudeProcessExitInfo): void {
    if (this.closing) return;
    const error = errorEventPayload(
      new Error(info.error ?? `Claude process exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`),
      this.process.stderr,
    );
    if (this.activeTurnId) {
      const turnId = this.activeTurnId;
      const wasInterrupting = this.interrupting;
      this.activeTurnId = null;
      this.interrupting = false;
      if (wasInterrupting) this.emit({ type: 'turn.canceled', turnId, reason: 'interrupted' });
      else this.emit({ type: 'turn.failed', turnId, error });
    }
    this.settleInterrupt();
    this.emit({ type: 'process.exit', error });
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    for (const pending of this.pendingPermissions.values()) {
      pending.resolve({ behavior: 'deny', message: 'Session closed' });
    }
    this.pendingPermissions.clear();
    this.settleInterrupt();
    await this.process.close().catch(() => {});
  }
}

