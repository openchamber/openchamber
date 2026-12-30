import React from "react"
import { create } from "zustand"
import type { Metadata, Session } from "@/lib/opencode/model"
import { withSessionMetadata } from "@/lib/opencode/projection"
import { captureRuntimeInstance } from "@/lib/runtime-switch"
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import type { SessionMetadataUpdateResult } from "./session-archive-batch"
import { buildMetadataMergePatch } from "./session-metadata-helpers"
import { mapWithConcurrency } from "@/lib/concurrency"

type FieldLens<T> = {
  read: (session: Session) => T
  write: (session: Session, value: T) => Session
}

type PendingField<T> = {
  count: number
  writes: number
  base: T
  shown: T
  confirmed: { write: number; value: T } | null
  isCurrentRuntime: () => boolean
}

type FieldEdit<T> = {
  confirm: (value: T) => Session | null
  fail: () => void
}

const readRecord = (sessionId: string): Session | undefined => useGlobalSessionsStore.getState().entityById.get(sessionId)

function createFieldEdits<T>(lens: FieldLens<T>) {
  const pending = new Map<string, PendingField<T>>()

  const settle = (sessionId: string, entry: PendingField<T>): Session | null => {
    entry.count -= 1
    if (entry.count > 0) return readRecord(sessionId) ?? null
    if (pending.get(sessionId) === entry) pending.delete(sessionId)
    if (!entry.isCurrentRuntime()) return null
    const current = readRecord(sessionId)
    if (!current) return null
    if (lens.read(current) !== entry.shown) return current
    if (entry.confirmed) {
      if (lens.read(current) === entry.confirmed.value) return current
      const confirmed = lens.write(current, entry.confirmed.value)
      useGlobalSessionsStore.getState().upsertSession(confirmed)
      return confirmed
    }
    const restored = lens.write(current, entry.base)
    useGlobalSessionsStore.getState().upsertSession(restored)
    return restored
  }

  return (held: Session, next: T): FieldEdit<T> => {
    const sessionId = held.id
    const isCurrentRuntime = captureRuntimeInstance()
    const existing = pending.get(sessionId)
    const entry: PendingField<T> = existing && existing.isCurrentRuntime()
      ? existing
      : { count: 0, writes: 0, base: lens.read(held), shown: lens.read(held), confirmed: null, isCurrentRuntime }
    if (entry === existing && lens.read(held) !== entry.shown) entry.base = lens.read(held)
    entry.count += 1
    entry.writes += 1
    const write = entry.writes
    entry.shown = next
    pending.set(sessionId, entry)
    useGlobalSessionsStore.getState().upsertSession(lens.write(held, next))
    let settled = false
    return {
      confirm: (value) => {
        if (settled) return readRecord(sessionId) ?? null
        settled = true
        if (!entry.confirmed || entry.confirmed.write < write) entry.confirmed = { write, value }
        return settle(sessionId, entry)
      },
      fail: () => {
        if (settled) return
        settled = true
        settle(sessionId, entry)
      },
    }
  }
}

export const showSessionMetadata = createFieldEdits<Metadata | undefined>({
  read: (session) => session.metadata,
  write: (session, metadata) => withSessionMetadata(session, metadata ?? {}),
})

export const showSessionTitle = createFieldEdits<string>({
  read: (session) => session.title,
  write: (session, title) => ({ ...session, title }),
})

export async function writeShownMetadata(
  held: Session,
  updater: (metadata: Metadata) => Metadata,
  write: (patch: Metadata) => Promise<SessionMetadataUpdateResult>,
): Promise<Session> {
  const current = held.metadata ?? {}
  const next = updater(current)
  const patch = buildMetadataMergePatch(current, next)
  if (Object.keys(patch).length === 0) return held
  const edit = showSessionMetadata(held, next)
  const result = await write(patch)
  if (result.outcome !== "updated") {
    edit.fail()
    throw new Error(`session metadata update failed: ${result.reason}`)
  }
  return edit.confirm(result.metadata) ?? withSessionMetadata(held, result.metadata)
}

export async function writeShownTitle(held: Session, title: string, rename: () => Promise<void>): Promise<Session | null> {
  const edit = showSessionTitle(held, title)
  try {
    await rename()
  } catch (error) {
    edit.fail()
    throw error
  }
  return edit.confirm(title)
}

const ROW_WRITE_CONCURRENCY = 4

const EMPTY_IDS: ReadonlySet<string> = new Set()

export const usePendingSessionRemovalStore = create<{ ids: ReadonlySet<string> }>(() => ({ ids: EMPTY_IDS }))

export const useSessionsAwaitingDeleteStore = create<{ ids: ReadonlySet<string> }>(() => ({ ids: EMPTY_IDS }))

export function holdSessionsForDelete(ids: readonly string[]): () => void {
  const releaseRows = hideSessionsUntilSettled(ids)
  useSessionsAwaitingDeleteStore.setState((state) => ({ ids: new Set([...state.ids, ...ids]) }))
  return () => {
    useSessionsAwaitingDeleteStore.setState((state) => ({ ids: new Set([...state.ids].filter((id) => !ids.includes(id))) }))
    releaseRows()
  }
}

const removalHolds = new Map<string, number>()

const publishRemovals = (): void => {
  usePendingSessionRemovalStore.setState({ ids: removalHolds.size === 0 ? EMPTY_IDS : new Set(removalHolds.keys()) })
}

export function hideSessionsUntilSettled(ids: Iterable<string>): () => void {
  const held = [...new Set(ids)]
  if (held.length === 0) return () => {}
  for (const id of held) removalHolds.set(id, (removalHolds.get(id) ?? 0) + 1)
  publishRemovals()
  let released = false
  return () => {
    if (released) return
    released = true
    for (const id of held) {
      const count = (removalHolds.get(id) ?? 1) - 1
      if (count <= 0) removalHolds.delete(id)
      else removalHolds.set(id, count)
    }
    publishRemovals()
  }
}

export async function whileRowsHidden<T>(ids: Iterable<string>, run: () => Promise<T>): Promise<T> {
  const release = hideSessionsUntilSettled(ids)
  try {
    return await run()
  } finally {
    release()
  }
}

export function mapRowsWhileHidden<R>(ids: string[], run: (id: string) => Promise<R>): Promise<R[]> {
  return whileRowsHidden(ids, () => mapWithConcurrency(ids, ROW_WRITE_CONCURRENCY, run))
}

export function withoutPendingRemovals<T extends { id: string }>(sessions: T[], pending: ReadonlySet<string>): T[] {
  if (pending.size === 0) return sessions
  const kept = sessions.filter((session) => !pending.has(session.id))
  return kept.length === sessions.length ? sessions : kept
}

export function useWithoutPendingRemovals<T extends { id: string }>(sessions: T[]): T[] {
  const pending = usePendingSessionRemovalStore((state) => state.ids)
  return React.useMemo(() => withoutPendingRemovals(sessions, pending), [pending, sessions])
}
