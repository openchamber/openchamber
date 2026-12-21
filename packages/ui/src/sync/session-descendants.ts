import type { Session } from "@/lib/opencode/model"
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { areChildSessionsWindowed } from "@/stores/childSessionsWindow"
import type { ChildStoreManager } from "./child-store"
import { computeSubtreeIds } from "./scoped-blocking-requests"

export type DescendantSession = {
  session: Session
  directory: string
}

export function readDescendantSessions(stores: ChildStoreManager | null, rootId: string): DescendantSession[] {
  if (!stores) return []

  const sessionsById = new Map<string, DescendantSession>()
  for (const [storeDirectory, store] of stores.children) {
    const state = store.getState()
    for (const session of state.session) {
      const directory = session.directory || storeDirectory
      const current = sessionsById.get(session.id)
      if (!current || session.directory) sessionsById.set(session.id, { session, directory })
    }
  }
  for (const session of areChildSessionsWindowed() ? useGlobalSessionsStore.getState().entityById.values() : []) {
    if (!session.parentID || session.time?.archived || sessionsById.has(session.id)) continue
    sessionsById.set(session.id, { session, directory: resolveGlobalSessionDirectory(session) ?? session.directory ?? "" })
  }

  const subtreeIds = computeSubtreeIds(
    [...sessionsById.values()].map(({ session }) => session),
    rootId,
  )
  subtreeIds.delete(rootId)
  return [...subtreeIds]
    .map((id) => sessionsById.get(id))
    .filter((entry): entry is DescendantSession => !!entry)
}
