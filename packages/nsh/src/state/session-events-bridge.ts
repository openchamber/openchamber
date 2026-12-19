import { computed, effect, untracked, type Accessor } from "nsh";
import { Workspace } from "openchamber-native";
import type { SessionEventNotice, SessionsByDirectory } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import type { SyncEvent } from "@/lib/opencode/events";
import { upstreamKeyOf } from "@/lib/locations/directoryKey";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { shouldConsumeBulkArchiveEcho } from "@/sync/bulk-archive-echo";
import {
  applyGlobalSessionStatusEvents,
  buildActiveListReconcileEvents,
  setSessionParentResolver,
  watchGlobalSessionStatusWrites,
} from "@/sync/global-session-status";
import { requestHostTurnStarts, seedGlobalSessionStatusFromHost } from "@/sync/host-session-status-seed";
import { hasPromptInFlight } from "@/sync/prompts-in-flight";
import { setHostTurnStartRequester } from "@/sync/session-activity-timing";
import { applySessionEventsToGlobalSessions } from "@/sync/session-event-router";
import { syncEventSessionID } from "@/lib/opencode/events";

import { select } from "./bind";
import { noticeEvents } from "./session-event-notices";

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
      if (event.type === "message.updated" || shouldConsumeBulkArchiveEcho(event, runtimeKey)) continue;
      records.push(event);
      const sessionID = syncEventSessionID(event);
      if (!sessionID) continue;
      if (notice.parentId) linkedParents.set(sessionID, notice.parentId);
      const owner = heldDirectory(sessionID) ?? directory;
      const own = statuses.get(owner);
      if (own) own.push(event);
      else statuses.set(owner, [event]);
    }
  }
  applySessionEventsToGlobalSessions(records);
  for (const [directory, events] of statuses) applyGlobalSessionStatusEvents(directory, events);
}

async function reconcileActiveSessions(listedDirectory: (sessionId: string) => string | null): Promise<void> {
  const runtimeKey = getRuntimeKey();
  const writes = watchGlobalSessionStatusWrites();
  try {
    const active = await opencodeClient.getActiveSessionStatuses();
    if (!active || runtimeKey !== getRuntimeKey()) return;
    const activeIds = new Set(Object.keys(active));
    for (const { id, parent } of await Workspace.parentsOf([...activeIds])) linkedParents.set(id, parent);
    if (runtimeKey !== getRuntimeKey()) return;
    const directoryOf = (sessionId: string) => heldDirectory(sessionId) ?? listedDirectory(sessionId);
    const events = buildActiveListReconcileEvents(activeIds, {
      skip: (sessionId) => writes.touched.has(sessionId) || hasPromptInFlight(sessionId),
      covers: (directory) => upstreamKeyOf(directory) === "host",
      resolveDirectory: (sessionId) => directoryOf(sessionId) ?? directoryOf(linkedParents.get(sessionId) ?? ""),
    });
    for (const [directory, payloads] of events) applyGlobalSessionStatusEvents(directory, payloads);
  } finally {
    writes.stop();
  }
}

export function bridgeSessionEvents(source: { sessions: Accessor<SessionsByDirectory>; connected: Accessor<boolean> }): void {
  setSessionParentResolver((sessionId) => (
    useGlobalSessionsStore.getState().entityById.get(sessionId)?.parentID ?? linkedParents.get(sessionId)
  ));
  setHostTurnStartRequester(requestHostTurnStarts);
  Workspace.subscribeSessionEvents(applySessionEventNotices);

  const listedDirectory = (sessionId: string): string | null => {
    for (const entry of untracked(source.sessions).entries) {
      const row = entry.items.find((item) => item.id === sessionId);
      if (row) return row.directory || entry.directory;
    }
    return null;
  };
  const connected = computed(source.connected);
  const loaded = select(useGlobalSessionsStore, (state) => state.hasLoaded);
  effect(() => {
    if (!connected() || !loaded()) return;
    untracked(() => {
      void reconcileActiveSessions(listedDirectory);
      void seedGlobalSessionStatusFromHost().catch(() => undefined);
    });
  });
}
