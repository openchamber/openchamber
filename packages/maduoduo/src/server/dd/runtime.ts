import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { parseCommand, HELP_TEXT } from './router.js';
import { resolveTaskModel as pickTaskModel } from './model-resolution.js';
import {
  renderHelp, renderStatus, renderList, renderCurrent, renderExecution,
  renderCompact, renderRisk, renderText, renderPermission, renderQuestion, contextLabel,
} from './render.js';
import type { DdRendered, DdQuestionItem, FeishuCard } from './render.js';
import { isImagePath } from './image-path.js';
import type { DdState, DdStore } from './store.js';
import type { DdEnv, DdExecution, DdLogger, DdSessionSummary } from './execution.js';

const ACK_INITIAL_MS = 5000;
const APPROVAL_TTL_MS = 30 * 60 * 1000;
const DEFAULT_MAX_FILE_MB = 20;

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const allowedRoots = (env: DdEnv): string[] => {
  const configured = typeof env.DD_BRIDGE_ALLOWED_PATH_ROOTS === 'string' && env.DD_BRIDGE_ALLOWED_PATH_ROOTS.trim()
    ? env.DD_BRIDGE_ALLOWED_PATH_ROOTS.split(path.delimiter).filter(Boolean)
    : [];
  const workspace = env.MADUODUO_WORKSPACE || path.join(os.homedir(), 'Maduoduo-workspace');
  const defaults = [
    workspace,
    path.join(os.homedir(), 'Downloads'),
    path.join(os.homedir(), 'Documents'),
    path.join(os.homedir(), 'Desktop'),
    os.tmpdir(),
  ];
  return Array.from(new Set([...configured, ...defaults].map((root) => path.resolve(root))));
};

const isUnderRoot = (candidate: string, root: string): boolean => {
  const normalizedRoot = path.resolve(root);
  return candidate === normalizedRoot || candidate.startsWith(`${normalizedRoot}${path.sep}`);
};

export interface DdFeishuReceiveConfig {
  receiveId?: string;
  receiveIdType?: string;
  openId?: string;
  chatId?: string;
  chatType?: string;
  name?: string;
  discoveredAt?: number;
}

export interface DdFeishuConfig {
  appId?: string;
  appSecret?: string;
  receive?: DdFeishuReceiveConfig | null;
  notifyOnCompletion?: boolean;
  notifyOnError?: boolean;
}

export interface DdFeishuStore {
  read(): DdFeishuConfig;
}

export interface DdFeishuSendResult {
  ok: boolean;
  error?: string;
  messageId?: string;
  [key: string]: unknown;
}

export interface DdFeishuUploadResult {
  ok: boolean;
  key?: string;
  error?: string;
  [key: string]: unknown;
}

export interface DdFeishuCredentials {
  appId: string;
  appSecret: string;
}

export interface DdFeishuTarget {
  receiveIdType: 'chat_id' | 'open_id';
  receiveId: string;
}

// Only the Feishu client surface the /dd runtime actually calls; the injected
// client is the sibling feishu port, but dd only depends on these methods.
export interface DdFeishuClient {
  sendCard(params: DdFeishuCredentials & DdFeishuTarget & { card: FeishuCard }): Promise<DdFeishuSendResult>;
  sendText(params: DdFeishuCredentials & DdFeishuTarget & { text: string }): Promise<DdFeishuSendResult>;
  addReaction(params: DdFeishuCredentials & { messageId: string }): Promise<DdFeishuSendResult>;
  uploadImage(params: DdFeishuCredentials & { filePath: string }): Promise<DdFeishuUploadResult>;
  uploadFile(params: DdFeishuCredentials & { filePath: string }): Promise<DdFeishuUploadResult>;
  sendImage(params: DdFeishuCredentials & DdFeishuTarget & { imageKey: string }): Promise<DdFeishuSendResult>;
  sendFile(params: DdFeishuCredentials & DdFeishuTarget & { fileKey: string }): Promise<DdFeishuSendResult>;
}

export interface DdIncoming {
  openId?: string;
  chatId?: string;
  chatType?: string;
  messageId?: string;
  eventId?: string;
  text?: string;
  [key: string]: unknown;
}

export interface DdRuntimeDeps {
  ddStore: DdStore;
  feishuStore: DdFeishuStore;
  feishuClient: DdFeishuClient;
  execution: DdExecution;
  logger?: DdLogger;
  getPublicBaseUrl?: () => string;
  isSessionAutoAccepting?: (sessionId: string, directory?: string) => Promise<boolean> | boolean;
  // Returns OpenChamber's configured default model as `provider/model` (or '').
  // Used when a Feishu task has no per-session or scope-level override.
  getDefaultModel?: () => Promise<unknown> | unknown;
  getSession?: (sessionId: string, directory?: string) => Promise<unknown> | unknown;
  getFeishuStatus?: () => { state?: string } | null | undefined;
  env?: DdEnv;
}

export interface DdRuntimeConfig {
  enabled: boolean;
  allowedOpenIds: string[];
  allowedChatIds: string[];
  cardActionsEnabled: boolean;
  autoAcceptPermissions: boolean;
}

export interface DdRuntimeStatus {
  enabled: boolean;
  connected: boolean;
  configured: boolean;
  allowedOpenIds: string[];
  allowedChatIds: string[];
  serverAvailable: boolean;
  sessionsCount: number;
  modelsCount: number;
  defaultSessionId: string;
  discoverySource: string;
}

export interface DdCardActionToast {
  toast: { type: string; content: string };
}

export interface DdRuntime {
  handleIncoming(incoming: DdIncoming): Promise<void>;
  handleCardAction(data: unknown): Promise<DdCardActionToast>;
  handlePermissionAsked(request: unknown, directory?: string): Promise<boolean>;
  getStatus(): Promise<DdRuntimeStatus>;
  getConfig(): DdRuntimeConfig;
  saveConfig(patch?: Record<string, unknown>): DdState;
  shouldNotifyFeishuSession(sessionId: string, directory?: string): Promise<boolean>;
  helpText: typeof HELP_TEXT;
}

interface DdScope {
  openId: string;
  chatId: string;
}

interface DdTargetSession {
  sessionId: string;
  name?: string;
  workspace?: string;
}

type DdSessionHandler = (session: DdTargetSession, scope: DdScope) => Promise<unknown> | unknown;

interface DdResolvedSession {
  ok: true;
  sessionId: string;
  name?: string;
  workspace?: string;
}

interface DdResolveError {
  ok: false;
  error: 'snapshot_missing' | 'no_default';
}

interface DdPendingQuestion {
  requestId: string;
  sessionId: string;
  directory: string;
  openId: string;
  chatId: string;
  questions: DdQuestionItem[];
  answers: Map<number, string[]>;
  announcedAt: number;
}

interface DdAwaitingQuestionText {
  requestId: string;
  questionIndex: number;
  expiresAt: number;
}

const questionItems = (value: unknown): DdQuestionItem[] => {
  if (!Array.isArray(value)) return [];
  const items: DdQuestionItem[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    items.push({
      header: item.header,
      question: item.question,
      multiple: typeof item.multiple === 'boolean' ? item.multiple : undefined,
      options: Array.isArray(item.options) ? item.options.filter(isRecord) : undefined,
    });
  }
  return items;
};

export const createDdRuntime = ({
  ddStore,
  feishuStore,
  feishuClient,
  execution,
  logger = console,
  isSessionAutoAccepting,
  getDefaultModel,
  getSession,
  getFeishuStatus,
  env = process.env,
}: DdRuntimeDeps): DdRuntime => {
  const maxFileBytes = (Number(env.DD_BRIDGE_MAX_FILE_MB) || DEFAULT_MAX_FILE_MB) * 1024 * 1024;

  const scopeOf = (incoming: DdIncoming): DdScope => ({ openId: incoming.openId || '', chatId: incoming.chatId || '' });

  // Model overrides are deliberately in-memory only: dd-bridge.json must not
  // store any model config. An explicit `/dd models <model>` applies to the
  // target session for the life of this process; new sessions always fall back
  // to the OpenChamber default model (edited in desktop settings).
  const modelOverrides = new Map<string, string>();
  const modelOverrideKey = (openId: string, chatId: string, sessionId: string): string => `${openId || ''}|${chatId || ''}|${sessionId || ''}`;
  const getModelOverride = (openId: string, chatId: string, sessionId: string | undefined): string => (
    sessionId ? modelOverrides.get(modelOverrideKey(openId, chatId, sessionId)) || '' : ''
  );
  const setModelOverride = (openId: string, chatId: string, sessionId: string | undefined, model: unknown): void => {
    if (!sessionId || typeof model !== 'string' || !model.trim()) return;
    modelOverrides.set(modelOverrideKey(openId, chatId, sessionId), model.trim());
  };
  const clearModelOverride = (openId: string, chatId: string, sessionId: string | undefined): void => {
    if (!sessionId) return;
    modelOverrides.delete(modelOverrideKey(openId, chatId, sessionId));
  };

  // Pending agent questions (OpenCode `/question`) announced to Feishu while a
  // `/dd` run waits. Keyed by question request id; holds the accumulated
  // per-question answers selected from the card buttons.
  const pendingQuestions = new Map<string, DdPendingQuestion>();
  const resolvedQuestions = new Set<string>();
  // Scope -> the question awaiting a free-text answer typed as the next Feishu
  // message (set by the "自定义回答" card button).
  const awaitingQuestionText = new Map<string, DdAwaitingQuestionText>();
  const AWAITING_TEXT_TTL_MS = 10 * 60 * 1000;
  const questionScopeKey = (openId: string, chatId: string): string => `${openId || ''}|${chatId || ''}`;

  const openChamberDefaultModel = async (): Promise<string> => {
    try {
      const value = typeof getDefaultModel === 'function' ? await getDefaultModel() : '';
      return typeof value === 'string' ? value.trim() : '';
    } catch {
      return '';
    }
  };

  // Priority: explicit per-session override -> the session's own current model
  // -> OpenChamber default. Continuing a session keeps its model unless the
  // user explicitly switches it; new sessions use the OpenChamber default.
  // Never invents a model; when nothing is configured the task must fail
  // visibly instead of letting OpenCode fall back to its own default.
  const resolveTaskModel = async (
    openId: string,
    chatId: string,
    sessionOverride: string,
    sessionCurrentModel: string,
  ): Promise<{ model: string; error: 'no_model' | null }> => {
    const model = pickTaskModel({
      sessionOverride,
      sessionCurrentModel,
      openChamberDefault: await openChamberDefaultModel(),
    });
    return model ? { model, error: null } : { model: '', error: 'no_model' };
  };

  const NO_MODEL_ERROR = '未找到可用模型：请在码多多设置默认模型，或用 /dd models <模型> 指定。';

  const credentials = (): DdFeishuCredentials | null => {
    const config = feishuStore.read();
    return config.appId && config.appSecret ? { appId: config.appId, appSecret: config.appSecret } : null;
  };

  const targetOf = (incoming: DdIncoming): DdFeishuTarget => {
    if (incoming.chatId) return { receiveIdType: 'chat_id', receiveId: incoming.chatId };
    return { receiveIdType: 'open_id', receiveId: incoming.openId || '' };
  };

  const recentReplies = new Map<string, number>();
  const REPLY_DEDUP_MS = 2500;

  const isDuplicateReply = (key: string): boolean => {
    if (!key) return false;
    const now = Date.now();
    const last = recentReplies.get(key);
    if (last && now - last < REPLY_DEDUP_MS) return true;
    recentReplies.set(key, now);
    if (recentReplies.size > 200) {
      for (const [entryKey, at] of recentReplies) {
        if (now - at > REPLY_DEDUP_MS) recentReplies.delete(entryKey);
      }
    }
    return false;
  };

  const sendRendered = async (incoming: DdIncoming, rendered: DdRendered): Promise<DdFeishuSendResult> => {
    const creds = credentials();
    if (!creds) return { ok: false, error: 'not_configured' };
    const target = targetOf(incoming);
    const replyKey = `${target.receiveId}|${rendered?.card ? JSON.stringify(rendered.card) : rendered?.text || ''}`;
    if (isDuplicateReply(replyKey)) {
      return { ok: true, deduped: true };
    }
    if (rendered?.card) {
      const result = await feishuClient.sendCard({ ...creds, ...target, card: rendered.card });
      if (result.ok) return result;
      logger.warn?.('[dd] card send failed, falling back to text:', result.error);
    }
    return feishuClient.sendText({ ...creds, ...target, text: rendered?.text || '' });
  };

  const discover = () => execution.discoverSessions();

  const resolveSession = (index: number | null, openId: string, chatId: string): DdResolvedSession | DdResolveError => {
    if (index !== null && index !== undefined) {
      const snapshot = ddStore.snapshots.resolveIndex(openId, chatId, index);
      if (!snapshot?.sessionId) return { ok: false, error: 'snapshot_missing' };
      return { ok: true, sessionId: snapshot.sessionId, name: snapshot.name, workspace: snapshot.workspace };
    }
    const defaultId = ddStore.getDefault(openId, chatId);
    if (!defaultId) return { ok: false, error: 'no_default' };
    return { ok: true, sessionId: defaultId };
  };

  const replyNeedsSelection = (incoming: DdIncoming) => sendRendered(incoming, renderText(
    '码多多控制器',
    '请先选择要控制的码多多：\n/dd ls\n/dd 1',
    'orange',
  ));

  const doList = async (incoming: DdIncoming, full: boolean) => {
    const { openId, chatId } = scopeOf(incoming);
    const { sessions } = await discover();
    const shown = sessions.slice(0, 10);
    ddStore.snapshots.set(openId, chatId, {
      updatedAt: Date.now(),
      sessions: shown.map((session, index) => ({
        index: index + 1,
        sessionId: session.sessionId,
        name: session.name,
        workspace: session.workspace,
        updatedAtMs: session.updatedAtMs,
      })),
    });
    return sendRendered(incoming, renderList({ sessions: shown, total: sessions.length, full }));
  };

  const withDefaultSession = async (
    incoming: DdIncoming,
    index: number | null,
    handler: DdSessionHandler,
    { select = false }: { select?: boolean } = {},
  ): Promise<unknown> => {
    const { openId, chatId } = scopeOf(incoming);
    const resolved = resolveSession(index, openId, chatId);
    if (!resolved.ok) {
      if (resolved.error === 'no_default') {
        await replyNeedsSelection(incoming);
        return undefined;
      }
      await sendRendered(incoming, renderText('码多多控制器', '列表快照已失效，请重新 /dd ls 后选择。', 'orange'));
      return undefined;
    }
    // Indexed "acting" commands (task / mode / models) also select the session,
    // so a following plain message or bare /dd command targets the same session
    // instead of silently staying on the previous default.
    if (select && index !== null && index !== undefined) {
      ddStore.setDefault(openId, chatId, resolved.sessionId);
    }
    return handler(resolved, { openId, chatId });
  };

  const withActiveRun = async <T>(sessionId: string, fn: () => Promise<T>): Promise<T> => {
    ddStore.runs.setActiveRun(sessionId, {});
    try {
      return await fn();
    } finally {
      ddStore.runs.clearActiveRun(sessionId);
    }
  };

  const startAck = (incoming: DdIncoming): () => boolean => {
    let sent = false;
    const timer = setTimeout(() => {
      sent = true;
      void sendRendered(incoming, renderText('码多多', '已收到，仍在处理…', 'blue'));
    }, ACK_INITIAL_MS);
    if (typeof timer.unref === 'function') timer.unref();
    return () => {
      clearTimeout(timer);
      return sent;
    };
  };

  const runTaskReply = async (
    incoming: DdIncoming,
    sessionId: string,
    directory: string | undefined,
    text: string,
    model: string,
  ): Promise<void> => {
    const creds = credentials();
    if (creds && incoming.messageId) {
      void feishuClient.addReaction({ ...creds, messageId: incoming.messageId }).catch(() => {});
    }
    const { openId, chatId } = scopeOf(incoming);
    const stopAck = startAck(incoming);
    // Resolve the model inside the active-run wrapper so the session is marked
    // active synchronously (receipt suppression) before any async model lookup.
    const result = await withActiveRun(sessionId, async () => {
      const sessionCurrentModel = await execution.sessionModel(sessionId, directory);
      const { model: effectiveModel, error } = await resolveTaskModel(openId, chatId, model, sessionCurrentModel);
      if (error || !effectiveModel) {
        return { ok: false, status: 'error', error: NO_MODEL_ERROR };
      }
      return execution.runTask({
        sessionId,
        directory,
        text,
        model: effectiveModel,
        agent: ddStore.agents.get(openId, chatId, sessionId) || undefined,
        permissions: (sid, replied) => handlePermissions(incoming, sid, replied, directory),
        questions: (sid, answered) => handleQuestions(incoming, sid, answered, directory),
        onProgress: (progress) => sendRendered(incoming, renderText('码多多', `仍在处理中（${Math.round((progress?.elapsedMs || 0) / 1000)}s）…`, 'blue')),
      });
    });
    stopAck();
    const rendered = renderExecution({
      ok: result.ok,
      status: result.status,
      finalText: result.finalText,
      error: result.error,
      stopped: result.stopped,
      context: result.context ? contextLabel({ ...result.context }) : '',
    });
    await sendRendered(incoming, rendered);
  };

  const permissionWork = new Map<string, Promise<unknown>>();
  const repliedPermissions = new Map<string, number>();
  const REPLIED_PERMISSION_TTL_MS = 30 * 60 * 1000;
  const pruneRepliedPermissions = (now = Date.now()): void => {
    for (const [key, repliedAt] of repliedPermissions) {
      if (now - repliedAt > REPLIED_PERMISSION_TTL_MS) repliedPermissions.delete(key);
    }
  };
  const hasRepliedPermission = (key: string): boolean => {
    pruneRepliedPermissions();
    return repliedPermissions.has(key);
  };
  const markRepliedPermission = (key: string): void => {
    pruneRepliedPermissions();
    repliedPermissions.set(key, Date.now());
  };
  const handlePermissions = async (
    incoming: DdIncoming,
    sessionId: string,
    replied: Set<string>,
    directory?: string,
    requests?: unknown,
    eventDriven = false,
  ): Promise<boolean> => {
    const list = requests || await execution.listPermissions(directory);
    let handled = false;
    for (const raw of Array.isArray(list) ? list : []) {
      if (!isRecord(raw)) continue;
      const request = raw;
      const requestId = typeof request.id === 'string' ? request.id : '';
      if (!requestId) continue;
      const requestSessionID = typeof request.sessionID === 'string' ? request.sessionID : '';
      if (requestSessionID !== sessionId && !(await execution.sessionBelongsTo(requestSessionID, sessionId, directory))) continue;
      const key = JSON.stringify([directory || '', requestId]);
      if (replied.has(requestId) || hasRepliedPermission(key)) {
        handled = true;
        continue;
      }
      const pending = permissionWork.get(key);
      if (pending) {
        await pending;
        handled = true;
        continue;
      }
      const work = handlePermission(incoming, sessionId, request, directory, eventDriven, key);
      permissionWork.set(key, work);
      try {
        if (await work) handled = true;
      } finally {
        permissionWork.delete(key);
      }
    }
    return handled;
  };

  const handlePermission = async (
    incoming: DdIncoming,
    sessionId: string,
    request: Record<string, unknown>,
    directory: string | undefined,
    eventDriven: boolean,
    key: string,
  ): Promise<boolean> => {
    const { openId, chatId } = scopeOf(incoming);
    const requestId = typeof request.id === 'string' ? request.id : '';
    if (!requestId) return false;
    // OpenCode scopes permission replies by the session that raised the request,
    // which may be a child of the /dd target session.
    const requestSessionID = typeof request.sessionID === 'string' && request.sessionID ? request.sessionID : sessionId;
    const patterns = Array.isArray(request.patterns) ? request.patterns : [];
    const sensitive = patterns.some((pattern) => /(^|[\\/])(\.ssh|\.env|credentials|appdata|keychain)([\\/]|$)/i.test(String(pattern)));
    const reply = async (decision: string): Promise<void> => {
      await execution.replyPermission(requestSessionID, requestId, decision, directory);
      markRepliedPermission(key);
    };

    if (sensitive) {
      // Remote approval must never widen access to credentials. Desktop requests
      // keep their local approval UI, which can still make an explicit decision.
      if (eventDriven) return false;
      await reply('reject');
      return true;
    }

    // Auto-accept: either the dd-level switch or OpenChamber's per-session
    // auto-accept (mirrored from the chat UI to the notification runtime).
    let autoAccept = !eventDriven && ddStore.read().autoAcceptPermissions === true;
    if (!autoAccept && typeof isSessionAutoAccepting === 'function') {
      try {
        autoAccept = await isSessionAutoAccepting(requestSessionID, directory);
      } catch {
        autoAccept = false;
      }
    }

    if (autoAccept) {
      await reply(eventDriven ? 'once' : 'always');
      return true;
    }

    if (ddStore.read().cardActionsEnabled !== true) {
      // Desktop requests fall back to their local approval UI. Only /dd polling
      // is fail-closed when no verified card-action channel exists.
      if (eventDriven) return false;
      await reply('reject');
      return true;
    }
    const approvalId = `${sessionId}:${requestId}`;
    const existing = ddStore.read().permissions?.[approvalId];
    const permission = typeof request.permission === 'string'
      ? request.permission
      : (typeof request.type === 'string' ? request.type : 'permission');
    let approval = existing || {
      approvalId,
      sessionId: requestSessionID,
      requestId,
      directory,
      eventDriven,
      permission,
      patterns,
      openId,
      chatId,
      status: 'waiting',
      createdAt: Date.now(),
      expiresAt: Date.now() + APPROVAL_TTL_MS,
    };
    if (approval.status === 'waiting' && typeof approval.expiresAt === 'number' && Date.now() > approval.expiresAt) {
      approval = { ...approval, status: 'expired', resolvedAt: Date.now() };
    }
    if (!existing || approval !== existing) {
      ddStore.update((state) => {
        state.permissions = state.permissions || {};
        state.permissions[approvalId] = approval;
        return state;
      });
    }

    if (approval.status === 'waiting') {
      // The shared in-flight lock prevents event/poll delivery from double-sending.
      if (!approval.announcedAt) {
        const result = await sendRendered(incoming, renderPermission({ approval, sessionName: sessionId }));
        if (!result?.ok) throw new Error(result?.error || 'permission_card_send_failed');
        approval = { ...approval, announcedAt: Date.now() };
        ddStore.update((state) => {
          state.permissions[approvalId] = approval;
          return state;
        });
      }
      return true;
    }

    // Resolved (approved / approved_always / rejected / expired): answer OpenCode once.
    const decision = approval.status === 'approved_always'
      ? 'always'
      : approval.status === 'approved'
        ? 'once'
        : 'reject';
    await reply(decision);
    return true;
  };

  // Active /dd runs retain ownership of their entire task tree. Desktop events
  // use the same approval store and card callback, but do not require a poller.
  const handlePermissionAsked = async (request: unknown, directory?: string): Promise<boolean> => {
    if (!isRecord(request)) return false;
    const requestId = typeof request.id === 'string' ? request.id : '';
    const sessionID = typeof request.sessionID === 'string' ? request.sessionID : '';
    if (!requestId || !sessionID) return false;
    if (await isSessionAutoAccepting?.(sessionID, directory)) {
      return handlePermissions({}, sessionID, new Set(), directory, [request], true);
    }
    let current: string = sessionID;
    const seen = new Set<string>();
    let reminder = false;
    while (current && !seen.has(current)) {
      if (ddStore.runs.isActiveRun(current)) return true;
      seen.add(current);
      if (typeof getSession !== 'function') return false;
      const result = await getSession(current, directory);
      if (!result || (isRecord(result) && result.ok === false)) return false;
      let session: Record<string, unknown> = {};
      if (isRecord(result) && result.ok === true && Object.prototype.hasOwnProperty.call(result, 'data') && isRecord(result.data)) {
        session = result.data;
      } else if (isRecord(result)) {
        session = result;
      }
      const metadata = isRecord(session.metadata) ? session.metadata : {};
      const openchamber = isRecord(metadata.openchamber) ? metadata.openchamber : {};
      reminder ||= openchamber.feishuReminder === true;
      current = typeof session.parentID === 'string' ? session.parentID : '';
    }
    if (!reminder) return false;
    if (ddStore.read().cardActionsEnabled !== true) return false;
    const receive = feishuStore.read().receive;
    if (!credentials() || !receive?.receiveId) return false;
    const incoming: DdIncoming = {
      openId: receive.openId || (receive.receiveIdType === 'open_id' ? receive.receiveId : ''),
      chatId: receive.chatId || (receive.receiveIdType === 'chat_id' ? receive.receiveId : ''),
    };
    return handlePermissions(incoming, sessionID, new Set(), directory, [request], true);
  };

  // Forward an agent question (OpenCode `/question`) to Feishu so it can be
  // answered remotely; the answer is routed back to OpenCode. Announce each
  // request once, then wait for the card action.
  const handleQuestions = async (
    incoming: DdIncoming,
    sessionId: string,
    answered: Set<string>,
    directory?: string,
  ): Promise<void> => {
    let list: unknown[];
    try {
      list = await execution.listQuestions(directory);
    } catch {
      return;
    }
    if (!Array.isArray(list) || list.length === 0) return;
    const cardActionsEnabled = ddStore.read().cardActionsEnabled === true;
    const isInSessionScope = async (requestSessionId: string): Promise<boolean> => {
      if (requestSessionId === sessionId) return true;
      return execution.sessionBelongsTo(requestSessionId, sessionId, directory);
    };

    for (const raw of list) {
      if (!isRecord(raw)) continue;
      const request = raw;
      const requestId = typeof request.id === 'string' ? request.id : '';
      if (!requestId || answered.has(requestId)) continue;
      const requestSessionID = typeof request.sessionID === 'string' ? request.sessionID : '';
      if (!(await isInSessionScope(requestSessionID))) continue;
      if (resolvedQuestions.has(requestId)) continue;

      const entry = pendingQuestions.get(requestId) || {
        requestId,
        sessionId: requestSessionID || sessionId,
        directory: directory || '',
        openId: incoming.openId || '',
        chatId: incoming.chatId || '',
        questions: questionItems(request.questions),
        answers: new Map<number, string[]>(),
        announcedAt: 0,
      };
      pendingQuestions.set(requestId, entry);

      if (entry.announcedAt) continue;
      entry.announcedAt = Date.now();
      const questionRequest = {
        id: requestId,
        sessionID: requestSessionID,
        questions: entry.questions,
      };
      const rendered = renderQuestion({ request: questionRequest, sessionName: sessionId });
      // Without a verified card-action callback the buttons are dead; still send
      // the question text so the user knows the run is waiting for input.
      await sendRendered(incoming, cardActionsEnabled ? rendered : { ...rendered, card: null });
    }
  };

  const markQuestionResolved = (requestId: string): void => {
    pendingQuestions.delete(requestId);
    resolvedQuestions.add(requestId);
    if (resolvedQuestions.size > 200) {
      const first = resolvedQuestions.values().next().value;
      if (typeof first === 'string') resolvedQuestions.delete(first);
    }
  };

  const submitQuestion = async (entry: DdPendingQuestion): Promise<{ ok: boolean; reason?: string }> => {
    const answers = entry.questions.map((_, index) => entry.answers.get(index) || []);
    const complete = answers.every((answer) => answer.length > 0);
    if (!complete) {
      return { ok: false, reason: 'incomplete' };
    }
    await execution.replyQuestion(entry.sessionId, entry.requestId, answers, entry.directory || undefined);
    markQuestionResolved(entry.requestId);
    return { ok: true };
  };

  const deliverFile = async (incoming: DdIncoming, filePath: string): Promise<unknown> => {
    const raw = String(filePath || '').trim();
    if (!raw) return sendRendered(incoming, renderText('码多多文件', '请提供文件路径：/dd file <路径>', 'orange'));
    const resolved = path.resolve(raw.startsWith('~') ? path.join(os.homedir(), raw.slice(1)) : raw);
    let real = resolved;
    try {
      real = fs.realpathSync(resolved);
    } catch {
      return sendRendered(incoming, renderText('码多多文件', `文件不存在：${resolved}`, 'red'));
    }
    const roots = allowedRoots(env);
    if (!roots.some((root) => isUnderRoot(real, root))) {
      return sendRendered(incoming, renderText('码多多文件', '路径不在允许的根目录内，已拒绝。', 'red'));
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(real);
    } catch {
      return sendRendered(incoming, renderText('码多多文件', '读取文件失败。', 'red'));
    }
    if (!stat.isFile() || stat.size > maxFileBytes) {
      return sendRendered(incoming, renderText('码多多文件', '文件类型或大小不符合要求。', 'red'));
    }
    const creds = credentials();
    if (!creds) return sendRendered(incoming, renderText('码多多文件', '飞书凭据未配置。', 'red'));
    const target = targetOf(incoming);
    const isImage = isImagePath(real);
    if (isImage) {
      const uploaded = await feishuClient.uploadImage({ ...creds, filePath: real });
      if (!uploaded.ok) return sendRendered(incoming, renderText('码多多文件', `图片上传失败：${uploaded.error}`, 'red'));
      const sent = await feishuClient.sendImage({ ...creds, ...target, imageKey: uploaded.key || '' });
      return sent.ok ? undefined : sendRendered(incoming, renderText('码多多文件', `图片发送失败：${sent.error}`, 'red'));
    }
    const uploaded = await feishuClient.uploadFile({ ...creds, filePath: real });
    if (!uploaded.ok) return sendRendered(incoming, renderText('码多多文件', `文件上传失败：${uploaded.error}`, 'red'));
    const sent = await feishuClient.sendFile({ ...creds, ...target, fileKey: uploaded.key || '' });
    return sent.ok ? undefined : sendRendered(incoming, renderText('码多多文件', `文件发送失败：${sent.error}`, 'red'));
  };

  const getStatus = async (): Promise<DdRuntimeStatus> => {
    const config = feishuStore.read();
    const state = ddStore.read();
    const serverAvailable = await execution.isHealthy();
    const { sessions } = serverAvailable ? await discover() : { sessions: [] as DdSessionSummary[] };
    let modelsCount = 0;
    if (serverAvailable) {
      try {
        modelsCount = (await execution.listModels()).length;
      } catch {
        modelsCount = 0;
      }
    }
    const defaultId = state.defaultSessions?.[''] || Object.values(state.defaultSessions || {})[0] || '';
    return {
      enabled: state.enabled !== false,
      connected: Boolean(
        config.appId
        && config.appSecret
        && (typeof getFeishuStatus !== 'function' || getFeishuStatus()?.state === 'connected'),
      ),
      configured: Boolean(config.appId && config.appSecret),
      allowedOpenIds: state.allowedOpenIds,
      allowedChatIds: state.allowedChatIds,
      serverAvailable,
      sessionsCount: sessions.length,
      modelsCount,
      defaultSessionId: defaultId,
      discoverySource: serverAvailable ? 'server_api' : 'unavailable',
    };
  };

  const dispatch = async (incoming: DdIncoming, intent: ReturnType<typeof parseCommand>): Promise<unknown> => {
    const { openId, chatId } = scopeOf(incoming);
    switch (intent.action) {
      case 'help':
        return sendRendered(incoming, renderHelp());
      case 'status': {
        const status = await getStatus();
        return sendRendered(incoming, renderStatus({
          ...status,
          controllerRunning: true,
          serverVersion: null,
          modelOverride: getModelOverride(openId, chatId, ddStore.getDefault(openId, chatId)),
        }));
      }
      case 'list':
        return doList(incoming, intent.full);
      case 'current':
        return withDefaultSession(incoming, intent.index, async ({ sessionId }) => {
          const { sessions } = await discover();
          const found: { sessionId: string; name: string; workspace?: string } = sessions.find((session) => session.sessionId === sessionId) || { sessionId, name: sessionId };
          const context = await execution.sessionContext(sessionId, found.workspace);
          return sendRendered(incoming, renderCurrent({
            ...found,
            ...context,
            modelOverride: getModelOverride(openId, chatId, sessionId),
          }));
        });
      case 'default': {
        if (intent.clear) {
          ddStore.clearDefault(openId, chatId);
          return sendRendered(incoming, renderText('码多多控制器', '已清除默认会话。', 'blue'));
        }
        const defaultId = ddStore.getDefault(openId, chatId);
        return sendRendered(incoming, renderText(
          '码多多控制器',
          defaultId ? `默认会话：${defaultId}` : '当前没有默认会话。使用 /dd ls 和 /dd <序号> 选择。',
          'blue',
        ));
      }
      case 'clear_default':
        ddStore.clearDefault(openId, chatId);
        return sendRendered(incoming, renderText('码多多控制器', '已退出默认会话。', 'blue'));
      case 'select': {
        const snapshot = ddStore.snapshots.resolveIndex(openId, chatId, intent.index);
        if (!snapshot?.sessionId) {
          return sendRendered(incoming, renderText('码多多控制器', '列表快照已失效，请重新 /dd ls。', 'orange'));
        }
        ddStore.setDefault(openId, chatId, snapshot.sessionId);
        return sendRendered(incoming, renderText('码多多控制器', `已选择会话 ${intent.index}：${snapshot.name || snapshot.sessionId}`, 'green'));
      }
      case 'risk': {
        const { sessions } = await discover();
        const withContext = await Promise.all(sessions.slice(0, 8).map(async (session) => ({
          ...session,
          ...(await execution.sessionContext(session.sessionId, session.workspace)),
        })));
        return sendRendered(incoming, renderRisk(withContext.sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0))));
      }
      case 'pending': {
        let list: unknown[];
        try {
          // `/dd pending` is intentionally global because the command has no
          // directory selector; directory-scoped polling passes its directory.
          list = await execution.listPermissions();
        } catch {
          return sendRendered(incoming, renderText('码多多待办', '暂时无法读取等待项，请稍后重试。', 'red'));
        }
        if (!Array.isArray(list) || list.length === 0) {
          return sendRendered(incoming, renderText('码多多待办', '当前没有可靠的等待项。', 'blue'));
        }
        return sendRendered(incoming, renderText('码多多待办', list.map((item) => {
          if (!isRecord(item)) return '';
          const permission = item.permission || item.type || 'permission';
          const sessionID = item.sessionID || '';
          return `· ${String(permission)} · ${String(sessionID)}`;
        }).join('\n'), 'orange'));
      }
      case 'models': {
        // Model overrides are session-scoped and in-memory only; dd-bridge.json
        // never stores model config. Bare and indexed forms both target the
        // default (or indexed) session; new sessions fall back to the
        // OpenChamber default model.
        const indexedSessionId = intent.index !== null
          ? ddStore.snapshots.resolveIndex(openId, chatId, intent.index)?.sessionId || ''
          : '';
        if (intent.index !== null && !indexedSessionId) {
          return sendRendered(incoming, renderText('码多多控制器', '列表快照已失效，请重新 /dd ls 后选择。', 'orange'));
        }
        const defaultSessionId = ddStore.getDefault(openId, chatId);
        const targetSessionId = indexedSessionId || defaultSessionId;
        // `/dd <n> models …` also selects session n so a following plain message
        // targets the session whose model was just switched.
        if (intent.index !== null && indexedSessionId) {
          ddStore.setDefault(openId, chatId, indexedSessionId);
        }

        if (intent.clear) {
          if (!targetSessionId) {
            return sendRendered(incoming, renderText('码多多模型', '请先用 /dd ls 选择会话，再清除模型覆盖。', 'orange'));
          }
          clearModelOverride(openId, chatId, targetSessionId);
          return sendRendered(incoming, renderText('码多多模型', '已清除该会话的模型覆盖。', 'green'));
        }

        const models = await execution.listModels();
        if (!intent.query) {
          const sessionOverride = targetSessionId ? getModelOverride(openId, chatId, targetSessionId) : '';
          const lines = [
            `当前会话覆盖：${sessionOverride || '无'}`,
            `码多多默认：${(await openChamberDefaultModel()) || '未设置'}`,
            '',
            ...models.slice(0, 30).map((model) => `· ${model}`),
          ];
          return sendRendered(incoming, renderText('码多多模型', lines.join('\n'), 'blue'));
        }

        const query = intent.query.toLowerCase();
        const exact = models.find((model) => model.toLowerCase() === query);
        const matches = exact ? [exact] : models.filter((model) => model.toLowerCase().includes(query));
        if (matches.length === 1) {
          if (!targetSessionId) {
            return sendRendered(incoming, renderText('码多多模型', '请先用 /dd ls 选择会话，再指定模型；新建任务默认使用码多多默认模型。', 'orange'));
          }
          setModelOverride(openId, chatId, targetSessionId, matches[0]);
          return sendRendered(incoming, renderText('码多多模型', `已设置该会话模型覆盖：${matches[0]}\n后续该会话任务将使用它。`, 'green'));
        }
        if (matches.length === 0) {
          return sendRendered(incoming, renderText('码多多模型', `没有匹配的模型：${intent.query}`, 'red'));
        }
        return sendRendered(incoming, renderText('码多多模型', `匹配到多个模型，请使用更完整的名称：\n${matches.slice(0, 15).map((m) => `· ${m}`).join('\n')}`, 'orange'));
      }
      case 'new': {
        const template = intent.index !== null
          ? ddStore.snapshots.resolveIndex(openId, chatId, intent.index)
          : null;
        if (intent.index !== null && !template?.sessionId) {
          return sendRendered(incoming, renderText('码多多控制器', '列表快照已失效，请重新 /dd ls。', 'orange'));
        }
        const created = await execution.createEmptySession({
          directory: template?.workspace || env.DD_BRIDGE_NEW_SESSION_DIRECTORY || undefined,
          title: intent.task || undefined,
        });
        const createdSessionId = created.sessionId || '';
        if (!created.ok || !createdSessionId) {
          return sendRendered(incoming, renderText('码多多新建', `创建空会话失败：${created.error}`, 'red'));
        }
        ddStore.setDefault(openId, chatId, createdSessionId);
        if (intent.task) {
          await runTaskReply(incoming, createdSessionId, template?.workspace, intent.task, getModelOverride(openId, chatId, createdSessionId));
          return;
        }
        return sendRendered(incoming, renderText('码多多新建', `已创建空会话并设为默认：${createdSessionId}`, 'green'));
      }
      case 'compact': {
        return withDefaultSession(incoming, intent.index, async ({ sessionId, workspace }) => {
          const stopAck = startAck(incoming);
          const result = await execution.compactSession(sessionId, { directory: workspace });
          stopAck();
          if (!result.ok) {
            return sendRendered(incoming, renderText('码多多压缩', `压缩失败：${result.error}\n可尝试 /dd <序号> rollover。`, 'red'));
          }
          const before = contextLabel(result.before || {});
          const after = contextLabel(result.after || {});
          return sendRendered(incoming, renderCompact({ before, after, saved: `${before} → ${after}` }));
        });
      }
      case 'sum': {
        return withDefaultSession(incoming, intent.index, async ({ sessionId, workspace }) => {
          const context = await execution.sessionContext(sessionId, workspace);
          return sendRendered(incoming, renderText('码多多摘要', `上下文：${contextLabel(context)}`, 'blue'));
        });
      }
      case 'tail': {
        return withDefaultSession(incoming, intent.index, async ({ sessionId, workspace }) => {
          const lines = await execution.tail(sessionId, { directory: workspace, mode: intent.mode, count: intent.count });
          return sendRendered(incoming, renderText('码多多输出', lines.join('\n\n') || '（无输出）', 'blue'));
        });
      }
      case 'rollover': {
        return withDefaultSession(incoming, intent.index, async ({ sessionId, workspace }) => {
          const stopAck = startAck(incoming);
          // Internal rollover tasks must use the same model policy as normal
          // tasks instead of falling back to OpenCode's own default.
          const { model: rolloverModel } = await resolveTaskModel(
            openId,
            chatId,
            getModelOverride(openId, chatId, sessionId),
            await execution.sessionModel(sessionId, workspace),
          );
          if (!rolloverModel) {
            stopAck();
            return sendRendered(incoming, renderText('码多多迁移', NO_MODEL_ERROR, 'red'));
          }
          await execution.sessionContext(sessionId, workspace);
          const handoff = await withActiveRun(sessionId, () => execution.runTask({
            sessionId,
            directory: workspace,
            model: rolloverModel,
            text: '请生成一份用于交接给新会话的简短总结，包含目标、当前状态、关键决策、涉及文件、风险与下一步。',
          }));
          if (!handoff.ok || !handoff.finalText) {
            stopAck();
            return sendRendered(incoming, renderText('码多多迁移', 'handoff 生成失败，源会话保留。', 'red'));
          }
          const created = await execution.createEmptySession({ directory: workspace, title: intent.title || undefined });
          const createdSessionId = created.sessionId || '';
          if (!created.ok || !createdSessionId) {
            stopAck();
            return sendRendered(incoming, renderText('码多多迁移', `新会话创建失败：${created.error}`, 'red'));
          }
          await withActiveRun(createdSessionId, () => execution.runTask({ sessionId: createdSessionId, directory: workspace, model: rolloverModel, text: `这是交接摘要：\n${handoff.finalText}` }));
          ddStore.setDefault(openId, chatId, createdSessionId);
          stopAck();
          return sendRendered(incoming, renderText('码多多迁移', `已迁移到新会话：${createdSessionId}`, 'green'));
        });
      }
      case 'stop': {
        return withDefaultSession(incoming, intent.index, async ({ sessionId, workspace }) => {
          const result = await execution.abortSession(sessionId, workspace);
          return sendRendered(incoming, renderText('码多多控制器', result.ok ? '已请求中止当前执行。' : `中止失败：${result.error}`, result.ok ? 'green' : 'red'));
        });
      }
      case 'mode':
        return withDefaultSession(incoming, intent.index, async ({ sessionId }) => {
          // Real switch: the agent is applied to every following prompt_async for
          // this session (OpenCode has no session-level agent setter).
          ddStore.agents.set(openId, chatId, sessionId, intent.mode);
          return sendRendered(incoming, renderText(
            '码多多模式',
            `已将 agent 设为 ${intent.mode}；后续 /dd 任务将以 ${intent.mode} 运行。`,
            'green',
          ));
        }, { select: true });
      case 'retry':
      case 'pause':
      case 'report_progress':
        return withDefaultSession(incoming, intent.index, async ({ sessionId }) => {
          const text = intent.action === 'pause' ? '暂停'
            : intent.action === 'retry' ? '重试上一步'
              : '汇报进展';
          return runTaskReply(incoming, sessionId, undefined, text, getModelOverride(openId, chatId, sessionId));
        }, { select: true });
      case 'send': {
        const index = intent.index;
        return withDefaultSession(incoming, index, async ({ sessionId, workspace }) => {
          return runTaskReply(incoming, sessionId, workspace, intent.task, getModelOverride(openId, chatId, sessionId));
        }, { select: true });
      }
      case 'file':
        return deliverFile(incoming, intent.path);
      case 'reject_slash':
        return sendRendered(incoming, renderText('码多多控制器', `${intent.command} 可能属于飞书或其他机器人命令，不直接转发。\n请使用 /dd 命名空间。`, 'orange'));
      default:
        return sendRendered(incoming, renderHelp());
    }
  };

  const enrollIfOpen = (incoming: DdIncoming): boolean => {
    const state = ddStore.read();
    const hasAllowlist = state.allowedOpenIds.length > 0 || state.allowedChatIds.length > 0;
    if (hasAllowlist) {
      const check = ddStore.isAllowed(incoming.openId || '', incoming.chatId || '');
      return check.allowed;
    }
    ddStore.update((current) => {
      if (incoming.openId && !current.allowedOpenIds.includes(incoming.openId)) current.allowedOpenIds.push(incoming.openId);
      if (incoming.chatId && !current.allowedChatIds.includes(incoming.chatId)) current.allowedChatIds.push(incoming.chatId);
      return current;
    });
    return true;
  };

  const inFlight = new Set<string>();

  const handleIncoming = async (incoming: DdIncoming): Promise<void> => {
    if (!incoming || typeof incoming !== 'object') return;
    if (ddStore.read().enabled === false) return;
    if (!credentials()) return;
    const dedupId = incoming.messageId || incoming.eventId || '';
    if (dedupId && inFlight.has(dedupId)) return;
    if (dedupId) {
      inFlight.add(dedupId);
      const timer = setTimeout(() => inFlight.delete(dedupId), 600000);
      if (typeof timer.unref === 'function') timer.unref();
    }
    // Feishu delivers events at-least-once; dedup by event id and message id.
    if (!ddStore.markSeen(incoming.eventId || dedupId)) return;
    if (incoming.messageId && incoming.eventId && !ddStore.markSeen(incoming.messageId)) return;
    if (!enrollIfOpen(incoming)) {
      await sendRendered(incoming, renderText('码多多控制器', '该发送者/会话未授权。', 'red'));
      return;
    }

    // A "自定义回答" tap put this scope in text mode: the next message is the
    // answer to that question, not a /dd command.
    const scopeKey = questionScopeKey(incoming.openId || '', incoming.chatId || '');
    const awaiting = awaitingQuestionText.get(scopeKey);
    if (awaiting) {
      if (Date.now() > awaiting.expiresAt) {
        awaitingQuestionText.delete(scopeKey);
      } else {
        awaitingQuestionText.delete(scopeKey);
        const text = String(incoming.text || '').trim();
        const entry = pendingQuestions.get(awaiting.requestId);
        if (!text) {
          await sendRendered(incoming, renderText('码多多提问', '请发送一条文字消息作为答案。', 'orange'));
          return;
        }
        if (!entry) {
          await sendRendered(incoming, renderText('码多多提问', '该问题已失效。', 'orange'));
          return;
        }
        entry.answers.set(awaiting.questionIndex, [text]);
        try {
          const result = await submitQuestion(entry);
          await sendRendered(incoming, result.ok
            ? renderText('码多多提问', '已提交你的答案。', 'green')
            : renderText('码多多提问', '还有其它问题需要选择，请点击卡片上的选项。', 'orange'));
        } catch (error) {
          await sendRendered(incoming, renderText('码多多提问', `提交失败：${isRecord(error) ? String(error.message) : String(error)}`, 'red'));
        }
        return;
      }
    }

    const intent = parseCommand(incoming.text);
    if (intent.action === 'empty') return;
    try {
      await dispatch(incoming, intent);
    } catch (error) {
      logger.error?.('[dd] dispatch failed:', isRecord(error) ? error.message : error);
      await sendRendered(incoming, renderText('码多多控制器', `处理失败：${isRecord(error) ? String(error.message) : String(error)}`, 'red'));
    }
  };

  const toast = (type: string, content: string): DdCardActionToast => ({ toast: { type, content } });

  const operatorOpenIdOf = (event: unknown): string => (
    isRecord(event) && isRecord(event.operator) && typeof event.operator.open_id === 'string'
      ? event.operator.open_id
      : ''
  );

  const eventValue = (event: Record<string, unknown>): Record<string, unknown> => {
    const action = isRecord(event.action) ? event.action : {};
    if (isRecord(action.value)) return action.value;
    if (Array.isArray(action.behaviors) && isRecord(action.behaviors[0]) && isRecord(action.behaviors[0].value)) {
      return action.behaviors[0].value;
    }
    return isRecord(event.value) ? event.value : {};
  };

  const handleQuestionAction = async (value: Record<string, unknown>, event: unknown): Promise<DdCardActionToast> => {
    const questionId = typeof value.questionId === 'string' ? value.questionId : '';
    const entry = pendingQuestions.get(questionId);
    if (!entry) return toast('error', '该问题已失效');
    const operatorOpenId = operatorOpenIdOf(event);
    if (entry.openId && operatorOpenId && entry.openId !== operatorOpenId) {
      return toast('error', '无权操作该问题');
    }
    if (value.dd_action === 'question_reject') {
      await execution.rejectQuestion(entry.sessionId, entry.requestId, entry.directory || undefined);
      markQuestionResolved(entry.requestId);
      return toast('success', '已忽略该问题');
    }

    const rawIndex = value.questionIndex;
    const index = typeof rawIndex === 'number' && Number.isInteger(rawIndex) ? rawIndex : 0;
    if (value.dd_action === 'question_custom') {
      awaitingQuestionText.set(questionScopeKey(entry.openId, entry.chatId), {
        requestId: entry.requestId,
        questionIndex: index,
        expiresAt: Date.now() + AWAITING_TEXT_TTL_MS,
      });
      return toast('info', '请直接在飞书发送你的文字答案');
    }
    const question: DdQuestionItem = entry.questions[index] || {};
    const answer = typeof value.answer === 'string' ? value.answer : '';
    if (!answer) return toast('error', '无效选项');
    if (question.multiple === true) {
      const current = entry.answers.get(index) || [];
      entry.answers.set(index, current.includes(answer) ? current.filter((item) => item !== answer) : [...current, answer]);
    } else {
      entry.answers.set(index, [answer]);
    }
    const result = await submitQuestion(entry);
    return result.ok
      ? toast('success', '已提交选择')
      : toast('success', '已选择，请继续选择其它问题');
  };

  const handleCardAction = async (data: unknown): Promise<DdCardActionToast> => {
    // WS card callbacks are delivered as the inner event object; the HTTP shape
    // wraps it in `event`. Support both plus card 1.0/2.0 value locations.
    const event = isRecord(data) && isRecord(data.event) ? data.event : data;
    const value = isRecord(event) ? eventValue(event) : {};
    if (
      value.dd_action === 'question_answer'
      || value.dd_action === 'question_reject'
      || value.dd_action === 'question_custom'
    ) {
      return handleQuestionAction(value, event);
    }
    const approvalId = typeof value.approvalId === 'string' ? value.approvalId : '';
    if (!approvalId) return toast('error', '无效操作');

    const approval = ddStore.read().permissions?.[approvalId];
    if (!approval) return toast('error', '审批已失效');
    const operatorOpenId = operatorOpenIdOf(event)
      || (isRecord(data) && isRecord(data.operator) && typeof data.operator.open_id === 'string' ? data.operator.open_id : '');
    const contextChatId = isRecord(event) && isRecord(event.context) && typeof event.context.open_chat_id === 'string'
      ? event.context.open_chat_id
      : '';
    if (approval.eventDriven && (!operatorOpenId || (approval.chatId && contextChatId !== approval.chatId))) {
      return toast('error', '无权操作该审批');
    }
    if (approval.openId && operatorOpenId && approval.openId !== operatorOpenId) {
      return toast('error', '无权操作该审批');
    }
    if (approval.status && approval.status !== 'waiting') {
      return toast('info', approval.status === 'rejected' ? '该审批已拒绝' : '该审批已允许');
    }
    if (typeof approval.expiresAt === 'number' && Date.now() > approval.expiresAt) return toast('error', '审批已过期');
    if (!['permission_once', 'permission_always', 'permission_reject'].includes(String(value.dd_action))) return toast('error', '无效操作');

    if (approval.eventDriven) {
      const key = JSON.stringify([approval.directory || '', approval.requestId]);
      if (permissionWork.has(key)) return toast('info', '审批正在处理');
      if (!hasRepliedPermission(key)) {
        const work = (async () => {
          const reply = value.dd_action === 'permission_reject'
            ? 'reject'
            : value.dd_action === 'permission_always'
              ? 'always'
              : 'once';
          await execution.replyPermission(approval.sessionId || '', approval.requestId || '', reply, approval.directory);
          markRepliedPermission(key);
        })();
        permissionWork.set(key, work);
        try {
          await work;
        } catch (error) {
          logger.warn?.('[dd] permission reply failed:', isRecord(error) ? error.message : error);
          return toast('error', '审批回复失败，请重试');
        } finally {
          permissionWork.delete(key);
        }
      }
    }

    const status = value.dd_action === 'permission_reject'
      ? 'rejected'
      : value.dd_action === 'permission_always'
        ? 'approved_always'
        : 'approved';
    ddStore.update((current) => {
      current.permissions = current.permissions || {};
      current.permissions[approvalId] = { ...approval, status, decidedAt: Date.now() };
      return current;
    });
    return toast('success', status === 'rejected' ? '已拒绝' : '已允许');
  };

  const getConfig = (): DdRuntimeConfig => {
    const state = ddStore.read();
    return {
      enabled: state.enabled !== false,
      allowedOpenIds: state.allowedOpenIds,
      allowedChatIds: state.allowedChatIds,
      cardActionsEnabled: state.cardActionsEnabled === true,
      autoAcceptPermissions: state.autoAcceptPermissions === true,
    };
  };

  const saveConfig = (patch: Record<string, unknown> = {}): DdState => {
    return ddStore.update((state) => {
      if (typeof patch.enabled === 'boolean') state.enabled = patch.enabled;
      if (typeof patch.cardActionsEnabled === 'boolean') state.cardActionsEnabled = patch.cardActionsEnabled;
      if (typeof patch.autoAcceptPermissions === 'boolean') state.autoAcceptPermissions = patch.autoAcceptPermissions;
      if (Array.isArray(patch.allowedOpenIds)) state.allowedOpenIds = patch.allowedOpenIds.map(String).map((item) => item.trim()).filter(Boolean);
      if (Array.isArray(patch.allowedChatIds)) state.allowedChatIds = patch.allowedChatIds.map(String).map((item) => item.trim()).filter(Boolean);
      return state;
    });
  };

  // Asynchronous Feishu completion/error receipts are opt-in per session through
  // metadata (`openchamber.feishuReminder === true`), which only the desktop
  // session toggle writes. A /dd command's own reply is sent inline by
  // `runTaskReply` / `sendRendered` and never consults this gate, so a Feishu
  // command always answers its source chat regardless of the session toggle.
  // Receipts are also suppressed while a /dd run is active, because that run's
  // execution report is already the receipt.
  const shouldNotifyFeishuSession = async (sessionId: string, directory?: string): Promise<boolean> => {
    if (!sessionId) return false;
    if (ddStore.runs.isActiveRun(sessionId)) return false;
    if (typeof getSession !== 'function') return false;
    try {
      const result = await getSession(sessionId, directory);
      if (result == null) {
        logger.warn?.('[Feishu] failed to read session metadata: empty response');
        return false;
      }
      if (isRecord(result) && result.ok === false) {
        logger.warn?.('[Feishu] failed to read session metadata:', result.error || result.status);
        return false;
      }
      let session: Record<string, unknown>;
      if (isRecord(result) && result.ok === true && Object.prototype.hasOwnProperty.call(result, 'data')) {
        session = isRecord(result.data) ? result.data : {};
      } else {
        session = isRecord(result) ? result : {};
      }
      if (ddStore.runs.isActiveRun(sessionId)) return false;
      const metadata = isRecord(session.metadata) ? session.metadata : {};
      const openchamber = isRecord(metadata.openchamber) ? metadata.openchamber : {};
      return openchamber.feishuReminder === true;
    } catch (error) {
      logger.warn?.('[Feishu] failed to read session metadata:', isRecord(error) ? error.message : error);
      return false;
    }
  };

  return {
    handleIncoming,
    handleCardAction,
    handlePermissionAsked,
    getStatus,
    getConfig,
    saveConfig,
    shouldNotifyFeishuSession,
    helpText: HELP_TEXT,
  };
};
