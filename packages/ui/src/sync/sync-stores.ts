import { opencodeClient } from "@/lib/opencode/client"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { ChildStoreManager } from "./child-store"
import { openCodeStartupSignal } from "./opencode-startup-gate"
import { SessionMessageLoader } from "./session-message-loader"
import { seedDirectorySessions } from "./session-records"

export type SyncStores = { childStores: ChildStoreManager; messageLoader: SessionMessageLoader }

export const createSyncStores = (): SyncStores => {
  const childStores = new ChildStoreManager({ seedSessions: seedDirectorySessions })
  return {
    childStores,
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey: getRuntimeKey() }, openCodeStartupSignal),
  }
}
