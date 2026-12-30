import type { StoreApi } from "zustand"
import type { DirectoryStore } from "./child-store"

export type SessionMessageChange = {
  messagesChanged: boolean
  reset: boolean
  partMessageIDs: readonly string[]
}

type SessionMessageSubscriber = (change: SessionMessageChange) => void
const messageSubscribersByStore = new WeakMap<StoreApi<DirectoryStore>, Map<string, Set<SessionMessageSubscriber>>>()

const textShownListeners = new Set<() => void>()

export const onSessionTextShown = (listener: () => void): (() => void) => {
  textShownListeners.add(listener)
  return () => { textShownListeners.delete(listener) }
}

export const noteSessionTextShown = (): void => {
  for (const listener of textShownListeners) listener()
}

export function subscribeDirectorySessionMessages(
  store: StoreApi<DirectoryStore>,
  sessionID: string,
  listener: SessionMessageSubscriber,
): () => void {
  let bySession = messageSubscribersByStore.get(store)
  if (!bySession) {
    bySession = new Map()
    messageSubscribersByStore.set(store, bySession)
  }
  let listeners = bySession.get(sessionID)
  if (!listeners) {
    listeners = new Set()
    bySession.set(sessionID, listeners)
  }
  listeners.add(listener)
  if (listeners.size === 1) noteSessionTextShown()
  return () => {
    listeners?.delete(listener)
    if (listeners?.size === 0) bySession?.delete(sessionID)
    if (bySession?.size === 0) messageSubscribersByStore.delete(store)
  }
}

export const sessionMessageSubscribers = (store: StoreApi<DirectoryStore>) => messageSubscribersByStore.get(store)
