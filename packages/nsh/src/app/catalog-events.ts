import { Workspace, type SessionEventNotice } from "openchamber-native";

import { ChildStoreManager } from "@/sync/child-store";
import { scheduleMcpStatusRefresh } from "@/sync/dormant-locations";
import { scheduleCatalogReload } from "@/sync/sync-catalog-refresh";

import { noticeEvents } from "../state/session-event-notices";

const childStores = new ChildStoreManager();

export function applyCatalogNotices(notices: readonly SessionEventNotice[]): void {
  for (const notice of notices) {
    for (const { directory, event } of noticeEvents(notice)) {
      const own = directory && directory !== "global" ? directory : null;
      if (event.type === "mcp.status.changed" && own) scheduleMcpStatusRefresh(own);
      else if (event.type === "catalog.updated") scheduleCatalogReload(event.properties.kind, childStores, own);
    }
  }
}

export function subscribeCatalogEvents(): void {
  Workspace.subscribeCatalogEvents(applyCatalogNotices);
}
