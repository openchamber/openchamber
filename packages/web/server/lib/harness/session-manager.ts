import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  HARNESS_CONTRACT_VERSION,
  HarnessError,
  type HarnessAdapterEvent,
  type HarnessRequestResponse,
  type HarnessRuntimeConfigChanges,
  type HarnessRuntimeConfigState,
  type HarnessRuntimeSession,
  type HarnessSession,
  type HarnessTimelineEntry,
  type HarnessTimelineItem,
  type HarnessPromptContent,
  type HarnessPromptReceipt,
  type HarnessInterruptResult,
} from './contracts.js';
import type { StoredHarnessSessionMeta } from './store.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import type { JsonObject, JsonValue } from '../shared/json-values.js';
import { parseJsonValueTree } from '../shared/external-json.js';
import {
  KNOWN_OPTION_KEYS,
  SESSION_ARCHIVED_STATUS,
  asSessionStoreError,
  buildSessionConfig,
  errorPayload,
  nowIso,
  resolvePermissionPolicy,
  toJsonValue,
  type HarnessSessionEvent,
  type HarnessSessionManagerOptions,
  type HarnessRewindResponse,
  type PromptItem,
  type RuntimeEntry,
} from './session-manager-helpers.js';
import { createHarnessSessionOperations } from './session-create.js';

export type { HarnessPublishEvent, HarnessSessionManagerOptions } from './session-manager-helpers.js';

const eventJson = (event: HarnessSessionEvent): JsonValue => {
  const parsed = parseJsonValueTree(event);
  return parsed ? parsed.value : {};
};

export function createHarnessSessionManager(options: HarnessSessionManagerOptions) {
  const { registry, store } = options;
  const publish = options.publish ?? (() => {});
  const now = options.now ?? (() => Date.now());
  const defaultPermissionMode = options.defaultPermissionMode ?? 'ask';
  const runtimes = new Map<string, RuntimeEntry>();
  const timelines = new Map<string, Map<string, HarnessTimelineEntry>>();
  const serialize = createKeyedSerializer<string>();

  const emit = (sessionId: string, directory: string, event: HarnessSessionEvent): void => {
    publish({
      type: 'openchamber:harness-session-event',
      properties: {
        contractVersion: HARNESS_CONTRACT_VERSION,
        sessionId,
        directory,
        event: eventJson(event),
      },
    });
  };

  const persistMeta = async (meta: StoredHarnessSessionMeta): Promise<void> => {
    try {
      await store.writeMeta(meta);
    } catch (cause) {
      throw asSessionStoreError(cause, 'write session metadata');
    }
  };

  const requireMeta = async (sessionId: string): Promise<StoredHarnessSessionMeta> => {
    const meta = await store.readMeta(sessionId);
    if (!meta) throw new HarnessError(404, 'SESSION_NOT_FOUND', `Unknown session: ${sessionId}`);
    return meta;
  };

  const publicSession = (sessionId: string, session: HarnessSession): HarnessSession => {
    const entry = runtimes.get(sessionId);
    const status = !entry && session.status === 'running' ? 'idle' : session.status;
    const pendingRequests = entry ? [...entry.pendingRequests.values()] : [];
    const commands = entry?.commands ?? session.commands;
    const result: HarnessSession = { ...session, status, pendingRequests };
    if (commands) result.commands = commands;
    return result;
  };

  const publishSessionUpdated = (sessionId: string, session: HarnessSession): void => {
    emit(sessionId, session.directory, { type: 'session.updated', session: publicSession(sessionId, session) });
  };

  const cacheTimeline = async (sessionId: string): Promise<Map<string, HarnessTimelineEntry>> => {
    const existing = timelines.get(sessionId);
    if (existing) return existing;
    const entries = await store.readTimeline(sessionId);
    const map = new Map<string, HarnessTimelineEntry>();
    for (const entry of entries) map.set(entry.item.id, entry);
    timelines.set(sessionId, map);
    return map;
  };

  const updateTimelineEntry = async (
    sessionId: string,
    meta: StoredHarnessSessionMeta,
    input: { turnId?: string | undefined; timestamp?: string | undefined; item: HarnessTimelineItem },
  ): Promise<HarnessTimelineEntry> => {
    const cache = await cacheTimeline(sessionId);
    const existing = cache.get(input.item.id);
    const timestamp = input.timestamp ?? nowIso(now);
    let entry: HarnessTimelineEntry;
    if (existing) {
      entry = { ...existing, item: input.item, timestamp };
    } else {
      const seq = meta.nextSeq;
      meta.nextSeq = seq + 1;
      entry = { seq, turnId: input.turnId, timestamp, item: input.item };
    }
    try {
      await store.appendTimelineEntry(sessionId, entry);
    } catch (cause) {
      throw asSessionStoreError(cause, 'append session timeline');
    }
    cache.set(input.item.id, entry);
    meta.session.updatedAt = timestamp;
    await persistMeta(meta);
    emit(sessionId, meta.session.directory, { type: 'timeline.item', entry });
    return entry;
  };

  const attachRuntime = (entry: RuntimeEntry): void => {
    entry.unsubscribe = entry.runtime.subscribe((event) => {
      void serialize(entry.sessionId, () => handleAdapterEvent(entry.sessionId, entry.runtime, event)).catch((cause) => {
        console.warn(`[harness] failed to process event for ${entry.sessionId}:`, cause instanceof Error ? cause.message : String(cause));
      });
    });
    runtimes.set(entry.sessionId, entry);
  };

  const sessionOperations = createHarnessSessionOperations({
    registry,
    store,
    now,
    defaultPermissionMode,
    timelines,
    attachRuntime,
    publishSessionUpdated,
    publicSession,
  });
  const { createSession, listImportableSessions, importSession } = sessionOperations;

  const releaseRuntime = async (entry: RuntimeEntry): Promise<void> => {
    entry.unsubscribe();
    runtimes.delete(entry.sessionId);
    await entry.runtime.close().catch(() => {});
    await store.releaseLease(entry.sessionId).catch(() => {});
  };

  const finishTurn = async (
    entry: RuntimeEntry,
    meta: StoredHarnessSessionMeta,
    turnId: string,
    event: Extract<HarnessAdapterEvent, { type: 'turn.completed' | 'turn.failed' | 'turn.canceled' }>,
  ): Promise<void> => {
    if (entry.terminalTurnIds.has(turnId)) return;
    entry.terminalTurnIds.add(turnId);
    const timestamp = nowIso(now);
    const activeMatches = entry.activeTurn?.turnId === turnId;
    if (activeMatches) entry.activeTurn = null;
    if (event.type === 'turn.completed') {
      meta.session.status = 'idle';
    } else if (event.type === 'turn.failed') {
      meta.session.status = 'error';
      meta.session.lastError = event.error;
    } else {
      meta.session.status = 'idle';
    }
    meta.session.updatedAt = timestamp;
    await persistMeta(meta);
    if (event.type === 'turn.completed') {
      emit(entry.sessionId, meta.session.directory, {
        type: 'turn.completed',
        turnId,
        usage: event.usage,
        metrics: event.metrics,
      });
    } else if (event.type === 'turn.failed') {
      emit(entry.sessionId, meta.session.directory, { type: 'turn.failed', turnId, error: event.error });
    } else {
      emit(entry.sessionId, meta.session.directory, { type: 'turn.canceled', turnId, reason: event.reason });
    }
    emit(entry.sessionId, meta.session.directory, { type: 'session.updated', session: publicSession(entry.sessionId, meta.session) });
  };

  const applyRequestResolution = async (entry: RuntimeEntry, meta: StoredHarnessSessionMeta, requestId: string, response: HarnessRequestResponse): Promise<void> => {
    const pending = entry.pendingRequests.get(requestId);
    if (!pending) return;
    entry.pendingRequests.delete(requestId);
    const resolvedAt = nowIso(now);
    const historyRecord: JsonObject = {
      id: pending.id,
      kind: pending.kind,
      createdAt: pending.createdAt,
      resolvedAt,
      resolution: toJsonValue(response),
    };
    entry.requestHistory.push(historyRecord);
    if (entry.requestHistory.length > 100) entry.requestHistory.splice(0, entry.requestHistory.length - 100);
    meta.requestHistory = entry.requestHistory.map((record) => ({ ...record }));
    meta.session.updatedAt = resolvedAt;
    await persistMeta(meta);
    emit(entry.sessionId, meta.session.directory, { type: 'request.resolved', requestId, resolution: response });
    emit(entry.sessionId, meta.session.directory, { type: 'session.updated', session: publicSession(entry.sessionId, meta.session) });
  };

  const handleAdapterEvent = async (sessionId: string, source: HarnessRuntimeSession, event: HarnessAdapterEvent): Promise<void> => {
    const entry = runtimes.get(sessionId);
    if (!entry || entry.runtime !== source) return;
    const meta = await requireMeta(sessionId);
    switch (event.type) {
      case 'turn.started':
        return;
      case 'timeline.item':
        await updateTimelineEntry(sessionId, meta, { turnId: event.turnId, timestamp: event.timestamp, item: event.item });
        return;
      case 'turn.completed':
      case 'turn.failed':
      case 'turn.canceled':
        await finishTurn(entry, meta, event.turnId, event);
        return;
      case 'request.created': {
        entry.pendingRequests.set(event.request.id, event.request);
        const policy = resolvePermissionPolicy(meta.session, event.request, defaultPermissionMode);
        if (policy && entry.runtime.respondToRequest) {
          try {
            await entry.runtime.respondToRequest(event.request.id, policy);
            await applyRequestResolution(entry, meta, event.request.id, policy);
            return;
          } catch (cause) {
            emit(sessionId, meta.session.directory, {
              type: 'notice',
              message: `Permission policy failed: ${cause instanceof Error ? cause.message : String(cause)}`,
              tone: 'error',
            });
          }
        }
        emit(sessionId, meta.session.directory, { type: 'request.created', request: event.request });
        emit(sessionId, meta.session.directory, { type: 'session.updated', session: publicSession(sessionId, meta.session) });
        return;
      }
      case 'request.resolved':
        await applyRequestResolution(entry, meta, event.requestId, event.resolution);
        return;
      case 'config.changed':
        meta.session.config = {
          ...meta.session.config,
          model: event.config.model ?? null,
          mode: event.config.mode ?? null,
          thinkingOption: event.config.thinkingOption ?? null,
          permissionMode: event.config.permissionMode ?? meta.session.config.permissionMode ?? null,
          options: { ...(event.config.options ?? {}) },
        };
        meta.session.updatedAt = nowIso(now);
        await persistMeta(meta);
        publishSessionUpdated(sessionId, meta.session);
        return;
      case 'commands.changed':
        entry.commands = event.commands;
        meta.session.commands = event.commands;
        await persistMeta(meta);
        publishSessionUpdated(sessionId, meta.session);
        return;
      case 'notice':
        emit(sessionId, meta.session.directory, { type: 'notice', message: event.message, tone: event.tone });
        return;
      case 'process.exit': {
        if (entry.activeTurn) {
          await finishTurn(entry, meta, entry.activeTurn.turnId, { type: 'turn.failed', turnId: entry.activeTurn.turnId, error: event.error });
        }
        meta.session.status = meta.session.status === SESSION_ARCHIVED_STATUS ? meta.session.status : 'error';
        meta.session.lastError = event.error;
        meta.session.updatedAt = nowIso(now);
        await persistMeta(meta);
        entry.unsubscribe();
        runtimes.delete(sessionId);
        await store.releaseLease(sessionId).catch(() => {});
        publishSessionUpdated(sessionId, meta.session);
        return;
      }
      default:
        return;
    }
  };

  const ensureOwned = async (sessionId: string): Promise<void> => {
    await store.acquireLease(sessionId);
  };

  const ensureRuntime = async (sessionId: string, meta: StoredHarnessSessionMeta): Promise<RuntimeEntry> => {
    const existing = runtimes.get(sessionId);
    if (existing) return existing;
    const resolved = await registry.resolveHarness(meta.session.harnessId);
    await ensureOwned(sessionId);
    let runtime: HarnessRuntimeSession;
    try {
      runtime = await resolved.adapter.resumeSession({
        sessionId,
        config: meta.session.config,
        persistence: meta.binding,
        capabilities: meta.session.capabilities,
      });
    } catch (cause) {
      const harnessError = cause instanceof HarnessError
        ? cause
        : new HarnessError(503, 'HARNESS_UNAVAILABLE', cause instanceof Error ? cause.message : String(cause));
      meta.session.status = 'unavailable';
      meta.session.lastError = harnessError.toPayload();
      meta.session.updatedAt = nowIso(now);
      await persistMeta(meta).catch(() => {});
      publishSessionUpdated(sessionId, meta.session);
      throw harnessError;
    }
    const entry: RuntimeEntry = {
      sessionId,
      harnessId: meta.session.harnessId,
      adapter: resolved.adapter,
      runtime,
      unsubscribe: () => {},
      activeTurn: null,
      pendingRequests: new Map(),
      requestHistory: (meta.requestHistory ?? []).map((record) => ({ ...record })),
      terminalTurnIds: new Set(),
    };
    if (runtime.commands) entry.commands = runtime.commands;
    meta.binding = runtime.persistence;
    meta.session.config = buildSessionConfig(meta.session.config, {
      ...meta.session.config,
      model: runtime.config.model ?? meta.session.config.model ?? null,
      mode: runtime.config.mode ?? meta.session.config.mode ?? null,
      thinkingOption: runtime.config.thinkingOption ?? meta.session.config.thinkingOption ?? null,
      permissionMode: runtime.config.permissionMode ?? meta.session.config.permissionMode ?? null,
      options: { ...runtime.config.options },
    });
    meta.session.capabilities = { ...runtime.capabilities };
    if (meta.session.status === 'unavailable') meta.session.status = 'idle';
    await persistMeta(meta);
    attachRuntime(entry);
    publishSessionUpdated(sessionId, meta.session);
    return entry;
  };

  const listSessions = async (input: { directory?: string | undefined; harnessId?: string | undefined; includeArchived?: boolean | undefined } = {}): Promise<HarnessSession[]> => {
    const metas = await store.listSessions();
    const sessions: HarnessSession[] = [];
    for (const meta of metas) {
      const session = meta.session;
      if (!input.includeArchived && meta.archivedAt !== null && meta.archivedAt !== undefined) continue;
      if (input.directory && session.directory !== path.resolve(input.directory) && session.directory !== input.directory) continue;
      if (input.harnessId && session.harnessId !== input.harnessId) continue;
      sessions.push(publicSession(session.id, session));
    }
    return sessions.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  };

  const getSession = async (sessionId: string): Promise<HarnessSession> => {
    const meta = await requireMeta(sessionId);
    return publicSession(sessionId, meta.session);
  };

  const getTimeline = async (sessionId: string, input: { afterSeq?: number | undefined; limit?: number | undefined } = {}): Promise<{ entries: HarnessTimelineEntry[]; nextAfterSeq: number; hasMore: boolean }> => {
    await requireMeta(sessionId);
    return store.listTimelinePage(sessionId, input.afterSeq ?? 0, input.limit ?? 100);
  };

  const toPromptItem = (content: HarnessPromptContent[], turnId: string): PromptItem => {
    const textParts: string[] = [];
    const attachments: NonNullable<HarnessTimelineItem['attachments']> = [];
    for (const [index, block] of content.entries()) {
      if (block.type === 'text' && block.text !== undefined) {
        textParts.push(block.text);
        continue;
      }
      if (block.type !== 'text') {
        attachments.push({
          id: `att:${turnId}:${index}`,
          type: block.type,
          name: block.name,
          mimeType: block.mimeType,
          path: block.path,
        });
      }
    }
    return { text: textParts.join('\n'), attachments };
  };

  const prompt = async (sessionId: string, input: {
    clientMessageId?: string | undefined;
    delivery: 'auto' | 'steer';
    content: HarnessPromptContent[];
  }): Promise<HarnessPromptReceipt> => serialize(sessionId, async () => {
    const meta = await requireMeta(sessionId);
    if (input.clientMessageId) {
      const existing = meta.receipts?.[input.clientMessageId];
      if (existing) return existing;
    }
    if (meta.archivedAt !== null && meta.archivedAt !== undefined) {
      throw new HarnessError(409, 'SESSION_ARCHIVED', 'Session is archived; restore it before prompting');
    }
    let runtimeEntry = runtimes.get(sessionId) ?? null;
    if (input.delivery === 'auto') {
      if (runtimeEntry?.activeTurn?.cancelUnresolved) throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', 'The previous interrupt did not settle');
      if (runtimeEntry?.activeTurn) throw new HarnessError(409, 'SESSION_BUSY', 'A turn is already running');
      runtimeEntry = await ensureRuntime(sessionId, meta);
      if (runtimeEntry.activeTurn?.cancelUnresolved) throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', 'The previous interrupt did not settle');
      if (runtimeEntry.activeTurn) throw new HarnessError(409, 'SESSION_BUSY', 'A turn is already running');
      const turnId = `turn_${randomUUID().replaceAll('-', '')}`;
      const timestamp = nowIso(now);
      const { text, attachments } = toPromptItem(input.content, turnId);
      if (!meta.session.title && text.trim().length > 0) {
        meta.session.title = text.trim().split('\n')[0]?.trim().slice(0, 80) || null;
      }
      const item: HarnessTimelineItem = { id: `user:${turnId}`, type: 'user_message', text, clientMessageId: input.clientMessageId };
      if (attachments.length > 0) item.attachments = attachments;
      const receipt: HarnessPromptReceipt = { accepted: true, turnId, clientMessageId: input.clientMessageId };
      meta.session.status = 'running';
      meta.session.lastError = undefined;
      if (input.clientMessageId) {
        meta.receipts = { ...(meta.receipts ?? {}), [input.clientMessageId]: receipt };
        const keys = Object.keys(meta.receipts);
        if (keys.length > 100) {
          for (const key of keys.slice(0, keys.length - 100)) delete meta.receipts[key];
        }
      }
      runtimeEntry.activeTurn = { turnId, cancelUnresolved: false };
      await updateTimelineEntry(sessionId, meta, { turnId, item });
      try {
        await runtimeEntry.runtime.send({
          turnId,
          clientMessageId: input.clientMessageId,
          content: input.content,
        });
      } catch (cause) {
        runtimeEntry.activeTurn = null;
        const payload = errorPayload(cause);
        meta.session.status = 'error';
        meta.session.lastError = payload;
        meta.session.updatedAt = nowIso(now);
        await persistMeta(meta).catch(() => {});
        emit(sessionId, meta.session.directory, { type: 'turn.failed', turnId, error: payload });
        publishSessionUpdated(sessionId, meta.session);
        throw cause instanceof HarnessError ? cause : new HarnessError(502, 'HARNESS_OPERATION_FAILED', payload.message);
      }
      emit(sessionId, meta.session.directory, { type: 'turn.started', turnId, timestamp });
      publishSessionUpdated(sessionId, meta.session);
      return receipt;
    }
    if (!runtimeEntry) runtimeEntry = await ensureRuntime(sessionId, meta);
    if (!runtimeEntry.activeTurn) {
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'No active turn to steer');
    }
    if (runtimeEntry.activeTurn.cancelUnresolved) throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', 'The previous interrupt did not settle');
    if (!runtimeEntry.runtime.capabilities.supportsSteering || !runtimeEntry.runtime.steer) {
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This harness does not support steering');
    }
    const activeTurnId = runtimeEntry.activeTurn.turnId;
    let steerResult: { accepted: boolean };
    try {
      steerResult = await runtimeEntry.runtime.steer({
        turnId: activeTurnId,
        clientMessageId: input.clientMessageId,
        content: input.content,
      });
    } catch (cause) {
      if (cause instanceof HarnessError) throw cause;
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', cause instanceof Error ? cause.message : String(cause));
    }
    if (!steerResult.accepted) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'The harness rejected steering for this turn');
    const timestamp = nowIso(now);
    const { text } = toPromptItem(input.content, activeTurnId);
    const item: HarnessTimelineItem = {
      id: `user:${activeTurnId}:steer:${randomUUID().replaceAll('-', '')}`,
      type: 'user_message',
      text,
      steer: true,
      clientMessageId: input.clientMessageId,
    };
    try {
      await updateTimelineEntry(sessionId, meta, { turnId: activeTurnId, item });
    } catch (cause) {
      meta.session.status = 'error';
      meta.session.lastError = errorPayload(cause);
      meta.session.updatedAt = timestamp;
      await persistMeta(meta).catch(() => {});
      publishSessionUpdated(sessionId, meta.session);
      throw cause;
    }
    const receipt: HarnessPromptReceipt = {
      accepted: true,
      turnId: activeTurnId,
      clientMessageId: input.clientMessageId,
    };
    if (input.clientMessageId) {
      meta.receipts = { ...(meta.receipts ?? {}), [input.clientMessageId]: receipt };
      await persistMeta(meta).catch(() => {});
    }
    return receipt;
  });

  const interrupt = async (sessionId: string): Promise<HarnessInterruptResult> => serialize(sessionId, async () => {
    const meta = await requireMeta(sessionId);
    const entry = runtimes.get(sessionId);
    if (!entry?.activeTurn) {
      return { settled: true };
    }
    const activeTurn = entry.activeTurn;
    if (activeTurn.cancelUnresolved) {
      throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', 'The previous interrupt did not settle');
    }
    try {
      await ensureOwned(sessionId);
      await entry.runtime.interrupt();
    } catch (cause) {
      activeTurn.cancelUnresolved = true;
      const diagnostic = cause instanceof HarnessError ? cause.diagnostic : undefined;
      throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', cause instanceof Error ? cause.message : String(cause), { diagnostic });
    }
    await finishTurn(entry, meta, activeTurn.turnId, { type: 'turn.canceled', turnId: activeTurn.turnId, reason: 'interrupted' });
    return { settled: true };
  });

  const configure = async (sessionId: string, changes: HarnessRuntimeConfigChanges): Promise<HarnessSession> => serialize(sessionId, async () => {
    const meta = await requireMeta(sessionId);
    const { title, ...runtimeChanges } = changes;
    const previousTitle = meta.session.title;
    if (title !== undefined) {
      meta.session.title = title.trim() || null;
    }
    const hasRuntimeChanges = runtimeChanges.model !== undefined
      || runtimeChanges.mode !== undefined
      || runtimeChanges.thinkingOption !== undefined
      || runtimeChanges.permissionMode !== undefined
      || runtimeChanges.options !== undefined;
    if (!hasRuntimeChanges) {
      if (title !== undefined) {
        meta.session.updatedAt = nowIso(now);
        await persistMeta(meta);
        publishSessionUpdated(sessionId, meta.session);
      }
      return publicSession(sessionId, meta.session);
    }
    if (meta.archivedAt !== null && meta.archivedAt !== undefined) throw new HarnessError(409, 'SESSION_ARCHIVED', 'Session is archived');
    await ensureOwned(sessionId);
    const entry = runtimes.get(sessionId);
    if (entry?.activeTurn) throw new HarnessError(409, 'SESSION_BUSY', 'Configuration can only change while the session is idle');
    if (runtimeChanges.mode !== undefined && runtimeChanges.mode !== null && runtimeChanges.mode !== '' && !meta.session.capabilities.supportsDynamicModes) {
      throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This harness does not support live mode changes');
    }
    const runtimeEntry = await ensureRuntime(sessionId, meta);
    if (runtimeEntry.activeTurn) throw new HarnessError(409, 'SESSION_BUSY', 'Configuration can only change while the session is idle');
    if (runtimeChanges.options) {
      for (const key of Object.keys(runtimeChanges.options)) {
        if (!KNOWN_OPTION_KEYS.has(key)) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown harness option: ${key}`);
      }
      if (Object.keys(runtimeChanges.options).length > 0) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'Harness options cannot change on a running session');
    }
    const catalog = await registry.getCatalog(meta.session.harnessId, { directory: meta.session.directory }).catch(() => null);
    if (runtimeChanges.model !== undefined && runtimeChanges.model !== null) {
      if (catalog && catalog.models.length > 0 && !catalog.models.some((model) => model.id === runtimeChanges.model)) {
        throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown model: ${String(runtimeChanges.model)}`);
      }
    }
    if (runtimeChanges.model === null) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'This harness requires a model');
    if (runtimeChanges.thinkingOption !== undefined && runtimeChanges.thinkingOption !== null && catalog && catalog.thinkingOptions.length > 0 && !catalog.thinkingOptions.some((option) => option.id === runtimeChanges.thinkingOption)) {
      throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', `Unknown thinking option: ${String(runtimeChanges.thinkingOption)}`);
    }
    if (runtimeChanges.thinkingOption === null) throw new HarnessError(422, 'HARNESS_CONFIGURATION_INVALID', 'This harness requires a thinking option');
    if (!runtimeEntry.runtime.configure) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This harness does not support live configuration');
    const previousConfig = runtimeEntry.runtime.config;
    let committed: HarnessRuntimeConfigState;
    try {
      committed = await runtimeEntry.runtime.configure(runtimeChanges);
    } catch (cause) {
      meta.session.title = previousTitle;
      if (cause instanceof HarnessError) throw cause;
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', cause instanceof Error ? cause.message : String(cause));
    }
    const previousSessionConfig = meta.session.config;
    meta.session.config = {
      ...previousSessionConfig,
      model: committed.model ?? previousSessionConfig.model ?? null,
      mode: committed.mode ?? previousSessionConfig.mode ?? null,
      thinkingOption: committed.thinkingOption ?? previousSessionConfig.thinkingOption ?? null,
      permissionMode: committed.permissionMode ?? previousSessionConfig.permissionMode ?? null,
      options: { ...(committed.options ?? {}) },
    };
    meta.session.updatedAt = nowIso(now);
    try {
      await persistMeta(meta);
    } catch (cause) {
      try {
        await runtimeEntry.runtime.configure({
          model: previousConfig.model ?? null,
          mode: previousConfig.mode ?? null,
          thinkingOption: previousConfig.thinkingOption ?? null,
          permissionMode: previousConfig.permissionMode ?? null,
          options: previousConfig.options,
        });
      } catch {
        meta.session.status = 'error';
        meta.session.lastError = errorPayload(cause);
        await persistMeta(meta).catch(() => {});
      }
      meta.session.title = previousTitle;
      throw asSessionStoreError(cause, 'persist configuration');
    }
    publishSessionUpdated(sessionId, meta.session);
    return publicSession(sessionId, meta.session);
  });

  const respond = async (sessionId: string, requestId: string, response: HarnessRequestResponse): Promise<{ resolved: true }> => serialize(sessionId, async () => {
    const meta = await requireMeta(sessionId);
    const entry = runtimes.get(sessionId);
    if (!entry) throw new HarnessError(404, 'REQUEST_NOT_FOUND', `Unknown request: ${requestId}`);
    const pending = entry.pendingRequests.get(requestId);
    if (!pending) throw new HarnessError(404, 'REQUEST_NOT_FOUND', `Unknown request: ${requestId}`);
    if (!entry.runtime.respondToRequest) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This harness cannot answer requests');
    try {
      await entry.runtime.respondToRequest(requestId, response);
    } catch (cause) {
      if (cause instanceof HarnessError) throw cause;
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', cause instanceof Error ? cause.message : String(cause));
    }
    await applyRequestResolution(entry, meta, requestId, response);
    return { resolved: true };
  });

  const rewind = async (sessionId: string, input: { targetItemId: string; scope: 'conversation' | 'files' | 'both' }): Promise<HarnessRewindResponse> => serialize(sessionId, async () => {
    const meta = await requireMeta(sessionId);
    if (meta.archivedAt !== null && meta.archivedAt !== undefined) throw new HarnessError(409, 'SESSION_ARCHIVED', 'Session is archived');
    const entry = runtimes.get(sessionId);
    if (entry?.activeTurn) throw new HarnessError(409, 'SESSION_BUSY', 'Rewind requires an idle session');
    await ensureOwned(sessionId);
    const cache = await cacheTimeline(sessionId);
    const target = cache.get(input.targetItemId);
    if (!target) throw new HarnessError(404, 'ITEM_NOT_FOUND', `Unknown timeline item: ${input.targetItemId}`);
    const capabilities = meta.session.capabilities;
    if (input.scope === 'conversation' && !capabilities.supportsRewindConversation) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'Conversation rewind is not supported');
    if (input.scope === 'files' && !capabilities.supportsRewindFiles) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'File rewind is not supported');
    if (input.scope === 'both' && !capabilities.supportsRewindBoth) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'Combined rewind is not supported');
    const runtimeEntry = await ensureRuntime(sessionId, meta);
    if (!runtimeEntry.runtime.rewind) throw new HarnessError(409, 'HARNESS_CAPABILITY_UNSUPPORTED', 'This harness does not support rewind');
    try {
      await runtimeEntry.runtime.rewind({ targetItemId: input.targetItemId, scope: input.scope });
    } catch (cause) {
      if (cause instanceof HarnessError) throw cause;
      throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', cause instanceof Error ? cause.message : String(cause));
    }
    let retiredFromSeq: number | undefined;
    if (input.scope === 'conversation' || input.scope === 'both') {
      retiredFromSeq = target.seq + 1;
      try {
        await store.appendRewind(sessionId, retiredFromSeq);
      } catch (cause) {
        meta.session.status = 'error';
        meta.session.lastError = errorPayload(cause);
        meta.session.updatedAt = nowIso(now);
        await persistMeta(meta).catch(() => {});
        publishSessionUpdated(sessionId, meta.session);
        throw asSessionStoreError(cause, 'record rewind');
      }
      for (const [itemId, value] of cache) {
        if (value.seq >= retiredFromSeq) cache.delete(itemId);
      }
      meta.session.updatedAt = nowIso(now);
      await persistMeta(meta);
      emit(sessionId, meta.session.directory, { type: 'timeline.rewound', retiredFromSeq });
      publishSessionUpdated(sessionId, meta.session);
    }
    const result: HarnessRewindResponse = { session: publicSession(sessionId, meta.session) };
    if (retiredFromSeq !== undefined) result.retiredFromSeq = retiredFromSeq;
    return result;
  });

  const archive = async (sessionId: string, input: { archived: boolean }): Promise<HarnessSession> => serialize(sessionId, async () => {
    const meta = await requireMeta(sessionId);
    const wasArchived = meta.archivedAt !== null && meta.archivedAt !== undefined;
    if (input.archived && wasArchived) return publicSession(sessionId, meta.session);
    if (!input.archived && !wasArchived) return publicSession(sessionId, meta.session);
    await ensureOwned(sessionId);
    if (input.archived) {
      const entry = runtimes.get(sessionId);
      if (entry?.activeTurn) {
        try {
          await entry.runtime.interrupt();
          await finishTurn(entry, meta, entry.activeTurn.turnId, { type: 'turn.canceled', turnId: entry.activeTurn.turnId, reason: 'archived' });
        } catch (cause) {
          if (entry.activeTurn) entry.activeTurn.cancelUnresolved = true;
          throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', cause instanceof Error ? cause.message : String(cause));
        }
      }
      if (entry) {
        await releaseRuntime(entry);
        if (runtimes.get(sessionId)?.runtime === entry.runtime) runtimes.delete(sessionId);
      }
      meta.archivedAt = nowIso(now);
      meta.session.status = SESSION_ARCHIVED_STATUS;
    } else {
      meta.archivedAt = null;
      meta.session.status = 'idle';
    }
    meta.session.updatedAt = nowIso(now);
    await persistMeta(meta);
    publishSessionUpdated(sessionId, meta.session);
    return publicSession(sessionId, meta.session);
  });

  const deleteSession = async (sessionId: string): Promise<void> => serialize(sessionId, async () => {
    const meta = await requireMeta(sessionId);
    await ensureOwned(sessionId);
    const entry = runtimes.get(sessionId);
    if (entry?.activeTurn) {
      try {
        await entry.runtime.interrupt();
        await finishTurn(entry, meta, entry.activeTurn.turnId, { type: 'turn.canceled', turnId: entry.activeTurn.turnId, reason: 'deleted' });
      } catch (cause) {
        throw new HarnessError(409, 'HARNESS_CANCEL_UNRESOLVED', cause instanceof Error ? cause.message : String(cause));
      }
    }
    if (entry) {
      try {
        await entry.runtime.close();
      } catch (cause) {
        throw new HarnessError(502, 'HARNESS_OPERATION_FAILED', cause instanceof Error ? cause.message : String(cause));
      }
      entry.unsubscribe();
      runtimes.delete(sessionId);
      await store.releaseLease(sessionId).catch(() => {});
    }
    try {
      await store.deleteSession(sessionId);
    } catch (cause) {
      throw asSessionStoreError(cause, 'delete session');
    }
    timelines.delete(sessionId);
    emit(sessionId, meta.session.directory, { type: 'session.removed', sessionId });
  });

  const close = async (): Promise<void> => {
    const entries = [...runtimes.values()];
    runtimes.clear();
    for (const entry of entries) {
      entry.unsubscribe();
      await entry.runtime.close().catch(() => {});
    }
    await registry.dispose().catch(() => {});
  };

  return {
    createSession,
    listSessions,
    getSession,
    getTimeline,
    prompt,
    interrupt,
    configure,
    respond,
    rewind,
    archive,
    deleteSession,
    listImportableSessions,
    importSession,
    close,
  };
}

export type HarnessSessionManager = ReturnType<typeof createHarnessSessionManager>;
