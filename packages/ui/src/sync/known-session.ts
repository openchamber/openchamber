import type { Session } from "@/lib/opencode/model"
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { getAllSyncSessionMap, getSyncSession, getSyncSessionDirectory } from "./sync-refs"

export function getKnownSession(sessionId: string): Session | undefined {
  return getSyncSession(sessionId) ?? useGlobalSessionsStore.getState().entityById.get(sessionId)
}

const mergedSessionMaps = new WeakMap<ReadonlyMap<string, Session>, { global: ReadonlyMap<string, Session>; merged: ReadonlyMap<string, Session> }>()

export function getKnownSessionMap(): ReadonlyMap<string, Session> {
  const active = getAllSyncSessionMap()
  const global = useGlobalSessionsStore.getState().entityById
  if (global.size === 0) return active
  const cached = mergedSessionMaps.get(active)
  if (cached?.global === global) return cached.merged
  let merged: Map<string, Session> | null = null
  for (const [sessionId, session] of global) {
    if (active.has(sessionId)) continue
    merged ??= new Map(active)
    merged.set(sessionId, session)
  }
  const result = merged ?? active
  mergedSessionMaps.set(active, { global, merged: result })
  return result
}

export function getKnownSessionDirectory(sessionId: string): string | null {
  const live = getSyncSessionDirectory(sessionId)
  if (live) return live
  const global = useGlobalSessionsStore.getState().entityById.get(sessionId)
  return global ? resolveGlobalSessionDirectory(global) : null
}
