import { isServerOffline } from '@/lib/server-offline';
import type { TerminalAPI } from './api/types';
import { upstreamKeyOf } from './locations/location';
import { traitsOf } from './locations/traits';
import { normalizeTerminalDirectory } from './pathNormalization';
import { groupTerminalSessionsByDirectory, reconcileTerminalSessionAuthority } from './projectActionTerminal';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { subscribeOpenchamberEvents } from './openchamberEvents';

type AuthorityResult = NonNullable<Awaited<ReturnType<typeof reconcileTerminalSessionAuthority>>>;
type RevisionCapture = (directory: string) => ReadonlyMap<string, number>;
type Listener = (result: AuthorityResult) => void;
type Scope = { listeners: Set<Listener>; capture: RevisionCapture };
type Observation = { scopes: Map<string, Scope>; refresh: () => void; close: () => void };
const observations = new WeakMap<TerminalAPI, Map<string, Observation>>();
const listingFor = (key: string) => traitsOf(key).ownServer ? key : '';

export const refreshTerminalSessionObservation = (terminal: TerminalAPI, directory: string): void => {
  observations.get(terminal)?.get(listingFor(normalizeTerminalDirectory(directory)))?.refresh();
};

export const observeTerminalSessions = (
  terminal: TerminalAPI,
  directory: string,
  captureStartedActionMutationRevisions: RevisionCapture,
  listener: Listener,
): (() => void) => {
  if (!terminal.listSessions) return () => {};
  const key = normalizeTerminalDirectory(directory);
  const listing = listingFor(key);
  let listings = observations.get(terminal);
  if (!listings) {
    listings = new Map();
    observations.set(terminal, listings);
  }
  let observation = listings.get(listing);
  if (!observation) {
    const scopes = new Map<string, Scope>();
    let closed = false;
    let inFlight = false;
    let refreshAgain = false;
    let queued = false;
    let generation = 0;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = 2000;
    const active = () => document.visibilityState !== 'hidden' && !isServerOffline();
    const refresh = () => {
      if (closed || !active()) return;
      if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null; }
      if (inFlight) { refreshAgain = true; return; }
      if (queued) return;
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (closed || !active()) return;
        inFlight = true;
        refreshAgain = false;
        const startedGeneration = generation;
        const runtimeKey = getRuntimeKey();
        const startedScopes = new Map(scopes);
        let succeeded = false;
        void reconcileTerminalSessionAuthority(terminal, listing, {
          captureStartedActionMutationRevisions: () => {
            const revisions = new Map<string, number>();
            for (const [directory, scope] of startedScopes) {
              for (const [action, revision] of scope.capture(directory)) revisions.set(action, revision);
            }
            return revisions;
          },
        }).then(result => {
          if (closed || generation !== startedGeneration || runtimeKey !== getRuntimeKey() || !result) return;
          succeeded = true;
          retryDelay = 2000;
          const byDirectory = groupTerminalSessionsByDirectory(result.sessions);
          for (const [directory, scope] of startedScopes) {
            if (scopes.get(directory) !== scope) continue;
            const sessions = directory ? byDirectory.get(directory) ?? [] : result.sessions;
            for (const notify of scope.listeners) notify({ ...result, sessions });
          }
        }).catch(() => { /* Keep failed invalidations pending until authority answers. */ }).finally(() => {
          inFlight = false;
          if (closed || !active()) return;
          if (refreshAgain) refresh();
          else if (!succeeded) {
            retryTimer = setTimeout(() => { retryTimer = null; refresh(); }, retryDelay);
            retryDelay = Math.min(retryDelay * 2, 60_000);
          }
        });
      });
    };
    const runtimeChanged = () => { generation += 1; refresh(); };
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    const stopRuntimeListener = subscribeRuntimeEndpointChanged(runtimeChanged);
    const upstream = upstreamKeyOf(listing);
    const stopEvents = subscribeOpenchamberEvents(event => {
      if (event.type === 'event-stream-ready' ||
          (event.type === 'terminal-sessions-changed' && (event.upstream === 'host' || event.upstream === upstream))) {
        refresh();
      }
    });
    observation = {
      scopes,
      refresh,
      close: () => {
        closed = true;
        if (retryTimer !== null) clearTimeout(retryTimer);
        window.removeEventListener('focus', refresh);
        window.removeEventListener('online', refresh);
        document.removeEventListener('visibilitychange', refresh);
        stopRuntimeListener();
        stopEvents();
      },
    };
    listings.set(listing, observation);
  }
  let scope = observation.scopes.get(key);
  if (!scope) {
    scope = { listeners: new Set(), capture: captureStartedActionMutationRevisions };
    observation.scopes.set(key, scope);
  }
  scope.listeners.add(listener);
  observation.refresh();
  return () => {
    scope.listeners.delete(listener);
    if (scope.listeners.size > 0) return;
    observation.scopes.delete(key);
    if (observation.scopes.size > 0) return;
    observation.close();
    listings.delete(listing);
    if (listings.size === 0) observations.delete(terminal);
  };
};
