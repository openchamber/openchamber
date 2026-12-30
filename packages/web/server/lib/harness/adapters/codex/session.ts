import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  HarnessError,
  type HarnessAdapterEvent,
  type HarnessAdapterPromptInput,
  type HarnessAdapterSteerInput,
  type HarnessPersistenceHandle,
  type HarnessRequest,
  type HarnessRequestChoice,
  type HarnessRequestResponse,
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
  parseJsonRecord,
  parseJsonString,
  parseJsonValue,
} from '../../../shared/external-json.js';
import { errorEventPayload, parsePromptContent, toPlainRecord } from '../shared/common.js';
import { HarnessJsonRpcProcess, type HarnessJsonRpcExitInfo } from '../shared/json-rpc.js';
import {
  CODEX_CAPABILITIES,
  isValidCodexMode,
  modePresetFor,
  nowIso,
  readReasoningText,
  sandboxPolicyFor,
  toolCallFromItem,
  normalizeItemType,
  type CodexModePreset,
  type CodexQuestionOption,
  type CodexQuestionPrompt,
} from './protocol.js';

const TURN_START_TIMEOUT_MS = 30_000;

export class CodexRuntimeSession implements HarnessRuntimeSession {
  readonly capabilities = CODEX_CAPABILITIES;
  config: HarnessRuntimeConfigState;
  persistence: HarnessPersistenceHandle;
  private readonly listeners = new Set<(event: HarnessAdapterEvent) => void>();
  private readonly process: HarnessJsonRpcProcess;
  private readonly now: () => number;
  private readonly cwd: string;
  private readonly pendingRequests = new Map<string, {
    resolve: (result: JsonValue) => void;
    kind: 'command' | 'file' | 'question' | 'elicitation';
    questions?: CodexQuestionPrompt[];
  }>();
  private threadId: string | null;
  private activeTurn: { canonicalTurnId: string; nativeTurnId: string | null } | null = null;
  private readonly assistantTexts = new Map<string, string>();
  private readonly reasoningTexts = new Map<string, string>();
  private lastUsage: JsonValue | null = null;
  private lastError: string | null = null;
  private closing = false;
  private requestSeq = 0;

  constructor(input: {
    process: HarnessJsonRpcProcess;
    harnessId: string;
    cwd: string;
    threadId: string | null;
    config: HarnessSessionConfig;
    persistence: HarnessPersistenceHandle;
    now: () => number;
  }) {
    this.process = input.process;
    this.cwd = input.cwd;
    this.threadId = input.threadId;
    this.now = input.now;
    this.persistence = input.persistence;
    this.config = {
      model: input.config.model ?? null,
      mode: input.config.mode ?? 'auto',
      thinkingOption: input.config.thinkingOption ?? null,
      permissionMode: input.config.permissionMode ?? null,
      options: { ...(input.config.options ?? {}) },
    };
    void input.harnessId;
    this.process.onNotification((method, params) => this.handleNotification(method, params));
    this.process.onRequest((method, params) => this.handleServerRequest(method, params));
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
        console.warn('[harness/codex] event listener failed:', error instanceof Error ? error.message : String(error));
      }
    }
  }

  private emitTimeline(item: HarnessTimelineItem): void {
    if (!this.activeTurn) return;
    const timestamp = nowIso(this.now);
    const stamped: HarnessTimelineItem = item.timestamp ? item : { ...item, timestamp };
    this.emit({ type: 'timeline.item', turnId: this.activeTurn.canonicalTurnId, timestamp, item: stamped });
  }

  setThreadId(threadId: string, cwd: string): void {
    this.threadId = threadId;
    this.persistence = {
      harnessId: this.persistence.harnessId,
      nativeSessionId: threadId,
      metadata: { ...(this.persistence.metadata ?? {}), cwd },
    };
  }

  setUsage(usage: JsonValue | null): void {
    this.lastUsage = usage;
  }

  private modePreset(): CodexModePreset {
    return modePresetFor(this.config.mode);
  }

  private buildTurnParams(input: JsonValue[]): JsonObject {
    if (!this.threadId) throw new HarnessError(409, 'HARNESS_OPERATION_FAILED', 'Codex thread is not ready');
    const preset = this.modePreset();
    const params: JsonObject = {
      threadId: this.threadId,
      input,
      approvalPolicy: preset.approvalPolicy,
      sandboxPolicy: sandboxPolicyFor(preset.sandbox),
      cwd: this.cwd,
    };
    if (this.config.model) params.model = this.config.model;
    if (this.config.thinkingOption && this.config.thinkingOption !== 'off') params.effort = this.config.thinkingOption;
    if ((this.config.mode ?? 'auto') === 'auto-review') params.approvalsReviewer = preset.approvalsReviewer;
    return params;
  }

  private async buildPromptInput(content: HarnessAdapterPromptInput['content']): Promise<JsonObject[]> {
    const { text, images } = parsePromptContent(content);
    const input: JsonObject[] = [];
    if (text.length > 0) input.push({ type: 'text', text, text_elements: [] });
    for (const [index, image] of images.entries()) {
      const extension = image.mimeType.split('/')[1]?.replace(/[^a-z0-9]/gi, '') || 'png';
      const dir = path.join(os.tmpdir(), 'openchamber-codex-images');
      await fs.mkdir(dir, { recursive: true }).catch(() => {});
      const filePath = path.join(dir, `${globalThis.crypto.randomUUID()}-${index}.${extension}`);
      await fs.writeFile(filePath, Buffer.from(image.data, 'base64'));
      input.push({ type: 'localImage', path: filePath });
    }
    return input;
  }

  async send(input: HarnessAdapterPromptInput): Promise<void> {
    if (this.activeTurn) throw new HarnessError(409, 'SESSION_BUSY', 'A Codex turn is already running');
    const turnInput = await this.buildPromptInput(input.content);
    this.activeTurn = { canonicalTurnId: input.turnId, nativeTurnId: null };
    this.assistantTexts.clear();
    this.reasoningTexts.clear();
    this.lastUsage = null;
    this.lastError = null;
    try {
      const response = parseJsonRecord(await this.process.request('turn/start', this.buildTurnParams(turnInput), TURN_START_TIMEOUT_MS));
      const turn = parseJsonRecord(response?.turn);
      const nativeTurnId = parseJsonString(turn?.id);
      if (this.activeTurn && this.activeTurn.canonicalTurnId === input.turnId && nativeTurnId) {
        this.activeTurn.nativeTurnId = nativeTurnId;
      }
    } catch (error) {
      if (this.activeTurn?.canonicalTurnId === input.turnId) this.activeTurn = null;
      const message = error instanceof Error ? error.message : String(error);
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', message, { diagnostic: this.process.stderr });
    }
  }

  async steer(input: HarnessAdapterSteerInput): Promise<HarnessSteerResult> {
    if (!this.activeTurn || this.activeTurn.canonicalTurnId !== input.turnId) {
      return { accepted: false, reason: 'No matching active turn' };
    }
    if (!this.activeTurn.nativeTurnId || !this.threadId) {
      return { accepted: false, reason: 'Codex turn is still starting' };
    }
    const turnInput = await this.buildPromptInput(input.content);
    const params: JsonObject = {
      threadId: this.threadId,
      expectedTurnId: this.activeTurn.nativeTurnId,
      input: turnInput,
    };
    if (input.clientMessageId) params.clientUserMessageId = input.clientMessageId;
    try {
      await this.process.request('turn/steer', params, TURN_START_TIMEOUT_MS);
      return { accepted: true };
    } catch (error) {
      return { accepted: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async interrupt(): Promise<void> {
    const turn = this.activeTurn;
    if (!turn) return;
    if (!this.threadId || !turn.nativeTurnId) {
      throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', 'Codex turn has not started yet');
    }
    try {
      await this.process.request('turn/interrupt', { threadId: this.threadId, turnId: turn.nativeTurnId }, 10_000);
    } catch (error) {
      throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', error instanceof Error ? error.message : String(error), {
        diagnostic: this.process.stderr,
      });
    }
    if (this.activeTurn?.canonicalTurnId === turn.canonicalTurnId) this.activeTurn = null;
  }

  async configure(changes: HarnessRuntimeConfigChanges): Promise<HarnessRuntimeConfigState> {
    if (changes.options !== undefined && Object.keys(changes.options).length > 0) {
      throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Codex sessions do not accept live option changes');
    }
    if (changes.mode !== undefined) {
      if (changes.mode === null || changes.mode === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Codex requires a mode');
      if (!isValidCodexMode(changes.mode)) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown Codex mode: ${changes.mode}`);
      this.config = { ...this.config, mode: changes.mode };
    }
    if (changes.model !== undefined) {
      if (changes.model === null || changes.model === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Codex requires a model');
      this.config = { ...this.config, model: changes.model };
    }
    if (changes.thinkingOption !== undefined) {
      if (changes.thinkingOption === null || changes.thinkingOption === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Codex requires a thinking option');
      this.config = { ...this.config, thinkingOption: changes.thinkingOption };
    }
    if (changes.permissionMode !== undefined) this.config = { ...this.config, permissionMode: changes.permissionMode };
    return { ...this.config, options: { ...this.config.options } };
  }

  async respondToRequest(requestId: string, response: HarnessRequestResponse): Promise<void> {
    const pending = this.pendingRequests.get(requestId);
    if (!pending) throw new HarnessError(404, 'REQUEST_NOT_FOUND', `Unknown request ${requestId}`);
    this.pendingRequests.delete(requestId);
    const allow = response.behavior === 'allow' || response.behavior === 'accept' || response.behavior === 'yes'
      || (response.kind === 'question' && (response.answers?.length ?? 0) > 0);
    if (pending.kind === 'question') {
      if (!allow) {
        pending.resolve({ answers: {} });
        return;
      }
      const answer = response.answers?.[0] ?? response.message ?? '';
      const answers: JsonObject = {};
      for (const question of pending.questions ?? []) {
        answers[question.id] = { answers: answer ? [answer] : [] };
      }
      pending.resolve({ answers });
      return;
    }
    if (pending.kind === 'elicitation') {
      pending.resolve(allow ? { action: 'accept', content: {}, _meta: null } : { action: 'decline', content: null, _meta: null });
      return;
    }
    pending.resolve({ decision: allow ? 'accept' : 'decline' });
  }

  private handleNotification(method: string, params: JsonValue | null): void {
    if (this.closing) return;
    const record = parseJsonRecord(params);
    if (!record) return;
    switch (method) {
      case 'turn/started': {
        const turn = parseJsonRecord(record.turn);
        const turnId = parseJsonString(turn?.id);
        if (turnId && this.activeTurn && !this.activeTurn.nativeTurnId) this.activeTurn.nativeTurnId = turnId;
        return;
      }
      case 'item/agentMessage/delta': {
        const itemId = parseJsonString(record.itemId);
        const delta = parseJsonString(record.delta);
        if (!itemId || !delta) return;
        const prev = this.assistantTexts.get(itemId) ?? '';
        const next = prev + delta;
        this.assistantTexts.set(itemId, next);
        this.emitTimeline({ id: `assistant:${itemId}`, type: 'assistant_message', text: next });
        return;
      }
      case 'item/reasoning/summaryTextDelta':
      case 'item/reasoning/textDelta': {
        const itemId = parseJsonString(record.itemId);
        const delta = parseJsonString(record.delta);
        if (!itemId || !delta) return;
        const prev = this.reasoningTexts.get(itemId) ?? '';
        const next = prev + delta;
        this.reasoningTexts.set(itemId, next);
        this.emitTimeline({ id: `reasoning:${itemId}`, type: 'reasoning', text: next });
        return;
      }
      case 'item/started':
      case 'item/completed': {
        const item = parseJsonRecord(record.item);
        if (!item) return;
        this.handleItem(item, method === 'item/started' ? 'started' : 'completed');
        return;
      }
      case 'turn/completed': {
        const turn = parseJsonRecord(record.turn);
        if (!turn) return;
        const nativeId = parseJsonString(turn.id);
        const active = this.activeTurn;
        if (!active) return;
        if (nativeId && active.nativeTurnId && nativeId !== active.nativeTurnId) return;
        const status = parseJsonString(turn.status) ?? 'completed';
        const errorRecord = parseJsonRecord(turn.error);
        const errorMessage = parseJsonString(errorRecord?.message) ?? this.lastError;
        this.activeTurn = null;
        const turnId = active.canonicalTurnId;
        if (status === 'completed') {
          const event: HarnessAdapterEvent = { type: 'turn.completed', turnId };
          if (this.lastUsage !== null) event.usage = this.lastUsage;
          this.emit(event);
        } else if (status === 'interrupted' || status === 'canceled' || status === 'cancelled') {
          this.emit({ type: 'turn.canceled', turnId, reason: 'interrupted' });
        } else {
          this.emit({
            type: 'turn.failed',
            turnId,
            error: { code: 'HARNESS_OPERATION_FAILED', message: errorMessage ?? `Codex turn ${status}` },
          });
        }
        return;
      }
      case 'error': {
        const errorRecord = parseJsonRecord(record.error);
        const message = parseJsonString(errorRecord?.message) ?? 'Codex error';
        this.lastError = message;
        if (record.willRetry !== true) {
          this.emit({ type: 'notice', message, tone: 'error' });
        }
        return;
      }
      case 'warning': {
        const message = parseJsonString(record.message);
        if (message) this.emit({ type: 'notice', message, tone: 'warning' });
        return;
      }
      case 'thread/tokenUsage/updated': {
        this.lastUsage = parseJsonValue(record.tokenUsage);
        return;
      }
      case 'thread/compacted': {
        this.emitTimeline({ id: `compaction:${this.activeTurn?.canonicalTurnId ?? 'turn'}`, type: 'compaction', status: 'completed', summary: 'Context compacted' });
        return;
      }
      case 'turn/plan/updated': {
        return;
      }
      default:
        return;
    }
  }

  private handleItem(item: JsonObject, phase: 'started' | 'completed'): void {
    const type = normalizeItemType(parseJsonString(item.type));
    if (type === 'agentMessage') {
      const text = parseJsonString(item.text) ?? '';
      if (!text) return;
      const itemId = parseJsonString(item.id) ?? `agent:${this.requestSeq++}`;
      this.assistantTexts.set(itemId, text);
      this.emitTimeline({ id: `assistant:${itemId}`, type: 'assistant_message', text });
      return;
    }
    if (type === 'reasoning') {
      const text = readReasoningText(item);
      if (!text) return;
      const itemId = parseJsonString(item.id) ?? `reason:${this.requestSeq++}`;
      this.reasoningTexts.set(itemId, text);
      this.emitTimeline({ id: `reasoning:${itemId}`, type: 'reasoning', text });
      return;
    }
    if (type === 'contextCompaction') {
      this.emitTimeline({ id: `compaction:${this.activeTurn?.canonicalTurnId ?? 'turn'}`, type: 'compaction', status: 'completed', summary: 'Context compacted' });
      return;
    }
    if (type === 'agentMessage' || type === 'userMessage' || type === 'plan') return;
    const mapped = toolCallFromItem(item, phase === 'started' ? 'running' : 'completed');
    const status = phase === 'started' ? 'running' : mapped.finalStatus;
    const timelineItem: HarnessTimelineItem = {
      id: `tool:${mapped.callId}`,
      type: 'tool_call',
      callId: mapped.callId,
      name: mapped.name,
      status,
      input: mapped.input,
    };
    if (phase === 'completed') {
      if (mapped.output !== undefined) timelineItem.output = mapped.output;
      if (mapped.error) timelineItem.error = mapped.error;
    }
    this.emitTimeline(timelineItem);
  }

  private handleServerRequest(method: string, params: JsonValue | null): Promise<JsonValue | null> | JsonValue | null {
    const record = parseJsonRecord(params) ?? {};
    this.requestSeq += 1;
    if (method === 'item/commandExecution/requestApproval' || method === 'execCommandApproval') {
      const itemId = parseJsonString(record.itemId) ?? parseJsonString(record.callId) ?? String(this.requestSeq);
      const approvalId = parseJsonString(record.approvalId) ?? itemId;
      const requestId = `permission:${approvalId}:${this.requestSeq}`;
      const command = parseJsonString(record.command);
      const cwd = parseJsonString(record.cwd);
      const title = command ? `Run command: ${command}` : 'Run command';
      const toolInput: Record<string, JsonValue> = {};
      if (command) toolInput.command = command;
      if (cwd) toolInput.cwd = cwd;
      const unifiedRequest: HarnessRequest = {
        id: requestId,
        kind: 'permission',
        createdAt: nowIso(this.now),
        title,
        tool: { name: 'shell', input: toPlainRecord(toolInput) },
      };
      if (this.activeTurn) unifiedRequest.turnId = this.activeTurn.canonicalTurnId;
      const reason = parseJsonString(record.reason);
      if (reason) unifiedRequest.message = reason;
      const event: HarnessAdapterEvent = { type: 'request.created', request: unifiedRequest };
      return new Promise<JsonValue>((resolve) => {
        this.pendingRequests.set(requestId, { resolve, kind: 'command' });
        this.emit(event);
      });
    }
    if (method === 'item/fileChange/requestApproval' || method === 'applyPatchApproval') {
      const itemId = parseJsonString(record.itemId) ?? parseJsonString(record.callId) ?? String(this.requestSeq);
      const requestId = `permission:${itemId}:${this.requestSeq}`;
      const reason = parseJsonString(record.reason);
      const toolInput: Record<string, JsonValue> = {};
      if (reason) toolInput.reason = reason;
      const unifiedRequest: HarnessRequest = {
        id: requestId,
        kind: 'permission',
        createdAt: nowIso(this.now),
        title: 'Apply file changes',
        tool: { name: 'apply_patch', input: toPlainRecord(toolInput) },
      };
      if (this.activeTurn) unifiedRequest.turnId = this.activeTurn.canonicalTurnId;
      if (reason) unifiedRequest.message = reason;
      const event: HarnessAdapterEvent = { type: 'request.created', request: unifiedRequest };
      return new Promise<JsonValue>((resolve) => {
        this.pendingRequests.set(requestId, { resolve, kind: 'file' });
        this.emit(event);
      });
    }
    if (method === 'item/tool/requestUserInput' || method === 'tool/requestUserInput') {
      const itemId = parseJsonString(record.itemId) ?? String(this.requestSeq);
      const requestId = `question:${itemId}:${this.requestSeq}`;
      const questions: CodexQuestionPrompt[] = [];
      for (const rawQuestion of parseJsonArray(record.questions) ?? []) {
        const question = parseJsonRecord(rawQuestion);
        if (!question) continue;
        const id = parseJsonString(question.id);
        const header = parseJsonString(question.header) ?? 'Question';
        const text = parseJsonString(question.question);
        if (!id || !text) continue;
        const options: CodexQuestionOption[] = [];
        for (const rawOption of parseJsonArray(question.options) ?? []) {
          const option = parseJsonRecord(rawOption);
          const label = parseJsonString(option?.label);
          if (!label) continue;
          const description = parseJsonString(option?.description);
          const normalized: CodexQuestionOption = { label };
          if (description) normalized.description = description;
          options.push(normalized);
        }
        questions.push({ id, header, question: text, options });
      }
      const first = questions[0];
      const choices: HarnessRequestChoice[] = [];
      for (const option of first?.options ?? []) {
        const choice: HarnessRequestChoice = { id: option.label, label: option.label };
        if (option.description) choice.description = option.description;
        choices.push(choice);
      }
      const unifiedRequest: HarnessRequest = {
        id: requestId,
        kind: 'question',
        createdAt: nowIso(this.now),
        title: first?.header ?? 'Question',
      };
      if (first?.question) unifiedRequest.message = first.question;
      if (choices.length > 0) unifiedRequest.choices = choices;
      if (this.activeTurn) unifiedRequest.turnId = this.activeTurn.canonicalTurnId;
      const event: HarnessAdapterEvent = { type: 'request.created', request: unifiedRequest };
      return new Promise<JsonValue>((resolve) => {
        this.pendingRequests.set(requestId, { resolve, kind: 'question', questions });
        this.emit(event);
      });
    }
    if (method === 'mcpServer/elicitation/request') {
      const requestId = `permission:mcp:${this.requestSeq}`;
      const serverName = parseJsonString(record.serverName) ?? 'MCP';
      const message = parseJsonString(record.message);
      const unifiedRequest: HarnessRequest = {
        id: requestId,
        kind: 'permission',
        createdAt: nowIso(this.now),
        title: `MCP approval: ${serverName}`,
        tool: { name: serverName, input: toPlainRecord(record) },
      };
      if (message) unifiedRequest.message = message;
      if (this.activeTurn) unifiedRequest.turnId = this.activeTurn.canonicalTurnId;
      const event: HarnessAdapterEvent = { type: 'request.created', request: unifiedRequest };
      return new Promise<JsonValue>((resolve) => {
        this.pendingRequests.set(requestId, { resolve, kind: 'elicitation' });
        this.emit(event);
      });
    }
    throw new Error(`Unsupported Codex app-server request: ${method}`);
  }

  private handleExit(info: HarnessJsonRpcExitInfo): void {
    if (this.closing) return;
    const error = errorEventPayload(
      new Error(info.error ?? `Codex app-server exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`),
      this.process.stderr,
    );
    if (this.activeTurn) {
      const turnId = this.activeTurn.canonicalTurnId;
      this.activeTurn = null;
      this.emit({ type: 'turn.failed', turnId, error });
    }
    this.emit({ type: 'process.exit', error });
  }

  async close(): Promise<void> {
    if (this.closing) return;
    this.closing = true;
    for (const pending of this.pendingRequests.values()) {
      pending.resolve(pending.kind === 'question' ? { answers: {} } : { decision: 'decline' });
    }
    this.pendingRequests.clear();
    await this.process.close().catch(() => {});
  }
}

