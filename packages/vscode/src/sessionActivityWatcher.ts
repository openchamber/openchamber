import { OpenCode, type OpenCodeClient, type OpenCodeEvent } from '@opencode/client';
import type { OpenCodeManager } from './opencode';
import { openCodeTrust } from './opencodeTrust';

type ActivityPhase = 'idle' | 'busy' | 'cooldown';

interface SessionActivity {
  sessionId: string;
  phase: ActivityPhase;
  startedAt?: number;
}

type SessionActivitySnapshotEntry = {
  type: ActivityPhase;
  startedAgoMs?: number;
};

const sessionActivityPhases = new Map<string, { phase: ActivityPhase; updatedAt: number; startedAt?: number }>();
const sessionActivityCooldowns = new Map<string, NodeJS.Timeout>();
const SESSION_COOLDOWN_DURATION_MS = 2000;

let globalEventWatcherAbortController: AbortController | null = null;
let chatViewProvider: { postMessage: (message: unknown) => void } | null = null;
let globalEventWatcherRetryTimer: NodeJS.Timeout | null = null;
let globalEventWatcherStartToken = 0;
const sessionBusyListeners = new Set<(sessionId: string) => void>();

export const isSessionBusy = (sessionId: string): boolean =>
  sessionActivityPhases.get(sessionId)?.phase === 'busy';

export const onSessionBusyChange = (listener: (sessionId: string) => void) => {
  sessionBusyListeners.add(listener);
  return { dispose: () => { sessionBusyListeners.delete(listener); } };
};

const notifySessionBusyListeners = (sessionId: string): void => {
  for (const listener of sessionBusyListeners) listener(sessionId);
};

const clearGlobalEventWatcherRetry = (): void => {
  if (!globalEventWatcherRetryTimer) {
    return;
  }
  clearTimeout(globalEventWatcherRetryTimer);
  globalEventWatcherRetryTimer = null;
};

const createActivityClient = (manager: OpenCodeManager, baseUrl: string): OpenCodeClient => OpenCode.make({
  baseUrl: baseUrl.replace(/\/+$/, ''),
  headers: manager.getOpenCodeAuthHeaders(),
});

const reconcileSessionActivityFromStatus = async (client: OpenCodeClient, stopped: AbortSignal): Promise<void> => {
  const active = await client.session.active({ signal: AbortSignal.timeout(8_000) });
  if (stopped.aborted) return;
  const activeSessionIds = new Set(Object.keys(active || {}));

  for (const sessionId of activeSessionIds) {
    setSessionActivityPhase(sessionId, 'busy');
  }

  for (const sessionId of Array.from(sessionActivityPhases.keys())) {
    if (!activeSessionIds.has(sessionId)) {
      setSessionActivityPhase(sessionId, 'idle');
    }
  }
};

const setSessionActivityPhase = (sessionId: string, phase: ActivityPhase, startedAt?: number): void => {
  if (!sessionId) return;

  const existingTimer = sessionActivityCooldowns.get(sessionId);
  if (existingTimer) {
    clearTimeout(existingTimer);
    sessionActivityCooldowns.delete(sessionId);
  }

  const current = sessionActivityPhases.get(sessionId);
  if (current?.phase === phase) {
    if (phase === 'busy' && startedAt !== undefined && startedAt !== current.startedAt) {
      sessionActivityPhases.set(sessionId, { ...current, updatedAt: Date.now(), startedAt });
    }
    return;
  }

  sessionActivityPhases.set(sessionId, {
    phase,
    updatedAt: Date.now(),
    startedAt: phase === 'busy' ? startedAt : undefined,
  });
  notifySessionBusyListeners(sessionId);

  chatViewProvider?.postMessage({
    type: 'openchamber:session-activity',
    properties: {
      sessionId,
      phase,
    },
  });

  if (phase === 'cooldown') {
    const timer = setTimeout(() => {
      const now = sessionActivityPhases.get(sessionId);
      if (now?.phase === 'cooldown') {
        sessionActivityPhases.set(sessionId, { phase: 'idle', updatedAt: Date.now() });
        chatViewProvider?.postMessage({
          type: 'openchamber:session-activity',
          properties: {
            sessionId,
            phase: 'idle',
          },
        });
      }
      sessionActivityCooldowns.delete(sessionId);
    }, SESSION_COOLDOWN_DURATION_MS);
    sessionActivityCooldowns.set(sessionId, timer);
  }
};

export const getSessionActivitySnapshot = (): Record<string, SessionActivitySnapshotEntry> => {
  const now = Date.now();
  const snapshot: Record<string, SessionActivitySnapshotEntry> = {};
  for (const [sessionId, data] of sessionActivityPhases.entries()) {
    const entry: SessionActivitySnapshotEntry = { type: data.phase };
    if (data.phase === 'busy' && data.startedAt !== undefined) {
      entry.startedAgoMs = Math.max(0, now - data.startedAt);
    }
    snapshot[sessionId] = entry;
  }
  return snapshot;
};

const deriveSessionActivity = (event: OpenCodeEvent): SessionActivity | null => {
  switch (event.type) {
    case 'session.status': {
      const statusType = event.data.status.type;
      return {
        sessionId: event.data.sessionID,
        phase: statusType === 'busy' || statusType === 'retry' ? 'busy' : 'idle',
      };
    }
    case 'session.execution.started':
      return { sessionId: event.data.sessionID, phase: 'busy', startedAt: Date.now() };
    case 'session.execution.succeeded':
      return { sessionId: event.data.sessionID, phase: 'cooldown' };
    case 'session.execution.failed':
    case 'session.execution.interrupted':
      return { sessionId: event.data.sessionID, phase: 'idle' };
    case 'session.idle':
      return { sessionId: event.data.sessionID, phase: 'idle' };
    default:
      return null;
  }
};

const waitForOpenCodeApiUrl = async (manager: OpenCodeManager, timeoutMs = 30000) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const apiUrl = manager.getApiUrl();
    if (apiUrl) return apiUrl;
    await new Promise(r => setTimeout(r, 500));
  }
  return null;
};

export const startGlobalEventWatcher = async (
  manager: OpenCodeManager,
  provider: { postMessage: (message: unknown) => void }
): Promise<void> => {
  if (globalEventWatcherAbortController) {
    return;
  }

  const startToken = ++globalEventWatcherStartToken;
  clearGlobalEventWatcherRetry();
  chatViewProvider = provider;

  const apiUrl = await waitForOpenCodeApiUrl(manager);
  if (startToken !== globalEventWatcherStartToken) {
    return;
  }
  if (!apiUrl) {
    console.warn('[VSCode:Activity] OpenCode API URL unavailable; will retry');
    globalEventWatcherRetryTimer = setTimeout(() => {
      globalEventWatcherRetryTimer = null;
      if (startToken === globalEventWatcherStartToken) {
        void startGlobalEventWatcher(manager, provider);
      }
    }, 2000);
    return;
  }

  globalEventWatcherAbortController = new AbortController();
  const signal = globalEventWatcherAbortController.signal;

  let attempt = 0;

  const run = async (): Promise<void> => {
    while (!signal.aborted) {
      attempt += 1;

      try {
        const baseUrl = manager.getApiUrl();
        if (!baseUrl) {
          throw new Error('OpenCode API URL not available');
        }

        const client = createActivityClient(manager, baseUrl);
        let connected = false;

        for await (const event of client.event.subscribe({ signal })) {
          if (!connected) {
            connected = true;
            attempt = 0;
            console.log('[VSCode:Activity] connected');
            openCodeTrust.followLocations(true);
            try {
              await reconcileSessionActivityFromStatus(client, signal);
            } catch (error) {
              console.warn(
                '[VSCode:Activity] active session reconcile failed',
                error instanceof Error ? error.message : error,
              );
            }
          }

          if (event.type === 'location.shutdown' && event.location?.directory) {
            void openCodeTrust.forget(event.location.directory);
          }

          const activity = deriveSessionActivity(event);
          if (activity) {
            setSessionActivityPhase(activity.sessionId, activity.phase, activity.startedAt);
          }

          if (signal.aborted) {
            break;
          }
        }
      } catch (error) {
        if (signal.aborted) {
          return;
        }
        console.warn('[VSCode:Activity] disconnected', error instanceof Error ? error.message : error);
      }
      openCodeTrust.followLocations(false);

      const backoffMs = Math.min(1000 * Math.pow(2, Math.min(attempt, 5)), 30000);
      await new Promise(r => setTimeout(r, backoffMs));
    }
  };

  void run();
};

export const stopGlobalEventWatcher = (): void => {
  globalEventWatcherStartToken += 1;
  clearGlobalEventWatcherRetry();
  openCodeTrust.followLocations(false);

  if (globalEventWatcherAbortController) {
    try {
      globalEventWatcherAbortController.abort();
    } catch {
      // ignore
    }
  }
  globalEventWatcherAbortController = null;
  chatViewProvider = null;

  for (const timer of sessionActivityCooldowns.values()) {
    clearTimeout(timer);
  }
  sessionActivityCooldowns.clear();
  const knownSessionIds = Array.from(sessionActivityPhases.keys());
  sessionActivityPhases.clear();
  for (const sessionId of knownSessionIds) notifySessionBusyListeners(sessionId);
};

export const setChatViewProvider = (provider: { postMessage: (message: unknown) => void } | null): void => {
  chatViewProvider = provider;
};
