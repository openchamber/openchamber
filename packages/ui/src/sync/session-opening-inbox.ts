import type { PendingInboxMessage } from "@/lib/opencode/client"
import type { DirectoryStore } from "./child-store"
import { mergePendingInboxRecords, type OptimisticItem } from "./optimistic"

type Inbox = readonly PendingInboxMessage[] | null
type InboxStore = { getState(): DirectoryStore; setState(patch: Partial<DirectoryStore>): void }
type InboxOwner = {
  snapshot: { generation: number }
  optimistic: Map<string, OptimisticItem>
  inboxSeeded: boolean
  openingInbox?: OpeningInboxRead
}

export type OpeningInboxRead = { generation: number; removed: Set<string>; read: Promise<Inbox> }

function seedInbox(sessionID: string, entry: InboxOwner, store: InboxStore, items: Inbox): void {
  if (!items) return
  entry.inboxSeeded = true
  if (!items.length) return
  try {
    const patch = mergePendingInboxRecords(store.getState(), sessionID, items, entry.optimistic)
    if (patch) store.setState(patch)
  } catch {
    // A malformed inbox record must not fail an already-loaded transcript.
  }
}

export function readOpeningInbox(sessionID: string, entry: InboxOwner, store: InboxStore, isCurrent: () => boolean, readInbox: () => Promise<Inbox>): Promise<Inbox> {
  if (entry.openingInbox?.generation === entry.snapshot.generation) return entry.openingInbox.read
  const removed = new Set<string>()
  const read = readInbox().then((items) => {
    if (!isCurrent()) return null
    const kept = items?.filter((item) => !removed.has(item.info.id)) ?? null
    seedInbox(sessionID, entry, store, kept)
    return kept
  }).finally(() => { if (entry.openingInbox?.read === read) delete entry.openingInbox })
  entry.openingInbox = { generation: entry.snapshot.generation, removed, read }
  return read
}
