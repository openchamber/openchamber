import { traitsOf } from "@/lib/locations/traits";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";

export async function readSessionDescendants(sessionId: string, directory: string, assertRuntime: () => void) {
  const pending = [sessionId];
  const seen = new Set(pending);
  const descendants: Session[] = [];
  for (const parentID of pending) {
    const cursors = new Set<string>();
    let cursor: string | undefined;
    do {
      assertRuntime();
      const page = await opencodeClient.listSessionsPage({ parentID, directory, global: !traitsOf(directory).ownServer, cursor });
      assertRuntime();
      for (const session of page.sessions) {
        if (session.parentID !== parentID || seen.has(session.id)) continue;
        seen.add(session.id);
        pending.push(session.id);
        descendants.push(session);
      }
      cursor = page.cursor.next;
      if (cursor !== undefined) {
        if (!cursor || cursors.has(cursor) || page.sessions.length === 0) throw new Error("Session lineage pagination made no progress");
        cursors.add(cursor);
      }
    } while (cursor !== undefined);
  }
  return descendants;
}
