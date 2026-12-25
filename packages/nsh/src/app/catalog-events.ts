import { Workspace, type SessionEventNotice } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import { refreshSpacesJourney, useSpacesStore } from "@/lib/spaces/spaces-store";
import { ChildStoreManager } from "@/sync/child-store";
import { forgetMcpStatus, scheduleMcpStatusRefresh } from "@/sync/dormant-locations";
import { scheduleCatalogReload } from "@/sync/sync-catalog-refresh";

import { classifyNotice } from "../state/session-event-notices";

const childStores = new ChildStoreManager();
const updateListeners = new Set<(version: string) => void>();

export function subscribeOpenCodeUpdateAvailable(listener: (version: string) => void): () => void {
  updateListeners.add(listener);
  return () => {
    updateListeners.delete(listener);
  };
}

const rereadSpaces = () => void refreshSpacesJourney().catch(() => undefined);

function applySpaceNotice(change: ReturnType<typeof classifyNotice>): void {
  const spaces = useSpacesStore.getState();
  if (change.kind === "space-progress") {
    const known = spaces.noteProgress(change.properties);
    if (!known || change.properties.step === "ready" || change.properties.step === "failed") rereadSpaces();
  } else if (change.kind === "space-task-title") {
    if (!spaces.noteTaskTitle(change.properties.spaceId, change.properties.taskTitle)) rereadSpaces();
  } else if (change.kind === "space-setup") rereadSpaces();
}

export function applyCatalogNotices(notices: readonly SessionEventNotice[]): void {
  for (const notice of notices) {
    const change = classifyNotice(notice);
    if (change.kind !== "events") {
      applySpaceNotice(change);
      continue;
    }
    for (const { directory, event } of change.events) {
      const own = directory && directory !== "global" ? directory : null;
      if (event.type === "location.shutdown") {
        if (own && own !== opencodeClient.getDirectory()) forgetMcpStatus(own);
      } else if (event.type === "mcp.status.changed" && own) scheduleMcpStatusRefresh(own);
      else if (event.type === "catalog.updated") {
        scheduleCatalogReload(event.properties.kind, childStores, own);
        if (event.properties.kind === "project") void Workspace.loadOpencodeProjects().catch(() => undefined);
      } else if (event.type === "installation.update-available") updateListeners.forEach((listener) => listener(event.properties.version));
    }
  }
}

export function subscribeCatalogEvents(): void {
  Workspace.subscribeCatalogEvents(applyCatalogNotices);
}
