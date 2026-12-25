import { opencodeClient } from "@/lib/opencode/client";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import type { SyncRuntime } from "@/sync/sync-runtime-context";

import { getRuntimeKey } from "./runtime-switch";

export function createRecordStores(): Pick<SyncRuntime, "childStores" | "messageLoader"> {
  const childStores = new ChildStoreManager({ seedsSessions: () => false });
  return { childStores, messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey: getRuntimeKey() }) };
}
