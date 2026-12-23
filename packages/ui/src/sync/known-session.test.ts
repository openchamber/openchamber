import { expect, test } from "bun:test"
import { OpenCode } from "@opencode/client"
import type { Session } from "@/lib/opencode/model"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { ChildStoreManager } from "./child-store"
import { getKnownSession, getKnownSessionDirectory, getKnownSessionMap } from "./known-session"
import { setSyncRefs } from "./sync-refs"

const session = (id: string, directory: string, archived = false): Session => ({
  id,
  projectID: "prj_1",
  title: id,
  directory,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: archived ? { created: 1, updated: 2, archived: 3 } : { created: 1, updated: 2 },
})

test("known session lookups fall back to archived sessions in the global store", () => {
  const manager = new ChildStoreManager()
  const sdk = OpenCode.make({ baseUrl: "http://localhost" })
  const active = session("ses_active", "/active")
  const archived = session("ses_archived", "/archived", true)
  const originalEntityById = useGlobalSessionsStore.getState().entityById
  try {
    manager.ensureChild("/active", { bootstrap: false }).setState({ session: [active] })
    setSyncRefs(sdk, manager, "/active")
    useGlobalSessionsStore.setState({ entityById: new Map([[active.id, active], [archived.id, archived]]) })

    expect(getKnownSession(archived.id)).toBe(archived)
    expect(getKnownSessionDirectory(archived.id)).toBe("/archived")
    expect(getKnownSessionDirectory(active.id)).toBe("/active")
    expect(getKnownSessionMap().get(archived.id)).toBe(archived)
  } finally {
    useGlobalSessionsStore.setState({ entityById: originalEntityById })
    setSyncRefs(sdk, new ChildStoreManager(), "")
  }
})
