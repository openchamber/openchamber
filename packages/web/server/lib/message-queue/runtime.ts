import { z } from 'zod';
import { isRecord, isString } from '../shared/object-guards.js';
import { createHubSubscription } from '../event-stream/hub-subscription.js';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { createSessionKnowledgeRuntime } from '../session-knowledge/runtime.js';
import type { createRoutingRuntime } from '../routing/runtime.js';
import type { ScheduledTaskProvenance, createExistingSessionTasks } from '../scheduled-tasks/existing-session.js';
import type { ScheduledTaskInput, ScheduledTaskStatus } from '../projects/contracts.js';
import type { RoutingModelRef } from '../routing/contracts.js';
import { createMessageId } from '../dispatch-results/runtime.js';
import { assertPromptResponse } from '../opencode/prompt-response.js';
import { unwrapOpenCodeResponse } from '../opencode/response-envelope.js';
import { attachmentHint } from '../routing/runtime.js';
import { buildGoalIntroText, createSessionGoal } from '../session-goal/create.js';
import { attachmentWireName, parseAttachment, toPublicAttachment, type PublicQueuedAttachment, type QueuedAttachment } from './attachments.js';
import { createQueuedSkills, parseQueuedSkills, parseSkillInstructions, type SkillInstruction } from './skills.js';
import { parseScheduledProvenance, scheduledPromptMetadata } from './scheduled-provenance.js';
import { resolveQueuedSlashCommand } from './slash-command.js';
import { parseSendConfig, switchesQueuedModel, type QueueSendConfig } from './send-config.js';
import { isClientKey, parseClientKey, settledHandle, withSettled, type SettledKeys } from './enqueue-cancels.js';
import { createQueueFile, isValidSessionId } from './queue-file.js';
import { alreadyReceived, createSendOnce, isGatewayStatus, isNeverConnected, sendByHand, toContextMessages } from './send-once.js';
import { createSendFailures, failureMessage } from './send-failures.js';
import { createScheduledSends } from './scheduled-sends.js';
import { dispatchQueuedCompact, parseQueuedCompact, publicQueuedCompactFields, restoredQueuedCompactState, UnconfirmedCompactError, type QueuedCompactFields, type QueuedCompactState } from './queued-compact.js';

const MAX_SESSIONS = 50;
const MAX_ITEMS_PER_SESSION = 20;
const CONTENT_CHAR_LIMIT = 200_000;

const DISPATCH_QUIET_MS = 500;
const ABORT_HOLD_MS = 2_000;
const FETCH_TIMEOUT_MS = 15_000;
const MESSAGE_TAIL_LIMIT = 2;

const CONTEXT_PART_KINDS = new Set(['context', 'instruction', 'synthetic']);
const MESSAGE_ID_PATTERN = /^msg_[A-Za-z0-9]{8,64}$/;

export interface QueuedGoal {
  tokenBudget: number | null;
  objective?: string;
}

export type QueuedContextPart =
  | { kind: 'context'; text: string; metadata: QueueRecord; instructions?: string }
  | { kind: 'instruction' | 'synthetic'; text: string; id?: string; metadata?: never };

export interface QueuedItemInput extends QueuedCompactFields {
  content: string;
  text: string;
  agentMention?: string;
  skills?: string[];
  attachments: QueuedAttachment[];
  context: QueuedContextPart[];
  contextPreview?: string;
  sendConfig: QueueSendConfig;
  goal?: QueuedGoal;
  scheduledTask?: ScheduledTaskProvenance;
}

export interface QueuedItem extends QueuedItemInput, QueuedCompactState {
  id: string;
  createdAt: number;
  clientKey?: string;
  syntheticIds?: string[];
  skillInstructions?: SkillInstruction[];
  promptId?: string;
  unanswered?: boolean;
}

export interface PublicQueuedItem extends Omit<QueuedItem, 'promptId' | 'context' | 'syntheticIds' | 'skillInstructions' | 'actionId' | 'attachments'> {
  attachments: PublicQueuedAttachment[];
}

export interface SessionQueue {
  directory: string;
  items: QueuedItem[];
}

export interface MessageQueueOptions {
  globalEventHub: Pick<GlobalMessageStreamHub, 'subscribeEvent' | 'subscribeStatus'> & Partial<Pick<GlobalMessageStreamHub, 'isConnected'>>;
  buildOpenCodeUrl: (route: string, query: string) => string | URL;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  sessionKnowledgeRuntime?: Pick<ReturnType<typeof createSessionKnowledgeRuntime>, 'sync'> | null;
  broadcastGlobalUiEvent?: (event: { type: 'openchamber:message-queue.updated'; properties: { revision: number; session: MessageQueueSessionSnapshot } }) => void;
  onPromptSent?: (sessionId: string) => void;
  beforeScheduledTaskSend?: ReturnType<typeof createExistingSessionTasks>['beforeSend'];
  validateScheduledTaskTarget?: ReturnType<typeof createExistingSessionTasks>['validateTarget'];
  onScheduledTaskResult?: ReturnType<typeof createExistingSessionTasks>['result'];
  resolveAutoSelection?: ReturnType<typeof createRoutingRuntime>['resolveAutoSelection'] | null;
  persistSessionGoal?: Parameters<typeof createSessionGoal>[0]['persistSessionGoal'];
  isDeliveryHeld?: (sessionId: string) => boolean;
  deliveryHoldReady?: Promise<unknown>;
  dataDir: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  dispatchQuietMs?: number;
  abortHoldMs?: number;
  retryDelayMs?: (failures: number) => number;
  scheduledMaxAttempts?: number;
}

export interface MessageQueueSessionSnapshot {
  sessionId: string;
  directory: string;
  items: PublicQueuedItem[];
  sendingId: string | null;
}

const textSchema = z.unknown().transform((value) => isString(value) ? value : '');
const asNonEmptyString = z.unknown().transform((value) => isString(value) && value.trim() ? value.trim() : '').parse;
const asText = textSchema.parse;
const recordSchema = z.unknown().transform((value) => isRecord(value) ? value : null);
const asRecord = recordSchema.parse;
export type QueueRecord = NonNullable<z.output<typeof recordSchema>>;
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const listSchema = z.unknown().transform((value) => isList(value) ? value : null);
const asList = listSchema.parse;
const isFiniteNumber = (value: unknown): value is number => Number.isFinite(value);
const asCount = z.unknown().transform((value) => isFiniteNumber(value) && value >= 0 ? Math.floor(value) : null).parse;
export const hasReadableFields = (value: unknown): value is { agent?: unknown; message?: unknown; status?: unknown; statusCode?: unknown } => value !== null && value !== undefined;
export const isInteger = (value: unknown): value is number => Number.isInteger(value);
const isScheduledItem = (item: QueuedItem): item is QueuedItem & { scheduledTask: ScheduledTaskProvenance } => Boolean(item.scheduledTask);

interface QueueModel {
  id: string | undefined;
  providerID: string | undefined;
  variant?: string;
}

type PromptFile = {
  uri: string;
  name?: string;
};

interface CommandBody {
  name: string;
  text: string;
  files?: PromptFile[];
}

const hasSelectedModel = (model: QueueModel): model is QueueModel & RoutingModelRef => Boolean(model.providerID && model.id);

const httpError = (message: string, status: number) => Object.assign(new Error(message), { status });

const goalSchema = z.unknown().transform((value): QueuedGoal | null => {
  if (value === undefined) return null;
  const raw = asRecord(value);
  if (!raw) throw new TypeError('invalid goal');
  const tokenBudget = raw.tokenBudget ?? null;
  if (tokenBudget !== null && !(isInteger(tokenBudget) && tokenBudget > 0)) throw new TypeError('invalid goal tokenBudget');
  const goal: QueuedGoal = { tokenBudget };
  const objective = asNonEmptyString(raw.objective);
  if (objective) goal.objective = objective;
  return goal;
});
const parseGoal = goalSchema.parse;

const isContextKind = (value: unknown): value is QueuedContextPart['kind'] => isString(value) && CONTEXT_PART_KINDS.has(value);

const contextPartSchema = z.unknown().transform((value): QueuedContextPart | null => {
  const raw = asRecord(value);
  if (!raw || !isContextKind(raw.kind)) return null;
  const text = asText(raw.text);
  if (raw.kind !== 'context') return raw.kind === 'synthetic' && MESSAGE_ID_PATTERN.test(asText(raw.id)) ? { kind: raw.kind, text, id: asText(raw.id) } : { kind: raw.kind, text };
  const metadata = asRecord(raw.metadata);
  if (!metadata) return null;
  const part: QueuedContextPart = { kind: 'context', text, metadata };
  const instructions = asNonEmptyString(raw.instructions);
  if (instructions) part.instructions = instructions;
  return part;
});
const parseContextPart = contextPartSchema.parse;

const queuedItemInputSchema = z.unknown().transform((value): QueuedItemInput => {
  const raw = asRecord(value);
  if (!raw) throw new TypeError('item is required');
  const content = asText(raw.content).replace(/^\n+|\n+$/g, '');
  if (content.length > CONTENT_CHAR_LIMIT) throw new TypeError('item content is too long');
  const text = raw.text === undefined ? content : asText(raw.text);
  const attachments = (asList(raw.attachments) ?? []).map((entry) => parseAttachment(entry));
  if (!attachments.every((attachment) => attachment !== null)) throw new TypeError('invalid attachment');
  const context = (asList(raw.context) ?? []).map((entry) => parseContextPart(entry));
  if (!context.every((part) => part !== null)) throw new TypeError('invalid context part');
  const sendConfig = parseSendConfig(raw.sendConfig);
  const provenance = parseScheduledProvenance(raw.scheduledTask);
  const compactAction = parseQueuedCompact(asText(raw.action), asText(raw.actionSelection), sendConfig, attachments.length > 0 || context.length > 0 || Boolean(provenance) || raw.goal !== undefined);
  if (!text.trim() && attachments.length === 0 && context.length === 0 && !compactAction.action) throw new TypeError('item needs text, attachments, or context');
  if (!sendConfig && !provenance && !compactAction.action) throw new TypeError('item sendConfig with providerID and modelID is required');
  const goal = parseGoal(raw.goal);
  if (goal && !text.trim()) throw new TypeError('a goal needs message text');
  const item: Omit<QueuedItemInput, 'attachments' | 'context' | 'sendConfig'> & Partial<Pick<QueuedItemInput, 'attachments' | 'context' | 'sendConfig'>> = { content, text, ...compactAction };
  const agentMention = asNonEmptyString(raw.agentMention);
  if (agentMention) item.agentMention = agentMention;
  const skills = parseQueuedSkills(raw.skills);
  if (skills.length > 0) item.skills = skills;
  item.attachments = attachments;
  item.context = context;
  const contextPreview = asNonEmptyString(raw.contextPreview).slice(0, 103);
  if (contextPreview) item.contextPreview = contextPreview;
  item.sendConfig = sendConfig ?? {};
  if (goal) item.goal = goal;
  if (provenance) {
    item.scheduledTask = provenance;
    const agent = asNonEmptyString(hasReadableFields(raw.sendConfig) ? raw.sendConfig.agent : undefined);
    if (agent) item.sendConfig.agent = agent;
  }
  return Object.assign(item, { attachments: item.attachments, context: item.context, sendConfig: item.sendConfig });
});
export const parseQueuedItemInput = queuedItemInputSchema.parse;

const storedItemSchema = z.unknown().transform((value): QueuedItem | null => {
  const raw = asRecord(value);
  const id = raw ? asNonEmptyString(raw.id) : '';
  if (!raw || !id) return null;
  try {
    const item: QueuedItem = { id, createdAt: asCount(raw.createdAt) ?? Date.now(), ...parseQueuedItemInput(raw), ...restoredQueuedCompactState(asText(raw.actionId)) };
    if (isClientKey(asText(raw.clientKey))) item.clientKey = asText(raw.clientKey);
    const syntheticIds = asList(raw.syntheticIds) ?? [];
    if (syntheticIds.length > 0 && syntheticIds.every((entry): entry is string => MESSAGE_ID_PATTERN.test(asText(entry)))) item.syntheticIds = syntheticIds;
    const skillInstructions = parseSkillInstructions(raw.skillInstructions).filter((instruction) => MESSAGE_ID_PATTERN.test(instruction.id));
    if (skillInstructions.length > 0) item.skillInstructions = skillInstructions;
    if (MESSAGE_ID_PATTERN.test(asText(raw.promptId))) item.promptId = asText(raw.promptId);
    if (raw.unanswered === true) item.unanswered = true;
    return item;
  } catch {
    return null;
  }
});

const toPublicItem = (item: QueuedItem) => {
  const publicItem: Omit<PublicQueuedItem, 'attachments' | 'sendConfig'> & Partial<Pick<PublicQueuedItem, 'attachments' | 'sendConfig'>> = { id: item.id, createdAt: item.createdAt, content: item.content, text: item.text, ...publicQueuedCompactFields(item) };
  if (item.clientKey) publicItem.clientKey = item.clientKey;
  if (item.agentMention) publicItem.agentMention = item.agentMention;
  if (item.skills) publicItem.skills = [...item.skills];
  publicItem.attachments = item.attachments.map(toPublicAttachment);
  const contextPreview = item.contextPreview || item.context
    .filter((part) => part.kind !== 'instruction')
    .map((part) => asNonEmptyString(asRecord(part.metadata?.openchamberContext)?.text) || part.text.trim())
    .find(Boolean);
  if (contextPreview) {
    const [firstLine = ''] = contextPreview.split('\n', 1);
    publicItem.contextPreview = firstLine.slice(0, 100)
      + (contextPreview.length > firstLine.length || firstLine.length > 100 ? '...' : '');
  }
  publicItem.sendConfig = { ...item.sendConfig };
  if (item.goal) publicItem.goal = { ...item.goal };
  if (item.scheduledTask) publicItem.scheduledTask = { projectId: item.scheduledTask.projectId, taskId: item.scheduledTask.taskId };
  if (item.unanswered) publicItem.unanswered = true;
  return Object.assign(publicItem, { attachments: publicItem.attachments, sendConfig: publicItem.sendConfig });
};

const extractSessionStatus = (payload: QueueRecord) => {
  if (payload.type !== 'session.status') return null;
  const properties = asRecord(payload.properties) ?? {};
  const status = asRecord(properties.status) ?? {};
  const info = asRecord(properties.info) ?? {};
  const sessionId = asNonEmptyString(properties.sessionID);
  const type = asNonEmptyString(status.type) || asNonEmptyString(info.type);
  if (!sessionId || !type) return null;
  return { sessionId, type };
};

const extractAssistantMessageUpdate = (payload: QueueRecord) => {
  if (payload.type !== 'message.updated') return null;
  const info = asRecord(asRecord(payload.properties)?.info);
  if (!info || info.role !== 'assistant') return null;
  const sessionId = asNonEmptyString(info.sessionID);
  if (!sessionId) return null;
  return {
    sessionId,
    completed: asCount(asRecord(info.time)?.completed) !== null,
  };
};

const extractAbortedSessionId = (payload: QueueRecord) => {
  if (payload.type !== 'session.idle') return null;
  const properties = asRecord(payload.properties) ?? {};
  if (properties.aborted !== true) return null;
  return asNonEmptyString(properties.sessionID);
};

const extractDeletedSessionId = (payload: QueueRecord) => {
  if (payload.type !== 'session.deleted') return null;
  const properties = asRecord(payload.properties) ?? {};
  return asNonEmptyString(asRecord(properties.info)?.id) || asNonEmptyString(properties.sessionID) || null;
};

const extractSessionDirectoryUpdate = (payload: QueueRecord) => {
  if (payload.type !== 'session.updated') return null;
  const properties = asRecord(payload.properties) ?? {};
  const info = asRecord(properties.info) ?? {};
  const sessionId = asNonEmptyString(info.id) || asNonEmptyString(properties.sessionID);
  const directory = asNonEmptyString(info.directory);
  const projectID = asNonEmptyString(info.projectID);
  return sessionId && directory && projectID ? { sessionId, directory } : null;
};

export function createMessageQueueRuntime({
  globalEventHub,
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  sessionKnowledgeRuntime = null,
  broadcastGlobalUiEvent,
  onPromptSent,
  beforeScheduledTaskSend,
  validateScheduledTaskTarget,
  onScheduledTaskResult,
  resolveAutoSelection = null,
  persistSessionGoal = null,
  isDeliveryHeld = () => false,
  deliveryHoldReady = Promise.resolve(),
  dataDir,
  fetchImpl = fetch,
  now = Date.now,
  dispatchQuietMs = DISPATCH_QUIET_MS,
  abortHoldMs = ABORT_HOLD_MS,
  retryDelayMs,
  scheduledMaxAttempts,
}: MessageQueueOptions) {
  const file = createQueueFile({ dataDir, now, itemSchema: storedItemSchema });
  const queues = new Map<string, SessionQueue>();
  let settled: SettledKeys = new Map();
  let revision = 0;
  let loadPromise: Promise<void> | null = null;
  let stopped = false;
  const hub = createHubSubscription();
  const isOpenCodeConnected = () => globalEventHub.isConnected?.() ?? true;

  const runtimeStartedAt = now();

  const sending = new Map<string, string>();
  const turnEndedWhileSending = new Set<string>();
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  const failures = createSendFailures({ now, retryDelayMs, scheduledMaxAttempts });
  const abortedAt = new Map<string, number>();
  const directories = new Map<string, string | undefined>();
  const scheduledSends = createScheduledSends(beforeScheduledTaskSend, Boolean(resolveAutoSelection));

  const load = () => {
    if (!loadPromise) {
      loadPromise = file.read()
        .then((stored) => {
          for (const [sessionId, entry] of stored.queues) queues.set(sessionId, entry);
          settled = stored.settled;
          revision = Math.max(revision, stored.revision, now());
        })
        .catch((error) => {
          loadPromise = null;
          throw error;
        });
    }
    return loadPromise;
  };

  const { locked, write } = file;
  const persist = () => locked(() => write({ queues, settled, revision }));
  const sendOnce = createSendOnce(persist);

  const sessionSnapshot = (sessionId: string): MessageQueueSessionSnapshot => {
    const queue = queues.get(sessionId);
    return {
      sessionId,
      directory: queue?.directory ?? directories.get(sessionId) ?? '',
      items: (queue?.items ?? []).map((item) => toPublicItem(item.id === sending.get(sessionId) ? { ...item, unanswered: false } : item)),
      sendingId: sending.get(sessionId) ?? null,
    };
  };

  const snapshot = () => ({
    revision,
    sessions: Array.from(queues.keys()).map(sessionSnapshot),
  });

  const broadcast = (sessionId: string) => {
    broadcastGlobalUiEvent?.({
      type: 'openchamber:message-queue.updated',
      properties: { revision, session: sessionSnapshot(sessionId) },
    });
  };

  const reportScheduledResult = (item: QueuedItem, status: ScheduledTaskStatus, cause?: unknown) => {
    if (!isScheduledItem(item)) return;
    Promise.resolve().then(() => onScheduledTaskResult?.(item.scheduledTask, status, cause))
      .catch((failure) => console.warn('[message-queue] scheduled task state write failed:', failure?.message ?? failure));
  };

  const setQueueItems = (sessionId: string, directory: string | undefined, items: QueuedItem[], status: ScheduledTaskStatus = 'cancelled', cause?: unknown) => {
    for (const item of queues.get(sessionId)?.items ?? []) {
      if (item.scheduledTask && !items.some((entry) => entry.id === item.id)) reportScheduledResult(item, status, cause);
    }
    directories.set(sessionId, directory);
    if (items.length === 0) {
      queues.delete(sessionId);
      return;
    }
    if (directory === undefined) throw new Error('Message queue directory is missing');
    queues.set(sessionId, { directory, items });
  };

  const change = async (sessionId: string, directory: string | undefined, items: QueuedItem[], { status = 'cancelled', cause, happened = false }: { status?: ScheduledTaskStatus; cause?: unknown; happened?: boolean } = {}) => {
    const gone = (queues.get(sessionId)?.items ?? []).filter((item) => !items.some((entry) => entry.id === item.id));
    const next = { queues: new Map(queues), settled: withSettled(settled, sessionId, gone.map((item) => item.clientKey), status === 'sent' ? 'delivered' : 'removed'), revision: revision + 1 };
    if (items.length === 0 || directory === undefined) next.queues.delete(sessionId);
    else next.queues.set(sessionId, { directory, items });
    await write(next).catch((error) => {
      if (!happened) throw error;
    });
    ({ settled, revision } = next);
    setQueueItems(sessionId, directory, items, status, cause);
    broadcast(sessionId);
    return { revision, session: sessionSnapshot(sessionId) };
  };

  const openCodeFetch = async (fetchPath: string, { directory, method = 'GET', body, query, onLost }: { directory?: string | undefined; method?: string; body?: object; query?: Record<string, string>; onLost?: () => void } = {}) => {
    const base = buildOpenCodeUrl(fetchPath, '');
    const params = new URLSearchParams(query || {});
    if (directory) params.set('directory', directory);
    const search = params.toString();
    const headers: ReturnType<MessageQueueOptions['getOpenCodeAuthHeaders']> = { Accept: 'application/json', ...getOpenCodeAuthHeaders() };
    const init: RequestInit = { method, headers, signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) };
    if (body) {
      headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const response = await fetchImpl(search ? `${base}?${search}` : base, init).catch((error) => {
      if (!isNeverConnected(error)) onLost?.();
      throw error;
    });
    if (!response.ok) {
      if (isGatewayStatus(response.status)) onLost?.();
      const detail = await response.text().catch(() => '');
      throw httpError(`OpenCode ${method} ${fetchPath} failed with ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`, response.status);
    }
    if (method === 'POST') {
      await assertPromptResponse(response, 'OpenCode dispatch');
    }
    return unwrapOpenCodeResponse(await response.json().catch(() => null));
  };

  const isSessionIdle = async (sessionId: string, directory: string | undefined) => {
    const body = asRecord(await openCodeFetch('/api/session/active').catch(() => null));
    const statuses = asRecord(body && 'data' in body ? body.data : body);
    if (!statuses) return null;
    if (asRecord(statuses[sessionId])) return false;
    const page = await openCodeFetch(`/api/session/${encodeURIComponent(sessionId)}/message`, {
      directory,
      query: { limit: String(MESSAGE_TAIL_LIMIT) },
    }).catch(() => null);
    const messages = asList(asRecord(page)?.data);
    if (!messages) return null;
    const last = asRecord(messages[0]);
    const lastTime = asRecord(last?.time);
    if (last?.type === 'assistant' && asCount(lastTime?.completed) === null) {
      const created = asCount(lastTime?.created);
      if (created === null || created >= runtimeStartedAt) return false;
      console.log(`[message-queue] ignoring pre-boot unfinished tail for ${sessionId}`);
    }
    return true;
  };

  const resolveSlashCommand = (text: string, directory: string | undefined) =>
    resolveQueuedSlashCommand(text, directory, openCodeFetch);

  const queuedSkills = createQueuedSkills({ openCodeFetch, persist, now });

  const toPromptFile = (attachment: QueuedAttachment): PromptFile => {
    const name = attachmentWireName(attachment);
    return name ? { uri: attachment.dataUrl, name } : { uri: attachment.dataUrl };
  };

  const ensureSyntheticIds = async (item: QueuedItem, count: number) => {
    if (item.syntheticIds?.length === count) return;
    const firstAt = now() - count + 1;
    item.syntheticIds = Array.from({ length: count }, (_, index) => createMessageId(firstAt + index));
    try {
      await persist();
    } catch (error) {
      delete item.syntheticIds;
      throw error;
    }
  };

  const readFrom = (directory: string) => (route: string) => openCodeFetch(route, { directory });

  const sendItem = async (sessionId: string, directory: string, item: QueuedItem, byUser = false): Promise<{ admittedEarlier: boolean } | undefined> => {
    const abortedBefore = abortedAt.get(sessionId);
    if (item.action) return dispatchQueuedCompact({ item, sessionId, now, persist, request: (route, body) => openCodeFetch(route, body ? { directory, method: 'POST', body } : { directory }) });
    if (await sendOnce.admitted(sessionId, item, readFrom(directory), byUser)) return { admittedEarlier: true };
    const { providerID, modelID, variant } = item.sendConfig;
    let agent = item.sendConfig.agent;
    let model: QueueModel = { id: modelID, providerID };
    if (variant) model.variant = variant;
    const promptFiles = item.attachments.map(toPromptFile);
    const synthetics = [
      ...item.context.flatMap(toContextMessages),
      ...(item.goal ? [{ text: buildGoalIntroText(item.goal.tokenBudget), resume: false }] : []),
    ];

    const routed = hasSelectedModel(model) ? await resolveAutoSelection?.({
      sessionId,
      directory,
      model,
      agent,
      requestText: `${item.text}${attachmentHint({ files: promptFiles })}`.trim(),
      checkAgent: isScheduledItem(item) ? (sent) => scheduledSends.check(sessionId, directory, item, sent) : undefined,
    }) : null;
    if (routed) {
      model = routed.model;
      agent = routed.agent ?? agent;
    }
    scheduledSends.assertNotCancelled(item);

    if (switchesQueuedModel(item.sendConfig, Boolean(routed), Boolean(item.scheduledTask))) await openCodeFetch(`/api/session/${encodeURIComponent(sessionId)}/model`, {
      directory,
      method: 'POST',
      body: { model },
    });
    if (agent && (!item.sendConfig.keepSessionAgent || (routed?.agent && routed.agent !== item.sendConfig.agent))) {
      await openCodeFetch(`/api/session/${encodeURIComponent(sessionId)}/agent`, {
        directory,
        method: 'POST',
        body: { agent },
      });
    }

    const command = item.unanswered ? null : await resolveSlashCommand(item.text, directory);
    const skills = await queuedSkills.prepare(sessionId, directory, item, Boolean(command), async () => {
      const session = asRecord(await openCodeFetch(`/api/session/${encodeURIComponent(sessionId)}`, { directory }));
      if (!session) throw new Error(`OpenCode returned no record for session ${sessionId}`);
      if (session.revert) await openCodeFetch(`/api/session/${encodeURIComponent(sessionId)}/revert/commit`, { directory, method: 'POST' });
    });

    if (sessionKnowledgeRuntime) await sessionKnowledgeRuntime.sync(sessionId, directory);

    if (synthetics.length > 0) await ensureSyntheticIds(item, synthetics.length);
    if (synthetics.length > 0) await skills.commitStagedRevert();

    if (item.goal) {
      await createSessionGoal({
        persistSessionGoal,
        sessionID: sessionId,
        directory,
        objective: item.goal.objective || item.text,
        tokenBudget: item.goal.tokenBudget,
        providerID: model.providerID,
        modelID: model.id,
        onWarning: (message: string, cause: unknown) => console.warn(`[message-queue] ${message}:`, (hasReadableFields(cause) ? cause.message : undefined) || cause),
      });
    }

    for (const [index, synthetic] of synthetics.entries()) {
      if (!item.syntheticIds) throw new Error('Queued synthetic IDs are missing');
      await openCodeFetch(`/api/session/${encodeURIComponent(sessionId)}/synthetic`, {
        directory,
        method: 'POST',
        body: { id: item.syntheticIds[index], ...synthetic },
      });
    }
    await skills.admitUnresolved();
    scheduledSends.assertNotCancelled(item);

    if (command) {
      const body: CommandBody = { name: command.name, text: command.arguments };
      if (promptFiles.length > 0) body.files = promptFiles;
      await openCodeFetch(`/api/session/${encodeURIComponent(sessionId)}/command`, {
        directory,
        method: 'POST',
        body,
      });
    } else {
      item.promptId ??= createMessageId(now());
      await skills.sendPrompt(item.text, promptFiles, item.agentMention, item.scheduledTask && scheduledPromptMetadata(item.scheduledTask), item.promptId, (request) => sendOnce.post(item, (onLost) => {
        scheduledSends.assertNotCancelled(item);
        if (stopped || abortedAt.get(sessionId) !== abortedBefore) throw new Error('Stopped before the message was sent');
        return request(onLost);
      }));
    }
  };

  const clearTimer = (sessionId: string) => {
    const existing = timers.get(sessionId);
    if (existing) {
      clearTimeout(existing);
      timers.delete(sessionId);
    }
  };

  const armDispatch = (sessionId: string, delayMs = dispatchQuietMs) => {
    if (stopped || !queues.has(sessionId) || !isOpenCodeConnected()) return;
    clearTimer(sessionId);
    const timer = setTimeout(() => {
      timers.delete(sessionId);
      tick(sessionId).catch((error) => {
        console.warn('[message-queue] dispatch tick failed:', error?.message ?? error);
      });
    }, Math.max(0, delayMs));
    timer.unref?.();
    timers.set(sessionId, timer);
  };

  const settleItem = (sessionId: string, item: QueuedItem, status: ScheduledTaskStatus, cause?: string) => locked(async () => {
    if (sending.get(sessionId) === item.id) sending.delete(sessionId);
    const after = queues.get(sessionId);
    await change(sessionId, after?.directory ?? directories.get(sessionId), after?.items.filter((entry) => entry.id !== item.id) ?? [], { status, cause, happened: true });
  });

  const dropFailedItem = async (sessionId: string, item: QueuedItem, message: string) => {
    await settleItem(sessionId, item, 'failed', message);
    failures.clear(sessionId);
    armDispatch(sessionId);
  };

  const retryAfterFailure = (sessionId: string, item: QueuedItem, message: string, unconfirmed = false) => {
    const delayMs = failures.record(sessionId, item, message, unconfirmed || Boolean(item.scheduledTask));
    if (delayMs === null) return dropFailedItem(sessionId, item, message);
    reportScheduledResult(item, 'queued', message);
    broadcast(sessionId);
    armDispatch(sessionId, delayMs);
  };

  async function tick(sessionId: string, asked?: QueuedItem) {
    if (stopped || !isOpenCodeConnected()) return;
    const queue = queues.get(sessionId);
    if (!queue || queue.items.length === 0 || sending.has(sessionId) || (!asked && isDeliveryHeld(sessionId))) return;

    const abortHoldUntil = (abortedAt.get(sessionId) ?? 0) + abortHoldMs;
    if (!asked && abortHoldUntil > now()) {
      armDispatch(sessionId, abortHoldUntil - now());
      return;
    }

    const head = asked ?? sendOnce.nextItem(queue);
    if (!head) throw new Error('Message queue head is missing');
    const backoffMs = asked ? 0 : failures.backoffMs(sessionId, head.id);
    if (backoffMs > 0) {
      armDispatch(sessionId, backoffMs);
      return;
    }

    const idle = asked ? true : await isSessionIdle(sessionId, queue.directory);
    if (idle === null) {
      if (!head.scheduledTask) return armDispatch(sessionId, failures.firstDelayMs());
      let cause = 'OpenCode did not report the session state';
      try {
        await validateScheduledTaskTarget?.(head.scheduledTask.projectId, sessionId);
      } catch (error) {
        cause = failureMessage(error);
        if (hasReadableFields(error) && (error.statusCode === 404 || error.statusCode === 409)) return dropFailedItem(sessionId, head, cause);
      }
      if (sendOnce.nextItem(queues.get(sessionId))?.id === head.id) retryAfterFailure(sessionId, head, cause);
      return;
    }
    if (!idle) return;

    for (const held of asked ? [] : sendOnce.heldBehind(queues.get(sessionId))) {
      if (await sendOnce.lookUp(sessionId, held, readFrom(queue.directory)).catch(() => false)) await settleItem(sessionId, held, 'sent');
    }

    const claimed = await locked(async () => {
      const current = queues.get(sessionId);
      const item = asked ? current?.items.find((entry) => entry === asked) : sendOnce.nextItem(current);
      if (!current || !item || item.id !== head.id || sending.has(sessionId)) return null;
      sending.set(sessionId, item.id);
      turnEndedWhileSending.delete(sessionId);
      return { item, directory: current.directory };
    });
    if (!claimed) return armDispatch(sessionId);
    const { item, directory } = claimed;
    broadcast(sessionId);
    try {
      if (isScheduledItem(item)) await scheduledSends.checkBeforeRouting(sessionId, directory, item);
      const result = await sendItem(sessionId, directory, item, Boolean(asked));
      await settleItem(sessionId, item, 'sent');
      failures.clear(sessionId);
      if (!item.action) {
        try { onPromptSent?.(sessionId); } catch { void 0; }
      }
      if (turnEndedWhileSending.delete(sessionId) || result?.admittedEarlier) armDispatch(sessionId);
      console.log(`[message-queue] dispatched queued ${item.action ?? 'message'} to ${sessionId}`);
      return Boolean(result?.admittedEarlier);
    } catch (error) {
      sending.delete(sessionId);
      if (asked) {
        broadcast(sessionId);
        armDispatch(sessionId);
        throw error;
      }
      if (isScheduledItem(item) && scheduledSends.isFinal(item, error)) return dropFailedItem(sessionId, item, failureMessage(error));
      retryAfterFailure(sessionId, item, failureMessage(error), error instanceof UnconfirmedCompactError);
    } finally {
      scheduledSends.finish(item);
    }
  }

  const reconcileAll = ({ resetBackoff = false } = {}) => {
    if (stopped || !isOpenCodeConnected()) return;
    if (resetBackoff) failures.clearAll();
    for (const sessionId of queues.keys()) {
      if (resetBackoff || !timers.has(sessionId)) armDispatch(sessionId, dispatchQuietMs);
    }
  };

  const requireSessionId = (sessionId: string | undefined) => {
    if (!isValidSessionId(sessionId)) throw new TypeError('sessionId is invalid');
    return sessionId;
  };

  const send = async (sessionIdInput: string | undefined, itemId: string | undefined) => {
    const sessionId = requireSessionId(sessionIdInput);
    await load();
    await sendByHand(() => queues.get(sessionId), itemId, (row) => tick(sessionId, row));
    return { revision, session: sessionSnapshot(sessionId) };
  };

  const exclusive = <Args extends unknown[], Result>(task: (...args: Args) => Promise<Result>) => (...args: Args) => locked(() => task(...args));

  const enqueue = exclusive(async (sessionIdInput: string | undefined, directoryInput: z.input<typeof textSchema>, itemInput: z.input<typeof queuedItemInputSchema>, clientKeyInput?: string) => {
    const sessionId = requireSessionId(sessionIdInput);
    const directory = asNonEmptyString(directoryInput);
    if (!directory) throw new TypeError('directory is required');
    const parsed = parseQueuedItemInput(itemInput);
    const clientKey = clientKeyInput === undefined ? undefined : parseClientKey(clientKeyInput);
    await load();
    const items = queues.get(sessionId)?.items ?? [];
    if (clientKey !== undefined) {
      const existing = items.find((entry) => entry.clientKey === clientKey);
      if (existing) return { revision, session: sessionSnapshot(sessionId), itemId: existing.id };
      const outcome = settled.get(settledHandle(sessionId, clientKey));
      if (outcome) return { revision, session: sessionSnapshot(sessionId), itemId: null, settled: outcome };
    }
    if (parsed.scheduledTask) {
      for (const queue of queues.values()) {
        const provenance = parsed.scheduledTask;
        if (queue.items.some((entry) => entry.scheduledTask?.projectId === provenance.projectId && entry.scheduledTask.taskId === provenance.taskId)) {
          throw httpError('task is already queued', 409);
        }
      }
    }
    if (items.length >= MAX_ITEMS_PER_SESSION || (!queues.has(sessionId) && queues.size >= MAX_SESSIONS)) {
      throw httpError('message queue is full', 409);
    }
    const item: QueuedItem = {
      id: `queued-${now()}-${Math.random().toString(36).slice(2, 9)}`,
      createdAt: now(),
      ...parsed,
    };
    if (clientKey) item.clientKey = clientKey;
    const result = await change(sessionId, directory, [...items, item]);
    armDispatch(sessionId);
    return { ...result, itemId: item.id };
  });

  const remove = exclusive(async (sessionIdInput: string | undefined, itemId: string | undefined) => {
    const sessionId = requireSessionId(sessionIdInput);
    await load();
    if (sending.get(sessionId) === itemId) throw httpError('message is being sent', 409);
    const queue = queues.get(sessionId);
    if (!queue || !queue.items.some((item) => item.id === itemId)) {
      return { revision, session: sessionSnapshot(sessionId) };
    }
    return change(sessionId, queue.directory, queue.items.filter((item) => item.id !== itemId));
  });

  const cancelEnqueue = exclusive(async (sessionIdInput: string | undefined, clientKey: string) => {
    const sessionId = requireSessionId(sessionIdInput);
    await load();
    const key = parseClientKey(clientKey);
    const outcome = settled.get(settledHandle(sessionId, key));
    if (outcome === 'delivered') throw httpError('message was already sent', 409);
    const queue = queues.get(sessionId);
    const item = queue?.items.find((entry) => entry.clientKey === key);
    if (queue && item) {
      if (item.id === sending.get(sessionId)) throw httpError('message is being sent', 409);
      return change(sessionId, queue.directory, queue.items.filter((entry) => entry.id !== item.id));
    }
    if (!outcome) {
      const next = withSettled(settled, sessionId, [key], 'removed');
      await write({ queues, settled: next, revision });
      settled = next;
    }
    return { revision, session: sessionSnapshot(sessionId) };
  });

  const take = async (sessionIdInput: string | undefined, itemId: string | undefined, forEdit = false) => {
    const sessionId = requireSessionId(sessionIdInput);
    await load();
    const admitted = await sendOnce.received(sessionId, queues.get(sessionId), itemId, readFrom);
    return locked(async () => {
      if (sending.get(sessionId) === itemId) throw httpError('message is being sent', 409);
      const queue = queues.get(sessionId);
      const item = queue?.items.find((entry) => entry.id === itemId);
      if (!queue || !item) throw httpError('queued message not found', 404);
      if (item.scheduledTask || item.action) throw httpError('queued actions cannot be taken', 409);
      const rest = queue.items.filter((entry) => entry.id !== itemId);
      if (admitted) {
        await change(sessionId, queue.directory, rest, { status: 'sent' });
        throw alreadyReceived();
      }
      if (item.unanswered && !forEdit) throw httpError('message is not confirmed', 409);
      return { ...await change(sessionId, queue.directory, rest), item };
    });
  };

  const takeAll = exclusive(async (sessionIdInput: string | undefined) => {
    const sessionId = requireSessionId(sessionIdInput);
    await load();
    const queue = queues.get(sessionId);
    if (!queue) return { revision, session: sessionSnapshot(sessionId), items: [] };
    const sendingId = sending.get(sessionId) ?? null;
    const items = queue.items.filter((item) => item.id !== sendingId && !item.unanswered && !item.scheduledTask && !item.action);
    if (items.length === 0) return { revision, session: sessionSnapshot(sessionId), items: [] };
    return { ...await change(sessionId, queue.directory, queue.items.filter((item) => !items.includes(item))), items };
  });

  const reorder = exclusive(async (sessionIdInput: string | undefined, itemIds: z.input<typeof listSchema>) => {
    const sessionId = requireSessionId(sessionIdInput);
    if (!isList(itemIds) || itemIds.some((id) => !asNonEmptyString(id))) {
      throw new TypeError('itemIds must be a list of ids');
    }
    await load();
    const queue = queues.get(sessionId);
    if (!queue) return { revision, session: sessionSnapshot(sessionId) };
    const byId = new Map(queue.items.map((item) => [item.id, item]));
    const hasQueuedId = (id: unknown): id is string => isString(id) && byId.has(id);
    if (itemIds.length !== byId.size || new Set(itemIds).size !== itemIds.length || !itemIds.every(hasQueuedId)) {
      throw new TypeError('itemIds must list every queued message exactly once');
    }
    return change(sessionId, queue.directory, itemIds.map((id) => {
      const item = byId.get(id);
      if (!item) throw new Error('Queued message is missing');
      return item;
    }));
  });

  const clear = exclusive(async (sessionIdInput: string | undefined) => {
    const sessionId = requireSessionId(sessionIdInput);
    await load();
    const queue = queues.get(sessionId);
    if (!queue) return { revision, session: sessionSnapshot(sessionId) };
    const sendingId = sending.get(sessionId) ?? null;
    const result = await change(sessionId, queue.directory, queue.items.filter((item) => item.id === sendingId));
    clearTimer(sessionId);
    return result;
  });

  const release = (sessionId: string) => {
    armDispatch(sessionId);
  };

  const processPayload = z.unknown().transform((value) => {
    const payload = asRecord(value);
    if (stopped || !payload) return;

    const deletedSessionId = extractDeletedSessionId(payload);
    if (deletedSessionId) {
      void locked(async () => {
        if (!queues.has(deletedSessionId)) return;
        clearTimer(deletedSessionId);
        failures.clear(deletedSessionId);
        await change(deletedSessionId, directories.get(deletedSessionId), [], { happened: true });
        directories.delete(deletedSessionId);
      });
      return;
    }

    const moved = extractSessionDirectoryUpdate(payload);
    if (moved) {
      void locked(async () => {
        const queue = queues.get(moved.sessionId);
        if (queue && queue.directory !== moved.directory) await change(moved.sessionId, moved.directory, queue.items, { happened: true });
      });
      return;
    }

    const status = extractSessionStatus(payload);
    if (status) {
      if (!queues.has(status.sessionId)) return;
      if (status.type === 'idle' && sending.has(status.sessionId)) turnEndedWhileSending.add(status.sessionId);
      if (status.type === 'idle') armDispatch(status.sessionId);
      else clearTimer(status.sessionId);
      return;
    }

    const abortedSessionId = extractAbortedSessionId(payload);
    if (abortedSessionId) {
      if (queues.has(abortedSessionId)) abortedAt.set(abortedSessionId, now());
      return;
    }

    const assistant = extractAssistantMessageUpdate(payload);
    if (assistant && queues.has(assistant.sessionId)) {
      if (assistant.completed && sending.has(assistant.sessionId)) turnEndedWhileSending.add(assistant.sessionId);
      if (assistant.completed && !timers.has(assistant.sessionId)) armDispatch(assistant.sessionId);
    }
  }).parse;

  const start = () => {
    const unsubscribe = hub.attach(globalEventHub, {
      onPayload: processPayload,
      onConnect: () => reconcileAll({ resetBackoff: true }),
    });
    void load()
      .then(async () => {
        if (queues.size > 0) console.log(`[message-queue] restored queues for ${queues.size} session(s)`);
        await deliveryHoldReady;
        reconcileAll();
      })
      .catch((error) => {
        console.warn('[message-queue] failed to load queue file:', error?.message ?? error);
      });
    return unsubscribe;
  };

  const stop = () => {
    stopped = true;
    hub.stop();
    for (const timer of timers.values()) clearTimeout(timer);
    timers.clear();
  };

  const cancelScheduledTask = async (projectId: string, taskId: ScheduledTaskInput['id']) => {
    await load();
    const ofTask = (item: QueuedItem) => item.scheduledTask?.projectId === projectId && item.scheduledTask.taskId === taskId;
    for (const [sessionId, queue] of queues) queue.items.filter(ofTask).forEach((item) => scheduledSends.cancelIfSending(item, sending.get(sessionId)));
    await locked(async () => {
      for (const [sessionId, queue] of Array.from(queues)) {
        const items = queue.items.filter((item) => !ofTask(item) || scheduledSends.cancelIfSending(item, sending.get(sessionId)));
        if (items.length === queue.items.length) continue;
        await change(sessionId, queue.directory, items, { happened: true });
        armDispatch(sessionId);
      }
    });
  };

  return {
    load,
    snapshot,
    sessionSnapshot,
    enqueue,
    cancelScheduledTask,
    remove,
    cancelEnqueue,
    send,
    take,
    takeAll,
    reorder,
    clear,
    release,
    processPayload,
    start,
    stop, hasLiveWork: () => sending.size > 0 || timers.size > 0 || Array.from(queues.values()).some((queue) => queue.items.length > 0),
    flush: file.flush,
  };
}
