import type { SessionMessageRecord } from "@/lib/exportSession";
import { buildSessionMessageRecordsSnapshot } from "@/sync/session-message-records";

import { createRecordStores } from "../../state/record-stores";

type SessionTarget = { directory: string; sessionID: string };

export async function readSessionRecordsUntil(
  target: SessionTarget,
  enough: (records: SessionMessageRecord[]) => boolean,
  isCurrent: () => boolean,
): Promise<SessionMessageRecord[] | null> {
  const { childStores, messageLoader } = createRecordStores();
  const store = childStores.ensureChild(target.directory, { bootstrap: false });
  const release = messageLoader.retainSessionHistory(target);
  const records = () => buildSessionMessageRecordsSnapshot(store.getState(), target.sessionID).list;
  const visited = new Set<string>();
  try {
    await messageLoader.ensure(target, { force: true });
    while (isCurrent()) {
      const snapshot = messageLoader.getSnapshot(target);
      if (snapshot.status === "error") throw snapshot.error ?? new Error("Session history could not be loaded");
      const loaded = records();
      if (snapshot.complete || enough(loaded)) return loaded;
      if (!snapshot.cursor || visited.has(snapshot.cursor)) throw new Error("Session history pagination made no progress");
      visited.add(snapshot.cursor);
      await messageLoader.loadOlder(target);
    }
    return null;
  } finally {
    release();
    messageLoader.dispose();
  }
}
