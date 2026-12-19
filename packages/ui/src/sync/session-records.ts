import type { Session } from "@/lib/opencode/model"
import { normalizePath } from "@/lib/pathNormalization"
import { isDirectoryOfKnownSpace } from "@/lib/spaces/spaces-store"
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { Binary } from "./binary"

function areSessionsEqual(left: Session, right: Session): boolean {
  return JSON.stringify(left) === JSON.stringify(right)
}

export type SeedSessions = (cached: Session[], directory: string) => Session[]

const seededRecords = new WeakSet<Session>()

function globalRecordSupersedes(global: Session, local: Session): boolean {
  const { hasLoaded, mutationRevisionBySessionId } = useGlobalSessionsStore.getState()
  if (!hasLoaded && !mutationRevisionBySessionId.has(global.id)) return false
  return Boolean(global.time.archived) || global.time.updated >= local.time.updated
}

export const seedDirectorySessions: SeedSessions = (sessions, directory) => {
  if (!isDirectoryOfKnownSpace(directory)) return []
  const { entityById } = useGlobalSessionsStore.getState()
  const reconciled = sessions.flatMap((cached) => {
    const global = entityById.get(cached.id)
    if (!global || !globalRecordSupersedes(global, cached)) return [cached]
    if (global.time.archived) return []
    const globalDirectory = resolveGlobalSessionDirectory(global)
    return globalDirectory === directory || globalDirectory === resolveGlobalSessionDirectory(cached) ? [global] : []
  })
  for (const session of reconciled) seededRecords.add(session)
  return reconciled
}

export function withGlobalRecord(sessionID: string, local: Session | undefined, directory: string): Session | undefined {
  if (local && !seededRecords.has(local)) return local
  const global = useGlobalSessionsStore.getState().entityById.get(sessionID)
  if (!global || resolveGlobalSessionDirectory(global) !== normalizePath(directory)) return local
  if (local && !globalRecordSupersedes(global, local)) return local
  return global.time.archived ? undefined : global
}

export function upsertSessionRecord(current: Session[], incoming: Session): Session[] {
  const result = Binary.search(current, incoming.id, (session) => session.id)
  if (!result.found) return [...current.slice(0, result.index), incoming, ...current.slice(result.index)]
  if (areSessionsEqual(current[result.index], incoming)) return current
  const next = [...current]
  next[result.index] = incoming
  return next
}
