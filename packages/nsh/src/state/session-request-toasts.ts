import { toast } from "@/components/ui";
import type { SyncEvent } from "@/lib/opencode/events";
import { getPermissionToastKey } from "@/sync/permission-toast";
import {
  getFormToastKey,
  notifyFormCreated,
  notifyPermissionAsked,
  pendingFormToastIds,
  pendingPermissionToastIds,
} from "@/sync/sync-request-notifications";

const settle = (pending: Set<string>, kind: "permission" | "form", key: string | null): void => {
  if (!key) return;
  pending.delete(key);
  toast.dismiss(`${kind}-${key}`);
};

export function announceRequest(directory: string, event: SyncEvent): void {
  switch (event.type) {
    case "permission.asked":
      notifyPermissionAsked(event.properties, directory);
      return;
    case "form.created":
      notifyFormCreated(event.properties.form, directory);
      return;
    case "permission.replied":
      settle(pendingPermissionToastIds, "permission", getPermissionToastKey(event.properties.sessionID, event.properties.requestID));
      return;
    case "form.settled":
      settle(pendingFormToastIds, "form", getFormToastKey(event.properties.sessionID, event.properties.formID));
      return;
  }
}
