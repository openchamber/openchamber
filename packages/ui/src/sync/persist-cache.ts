
import { parseMetadata } from "@/lib/metadataParse"
import type { Session, Vcs } from "@/lib/opencode/model"
import type { ProjectMeta } from "./types"
import { getRuntimeKey, subscribeRuntimeEndpointWillChange } from "@/lib/runtime-switch"
import { countSyncPersistenceSerialization, countSyncPersistenceStorageWrite } from "./performance-diagnostics"
import { isChatDirectoryPath } from "@/lib/chatDirectories"
import { isVSCodeRuntime } from "@/lib/desktop"
import { clearSidebarRetainedSessionIds, getSidebarRetainedSessionIds } from "@/lib/sidebarRetainedSessions"
import { afterDelay } from "@/lib/timing/afterDelay"
import { z } from "zod"

const PERSISTED_SESSION_LIMIT = 50
const SESSION_CACHE_FALLBACK_LIMITS = [PERSISTED_SESSION_LIMIT, 25, 10, 5, 1, 0] as const
const SESSION_PERSIST_THROTTLE_MS = 10_000
const MANAGED_CHATS_CACHE_SCOPE = "openchamber:managed-chats"
const GLOBAL_SNAPSHOT_LIMITS = [200, 100, 50, 25, 10, 0] as const
const GLOBAL_SNAPSHOT_MAX_CHARS = 256 * 1024
const GLOBAL_SNAPSHOT_VERSION = 1

type PendingSessionWrite = {
  runtimeKey: string
  key: string
  sessions: Session[]
  write: () => void
}

const pendingSessionWrites = new Map<string, PendingSessionWrite>()
let cancelPendingSessionWrite: (() => void) | undefined


function hashCode(str: string): string {
  let hash = 0
  for (let i = 0; i < str.length; i++) {
    const chr = str.charCodeAt(i)
    hash = ((hash << 5) - hash) + chr
    hash |= 0
  }
  return Math.abs(hash).toString(36)
}

function legacyStoragePrefix(directory: string): string {
  const head = directory.slice(0, 12).replace(/[^a-zA-Z0-9]/g, "_")
  return `oc.dir.${head}.${hashCode(directory)}`
}

function storagePrefix(directory: string): string {
  return storagePrefixForRuntime(getRuntimeKey() || "local", directory)
}

function storagePrefixForRuntime(runtimeKey: string, directory: string): string {
  const head = directory.slice(0, 12).replace(/[^a-zA-Z0-9]/g, "_")
  return `oc.dir.v2.${head}.${hashCode(`${runtimeKey}\0${directory}`)}`
}


type CacheKey = "vcs" | "projectMeta" | "icon" | "sessions"

function cacheKey(directory: string, key: CacheKey): string {
  return `${storagePrefix(directory)}.${key}`
}

function legacyCacheKey(directory: string, key: CacheKey): string {
  return `${legacyStoragePrefix(directory)}.${key}`
}

function readCache<T>(directory: string, key: CacheKey): T | undefined {
  try {
    const currentKey = cacheKey(directory, key)
    if (key === "sessions") {
      const pending = pendingSessionWrites.get(currentKey)
      if (pending) return pending.sessions as T
    }
    const raw = localStorage.getItem(currentKey)
      ?? localStorage.getItem(legacyCacheKey(directory, key))
    if (!raw) return undefined
    return JSON.parse(raw) as T
  } catch {
    return undefined
  }
}

function writeCache<T>(directory: string, key: CacheKey, value: T | undefined): void {
  try {
    const currentKey = cacheKey(directory, key)
    if (value === undefined) {
      localStorage.removeItem(currentKey)
      localStorage.removeItem(legacyCacheKey(directory, key))
    } else {
      localStorage.setItem(currentKey, JSON.stringify(value))
      localStorage.removeItem(legacyCacheKey(directory, key))
    }
  } catch {
    // localStorage quota exceeded — ignore
  }
}

type RecencyRecord = Pick<Session, "id" | "parentID" | "time">

function sessionRecencyTimestamp(session: RecencyRecord): number {
  const updated = session.time?.updated
  if (typeof updated === "number" && Number.isFinite(updated)) return updated
  const created = session.time?.created
  return typeof created === "number" && Number.isFinite(created) ? created : 0
}

function recentSessionIds(sessions: readonly RecencyRecord[], limit: number): Set<string> {
  const cut = Float64Array.from(sessions, sessionRecencyTimestamp).sort()[sessions.length - limit] ?? -Infinity
  return new Set(
    sessions
      .filter((session) => sessionRecencyTimestamp(session) >= cut)
      .sort((left, right) => sessionRecencyTimestamp(right) - sessionRecencyTimestamp(left) || right.id.localeCompare(left.id))
      .slice(0, limit)
      .map((session) => session.id),
  )
}

type RetainedIds = ReadonlySet<string> | null

function withSidebarSessions(ids: Set<string>, sessions: readonly RecencyRecord[], retained: RetainedIds): Set<string> {
  if (!retained || retained.size === 0) return ids
  for (const session of sessions) if (retained.has(session.id)) ids.add(session.id)
  return ids
}

function storedSessionIds(key: string): string[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? "null")
    const records = Array.isArray(parsed) ? parsed : z.object({ sessions: z.array(z.unknown()) }).safeParse(parsed).data?.sessions ?? []
    return records.flatMap((record) => z.object({ id: z.string() }).safeParse(record).data?.id ?? [])
  } catch {
    return []
  }
}

function retainedIdsFor(key: string, sessions: readonly RecencyRecord[]): readonly string[] {
  const present = new Set(sessions.map((session) => session.id))
  return (getSidebarRetainedSessionIds() ?? storedSessionIds(key)).filter((id) => present.has(id))
}

function retainedPrefixes(ids: readonly string[]): RetainedIds[] {
  const prefixes: RetainedIds[] = [new Set(ids)]
  for (let length = Math.floor(ids.length / 2); length >= 1; length = Math.floor(length / 2)) prefixes.push(new Set(ids.slice(0, length)))
  return prefixes
}

function selectRecentSessions<T extends RecencyRecord>(sessions: T[], limit: number, retained: RetainedIds = null): T[] {
  if (sessions.length <= limit) return sessions
  const keptIds = withSidebarSessions(recentSessionIds(sessions, limit), sessions, retained)
  return sessions.filter((session) => keptIds.has(session.id))
}

function recentSessionsWithAncestors<T extends RecencyRecord>(sessions: T[], mostSessions: number): (limit: number, retained: RetainedIds) => T[] {
  if (sessions.length === 0) return () => sessions
  const newestIds = [...recentSessionIds(sessions, mostSessions)]
  const byId = new Map(sessions.map((session) => [session.id, session]))
  return (limit, retained) => {
    if (sessions.length <= limit) return sessions
    const keptIds = new Set(newestIds.slice(0, limit))
    for (const id of retained ?? []) if (byId.has(id)) keptIds.add(id)
    for (const id of [...keptIds]) {
      let parentID = byId.get(id)?.parentID
      while (parentID && !keptIds.has(parentID) && byId.has(parentID)) {
        keptIds.add(parentID)
        parentID = byId.get(parentID)?.parentID
      }
    }
    return sessions.filter((session) => keptIds.has(session.id))
  }
}

type PersistedSession = Omit<Session, "cost" | "tokens" | "permissions">

const metadataNamespaceSchema = z.record(z.string(), z.json())

function toPersistedSession(session: Session): PersistedSession {
  const persisted = { ...session, cost: undefined, tokens: undefined, permissions: undefined }
  const metadata = session.metadata
  const namespace = metadata?.openchamber === undefined ? undefined : parseMetadata(metadataNamespaceSchema, metadata.openchamber).data
  if (!metadata || !namespace || !("assist" in namespace || "lastRecap" in namespace)) return persisted
  const openchamber = Object.fromEntries(Object.entries(namespace).filter(([key]) => key !== "assist" && key !== "lastRecap"))
  return { ...persisted, metadata: { ...metadata, openchamber } }
}

function tryWriteSerialized(key: string, serialized: string, legacyKey?: string): boolean {
  try {
    if (localStorage.getItem(key) === serialized) return true
    countSyncPersistenceStorageWrite()
    localStorage.setItem(key, serialized)
    if (legacyKey) localStorage.removeItem(legacyKey)
    return true
  } catch {
    return false
  }
}

function tryWriteCacheValue<T>(key: string, legacyKey: string, value: T): boolean {
  let serialized: string
  try {
    serialized = JSON.stringify(value)
  } catch {
    return false
  }
  countSyncPersistenceSerialization(serialized)
  return tryWriteSerialized(key, serialized, legacyKey)
}

function writeSessionCache(key: string, legacyKey: string, sessions: Session[]): void {
  const prefixes = retainedPrefixes(retainedIdsFor(key, sessions))
  const recentSessions = selectRecentSessions(sessions, PERSISTED_SESSION_LIMIT, prefixes[0]).map(toPersistedSession)
  if (tryWriteCacheValue(key, legacyKey, recentSessions)) return

  try {
    localStorage.removeItem(key)
    localStorage.removeItem(legacyKey)
  } catch {
    return
  }

  for (const limit of SESSION_CACHE_FALLBACK_LIMITS) {
    for (const retained of limit === 0 ? prefixes : prefixes.slice(0, 1)) {
      if (tryWriteCacheValue(key, legacyKey, selectRecentSessions(recentSessions, limit, retained))) return
    }
  }

  tryWriteCacheValue(key, legacyKey, [])
}

export function flushPendingSessionWrites(): void {
  cancelPendingSessionWrite?.()
  cancelPendingSessionWrite = undefined
  if (pendingSessionWrites.size === 0) return
  const writes = [...pendingSessionWrites.values()]
  pendingSessionWrites.clear()
  const currentRuntimeKey = getRuntimeKey() || "local"
  for (const pending of writes) {
    if (pending.runtimeKey !== currentRuntimeKey) continue
    pending.write()
  }
}

function writeNextPendingSession(): void {
  cancelPendingSessionWrite = undefined
  const next = pendingSessionWrites.values().next().value
  if (!next) return
  pendingSessionWrites.delete(next.key)
  if (next.runtimeKey === (getRuntimeKey() || "local")) next.write()
  if (pendingSessionWrites.size > 0) cancelPendingSessionWrite = afterDelay(0, writeNextPendingSession)
}

function scheduleSessionWrite(pending: PendingSessionWrite): void {
  for (const [pendingKey, existing] of pendingSessionWrites) {
    if (existing.runtimeKey !== pending.runtimeKey) pendingSessionWrites.delete(pendingKey)
  }
  pendingSessionWrites.set(pending.key, pending)
  cancelPendingSessionWrite ??= afterDelay(SESSION_PERSIST_THROTTLE_MS, writeNextPendingSession)
}

function scheduleSessionCacheWrite(directory: string, sessions: Session[]): void {
  const runtimeKey = getRuntimeKey() || "local"
  const key = `${storagePrefixForRuntime(runtimeKey, directory)}.sessions`
  const legacyKey = legacyCacheKey(directory, "sessions")
  scheduleSessionWrite({ runtimeKey, key, sessions, write: () => writeSessionCache(key, legacyKey, sessions) })
}

function cancelPendingSessionWrites(runtimeKey: string): void {
  for (const [key, pending] of pendingSessionWrites) {
    if (pending.runtimeKey === runtimeKey) pendingSessionWrites.delete(key)
  }
  if (pendingSessionWrites.size === 0) {
    cancelPendingSessionWrite?.()
    cancelPendingSessionWrite = undefined
  }
}

subscribeRuntimeEndpointWillChange(({ previousRuntimeKey }) => {
  cancelPendingSessionWrites(previousRuntimeKey)
  clearSidebarRetainedSessionIds()
})

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", flushPendingSessionWrites, { capture: true })
  window.addEventListener("beforeunload", flushPendingSessionWrites, { capture: true })
  window.addEventListener("openchamber:flush-persisted-state", flushPendingSessionWrites)
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushPendingSessionWrites()
    })
    document.addEventListener("freeze", flushPendingSessionWrites)
  }
}


export type PersistedDirCache = {
  vcs: Vcs | undefined
  projectMeta: ProjectMeta | undefined
  icon: string | undefined
  sessions: Session[] | undefined
}

const cachedSessionSchema = z.looseObject({
  id: z.string().min(1),
  directory: z.string(),
  projectID: z.string(),
  title: z.string(),
  time: z.looseObject({ created: z.number(), updated: z.number(), archived: z.number().optional() }),
})

function parseCachedSessions(records: readonly unknown[]): Session[] {
  return records.flatMap((record) => {
    const parsed = cachedSessionSchema.safeParse(record)
    if (!parsed.success) return []
    const { cost: _cost, tokens: _tokens, permissions: _permissions, ...seed } = parsed.data
    // SAFETY: the parsed record carries every field read before bootstrap and
    // keeps its remaining keys, which is all a stale-while-revalidate seed
    // needs. Usage and permissions are dropped as `toPersistedSession` drops
    // them, also from records an older build wrote with them; the
    // authoritative list replaces every seeded record before they matter, and
    // the child window reads a windowed child, which no list carries, again.
    return [seed as Session]
  })
}

function readCachedSessions(directory: string): Session[] | undefined {
  const cached = readCache<unknown>(directory, "sessions")
  if (!Array.isArray(cached)) return undefined
  return parseCachedSessions(cached)
}

export function readDirCache(directory: string): PersistedDirCache {
  return {
    vcs: readCache<Vcs>(directory, "vcs"),
    projectMeta: readCache<ProjectMeta>(directory, "projectMeta"),
    icon: readCache<string>(directory, "icon"),
    sessions: readCachedSessions(directory),
  }
}

export function persistSessions(directory: string, sessions: Session[] | undefined): void {
  const key = cacheKey(directory, "sessions")
  if (!sessions) {
    pendingSessionWrites.delete(key)
    writeCache(directory, "sessions", undefined)
    return
  }
  if (sessions.length === 0) {
    pendingSessionWrites.delete(key)
    writeSessionCache(key, legacyCacheKey(directory, "sessions"), sessions)
    return
  }
  scheduleSessionCacheWrite(directory, sessions)
}

export function forgetDirCache(directory: string): void {
  pendingSessionWrites.delete(cacheKey(directory, "sessions"))
  for (const key of ["vcs", "projectMeta", "icon", "sessions"] as const) writeCache(directory, key, undefined)
}

export function readManagedChatSessions(expectedRuntimeKey = getRuntimeKey()): Session[] {
  if (isVSCodeRuntime()) return []
  if (expectedRuntimeKey !== getRuntimeKey()) return []
  return readDirCache(MANAGED_CHATS_CACHE_SCOPE).sessions?.filter((session) => (
    isChatDirectoryPath(session.directory)
  )) ?? []
}

export function persistManagedChatSessions(sessions: Session[]): void {
  if (isVSCodeRuntime()) return
  persistSessions(MANAGED_CHATS_CACHE_SCOPE, sessions.filter((session) => (
    isChatDirectoryPath(session.directory)
  )))
}


function globalSnapshotKey(runtimeKey: string): string {
  return `oc.global-sessions.v${GLOBAL_SNAPSHOT_VERSION}.${hashCode(runtimeKey)}`
}

const globalSnapshotSchema = z.object({
  version: z.literal(GLOBAL_SNAPSHOT_VERSION),
  runtimeKey: z.string(),
  sessions: z.array(z.unknown()),
})

function isGlobalSnapshotSession(session: Session): boolean {
  return !session.time?.archived && !isChatDirectoryPath(session.directory)
}

const globalSnapshotRecords = new WeakMap<Session, string>()

function globalSnapshotRecord(session: Session): string {
  let record = globalSnapshotRecords.get(session)
  if (record === undefined) {
    record = JSON.stringify(toPersistedSession(session))
    globalSnapshotRecords.set(session, record)
  }
  return record
}

function writeGlobalSessionSnapshot(key: string, runtimeKey: string, sessions: Session[]): void {
  const eligible = sessions.filter(isGlobalSnapshotSession)
  const prefixes = retainedPrefixes(retainedIdsFor(key, eligible))
  const recentSessionsWithin = recentSessionsWithAncestors(eligible, GLOBAL_SNAPSHOT_LIMITS[0])
  const envelope = JSON.stringify({ version: GLOBAL_SNAPSHOT_VERSION, runtimeKey, sessions: [] }).slice(0, -2)
  let removedStale = false
  for (const limit of GLOBAL_SNAPSHOT_LIMITS) {
    for (const retained of limit === 0 ? prefixes : prefixes.slice(0, 1)) {
      const records = recentSessionsWithin(limit, retained).map(globalSnapshotRecord)
      const length = records.reduce((total, record) => total + record.length, envelope.length + Math.max(records.length - 1, 0) + 2)
      if (length > GLOBAL_SNAPSHOT_MAX_CHARS) continue
      const serialized = `${envelope}${records.join(",")}]}`
      countSyncPersistenceSerialization(serialized)
      if (tryWriteSerialized(key, serialized)) return
      if (removedStale) continue
      removedStale = true
      try {
        localStorage.removeItem(key)
      } catch {
        return
      }
    }
  }
  try {
    localStorage.removeItem(key)
  } catch {
    // Unwritable storage keeps nothing new either way.
  }
}

export function readGlobalSessionSnapshot(): Session[] {
  if (isVSCodeRuntime()) return []
  const runtimeKey = getRuntimeKey() || "local"
  const key = globalSnapshotKey(runtimeKey)
  const pending = pendingSessionWrites.get(key)
  if (pending) {
    const eligible = pending.sessions.filter(isGlobalSnapshotSession)
    return recentSessionsWithAncestors(eligible, GLOBAL_SNAPSHOT_LIMITS[0])(GLOBAL_SNAPSHOT_LIMITS[0], retainedPrefixes(retainedIdsFor(key, eligible))[0])
  }
  let raw: string | null
  try {
    raw = localStorage.getItem(key)
  } catch {
    return []
  }
  if (!raw) return []
  let envelope: z.infer<typeof globalSnapshotSchema> | undefined
  try {
    envelope = globalSnapshotSchema.safeParse(JSON.parse(raw)).data
  } catch {
    envelope = undefined
  }
  if (!envelope || envelope.runtimeKey !== runtimeKey) {
    try {
      localStorage.removeItem(key)
    } catch {
      // Unreadable storage: the next write replaces the value.
    }
    return []
  }
  return parseCachedSessions(envelope.sessions).filter((session) => !session.time.archived)
}

export function persistGlobalSessionSnapshot(sessions: Session[]): void {
  if (isVSCodeRuntime()) return
  const runtimeKey = getRuntimeKey() || "local"
  const key = globalSnapshotKey(runtimeKey)
  scheduleSessionWrite({ runtimeKey, key, sessions, write: () => writeGlobalSessionSnapshot(key, runtimeKey, sessions) })
}

export function persistVcs(directory: string, vcs: Vcs | undefined): void {
  writeCache(directory, "vcs", vcs)
}

export function persistProjectMeta(directory: string, meta: ProjectMeta | undefined): void {
  writeCache(directory, "projectMeta", meta)
}

export function persistIcon(directory: string, icon: string | undefined): void {
  writeCache(directory, "icon", icon)
}
