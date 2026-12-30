import type { Session } from "@/lib/opencode/model"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { mergeSessionDirectoryMetadata } from "@/stores/globalSessionStructure"
import { Binary } from "./binary"
import type { ChildStoreManager } from "./child-store"

type DirectoryState = ReturnType<ReturnType<ChildStoreManager["ensureChild"]>["getState"]>
type LiveSessionState = Pick<DirectoryState, "session" | "sessionRevision" | "sessionEventRevision" | "sessionDeletedRevision">
type LiveSessionStore = {
  getState(): LiveSessionState
  setState(patch: LiveSessionState & { sessionListSource: "live" }): void
}
type LiveSessionStores = {
  getChild(directory: string): LiveSessionStore | undefined
  children: Iterable<readonly [string, LiveSessionStore]>
}

let _stores: LiveSessionStores | null = null

export function setLiveSessionStores(childStores: LiveSessionStores | null): void {
  _stores = childStores
}

export function sessionsMutationPatch(state: LiveSessionState, sessionIds: Iterable<string>, deleted: boolean) {
  const revision = (state.sessionRevision ?? 0) + 1
  const sessionEventRevision = { ...(state.sessionEventRevision ?? {}) }
  const sessionDeletedRevision = { ...(state.sessionDeletedRevision ?? {}) }
  for (const sessionId of sessionIds) {
    if (deleted) {
      sessionDeletedRevision[sessionId] = revision
      delete sessionEventRevision[sessionId]
    } else {
      sessionEventRevision[sessionId] = revision
      delete sessionDeletedRevision[sessionId]
    }
  }
  return {
    sessionListSource: "live" as const,
    sessionRevision: revision,
    sessionEventRevision,
    sessionDeletedRevision,
  }
}

export function sessionMutationPatch(state: LiveSessionState, sessionId: string, deleted: boolean) {
  return sessionsMutationPatch(state, [sessionId], deleted)
}

function updateLiveSession(session: Session, directory?: string): boolean {
  const stores = _stores
  if (!stores) return false

  const candidates = directory
    ? ([[directory, stores.getChild(directory)]] as const)
    : stores.children

  for (const [, store] of candidates) {
    if (!store) continue
    const current = store.getState().session
    const index = current.findIndex((item) => item.id === session.id)
    if (index === -1) continue

    const next = [...current]
    next[index] = mergeSessionDirectoryMetadata(session, current[index])
    store.setState({ session: next, ...sessionMutationPatch(store.getState(), session.id, false) })
    return true
  }

  return false
}

export function insertLiveSession(session: Session, directory: string): void {
  // external: https://github.com/anomalyco/opencode/tree/v2.3.0/packages/core/src/session Forks publish no session.created event, so the directory store needs an explicit insert.
  const store = _stores?.getChild(directory)
  if (!store) return
  const state = store.getState()
  const sessions = [...state.session]
  const searchResult = Binary.search(sessions, session.id, (item) => item.id)
  if (searchResult.found) return
  sessions.splice(searchResult.index, 0, session)
  store.setState({ session: sessions, ...sessionMutationPatch(state, session.id, false) })
}

export function mirrorSessionIntoLiveStores(session: Session, directory?: string): void {
  if (directory && updateLiveSession(session, directory)) {
    return
  }
  updateLiveSession(session)
}

export function mirrorSessionIntoKnownStores(session: Session, directory?: string): void {
  useGlobalSessionsStore.getState().upsertSession(session)
  mirrorSessionIntoLiveStores(session, directory)
}
