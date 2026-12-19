import { z } from 'zod';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { readWaitingPages, replaceWaitingPages } from '@/sync/global-blocking-requests';
import { resolveCachedSessionDirectory } from '@/sync/event-routing-index';
import { applyLaterPages, laterPagesUpdatedEventSchema, laterPagesSnapshotSchema, setLaterPagesMachineRead } from '@/sync/later-pages';
import { canDriveBrowserPage } from './browser/hostCapability';
import { parseBrowserControlEvent } from './browser/controlEvents';
import { buildControlStreamQuery, controlStreamSilenceLimitMs } from './controlStreamHeartbeat';
import { isVSCodeRuntime } from './desktop';
import { nodeDirectoryKey, nodeIdOfLocation } from './locations/location';
import { hostSessionStatusSnapshotSchema } from './opencode/session-status';
import { dispatchToolViewEvent } from './openchamberEvents';
import { readControlEvents } from './readControlEvents';
import { runtimeFetch } from './runtime-fetch';
import { workflowRunSchema } from './workflows/model';
import { useWorkflowRunsStore } from './workflows/store';
import { machineWorkflowRun } from './workflows/api';
import { afterDelay } from './timing/afterDelay';

const envelope = z.object({ type: z.string(), properties: z.record(z.string(), z.unknown()) });
const machinePath = z.string().regex(/^(?:\/|[A-Za-z]:[\\/])/);
const waitingPages = z.array(z.object({ id: z.string().min(1), title: z.string() }));

const laterReaders = new Map<string, () => Promise<void>>();

export const retryMachineLaterPages = (sessionId: string): Promise<void> => laterReaders.get(sessionId)?.() ?? Promise.resolve();

const connectToolView = (sessionId: string | null, directory: string | null) => {
    const node = nodeIdOfLocation(directory);
    if (!node || !sessionId || !directory || isVSCodeRuntime()) return;
    const controller = new AbortController();
    const { signal } = controller;
    let cancelRetry: (() => void) | undefined;
    let delay = 500;
    let newestRead: AbortController | undefined;
    const loadLater = async () => {
      if (signal.aborted) return;
      newestRead?.abort();
      const attempt = new AbortController();
      newestRead = attempt;
      const isCurrent = () => attempt === newestRead && !signal.aborted;
      const abort = () => attempt.abort();
      signal.addEventListener('abort', abort, { once: true });
      const cancelDeadline = afterDelay(15_000, abort);
      setLaterPagesMachineRead(sessionId, 'loading');
      try {
        const result = await runtimeFetch('/api/openchamber/render/later', { directory, query: { sessionId }, signal: attempt.signal });
        if (!result.ok) throw new Error(`Later pages failed to load (${result.status})`);
        const snapshot = laterPagesSnapshotSchema.parse(await result.json());
        if (!isCurrent()) return;
        applyLaterPages(snapshot.revision, sessionId, snapshot.pages.filter((p) => p.sessionID === sessionId), true);
        setLaterPagesMachineRead(sessionId, 'loaded');
      } catch {
        if (isCurrent()) setLaterPagesMachineRead(sessionId, 'failed');
      } finally {
        cancelDeadline();
        signal.removeEventListener('abort', abort);
      }
    };
    const machineStatusSchema = hostSessionStatusSnapshotSchema.extend({ machine: z.literal(node) });
    const loadWaitingPages = (stream: AbortSignal) => readWaitingPages(sessionId, directory, async () => {
      const result = await runtimeFetch('/api/sessions/status', { directory, signal: stream });
      if (!result.ok) return null;
      const snapshot = machineStatusSchema.safeParse(await result.json()).data;
      return snapshot?.pending && snapshot.complete !== false ? snapshot.pending[sessionId]?.pages ?? [] : null;
    }, resolveCachedSessionDirectory, stream);
    const receive = (raw: string, stream: AbortSignal) => {
      let wire: unknown;
      try { wire = JSON.parse(raw); } catch { return; }
      const event = envelope.safeParse(wire).data;
      if (!event) return;
      const { type, properties } = event;
      if (type === 'openchamber:event-stream-ready') {
        void useWorkflowRunsStore.getState().load(sessionId);
        void loadLater();
        const pages = waitingPages.safeParse(properties.pages).data;
        if (pages) replaceWaitingPages(sessionId, directory, pages, resolveCachedSessionDirectory);
        else void loadWaitingPages(stream);
        return;
      }
      if (type === 'openchamber:heartbeat') { delay = 500; return; }
      if (type === 'openchamber:browser-control-request') {
        const request = parseBrowserControlEvent(event);
        if (request?.type !== 'browser-control-request' || request.context.sessionId !== sessionId) return;
        dispatchToolViewEvent({ type, properties: { ...request, preferredConnectionId: null, context: { directory, sessionId } } });
        return;
      }
      if (type === 'openchamber:render-later.updated') {
        const update = laterPagesUpdatedEventSchema.safeParse(event).data?.properties;
        if (update?.sessionID === sessionId) applyLaterPages(update.revision, sessionId, update.pages.filter((p) => p.sessionID === sessionId), true);
        return;
      }
      if (type === 'openchamber:workflow-run') {
        const run = workflowRunSchema.safeParse(properties.run).data;
        if (run?.parentSessionId !== sessionId) return;
        dispatchToolViewEvent({ type, properties: { run: machineWorkflowRun(node, run) } });
        return;
      }
      if (type === 'openchamber:workflow-run-removed' && properties.parentSessionId === sessionId) dispatchToolViewEvent(event);
      if ((type === 'openchamber:page-waiting' || type === 'openchamber:page-settled') && properties.sessionID === sessionId) {
        dispatchToolViewEvent({ type, properties: { ...properties, directory } });
      }
      if (properties.sessionId !== sessionId) return;
      if (type === 'openchamber:file-open-request') {
        const path = machinePath.safeParse(properties.path).data;
        if (path) dispatchToolViewEvent({ type, properties: { path: nodeDirectoryKey(node, path), sessionId, directory } });
      }
      if (type === 'openchamber:plan-open-request' && typeof properties.grant === 'string') {
        const show = (raw: string | null) => {
          if (!signal.aborted) dispatchToolViewEvent({ type, properties: { ...properties, directory, nodePlan: { raw } } });
        };
        void runtimeFetch(`/api/openchamber/sessions/${encodeURIComponent(sessionId)}/tool-plan`, {
          method: 'POST', directory, signal, headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ grant: properties.grant }),
        }).then(async (response) => show(response.ok ? z.object({ raw: z.string() }).parse(await response.json()).raw : null)).catch(() => show(null));
      }
    };
    const connect = async () => {
      const attempt = new AbortController();
      const abort = () => attempt.abort();
      signal.addEventListener('abort', abort, { once: true });
      let cancelTimeout = afterDelay(controlStreamSilenceLimitMs(), abort);
      try {
        const result = await runtimeFetch(`/api/openchamber/sessions/${encodeURIComponent(sessionId)}/tool-events`, {
          directory, query: buildControlStreamQuery(canDriveBrowserPage()), signal: attempt.signal,
          headers: { Accept: 'text/event-stream' }, credentials: 'include',
        });
        if (result.ok && result.body) await readControlEvents(result.body, attempt.signal, (raw) => {
          cancelTimeout();
          cancelTimeout = afterDelay(controlStreamSilenceLimitMs(), abort);
          receive(raw, attempt.signal);
        });
        else {
          await result.body?.cancel();
          if (result.status === 403 || result.status === 404) delay = 30_000;
        }
      } catch { if (signal.aborted) return; }
      finally { cancelTimeout(); signal.removeEventListener('abort', abort); attempt.abort(); }
      if (signal.aborted) return;
      cancelRetry = afterDelay(delay, () => { void connect(); });
      delay = Math.min(delay * 2, 30_000);
    };
    laterReaders.set(sessionId, loadLater);
    void loadLater();
    void connect();
    return () => {
      controller.abort();
      cancelRetry?.();
      if (laterReaders.get(sessionId) === loadLater) laterReaders.delete(sessionId);
      setLaterPagesMachineRead(sessionId, null);
    };
};

export const subscribeNodeToolView = () => {
  let previousSession: string | null = null;
  let previousDirectory: string | null = null;
  let disconnect: (() => void) | undefined;
  const update = () => {
    const state = useSessionUIStore.getState();
    const id = state.currentSessionId;
    const directory = id ? state.currentSessionDirectory : null;
    if (id === previousSession && directory === previousDirectory) return;
    previousSession = id;
    previousDirectory = directory;
    disconnect?.();
    disconnect = connectToolView(id, directory);
  };
  update();
  const unsubscribe = useSessionUIStore.subscribe(update);
  return () => { unsubscribe(); disconnect?.(); };
};
