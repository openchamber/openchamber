import { isDesktopLocalClientRequest } from '../client-auth/desktop-local-token.js';
import { createDesktopUpdateActiveSessionReadiness, createDesktopWorkReaders } from '../desktop-update-idle-status.js';
import { isJsonObject } from '../event-stream/guards.js';
import { createSessionActivityProbe } from '../opencode/session-activity.js';
import { hasRelayProvenance } from '../relay/provenance.js';
import { isLoopbackBindHost } from '../security/bind-host.js';
import { getBearerTokenFromRequest } from '../ui-auth/ui-auth.js';
import type { OpenCodeRequests, ReadLocalPendingRequests } from '../../../contracts/lib/opencode/session-runtime.js';
import type * as API from '../../../contracts/lib/desktop-host/work.js';

export { createDesktopWorkReaders };
type Listener = Parameters<ReturnType<typeof API.createDesktopWork>['subscribe']>[0];
export const createDesktopWork: typeof API.createDesktopWork = ({
  connected, reconcileSessions, hasRunnableSession, hasRunnableWorkflow, readJobs, watchJobs, hasUnconfirmedSession = ids => ids.size > 0,
}) => {
  const listeners = new Set<Listener>();
  let connection: AbortController | undefined;
  let unconfirmed: ReadonlySet<string> | null = null;
  let jobs: boolean | null = null;
  let last: boolean | null = null;
  let reading = false;
  let stale = false;
  let jobsTimer: NodeJS.Timeout | undefined;
  let sessionsTimer: NodeJS.Timeout | undefined;
  let unwatch: (() => void) | undefined;
  function current() {
    if (jobs === true || hasRunnableWorkflow(unconfirmed)) return true;
    if (!unconfirmed) return null;
    if (hasRunnableSession(unconfirmed)) return true;
    return hasUnconfirmedSession(unconfirmed) ? null : jobs;
  }
  function changed() {
    if (!listeners.size) return;
    const next = current();
    if (next === last) return;
    last = next;
    for (const listener of listeners) listener(next);
  }
  function reset() {
    connection?.abort();
    connection = undefined;
    clearTimeout(jobsTimer);
    clearTimeout(sessionsTimer);
    unconfirmed = null;
    jobs = null;
    reading = false;
    stale = false;
  }
  async function refreshJobs(): Promise<void> {
    const signal = connection?.signal;
    if (!signal) return;
    if (reading) { stale = true; return; }
    clearTimeout(jobsTimer);
    reading = true;
    const result = await readJobs(signal).catch(() => null);
    if (signal.aborted) return;
    reading = false;
    if (stale) {
      stale = false;
      void refreshJobs();
      return;
    }
    jobs = result === null ? null : !!result?.some(job => job.kind !== 'subagent');
    changed();
    if (jobs !== false) jobsTimer = setTimeout(refreshJobs, 15000);
  }
  async function refreshSessions(signal: AbortSignal) {
    const result = await reconcileSessions(signal).catch(() => null);
    if (signal.aborted) return;
    unconfirmed = result;
    changed();
    if (!result || result.size) sessionsTimer = setTimeout(refreshSessions, 15000, signal);
  }
  function attach() {
    if (!listeners.size || !connected()) return;
    connection = new AbortController();
    void refreshSessions(connection.signal);
    void refreshJobs();
  }
  function disconnect() {
    reset();
    changed();
  }
  return {
    changed, refreshJobs, disconnect,
    reconnect() {
      disconnect();
      attach();
    },
    subscribe(listener) {
      const first = !listeners.size;
      listeners.add(listener);
      if (first) {
        last = current();
        unwatch = watchJobs?.(() => { void refreshJobs(); });
        attach();
      }
      listener(last);
      return () => {
        listeners.delete(listener);
        if (listeners.size) return;
        unwatch?.();
        unwatch = undefined;
        reset();
      };
    },
  };
};
type Client = Parameters<typeof API.createDesktopActivity>[0]['client'];
const pendingReader = (client: Client): ReadLocalPendingRequests => async (ids, signal, formsOnly) => {
  const result = new Map<string, OpenCodeRequests>();
  if (!ids.length) return result;
  const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]) };
  const { permission, session } = client();
  await Promise.allSettled(ids.map(async sessionID => {
    const [permissions, forms] = await Promise.all([
      formsOnly.has(sessionID) ? [] : permission.list({ sessionID }, options), session.form.list({ sessionID }, options),
    ]);
    result.set(sessionID, { permissions, forms });
  }));
  return result;
};
export const createDesktopActivity: typeof API.createDesktopActivity = ({
  buildOpenCodeUrl, getOpenCodeAuthHeaders, hub, isLocalOpenCode, client, sessions, workflows, isQuiet, onReconciled,
}) => {
  const probe = (signal?: AbortSignal) => createSessionActivityProbe({ buildOpenCodeUrl, getOpenCodeAuthHeaders, signal });
  const readPending = pendingReader(client);
  const readiness = createDesktopUpdateActiveSessionReadiness({
    readStatuses: () => probe().fetchActiveSessionStatuses(), isConnected: hub.isConnected, onReconciled,
    adoptRunning: (ids, readAt) => sessions.adoptRunningSessions(ids.filter(id => !isQuiet(id)), readAt),
  });
  const isReady = () => hub.isConnected() && readiness.isReady();
  const work = createDesktopWork({
    connected: hub.isConnected, hasUnconfirmedSession: sessions.hasActiveLocalSessionIn,
    async reconcileSessions(signal) {
      if (!isLocalOpenCode()) return new Set();
      await readiness.connect();
      return isReady() && !signal.aborted ? sessions.reconcileLocalPendingRequests(readPending, signal) : null;
    },
    hasRunnableSession: unconfirmed => isLocalOpenCode() && sessions.hasRunnableSession(unconfirmed),
    hasRunnableWorkflow: unconfirmed => workflows.hasRunnableWork(id =>
      unconfirmed !== null && !unconfirmed.has(id) && isLocalOpenCode() && sessions.canContinueLocalSession(id)),
    readJobs: async signal => isLocalOpenCode() ? probe(signal).fetchAllRunningBackgroundJobs({ includeSubagents: false }) : [],
    watchJobs: changed => hub.subscribeEvent(({ payload }) => {
      if (!isJsonObject(payload)) return;
      const event = isJsonObject(payload.payload) ? payload.payload : payload;
      if (event.type === 'experimental.job.updated') changed();
    }),
  });
  return {
    isReady, changed: work.changed, ensureReady: readiness.ensureReady, readJobs: () => probe().fetchAllRunningBackgroundJobs(),
    connect() {
      const ready = readiness.connect();
      work.reconnect();
      return ready;
    },
    disconnect() {
      readiness.disconnect();
      work.disconnect();
    },
    registerRoute(app, { hasDesktopRuntimeConfig, isAuthorized }) {
      if (!hasDesktopRuntimeConfig && process.env.OPENCHAMBER_ELECTRON_DEV !== '1') return;
      app.get('/api/desktop/work', async (req, res) => {
        const allowed = hasDesktopRuntimeConfig ? isDesktopLocalClientRequest(getBearerTokenFromRequest(req) ?? '', req)
          : isLoopbackBindHost(req.socket.remoteAddress ?? '') && !hasRelayProvenance(req) && await isAuthorized(req, res);
        if (!allowed) return res.sendStatus(403);
        if (res.destroyed) return;
        res.set({ 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store, no-transform' });
        const send = (byte: number) => res.write(Buffer.from([byte]));
        const unsubscribe = work.subscribe(working => send(working === null ? 2 : Number(working)));
        const heartbeat = setInterval(send, 5000, 3);
        res.on('close', () => {
          clearInterval(heartbeat);
          unsubscribe();
        });
      });
    },
  };
};
