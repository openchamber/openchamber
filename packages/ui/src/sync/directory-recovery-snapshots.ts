import type { SyncEvent } from "@/lib/opencode/events"
import type { FormRequest, PermissionRequest, SessionStatus } from "@/lib/opencode/model"
import { withPromptsInFlight } from "./prompts-in-flight"
import { blockingRequestKey } from "./scoped-blocking-requests"
import type { State } from "./types"

export type DirectoryRecoverySource = { getState: () => State }

type RecoveryObserver = (event: SyncEvent) => void
const observers = new WeakMap<DirectoryRecoverySource, Set<RecoveryObserver>>()

export function recordDirectoryRecoveryEvent(source: DirectoryRecoverySource, event: SyncEvent): void {
  const listeners = observers.get(source)
  if (listeners) for (const listener of listeners) listener(event)
}

function observeDirectoryRecoveryEvents(
  source: DirectoryRecoverySource,
  observer: RecoveryObserver,
): () => void {
  let listeners = observers.get(source)
  if (!listeners) {
    listeners = new Set()
    observers.set(source, listeners)
  }
  listeners.add(observer)
  return () => {
    listeners.delete(observer)
    if (listeners.size === 0) observers.delete(source)
  }
}

async function withRecoveryObserver<T>(
  source: DirectoryRecoverySource,
  observer: RecoveryObserver,
  read: () => Promise<T>,
): Promise<T> {
  const stop = observeDirectoryRecoveryEvents(source, observer)
  try {
    return await read()
  } finally {
    stop()
  }
}

function removedSessionID(event: SyncEvent): string | undefined {
  if (event.type === "session.deleted") return event.properties.sessionID
  if (event.type === "session.patched" && event.properties.patch.time?.archived) return event.properties.sessionID
}

export function selectHeldSessionStatuses(
  statuses: State["session_status"],
  sessions: State["session"],
): State["session_status"] {
  const held = new Set(sessions.map((session) => session.id))
  return Object.fromEntries(Object.entries(statuses).filter(([sessionID]) => held.has(sessionID)))
}

export function readDirectoryStatusSnapshot(
  source: DirectoryRecoverySource,
  read: () => Promise<State["session_status"]>,
): Promise<State["session_status"]> {
  const before = source.getState().session_status
  const changes = new Map<string, SessionStatus | null>()
  return withRecoveryObserver(source, (event) => {
    if (event.type === "session.status") changes.set(event.properties.sessionID, event.properties.status)
    else if (event.type === "session.idle" || event.type === "session.error") {
      if (event.properties.sessionID) changes.set(event.properties.sessionID, { type: "idle" })
    }
    const removed = removedSessionID(event)
    if (removed) changes.set(removed, null)
  }, async () => {
    const fetched = await read()
    const current = source.getState().session_status
    const snapshot = { ...withPromptsInFlight(fetched, current) }
    for (const id of new Set([...Object.keys(before), ...Object.keys(current)])) {
      if (before[id] === current[id]) continue
      if (current[id]) snapshot[id] = current[id]
      else delete snapshot[id]
    }
    for (const [id, status] of changes) {
      if (status) snapshot[id] = status
      else delete snapshot[id]
    }
    return snapshot
  })
}

type BlockingRequest = { id: string; sessionID: string }
type BlockingMutation<T> = { id: string; sessionID: string; request: T | null }

const indexRequests = <T extends BlockingRequest>(groups: Record<string, T[]>) => (
  new Map(Object.values(groups).flatMap((requests) => requests.map((request) => [blockingRequestKey(request.sessionID, request.id), request] as const)))
)

type BlockingKind = "permissions" | "forms"
type SettledObserver = (kind: BlockingKind, sessionID: string, requestID: string) => void
const settledObservers = new Set<SettledObserver>()

export function recordSettledBlockingRequest(kind: BlockingKind, sessionID: string, requestID: string): void {
  for (const observer of settledObservers) observer(kind, sessionID, requestID)
}

function observeSettledBlockingRequests(observer: SettledObserver): () => void {
  settledObservers.add(observer)
  return () => { settledObservers.delete(observer) }
}

function watchBlockingSnapshot<T extends BlockingRequest>(
  source: DirectoryRecoverySource,
  kind: BlockingKind,
  currentGroups: () => Record<string, T[]>,
  mutation: (event: SyncEvent) => BlockingMutation<T> | undefined,
) {
  const before = indexRequests(currentGroups())
  const changes = new Map<string, T | null>()
  const removedSessions = new Set<string>()
  const stopEvents = observeDirectoryRecoveryEvents(source, (event) => {
    const change = mutation(event)
    if (change) changes.set(blockingRequestKey(change.sessionID, change.id), change.request)
    const removed = removedSessionID(event)
    if (removed) removedSessions.add(removed)
  })
  const stopSettled = observeSettledBlockingRequests((settledKind, sessionID, requestID) => {
    if (settledKind === kind) changes.set(blockingRequestKey(sessionID, requestID), null)
  })
  const stop = () => {
    stopEvents()
    stopSettled()
  }
  return {
    answered: (request: T) => changes.get(blockingRequestKey(request.sessionID, request.id)) === null,
    reconcile: (fetched: readonly T[], isRemoved?: (request: T) => boolean) => {
      const snapshot = new Map(fetched.filter((request) => request.id && request.sessionID)
        .map((request) => [blockingRequestKey(request.sessionID, request.id), request]))
      const current = indexRequests(currentGroups())
      for (const id of before.keys()) if (!current.has(id)) snapshot.delete(id)
      for (const [id, request] of current) if (before.get(id) !== request) snapshot.set(id, request)
      for (const [id, request] of changes) {
        if (request) snapshot.set(id, request)
        else snapshot.delete(id)
      }
      const groups: Record<string, T[]> = {}
      for (const request of snapshot.values()) {
        if (removedSessions.has(request.sessionID) || isRemoved?.(request)) continue
        const group = groups[request.sessionID] ?? (groups[request.sessionID] = [])
        group.push(request)
      }
      for (const group of Object.values(groups)) group.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
      return groups
    },
    stop,
  }
}

async function readBlockingSnapshot<T extends BlockingRequest>(
  watch: ReturnType<typeof watchBlockingSnapshot<T>>,
  read: () => Promise<T[]>,
): Promise<Record<string, T[]>> {
  try {
    return watch.reconcile(await read())
  } finally {
    watch.stop()
  }
}

const permissionMutation = (event: SyncEvent): BlockingMutation<PermissionRequest> | undefined => {
  if (event.type === "permission.asked") return { id: event.properties.id, sessionID: event.properties.sessionID, request: event.properties }
  if (event.type === "permission.replied") return { id: event.properties.requestID, sessionID: event.properties.sessionID, request: null }
}

const formMutation = (event: SyncEvent): BlockingMutation<FormRequest> | undefined => {
  if (event.type === "form.created") return { id: event.properties.form.id, sessionID: event.properties.form.sessionID, request: event.properties.form }
  if (event.type === "form.settled") return { id: event.properties.formID, sessionID: event.properties.sessionID, request: null }
}

export const watchDirectoryPermissionSnapshot = (source: DirectoryRecoverySource) => (
  watchBlockingSnapshot(source, "permissions", () => source.getState().permission, permissionMutation)
)

export const watchDirectoryFormSnapshot = (source: DirectoryRecoverySource) => (
  watchBlockingSnapshot(source, "forms", () => source.getState().form, formMutation)
)

export const readDirectoryPermissionSnapshot = (source: DirectoryRecoverySource, read: () => Promise<PermissionRequest[]>) => (
  readBlockingSnapshot(watchDirectoryPermissionSnapshot(source), read)
)

export const readDirectoryFormSnapshot = (source: DirectoryRecoverySource, read: () => Promise<FormRequest[]>) => (
  readBlockingSnapshot(watchDirectoryFormSnapshot(source), read)
)
