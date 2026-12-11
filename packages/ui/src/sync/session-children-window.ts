import React from "react"
import { normalizePath } from "@/lib/pathNormalization"
import { afterDelay } from "@/lib/timing/afterDelay"
import type { SyncEvent } from "@/lib/opencode/events"
import type { Session } from "@/lib/opencode/model"
import { isOpencodeNotFound, opencodeClient } from "@/lib/opencode/client"
import { sessionParentID } from "@/lib/opencode/projection"
import { runSessionListNetworkTask } from "@/lib/background-network"
import { isWindowedChildSession } from "@/lib/windowedChildSession"
import { traitsOf } from "@/lib/locations/traits"
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch"
import { listGlobalSessionPages } from "@/stores/globalSessions"
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { areChildSessionsWindowed, isChildSessionsWindowDecided, subscribeChildSessionsWindowDecision } from "@/stores/childSessionsWindow"
import { readGlobalSessionLineage } from "@/stores/sessionLineage"
import { useSessionUIStore } from "./session-ui-store"
import { setSessionParentResolver, useGlobalSessionStatusStore } from "./global-session-status"
import { useGlobalBlockingRequestsStore } from "./global-blocking-requests"
import { subscribeStreamGap } from "./stream-gap"
import { sessionReadDirectory } from "./session-read-directory"
import { reconcileExternallyDeletedSession } from "./session-actions"
import { setSessionLineageLoaders } from "./session-lineage-loader"
import { ChildLinkMap } from "./session-child-links"
import { readChildLinks } from "./session-child-index"
import { createLoadRetry } from "./session-load-retry"
import { collectDirectSubtree } from "./session-children-fallback"
import { hasKnownCost } from "@/components/chat/work-status/subagentCost"

const LINK_RETRY_MS = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000]
const CHILD_PAGE_SIZE = 200
const FULL_PAGE_SIZE = 500
const MAX_DEPTH = 32
const BY_ID_READ_LIMIT = 40
const LINEAGE_ROUNDS = 8
const GAP_RETRIES = 3

type WindowState = {
  runtimeKey: string
  links: ChildLinkMap
  linksLoad: Promise<boolean> | null
  retryAttempt: number
  cancelRetry: (() => void) | null
  loading: Map<string, Promise<boolean>>
  recordsLoading: Map<string, Promise<Session | null>>
  probing: Set<string>
  probeRejected: Set<string>
  probeFilter: string | null
  windowLoaded: Set<string>
  evicted: Map<string, string>
  linksStale: boolean
  gap: number
  linksLoadGap: number
  touched: Map<string, number>
  touchSeq: number
  holds: number
}

const createState = (runtimeKey: string): WindowState => ({
  runtimeKey,
  links: new ChildLinkMap(),
  linksLoad: null,
  retryAttempt: 0,
  cancelRetry: null,
  loading: new Map(),
  recordsLoading: new Map(),
  probing: new Set(),
  probeRejected: new Set(),
  probeFilter: null,
  windowLoaded: new Set(),
  evicted: new Map(),
  linksStale: false,
  gap: 0,
  linksLoadGap: 0,
  touched: new Map(),
  touchSeq: 0,
  holds: 0,
})

let state = createState("")
let childLinkVersion = 0
const childLinkListeners = new Set<() => void>()

const notifyChildLinksChanged = (): void => {
  childLinkVersion += 1
  for (const listener of childLinkListeners) listener()
}

export const subscribeChildLinks = (listener: () => void): (() => void) => {
  childLinkListeners.add(listener)
  return () => { childLinkListeners.delete(listener) }
}

export const getChildLinkVersion = (): number => childLinkVersion

const current = (): WindowState => {
  ensureStarted()
  const runtimeKey = getRuntimeKey()
  if (state.runtimeKey !== runtimeKey) {
    state.cancelRetry?.()
    const forgotLinks = state.links.size > 0
    state = createState(runtimeKey)
    if (forgotLinks) notifyChildLinksChanged()
  }
  return state
}

const heldSession = (sessionId: string): Session | undefined => useGlobalSessionsStore.getState().entityById.get(sessionId)

const isLoaded = (sessionId: string): boolean => hasKnownCost(heldSession(sessionId))

const reconcileGoneEvicted = async (target: WindowState) => {
  const isCurrent = captureRuntimeInstance()
  for (const [sessionId, directory] of [...target.evicted]) {
    if (heldSession(sessionId)) {
      target.evicted.delete(sessionId)
      continue
    }
    if (target.links.get(sessionId)) continue
    const answer = await opencodeClient.getSessionUnscoped(sessionId).then(() => "exists" as const, (error) => (isOpencodeNotFound(error) ? "gone" as const : "unknown" as const))
    if (!isCurrent() || state !== target) return
    if (answer === "unknown") continue
    target.evicted.delete(sessionId)
    if (answer === "gone" && !heldSession(sessionId)) reconcileExternallyDeletedSession({ runtimeKey: target.runtimeKey, directory, sessionId })
  }
}

const forgetUnlinkedChildren = (target: WindowState) => {
  const stale: string[] = []
  for (const session of useGlobalSessionsStore.getState().entityById.values()) {
    if (isWindowedChildSession(session) && !target.links.get(session.id)) stale.push(session.id)
  }
  if (stale.length > 0) useGlobalSessionsStore.getState().removeSessions(stale)
}

const scheduleLinkRetry = (target: WindowState) => {
  if (target.cancelRetry || target.retryAttempt > LINK_RETRY_MS.length) return
  const wait = LINK_RETRY_MS[target.retryAttempt]
  target.retryAttempt += 1
  if (wait === undefined) return notifyChildLinksChanged()
  target.cancelRetry = afterDelay(wait, () => {
    target.cancelRetry = null
    if (state === target) void loadSessionChildLinks()
  })
}

function loadSessionChildLinks(): Promise<boolean> {
  const target = current()
  if (target.linksLoad && target.linksLoadGap === target.gap) return target.linksLoad
  if (target.linksLoad) return target.linksLoad.then(() => loadSessionChildLinks())
  const isCurrent = captureRuntimeInstance()
  const gap = target.gap
  target.linksLoadGap = gap
  target.links.beginRead()
  const load: Promise<boolean> = readChildLinks()
    .catch(() => null)
    .then((links): boolean | Promise<boolean> => {
      if (!isCurrent() || state !== target) return false
      if (links && target.gap !== gap) {
        target.links.finishRead(null)
        if (target.linksLoad === load) target.linksLoad = null
        return loadSessionChildLinks()
      }
      if (!target.links.finishRead(links)) {
        scheduleLinkRetry(target)
        return false
      }
      target.retryAttempt = 0
      if (target.gap === gap) target.linksStale = false
      notifyChildLinksChanged()
      forgetUnlinkedChildren(target)
      void reconcileGoneEvicted(target)
      void reconcileHeldParents(target)
      if (lastSidebarRequest) requestSidebarChildren(lastSidebarRequest)
      loadDemand()
      return true
    })
    .finally(() => { if (target.linksLoad === load) target.linksLoad = null })
  target.linksLoad = load
  return load
}

export const getIndexedParentId = (sessionId: string): string | null => current().links.parentOf(sessionId)

export const isChildPlacementPending = (): boolean => !current().links.ready && state.retryAttempt <= LINK_RETRY_MS.length && (!isChildSessionsWindowDecided() || areChildSessionsWindowed())

const getIndexedChildIds = (parentId: string): readonly string[] => current().links.childrenOf(parentId)

export const getUnloadedChildIds = (parentId: string): readonly string[] => {
  if (!areChildSessionsWindowed()) return []
  const { links } = current()
  return links.childrenOf(parentId).filter((id) => !links.get(id)?.archived && !heldSession(id))
}

const touch = (target: WindowState, sessionId: string) => {
  target.touchSeq += 1
  target.touched.set(sessionId, target.touchSeq)
  target.probeRejected.delete(sessionId)
}

const metadataParent = (session: Pick<Session, "metadata">): string | undefined => (session.metadata ? sessionParentID({ metadata: session.metadata }) : undefined)

export function noteSessionChildEvent(event: SyncEvent): void {
  const target = current()
  if (event.type === "session.created") {
    const { info } = event.properties
    touch(target, info.id)
    if (info.parentID) {
      target.links.apply({ kind: "set", childId: info.id, link: { parentID: info.parentID, directory: info.directory, archived: Boolean(info.time?.archived), linked: metadataParent(info) === info.parentID } })
      notifyChildLinksChanged()
    }
    return
  }
  if (event.type === "session.deleted") {
    touch(target, event.properties.sessionID)
    target.links.apply({ kind: "remove", childId: event.properties.sessionID })
    notifyChildLinksChanged()
    return
  }
  if (event.type !== "session.patched") return
  const { sessionID, patch } = event.properties
  if (patch.directory !== undefined || patch.metadata || (patch.time && "archived" in patch.time)) touch(target, sessionID)
  if (patch.metadata) {
    const linkedParent = metadataParent({ metadata: patch.metadata })
    const link = target.links.get(sessionID)
    if (linkedParent && (!link || link.linked)) {
      const held = heldSession(sessionID)
      target.links.apply({ kind: "link", childId: sessionID, parentID: linkedParent, directory: held?.directory, archived: Boolean(held?.time?.archived) })
      notifyChildLinksChanged()
    } else if (!linkedParent) {
      target.links.apply({ kind: "unlink", childId: sessionID })
      if (link?.linked) target.windowLoaded.delete(sessionID)
      notifyChildLinksChanged()
    }
  }
  if (patch.directory !== undefined) target.links.apply({ kind: "move", childId: sessionID, directory: patch.directory })
  if (!patch.time || !("archived" in patch.time)) return
  target.links.apply({ kind: "archive", childId: sessionID, archived: Boolean(patch.time.archived) })
  notifyChildLinksChanged()
}

const listChildPages = (options: { parentID?: string; pageSize: number }) => listGlobalSessionPages(
  (page) => opencodeClient.listSessionsPage(page),
  options,
)

const readWindowChildRecord = (target: WindowState, id: string, isCurrent: () => boolean): Promise<Session | null> => {
  const key = `${target.gap}:${id}`
  const pending = target.recordsLoading.get(key)
  if (pending) return pending
  const read = runSessionListNetworkTask(() => isCurrent() ? opencodeClient.getSessionUnscoped(id) : Promise.resolve(null))
    .then((record) => record ?? null, () => null)
    .finally(() => target.recordsLoading.delete(key))
  target.recordsLoading.set(key, read)
  return read
}

const readRecords = async (target: WindowState, ids: readonly string[], isCurrent: () => boolean, startedAt: number): Promise<Session[] | null> => {
  const records: Session[] = []
  for (const id of ids) {
    if (isLoaded(id)) continue
    const record = await runSessionListNetworkTask(() => opencodeClient.getSessionUnscoped(id))
      .then((found) => found ?? null, (error) => (isOpencodeNotFound(error) ? "gone" as const : null))
    if (!isCurrent() || record === undefined) return null
    if (record === "gone") {
      if ((target.touched.get(id) ?? 0) > startedAt) return null
      target.links.apply({ kind: "remove", childId: id })
      notifyChildLinksChanged()
      continue
    }
    if (record === null) {
      if (getIndexedParentId(id) !== null) return null
      continue
    }
    records.push(record)
  }
  return records
}

const readListedRecords = async (target: WindowState, ids: readonly string[], isCurrent: () => boolean, startedAt: number): Promise<Session[] | null> => {
  const listed = await listChildPages({ pageSize: FULL_PAGE_SIZE }).catch(() => null)
  if (!listed || !isCurrent()) return null
  const wanted = new Set(ids)
  const records = listed.filter((session) => wanted.has(session.id))
  const found = new Set(records.map((session) => session.id))
  const unresolved = ids.filter((id) => !found.has(id) && getIndexedParentId(id) !== null)
  if (unresolved.length === 0) return records
  if (unresolved.length > BY_ID_READ_LIMIT) return null
  const checked = await readRecords(target, unresolved, isCurrent, startedAt)
  return checked ? [...records, ...checked] : null
}

type Reader = { target: WindowState; isCurrent: () => boolean; startedAt: number; gap: number; keep: boolean; refresh?: boolean }

const startReading = (target: WindowState, keep: boolean): Reader => {
  const capture = captureRuntimeInstance()
  const gapAt = target.gap
  return { target, isCurrent: () => capture() && state === target && target.gap === gapAt, startedAt: target.touchSeq, gap: gapAt, keep }
}

const differs = (held: Session, listed: Session): boolean => (
  held.directory !== listed.directory || held.parentID !== listed.parentID
  || held.time?.archived !== listed.time?.archived || held.time?.updated !== listed.time?.updated
  || JSON.stringify(held.metadata ?? null) !== JSON.stringify(listed.metadata ?? null)
)

const publishOnce = (reader: Reader, records: readonly Session[]): string[] => {
  const { target } = reader
  if (!reader.isCurrent()) return []
  const fresh: Session[] = []
  const stale: string[] = []
  const refreshed: Session[] = []
  for (const session of records) {
    const held = heldSession(session.id)
    if (held) {
      if (hasKnownCost(held) && (!reader.refresh || !differs(held, session) || (session.time?.updated ?? 0) < (held.time?.updated ?? 0))) continue
      if ((target.touched.get(session.id) ?? 0) > reader.startedAt) stale.push(session.id)
      else refreshed.push(session)
      continue
    }
    if ((target.touched.get(session.id) ?? 0) > reader.startedAt) {
      stale.push(session.id)
      continue
    }
    fresh.push(session)
  }
  for (const session of [...fresh, ...refreshed]) {
    if (!isWindowedChildSession(session) || !session.parentID) continue
    const link = target.links.get(session.id)
    const archived = Boolean(session.time?.archived)
    if (!link || link.parentID !== session.parentID || link.directory !== session.directory) target.links.apply({ kind: "set", childId: session.id, link: { parentID: session.parentID, directory: session.directory, archived, linked: metadataParent(session) === session.parentID } })
    else if (link.archived !== archived) target.links.apply({ kind: "archive", childId: session.id, archived })
  }
  if (!reader.keep) for (const session of fresh) target.windowLoaded.add(session.id)
  if (fresh.length + refreshed.length > 0) useGlobalSessionsStore.getState().upsertSessions([...fresh, ...refreshed])
  return stale
}

const readFresh = async (ids: readonly string[], isCurrent: () => boolean, gone: string[] = []): Promise<Session[] | null> => {
  const records: Session[] = []
  for (const id of ids) {
    const record = await runSessionListNetworkTask(() => opencodeClient.getSessionUnscoped(id)).then((found) => found ?? null, (error) => (isOpencodeNotFound(error) ? "gone" as const : null))
    if (!isCurrent() || record === null) return null
    if (record === "gone") gone.push(id)
    else records.push(record)
  }
  return records
}

const publish = async (reader: Reader, records: readonly Session[]): Promise<boolean> => {
  const stale = publishOnce(reader, records)
  if (stale.length === 0) return reader.isCurrent()
  const again = { ...startReading(reader.target, reader.keep), gap: reader.gap, isCurrent: reader.isCurrent, refresh: reader.refresh }
  const gone: string[] = []
  const reread = await readFresh(stale, again.isCurrent, gone)
  if (!reread) return false
  const deleted = gone.filter((id) => (reader.target.touched.get(id) ?? 0) <= again.startedAt)
  for (const id of deleted) reader.target.links.apply({ kind: "remove", childId: id })
  for (const id of deleted) {
    const held = heldSession(id)
    const directory = held ? resolveGlobalSessionDirectory(held) : null
    if (held && directory) reconcileExternallyDeletedSession({ runtimeKey: reader.target.runtimeKey, directory, sessionId: id })
    else if (held) useGlobalSessionsStore.getState().removeSessions([id])
  }
  if (deleted.length < gone.length) return false
  return publishOnce(again, reread).length === 0 && again.isCurrent()
}

const loadChildrenOf = async (target: WindowState, parentId: string, keep: boolean): Promise<boolean> => {
  const reader = startReading(target, keep)
  const missing = getIndexedChildIds(parentId).filter((id) => !isLoaded(id))
  if (missing.length === 0) return true
  const listed = await listChildPages({ parentID: parentId, pageSize: CHILD_PAGE_SIZE }).catch(() => null)
  if (!listed || !reader.isCurrent()) return false
  const children = listed.filter((session) => session.parentID === parentId)
  const found = new Set(children.map((session) => session.id))
  const unlisted = missing.filter((id) => !found.has(id))
  const linked = unlisted.length > BY_ID_READ_LIMIT
    ? await readListedRecords(target, unlisted, reader.isCurrent, reader.startedAt)
    : await readRecords(target, unlisted, reader.isCurrent, reader.startedAt)
  if (!linked || !(await publish(reader, [...children, ...linked]))) return false
  return getIndexedChildIds(parentId).every(isLoaded)
}

const ensureParent = (target: WindowState, parentId: string, keep = false): Promise<boolean> => {
  const pending = target.loading.get(parentId)
  if (pending) return pending
  const load = loadChildrenOf(target, parentId, keep).finally(() => { target.loading.delete(parentId) })
  target.loading.set(parentId, load)
  return load
}

const loadSubtreesDirectly = async (target: WindowState, parentIds: Iterable<string>, keep: boolean): Promise<boolean> => {
  const reader = { ...startReading(target, keep), refresh: true }
  const listed = await listChildPages({ pageSize: FULL_PAGE_SIZE }).catch(() => null)
  if (!listed || !reader.isCurrent()) return false
  const collected = collectDirectSubtree(listed, parentIds, heldSession, MAX_DEPTH)
  if (!collected) return false
  if (collected.toPublish.length > 0 && !(await publish(reader, collected.toPublish))) return false
  if (keep) for (const child of collected.descendants) target.windowLoaded.delete(child.id)
  return reader.isCurrent()
}

const loadSubtrees = async (parentIds: Iterable<string>, keep: boolean): Promise<boolean> => {
  if (!areChildSessionsWindowed()) return true
  const target = current()
  if ((!target.links.ready || (keep && target.linksStale)) && !(await loadSessionChildLinks())) {
    return keep ? loadSubtreesDirectly(target, parentIds, keep) : false
  }
  const gap = target.gap
  let level = [...new Set(parentIds)]
  for (let depth = 0; level.length > 0; depth += 1) {
    if (depth >= MAX_DEPTH) return false
    const parents = level.filter((id) => getIndexedChildIds(id).length > 0)
    const results = await Promise.all(parents.map((id) => ensureParent(target, id, keep)))
    if (state !== target || results.includes(false)) return false
    level = parents.flatMap((id) => getIndexedChildIds(id))
    if (keep) for (const id of level) target.windowLoaded.delete(id)
  }
  return !keep || target.gap === gap
}

const ensureChildrenLoaded = (parentIds: Iterable<string>): Promise<boolean> => loadSubtrees(parentIds, true)

const reconcileHeldParents = async (target: WindowState): Promise<boolean> => {
  const mismatched: string[] = []
  for (const session of useGlobalSessionsStore.getState().entityById.values()) {
    const link = target.links.get(session.id)
    if (link && (link.parentID !== session.parentID || link.archived !== Boolean(session.time?.archived))) mismatched.push(session.id)
  }
  if (mismatched.length === 0) return true
  const reader = startReading(target, true)
  const records: Session[] = []
  for (const id of mismatched) {
    const record = await runSessionListNetworkTask(() => opencodeClient.getSessionUnscoped(id)).catch(() => null)
    if (!reader.isCurrent() || !record) return false
    records.push(record)
  }
  if (!reader.isCurrent()) return false
  const fresh = records.filter((record) => (target.touched.get(record.id) ?? 0) <= reader.startedAt)
  const newer = fresh.filter((record) => (record.time?.updated ?? 0) >= (heldSession(record.id)?.time?.updated ?? 0))
  if (newer.length > 0) useGlobalSessionsStore.getState().upsertSessions(newer)
  return fresh.length === records.length
}

export async function ensureLineageLoaded(rootIds: Iterable<string>): Promise<boolean> {
  if (!areChildSessionsWindowed()) return true
  const target = current()
  if ((!target.links.ready || target.linksStale) && !(await loadSessionChildLinks())) return false
  if (!(await reconcileHeldParents(target))) return false
  let known = new Set(rootIds)
  for (let round = 0; round < LINEAGE_ROUNDS; round += 1) {
    if (!(await ensureChildrenLoaded(known))) return false
    const lineage = readGlobalSessionLineage()
    const next = new Set(known)
    for (const id of known) for (const descendant of lineage.descendantsOf(id, "all")) next.add(descendant.id)
    if (next.size === known.size) return true
    known = next
  }
  return false
}

export type SidebarChildrenRequest = {
  expanded: readonly string[]
  collapsed: readonly { id: string; archived: boolean }[]
  listed: (session: Session) => boolean
  filterKey: string
}

let lastSidebarRequest: SidebarChildrenRequest | null = null
let sidebarRequestScheduled = false

const shownHeldChild = (parentId: string, archived: boolean, listed: (session: Session) => boolean): string | undefined => getIndexedChildIds(parentId).find((id) => {
  const session = heldSession(id)
  return session !== undefined && Boolean(session.time?.archived) === archived && listed(session)
})

const probeFirstChild = async (target: WindowState, parentId: string, archived: boolean, listed: (session: Session) => boolean, filterKey: string) => {
  if (target.probing.has(parentId) || shownHeldChild(parentId, archived, listed)) return
  const superseded = () => target.probeFilter !== filterKey
  const shown = (session: Session) => Boolean(session.time?.archived) === archived && listed(session)
  const candidates = getIndexedChildIds(parentId).filter((id) => Boolean(target.links.get(id)?.archived) === archived)
  target.probing.add(parentId)
  try {
    for (const id of candidates) {
      if (heldSession(id) || target.probeRejected.has(id)) continue
      const reader = startReading(target, false)
      const records = await readRecords(target, [id], reader.isCurrent, reader.startedAt)
      if (!records || superseded()) return
      const [record] = records
      if (!record) continue
      if (!shown(record)) {
        target.probeRejected.add(id)
        continue
      }
      await publish(reader, [record])
      return
    }
  } finally {
    target.probing.delete(parentId)
    if (superseded() && lastSidebarRequest) requestSidebarChildren(lastSidebarRequest)
  }
}

const runSidebarRequest = async (request: SidebarChildrenRequest) => {
  const target = current()
  if (!target.links.ready) return
  if (target.probeFilter !== request.filterKey) {
    target.probeFilter = request.filterKey
    target.probeRejected.clear()
  }
  const expanded = request.expanded.filter((id) => getIndexedChildIds(id).some((childId) => !heldSession(childId)))
  await Promise.all(expanded.map((id) => ensureParent(target, id)))
  for (const { id, archived } of request.collapsed) {
    if (state !== target) return
    if (getIndexedChildIds(id).length > 0) await probeFirstChild(target, id, archived, request.listed, request.filterKey)
  }
  releaseUnneededChildren(target)
}

export function requestSidebarChildren(request: SidebarChildrenRequest): void {
  lastSidebarRequest = request
  if (!areChildSessionsWindowed() || sidebarRequestScheduled) return
  sidebarRequestScheduled = true
  queueMicrotask(() => {
    sidebarRequestScheduled = false
    if (lastSidebarRequest) void runSidebarRequest(lastSidebarRequest)
  })
}

const ancestorsOf = (sessionId: string): string[] => {
  const chain: string[] = []
  for (let parent = getIndexedParentId(sessionId); parent && chain.length < MAX_DEPTH; parent = getIndexedParentId(parent)) chain.push(parent)
  return chain
}

const subtreeOf = (rootId: string): Set<string> => {
  const ids = new Set<string>()
  const pending = [...getIndexedChildIds(rootId)]
  while (pending.length > 0) {
    const id = pending.pop()
    if (!id || ids.has(id)) continue
    ids.add(id)
    pending.push(...getIndexedChildIds(id))
  }
  return ids
}

const liveSessionIds = (): string[] => [
  ...useGlobalSessionStatusStore.getState().activeSessionIds,
  ...useGlobalBlockingRequestsStore.getState().bySession.keys(),
]

const neededChildIds = (): Set<string> => {
  const request = lastSidebarRequest
  const needed = new Set<string>([...(request?.expanded ?? []), ...(request?.collapsed ?? []).map(({ id }) => id)])
  for (const parentId of request?.expanded ?? []) for (const id of getIndexedChildIds(parentId)) needed.add(id)
  for (const { id: parentId, archived } of request?.collapsed ?? []) needed.add(shownHeldChild(parentId, archived, request?.listed ?? (() => true)) ?? parentId)
  const currentSessionId = useSessionUIStore.getState().currentSessionId
  if (currentSessionId) for (const id of [currentSessionId, ...ancestorsOf(currentSessionId), ...subtreeOf(currentSessionId)]) needed.add(id)
  for (const id of liveSessionIds()) for (const candidate of [id, ...ancestorsOf(id)]) needed.add(candidate)
  return needed
}

const releaseUnneededChildren = (target: WindowState) => {
  if (target.holds > 0 || state !== target || target.windowLoaded.size === 0) return
  const needed = neededChildIds()
  const released: string[] = []
  for (const id of target.windowLoaded) {
    if (needed.has(id)) continue
    target.windowLoaded.delete(id)
    const session = heldSession(id)
    if (!session) continue
    released.push(id)
    const directory = resolveGlobalSessionDirectory(session)
    if (directory) target.evicted.set(id, directory)
  }
  if (released.length > 0) useGlobalSessionsStore.getState().removeSessions(released)
}

const loadHeldChildren = async (target: WindowState, accepts: (session: Session) => boolean): Promise<boolean> => {
  if ((!target.links.ready || target.linksStale) && !(await loadSessionChildLinks())) return false
  const reader = { ...startReading(target, false), refresh: true }
  const gap = target.gap
  const listed = await listChildPages({ pageSize: FULL_PAGE_SIZE }).catch(() => null)
  if (!listed || !reader.isCurrent()) return false
  const touchedDuringRead = (session: Session) => (target.touched.get(session.id) ?? 0) > reader.startedAt
  const wanted = listed.filter((session) => isWindowedChildSession(session) && (accepts(session) || (!heldSession(session.id) && touchedDuringRead(session))))
  const heldElsewhere = listed.filter((session) => {
    const held = isWindowedChildSession(session) && !accepts(session) ? heldSession(session.id) : undefined
    return held !== undefined && accepts(held)
  })
  if (!(await publish(reader, [...wanted, ...heldElsewhere])) || target.gap !== gap) return false
  return wanted.every((session) => heldSession(session.id) !== undefined || !target.links.get(session.id))
}

const holdChildren = async (accepts: (session: Session) => boolean): Promise<(() => void) | null> => {
  if (!areChildSessionsWindowed()) return () => {}
  const target = current()
  target.holds += 1
  let released = false
  const release = () => {
    if (released) return
    released = true
    target.holds -= 1
    releaseUnneededChildren(target)
  }
  for (let attempt = 0; attempt < GAP_RETRIES; attempt += 1) {
    const gap = target.gap
    if (await loadHeldChildren(target, accepts)) return release
    if (target.gap === gap || state !== target) break
  }
  release()
  return null
}

export const holdEveryChild = (): Promise<(() => void) | null> => holdChildren(() => true)

const isInside = (directory: string | null, root: string | null): boolean => (
  root !== null && directory !== null && (directory === root || directory.startsWith(`${root}/`))
)

export const holdChildrenInDirectory = (path: string): Promise<(() => void) | null> => {
  const root = normalizePath(path)
  return holdChildren((session) => isInside(normalizePath(resolveGlobalSessionDirectory(session) ?? null), root))
}

export type HeldChildrenState = "ready" | "loading" | "error"

const HOLD_RETRY_MS = 5_000

export function useHeldChildren(scope: string | null | false): HeldChildrenState {
  const [held, setHeld] = React.useState<{ scope: string; state: HeldChildrenState; attempt: number } | null>(null)
  const active = scope !== false && scope !== "" && areChildSessionsWindowed()
  const key = scope === null ? "*" : String(scope)
  const attempt = held?.scope === key ? held.attempt : 0
  React.useEffect(() => {
    if (!active) return
    let release: (() => void) | null = null
    let cancelRetry: (() => void) | null = null
    let disposed = false
    void (scope === null ? holdEveryChild() : holdChildrenInDirectory(key)).then((done) => {
      if (disposed) {
        done?.()
        return
      }
      release = done
      setHeld({ scope: key, state: done ? "ready" : "error", attempt })
      if (!done) cancelRetry = afterDelay(HOLD_RETRY_MS, () => setHeld({ scope: key, state: "error", attempt: attempt + 1 }))
    })
    return () => {
      disposed = true
      cancelRetry?.()
      release?.()
    }
  }, [active, scope, key, attempt])
  if (!active) return "ready"
  return held?.scope === key && held.attempt === attempt ? held.state : "loading"
}

const holdWithAncestors = async (ids: Iterable<string>) => {
  if (!areChildSessionsWindowed()) return true
  const target = current()
  if (!target.links.ready) return false
  const wanted = new Set<string>()
  for (const id of ids) {
    if (!getIndexedParentId(id)) continue
    for (const candidate of [id, ...ancestorsOf(id)]) {
      const held = heldSession(candidate)
      const link = target.links.get(candidate)
      if (link && (!held || !isLoaded(candidate) || Boolean(held.time?.archived) !== link.archived
        || (link.directory && normalizePath(held.directory) !== normalizePath(link.directory)))) wanted.add(candidate)
    }
  }
  if (wanted.size === 0) return true
  const reader = { ...startReading(target, false), refresh: true }
  const records: Session[] = []
  for (const id of wanted) {
    const record = await readWindowChildRecord(target, id, reader.isCurrent)
    if (!reader.isCurrent() || !record) return false
    records.push(record)
  }
  return publish(reader, records)
}

async function readDirectoryWindowChildren(
  directory: string,
  activeIds: readonly string[],
): Promise<Session[] | null> {
  if (!areChildSessionsWindowed() || !traitsOf(directory).windowedChildren) return []
  const isCurrent = captureRuntimeInstance()
  const scope = normalizePath(directory)
  const selected = useSessionUIStore.getState()
  const openId = normalizePath(selected.currentSessionDirectory) === scope
    ? selected.currentSessionId
    : null
  if (!openId && activeIds.length === 0) return []
  const target = current()
  if ((!target.links.ready || target.linksStale) && !(await loadSessionChildLinks())) {
    if (!openId) return null
    throw new Error("Session child index unavailable (503)")
  }
  if (!isCurrent() || state !== target) throw new Error("Session child window changed")
  const gap = target.gap
  const activeChildren = activeIds.filter((id) => {
    const link = target.links.get(id)
    return link && !link.archived && (!link.directory || normalizePath(sessionReadDirectory(ancestorsOf(id).find(heldSession) ?? link.parentID, link.directory)) === scope)
  })
  const [activeReady] = await Promise.all([
    holdWithAncestors(openId ? [...activeChildren, openId] : activeChildren),
    openId ? loadSubtrees([openId], false) : Promise.resolve(true),
  ])
  if (!isCurrent() || state !== target || target.gap !== gap || !activeReady) {
    throw new Error("Session child records unavailable (503)")
  }

  const ids = new Set<string>()
  for (const id of activeChildren) {
    const link = target.links.get(id)
    const session = heldSession(id)
    if (link && (!session || Boolean(session.time?.archived) !== link.archived
      || (link.directory && normalizePath(resolveGlobalSessionDirectory(session)) !== normalizePath(link.directory)))) {
      throw new Error("Active child record unavailable (503)")
    }
    for (const candidate of [id, ...ancestorsOf(id)]) ids.add(candidate)
  }
  if (openId) {
    for (const id of [openId, ...ancestorsOf(openId), ...subtreeOf(openId)]) ids.add(id)
  }
  const result: Session[] = []
  for (const id of ids) {
    const session = heldSession(id)
    if (!session || session.time?.archived) continue
    if (normalizePath(sessionReadDirectory(id, resolveGlobalSessionDirectory(session))) === scope) result.push(session)
  }
  return result
}

const openSessionLoad = createLoadRetry(LINK_RETRY_MS)

const loadOpenSession = (sessionId: string | null) => {
  openSessionLoad.cancel()
  if (!sessionId || !areChildSessionsWindowed()) return
  const target = current()
  void holdWithAncestors([sessionId])
  openSessionLoad.start(
    () => loadSubtrees([sessionId], false),
    () => state === target && target.links.ready && useSessionUIStore.getState().currentSessionId === sessionId,
  )
}

const loadDemand = () => {
  loadOpenSession(useSessionUIStore.getState().currentSessionId)
  void holdWithAncestors(liveSessionIds())
}

let started = false

function ensureStarted(): void {
  if (started) return
  started = true
  useSessionUIStore.subscribe((next, previous) => {
    if (next.currentSessionId === previous.currentSessionId) return
    loadOpenSession(next.currentSessionId)
    releaseUnneededChildren(current())
  })
  useGlobalSessionStatusStore.subscribe((next, previous) => {
    if (next.activeSessionIds === previous.activeSessionIds) return
    void holdWithAncestors(next.activeSessionIds)
    releaseUnneededChildren(current())
  })
  useGlobalBlockingRequestsStore.subscribe((next, previous) => {
    if (next.bySession === previous.bySession) return
    void holdWithAncestors(next.bySession.keys())
    releaseUnneededChildren(current())
  })
  const whenReady = () => {
    if (!areChildSessionsWindowed()) return
    void loadSessionChildLinks()
  }
  useGlobalSessionsStore.subscribe((next, previous) => {
    if (next.status === "ready" && previous.status !== "ready") whenReady()
  })
  subscribeStreamGap((runtimeKey) => {
    if (runtimeKey !== getRuntimeKey() || !areChildSessionsWindowed()) return
    const target = current()
    target.gap += 1
    target.linksStale = true
    void loadSessionChildLinks()
  })
  subscribeRuntimeEndpointChanged(() => { current() })
  subscribeChildSessionsWindowDecision(notifyChildLinksChanged)
  if (useGlobalSessionsStore.getState().status === "ready") queueMicrotask(whenReady)
}

setSessionParentResolver((sessionId) => useGlobalSessionsStore.getState().entityById.get(sessionId)?.parentID ?? getIndexedParentId(sessionId) ?? undefined)
setSessionLineageLoaders({
  children: ensureChildrenLoaded,
  lineage: ensureLineageLoaded,
  directoryChildren: readDirectoryWindowChildren,
})
