import type { Application, Request, Response } from '../shared/http-contracts.js';
import { isDesktopLocalClientRequest } from '../client-auth/desktop-local-token.js';
import { createDesktopUpdateActiveSessionReadiness, createDesktopWorkReaders } from '../desktop-update-idle-status.js';
import { createSessionActivityProbe, type SessionActivityOptions, type SessionActivityProbe } from '../opencode/session-activity.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { isJsonObject } from '../event-stream/guards.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { isLoopbackBindHost } from '../security/bind-host.js';
import { getBearerTokenFromRequest } from '../ui-auth/ui-auth.js';
import type { createSessionRuntime, OpenCodeRequests, ReadLocalPendingRequests } from '../opencode/session-runtime.js';
import type { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import type { createWorkflowRuntime } from '../workflows/runtime.js';

export { createDesktopWorkReaders };

type WorkListener = (working: boolean | null) => void;
const RECHECK_MS = 15_000;
const WORK_STREAM_HEARTBEAT_MS = 5_000;
const WORK_STREAM_HEARTBEAT = Buffer.from([3]);

export function createDesktopWork({ connected, reconcileSessions, hasRunnableSession, hasRunnableWorkflow, readJobs, watchJobs, hasUnconfirmedSession = (ids) => ids.size > 0 }: {
  connected: () => boolean;
  reconcileSessions: (signal: AbortSignal) => Promise<ReadonlySet<string> | null>;
  hasRunnableSession: (unconfirmed: ReadonlySet<string>) => boolean;
  hasRunnableWorkflow: (unconfirmed: ReadonlySet<string> | null) => boolean;
  readJobs: (signal: AbortSignal) => ReturnType<SessionActivityProbe['fetchAllRunningBackgroundJobs']>;
  watchJobs?: (changed: () => void) => () => void;
  hasUnconfirmedSession?: (ids: ReadonlySet<string>) => boolean;
}) {
  const listeners = new Set<WorkListener>();
  let connection: AbortController | undefined;
  let unconfirmedSessions: ReadonlySet<string> | null = null;
  let jobs: boolean | null = null;
  let last: boolean | null = null;
  let readingJobs = false;
  let jobsChanged = false;
  let retryJobs: ReturnType<typeof setTimeout> | undefined;
  let retrySessions: ReturnType<typeof setTimeout> | undefined;
  let unwatchJobs: (() => void) | undefined;
  const current = () => {
    if (jobs === true || hasRunnableWorkflow(unconfirmedSessions)) return true;
    if (!unconfirmedSessions) return null;
    if (hasRunnableSession(unconfirmedSessions)) return true;
    return hasUnconfirmedSession(unconfirmedSessions) ? null : jobs;
  };
  const changed = () => {
    if (!listeners.size) return;
    const next = current();
    if (next === last) return;
    last = next;
    for (const listener of listeners) listener(next);
  };
  const reset = () => {
    connection?.abort();
    connection = undefined;
    clearTimeout(retryJobs);
    clearTimeout(retrySessions);
    unconfirmedSessions = null;
    readingJobs = false;
    jobsChanged = false;
    jobs = null;
  };
  const refreshJobs = async () => {
    const signal = connection?.signal;
    if (!signal) return;
    if (readingJobs) {
      jobsChanged = true;
      return;
    }
    clearTimeout(retryJobs);
    readingJobs = true;
    const result = await readJobs(signal).catch(() => null);
    if (signal.aborted) return;
    readingJobs = false;
    if (jobsChanged) {
      jobsChanged = false;
      void refreshJobs();
      return;
    }
    jobs = result === null ? null : Boolean(result?.some((job) => job.kind !== 'subagent'));
    changed();
    if (jobs !== false) retryJobs = setTimeout(refreshJobs, RECHECK_MS);
  };
  const refreshSessions = async (signal: AbortSignal) => {
    const unconfirmed = await reconcileSessions(signal).catch(() => null);
    if (signal.aborted) return;
    unconfirmedSessions = unconfirmed;
    changed();
    if (!unconfirmed || unconfirmed.size) retrySessions = setTimeout(() => void refreshSessions(signal), RECHECK_MS);
  };
  const attach = () => {
    if (!listeners.size || !connected()) return;
    connection = new AbortController();
    void refreshSessions(connection.signal);
    void refreshJobs();
  };
  const reconnect = () => {
    reset();
    changed();
    attach();
  };
  const disconnect = () => {
    reset();
    changed();
  };
  const subscribe = (listener: WorkListener) => {
    const first = listeners.size === 0;
    listeners.add(listener);
    if (first) {
      last = current();
      unwatchJobs = watchJobs?.(() => void refreshJobs());
      attach();
    }
    listener(last);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) {
        unwatchJobs?.();
        unwatchJobs = undefined;
        reset();
      }
    };
  };
  return { subscribe, changed, reconnect, disconnect, refreshJobs };
}

function createLocalPendingRequestReader(client: () => ReturnType<typeof createOpenCodeClient>): ReadLocalPendingRequests {
  return async (ids, signal, formsOnly) => {
    const result = new Map<string, OpenCodeRequests>();
    if (!ids.length) return result;
    const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]) };
    const opencode = client();
    await Promise.all(ids.map(async (sessionID) => {
      try {
        const [permissions, forms] = await Promise.all([
          formsOnly.has(sessionID) ? [] : opencode.permission.list({ sessionID }, options),
          opencode.session.form.list({ sessionID }, options),
        ]);
        result.set(sessionID, { permissions, forms });
      } catch { return; }
    }));
    return result;
  };
}

export function createDesktopActivity({
  buildOpenCodeUrl,
  getOpenCodeAuthHeaders,
  hub,
  isLocalOpenCode,
  client,
  sessions,
  workflows,
  isQuiet,
  onReconciled,
}: Pick<SessionActivityOptions, 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders'> & {
  hub: Pick<ReturnType<typeof createGlobalMessageStreamHub>, 'isConnected' | 'subscribeEvent'>;
  isLocalOpenCode: () => boolean;
  client: () => ReturnType<typeof createOpenCodeClient>;
  sessions: Pick<ReturnType<typeof createSessionRuntime>, 'adoptRunningSessions' | 'reconcileLocalPendingRequests' | 'hasRunnableSession' | 'canContinueLocalSession' | 'hasActiveLocalSessionIn'>;
  workflows: Pick<ReturnType<typeof createWorkflowRuntime>, 'hasRunnableWork'>;
  isQuiet: (id: string) => boolean;
  onReconciled: () => void;
}) {
  const createProbe = (signal?: AbortSignal) => createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, signal });
  const readJobs = () => createProbe().fetchAllRunningBackgroundJobs();
  const readPending = createLocalPendingRequestReader(client);
  const readiness = createDesktopUpdateActiveSessionReadiness({
    readStatuses: () => createProbe().fetchActiveSessionStatuses(),
    isConnected: hub.isConnected,
    adoptRunning: (ids, readAt) => sessions.adoptRunningSessions(ids.filter((id) => !isQuiet(id)), readAt),
    onReconciled,
  });
  const isReady = () => hub.isConnected() && readiness.isReady();
  const work = createDesktopWork({
    connected: hub.isConnected,
    reconcileSessions: async (signal) => {
      if (!isLocalOpenCode()) return new Set<string>();
      await readiness.connect();
      if (!isReady() || signal.aborted) return null;
      return sessions.reconcileLocalPendingRequests(readPending, signal);
    },
    hasRunnableSession: (unconfirmed) => isLocalOpenCode() && sessions.hasRunnableSession(unconfirmed),
    hasUnconfirmedSession: sessions.hasActiveLocalSessionIn,
    hasRunnableWorkflow: (unconfirmed) => workflows.hasRunnableWork((id) =>
      unconfirmed !== null && !unconfirmed.has(id) && isLocalOpenCode() && sessions.canContinueLocalSession(id)),
    readJobs: (signal) => isLocalOpenCode() ? createProbe(signal).fetchAllRunningBackgroundJobs({ includeSubagents: false }) : Promise.resolve([]),
    watchJobs: (changed) => hub.subscribeEvent(({ payload }) => {
      if (!isJsonObject(payload)) return;
      const event = isJsonObject(payload.payload) ? payload.payload : payload;
      if (event.type === 'experimental.job.updated') changed();
    }),
  });
  return {
    connect: () => {
      const ready = readiness.connect();
      work.reconnect();
      return ready;
    },
    disconnect: () => {
      readiness.disconnect();
      work.disconnect();
    },
    ensureReady: readiness.ensureReady,
    isReady,
    readJobs,
    changed: work.changed,
    registerRoute: (
      app: Application,
      { hasDesktopRuntimeConfig, isAuthorized }: {
        hasDesktopRuntimeConfig: boolean;
        isAuthorized: (req: Request, res: Response) => Promise<boolean> | boolean;
      },
    ) => {
      if (!hasDesktopRuntimeConfig && process.env.OPENCHAMBER_ELECTRON_DEV !== '1') return;
      app.get('/api/desktop/work', async (req, res) => {
        const authorized = hasDesktopRuntimeConfig
          ? isDesktopLocalClientRequest(getBearerTokenFromRequest(req) ?? '', req)
          : isLoopbackBindHost(req.socket.remoteAddress ?? '') && !hasRelayProvenance(req) && await isAuthorized(req, res);
        if (!authorized) return res.sendStatus(403);
        if (res.destroyed) return;
        res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store, no-transform' });
        const unsubscribe = work.subscribe((working) => res.write(Buffer.from([working === null ? 2 : Number(working)])));
        const heartbeat = setInterval(() => res.write(WORK_STREAM_HEARTBEAT), WORK_STREAM_HEARTBEAT_MS);
        res.on('close', () => {
          clearInterval(heartbeat);
          unsubscribe();
        });
      });
    },
  };
}
