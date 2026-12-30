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
import { parseJsonArray, parseJsonRecord, parseJsonString } from '../../../shared/external-json.js';
import { errorEventPayload, parsePromptContent, toPlainRecord } from '../shared/common.js';
import { HarnessJsonRpcProcess, type HarnessJsonRpcExitInfo } from '../shared/json-rpc.js';
import { MUSE_CAPABILITIES, nowIso, parseMuseItem, timelineItemFromMuse, type MuseItem } from './catalog.js';

const mcpServersConfig = (servers: HarnessSessionConfig['mcpServers']): JsonObject => {
  const result: JsonObject = {};
  if (!servers) return result;
  for (const [name, server] of Object.entries(servers)) {
    if (server.type === 'stdio') {
      const config: JsonObject = {
        transport: 'stdio',
        command: server.command,
        framing: 'lineDelimitedJson',
      };
      if (server.args) config.args = server.args;
      if (server.env) config.env = server.env;
      result[name] = config;
    } else {
      const config: JsonObject = { transport: 'streamableHttp', url: server.url };
      if (server.headers) config.headers = server.headers;
      result[name] = config;
    }
  }
  return result;
};

export class MuseRuntimeSession implements HarnessRuntimeSession {
  readonly capabilities = MUSE_CAPABILITIES;
  config: HarnessRuntimeConfigState;
  persistence: HarnessPersistenceHandle;
  private readonly listeners = new Set<(event: HarnessAdapterEvent) => void>();
  private readonly process: HarnessJsonRpcProcess;
  private readonly now: () => number;
  private sessionId: string | null;
  private providerId: string | null = null;
  private activeTurn: { canonicalTurnId: string; nativeTurnId: string | null } | null = null;
  private readonly items = new Map<string, MuseItem>();
  private readonly pendingPermissions = new Map<string, {
    approvalId: string;
    requirementId?: JsonObject | undefined;
    choices: Array<{ choiceId: string; decision: string; label: string }>;
  }>();
  private readonly pendingQuestions = new Map<string, {
    userInputId: string;
    questions: Array<{ id: string; header: string; question: string; options: Array<{ label: string }>; multi: boolean }>;
  }>();
  private closing = false;

  constructor(input: {
    process: HarnessJsonRpcProcess;
    harnessId: string;
    cwd: string;
    sessionId: string | null;
    config: HarnessSessionConfig;
    persistence: HarnessPersistenceHandle;
    now: () => number;
  }) {
    this.process = input.process;
    this.now = input.now;
    this.sessionId = input.sessionId;
    this.persistence = input.persistence;
    this.config = {
      model: input.config.model ?? null,
      mode: input.config.mode ?? 'onRequest',
      thinkingOption: input.config.thinkingOption ?? null,
      permissionMode: input.config.permissionMode ?? null,
      options: { ...(input.config.options ?? {}) },
    };
    void input.harnessId;
    void input.cwd;
    this.process.onNotification((method, params) => this.handleNotification(method, params));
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
        console.warn('[harness/muse] event listener failed:', error instanceof Error ? error.message : String(error));
      }
    }
  }

  private emitTimeline(item: HarnessTimelineItem): void {
    const timestamp = nowIso(this.now);
    const stamped: HarnessTimelineItem = item.timestamp ? item : { ...item, timestamp };
    this.emit({ type: 'timeline.item', turnId: this.activeTurn?.canonicalTurnId, timestamp, item: stamped });
  }

  async initialize(): Promise<JsonObject | null> {
    const response = parseJsonRecord(await this.process.request('initialize', {
      clientInfo: { name: 'openchamber', version: '1' },
      capabilities: { experimentalApi: true, requestedCapabilities: ['sessionMcp', 'sessionListStream'] },
    }));
    this.process.notify('initialized', {});
    return response;
  }

  async open(input: { cwd: string; config: HarnessSessionConfig; persistence?: HarnessPersistenceHandle | undefined }): Promise<JsonObject> {
    const mcpServers = mcpServersConfig(input.config.mcpServers);
    let response: JsonObject | null;
    if (input.persistence) {
      response = parseJsonRecord(await this.process.request('session/resume', {
        sessionId: input.persistence.nativeSessionId,
        config: { mcpServers },
      }));
      this.sessionId = parseJsonString(parseJsonRecord(response?.session)?.sessionId) ?? input.persistence.nativeSessionId;
    } else {
      const startParams: JsonObject = {
        workspaceRoot: input.cwd,
        approvalMode: input.config.mode ?? 'onRequest',
        config: { mcpServers },
      };
      if (input.config.model) startParams.modelId = input.config.model;
      response = parseJsonRecord(await this.process.request('session/start', startParams));
      const session = parseJsonRecord(response?.session);
      const sessionId = parseJsonString(session?.sessionId);
      if (!sessionId) throw new Error('Muse session/start returned no session ID');
      this.sessionId = sessionId;
    }
    if (!response) throw new Error('Muse session response is empty');
    const session = parseJsonRecord(response.session);
    this.providerId = parseJsonString(session?.providerId) ?? this.providerId;
    const modelId = parseJsonString(session?.modelId);
    const approvalMode = parseJsonString(parseJsonRecord(session?.approvalMode)?.mode);
    this.config = {
      ...this.config,
      model: modelId ?? this.config.model,
      mode: approvalMode ?? this.config.mode,
    };
    const metadata = toPlainRecord(this.persistence.metadata);
    metadata.cwd = input.cwd;
    if (modelId) metadata.model = modelId;
    this.persistence = {
      harnessId: this.persistence.harnessId,
      nativeSessionId: this.sessionId ?? this.persistence.nativeSessionId,
      metadata,
    };
    return response;
  }

  private async decideApproval(approvalId: string, choiceId: string, requirementId?: JsonObject): Promise<void> {
    if (!this.sessionId) return;
    const params: JsonObject = {
      sessionId: this.sessionId,
      approvalId,
      choiceId,
    };
    if (requirementId) params.requirementId = requirementId;
    await this.process.request('approval/decide', params);
  }

  async send(input: HarnessAdapterPromptInput): Promise<void> {
    if (this.activeTurn) throw new HarnessError(409, 'SESSION_BUSY', 'A Muse turn is already running');
    if (!this.sessionId) throw new HarnessError(409, 'HARNESS_OPERATION_FAILED', 'Muse session is not open');
    const { text, images } = parsePromptContent(input.content);
    const blocks: JsonObject[] = [];
    if (text.length > 0) blocks.push({ type: 'text', text });
    for (const image of images) blocks.push({ type: 'image', base64Data: image.data, mediaType: image.mimeType });
    this.activeTurn = { canonicalTurnId: input.turnId, nativeTurnId: null };
    const params: JsonObject = {
      commandId: globalThis.crypto.randomUUID(),
      sessionId: this.sessionId,
      input: blocks,
      displayText: text,
      ifBusy: 'queue',
    };
    if (this.config.thinkingOption && this.config.thinkingOption !== 'none') params.reasoningEffort = this.config.thinkingOption;
    try {
      const response = parseJsonRecord(await this.process.request('turn/start', params));
      const nativeTurnId = parseJsonString(response?.turnId);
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
    if (!this.activeTurn || this.activeTurn.canonicalTurnId !== input.turnId || !this.sessionId) {
      return { accepted: false, reason: 'No matching active turn' };
    }
    const { text, images } = parsePromptContent(input.content);
    const blocks: JsonObject[] = [];
    if (text.length > 0) blocks.push({ type: 'text', text });
    for (const image of images) blocks.push({ type: 'image', base64Data: image.data, mediaType: image.mimeType });
    try {
      const steerParams: JsonObject = {
        commandId: globalThis.crypto.randomUUID(),
        sessionId: this.sessionId,
        input: blocks,
        displayText: text,
        ifBusy: 'steer',
      };
      if (this.config.thinkingOption) steerParams.reasoningEffort = this.config.thinkingOption;
      const response = parseJsonRecord(await this.process.request('turn/start', steerParams));
      if (parseJsonString(response?.disposition) === 'steered') return { accepted: true };
      return { accepted: false, reason: 'Muse queued the prompt instead of steering' };
    } catch (error) {
      return { accepted: false, reason: error instanceof Error ? error.message : String(error) };
    }
  }

  async interrupt(): Promise<void> {
    const turn = this.activeTurn;
    if (!turn || !this.sessionId) return;
    if (!turn.nativeTurnId) throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', 'Muse turn has not started yet');
    try {
      await this.process.request('turn/interrupt', { sessionId: this.sessionId, turnId: turn.nativeTurnId }, 10_000);
    } catch (error) {
      throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', error instanceof Error ? error.message : String(error), {
        diagnostic: this.process.stderr,
      });
    }
    if (this.activeTurn?.canonicalTurnId === turn.canonicalTurnId) this.activeTurn = null;
  }

  async configure(changes: HarnessRuntimeConfigChanges): Promise<HarnessRuntimeConfigState> {
    if (!this.sessionId) throw new HarnessError(409, 'HARNESS_OPERATION_FAILED', 'Muse session is not open');
    if (changes.options !== undefined && Object.keys(changes.options).length > 0) {
      throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Muse sessions do not accept live option changes');
    }
    if (changes.permissionMode !== undefined) this.config = { ...this.config, permissionMode: changes.permissionMode };
    if (changes.mode !== undefined) {
      if (changes.mode === null || changes.mode === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Muse requires a mode');
      await this.process.request('session/setApprovalMode', { sessionId: this.sessionId, mode: changes.mode });
      this.config = { ...this.config, mode: changes.mode };
    }
    if (changes.model !== undefined) {
      if (changes.model === null || changes.model === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Muse requires a model');
      await this.process.request('session/setModel', {
        sessionId: this.sessionId,
        model: { providerId: this.providerId, modelId: changes.model },
      });
      this.config = { ...this.config, model: changes.model };
    }
    if (changes.thinkingOption !== undefined) {
      if (changes.thinkingOption === null || changes.thinkingOption === '') throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Muse requires a thinking option');
      this.config = { ...this.config, thinkingOption: changes.thinkingOption };
    }
    return { ...this.config, options: { ...this.config.options } };
  }

  async respondToRequest(requestId: string, response: HarnessRequestResponse): Promise<void> {
    if (!this.sessionId) throw new HarnessError(409, 'HARNESS_OPERATION_FAILED', 'Muse session is not open');
    const question = this.pendingQuestions.get(requestId);
    if (question) {
      this.pendingQuestions.delete(requestId);
      const allow = response.behavior === 'allow' || response.behavior === 'accept' || response.behavior === 'yes'
        || (response.answers?.length ?? 0) > 0;
      if (!allow) {
        await this.process.request('userInput/cancel', {
          sessionId: this.sessionId,
          userInputId: question.userInputId,
          reason: response.message ?? 'Question dismissed',
        });
        return;
      }
      const answer = response.answers?.[0] ?? response.message ?? '';
      const answers: JsonObject[] = question.questions.map((entry) => {
        if (entry.multi) {
          const labels = answer.split(',').map((label) => label.trim()).filter(Boolean);
          if (labels.every((label) => entry.options.some((option) => option.label === label))) {
            return { questionId: entry.id, selectedLabels: labels };
          }
          return { questionId: entry.id, freeText: answer };
        }
        return entry.options.some((option) => option.label === answer)
          ? { questionId: entry.id, selectedLabel: answer }
          : { questionId: entry.id, freeText: answer };
      });
      await this.process.request('userInput/answer', {
        sessionId: this.sessionId,
        userInputId: question.userInputId,
        answers,
      });
      return;
    }
    const approval = this.pendingPermissions.get(requestId);
    if (!approval) throw new HarnessError(404, 'REQUEST_NOT_FOUND', `Unknown request ${requestId}`);
    this.pendingPermissions.delete(requestId);
    const requested = response.answers?.[0];
    let selected = requested ? approval.choices.find((choice) => choice.choiceId === requested) : undefined;
    if (!selected) {
      const allow = response.behavior === 'allow' || response.behavior === 'accept' || response.behavior === 'yes';
      selected = allow
        ? approval.choices.find((choice) => choice.decision.startsWith('approved') && choice.label.toLowerCase().includes('once'))
          ?? approval.choices.find((choice) => choice.decision.startsWith('approved') && choice.label.toLowerCase().includes('this session'))
          ?? approval.choices.find((choice) => choice.decision.startsWith('approved'))
        : approval.choices.find((choice) => choice.decision.startsWith('denied') && choice.label.toLowerCase().includes('once'))
          ?? approval.choices.find((choice) => !choice.decision.startsWith('approved'));
    }
    if (!selected) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Muse approval has no matching choice');
    await this.decideApproval(approval.approvalId, selected.choiceId, approval.requirementId);
  }

  private handleNotification(method: string, params: JsonValue | null): void {
    if (this.closing) return;
    const envelope = parseJsonRecord(params) ?? {};
    const notificationSessionId = parseJsonString(envelope.sessionId);
    if (notificationSessionId && this.sessionId && notificationSessionId !== this.sessionId) return;
    const payload = parseJsonRecord(envelope) ?? {};
    const direct = parseJsonRecord(params) ?? {};
    switch (method) {
      case 'item/started':
      case 'item/updated':
      case 'item/completed': {
        const itemRecord = parseJsonRecord(direct.item);
        if (!itemRecord) return;
        this.foldItem(itemRecord);
        return;
      }
      case 'item/delta': {
        const itemId = parseJsonString(direct.itemId);
        const field = parseJsonString(direct.field) ?? 'text';
        const delta = parseJsonString(direct.delta);
        if (!itemId || delta === null) return;
        const item = this.items.get(itemId);
        if (!item) return;
        if (field === 'text') item.text += delta;
        else if (field === 'output') item.visibleOutput += delta;
        else {
          const match = /^summary\.(\d+)$/.exec(field);
          if (match) {
            const index = Number(match[1]);
            item.summary[index] = (item.summary[index] ?? '') + delta;
          }
        }
        const timeline = timelineItemFromMuse(item);
        if (timeline) this.emitTimeline(timeline);
        return;
      }
      case 'turn/started': {
        const turnId = parseJsonString(direct.turnId) ?? parseJsonString(parseJsonRecord(direct.turn)?.turnId);
        if (turnId && this.activeTurn && !this.activeTurn.nativeTurnId) this.activeTurn.nativeTurnId = turnId;
        return;
      }
      case 'turn/completed': {
        const directTurn = parseJsonRecord(direct.turn);
        const turnId = parseJsonString(direct.turnId) ?? parseJsonString(directTurn?.turnId);
        const active = this.activeTurn;
        if (!active) return;
        if (turnId && active.nativeTurnId && turnId !== active.nativeTurnId) return;
        const terminal = parseJsonString(direct.terminal) ?? parseJsonString(directTurn?.terminal);
        const error = parseJsonRecord(direct.error) ?? parseJsonRecord(directTurn?.error);
        this.activeTurn = null;
        const canonicalTurnId = active.canonicalTurnId;
        if (terminal === 'cancelled') {
          this.emit({ type: 'turn.canceled', turnId: canonicalTurnId, reason: 'interrupted' });
        } else if (error || terminal === 'failed') {
          this.emit({
            type: 'turn.failed',
            turnId: canonicalTurnId,
            error: { code: 'HARNESS_OPERATION_FAILED', message: parseJsonString(error?.message) ?? 'Muse turn failed' },
          });
        } else {
          this.emit({ type: 'turn.completed', turnId: canonicalTurnId });
        }
        return;
      }
      case 'approval/requested':
      case 'approval/updated':
        this.handleApproval(direct);
        return;
      case 'approval/resolved': {
        const approvalId = parseJsonString(direct.approvalId);
        if (approvalId) {
          for (const [key, value] of this.pendingPermissions) {
            if (value.approvalId === approvalId) this.pendingPermissions.delete(key);
          }
        }
        return;
      }
      case 'userInput/requested':
        this.handleUserInput(direct);
        return;
      case 'userInput/settled': {
        const userInputId = parseJsonString(direct.userInputId);
        if (userInputId) this.pendingQuestions.delete(`question:${userInputId}`);
        return;
      }
      default:
        void payload;
        return;
    }
  }

  private foldItem(itemRecord: JsonObject): void {
    const item = parseMuseItem(itemRecord);
    const existing = this.items.get(item.itemId);
    if (existing && existing.revision > item.revision) return;
    this.items.set(item.itemId, item);
    const timeline = timelineItemFromMuse(item);
    if (timeline) this.emitTimeline(timeline);
  }

  private handleApproval(approval: JsonObject): void {
    const approvalId = parseJsonString(approval.approvalId);
    if (!approvalId) return;
    const choices: Array<{ choiceId: string; decision: string; label: string }> = [];
    for (const rawChoice of parseJsonArray(approval.availableChoices) ?? []) {
      const choice = parseJsonRecord(rawChoice);
      if (!choice) continue;
      const choiceId = parseJsonString(choice.choiceId);
      if (!choiceId) continue;
      choices.push({
        choiceId,
        decision: parseJsonString(choice.decision) ?? '',
        label: parseJsonString(choice.label) ?? choiceId,
      });
    }
    if (this.config.mode === 'allowAll') {
      const allowChoice = choices.find((choice) => choice.decision.startsWith('approved') && choice.label.toLowerCase().includes('once'))
        ?? choices.find((choice) => choice.decision.startsWith('approved'));
      if (allowChoice) {
        void this.decideApproval(approvalId, allowChoice.choiceId, parseJsonRecord(approval.currentRequirementId) ?? undefined).catch(() => {});
        return;
      }
    }
    const requestId = `permission:${approvalId}`;
    const requirementId = parseJsonRecord(approval.currentRequirementId) ?? undefined;
    this.pendingPermissions.set(requestId, { approvalId, requirementId, choices });
    const toolName = parseJsonString(approval.toolName) ?? 'Tool';
    const subject = parseJsonRecord(approval.subject) ?? {};
    const command = parseJsonString(subject.command);
    const filePath = parseJsonString(subject.path);
    const host = parseJsonString(subject.host);
    const input: Record<string, JsonValue> = {};
    if (command) input.command = command;
    if (filePath) input.path = filePath;
    if (host) input.host = host;
    const display = command ?? filePath ?? host ?? '';
    const unifiedRequest: HarnessRequest = {
      id: requestId,
      kind: 'permission',
      createdAt: nowIso(this.now),
      title: `Allow ${toolName}?`,
      tool: { name: toolName, input: toPlainRecord(input) },
    };
    if (display) unifiedRequest.message = display;
    if (this.activeTurn) unifiedRequest.turnId = this.activeTurn.canonicalTurnId;
    this.emit({ type: 'request.created', request: unifiedRequest });
  }

  private handleUserInput(direct: JsonObject): void {
    const userInputId = parseJsonString(direct.userInputId);
    if (!userInputId) return;
    const questions: Array<{ id: string; header: string; question: string; options: Array<{ label: string }>; multi: boolean }> = [];
    for (const rawQuestion of parseJsonArray(direct.questions) ?? []) {
      const question = parseJsonRecord(rawQuestion);
      if (!question) continue;
      const id = parseJsonString(question.id);
      const text = parseJsonString(question.question);
      if (!id || !text) continue;
      const options: Array<{ label: string }> = [];
      for (const rawOption of parseJsonArray(question.options) ?? []) {
        const option = parseJsonRecord(rawOption);
        const label = parseJsonString(option?.label);
        if (label) options.push({ label });
      }
      const selection = parseJsonRecord(question.selection);
      questions.push({
        id,
        header: parseJsonString(question.header) ?? 'Question',
        question: text,
        options,
        multi: parseJsonString(selection?.mode) === 'multiple',
      });
    }
    const requestId = `question:${userInputId}`;
    this.pendingQuestions.set(requestId, { userInputId, questions });
    const first = questions[0];
    const choices: HarnessRequestChoice[] = [];
    for (const option of first?.options ?? []) choices.push({ id: option.label, label: option.label });
    const unifiedRequest: HarnessRequest = {
      id: requestId,
      kind: 'question',
      createdAt: nowIso(this.now),
      title: first?.header ?? 'Question',
    };
    if (first?.question) unifiedRequest.message = first.question;
    if (choices.length > 0) unifiedRequest.choices = choices;
    if (this.activeTurn) unifiedRequest.turnId = this.activeTurn.canonicalTurnId;
    this.emit({ type: 'request.created', request: unifiedRequest });
  }

  private handleExit(info: HarnessJsonRpcExitInfo): void {
    if (this.closing) return;
    const error = errorEventPayload(
      new Error(info.error ?? `Muse process exited (code=${info.code ?? 'null'}, signal=${info.signal ?? 'null'})`),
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
    this.pendingPermissions.clear();
    this.pendingQuestions.clear();
    await this.process.close().catch(() => {});
  }
}

