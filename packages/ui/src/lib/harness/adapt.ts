import { z } from 'zod';
import {
  partIds,
  type AssistantMessage,
  type CompactionMessage,
  type FormField,
  type FormRequest,
  type JsonValue,
  type Message,
  type Metadata,
  type ModelRef,
  type Model,
  type Part,
  type PermissionRequest,
  type Provider,
  type ReasoningPart,
  type Session,
  type StructuredError,
  type TextPart,
  type TokenUsageInfo,
  type ToolInput,
  type ToolPart,
  type UserMessage,
} from '@/lib/opencode/model';
import type { HarnessJsonValue, HarnessSnapshot } from './types';

const HARNESS_SESSION_PREFIX = 'hses_';
const HARNESS_PROVIDER_PREFIX = 'harness:';

let harnessIntegrationEnabled = false;

export const enableHarnessIntegration = (): void => {
  harnessIntegrationEnabled = true;
};

export const isHarnessIntegrationEnabled = (): boolean => harnessIntegrationEnabled;

export const isHarnessSessionId = (id: string | null | undefined): boolean => (
  id !== null && id !== undefined && id.startsWith(HARNESS_SESSION_PREFIX)
);

export const createHarnessSessionId = (): string => {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${HARNESS_SESSION_PREFIX}${random.replaceAll('-', '')}`;
};

export const harnessProviderId = (harnessId: string): string => `${HARNESS_PROVIDER_PREFIX}${harnessId}`;

export const harnessIdFromProviderId = (providerID: string | null | undefined): string | null => (
  providerID && providerID.startsWith(HARNESS_PROVIDER_PREFIX)
    ? providerID.slice(HARNESS_PROVIDER_PREFIX.length)
    : null
);

export const isHarnessProviderId = (providerID: string | null | undefined): boolean => (
  harnessIdFromProviderId(providerID) !== null
);

export type HarnessSessionView = {
  id: string;
  harnessId: string;
  directory: string;
  title?: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  config: {
    model?: string | null;
    mode?: string | null;
    thinkingOption?: string | null;
  };
  lastError?: {
    code: string;
    message: string;
    diagnostic?: string;
  };
};

export type HarnessTimelineItemView = {
  id: string;
  type: string;
  text?: string;
  clientMessageId?: string;
  status?: string;
  callId?: string;
  name?: string;
  input?: HarnessJsonValue;
  output?: HarnessJsonValue;
  error?: string;
  message?: string;
  code?: string;
  summary?: string;
};

export type HarnessTimelineEntryView = {
  seq: number;
  turnId?: string;
  timestamp: string;
  item: HarnessTimelineItemView;
};

export type HarnessRequestView = {
  id: string;
  kind: string;
  createdAt: string;
  turnId?: string;
  title?: string;
  message?: string;
  tool?: { name?: string; input?: Record<string, HarnessJsonValue> };
  choices?: Array<{ id: string; label?: string; description?: string }>;
};

type HarnessProviderCatalog = {
  providers: Provider[];
  models: Model[];
};

type FormChoiceOption = {
  value: string;
  label: string;
  description?: string;
};

const jsonSchema = z.json();
const jsonRecordSchema = z.record(z.string(), jsonSchema);

const emptyTokens = (): TokenUsageInfo => ({
  input: 0,
  output: 0,
  reasoning: 0,
  cache: { read: 0, write: 0 },
});

const parseTimestamp = (value: string | null | undefined, fallback: number): number => {
  if (!value) return fallback;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const toJsonValue = (value: HarnessJsonValue | undefined): JsonValue => jsonSchema.parse(JSON.parse(JSON.stringify(value ?? null)));

const toRecord = (value: HarnessJsonValue | undefined): ToolInput => {
  const parsed = toJsonValue(value);
  const record = jsonRecordSchema.safeParse(parsed);
  return record.success ? record.data : { value: parsed };
};

const stringifyValue = (value: HarnessJsonValue | undefined): string => {
  if (value === undefined || value === null) return '';
  const text = z.string().safeParse(value);
  if (text.success) return text.data;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
};

const errorFromPayload = (error: { code: string; message: string }): StructuredError => ({
  type: error.code || 'error',
  message: error.message || 'Harness error',
});

export const adaptHarnessSession = (session: HarnessSessionView): Session => {
  const now = Date.now();
  const created = parseTimestamp(session.createdAt, now);
  const updated = parseTimestamp(session.updatedAt, created);
  const time: Session['time'] = { created, updated };
  if (session.status === 'running') time.busy = updated;
  else if (session.status === 'archived') time.archived = updated;
  else time.idle = updated;
  const adapted: Session = {
    id: session.id,
    projectID: '',
    directory: session.directory,
    title: session.title || session.harnessId,
    cost: 0,
    tokens: emptyTokens(),
    time,
  };
  if (session.config.model) {
    const model: ModelRef = {
      providerID: harnessProviderId(session.harnessId),
      id: session.config.model,
    };
    if (session.config.thinkingOption) model.variant = session.config.thinkingOption;
    adapted.model = model;
  }
  if (session.status === 'error' && session.lastError) {
    adapted.outcome = 'failed';
  }
  return adapted;
};

export type AdaptedHarnessConversation = {
  messages: Message[];
  partsByMessageId: Record<string, Part[]>;
};

const toolStateFor = (
  item: HarnessTimelineItemView,
  start: number,
  end: number,
): ToolPart['state'] => {
  const input = toRecord(item.input);
  const status = (item.status ?? '').toLowerCase();
  if (status === 'failed' || status === 'error') {
    const output = stringifyValue(item.output);
    const state: ToolPart['state'] = {
      status: 'error',
      input,
      error: item.error ?? output ?? 'Tool failed',
      time: { start, end },
    };
    if (output) state.output = output;
    return state;
  }
  if (status === 'completed' || status === 'done' || status === 'success') {
    return {
      status: 'completed',
      input,
      output: stringifyValue(item.output),
      time: { start, end },
    };
  }
  if (status === 'pending') {
    return { status: 'pending', input, raw: stringifyValue(item.input) };
  }
  const running: ToolPart['state'] = {
    status: 'running',
    input,
    time: { start },
  };
  if (item.output !== undefined) running.metadata = { output: toJsonValue(item.output) };
  return running;
};

export const adaptHarnessConversation = (
  session: HarnessSessionView,
  entries: readonly HarnessTimelineEntryView[],
): AdaptedHarnessConversation => {
  const sorted = [...entries].sort((left, right) => left.seq - right.seq);
  const createdFallback = parseTimestamp(session.createdAt, Date.now());
  const providerID = harnessProviderId(session.harnessId);
  const modelID = session.config.model ?? '';
  const agent = session.config.mode ?? '';
  let lastCreated = 0;
  const nextCreated = (value: string | undefined, fallback = createdFallback): number => {
    const parsed = parseTimestamp(value, fallback);
    const next = Math.max(parsed, lastCreated + 1);
    lastCreated = next;
    return next;
  };

  type AssistantRecord = {
    kind: 'assistant';
    id: string;
    created: number;
    lastAt: number;
    parts: Part[];
    hasText: boolean;
    error?: StructuredError;
  };
  type ConversationRecord =
    | { kind: 'user'; message: UserMessage; parts: Part[] }
    | AssistantRecord
    | { kind: 'compaction'; message: CompactionMessage };

  const records: ConversationRecord[] = [];
  const toolStarts = new Map<string, number>();
  let currentAssistant: AssistantRecord | null = null;

  const ensureAssistant = (entry: HarnessTimelineEntryView): AssistantRecord => {
    if (currentAssistant) return currentAssistant;
    const created = nextCreated(entry.timestamp);
    const turnPart = entry.turnId ? `:${entry.turnId}` : '';
    currentAssistant = {
      kind: 'assistant',
      id: `harness-assistant:${session.id}${turnPart}:${entry.seq}`,
      created,
      lastAt: created,
      parts: [],
      hasText: false,
    };
    records.push(currentAssistant);
    return currentAssistant;
  };

  const appendPart = (record: AssistantRecord, part: Part) => {
    const existing = record.parts.findIndex((candidate) => candidate.id === part.id);
    if (existing >= 0) record.parts[existing] = part;
    else record.parts.push(part);
  };

  for (const entry of sorted) {
    const item = entry.item;
    const eventAt = parseTimestamp(entry.timestamp, createdFallback);
    switch (item.type) {
      case 'user_message': {
        currentAssistant = null;
        const id = item.clientMessageId || item.id;
        const created = nextCreated(entry.timestamp);
        const message: UserMessage = {
          id,
          sessionID: session.id,
          role: 'user',
          time: { created },
        };
        const parts: Part[] = [];
        if ((item.text ?? '').length > 0) {
          parts.push({
            id: partIds.userText(id),
            sessionID: session.id,
            messageID: id,
            type: 'text',
            text: item.text ?? '',
            time: { start: created },
          });
        }
        records.push({ kind: 'user', message, parts });
        break;
      }
      case 'assistant_message':
      case 'reasoning':
      case 'tool_call': {
        const active = ensureAssistant(entry);
        if (eventAt > active.lastAt) active.lastAt = eventAt;
        if (item.type === 'assistant_message') {
          active.hasText ||= Boolean(item.text && item.text.length > 0);
          const part: TextPart = {
            id: `harness-part:${item.id}`,
            sessionID: session.id,
            messageID: active.id,
            type: 'text',
            text: item.text ?? '',
            time: { start: active.created },
          };
          appendPart(active, part);
        } else if (item.type === 'reasoning') {
          const part: ReasoningPart = {
            id: `harness-part:${item.id}`,
            sessionID: session.id,
            messageID: active.id,
            type: 'reasoning',
            text: item.text ?? '',
            time: { start: active.created },
          };
          appendPart(active, part);
        } else {
          const callID = item.callId ?? item.id;
          const start = toolStarts.get(callID) ?? eventAt;
          if (!toolStarts.has(callID)) toolStarts.set(callID, eventAt);
          const part: ToolPart = {
            id: `harness-part:${item.id}`,
            sessionID: session.id,
            messageID: active.id,
            type: 'tool',
            callID,
            tool: item.name ?? 'tool',
            state: toolStateFor(item, start, eventAt),
          };
          appendPart(active, part);
        }
        break;
      }
      case 'error': {
        const active = ensureAssistant(entry);
        active.error = {
          type: item.code ?? 'error',
          message: item.message ?? item.text ?? 'Harness error',
        };
        if (eventAt > active.lastAt) active.lastAt = eventAt;
        break;
      }
      case 'compaction': {
        currentAssistant = null;
        const created = nextCreated(entry.timestamp);
        const message: CompactionMessage = {
          id: item.id,
          sessionID: session.id,
          role: 'compaction',
          time: { created },
          status: item.status === 'running' ? 'running' : item.status === 'failed' ? 'failed' : 'completed',
          reason: 'auto',
          summary: item.summary ?? '',
        };
        records.push({ kind: 'compaction', message });
        break;
      }
      default:
        break;
    }
  }

  const messages: Message[] = [];
  const partsByMessageId: Record<string, Part[]> = {};
  records.forEach((record, index) => {
    if (record.kind === 'user' || record.kind === 'compaction') {
      messages.push(record.message);
      partsByMessageId[record.message.id] = record.kind === 'user' ? record.parts : [];
      return;
    }
    const isLast = index === records.length - 1;
    const liveTail = session.status === 'running' && isLast && record.error === undefined;
    const error = record.error
      ?? (isLast && session.status === 'error' && session.lastError ? errorFromPayload(session.lastError) : undefined);
    const message: AssistantMessage = {
      id: record.id,
      sessionID: session.id,
      role: 'assistant',
      time: liveTail
        ? { created: record.created }
        : { created: record.created, completed: Math.max(record.lastAt, record.created) },
      agent,
      providerID,
      modelID,
    };
    if (session.config.thinkingOption) message.variant = session.config.thinkingOption;
    if (!liveTail) message.finish = record.hasText ? 'stop' : 'tool-calls';
    if (error) message.error = error;
    messages.push(message);
    partsByMessageId[message.id] = record.parts;
  });

  return { messages, partsByMessageId };
};

export const toFormRequest = (sessionId: string, request: HarnessRequestView): FormRequest => {
  const title = request.title?.trim() || 'Input needed';
  const fieldTitle = request.message?.trim() || title;
  const field: FormField = {
    key: 'answer',
    type: 'string',
    title: fieldTitle,
    required: true,
  };
  if (request.choices && request.choices.length > 0) {
    field.options = request.choices.map((choice): FormChoiceOption => {
      const option: FormChoiceOption = { value: choice.id, label: choice.label ?? choice.id };
      if (choice.description) option.description = choice.description;
      return option;
    });
  }
  const metadata: Metadata = { harnessKind: request.kind };
  if (request.turnId) metadata.turnId = request.turnId;
  return {
    id: request.id,
    sessionID: sessionId,
    title,
    metadata,
    fields: [field],
  };
};

export const toPermissionRequest = (sessionId: string, request: HarnessRequestView): PermissionRequest => {
  const permission: PermissionRequest = {
    id: request.id,
    sessionID: sessionId,
    action: request.tool?.name ?? request.kind ?? 'tool',
    resources: [],
    metadata: toRecord(request.tool?.input),
  };
  if (request.message) permission.message = request.message;
  if (request.title) {
    const metadata: Metadata = { ...permission.metadata };
    metadata.title = request.title;
    permission.metadata = metadata;
  }
  return permission;
};

export const buildHarnessProviderCatalog = (snapshots: readonly HarnessSnapshot[]): HarnessProviderCatalog => {
  const providers: Provider[] = [];
  const models: Model[] = [];
  for (const snapshot of snapshots) {
    if (!snapshot.enabled || snapshot.status !== 'ready' || !snapshot.catalog) continue;
    const catalogModels = snapshot.catalog.models.filter((model) => model.isSelectable !== false);
    if (catalogModels.length === 0) continue;
    const providerID = harnessProviderId(snapshot.id);
    providers.push({
      id: providerID,
      name: snapshot.label,
      activation: 'enabled',
      package: `harness:${snapshot.id}`,
    });
    for (const model of catalogModels) {
      const thinkingOptions = model.thinkingOptions && model.thinkingOptions.length > 0
        ? model.thinkingOptions
        : snapshot.catalog.thinkingOptions;
      const inputModalities = Array.isArray(model.inputModalities) && model.inputModalities.length > 0
        ? Array.from(new Set(['text', ...model.inputModalities.filter((entry) => entry.length > 0)]))
        : ['text'];
      models.push({
        id: model.id,
        modelID: model.id,
        providerID,
        name: model.label || model.id,
        family: snapshot.label,
        type: 'chat',
        capabilities: {
          tools: snapshot.capabilities.supportsToolInvocations,
          input: inputModalities,
          output: ['text'],
        },
        variants: thinkingOptions.map((option) => ({ id: option.id })),
        time: { released: 0 },
        cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
        status: 'active',
        enabled: true,
        limit: {
          context: model.contextWindowMaxTokens && model.contextWindowMaxTokens > 0 ? model.contextWindowMaxTokens : 0,
          output: model.maxOutputTokens && model.maxOutputTokens > 0 ? model.maxOutputTokens : 0,
        },
      });
    }
  }
  return { providers, models };
};
