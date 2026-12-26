import { cleanup, computed, effect, untracked, type Accessor } from "nsh";
import { Workspace } from "openchamber-native";
import type { SessionEventNotice, SessionsByDirectory } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import type { SyncEvent } from "@/lib/opencode/events";
import type { HostSessionStatusSnapshot } from "@/lib/opencode/session-status";
import { upstreamKeyOf } from "@/lib/locations/directoryKey";
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { shouldConsumeBulkArchiveEcho } from "@/sync/bulk-archive-echo";
import {
  applyGlobalSessionStatusEvents,
  buildActiveListReconcileEvents,
  setSessionParentResolver,
  useGlobalSessionStatusStore,
  watchGlobalSessionStatusWrites,
} from "@/sync/global-session-status";
import { applyGlobalBlockingRequestEvents, resetGlobalBlockingRequests } from "@/sync/global-blocking-requests";
import { requestHostTurnStarts, reseedGlobalSessionStatusFromHost, seedGlobalSessionStatusFromHost } from "@/sync/host-session-status-seed";
import { hasPromptInFlight } from "@/sync/prompts-in-flight";
import { setHostTurnStartRequester } from "@/sync/session-activity-timing";
import { getIndexedParentId } from "@/sync/session-children-window";
import { applySessionEventsToGlobalSessions } from "@/sync/session-event-router";
import { applyControlStreamOnlyEvent, isControlStreamOnlyEvent } from "@/sync/sync-control-events";
import { syncEventSessionID } from "@/lib/opencode/events";

import { select } from "./bind";
import { streamReconnects } from "./connection-bridge";
import { sessionRecord } from "./session-records";
import { noticeEvents } from "./session-event-notices";
import { recoverRequestsAfterGap } from "./session-request-recovery";
import { seedUnlistedSessionRequests } from "./session-request-seed";
import { announceRequest } from "./session-request-toasts";

const linkedParents = new Map<string, string>();

const heldDirectory = (sessionId: string): string | null => {
  const session = useGlobalSessionsStore.getState().entityById.get(sessionId);
  return session ? resolveGlobalSessionDirectory(session) : null;
};

export function applySessionEventNotices(notices: readonly SessionEventNotice[]): void {
  const records: SyncEvent[] = [];
  const statuses = new Map<string, SyncEvent[]>();
  const runtimeKey = getRuntimeKey();
  for (const notice of notices) {
    for (const { directory, event } of noticeEvents(notice)) {
      if (isControlStreamOnlyEvent(event)) {
        applyControlStreamOnlyEvent(event);
        continue;
      }
      if (event.type === "message.updated" || shouldConsumeBulkArchiveEcho(event, runtimeKey)) continue;
      records.push(event);
      const sessionID = syncEventSessionID(event);
      if (!sessionID) continue;
      if (notice.parentId) linkedParents.set(sessionID, notice.parentId);
      const owner = heldDirectory(sessionID) ?? directory;
      const own = statuses.get(owner);
      if (own) own.push(event);
      else statuses.set(owner, [event]);
      announceRequest(owner, event);
    }
  }
  applySessionEventsToGlobalSessions(records);
  for (const [directory, events] of statuses) {
    applyGlobalSessionStatusEvents(directory, events);
    applyGlobalBlockingRequestEvents(directory, events);
  }
}

export function showRunningSubagents(directory: string, childIds: readonly string[]): void {
  const { statusById, observedById } = useGlobalSessionStatusStore.getState();
  applyGlobalSessionStatusEvents(directory, childIds.filter((id) => !statusById.has(id) && !observedById.has(id)).map((id): SyncEvent => (
    { type: "session.status", properties: { sessionID: id, status: { type: "busy" } } }
  )));
}

const markedActive = (sessionId: string): boolean => useGlobalSessionStatusStore.getState().activeSessionIds.has(sessionId);

let reconciles = 0;

async function showUnlistedChildren(ids: readonly string[], skip: (sessionId: string) => boolean, isCurrent: () => boolean): Promise<void> {
  const revision = useGlobalSessionsStore.getState().mutationRevision;
  const read = await Promise.all(ids.map((id) => opencodeClient.getSessionUnscoped(id).catch(() => null)));
  if (!isCurrent()) return;
  for (const child of read) {
    const changed = child && (useGlobalSessionsStore.getState().mutationRevisionBySessionId.get(child.id) ?? 0) > revision;
    if (!child?.parentID || (changed && !sessionRecord(child.id))) continue;
    const running = markedActive(child.id);
    const directory = resolveGlobalSessionDirectory(child);
    if ((!running && skip(child.id)) || !directory || upstreamKeyOf(directory) !== "host") continue;
    if (!sessionRecord(child.id)) useGlobalSessionsStore.getState().upsertSession(child);
    if (!running) applyGlobalSessionStatusEvents(directory, [{ type: "session.status", properties: { sessionID: child.id, status: { type: "busy" } } }]);
  }
}

export async function reconcileActiveSessions(listedDirectory: (sessionId: string) => string | null): Promise<void> {
  const runtimeKey = getRuntimeKey();
  const reconcile = ++reconciles;
  const isCurrent = () => runtimeKey === getRuntimeKey() && reconcile === reconciles;
  const writes = watchGlobalSessionStatusWrites();
  try {
    const active = await opencodeClient.getActiveSessionStatuses();
    if (!active || runtimeKey !== getRuntimeKey()) return;
    const activeIds = new Set(Object.keys(active));
    for (const { id, parent } of await Workspace.parentsOf([...activeIds])) linkedParents.set(id, parent);
    if (runtimeKey !== getRuntimeKey()) return;
    const directoryOf = (sessionId: string) => heldDirectory(sessionId) ?? listedDirectory(sessionId);
    const skip = (sessionId: string) => writes.touched.has(sessionId) || hasPromptInFlight(sessionId);
    const unlisted = [...activeIds].filter((id) => !sessionRecord(id) && (markedActive(id) || !skip(id)));
    const events = buildActiveListReconcileEvents(activeIds, {
      skip,
      covers: (directory) => upstreamKeyOf(directory) === "host",
      resolveDirectory: (sessionId) => directoryOf(sessionId) ?? directoryOf(linkedParents.get(sessionId) ?? ""),
    });
    for (const [directory, payloads] of events) applyGlobalSessionStatusEvents(directory, payloads);
    await showUnlistedChildren(unlisted, skip, isCurrent);
  } finally {
    writes.stop();
  }
}

export const parentOfSession = (sessionId: string): string | undefined => (
  useGlobalSessionsStore.getState().entityById.get(sessionId)?.parentID ?? linkedParents.get(sessionId) ?? getIndexedParentId(sessionId) ?? undefined
);

const seedUnlisted = (taken: HostSessionStatusSnapshot | null) => (
  seedUnlistedSessionRequests(taken, (sessionId, parentId) => { linkedParents.set(sessionId, parentId); })
);

async function seedFromHost(): Promise<void> {
  let taken: HostSessionStatusSnapshot | null = null;
  await seedGlobalSessionStatusFromHost(async (machines) => {
    taken = await opencodeClient.getHostSessionStatusSnapshot(machines);
    return taken;
  });
  await seedUnlisted(taken);
}

async function reseedFromHost(): Promise<void> {
  await reseedGlobalSessionStatusFromHost();
  await seedUnlisted(null);
}

export function bridgeSessionEvents(source: { sessions: Accessor<SessionsByDirectory>; connected: Accessor<boolean> }): void {
  setSessionParentResolver(parentOfSession);
  setHostTurnStartRequester(requestHostTurnStarts);
  Workspace.subscribeSessionEvents(applySessionEventNotices);
  subscribeRuntimeEndpointWillChange(({ runtimeKey, previousRuntimeKey }) => {
    if (runtimeKey !== previousRuntimeKey) resetGlobalBlockingRequests();
  });

  const listedDirectory = (sessionId: string): string | null => {
    for (const entry of untracked(source.sessions).entries) {
      const row = entry.items.find((item) => item.id === sessionId);
      if (row) return row.directory || entry.directory;
    }
    return null;
  };
  const connected = computed(source.connected);
  const loaded = select(useGlobalSessionsStore, (state) => state.hasLoaded);
  let recovering = false;
  const recoverAfterWake = () => {
    if (recovering || !untracked(connected) || !untracked(loaded)) return;
    recovering = true;
    void recoverRequestsAfterGap(reseedFromHost).finally(() => { recovering = false; });
  };
  window.addEventListener("openchamber:system-resume", recoverAfterWake);
  cleanup(() => window.removeEventListener("openchamber:system-resume", recoverAfterWake));
  let recoveredGaps = untracked(streamReconnects);
  effect(() => {
    const gaps = streamReconnects();
    if (!connected() || !loaded()) return;
    untracked(() => {
      void reconcileActiveSessions(listedDirectory);
      if (gaps === recoveredGaps) {
        void seedFromHost().catch(() => undefined);
        return;
      }
      recoveredGaps = gaps;
      void recoverRequestsAfterGap(reseedFromHost);
    });
  });
}
