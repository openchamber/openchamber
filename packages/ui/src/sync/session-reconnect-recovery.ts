import type { StoreApi } from "zustand"
import { type SessionMaterializationReason } from "./event-reducer"
import { ChildStoreManager, type DirectoryStore } from "./child-store"
import { runBackgroundNetworkTask } from "@/lib/background-network"
import { retry } from "./retry"
import { hasPromptInFlight } from "./prompts-in-flight"
import { stripSessionDiffSnapshots } from "./sanitize"
import { upsertSessionRecord } from "./session-records"
import { syncDebug } from "./debug"
import { opencodeClient } from "@/lib/opencode/client"
import { serverCapabilities } from "@/lib/opencode/server-capabilities"
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore"
import { isDirectoryOffline } from "@/lib/locations/liveness"
import { upstreamKeyOf, upstreamRootDirectory, type UpstreamKey } from "@/lib/locations/location"
import { applyGlobalSessionStatusEvents, buildActiveListReconcileEvents, watchGlobalSessionStatusWrites } from "./global-session-status"
import { getRuntimeKey } from "@/lib/runtime-switch"
import { getImperativeSessionMessageLoader, type SessionMessageLoader } from "./session-message-loader"
import { type EventRoutingIndex, setIndexedSessionDirectory, setIndexedSessionMessages, ingestDirectoryStateIntoRoutingIndex } from "./event-routing-index"
import { getActiveSessionCandidateIds, resyncDirectorySessionStatuses, retireStatusPolls } from "./session-status-recovery"
import { markRecordedInterruptedTurn } from "./interrupted-turn-recovery"
import { resyncBlockingRequestsForDirectory } from "./blocking-request-recovery"
import { indexedBlockingRequestDirectories, indexedBlockingRequestSessionIds } from "./global-blocking-requests"
import { getReconnectRequestSessionIds } from "./reconnect-recovery"
import { isCatalogRuntimeCurrent } from "./sync-catalog-refresh"
import { followUpstreamStream } from "./upstream-stream-follow"
import type { UpstreamStream } from "./upstream-stream"
import { refreshTrackedBackgroundShells } from "./background-shells"
import { refreshBackgroundImages } from "./background-images"

const RECONNECT_MESSAGE_LIMIT = 30

export function refreshBackgroundWork(): void {
  void runBackgroundNetworkTask(() => refreshBackgroundImages(() => opencodeClient.listRunningMediaJobs())).catch(() => undefined)
  void refreshTrackedBackgroundShells().catch(() => undefined)
}

export const createUpstreamStreamHandler = (
  runtimeKey: string,
  childStores: ChildStoreManager,
  messageLoader: Pick<SessionMessageLoader, "markHistoryStale">,
  resync: (directory: string, reason: SessionMaterializationReason) => void,
) => (stream: UpstreamStream): void => {
  followUpstreamStream(stream, runtimeKey)
  const owner: UpstreamKey = stream.kind === "node" ? `node:${stream.nodeId}` : `space:${stream.spaceId}`
  if (stream.status === "connected" || stream.status === "gap" || stream.status === "disconnected") {
    const capabilityDirectory = upstreamRootDirectory(owner)
    if (capabilityDirectory) serverCapabilities.invalidateLocation(capabilityDirectory)
  }
  if (stream.status !== "gap" && !(stream.status === "connected" && stream.wasReady)) return
  retireStatusPolls(owner)
  void reconcileActivityAfterGap(childStores, owner)
  messageLoader.markHistoryStale(dir => upstreamKeyOf(dir) === owner)
  for (const dir of childStores.children.keys()) {
    if (upstreamKeyOf(dir) === owner) resync(dir, "stream-reconnect")
  }
}

export async function resyncDirectoryAfterReconnect(
  directory: string,
  store: StoreApi<DirectoryStore>,
  routingIndex: EventRoutingIndex,
  reason: SessionMaterializationReason,
  isStale: () => boolean,
) {
  if (isStale()) return
  const current = store.getState()
  const candidateSessionIds = getActiveSessionCandidateIds(directory, current)
  const requestSessionIds = isDirectoryOffline(directory)
    ? candidateSessionIds
    : getReconnectRequestSessionIds(current, candidateSessionIds, indexedBlockingRequestSessionIds(directory))
  if (requestSessionIds.length === 0) return true

  let succeeded = candidateSessionIds.length === 0
    || await resyncDirectorySessionStatuses(directory, store, candidateSessionIds, "authoritative", isStale) !== null
  if (isStale()) return

  if (reason !== "stream-replayed") await Promise.all(candidateSessionIds.map(async (sessionId) => {
    syncDebug.recovery.materializing({ reason, directory, sessionID: sessionId })
    const loader = getImperativeSessionMessageLoader()
    const [session] = await Promise.all([
      retry(() => opencodeClient.getSession(sessionId, directory)).catch(() => null),
      loader?.refreshTail({ directory, sessionID: sessionId }, RECONNECT_MESSAGE_LIMIT) ?? Promise.resolve(),
    ])
    if (isStale()) return
    if (!session || loader?.getSnapshot({ directory, sessionID: sessionId }).status === "error") succeeded = false
    markRecordedInterruptedTurn(store, sessionId)
    if (!session) return

    const nextSession = stripSessionDiffSnapshots(session)
    if (!nextSession.time?.archived || store.getState().session.some((item) => item.id === nextSession.id)) {
      store.setState((state: DirectoryStore) => {
        const sessions = upsertSessionRecord(state.session, nextSession)
        let sessionTotal = state.sessionTotal

        if (sessions === state.session) {
          return state
        }
        if (!state.session.some((item) => item.id === nextSession.id) && !nextSession.parentID) sessionTotal += 1

        return {
          session: sessions,
          sessionTotal,
        }
      })
    }

    setIndexedSessionDirectory(routingIndex, nextSession.id, directory)
    setIndexedSessionMessages(routingIndex, sessionId, directory, store.getState().message[sessionId] ?? [])
  }))

  if (isStale()) return
  const blockingRequestsSucceeded = (await resyncBlockingRequestsForDirectory(directory, store, requestSessionIds)).succeeded

  if (isStale()) return
  ingestDirectoryStateIntoRoutingIndex(routingIndex, directory, store.getState())
  return succeeded && blockingRequestsSucceeded
}

export function recoverDirectoriesAfterGap(childStores: ChildStoreManager, resync: (directory: string) => void): void {
  void refreshTrackedBackgroundShells().catch(() => undefined)
  for (const directory of indexedBlockingRequestDirectories()) childStores.ensureChild(directory, { bootstrap: false })
  for (const directory of childStores.children.keys()) resync(directory)
  void reconcileActivityAfterGap(childStores)
}

export async function reconcileActivityAfterGap(childStores: ChildStoreManager, owner: UpstreamKey = "host"): Promise<void> {
  const runtime = { key: getRuntimeKey(), sdk: opencodeClient.getSdkClient() }
  const writes = watchGlobalSessionStatusWrites()
  try {
    const active = await opencodeClient.getActiveSessionStatuses(upstreamRootDirectory(owner))
    if (!active || !isCatalogRuntimeCurrent(runtime)) return
    const activeSessionIds = new Set(Object.keys(active))
    const events = buildActiveListReconcileEvents(activeSessionIds, {
      skip: (sessionId) => writes.touched.has(sessionId) || hasPromptInFlight(sessionId),
      covers: (directory) => upstreamKeyOf(directory) === owner,
      resolveDirectory: (sessionId) => {
        const session = useGlobalSessionsStore.getState().entityById.get(sessionId)
        return session ? resolveGlobalSessionDirectory(session) : null
      },
    })
    for (const [directory, payloads] of events) applyGlobalSessionStatusEvents(directory, payloads)
    if (owner !== "host") return
    const refreshing = childStores.refreshStaleDirectoriesWithActiveSessions(activeSessionIds)
    await Promise.all([...childStores.children].map(async ([directory, store]) => {
      if (refreshing.has(directory) || store.getState().status !== "complete") return
      const recovering = new Set(getActiveSessionCandidateIds(directory, store.getState()))
      const sessionIds = store.getState().session
        .map((session) => session.id)
        .filter((sessionId) => activeSessionIds.has(sessionId) && !recovering.has(sessionId))
      if (sessionIds.length === 0) return
      await runBackgroundNetworkTask(() => resyncBlockingRequestsForDirectory(directory, store, sessionIds), "active-session")
    }))
  } finally {
    writes.stop()
  }
}
