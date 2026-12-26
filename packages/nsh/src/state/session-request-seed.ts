import { opencodeClient } from "@/lib/opencode/client";
import type { HostSessionStatusSnapshot } from "@/lib/opencode/session-status";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { resolveGlobalSessionDirectory } from "@/stores/useGlobalSessionsStore";
import { readHostBlockingRequestsSnapshot } from "@/sync/global-blocking-requests";

import { sessionRecord } from "./session-records";

type PendingRequests = NonNullable<HostSessionStatusSnapshot["pending"]>;

export async function seedUnlistedSessionRequests(
  taken: HostSessionStatusSnapshot | null,
  onParent: (sessionId: string, parentId: string) => void,
): Promise<void> {
  const runtimeKey = getRuntimeKey();
  const isCurrent = () => runtimeKey === getRuntimeKey();
  const directories = new Map<string, string>();
  await readHostBlockingRequestsSnapshot(async () => {
    const snapshot = taken ?? await opencodeClient.getHostSessionStatusSnapshot();
    if (!snapshot?.pending || !isCurrent()) return null;
    const pending: PendingRequests = {};
    await Promise.all(Object.entries(snapshot.pending).map(async ([id, { permissions, forms }]) => {
      if (permissions.length === 0 && forms.length === 0) return;
      const session = sessionRecord(id) ?? await opencodeClient.getSessionUnscoped(id).catch(() => null);
      const directory = session && resolveGlobalSessionDirectory(session);
      if (!directory || !isCurrent()) return;
      if (session.parentID) onParent(id, session.parentID);
      directories.set(id, directory);
      pending[id] = { permissions, forms, pages: [] };
    }));
    return directories.size > 0 && isCurrent() ? { ...snapshot, pending, complete: false } : null;
  }, (id) => directories.get(id) ?? null);
}
