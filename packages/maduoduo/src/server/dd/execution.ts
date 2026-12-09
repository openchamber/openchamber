import type { OpenCodeHttpClient, OpenCodeHttpResult } from './opencode.js';

const isRecord = (value: unknown): value is Record<string, unknown> => (
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)
);

const sleep = (ms: number, signal?: AbortSignal): Promise<void> => new Promise((resolve) => {
  const timer = setTimeout(resolve, ms);
  if (signal) {
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      resolve();
    }, { once: true });
  }
});

// OpenCode 2.x flattens message records (`type`/`content`/`text`); the 1.x shape
// wrapped them in `info`/`parts`. Support both so execution logic is unchanged.
const messageInfo = (message: unknown): Record<string, unknown> => {
  if (!isRecord(message)) return {};
  const info = message.info;
  return isRecord(info) ? info : message;
};

const messageRole = (message: unknown): string => {
  const info = messageInfo(message);
  const role = info.role ?? info.type;
  return typeof role === 'string' ? role : '';
};

const messageParts = (message: unknown): unknown[] => {
  if (!isRecord(message)) return [];
  if (Array.isArray(message.parts)) return message.parts;
  if (Array.isArray(message.content)) return message.content;
  if (typeof message.text === 'string') return [{ type: 'text', text: message.text }];
  return [];
};

// OpenCode marks each assistant step with a `finish`; a step that ends in tool
// calls reports `tool-calls` and is followed by another assistant message. Only
// a terminal finish ends the turn, so the run must not report on `tool-calls`
// (that produced "empty" reports for any tool-using task).
export const isTerminalAssistantFinish = (finish: unknown): boolean => typeof finish === 'string'
  && finish.length > 0
  && finish !== 'tool-calls';

export const extractText = (parts: unknown): string => (Array.isArray(parts) ? parts : [])
  .filter((part) => isRecord(part) && part.type === 'text' && typeof part.text === 'string')
  .map((part) => (isRecord(part) && typeof part.text === 'string' ? part.text : ''))
  .join('\n')
  .trim();

export interface DdSessionSummary {
  sessionId: string;
  name: string;
  workspace: string;
  updatedAtMs: number;
  parentID: string;
  discoveryDirectory: string;
  status?: string;
  [key: string]: unknown;
}

export const normalizeSession = (item: unknown, directory?: string): DdSessionSummary => {
  const info = isRecord(item) ? item : {};
  const time = isRecord(info.time) ? info.time : {};
  const location = isRecord(info.location) ? info.location : {};
  const updated = Number(time.updated || time.created || 0);
  return {
    sessionId: typeof info.id === 'string' ? info.id : '',
    name: typeof info.title === 'string' && info.title.trim() ? info.title.trim() : '',
    workspace: typeof info.directory === 'string' && info.directory
      ? info.directory
      : (typeof location.directory === 'string' && location.directory ? location.directory : (directory || '')),
    updatedAtMs: Number.isFinite(updated) ? updated : 0,
    parentID: typeof info.parentID === 'string' ? info.parentID : '',
    discoveryDirectory: directory || '',
  };
};

export const mergeSessions = (sessions: DdSessionSummary[], limit: number): DdSessionSummary[] => {
  const byId = new Map<string, DdSessionSummary>();
  for (const session of sessions) {
    if (!session?.sessionId || session.parentID) continue;
    const existing = byId.get(session.sessionId);
    if (!existing || session.updatedAtMs > existing.updatedAtMs) {
      byId.set(session.sessionId, session);
    }
  }
  return Array.from(byId.values())
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .slice(0, limit);
};

const mapLimit = async <T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> => {
  const results: R[] = [];
  let cursor = 0;
  const workers = new Array(Math.max(1, Math.min(limit, items.length))).fill(null).map(async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
};

export interface DdContext {
  contextState: string;
  usedTokens?: number | null;
  limitTokens: number;
  percent: number | null;
}

export const contextFromMessages = (messages: unknown, limitTokens: number): DdContext => {
  const list = Array.isArray(messages) ? messages : [];
  if (list.length === 0) {
    return { contextState: 'empty', usedTokens: 0, limitTokens, percent: 0 };
  }
  const assistants = list.filter((message) => messageRole(message) === 'assistant');
  const latest = assistants[assistants.length - 1];
  const tokens = latest ? messageInfo(latest).tokens : null;
  if (!isRecord(tokens)) {
    return { contextState: 'unavailable', limitTokens, percent: null, usedTokens: null };
  }
  const used = Number(tokens.input || 0) + Number(tokens.output || 0) + Number(tokens.reasoning || 0);
  const percent = limitTokens > 0 ? (used / limitTokens) * 100 : null;
  return { contextState: 'available', usedTokens: used, limitTokens, percent };
};

export interface DdLogger {
  warn?: (...args: unknown[]) => void;
  error?: (...args: unknown[]) => void;
}

export type DdEnv = Record<string, string | undefined>;

export interface CreateDdExecutionOptions {
  opencode: OpenCodeHttpClient;
  logger?: DdLogger;
  env?: DdEnv;
}

export interface DdRunTaskArgs {
  sessionId: string;
  directory?: string;
  text?: string;
  model?: unknown;
  agent?: string;
  signal?: AbortSignal;
  onProgress?: (progress: { elapsedMs: number }) => unknown;
  permissions?: (sessionId: string, replied: Set<string>) => unknown;
  questions?: (sessionId: string, answered: Set<string>) => unknown;
}

export interface DdRunTaskResult {
  ok: boolean;
  status?: string;
  finish?: string;
  finalText?: string;
  context?: DdContext;
  elapsedMs?: number;
  stopped?: boolean;
  error?: string;
}

export interface DdCreateSessionResult {
  ok: boolean;
  sessionId?: string;
  error?: string;
  data?: unknown;
}

export interface DdCompactResult {
  ok: boolean;
  error?: string;
  before?: DdContext;
  after?: DdContext;
}

export interface DdExecution {
  contextLimit: number;
  discoverSessions(options?: { enrich?: number }): Promise<{ sessions: DdSessionSummary[]; total: number; contextLimit: number }>;
  sessionContext(sessionId: string, directory?: string): Promise<DdContext>;
  sessionBelongsTo(sessionId: string, rootSessionId: string, directory?: string): Promise<boolean>;
  sessionModel(sessionId: string, directory?: string): Promise<string>;
  contextFromMessages(messages: unknown, limitTokens: number): DdContext;
  runTask(args: DdRunTaskArgs): Promise<DdRunTaskResult>;
  createEmptySession(options?: { directory?: string; title?: string }): Promise<DdCreateSessionResult>;
  compactSession(sessionId: string, options?: { directory?: string; providerID?: string; modelID?: string }): Promise<DdCompactResult>;
  tail(sessionId: string, options?: { directory?: string; mode?: 'last' | 'full' | 'count'; count?: number }): Promise<string[]>;
  listModels(): Promise<string[]>;
  isHealthy(): Promise<boolean>;
  listPermissions(directory?: string): Promise<unknown[]>;
  replyPermission(sessionId: string, requestId: string, reply: string, directory?: string): Promise<unknown>;
  listQuestions(directory?: string): Promise<unknown[]>;
  replyQuestion(sessionId: string, formId: string, answers: string[][], directory?: string): Promise<unknown>;
  rejectQuestion(sessionId: string, formId: string, directory?: string): Promise<unknown>;
  restoreSessionModel(sessionId: string, directory?: string): Promise<OpenCodeHttpResult>;
  abortSession(sessionId: string, directory?: string): Promise<OpenCodeHttpResult>;
}

export const createDdExecution = ({ opencode, logger = console, env = process.env }: CreateDdExecutionOptions): DdExecution => {
  const sessionLimit = Number(env.DD_BRIDGE_SESSION_LIMIT) || 500;
  const discoveryConcurrency = Number(env.DD_BRIDGE_SERVER_DISCOVERY_CONCURRENCY) || 4;
  const contextLimit = Number(env.OPENCODE_CONTEXT_LIMIT_TOKENS || env.OPENCODE_CONTEXT_WINDOW) || 1000000;
  const eventTimeoutMs = (Number(env.DD_BRIDGE_EVENT_TIMEOUT_SECONDS) || 3600) * 1000;
  const progressIntervalMs = (Number(env.DD_BRIDGE_SERVER_PROGRESS_INTERVAL_SECONDS) || 180) * 1000;
  const pollMs = Math.max(1000, (Number(env.DD_BRIDGE_PERMISSION_POLL_SECONDS) || 2) * 1000);

  const discoverSessions = async ({ enrich = 10 }: { enrich?: number } = {}): Promise<{ sessions: DdSessionSummary[]; total: number; contextLimit: number }> => {
    const projects = await opencode.listProjects();
    const directories = new Set<string>();
    for (const project of Array.isArray(projects) ? projects : []) {
      if (!isRecord(project)) continue;
      const worktree = project.worktree || project.directory || project.canonical;
      if (typeof worktree === 'string' && worktree && worktree !== '/') directories.add(worktree);
    }
    const global = await opencode.listSessionsGlobal(sessionLimit);
    const perDirectory = await mapLimit(Array.from(directories), discoveryConcurrency, async (directory) => {
      const list = await opencode.listSessionsForDirectory(directory);
      return list.map((item) => normalizeSession(item, directory));
    });
    const sessions = mergeSessions(
      [
        ...global.map((item) => normalizeSession(item, isRecord(item) && typeof item.directory === 'string' ? item.directory : '')),
        ...perDirectory.flat(),
      ],
      enrich,
    );

    // Enrich status per workspace (bounded set of directories).
    const statusDirs = Array.from(new Set(sessions.map((session) => session.workspace).filter(Boolean))).slice(0, 10);
    const statusesByDir = new Map<string, Record<string, unknown>>();
    await Promise.all(statusDirs.map(async (directory) => {
      statusesByDir.set(directory, await opencode.sessionStatus(directory));
    }));
    for (const session of sessions) {
      const statuses = statusesByDir.get(session.workspace) || {};
      const raw = statuses[session.sessionId];
      let type = '';
      if (typeof raw === 'string') {
        type = raw;
      } else if (isRecord(raw)) {
        const candidate = raw.type || raw.status;
        type = typeof candidate === 'string' ? candidate : '';
      }
      session.status = String(type || 'recent').toLowerCase();
    }
    return { sessions, total: sessions.length, contextLimit };
  };

  const sessionContext = async (sessionId: string, directory?: string): Promise<DdContext> => {
    const messages = await opencode.listMessages(sessionId, { directory, limit: 30 });
    return contextFromMessages(messages, contextLimit);
  };

  const sessionBelongsTo = async (sessionId: string, rootSessionId: string, directory?: string): Promise<boolean> => {
    if (!sessionId || !rootSessionId) return false;
    if (sessionId === rootSessionId) return true;
    const seen = new Set<string>();
    let current: string | undefined = sessionId;
    while (current && !seen.has(current)) {
      seen.add(current);
      const session = await opencode.getSession(current, directory);
      current = isRecord(session) && typeof session.parentID === 'string' ? session.parentID : '';
      if (current === rootSessionId) return true;
    }
    return false;
  };

  // The session's current model as `provider/model`. The session record is
  // authoritative (a /dd task switches the model temporarily and restores it
  // afterwards, so the last assistant message can be stale); fall back to the
  // most recent message that carries a model.
  const sessionModel = async (sessionId: string, directory?: string): Promise<string> => {
    if (!sessionId) return '';
    try {
      const session = await opencode.getSession(sessionId, directory);
      const info = isRecord(session) ? session : {};
      const model = isRecord(info.model) ? info.model : {};
      const providerRaw = typeof model.providerID === 'string' ? model.providerID : '';
      const modelRaw = typeof model.id === 'string'
        ? model.id
        : (typeof model.modelID === 'string' ? model.modelID : '');
      const providerID = providerRaw.trim();
      const modelID = modelRaw.trim();
      if (providerID && modelID) return `${providerID}/${modelID}`;
    } catch {
      // fall through to message history
    }
    try {
      const messages = await opencode.listMessages(sessionId, { directory, limit: 20 });
      const list = Array.isArray(messages) ? messages : [];
      for (let i = list.length - 1; i >= 0; i -= 1) {
        const info = messageInfo(list[i]);
        const model = isRecord(info.model) ? info.model : {};
        const providerRaw = typeof model.providerID === 'string' && model.providerID.trim()
          ? model.providerID
          : info.providerID;
        const modelRaw = typeof model.id === 'string' && model.id.trim()
          ? model.id
          : (typeof model.modelID === 'string' && model.modelID.trim() ? model.modelID : info.modelID);
        const providerID = typeof providerRaw === 'string' ? providerRaw.trim() : '';
        const modelID = typeof modelRaw === 'string' ? modelRaw.trim() : '';
        if (providerID && modelID) return `${providerID}/${modelID}`;
      }
    } catch {
      return '';
    }
    return '';
  };

  // Sends a task and waits for the next assistant turn to finish.
  const runTask = async ({
    sessionId,
    directory,
    text,
    model,
    agent,
    signal,
    onProgress,
    permissions,
    questions,
  }: DdRunTaskArgs): Promise<DdRunTaskResult> => {
    const startedAt = Date.now();
    const before = await opencode.listMessages(sessionId, { directory, limit: 50 });
    const baselineAssistantIds = new Set<string>();
    for (const message of before) {
      const info = messageInfo(message);
      if (messageRole(message) === 'assistant' && typeof info.id === 'string' && info.id) baselineAssistantIds.add(info.id);
    }

    const promptResult = await opencode.promptAsync(sessionId, {
      directory,
      model,
      agent,
      parts: [{ type: 'text', text: String(text || '') }],
    });
    // Best-effort: a run may switch the session model before prompting, so put the
    // session back on its previous model however the run ends (success, stop,
    // timeout, or a thrown error).
    const restoreModel = async (): Promise<void> => {
      try {
        await opencode.restoreSessionModel(sessionId, directory);
      } catch (error) {
        logger.warn?.('[dd] restore session model failed:', isRecord(error) ? error.message : error);
      }
    };
    if (!promptResult.ok) {
      await restoreModel();
      return { ok: false, status: 'error', error: promptResult.error || 'prompt_failed' };
    }

    let lastProgressAt = Date.now();
    const repliedPermissions = new Set<string>();
    const answeredQuestions = new Set<string>();
    try {
      while (true) {
        await sleep(pollMs, signal);
        if (signal?.aborted) {
          await opencode.abortSession(sessionId, directory);
          return { ok: false, status: 'stopped', stopped: true };
        }
        if (Date.now() - startedAt > eventTimeoutMs) {
          await opencode.abortSession(sessionId, directory);
          return { ok: false, status: 'timeout', stopped: true, error: '任务超时，已中止。' };
        }

        if (permissions) {
          try {
            await permissions(sessionId, repliedPermissions);
          } catch (error) {
            logger.warn?.('[dd] permission handling failed:', isRecord(error) ? error.message : error);
          }
        }

        if (questions) {
          try {
            await questions(sessionId, answeredQuestions);
          } catch (error) {
            logger.warn?.('[dd] question handling failed:', isRecord(error) ? error.message : error);
          }
        }

        const messages = await opencode.listMessages(sessionId, { directory, limit: 50 });
        const assistants = messages.filter((message) => messageRole(message) === 'assistant');
        // Detect this turn's terminal assistant by message id, not by list length:
        // once the 50-message window is saturated, new assistants push old ones
        // out and the count stays flat, so a `length > baseline` check never fires
        // and the run polls until timeout (no execution report).
        let terminal: unknown | null = null;
        for (let i = assistants.length - 1; i >= 0; i -= 1) {
          const message = assistants[i];
          const info = messageInfo(message);
          if (typeof info.id !== 'string' || !info.id || baselineAssistantIds.has(info.id)) continue;
          if (!isTerminalAssistantFinish(info.finish)) continue;
          const time = isRecord(info.time) ? info.time : {};
          if (Number(time.created || 0) >= startedAt - 1000) {
            terminal = message;
            break;
          }
        }
        if (terminal !== null) {
          const info = messageInfo(terminal);
          const finish = typeof info.finish === 'string' ? info.finish : '';
          const context = contextFromMessages(messages, contextLimit);
          return {
            ok: finish === 'stop',
            status: finish === 'stop' ? 'ok' : 'error',
            finish,
            finalText: extractText(messageParts(terminal)),
            context,
            elapsedMs: Date.now() - startedAt,
          };
        }

        if (Date.now() - lastProgressAt > progressIntervalMs) {
          lastProgressAt = Date.now();
          if (typeof onProgress === 'function') {
            try {
              await onProgress({ elapsedMs: Date.now() - startedAt });
            } catch (error) {
              logger.warn?.('[dd] progress callback failed:', isRecord(error) ? error.message : error);
            }
          }
        }
      }
    } finally {
      await restoreModel();
    }
  };

  const createEmptySession = async ({ directory, title }: { directory?: string; title?: string } = {}): Promise<DdCreateSessionResult> => {
    const result = await opencode.createSession({ directory, title });
    if (!result.ok) {
      return { ok: false, error: result.error || 'create_session_failed' };
    }
    const data = isRecord(result.data) ? result.data : {};
    const sessionId = typeof data.id === 'string'
      ? data.id
      : (typeof data.sessionID === 'string' ? data.sessionID : '');
    if (!sessionId) {
      return { ok: false, error: 'create_session_no_id' };
    }
    return { ok: true, sessionId, data: result.data };
  };

  const compactSession = async (
    sessionId: string,
    { directory, providerID, modelID }: { directory?: string; providerID?: string; modelID?: string } = {},
  ): Promise<DdCompactResult> => {
    const before = await sessionContext(sessionId, directory);
    const result = await opencode.summarize(sessionId, { directory, providerID, modelID });
    if (!result.ok) {
      return { ok: false, error: result.error || 'summarize_failed', before };
    }
    const after = await sessionContext(sessionId, directory);
    return { ok: true, before, after };
  };

  const tail = async (
    sessionId: string,
    { directory, mode = 'last', count = 1 }: { directory?: string; mode?: 'last' | 'full' | 'count'; count?: number } = {},
  ): Promise<string[]> => {
    const messages = await opencode.listMessages(sessionId, { directory, limit: 50 });
    const withText = messages
      .map((message) => ({
        role: messageRole(message),
        text: extractText(messageParts(message)),
      }))
      .filter((item) => item.text);
    const assistants = withText.filter((item) => item.role === 'assistant');
    if (mode === 'last') return assistants.slice(-1).map((item) => item.text);
    const take = Math.max(1, Math.min(10, count));
    return withText.slice(-take).map((item) => `${item.role === 'user' ? '你' : '码多多'}：${item.text}`);
  };

  const listModels = (): Promise<string[]> => opencode.listModels();
  const isHealthy = (): Promise<boolean> => opencode.isHealthy();
  const listPermissions = (directory?: string): Promise<unknown[]> => opencode.listPermissions(directory);
  const replyPermission = (sessionId: string, requestId: string, reply: string, directory?: string): Promise<OpenCodeHttpResult> => opencode.replyPermission(sessionId, requestId, reply, directory);
  const listQuestions = (directory?: string): Promise<unknown[]> => opencode.listQuestions(directory);
  const replyQuestion = (sessionId: string, formId: string, answers: string[][], directory?: string): Promise<OpenCodeHttpResult> => opencode.replyQuestion(sessionId, formId, answers, directory);
  const rejectQuestion = (sessionId: string, formId: string, directory?: string): Promise<OpenCodeHttpResult> => opencode.rejectQuestion(sessionId, formId, directory);
  const restoreSessionModel = (sessionId: string, directory?: string): Promise<OpenCodeHttpResult> => opencode.restoreSessionModel(sessionId, directory);
  const abortSession = (sessionId: string, directory?: string): Promise<OpenCodeHttpResult> => opencode.abortSession(sessionId, directory);

  return {
    contextLimit,
    discoverSessions,
    sessionContext,
    sessionBelongsTo,
    sessionModel,
    contextFromMessages,
    runTask,
    createEmptySession,
    compactSession,
    tail,
    listModels,
    isHealthy,
    listPermissions,
    replyPermission,
    listQuestions,
    replyQuestion,
    rejectQuestion,
    restoreSessionModel,
    abortSession,
  };
};
