import type { StoreApi } from "zustand"
import type { SessionStatus } from "@/lib/opencode/model"
import { type DirectoryStore } from "./child-store"
import { runBackgroundNetworkTask } from "@/lib/background-network"
import { selectHeldSessionStatuses } from "./directory-recovery-snapshots"
import { hasPromptInFlight, withPromptsInFlight } from "./prompts-in-flight"
import { getReconnectCandidateSessionIds } from "./reconnect-recovery"
import { opencodeClient } from "@/lib/opencode/client"
import { upstreamKeyOf, type UpstreamKey } from "@/lib/locations/location"
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch"
import { applyGlobalSessionStatusSnapshot, getDirectoryOwnedSessionIds } from "./global-session-status"
import { getViewedSessionMaterializationTarget } from "./viewed-sessions"

const syncSnapshotSignature = (value: unknown): string => JSON.stringify(value)

function haveEquivalentSyncSnapshots(left: unknown, right: unknown): boolean {
  return syncSnapshotSignature(left) === syncSnapshotSignature(right)
}

export const statusPollingDirectories = new Set<string>()

const pendingMessageCompletionPolls = new Map<string, Map<StoreApi<DirectoryStore>, { directory: string; ids: Set<string> }>>()

export const MESSAGE_COMPLETION_STATUS_POLL_DELAY_MS = 750

const toSessionStatus = (status: SessionStatus | undefined): SessionStatus | undefined => status

export function getActiveSessionCandidateIds(directory: string, state: DirectoryStore): string[] {
  return getReconnectCandidateSessionIds(state, {
    directory,
    viewedSession: getViewedSessionMaterializationTarget(directory),
  })
}

export function getLiveSessionCandidateIds(state: DirectoryStore): string[] {
  return getReconnectCandidateSessionIds(state)
}

type DirectorySessionStatusSnapshot = NonNullable<
  Awaited<ReturnType<typeof opencodeClient.getActiveSessionStatuses>>
>

type StatusSnapshotMode = "monotonic" | "authoritative"

const polls = new Map<string, Promise<DirectorySessionStatusSnapshot | null | undefined>>()

export function retireStatusPolls(owner?: UpstreamKey) {
  if (owner) polls.delete(`${getRuntimeKey()}\0${owner}`)
  else polls.clear()
}

export function pollMachineStatuses(directory: string) {
  const key = `${getRuntimeKey()}\0${upstreamKeyOf(directory)}`
  const active = polls.get(key)
  if (active) return active
  const request: Promise<DirectorySessionStatusSnapshot | null | undefined> = runBackgroundNetworkTask(() => opencodeClient.getActiveSessionStatuses(directory), "active-session")
    .then(result => polls.get(key) === request ? result : null)
    .finally(() => { if (polls.get(key) === request) polls.delete(key) })
  polls.set(key, request)
  return request
}

export function applySessionStatusSnapshot(
  store: StoreApi<DirectoryStore>,
  snapshot: DirectorySessionStatusSnapshot,
  candidateSessionIds: string[],
  mode: StatusSnapshotMode,
): boolean {
  if (candidateSessionIds.length === 0) return false

  let changed = false
  store.setState((state: DirectoryStore) => {
    const current = state.session_status ?? {}
    let next: Record<string, SessionStatus> | undefined
    let nextInvalidated: Record<string, true> | undefined
    const draft = () => (next ??= { ...current })

    for (const sessionId of candidateSessionIds) {
      const incoming = toSessionStatus(snapshot[sessionId])
      if (mode === "authoritative" && state.sessionStatusInvalidated?.[sessionId]) {
        nextInvalidated ??= { ...state.sessionStatusInvalidated }
        delete nextInvalidated[sessionId]
        changed = true
      }

      if (incoming && incoming.type !== "idle") {
        const held = current[sessionId]
        if (incoming.type === "busy" && held?.type === "retry" && (held.next === undefined || held.next > Date.now())) continue
        if (!haveEquivalentSyncSnapshots(current[sessionId], incoming)) {
          draft()[sessionId] = incoming
          changed = true
        }
        continue
      }

      if (mode === "monotonic" || hasPromptInFlight(sessionId)) continue

      const existing = current[sessionId]
      if (!existing || existing.type !== "idle") {
        draft()[sessionId] = { type: "idle" }
        changed = true
      }
    }

    if (!next && !nextInvalidated) return state
    const patch: Partial<DirectoryStore> = {}
    if (next) patch.session_status = next
    if (nextInvalidated) patch.sessionStatusInvalidated = nextInvalidated
    return patch
  })

  return changed
}

export async function resyncDirectorySessionStatuses(
  directory: string,
  store: StoreApi<DirectoryStore>,
  candidateSessionIds: string[],
  mode: StatusSnapshotMode,
  isStale?: () => boolean,
  read = (directory: string): Promise<DirectorySessionStatusSnapshot | null | undefined> => opencodeClient.getActiveSessionStatuses(directory),
): Promise<DirectorySessionStatusSnapshot | null> {
  const isCurrent = captureRuntimeInstance()
  const invalidatedAtStart = store.getState().sessionStatusInvalidated
  const nextStatuses = await read(directory)
  if (nextStatuses == null || !isCurrent() || isStale?.()) return null
  const currentInvalidated = store.getState().sessionStatusInvalidated
  const eligibleIds = candidateSessionIds.filter((id) => (
    !currentInvalidated?.[id] || currentInvalidated === invalidatedAtStart
  ))
  applySessionStatusSnapshot(store, nextStatuses, eligibleIds, mode)
  if (mode === "authoritative") {
    store.setState({ sessionStatusReady: true })
    const state = store.getState()
    applyGlobalSessionStatusSnapshot(
      directory,
      withPromptsInFlight(selectHeldSessionStatuses(nextStatuses, state.session), state.session_status),
      getDirectoryOwnedSessionIds(directory, state.session),
    )
  }
  return nextStatuses
}

export function maybePollStatusAfterMessageCompletion(
  directory: string,
  store: StoreApi<DirectoryStore>,
  sessionID: string,
): void {
  if (!directory || directory === "global" || !sessionID) return
  const current = store.getState().session_status?.[sessionID]
  if (!current || current.type === "idle") return

  const isCurrent = captureRuntimeInstance()
  const pendingKey = `${getRuntimeKey()}\0${upstreamKeyOf(directory)}`
  const scheduled = pendingMessageCompletionPolls.get(pendingKey)
  const batch = scheduled ?? new Map<StoreApi<DirectoryStore>, { directory: string; ids: Set<string> }>()
  const group = batch.get(store)
  if (group) group.ids.add(sessionID)
  else batch.set(store, { directory, ids: new Set([sessionID]) })
  if (scheduled) return
  pendingMessageCompletionPolls.set(pendingKey, batch)
  setTimeout(() => {
    pendingMessageCompletionPolls.delete(pendingKey)
    if (!isCurrent()) return
    for (const [child, { directory: dir, ids }] of batch) {
      const held = child.getState().session_status
      const busy = [...ids].filter(id => held[id] && held[id].type !== "idle")
      if (!busy.length) continue
      void resyncDirectorySessionStatuses(dir, child, busy, "monotonic", undefined, pollMachineStatuses).then(statuses => {
        if (!statuses || !isCurrent()) return
        const missing = busy.filter(id => needsSnapshotAfterStatusPoll(child.getState(), id, statuses[id]))
        if (missing.length) return resyncDirectorySessionStatuses(dir, child, missing, "authoritative", undefined, pollMachineStatuses)
      }).catch(() => undefined)
    }
  }, MESSAGE_COMPLETION_STATUS_POLL_DELAY_MS)
}

export function needsSnapshotAfterStatusPoll(
  state: DirectoryStore,
  sessionId: string,
  snapshotEntry: DirectorySessionStatusSnapshot[string] | undefined,
): boolean {
  const incoming = toSessionStatus(snapshotEntry)
  if (incoming && incoming.type !== "idle") return false
  if (hasPromptInFlight(sessionId)) return false
  const currentStatus = state.session_status?.[sessionId]
  return Boolean(currentStatus && currentStatus.type !== "idle")
}
