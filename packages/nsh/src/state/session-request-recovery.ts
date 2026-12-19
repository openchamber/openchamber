import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import {
  indexedBlockingRequestDirectories,
  indexedBlockingRequestSessionIds,
  settleAbsentBlockingRequests,
  useGlobalBlockingRequestsStore,
} from "@/sync/global-blocking-requests";
import { readLiveForms } from "@/sync/recoverable-questions";

type Indexed = ReturnType<typeof useGlobalBlockingRequestsStore.getState>["bySession"];
type Kind = "permissions" | "forms";

const indexed = (): Indexed => useGlobalBlockingRequestsStore.getState().bySession;

function reconcile<T extends { id: string; sessionID: string }>(
  directory: string,
  kind: Kind,
  live: readonly T[],
  beforeRead: Indexed,
): void {
  const bySession: Record<string, T[]> = {};
  for (const request of live) (bySession[request.sessionID] ??= []).push(request);
  settleAbsentBlockingRequests(directory, kind, indexedBlockingRequestSessionIds(directory), beforeRead, bySession);
}

export async function recoverRequestsAfterGap(reseed: () => Promise<void>): Promise<void> {
  const runtimeKey = getRuntimeKey();
  const isCurrent = () => runtimeKey === getRuntimeKey();
  await reseed().catch(() => undefined);
  if (!isCurrent()) return;
  const beforeRead = indexed();
  await Promise.allSettled([...indexedBlockingRequestDirectories()].flatMap((directory) => [
    opencodeClient.listPendingPermissions({ directories: [directory] }).then((live) => {
      if (!isCurrent()) return;
      reconcile(directory, "permissions", live, beforeRead);
    }),
    readLiveForms(() => opencodeClient.listPendingForms({ directories: [directory] }), (live) => {
      if (!isCurrent()) return;
      reconcile(directory, "forms", live, beforeRead);
    }),
  ]));
}
