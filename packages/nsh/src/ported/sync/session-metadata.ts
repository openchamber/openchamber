import type { Metadata, Session } from "@/lib/opencode/model";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { updateSessionMetadataFromCurrent } from "@/sync/session-metadata-helpers";
import { useSessionUIStore } from "@/sync/session-ui-store";

// packages/ui's sync/session-actions writes session metadata, but that module
// also carries the per-event sync layer NSH runs in Rust (shared-modules.json
// "hot"). These are its metadata write and the lookups it needs, over the same
// server route (session-metadata-helpers) and the stores NSH shares. It does
// not register the session's directory (sync/sync-refs) or mirror it into the
// live per-directory stores (sync/live-session-writes): in NSH those stores are
// filled from the native session lists (src/state/sync-bridge), and NSH never
// sets the live-store registry packages/ui's mirror writes to.

export const isStaleRuntime = (expectedRuntimeKey: string | undefined): boolean =>
  expectedRuntimeKey !== undefined && getRuntimeKey() !== expectedRuntimeKey;

export function getGlobalSessionSnapshot(sessionId: string): Session | null {
  const global = useGlobalSessionsStore.getState();
  return [...global.activeSessions, ...global.archivedSessions].find((session) => session.id === sessionId) ?? null;
}

function getSessionDirectory(sessionId: string): string | undefined {
  const globalSession = getGlobalSessionSnapshot(sessionId);
  const globalDirectory = globalSession ? resolveGlobalSessionDirectory(globalSession) ?? undefined : undefined;
  return globalDirectory
    || useSessionUIStore.getState().getDirectoryForSession(sessionId)
    || useDirectoryStore.getState().currentDirectory
    || undefined;
}

export async function patchSessionMetadata(
  sessionId: string,
  directory: string | null | undefined,
  updater: (metadata: Metadata) => Metadata,
  expectedRuntimeKey?: string,
  condition?: "preferred" | "required",
): Promise<Session> {
  if (isStaleRuntime(expectedRuntimeKey)) throw new Error("runtime changed");
  const targetDirectory = directory ?? getSessionDirectory(sessionId);
  const current = await opencodeClient.getSession(sessionId, targetDirectory);
  const updated = await updateSessionMetadataFromCurrent(current, targetDirectory, updater, () => isStaleRuntime(expectedRuntimeKey), condition);
  if (isStaleRuntime(expectedRuntimeKey)) throw new Error("runtime changed");
  useGlobalSessionsStore.getState().upsertSession(updated);
  return updated;
}
